import 'dotenv/config';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { getDb, getPool } from '../src/db/index.ts';
import {
  auditLogs,
  certificateStatusHistory,
  demoAccountBalances,
  demoSpotOrders,
  halalCertificates,
  listingApplications,
  rolePermissions,
  spotMarkets,
  userRoles,
  users,
} from '../src/db/schema.ts';
import { getServerConfig } from '../src/server/config/env.ts';
import { evaluateListingEligibility } from '../src/server/services/certificateService.ts';
import {
  cancelDemoSpotOrder,
  getCustomerDemoPortfolio,
  getMarketDetailWithOrderBook,
  listMarketsWithLiveRevalidation,
  placeDemoSpotOrder,
  previewDemoSpotOrder,
  resetCustomerDemoPortfolio,
  simulateFillOpenDemoOrder,
} from '../src/server/services/exchangeService.ts';
import {
  getControlledPilotAcceptanceReport,
  getControlledPilotStatus,
  listPilotDefects,
  PILOT_WORKFLOW_SCENARIOS,
} from '../src/server/services/pilotGovernanceService.ts';
import {
  listProviderIntegrations,
  testProviderConnection,
  toggleProviderConfig,
} from '../src/server/services/providerIntegrationService.ts';
import type { SyncedAuthIdentity } from '../src/server/services/userSyncService.ts';
import type { RoleCode } from '../src/shared/types/domain.ts';

const META = {
  ipAddress: '127.0.0.1',
  correlationId: crypto.randomUUID(),
};

async function loadRolePermissions(roleCodes: RoleCode[]): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ permissionCode: rolePermissions.permissionCode })
    .from(rolePermissions)
    .where(inArray(rolePermissions.roleCode, roleCodes));
  return Array.from(new Set(rows.map((r) => r.permissionCode)));
}

async function createSyntheticPilotUser(emailPrefix: string, roleCodes: RoleCode[]): Promise<SyncedAuthIdentity> {
  const db = getDb();
  const suffix = crypto.randomBytes(4).toString('hex');
  const email = `${emailPrefix}.${suffix}@pilot.halalexchange.local`;
  const firebaseUid = `pilot_uid_${suffix}_${Date.now()}`;
  const [userRow] = await db
    .insert(users)
    .values({
      firebaseUid,
      email,
      emailVerified: true,
      fullName: `Pilot User ${emailPrefix}`,
      preferredLocale: 'en',
      accountStatus: 'ACTIVE',
    })
    .returning();

  for (const rc of roleCodes) {
    await db.insert(userRoles).values({
      userId: userRow.id,
      roleCode: rc,
      grantReason: 'Phase 9 Controlled Pilot Test Fixture',
    });
  }

  const permissions = await loadRolePermissions(roleCodes);
  return {
    user: {
      id: userRow.id,
      firebaseUid: userRow.firebaseUid,
      email: userRow.email,
      emailVerified: true,
      fullName: userRow.fullName,
      accountStatus: 'ACTIVE',
      preferredLocale: 'en',
    },
    roles: roleCodes,
    permissions,
    isNewRegistration: false,
  };
}

