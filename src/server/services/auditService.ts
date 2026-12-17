import { desc, eq } from 'drizzle-orm';
import { getDb, isPostgresConfigured } from '../../db/index.ts';
import { auditLogs } from '../../db/schema.ts';

export interface AppendAuditLogInput {
  actorUserId?: string | null;
  actorFirebaseUid?: string | null;
  actorRoleCode: string;
  moduleBoundary: string;
  actionName: string;
  targetEntityType: string;
  targetEntityId: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  justification?: string | null;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  ipAddress?: string | null;
  requestCorrelationId: string;
}

type AuditExecutor = Pick<ReturnType<typeof getDb>, 'insert'>;

/**
 * Append-only audit writer. Never provides UPDATE or DELETE operations.
 */
export async function appendAuditLog(input: AppendAuditLogInput, tx?: AuditExecutor): Promise<void> {
  if (!isPostgresConfigured()) {
    throw new Error('Cannot record persistent audit log: PostgreSQL is not configured.');
  }

  const executor = tx ?? getDb();
  await executor.insert(auditLogs).values({
    actorUserId: input.actorUserId ?? null,
    actorFirebaseUid: input.actorFirebaseUid ?? null,
    actorRoleCode: input.actorRoleCode,
    moduleBoundary: input.moduleBoundary,
    actionName: input.actionName,
    targetEntityType: input.targetEntityType,
    targetEntityId: input.targetEntityId,
    outcome: input.outcome,
    justification: input.justification ?? null,
    previousValues: input.previousValues ?? null,
    newValues: input.newValues ?? null,
    ipAddress: input.ipAddress ?? null,
    requestCorrelationId: input.requestCorrelationId,
  });
}

export async function queryAuditLogs(options: { limit?: number; actionName?: string }) {
  const db = getDb();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  if (options.actionName) {
    return db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.actionName, options.actionName))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
  }
  return db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit);
}
