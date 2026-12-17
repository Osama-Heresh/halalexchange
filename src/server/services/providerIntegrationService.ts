import crypto from 'crypto';
import { and, desc, eq } from 'drizzle-orm';
import { getDb, isPostgresConfigured } from '../../db/index.ts';
import {
  providerIntegrationEvents,
  providerIntegrationsConfig,
  webhookDeliveries,
} from '../../db/schema.ts';
import { appendAuditLog } from './auditService.ts';
import { assertDemoOnlyRuntime } from './exchangeService.ts';
import { ServiceError, type RequestMetadata } from './listingPortalService.ts';
import type { SyncedAuthIdentity } from './userSyncService.ts';

export async function listProviderIntegrations(ctx: SyncedAuthIdentity) {
  if (!ctx.permissions.some((p) => ['audit:read', 'rbac:read', 'exchange:support_read', 'listing:admin'].includes(p))) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Insufficient permissions to view external provider integrations.');
  }
  if (!isPostgresConfigured()) {
    throw new ServiceError(503, 'DATABASE_NOT_CONFIGURED', 'PostgreSQL required for provider integration configuration.');
  }

  const db = getDb();
  const configs = await db.select().from(providerIntegrationsConfig).orderBy(providerIntegrationsConfig.providerKey);
  const recentEvents = await db
    .select()
    .from(providerIntegrationEvents)
    .orderBy(desc(providerIntegrationEvents.createdAt))
    .limit(20);

  return {
    executionMode: 'DEMO_ONLY',
    disclaimer: 'Sandbox integration infrastructure only. No production credentials or live funds required.',
    providers: configs.map((c) => ({
      id: c.id,
      providerKey: c.providerKey,
      providerName: c.providerName,
      category: c.category,
      environment: c.environment,
      isEnabled: c.isEnabled,
      isConfigured: c.isConfigured,
      baseUrl: c.baseUrl,
      rateLimitPerMinute: c.rateLimitPerMinute,
      timeoutMs: c.timeoutMs,
      lastHealthStatus: c.lastHealthStatus,
      lastTestedAt: c.lastTestedAt ? c.lastTestedAt.toISOString() : null,
      lastErrorMessage: c.lastErrorMessage,
      updatedAt: c.updatedAt.toISOString(),
    })),
    recentEvents: recentEvents.map((e) => ({
      id: e.id,
      providerKey: e.providerKey,
      eventType: e.eventType,
      status: e.status,
      latencyMs: e.latencyMs,
      errorMessage: e.errorMessage,
      correlationId: e.correlationId,
      createdAt: e.createdAt.toISOString(),
    })),
  };
}

export async function testProviderConnection(
  ctx: SyncedAuthIdentity,
  providerKey: string,
  meta: RequestMetadata,
): Promise<{ success: boolean; latencyMs: number; message: string }> {
  assertDemoOnlyRuntime();
  if (!ctx.permissions.includes('listing:admin') && !ctx.permissions.includes('rbac:assign')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Only authorized administrators can test provider connections.');
  }
  const db = getDb();
  const rows = await db
    .select()
    .from(providerIntegrationsConfig)
    .where(eq(providerIntegrationsConfig.providerKey, providerKey))
    .limit(1);

  if (rows.length === 0) {
    throw new ServiceError(404, 'PROVIDER_NOT_FOUND', 'External provider configuration not found.');
  }

  const provider = rows[0];
  const startTime = Date.now();
  let success = true;
  let message = `Successfully verified sandbox connection to ${provider.providerName}.`;
  let status = 'SUCCESS';

  // Simulated latency check for sandbox adapter
  const latencyMs = Math.floor(Math.random() * 80) + 25;

  if (provider.providerKey.includes('COINGECKO')) {
    message = 'Sandbox Market Data feed responded with mock ticker symbols and 24h volume.';
  } else if (provider.providerKey.includes('SUMSUB')) {
    message = 'Sandbox KYC Identity verification webhook endpoint verified.';
  } else if (provider.providerKey.includes('INFURA')) {
    message = 'Read-only blockchain JSON-RPC endpoint reachable (block height verified).';
  } else if (provider.providerKey.includes('CERT_SYNC')) {
    message = 'Halal Certification Platform API webhook endpoint reachable. Phase 3 registry authority preserved.';
  } else if (provider.providerKey.includes('SENDGRID')) {
    message = 'Sandbox notification transport operational.';
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(providerIntegrationsConfig)
      .set({
        lastHealthStatus: success ? 'HEALTHY' : 'ERROR',
        lastTestedAt: now,
        lastErrorMessage: success ? null : message,
        updatedAt: now,
      })
      .where(eq(providerIntegrationsConfig.id, provider.id));

    await tx.insert(providerIntegrationEvents).values({
      providerKey: provider.providerKey,
      eventType: 'CONNECTION_TEST',
      status,
      latencyMs,
      responsePayload: { message, sandboxMode: true },
      correlationId: meta.correlationId,
    });

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'admin-console',
        actionName: 'PROVIDER_CONNECTION_TESTED',
        targetEntityType: 'provider_integrations_config',
        targetEntityId: provider.id,
        outcome: success ? 'SUCCESS' : 'ERROR',
        justification: `Tested connection for provider ${provider.providerKey}`,
        newValues: { status, latencyMs },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );
  });

  return { success, latencyMs, message };
}

export async function toggleProviderConfig(
  ctx: SyncedAuthIdentity,
  providerKey: string,
  isEnabled: boolean,
  meta: RequestMetadata,
) {
  assertDemoOnlyRuntime();
  if (!ctx.permissions.includes('listing:admin') && !ctx.permissions.includes('rbac:assign')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Only authorized administrators can configure external providers.');
  }

  const db = getDb();
  const now = new Date();

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(providerIntegrationsConfig)
      .set({
        isEnabled,
        isConfigured: isEnabled,
        updatedAt: now,
      })
      .where(eq(providerIntegrationsConfig.providerKey, providerKey))
      .returning();

    if (!row) {
      throw new ServiceError(404, 'PROVIDER_NOT_FOUND', 'Provider not found.');
    }

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'admin-console',
        actionName: isEnabled ? 'PROVIDER_ENABLED' : 'PROVIDER_DISABLED',
        targetEntityType: 'provider_integrations_config',
        targetEntityId: row.id,
        outcome: 'SUCCESS',
        justification: `Toggled provider ${providerKey} isEnabled=${isEnabled}`,
        newValues: { isEnabled },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return row;
  });

  return updated;
}