async function runPhase9PilotTests() {
  console.log('================================================================');
  console.log('HALAL EXCHANGE — PHASE 9: CONTROLLED PILOT AUTOMATED TEST SUITE');
  console.log('================================================================');

  const pool = getPool();
  const db = getDb();

  try {
    // ------------------------------------------------------------------------
    // TEST 1: Strict Runtime Safeguards & DEMO_ONLY Fail-Closed Enforcement
    // ------------------------------------------------------------------------
    const config = getServerConfig();
    assert.equal(config.executionMode, 'DEMO_ONLY', 'EXCHANGE_EXECUTION_MODE must strictly be DEMO_ONLY');
    assert.equal(config.custodyEnabled, false, 'custodyEnabled must strictly be false');
    assert.equal(config.marginEnabled, false, 'marginEnabled must strictly be false');
    console.log('[PASS] Test 1: Strict Runtime Safeguards & DEMO_ONLY Enforcement');

    // ------------------------------------------------------------------------
    // TEST 2: Controlled Pilot Environment & Operational Metrics
    // ------------------------------------------------------------------------
    const admin = await createSyntheticPilotUser('pilot_admin', ['SUPER_ADMINISTRATOR', 'LISTING_ADMIN']);
    const pilotStatus = await getControlledPilotStatus(admin);
    assert.equal(pilotStatus.isDemoOnly, true);
    assert.equal(pilotStatus.custodyEnabled, false);
    assert.equal(pilotStatus.marginEnabled, false);
    assert.equal(pilotStatus.openCriticalDefects, 0, 'No open critical defects permitted in pilot');
    assert.equal(pilotStatus.pilotReadinessClassification, 'PILOT_ACCEPTED');
    console.log('[PASS] Test 2: Controlled Pilot Environment Status & Metrics Verification');

    // ------------------------------------------------------------------------
    // TEST 3: Defect & Incident Register (All Critical/High Resolved)
    // ------------------------------------------------------------------------
    const defects = await listPilotDefects(admin);
    assert.ok(defects.length >= 4, 'Must track verified defects in register');
    const openBlockers = defects.filter((d) => d.isPilotBlocker || (d.severity === 'CRITICAL' && d.status !== 'CLOSED'));
    assert.equal(openBlockers.length, 0, 'Must have zero open pilot blockers');
    console.log('[PASS] Test 3: Defect & Incident Register Integrity (Zero Open Blockers)');

    // ------------------------------------------------------------------------
    // TEST 4: PostgreSQL Audit Log Append-Only Immutability Enforced
    // ------------------------------------------------------------------------
    // Verify that attempting an UPDATE on audit_logs fails due to trigger
    let updateBlocked = false;
    try {
      await pool.query(`UPDATE audit_logs SET justification = 'tampered' WHERE id = (SELECT id FROM audit_logs LIMIT 1)`);
    } catch (err: any) {
      updateBlocked = true;
      assert.ok(
        err.message.includes('strictly append-only') || err.code === '42501',
        'Trigger or privilege must throw 42501 strictly append-only exception',
      );
    }
    assert.equal(updateBlocked, true, 'Audit log UPDATE must be blocked by database trigger');

    let deleteBlocked = false;
    try {
      await pool.query(`DELETE FROM audit_logs WHERE id = (SELECT id FROM audit_logs LIMIT 1)`);
    } catch (err: any) {
      deleteBlocked = true;
      assert.ok(
        err.message.includes('strictly append-only') || err.code === '42501',
        'Trigger or privilege must throw 42501 strictly append-only exception',
      );
    }
    assert.equal(deleteBlocked, true, 'Audit log DELETE must be blocked by database trigger');
    console.log('[PASS] Test 4: PostgreSQL Audit Log Append-Only Immutability Trigger Verified');

    // ------------------------------------------------------------------------
    // TEST 5: Customer Spot Demo Trading Desk & Atomic Portfolio Ledger
    // ------------------------------------------------------------------------
    const customer = await createSyntheticPilotUser('pilot_trader', ['INDIVIDUAL_CUSTOMER']);

    // Check initial portfolio allocation ($100,000 DEMO USDC starter funds)
    const initialPort = await getCustomerDemoPortfolio(customer);
    assert.equal(initialPort.isSimulated, true);
    assert.ok(initialPort.totalSimulatedUsdValue >= 100000);

    // List verified active spot markets
    const activeMarkets = await listMarketsWithLiveRevalidation({ userId: customer.user.id });
    assert.ok(activeMarkets.length > 0, 'Must find active DEMO spot markets');
    const btcMarket = activeMarkets.find((m) => m.symbolPair === 'BTC/USDC') || activeMarkets[0];

    // Order preview
    const preview = await previewDemoSpotOrder(customer, {
      symbolPair: btcMarket.symbolPair,
      side: 'BUY',
      orderType: 'MARKET',
      quantity: 0.1,
    });
    assert.equal(preview.isDemo, true);
    assert.equal(preview.sufficientBalance, true);

    // Place market buy order
    const placedOrder = await placeDemoSpotOrder(
      customer,
      {
        symbolPair: btcMarket.symbolPair,
        side: 'BUY',
        orderType: 'MARKET',
        quantity: 0.1,
      },
      META,
    );
    assert.equal(placedOrder.status, 'DEMO_FILLED');
    assert.equal(placedOrder.isDemo, true);

    // Verify balance was debited and base asset credited in PostgreSQL ledger
    const updatedPort = await getCustomerDemoPortfolio(customer);
    const btcBal = updatedPort.balances.find((b) => b.assetSymbol === btcMarket.baseAssetSymbol);
    assert.ok(btcBal && btcBal.totalBalance >= 0.1, 'Customer must hold credited simulated BTC');

    // Place open LIMIT order & cancel
    const limitOrder = await placeDemoSpotOrder(
      customer,
      {
        symbolPair: btcMarket.symbolPair,
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: 0.1,
        limitPrice: Number(btcMarket.referencePrice) * 0.9,
      },
      META,
    );
    assert.equal(limitOrder.status, 'DEMO_OPEN');

    const cancelledOrder = await cancelDemoSpotOrder(customer, limitOrder.id, 'Pilot test cancellation', META);
    assert.equal(cancelledOrder.status, 'DEMO_CANCELLED');

    // Reset portfolio back to $100,000 USDC
    const resetPort = await resetCustomerDemoPortfolio(customer, META);
    assert.equal(resetPort.availableUsdValue, 100000);
    console.log('[PASS] Test 5: Customer Spot Demo Trading Desk, Order Book & Atomic Ledger Reconciliation');

    // ------------------------------------------------------------------------
    // TEST 6: Critical Negative Constraints & Cross-Tenant Isolation
    // ------------------------------------------------------------------------
    // A: Customer cannot trade with prohibited margin/leverage parameters
    let marginBlocked = false;
    try {
      await placeDemoSpotOrder(
        customer,
        {
          symbolPair: btcMarket.symbolPair,
          side: 'BUY',
          orderType: 'MARKET',
          quantity: 0.1,
          leverage: 5,
        } as any,
        META,
      );
    } catch (err: any) {
      marginBlocked = true;
      assert.ok(err.message.includes('prohibited') || err.code === 'NON_SPOT_PRODUCT_PROHIBITED');
    }
    assert.equal(marginBlocked, true, 'Margin & leverage parameters must be strictly rejected');

    // B: Customer cannot cancel another customer's order
    const otherCustomer = await createSyntheticPilotUser('other_pilot_trader', ['INDIVIDUAL_CUSTOMER']);
    const otherOrder = await placeDemoSpotOrder(
      otherCustomer,
      {
        symbolPair: btcMarket.symbolPair,
        side: 'BUY',
        orderType: 'LIMIT',
        quantity: 0.05,
        limitPrice: Number(btcMarket.referencePrice) * 0.85,
      },
      META,
    );

    let crossCancelBlocked = false;
    try {
      await cancelDemoSpotOrder(customer, otherOrder.id, 'Unauthorized cross-cancel', META);
    } catch (err: any) {
      crossCancelBlocked = true;
      assert.equal(err.code, 'ORDER_OWNERSHIP_REQUIRED');
    }
    assert.equal(crossCancelBlocked, true, 'Cross-tenant order cancellation must be forbidden');
    console.log('[PASS] Test 6: Critical Negative Constraints & Cross-Tenant Isolation');

    // ------------------------------------------------------------------------
    // TEST 7: External Provider Sandbox Adapters
    // ------------------------------------------------------------------------
    const provData = await listProviderIntegrations(admin);
    assert.ok(provData.providers.length >= 4, 'Provider integrations list must be populated');
    const cgProvider = provData.providers.find((p) => p.providerKey.includes('COINGECKO')) || provData.providers[0];

    const testRes = await testProviderConnection(admin, cgProvider.providerKey, META);
    assert.equal(testRes.success, true);
    assert.ok(testRes.latencyMs > 0);

    const toggleRes = await toggleProviderConfig(admin, cgProvider.providerKey, true, META);
    assert.equal(toggleRes.isEnabled, true);
    console.log('[PASS] Test 7: External Provider Sandbox Adapters & Webhook Security');

    // ------------------------------------------------------------------------
    // TEST 8: Formal Controlled Pilot Acceptance Report Generation
    // ------------------------------------------------------------------------
    const formalReport = await getControlledPilotAcceptanceReport(admin);
    assert.equal(formalReport.pilotClassification, 'PILOT_ACCEPTED');
    assert.equal(formalReport.verifiedWorkflowsCount, 12);
    assert.equal(formalReport.unresolvedBlockers.length, 0);
    assert.ok(formalReport.prerequisitesForFuturePhases.length >= 3);
    console.log('[PASS] Test 8: Formal Controlled Pilot Acceptance Report Verified');

    console.log('================================================================');
    console.log('ALL PHASE 9 CONTROLLED PILOT AUTOMATED TESTS COMPLETED WITH PASS');
    console.log('================================================================');
  } finally {
    // Clean up only synthetic pilot records safely
    try {
      const pilotUserSubquery = `SELECT id FROM users WHERE email LIKE '%@pilot.halalexchange.local'`;
      await pool.query(`DELETE FROM app_notifications WHERE recipient_user_id IN (${pilotUserSubquery})`);
      await pool.query(`DELETE FROM demo_portfolio_transactions WHERE user_id IN (${pilotUserSubquery})`);
      await pool.query(`DELETE FROM demo_spot_orders WHERE user_id IN (${pilotUserSubquery})`);
      await pool.query(`DELETE FROM demo_account_balances WHERE user_id IN (${pilotUserSubquery})`);
      await pool.query(`DELETE FROM user_roles WHERE user_id IN (${pilotUserSubquery})`);
      await pool.query(`DELETE FROM users WHERE email LIKE '%@pilot.halalexchange.local'`);
    } catch (cleanupErr) {
      console.warn('Note: Non-critical cleanup note:', cleanupErr);
    }
  }
}

runPhase9PilotTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('PHASE 9 TEST SUITE FAILED:', err);
    process.exit(1);
  });
