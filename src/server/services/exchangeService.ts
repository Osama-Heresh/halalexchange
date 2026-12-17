import crypto from 'crypto';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, isPostgresConfigured } from '../../db/index.ts';
import {
  appNotifications,
  auditLogs,
  customerProfilesPreferences,
  customerWatchlists,
  demoAccountBalances,
  demoPortfolioTransactions,
  demoSpotOrders,
  halalCertificates,
  kycVerifications,
  listingApplications,
  listingPillarAssessments,
  listingRiskRegister,
  spotMarkets,
  users,
} from '../../db/schema.ts';
import type {
  CertificateStatus,
  CustomerAccountOverview,
  DemoAccountBalanceRecord,
  DemoPortfolioSummary,
  DemoSpotMarket,
  DemoSpotOrderPreview,
  DemoSpotOrderRecord,
  DemoSpotOrderRequest,
  SimulatedOrderBookLevel,
  SimulatedPricePoint,
  SpotMarketActivationStatus,
} from '../../shared/types/domain.ts';
import { getServerConfig } from '../config/env.ts';
import { appendAuditLog } from './auditService.ts';
import {
  evaluateListingEligibility,
  normalizeAddress,
  normalizeNetwork,
  scanAndMarkExpiredCertificates,
} from './certificateService.ts';
import { cleanText } from './listingValidation.ts';
import { ServiceError, type RequestMetadata } from './listingPortalService.ts';
import { createNotification } from './notificationService.ts';
import type { SyncedAuthIdentity } from './userSyncService.ts';

export const INITIAL_SIMULATED_USDC_BALANCE = 100000;

export function assertDemoOnlyRuntime(): void {
  const config = getServerConfig();
  if (config.executionMode !== 'DEMO_ONLY' || config.custodyEnabled !== false || config.marginEnabled !== false) {
    throw new ServiceError(
      503,
      'DEMO_ONLY_ENFORCEMENT_FAILURE',
      'Exchange execution is strictly locked to DEMO_ONLY mode with custody and margin disabled.',
    );
  }
}

export function assertProhibitedNonSpotPayload(body: Record<string, unknown>): string | null {
  const forbiddenKeys = [
    'leverage',
    'marginMode',
    'margin',
    'interestRate',
    'borrowAmount',
    'shortSell',
    'futures',
    'perpetual',
    'cfd',
    'yieldRate',
    'stakingYield',
  ];
  for (const k of forbiddenKeys) {
    if (body[k] !== undefined && body[k] !== null && body[k] !== false && body[k] !== 0 && body[k] !== '') {
      return `Prohibited parameter '${k}': Margin, leverage, borrowing, short selling, derivatives, and interest/yield are strictly prohibited.`;
    }
  }
  const posSide = typeof body.positionSide === 'string' ? body.positionSide.toUpperCase() : '';
  if (posSide === 'SHORT') {
    return 'Short positions are strictly prohibited; spot-only trading is enforced.';
  }
  return null;
}

function buildSimulatedOrderBook(market: {
  referencePrice: number;
  priceTickSize: number;
  minOrderQty: number;
}): {
  bids: SimulatedOrderBookLevel[];
  asks: SimulatedOrderBookLevel[];
  isSimulated: true;
  disclaimer: string;
} {
  const ref = market.referencePrice > 0 ? market.referencePrice : 1;
  const tick = market.priceTickSize > 0 ? market.priceTickSize : Math.max(0.01, ref * 0.0005);
  const spreadStep = Math.max(tick, ref * 0.0006);
  const baseQty = Math.max(market.minOrderQty * 10, ref > 10000 ? 0.25 : ref > 1000 ? 2.5 : 150);

  const asks: SimulatedOrderBookLevel[] = [];
  const bids: SimulatedOrderBookLevel[] = [];

  for (let i = 1; i <= 6; i++) {
    const askPrice = Number((ref + spreadStep * i).toFixed(ref >= 100 ? 2 : 4));
    const bidPrice = Number(Math.max(0.0001, ref - spreadStep * i).toFixed(ref >= 100 ? 2 : 4));
    const askQty = Number((baseQty * (1 + i * 0.35)).toFixed(4));
    const bidQty = Number((baseQty * (1 + i * 0.38)).toFixed(4));
    asks.push({
      price: askPrice,
      quantity: askQty,
      totalUsd: Number((askPrice * askQty).toFixed(2)),
      isSimulated: true,
    });
    bids.push({
      price: bidPrice,
      quantity: bidQty,
      totalUsd: Number((bidPrice * bidQty).toFixed(2)),
      isSimulated: true,
    });
  }

  return {
    bids,
    asks: asks.reverse(),
    isSimulated: true,
    disclaimer:
      'SIMULATED DEMO ORDER BOOK ONLY — Indicative reference ladder around simulated benchmark price; no live exchange depth or matching.',
  };
}

function defaultSimulatedSeries(refPrice: number): SimulatedPricePoint[] {
  const p = refPrice > 0 ? refPrice : 100;
  const factors = [0.986, 0.99, 0.984, 0.993, 0.998, 0.995, 1.0];
  const labels = ['-24h', '-20h', '-16h', '-12h', '-8h', '-4h', 'Now'];
  return labels.map((label, idx) => ({
    label,
    price: Number((p * factors[idx]).toFixed(p >= 100 ? 2 : 4)),
    volume: Math.round((idx + 1) * 180000),
    isSimulated: true,
  }));
}

async function evaluateMarketRowEligibility(
  row: {
    market: typeof spotMarkets.$inferSelect;
    cert: typeof halalCertificates.$inferSelect | null;
    listing: {
      id: string;
      referenceNumber: string | null;
      applicationStatus: string;
      blockchainNetwork: string;
      contractAddress: string;
      finalDecisionAt: Date | null;
    } | null;
  },
  watchlistedMarketIds: Set<string>,
): Promise<DemoSpotMarket> {
  const { market, cert, listing } = row;

  let eligibleForDemoTrading = false;
  let eligibilityReason = 'Eligible for simulated DEMO_ONLY spot trading.';

  if (market.marketMode !== 'DEMO_ONLY' || market.productType !== 'SPOT') {
    eligibilityReason = 'Market is not strictly marked DEMO_ONLY / SPOT.';
  } else if (market.activationStatus !== 'DEMO_ACTIVE') {
    eligibilityReason = `Market activation status is '${market.activationStatus}' (requires authorized 'DEMO_ACTIVE' activation).`;
  } else if (!cert) {
    eligibilityReason = 'Linked Halal Certification Platform certificate record missing.';
  } else {
    const certCheck = await evaluateListingEligibility({ certificateId: cert.id });
    if (!certCheck.eligible) {
      eligibilityReason =
        certCheck.disqualificationReason ?? `Certificate status '${cert.certStatus}' is not verified active.`;
    } else if (listing) {
      if (listing.applicationStatus !== 'APPROVED') {
        eligibilityReason = `Linked Phase 4 listing application (${listing.referenceNumber ?? listing.id}) status is '${listing.applicationStatus}' (must be APPROVED).`;
      } else if (
        normalizeNetwork(listing.blockchainNetwork) !== normalizeNetwork(cert.blockchainNetwork) ||
        normalizeAddress(listing.contractAddress) !== normalizeAddress(cert.contractAddress)
      ) {
        eligibilityReason = 'Blockchain network or contract address mismatch between certificate and listing approval.';
      } else {
        eligibleForDemoTrading = true;
      }
    } else {
      eligibleForDemoTrading = true;
    }
  }

  const refPrice = Number(market.referencePrice);
  const rawSeries = Array.isArray(market.priceSeriesJson)
    ? (market.priceSeriesJson as SimulatedPricePoint[])
    : [];

  return {
    id: market.id,
    symbolPair: market.symbolPair,
    baseAsset: market.baseAssetSymbol,
    quoteAsset: market.quoteAssetSymbol,
    baseAssetSymbol: market.baseAssetSymbol,
    quoteAssetSymbol: market.quoteAssetSymbol,
    assetNameEn: cert?.assetNameEn ?? market.baseAssetSymbol,
    assetNameAr: cert?.assetNameAr ?? market.baseAssetSymbol,
    projectName: cert?.projectName ?? market.baseAssetSymbol,
    projectWebsite: cert?.projectWebsite ?? '',
    blockchainNetwork: cert?.blockchainNetwork ?? '',
    contractAddress: cert?.contractAddress ?? '',
    tokenType: cert?.tokenType ?? 'TOKEN',
    decimals: cert?.decimals ?? 18,
    halalCertificateId: market.halalCertificateId,
    certificateNumber: cert?.externalCertNumber ?? '',
    certStatus: (cert?.certStatus as CertificateStatus) ?? 'PENDING_VERIFICATION',
    humanVerificationStatus: cert?.humanVerificationStatus ?? 'PENDING_REVIEW',
    shariaStandardRef: cert?.shariaStandardRef ?? '',
    conditionsRestrictions: cert?.conditionsRestrictions ?? '',
    validUntil: cert?.validUntil ? new Date(cert.validUntil).toISOString() : undefined,
    documentSha256Digest: cert?.documentSha256Digest ?? '',
    listingApplicationId: market.listingApplicationId,
    listingReferenceNumber: listing?.referenceNumber ?? null,
    listingApprovedAt: listing?.finalDecisionAt ? new Date(listing.finalDecisionAt).toISOString() : null,
    activationStatus: market.activationStatus as SpotMarketActivationStatus,
    activatedAt: market.activatedAt ? new Date(market.activatedAt).toISOString() : null,
    activationNotes: market.activationNotes,
    productType: 'SPOT',
    marketMode: 'DEMO_ONLY',
    isSimulatedBenchmark: true,
    marketDataSource: market.marketDataSource,
    eligibleForDemoTrading,
    eligibilityReason,
    referencePrice: refPrice,
    change24hPct: Number(market.change24hPct ?? 0),
    demoVolume24h: Number(market.demoVolume24h ?? 0),
    high24h: Number(market.high24h ?? refPrice),
    low24h: Number(market.low24h ?? refPrice),
    priceSeries: rawSeries.length > 0 ? rawSeries : defaultSimulatedSeries(refPrice),
    minOrderQty: Number(market.minOrderQty),
    priceTickSize: Number(market.priceTickSize),
    watchlisted: watchlistedMarketIds.has(market.id),
  };
}

export async function listMarketsWithLiveRevalidation(options: {
  userId?: string | null;
  includeIneligible?: boolean;
  search?: string;
  onlyWatchlisted?: boolean;
}): Promise<DemoSpotMarket[]> {
  assertDemoOnlyRuntime();
  if (!isPostgresConfigured()) {
    throw new ServiceError(503, 'DATABASE_NOT_CONFIGURED', 'PostgreSQL database is required.');
  }

  await scanAndMarkExpiredCertificates();
  const db = getDb();

  const rows = await db
    .select({
      market: spotMarkets,
      cert: halalCertificates,
      listing: {
        id: listingApplications.id,
        referenceNumber: listingApplications.referenceNumber,
        applicationStatus: listingApplications.applicationStatus,
        blockchainNetwork: listingApplications.blockchainNetwork,
        contractAddress: listingApplications.contractAddress,
        finalDecisionAt: listingApplications.finalDecisionAt,
      },
    })
    .from(spotMarkets)
    .leftJoin(halalCertificates, eq(spotMarkets.halalCertificateId, halalCertificates.id))
    .leftJoin(listingApplications, eq(spotMarkets.listingApplicationId, listingApplications.id))
    .orderBy(spotMarkets.symbolPair);

  const watchlistedMarketIds = new Set<string>();
  if (options.userId) {
    const wRows = await db
      .select({ spotMarketId: customerWatchlists.spotMarketId })
      .from(customerWatchlists)
      .where(eq(customerWatchlists.userId, options.userId));
    for (const w of wRows) watchlistedMarketIds.add(w.spotMarketId);
  }

  const evaluated = await Promise.all(rows.map((r) => evaluateMarketRowEligibility(r, watchlistedMarketIds)));
  const q = (options.search ?? '').trim().toLowerCase();

  return evaluated.filter((m) => {
    if (!options.includeIneligible && !m.eligibleForDemoTrading) return false;
    if (options.onlyWatchlisted && !m.watchlisted) return false;
    if (q) {
      const hay = `${m.symbolPair} ${m.baseAsset} ${m.assetNameEn ?? ''} ${m.assetNameAr ?? ''} ${m.projectName ?? ''} ${m.certificateNumber ?? ''} ${m.blockchainNetwork ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function getMarketDetailWithOrderBook(
  symbolOrId: string,
  userId?: string | null,
): Promise<{
  market: DemoSpotMarket;
  orderBook: ReturnType<typeof buildSimulatedOrderBook>;
}> {
  const all = await listMarketsWithLiveRevalidation({ userId, includeIneligible: true });
  const target = symbolOrId.trim().toLowerCase();
  const found = all.find(
    (m) =>
      m.id.toLowerCase() === target ||
      m.symbolPair.toLowerCase() === target ||
      m.symbolPair.replace('/', '-').toLowerCase() === target,
  );

  if (!found) {
    throw new ServiceError(404, 'MARKET_NOT_FOUND', 'Spot market not found.');
  }
  if (!found.eligibleForDemoTrading) {
    throw new ServiceError(
      422,
      'MARKET_INELIGIBLE',
      found.eligibilityReason || 'Market is not currently eligible for DEMO_ONLY spot trading.',
    );
  }

  const orderBook = buildSimulatedOrderBook({
    referencePrice: Number(found.referencePrice),
    priceTickSize: Number(found.priceTickSize ?? 0.1),
    minOrderQty: Number(found.minOrderQty),
  });

  return { market: found, orderBook };
}

export async function ensureInitialDemoBalances(userId: string): Promise<void> {
  assertDemoOnlyRuntime();
  const db = getDb();

  await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: demoAccountBalances.id })
      .from(demoAccountBalances)
      .where(eq(demoAccountBalances.userId, userId))
      .limit(1);

    if (existing.length > 0) return;

    const inserted = await tx
      .insert(demoAccountBalances)
      .values({
        userId,
        assetSymbol: 'USDC',
        availableBalance: INITIAL_SIMULATED_USDC_BALANCE.toFixed(8),
        reservedBalance: '0.00000000',
        isSimulated: true,
        balanceLabel: 'SIMULATED_DEMO_ONLY',
      })
      .onConflictDoNothing()
      .returning();

    if (inserted.length > 0) {
      await tx.insert(demoPortfolioTransactions).values({
        userId,
        txType: 'SIMULATED_INITIAL_CREDIT',
        assetSymbol: 'USDC',
        amount: INITIAL_SIMULATED_USDC_BALANCE.toFixed(8),
        balanceAfter: INITIAL_SIMULATED_USDC_BALANCE.toFixed(8),
        isSimulated: true,
        referenceNote: 'Initial simulated DEMO_ONLY starter allocation ($100,000 DEMO USDC). No real funds.',
      });
    }
  });
}

export async function getCustomerDemoPortfolio(ctx: SyncedAuthIdentity): Promise<DemoPortfolioSummary> {
  assertDemoOnlyRuntime();
  await ensureInitialDemoBalances(ctx.user.id);
  const db = getDb();

  const [balRows, txRows, marketRows] = await Promise.all([
    db.select().from(demoAccountBalances).where(eq(demoAccountBalances.userId, ctx.user.id)),
    db
      .select({
        tx: demoPortfolioTransactions,
        symbolPair: spotMarkets.symbolPair,
      })
      .from(demoPortfolioTransactions)
      .leftJoin(spotMarkets, eq(demoPortfolioTransactions.spotMarketId, spotMarkets.id))
      .where(eq(demoPortfolioTransactions.userId, ctx.user.id))
      .orderBy(desc(demoPortfolioTransactions.createdAt))
      .limit(50),
    db.select().from(spotMarkets),
  ]);

  const refPriceMap = new Map<string, number>([['USDC', 1]]);
  for (const m of marketRows) {
    if (m.quoteAssetSymbol === 'USDC') {
      refPriceMap.set(m.baseAssetSymbol, Number(m.referencePrice));
    }
  }

  let totalSimulatedUsdValue = 0;
  let availableUsdValue = 0;
  let reservedUsdValue = 0;

  const prelim: Array<DemoAccountBalanceRecord> = balRows
    .map((b) => {
      const available = Number(b.availableBalance);
      const reserved = Number(b.reservedBalance);
      const total = Number((available + reserved).toFixed(8));
      const price = refPriceMap.get(b.assetSymbol) ?? 0;
      const usdVal = Number((total * price).toFixed(2));
      totalSimulatedUsdValue += usdVal;
      availableUsdValue += available * price;
      reservedUsdValue += reserved * price;
      return {
        id: b.id,
        assetSymbol: b.assetSymbol,
        availableBalance: available,
        reservedBalance: reserved,
        totalBalance: total,
        referencePriceUsd: price,
        simulatedUsdValue: usdVal,
        allocationPct: 0,
        isSimulated: true as const,
        balanceLabel: 'SIMULATED_DEMO_ONLY' as const,
        updatedAt: b.updatedAt.toISOString(),
      };
    })
    .filter((b) => b.totalBalance > 0 || b.assetSymbol === 'USDC')
    .sort((a, b) => b.simulatedUsdValue - a.simulatedUsdValue);

  const balances = prelim.map((b) => ({
    ...b,
    allocationPct: totalSimulatedUsdValue > 0 ? Number(((b.simulatedUsdValue / totalSimulatedUsdValue) * 100).toFixed(2)) : 0,
  }));

  return {
    isSimulated: true,
    disclosure:
      'SIMULATED DEMO BALANCES ONLY — Not real cryptocurrency, fiat currency, custody holdings, or withdrawable assets.',
    totalSimulatedUsdValue: Number(totalSimulatedUsdValue.toFixed(2)),
    availableUsdValue: Number(availableUsdValue.toFixed(2)),
    reservedUsdValue: Number(reservedUsdValue.toFixed(2)),
    balances,
    transactions: txRows.map(({ tx, symbolPair }) => ({
      id: tx.id,
      spotMarketId: tx.spotMarketId,
      symbolPair: symbolPair ?? null,
      demoOrderId: tx.demoOrderId,
      txType: tx.txType as DemoPortfolioSummary['transactions'][number]['txType'],
      assetSymbol: tx.assetSymbol,
      amount: Number(tx.amount),
      balanceAfter: Number(tx.balanceAfter),
      isSimulated: true,
      referenceNote: tx.referenceNote,
      createdAt: tx.createdAt.toISOString(),
    })),
  };
}

export async function resetCustomerDemoPortfolio(
  ctx: SyncedAuthIdentity,
  meta: RequestMetadata,
): Promise<DemoPortfolioSummary> {
  assertDemoOnlyRuntime();
  if (!ctx.permissions.includes('spot_demo:trade')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing spot_demo:trade permission.');
  }
  const db = getDb();
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(demoSpotOrders)
      .set({
        demoStatus: 'DEMO_CANCELLED',
        reservedNotionalDemo: '0.00000000',
        reservedBaseQty: '0.00000000',
        cancelledAt: now,
        cancellationReason: 'Cancelled during customer simulated demo balance reset.',
        updatedAt: now,
      })
      .where(
        and(
          eq(demoSpotOrders.userId, ctx.user.id),
          inArray(demoSpotOrders.demoStatus, ['DEMO_OPEN', 'DEMO_ACCEPTED']),
        ),
      );

    await tx
      .update(demoAccountBalances)
      .set({ availableBalance: '0.00000000', reservedBalance: '0.00000000', updatedAt: now })
      .where(eq(demoAccountBalances.userId, ctx.user.id));

    await tx
      .insert(demoAccountBalances)
      .values({
        userId: ctx.user.id,
        assetSymbol: 'USDC',
        availableBalance: INITIAL_SIMULATED_USDC_BALANCE.toFixed(8),
        reservedBalance: '0.00000000',
        isSimulated: true,
        balanceLabel: 'SIMULATED_DEMO_ONLY',
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [demoAccountBalances.userId, demoAccountBalances.assetSymbol],
        set: {
          availableBalance: INITIAL_SIMULATED_USDC_BALANCE.toFixed(8),
          reservedBalance: '0.00000000',
          updatedAt: now,
        },
      });

    await tx.insert(demoPortfolioTransactions).values({
      userId: ctx.user.id,
      txType: 'SIMULATED_RESET_CREDIT',
      assetSymbol: 'USDC',
      amount: INITIAL_SIMULATED_USDC_BALANCE.toFixed(8),
      balanceAfter: INITIAL_SIMULATED_USDC_BALANCE.toFixed(8),
      isSimulated: true,
      referenceNote: 'Simulated DEMO_ONLY portfolio reset to $100,000 DEMO USDC.',
    });

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'customer-portal',
        actionName: 'DEMO_PORTFOLIO_RESET',
        targetEntityType: 'demo_account_balances',
        targetEntityId: ctx.user.id,
        outcome: 'SUCCESS',
        justification: 'Customer reset simulated DEMO_ONLY portfolio balance.',
        newValues: { simulatedUsdcReset: INITIAL_SIMULATED_USDC_BALANCE, isSimulated: true },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );
  });

  return getCustomerDemoPortfolio(ctx);
}

async function assertEligibleCustomerAccount(ctx: SyncedAuthIdentity): Promise<void> {
  if (!ctx.permissions.includes('spot_demo:trade')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Your role does not permit DEMO_ONLY spot trading.');
  }
  if (ctx.user.accountStatus !== 'ACTIVE') {
    throw new ServiceError(403, 'ACCOUNT_RESTRICTED', `Account status '${ctx.user.accountStatus}' cannot trade.`);
  }
  const db = getDb();
  const latestKyc = await db
    .select({ status: kycVerifications.status })
    .from(kycVerifications)
    .where(eq(kycVerifications.userId, ctx.user.id))
    .orderBy(desc(kycVerifications.createdAt))
    .limit(1);
  if (latestKyc.length > 0 && latestKyc[0].status === 'REJECTED') {
    throw new ServiceError(
      403,
      'KYC_REJECTED_BLOCKED',
      'Customer KYC verification was rejected; trading privileges are blocked.',
    );
  }
}

export async function previewDemoSpotOrder(
  ctx: SyncedAuthIdentity,
  input: DemoSpotOrderRequest,
): Promise<DemoSpotOrderPreview> {
  assertDemoOnlyRuntime();
  await assertEligibleCustomerAccount(ctx);

  const prohibitedMsg = assertProhibitedNonSpotPayload(input as unknown as Record<string, unknown>);
  if (prohibitedMsg) {
    throw new ServiceError(400, 'NON_SPOT_PRODUCT_PROHIBITED', prohibitedMsg);
  }

  const quantity = Number(input.quantity);
  if (!input.symbolPair || !Number.isFinite(quantity) || quantity <= 0) {
    throw new ServiceError(400, 'INVALID_DEMO_SPOT_ORDER', 'Valid spot symbolPair and positive quantity are required.');
  }

  const { market } = await getMarketDetailWithOrderBook(input.symbolPair, ctx.user.id);
  const minQty = Number(market.minOrderQty);
  if (quantity < minQty) {
    throw new ServiceError(400, 'BELOW_MIN_ORDER_QTY', `Minimum quantity for ${market.symbolPair} is ${minQty}.`);
  }

  const side = input.side === 'SELL' ? 'SELL' : 'BUY';
  const orderType = input.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET';
  const refPrice = Number(market.referencePrice);
  const limitPrice = input.limitPrice !== undefined ? Number(input.limitPrice) : undefined;

  if (orderType === 'LIMIT' && (limitPrice === undefined || !Number.isFinite(limitPrice) || limitPrice <= 0)) {
    throw new ServiceError(400, 'INVALID_LIMIT_PRICE', 'Positive limitPrice is required for LIMIT spot orders.');
  }

  const isImmediateFill =
    orderType === 'MARKET' ||
    (side === 'BUY' && (limitPrice ?? 0) >= refPrice) ||
    (side === 'SELL' && (limitPrice ?? 0) <= refPrice);

  const executionPrice = isImmediateFill ? refPrice : limitPrice!;
  const estimatedNotionalDemo = Number((quantity * executionPrice).toFixed(8));

  const quoteSym = market.quoteAssetSymbol ?? market.quoteAsset;
  const baseSym = market.baseAssetSymbol ?? market.baseAsset;
  const reserveAsset = side === 'BUY' ? quoteSym : baseSym;
  const reserveAmount = side === 'BUY' ? estimatedNotionalDemo : quantity;

  await ensureInitialDemoBalances(ctx.user.id);
  const db = getDb();
  const balRows = await db
    .select()
    .from(demoAccountBalances)
    .where(and(eq(demoAccountBalances.userId, ctx.user.id), eq(demoAccountBalances.assetSymbol, reserveAsset)))
    .limit(1);
  const availableBalance = balRows.length > 0 ? Number(balRows[0].availableBalance) : 0;

  return {
    symbolPair: market.symbolPair,
    side,
    orderType,
    quantity,
    executionPrice,
    expectedOutcome: isImmediateFill ? 'IMMEDIATE_DEMO_FILL' : 'OPEN_LIMIT_RESERVATION',
    estimatedNotionalDemo: Number(estimatedNotionalDemo.toFixed(2)),
    estimatedFeeDemo: 0,
    reserveAsset,
    reserveAmount,
    availableBalance,
    sufficientBalance: availableBalance >= reserveAmount,
    isDemo: true,
    productType: 'SPOT',
    disclaimer:
      'SIMULATED ORDER PREVIEW ONLY — Executes strictly against simulated DEMO_ONLY balances in PostgreSQL with zero real asset movement.',
  };
}

export async function placeDemoSpotOrder(
  ctx: SyncedAuthIdentity,
  input: DemoSpotOrderRequest,
  meta: RequestMetadata,
): Promise<DemoSpotOrderRecord> {
  assertDemoOnlyRuntime();
  await assertEligibleCustomerAccount(ctx);

  const prohibitedMsg = assertProhibitedNonSpotPayload(input as unknown as Record<string, unknown>);
  if (prohibitedMsg) {
    await appendAuditLog({
      actorUserId: ctx.user.id,
      actorFirebaseUid: ctx.user.firebaseUid,
      actorRoleCode: ctx.roles[0],
      moduleBoundary: 'customer-portal',
      actionName: 'PROHIBITED_NON_SPOT_ATTEMPT',
      targetEntityType: 'demo_spot_orders',
      targetEntityId: String(input.symbolPair ?? 'UNKNOWN'),
      outcome: 'DENIED',
      justification: prohibitedMsg,
      ipAddress: meta.ipAddress ?? null,
      requestCorrelationId: meta.correlationId,
    });
    throw new ServiceError(400, 'NON_SPOT_PRODUCT_PROHIBITED', prohibitedMsg);
  }

  const quantity = Number(input.quantity);
  if (!input.symbolPair || !Number.isFinite(quantity) || quantity <= 0) {
    throw new ServiceError(400, 'INVALID_DEMO_SPOT_ORDER', 'Valid spot symbolPair and positive quantity are required.');
  }

  const { market } = await getMarketDetailWithOrderBook(input.symbolPair, ctx.user.id);
  const minQty = Number(market.minOrderQty);
  if (quantity < minQty) {
    throw new ServiceError(400, 'BELOW_MIN_ORDER_QTY', `Minimum quantity for ${market.symbolPair} is ${minQty}.`);
  }

  const side = input.side === 'SELL' ? 'SELL' : 'BUY';
  const orderType = input.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET';
  const refPrice = Number(market.referencePrice);
  const limitPrice = input.limitPrice !== undefined ? Number(input.limitPrice) : undefined;

  if (orderType === 'LIMIT' && (limitPrice === undefined || !Number.isFinite(limitPrice) || limitPrice <= 0)) {
    throw new ServiceError(400, 'INVALID_LIMIT_PRICE', 'Positive limitPrice is required for LIMIT spot orders.');
  }

  const isImmediateFill =
    orderType === 'MARKET' ||
    (side === 'BUY' && (limitPrice ?? 0) >= refPrice) ||
    (side === 'SELL' && (limitPrice ?? 0) <= refPrice);

  const executionPrice = isImmediateFill ? refPrice : limitPrice!;
  const notional = Number((quantity * executionPrice).toFixed(8));
  const quoteSym = market.quoteAssetSymbol ?? market.quoteAsset;
  const baseSym = market.baseAssetSymbol ?? market.baseAsset;
  const debitAsset = side === 'BUY' ? quoteSym : baseSym;
  const creditAsset = side === 'BUY' ? baseSym : quoteSym;
  const debitAmount = side === 'BUY' ? notional : quantity;
  const creditAmount = side === 'BUY' ? quantity : notional;

  await ensureInitialDemoBalances(ctx.user.id);
  const db = getDb();
  const now = new Date();

  const orderRow = await db.transaction(async (tx) => {
    // Ensure rows exist & acquire row lock for transactional balance safety
    await tx
      .insert(demoAccountBalances)
      .values([
        {
          userId: ctx.user.id,
          assetSymbol: debitAsset,
          availableBalance: '0.00000000',
          reservedBalance: '0.00000000',
          isSimulated: true,
          balanceLabel: 'SIMULATED_DEMO_ONLY',
        },
        {
          userId: ctx.user.id,
          assetSymbol: creditAsset,
          availableBalance: '0.00000000',
          reservedBalance: '0.00000000',
          isSimulated: true,
          balanceLabel: 'SIMULATED_DEMO_ONLY',
        },
      ])
      .onConflictDoNothing();

    const lockedDebitRes = await tx.execute(
      sql`SELECT id, available_balance, reserved_balance FROM demo_account_balances WHERE user_id = ${ctx.user.id} AND asset_symbol = ${debitAsset} FOR UPDATE`,
    );
    const debitRow = lockedDebitRes.rows[0] as { id: string; available_balance: string; reserved_balance: string };
    const availDebit = Number(debitRow.available_balance);
    const reservedDebit = Number(debitRow.reserved_balance);

    if (availDebit + 1e-12 < debitAmount) {
      throw new ServiceError(
        400,
        'INSUFFICIENT_SIMULATED_BALANCE',
        `Insufficient simulated ${debitAsset} balance: available ${availDebit.toFixed(6)}, required ${debitAmount.toFixed(6)}.`,
      );
    }

    const nextAvailDebit = Math.max(0, Number((availDebit - debitAmount).toFixed(8)));
    const nextReservedDebit = isImmediateFill
      ? reservedDebit
      : Number((reservedDebit + debitAmount).toFixed(8));

    await tx
      .update(demoAccountBalances)
      .set({
        availableBalance: nextAvailDebit.toFixed(8),
        reservedBalance: nextReservedDebit.toFixed(8),
        updatedAt: now,
      })
      .where(eq(demoAccountBalances.id, debitRow.id));

    const [insertedOrder] = await tx
      .insert(demoSpotOrders)
      .values({
        userId: ctx.user.id,
        spotMarketId: market.id,
        isDemo: true,
        productType: 'SPOT',
        side,
        orderType,
        limitPrice: orderType === 'LIMIT' ? limitPrice!.toFixed(8) : null,
        executionPrice: executionPrice.toFixed(8),
        quantity: quantity.toFixed(8),
        filledQuantity: isImmediateFill ? quantity.toFixed(8) : '0.00000000',
        notionalDemoValue: notional.toFixed(8),
        reservedNotionalDemo: !isImmediateFill && side === 'BUY' ? notional.toFixed(8) : '0.00000000',
        reservedBaseQty: !isImmediateFill && side === 'SELL' ? quantity.toFixed(8) : '0.00000000',
        demoStatus: isImmediateFill ? 'DEMO_FILLED' : 'DEMO_OPEN',
        filledAt: isImmediateFill ? now : null,
        updatedAt: now,
      })
      .returning();

    if (isImmediateFill) {
      const lockedCreditRes = await tx.execute(
        sql`SELECT id, available_balance FROM demo_account_balances WHERE user_id = ${ctx.user.id} AND asset_symbol = ${creditAsset} FOR UPDATE`,
      );
      const creditRow = lockedCreditRes.rows[0] as { id: string; available_balance: string };
      const nextCreditAvail = Number((Number(creditRow.available_balance) + creditAmount).toFixed(8));

      await tx
        .update(demoAccountBalances)
        .set({ availableBalance: nextCreditAvail.toFixed(8), updatedAt: now })
        .where(eq(demoAccountBalances.id, creditRow.id));

      await tx.insert(demoPortfolioTransactions).values([
        {
          userId: ctx.user.id,
          spotMarketId: market.id,
          demoOrderId: insertedOrder.id,
          txType: 'ORDER_FILL_DEBIT',
          assetSymbol: debitAsset,
          amount: (-debitAmount).toFixed(8),
          balanceAfter: nextAvailDebit.toFixed(8),
          isSimulated: true,
          referenceNote: `Simulated ${side} ${orderType} fill debit (${market.symbolPair})`,
        },
        {
          userId: ctx.user.id,
          spotMarketId: market.id,
          demoOrderId: insertedOrder.id,
          txType: 'ORDER_FILL_CREDIT',
          assetSymbol: creditAsset,
          amount: creditAmount.toFixed(8),
          balanceAfter: nextCreditAvail.toFixed(8),
          isSimulated: true,
          referenceNote: `Simulated ${side} ${orderType} fill credit (${market.symbolPair})`,
        },
      ]);

      await createNotification(
        {
          recipientUserId: ctx.user.id,
          notificationType: 'DEMO_ORDER_FILLED',
          titleEn: `Demo Spot ${side} Filled: ${market.symbolPair}`,
          titleAr: `تنفيذ أمر فوري تجريبي (${side === 'BUY' ? 'شراء' : 'بيع'}): ${market.symbolPair}`,
          bodyEn: `Simulated order filled for ${quantity} ${baseSym} at $${executionPrice.toFixed(2)} (${notional.toFixed(2)} ${quoteSym} DEMO).`,
          bodyAr: `تم تنفيذ الأمر التجريبي بكمية ${quantity} ${baseSym} بسعر ${executionPrice.toFixed(2)}$ (محاكاة تجريبية فقط).`,
        },
        tx,
      );
    } else {
      await tx.insert(demoPortfolioTransactions).values({
        userId: ctx.user.id,
        spotMarketId: market.id,
        demoOrderId: insertedOrder.id,
        txType: 'ORDER_RESERVE',
        assetSymbol: debitAsset,
        amount: (-debitAmount).toFixed(8),
        balanceAfter: nextAvailDebit.toFixed(8),
        isSimulated: true,
        referenceNote: `Reserved simulated ${debitAsset} for open ${side} LIMIT order (${market.symbolPair})`,
      });
    }

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'customer-portal',
        actionName: isImmediateFill ? 'DEMO_SPOT_ORDER_FILLED' : 'DEMO_SPOT_ORDER_OPENED',
        targetEntityType: 'demo_spot_orders',
        targetEntityId: insertedOrder.id,
        outcome: 'SUCCESS',
        newValues: {
          symbolPair: market.symbolPair,
          side,
          orderType,
          quantity,
          executionPrice,
          status: insertedOrder.demoStatus,
          isDemo: true,
        },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return insertedOrder;
  });

  return {
    id: orderRow.id,
    spotMarketId: market.id,
    symbolPair: market.symbolPair,
    baseAssetSymbol: baseSym,
    quoteAssetSymbol: quoteSym,
    side: orderRow.side as 'BUY' | 'SELL',
    orderType: orderRow.orderType as 'LIMIT' | 'MARKET',
    quantity: Number(orderRow.quantity),
    filledQuantity: Number(orderRow.filledQuantity),
    limitPrice: orderRow.limitPrice ? Number(orderRow.limitPrice) : null,
    executionPrice: Number(orderRow.executionPrice),
    notionalDemoValue: Number(orderRow.notionalDemoValue),
    reservedNotionalDemo: Number(orderRow.reservedNotionalDemo),
    reservedBaseQty: Number(orderRow.reservedBaseQty),
    isDemo: true,
    productType: 'SPOT',
    status: orderRow.demoStatus,
    filledAt: orderRow.filledAt ? orderRow.filledAt.toISOString() : null,
    cancelledAt: orderRow.cancelledAt ? orderRow.cancelledAt.toISOString() : null,
    cancellationReason: orderRow.cancellationReason,
    createdAt: orderRow.createdAt.toISOString(),
  };
}

export async function cancelDemoSpotOrder(
  ctx: SyncedAuthIdentity,
  orderId: string,
  reason: string,
  meta: RequestMetadata,
): Promise<DemoSpotOrderRecord> {
  assertDemoOnlyRuntime();
  const db = getDb();
  const now = new Date();

  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        order: demoSpotOrders,
        market: spotMarkets,
      })
      .from(demoSpotOrders)
      .innerJoin(spotMarkets, eq(demoSpotOrders.spotMarketId, spotMarkets.id))
      .where(eq(demoSpotOrders.id, orderId))
      .limit(1);

    if (rows.length === 0) {
      throw new ServiceError(404, 'ORDER_NOT_FOUND', 'Demo spot order not found.');
    }

    const { order, market } = rows[0];
    if (order.userId !== ctx.user.id) {
      throw new ServiceError(403, 'ORDER_OWNERSHIP_REQUIRED', 'You can only cancel your own demo spot orders.');
    }
    if (order.demoStatus !== 'DEMO_OPEN' && order.demoStatus !== 'DEMO_ACCEPTED') {
      throw new ServiceError(
        400,
        'ORDER_NOT_CANCELLABLE',
        `Order in status '${order.demoStatus}' cannot be cancelled.`,
      );
    }

    const releaseAsset = order.side === 'BUY' ? market.quoteAssetSymbol : market.baseAssetSymbol;
    const releaseAmount =
      order.side === 'BUY' ? Number(order.reservedNotionalDemo) : Number(order.reservedBaseQty);

    if (releaseAmount > 0) {
      const balRes = await tx.execute(
        sql`SELECT id, available_balance, reserved_balance FROM demo_account_balances WHERE user_id = ${ctx.user.id} AND asset_symbol = ${releaseAsset} FOR UPDATE`,
      );
      if (balRes.rows.length > 0) {
        const bal = balRes.rows[0] as { id: string; available_balance: string; reserved_balance: string };
        const nextAvail = Number((Number(bal.available_balance) + releaseAmount).toFixed(8));
        const nextReserved = Math.max(0, Number((Number(bal.reserved_balance) - releaseAmount).toFixed(8)));

        await tx
          .update(demoAccountBalances)
          .set({
            availableBalance: nextAvail.toFixed(8),
            reservedBalance: nextReserved.toFixed(8),
            updatedAt: now,
          })
          .where(eq(demoAccountBalances.id, bal.id));

        await tx.insert(demoPortfolioTransactions).values({
          userId: ctx.user.id,
          spotMarketId: market.id,
          demoOrderId: order.id,
          txType: 'ORDER_CANCEL_RELEASE',
          assetSymbol: releaseAsset,
          amount: releaseAmount.toFixed(8),
          balanceAfter: nextAvail.toFixed(8),
          isSimulated: true,
          referenceNote: `Released reserved simulated ${releaseAsset} on cancellation (${market.symbolPair})`,
        });
      }
    }

    const cleanReason = cleanText(reason, 400) || 'Cancelled by customer';
    const [cancelled] = await tx
      .update(demoSpotOrders)
      .set({
        demoStatus: 'DEMO_CANCELLED',
        reservedNotionalDemo: '0.00000000',
        reservedBaseQty: '0.00000000',
        cancelledAt: now,
        cancellationReason: cleanReason,
        updatedAt: now,
      })
      .where(eq(demoSpotOrders.id, order.id))
      .returning();

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'customer-portal',
        actionName: 'DEMO_SPOT_ORDER_CANCELLED',
        targetEntityType: 'demo_spot_orders',
        targetEntityId: order.id,
        outcome: 'SUCCESS',
        justification: cleanReason,
        newValues: { status: 'DEMO_CANCELLED', releaseAsset, releaseAmount },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return { cancelled, market };
  });

  return {
    id: updated.cancelled.id,
    spotMarketId: updated.market.id,
    symbolPair: updated.market.symbolPair,
    baseAssetSymbol: updated.market.baseAssetSymbol,
    quoteAssetSymbol: updated.market.quoteAssetSymbol,
    side: updated.cancelled.side as 'BUY' | 'SELL',
    orderType: updated.cancelled.orderType as 'LIMIT' | 'MARKET',
    quantity: Number(updated.cancelled.quantity),
    filledQuantity: Number(updated.cancelled.filledQuantity),
    limitPrice: updated.cancelled.limitPrice ? Number(updated.cancelled.limitPrice) : null,
    executionPrice: Number(updated.cancelled.executionPrice),
    notionalDemoValue: Number(updated.cancelled.notionalDemoValue),
    reservedNotionalDemo: 0,
    reservedBaseQty: 0,
    isDemo: true,
    productType: 'SPOT',
    status: updated.cancelled.demoStatus,
    cancelledAt: updated.cancelled.cancelledAt ? updated.cancelled.cancelledAt.toISOString() : null,
    cancellationReason: updated.cancelled.cancellationReason,
    createdAt: updated.cancelled.createdAt.toISOString(),
  };
}

export async function simulateFillOpenDemoOrder(
  ctx: SyncedAuthIdentity,
  orderId: string,
  meta: RequestMetadata,
): Promise<DemoSpotOrderRecord> {
  assertDemoOnlyRuntime();
  await assertEligibleCustomerAccount(ctx);
  const db = getDb();
  const now = new Date();

  const existing = await db
    .select({
      order: demoSpotOrders,
      market: spotMarkets,
    })
    .from(demoSpotOrders)
    .innerJoin(spotMarkets, eq(demoSpotOrders.spotMarketId, spotMarkets.id))
    .where(eq(demoSpotOrders.id, orderId))
    .limit(1);

  if (existing.length === 0) {
    throw new ServiceError(404, 'ORDER_NOT_FOUND', 'Demo spot order not found.');
  }
  const { order, market } = existing[0];
  if (order.userId !== ctx.user.id) {
    throw new ServiceError(403, 'ORDER_OWNERSHIP_REQUIRED', 'Cannot fill another customer order.');
  }
  if (order.demoStatus !== 'DEMO_OPEN' && order.demoStatus !== 'DEMO_ACCEPTED') {
    throw new ServiceError(400, 'ORDER_NOT_OPEN', `Order status '${order.demoStatus}' is not open.`);
  }

  // Revalidate market + Phase 3 certificate eligibility strictly before executing simulated fill
  await getMarketDetailWithOrderBook(market.symbolPair, ctx.user.id);

  const qty = Number(order.quantity);
  const price = Number(order.executionPrice);
  const notional = Number((qty * price).toFixed(8));
  const debitAsset = order.side === 'BUY' ? market.quoteAssetSymbol : market.baseAssetSymbol;
  const creditAsset = order.side === 'BUY' ? market.baseAssetSymbol : market.quoteAssetSymbol;
  const debitAmount = order.side === 'BUY' ? Number(order.reservedNotionalDemo || notional) : Number(order.reservedBaseQty || qty);
  const creditAmount = order.side === 'BUY' ? qty : notional;

  const filled = await db.transaction(async (tx) => {
    const debitRes = await tx.execute(
      sql`SELECT id, available_balance, reserved_balance FROM demo_account_balances WHERE user_id = ${ctx.user.id} AND asset_symbol = ${debitAsset} FOR UPDATE`,
    );
    const debitRow = debitRes.rows[0] as { id: string; available_balance: string; reserved_balance: string } | undefined;
    if (!debitRow || Number(debitRow.reserved_balance) + 1e-12 < debitAmount) {
      throw new ServiceError(400, 'RESERVED_BALANCE_MISMATCH', 'Reserved simulated balance insufficient to settle order.');
    }

    const nextReserved = Math.max(0, Number((Number(debitRow.reserved_balance) - debitAmount).toFixed(8)));
    await tx
      .update(demoAccountBalances)
      .set({ reservedBalance: nextReserved.toFixed(8), updatedAt: now })
      .where(eq(demoAccountBalances.id, debitRow.id));

    await tx
      .insert(demoAccountBalances)
      .values({
        userId: ctx.user.id,
        assetSymbol: creditAsset,
        availableBalance: '0.00000000',
        reservedBalance: '0.00000000',
        isSimulated: true,
        balanceLabel: 'SIMULATED_DEMO_ONLY',
      })
      .onConflictDoNothing();

    const creditRes = await tx.execute(
      sql`SELECT id, available_balance FROM demo_account_balances WHERE user_id = ${ctx.user.id} AND asset_symbol = ${creditAsset} FOR UPDATE`,
    );
    const creditRow = creditRes.rows[0] as { id: string; available_balance: string };
    const nextCreditAvail = Number((Number(creditRow.available_balance) + creditAmount).toFixed(8));

    await tx
      .update(demoAccountBalances)
      .set({ availableBalance: nextCreditAvail.toFixed(8), updatedAt: now })
      .where(eq(demoAccountBalances.id, creditRow.id));

    const [updatedOrder] = await tx
      .update(demoSpotOrders)
      .set({
        demoStatus: 'DEMO_FILLED',
        filledQuantity: qty.toFixed(8),
        reservedNotionalDemo: '0.00000000',
        reservedBaseQty: '0.00000000',
        filledAt: now,
        updatedAt: now,
      })
      .where(eq(demoSpotOrders.id, order.id))
      .returning();

    await tx.insert(demoPortfolioTransactions).values([
      {
        userId: ctx.user.id,
        spotMarketId: market.id,
        demoOrderId: order.id,
        txType: 'ORDER_FILL_DEBIT',
        assetSymbol: debitAsset,
        amount: (-debitAmount).toFixed(8),
        balanceAfter: Number(debitRow.available_balance).toFixed(8),
        isSimulated: true,
        referenceNote: `Simulated LIMIT fill settlement debit (${market.symbolPair})`,
      },
      {
        userId: ctx.user.id,
        spotMarketId: market.id,
        demoOrderId: order.id,
        txType: 'ORDER_FILL_CREDIT',
        assetSymbol: creditAsset,
        amount: creditAmount.toFixed(8),
        balanceAfter: nextCreditAvail.toFixed(8),
        isSimulated: true,
        referenceNote: `Simulated LIMIT fill credit (${market.symbolPair})`,
      },
    ]);

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'customer-portal',
        actionName: 'DEMO_LIMIT_ORDER_SIMULATED_FILL',
        targetEntityType: 'demo_spot_orders',
        targetEntityId: order.id,
        outcome: 'SUCCESS',
        newValues: { symbolPair: market.symbolPair, debitAsset, creditAsset, creditAmount },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return updatedOrder;
  });

  return {
    id: filled.id,
    spotMarketId: market.id,
    symbolPair: market.symbolPair,
    baseAssetSymbol: market.baseAssetSymbol,
    quoteAssetSymbol: market.quoteAssetSymbol,
    side: filled.side as 'BUY' | 'SELL',
    orderType: filled.orderType as 'LIMIT' | 'MARKET',
    quantity: Number(filled.quantity),
    filledQuantity: Number(filled.filledQuantity),
    limitPrice: filled.limitPrice ? Number(filled.limitPrice) : null,
    executionPrice: Number(filled.executionPrice),
    notionalDemoValue: Number(filled.notionalDemoValue),
    reservedNotionalDemo: 0,
    reservedBaseQty: 0,
    isDemo: true,
    productType: 'SPOT',
    status: filled.demoStatus,
    filledAt: filled.filledAt ? filled.filledAt.toISOString() : null,
    createdAt: filled.createdAt.toISOString(),
  };
}

export async function listCustomerDemoOrders(userId: string, statusFilter?: string): Promise<DemoSpotOrderRecord[]> {
  assertDemoOnlyRuntime();
  const db = getDb();
  const conds = [eq(demoSpotOrders.userId, userId)];
  if (statusFilter && statusFilter !== 'ALL') {
    conds.push(eq(demoSpotOrders.demoStatus, statusFilter));
  }

  const rows = await db
    .select({
      order: demoSpotOrders,
      market: spotMarkets,
    })
    .from(demoSpotOrders)
    .innerJoin(spotMarkets, eq(demoSpotOrders.spotMarketId, spotMarkets.id))
    .where(and(...conds))
    .orderBy(desc(demoSpotOrders.createdAt))
    .limit(100);

  return rows.map(({ order, market }) => ({
    id: order.id,
    spotMarketId: market.id,
    symbolPair: market.symbolPair,
    baseAssetSymbol: market.baseAssetSymbol,
    quoteAssetSymbol: market.quoteAssetSymbol,
    side: order.side as 'BUY' | 'SELL',
    orderType: order.orderType as 'LIMIT' | 'MARKET',
    quantity: Number(order.quantity),
    filledQuantity: Number(order.filledQuantity),
    limitPrice: order.limitPrice ? Number(order.limitPrice) : null,
    executionPrice: Number(order.executionPrice),
    notionalDemoValue: Number(order.notionalDemoValue),
    reservedNotionalDemo: Number(order.reservedNotionalDemo),
    reservedBaseQty: Number(order.reservedBaseQty),
    isDemo: true,
    productType: 'SPOT',
    status: order.demoStatus,
    filledAt: order.filledAt ? order.filledAt.toISOString() : null,
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    cancellationReason: order.cancellationReason,
    createdAt: order.createdAt.toISOString(),
  }));
}

export async function toggleCustomerWatchlist(
  ctx: SyncedAuthIdentity,
  spotMarketId: string,
  add: boolean,
): Promise<{ spotMarketId: string; watchlisted: boolean }> {
  const db = getDb();
  const mRows = await db.select({ id: spotMarkets.id }).from(spotMarkets).where(eq(spotMarkets.id, spotMarketId)).limit(1);
  if (mRows.length === 0) {
    throw new ServiceError(404, 'MARKET_NOT_FOUND', 'Spot market not found.');
  }
  if (add) {
    await db
      .insert(customerWatchlists)
      .values({ userId: ctx.user.id, spotMarketId })
      .onConflictDoNothing();
    return { spotMarketId, watchlisted: true };
  }
  await db
    .delete(customerWatchlists)
    .where(and(eq(customerWatchlists.userId, ctx.user.id), eq(customerWatchlists.spotMarketId, spotMarketId)));
  return { spotMarketId, watchlisted: false };
}

export async function getCustomerAccountOverview(ctx: SyncedAuthIdentity): Promise<CustomerAccountOverview> {
  const db = getDb();

  const [userRows, kycRows, prefRows, activityRows] = await Promise.all([
    db.select().from(users).where(eq(users.id, ctx.user.id)).limit(1),
    db
      .select()
      .from(kycVerifications)
      .where(eq(kycVerifications.userId, ctx.user.id))
      .orderBy(desc(kycVerifications.createdAt))
      .limit(1),
    db
      .select()
      .from(customerProfilesPreferences)
      .where(eq(customerProfilesPreferences.userId, ctx.user.id))
      .limit(1),
    db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.actorUserId, ctx.user.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(30),
  ]);

  const u = userRows[0];
  const k = kycRows[0];
  const p = prefRows[0];

  return {
    user: {
      id: u.id,
      email: u.email,
      emailVerified: u.emailVerified,
      fullName: u.fullName,
      preferredLocale: u.preferredLocale,
      accountStatus: u.accountStatus,
      jurisdictionCode: u.jurisdictionCode,
      mfaEnrolled: u.mfaEnrolled,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
    },
    kyc: {
      latestId: k?.id ?? null,
      status: k?.status ?? 'NOT_SUBMITTED',
      verificationType: k?.verificationType ?? null,
      jurisdictionCode: k?.jurisdictionCode ?? null,
      sanctionsScreenStatus: k?.sanctionsScreenStatus ?? null,
      decisionNotes: k?.decisionNotes ?? null,
      reviewedAt: k?.reviewedAt ? k.reviewedAt.toISOString() : null,
      createdAt: k?.createdAt ? k.createdAt.toISOString() : null,
    },
    preferences: {
      defaultQuoteCurrency: p?.defaultQuoteCurrency ?? 'USDC',
      orderFillNotifications: p?.orderFillNotifications ?? true,
      certificateStatusAlerts: p?.certificateStatusAlerts ?? true,
      securityAlerts: p?.securityAlerts ?? true,
      demoAcknowledgedAt: p?.demoAcknowledgedAt ? p.demoAcknowledgedAt.toISOString() : null,
    },
    recentActivity: activityRows.map((r) => ({
      id: r.id,
      eventUuid: r.eventUuid,
      actorRoleCode: r.actorRoleCode,
      moduleBoundary: r.moduleBoundary,
      actionName: r.actionName,
      targetEntityType: r.targetEntityType,
      targetEntityId: r.targetEntityId,
      outcome: r.outcome,
      justification: r.justification,
      requestCorrelationId: r.requestCorrelationId,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function updateCustomerAccountSettings(
  ctx: SyncedAuthIdentity,
  input: {
    fullName?: string;
    preferredLocale?: 'en' | 'ar';
    jurisdictionCode?: string;
    mfaEnrolled?: boolean;
    orderFillNotifications?: boolean;
    certificateStatusAlerts?: boolean;
    securityAlerts?: boolean;
    acknowledgeDemoMode?: boolean;
  },
  meta: RequestMetadata,
): Promise<CustomerAccountOverview> {
  const db = getDb();
  const now = new Date();
  const cleanName = input.fullName !== undefined ? cleanText(input.fullName, 160) : undefined;
  const cleanJurisdiction =
    input.jurisdictionCode !== undefined
      ? input.jurisdictionCode.trim().toUpperCase().slice(0, 2)
      : undefined;

  if (cleanJurisdiction !== undefined && cleanJurisdiction !== '' && !/^[A-Z]{2}$/.test(cleanJurisdiction)) {
    throw new ServiceError(400, 'INVALID_JURISDICTION', 'jurisdictionCode must be a 2-letter ISO country code.');
  }

  await db.transaction(async (tx) => {
    const userUpdates: Record<string, unknown> = { updatedAt: now };
    if (cleanName !== undefined) userUpdates.fullName = cleanName;
    if (input.preferredLocale === 'en' || input.preferredLocale === 'ar') {
      userUpdates.preferredLocale = input.preferredLocale;
    }
    if (cleanJurisdiction !== undefined && cleanJurisdiction !== '') {
      userUpdates.jurisdictionCode = cleanJurisdiction;
    }
    if (typeof input.mfaEnrolled === 'boolean') {
      userUpdates.mfaEnrolled = input.mfaEnrolled;
    }

    await tx.update(users).set(userUpdates).where(eq(users.id, ctx.user.id));

    await tx
      .insert(customerProfilesPreferences)
      .values({
        userId: ctx.user.id,
        defaultQuoteCurrency: 'USDC',
        orderFillNotifications: input.orderFillNotifications ?? true,
        certificateStatusAlerts: input.certificateStatusAlerts ?? true,
        securityAlerts: input.securityAlerts ?? true,
        demoAcknowledgedAt: input.acknowledgeDemoMode ? now : null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: customerProfilesPreferences.userId,
        set: {
          orderFillNotifications: input.orderFillNotifications ?? undefined,
          certificateStatusAlerts: input.certificateStatusAlerts ?? undefined,
          securityAlerts: input.securityAlerts ?? undefined,
          demoAcknowledgedAt: input.acknowledgeDemoMode ? now : undefined,
          updatedAt: now,
        },
      });

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'customer-portal',
        actionName: 'CUSTOMER_ACCOUNT_SETTINGS_UPDATED',
        targetEntityType: 'users',
        targetEntityId: ctx.user.id,
        outcome: 'SUCCESS',
        newValues: {
          preferredLocale: input.preferredLocale,
          mfaEnrolled: input.mfaEnrolled,
          jurisdictionCode: cleanJurisdiction,
        },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );
  });

  return getCustomerAccountOverview(ctx);
}

export async function submitCustomerKycRequest(
  ctx: SyncedAuthIdentity,
  input: {
    verificationType?: 'INDIVIDUAL' | 'INSTITUTIONAL';
    jurisdictionCode: string;
    fullName?: string;
    documentMetadataId?: string | null;
  },
  meta: RequestMetadata,
) {
  const db = getDb();
  const jurisdictionCode = String(input.jurisdictionCode ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(jurisdictionCode)) {
    throw new ServiceError(400, 'INVALID_JURISDICTION', '2-letter ISO jurisdictionCode is required for KYC submission.');
  }
  const verificationType = input.verificationType === 'INSTITUTIONAL' ? 'INSTITUTIONAL' : 'INDIVIDUAL';
  const docId = input.documentMetadataId ? String(input.documentMetadataId).trim() : null;

  const created = await db.transaction(async (tx) => {
    if (input.fullName) {
      await tx
        .update(users)
        .set({ fullName: cleanText(input.fullName, 160), jurisdictionCode, updatedAt: new Date() })
        .where(eq(users.id, ctx.user.id));
    }

    const [inserted] = await tx
      .insert(kycVerifications)
      .values({
        userId: ctx.user.id,
        verificationType,
        status: 'SUBMITTED',
        jurisdictionCode,
        sanctionsScreenStatus: 'PENDING',
        documentMetadataId: docId,
      })
      .returning();

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'compliance-audit',
        actionName: 'CUSTOMER_KYC_SUBMITTED',
        targetEntityType: 'kyc_verifications',
        targetEntityId: inserted.id,
        outcome: 'SUCCESS',
        justification: 'Customer submitted KYC request for human Compliance Officer review.',
        newValues: { verificationType, jurisdictionCode, status: 'SUBMITTED' },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return inserted;
  });

  return created;
}

// ----------------------------------------------------------------------------
// ADMIN OPERATIONS & GOVERNANCE INTEGRATION (RBAC ENFORCED)
// ----------------------------------------------------------------------------

export async function listAdminExchangeOperations(ctx: SyncedAuthIdentity) {
  const canActivate = ctx.permissions.includes('spot_market:activate');
  const canSupport = ctx.permissions.includes('exchange:support_read') || ctx.permissions.includes('kyc:read');
  if (!canActivate && !canSupport) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Insufficient permissions for exchange admin operations.');
  }

  const db = getDb();
  const [markets, approvedApps, kycRows, recentOrders, customerRows] = await Promise.all([
    listMarketsWithLiveRevalidation({ includeIneligible: true }),
    db
      .select({
        id: listingApplications.id,
        referenceNumber: listingApplications.referenceNumber,
        projectName: listingApplications.projectName,
        assetSymbol: listingApplications.assetSymbol,
        blockchainNetwork: listingApplications.blockchainNetwork,
        contractAddress: listingApplications.contractAddress,
        halalCertificateId: listingApplications.halalCertificateId,
        externalCertNumber: listingApplications.externalCertNumber,
        applicationStatus: listingApplications.applicationStatus,
        finalDecisionAt: listingApplications.finalDecisionAt,
      })
      .from(listingApplications)
      .where(eq(listingApplications.applicationStatus, 'APPROVED'))
      .orderBy(desc(listingApplications.finalDecisionAt)),
    canSupport
      ? db
          .select({
            kyc: kycVerifications,
            userEmail: users.email,
            userFullName: users.fullName,
          })
          .from(kycVerifications)
          .innerJoin(users, eq(kycVerifications.userId, users.id))
          .orderBy(desc(kycVerifications.createdAt))
          .limit(50)
      : Promise.resolve([]),
    canSupport
      ? db
          .select({
            order: demoSpotOrders,
            symbolPair: spotMarkets.symbolPair,
            userEmail: users.email,
          })
          .from(demoSpotOrders)
          .innerJoin(spotMarkets, eq(demoSpotOrders.spotMarketId, spotMarkets.id))
          .innerJoin(users, eq(demoSpotOrders.userId, users.id))
          .orderBy(desc(demoSpotOrders.createdAt))
          .limit(50)
      : Promise.resolve([]),
    canSupport
      ? db
          .select({
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            accountStatus: users.accountStatus,
            jurisdictionCode: users.jurisdictionCode,
            emailVerified: users.emailVerified,
            createdAt: users.createdAt,
          })
          .from(users)
          .orderBy(desc(users.createdAt))
          .limit(50)
      : Promise.resolve([]),
  ]);

  return {
    canActivateMarkets: canActivate,
    canSupportRead: canSupport,
    canDecideKyc: ctx.permissions.includes('kyc:decide'),
    markets,
    approvedListingsAwaitingMarket: approvedApps.filter(
      (app) => !markets.some((m) => m.listingApplicationId === app.id),
    ),
    kycQueue: kycRows.map(({ kyc, userEmail, userFullName }) => ({
      id: kyc.id,
      userId: kyc.userId,
      userEmail,
      userFullName,
      verificationType: kyc.verificationType,
      status: kyc.status,
      jurisdictionCode: kyc.jurisdictionCode,
      sanctionsScreenStatus: kyc.sanctionsScreenStatus,
      decisionNotes: kyc.decisionNotes,
      reviewedAt: kyc.reviewedAt ? kyc.reviewedAt.toISOString() : null,
      createdAt: kyc.createdAt.toISOString(),
    })),
    recentDemoOrders: recentOrders.map(({ order, symbolPair, userEmail }) => ({
      id: order.id,
      userId: order.userId,
      userEmail,
      symbolPair,
      side: order.side,
      orderType: order.orderType,
      quantity: Number(order.quantity),
      executionPrice: Number(order.executionPrice),
      notionalDemoValue: Number(order.notionalDemoValue),
      status: order.demoStatus,
      isDemo: true,
      createdAt: order.createdAt.toISOString(),
    })),
    customers: customerRows.map((c) => ({
      ...c,
      createdAt: c.createdAt.toISOString(),
    })),
  };
}

export async function activateOrUpdateDemoSpotMarket(
  ctx: SyncedAuthIdentity,
  input: {
    listingApplicationId?: string;
    marketId?: string;
    symbolPair?: string;
    quoteAssetSymbol?: string;
    referencePrice?: number;
    minOrderQty?: number;
    priceTickSize?: number;
    activationStatus: SpotMarketActivationStatus;
    activationNotes: string;
  },
  meta: RequestMetadata,
): Promise<DemoSpotMarket> {
  assertDemoOnlyRuntime();
  if (!ctx.permissions.includes('spot_market:activate')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Missing spot_market:activate permission.');
  }
  const notes = cleanText(input.activationNotes, 1000);
  if (notes.length < 10) {
    throw new ServiceError(400, 'ACTIVATION_NOTES_REQUIRED', 'activationNotes (>= 10 chars) is required for auditability.');
  }

  const validStatuses: SpotMarketActivationStatus[] = [
    'PENDING_ACTIVATION',
    'DEMO_ACTIVE',
    'PAUSED',
    'SUSPENDED',
    'DELISTED',
  ];
  if (!validStatuses.includes(input.activationStatus)) {
    throw new ServiceError(400, 'INVALID_ACTIVATION_STATUS', 'Unsupported activationStatus.');
  }

  const db = getDb();
  const now = new Date();

  // Case A: Activate market explicitly from an APPROVED Phase 4 Listing Application
  if (input.listingApplicationId) {
    const appRows = await db
      .select()
      .from(listingApplications)
      .where(eq(listingApplications.id, input.listingApplicationId))
      .limit(1);

    if (appRows.length === 0) {
      throw new ServiceError(404, 'APPLICATION_NOT_FOUND', 'Listing application not found.');
    }
    const app = appRows[0];
    if (app.applicationStatus !== 'APPROVED') {
      throw new ServiceError(
        422,
        'LISTING_NOT_APPROVED',
        `Only APPROVED Phase 4 listing applications can be activated (current status: ${app.applicationStatus}).`,
      );
    }
    if (!app.halalCertificateId) {
      throw new ServiceError(422, 'CERTIFICATE_REQUIRED', 'Approved listing application lacks halalCertificateId.');
    }

    // Revalidate certificate + exact network/contract identity + 5 pillars + zero critical risks
    const certEligibility = await evaluateListingEligibility({ certificateId: app.halalCertificateId });
    if (!certEligibility.eligible || !certEligibility.certificate) {
      throw new ServiceError(
        422,
        'CERTIFICATE_INELIGIBLE',
        certEligibility.disqualificationReason ?? 'Certificate is not verified active.',
      );
    }
    if (
      normalizeNetwork(certEligibility.certificate.blockchainNetwork) !== normalizeNetwork(app.blockchainNetwork) ||
      normalizeAddress(certEligibility.certificate.contractAddress) !== normalizeAddress(app.contractAddress)
    ) {
      throw new ServiceError(
        422,
        'IDENTITY_MISMATCH',
        'Listing blockchainNetwork / contractAddress does not match authoritative Phase 3 certificate.',
      );
    }

    const pillars = await db
      .select()
      .from(listingPillarAssessments)
      .where(eq(listingPillarAssessments.applicationId, app.id));
    if (pillars.length < 5 || pillars.some((p) => p.assessmentOutcome !== 'PASS' && p.assessmentOutcome !== 'PASS_WITH_CONDITIONS')) {
      throw new ServiceError(422, 'PILLARS_NOT_PASSED', 'All 5 due-diligence pillars must hold PASS or PASS_WITH_CONDITIONS.');
    }

    const criticalRisks = await db
      .select({ id: listingRiskRegister.id })
      .from(listingRiskRegister)
      .where(
        and(
          eq(listingRiskRegister.applicationId, app.id),
          eq(listingRiskRegister.severity, 'CRITICAL'),
          inArray(listingRiskRegister.riskStatus, ['OPEN', 'MITIGATION_REQUIRED', 'IN_PROGRESS', 'PENDING_VERIFICATION']),
        ),
      );
    if (criticalRisks.length > 0) {
      throw new ServiceError(422, 'OPEN_CRITICAL_RISKS', 'Cannot activate market with unresolved CRITICAL risk register items.');
    }

    const quoteSym = (input.quoteAssetSymbol || 'USDC').toUpperCase();
    const pair = input.symbolPair?.trim().toUpperCase() || `${app.assetSymbol}/${quoteSym}`;
    const refPrice = Number(input.referencePrice);
    const minQty = Number(input.minOrderQty ?? 1);
    const tick = Number(input.priceTickSize ?? 0.01);

    if (!Number.isFinite(refPrice) || refPrice <= 0 || !Number.isFinite(minQty) || minQty <= 0) {
      throw new ServiceError(400, 'INVALID_MARKET_PARAMS', 'Positive simulated referencePrice and minOrderQty are required.');
    }

    const [createdMarket] = await db
      .insert(spotMarkets)
      .values({
        symbolPair: pair,
        baseAssetSymbol: app.assetSymbol,
        quoteAssetSymbol: quoteSym,
        halalCertificateId: app.halalCertificateId,
        listingApplicationId: app.id,
        marketMode: 'DEMO_ONLY',
        productType: 'SPOT',
        activationStatus: input.activationStatus,
        activatedByUserId: ctx.user.id,
        activatedAt: now,
        activationNotes: notes,
        isSimulatedBenchmark: true,
        marketDataSource: 'SIMULATED_DEMO_REFERENCE',
        referencePrice: refPrice.toFixed(8),
        change24hPct: '0.0000',
        demoVolume24h: '0.00000000',
        high24h: refPrice.toFixed(8),
        low24h: refPrice.toFixed(8),
        priceSeriesJson: defaultSimulatedSeries(refPrice),
        minOrderQty: minQty.toFixed(8),
        priceTickSize: tick.toFixed(8),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: spotMarkets.symbolPair,
        set: {
          listingApplicationId: app.id,
          halalCertificateId: app.halalCertificateId,
          activationStatus: input.activationStatus,
          activatedByUserId: ctx.user.id,
          activatedAt: now,
          activationNotes: notes,
          referencePrice: refPrice.toFixed(8),
          updatedAt: now,
        },
      })
      .returning();

    await appendAuditLog({
      actorUserId: ctx.user.id,
      actorFirebaseUid: ctx.user.firebaseUid,
      actorRoleCode: ctx.roles[0],
      moduleBoundary: 'admin-console',
      actionName: 'DEMO_SPOT_MARKET_ACTIVATED',
      targetEntityType: 'spot_markets',
      targetEntityId: createdMarket.id,
      outcome: 'SUCCESS',
      justification: notes,
      newValues: {
        symbolPair: createdMarket.symbolPair,
        listingApplicationId: app.id,
        activationStatus: input.activationStatus,
        marketMode: 'DEMO_ONLY',
      },
      ipAddress: meta.ipAddress ?? null,
      requestCorrelationId: meta.correlationId,
    });

    const all = await listMarketsWithLiveRevalidation({ includeIneligible: true });
    return all.find((m) => m.id === createdMarket.id)!;
  }

  // Case B: Update existing spot_markets status (requires explicit marketId or symbolPair)
  if (!input.marketId && !input.symbolPair) {
    throw new ServiceError(400, 'MARKET_TARGET_REQUIRED', 'listingApplicationId or marketId is required.');
  }

  const targetRows = await db
    .select()
    .from(spotMarkets)
    .where(input.marketId ? eq(spotMarkets.id, input.marketId) : eq(spotMarkets.symbolPair, input.symbolPair!))
    .limit(1);

  if (targetRows.length === 0) {
    throw new ServiceError(404, 'MARKET_NOT_FOUND', 'Spot market not found.');
  }
  const existingMarket = targetRows[0];

  if (input.activationStatus === 'DEMO_ACTIVE') {
    const certCheck = await evaluateListingEligibility({ certificateId: existingMarket.halalCertificateId });
    if (!certCheck.eligible) {
      throw new ServiceError(
        422,
        'CERTIFICATE_INELIGIBLE',
        certCheck.disqualificationReason ?? 'Cannot activate market without verified active certificate.',
      );
    }
  }

  const [updatedMarket] = await db
    .update(spotMarkets)
    .set({
      activationStatus: input.activationStatus,
      activatedByUserId: ctx.user.id,
      activatedAt: input.activationStatus === 'DEMO_ACTIVE' ? now : existingMarket.activatedAt,
      activationNotes: notes,
      updatedAt: now,
    })
    .where(eq(spotMarkets.id, existingMarket.id))
    .returning();

  await appendAuditLog({
    actorUserId: ctx.user.id,
    actorFirebaseUid: ctx.user.firebaseUid,
    actorRoleCode: ctx.roles[0],
    moduleBoundary: 'admin-console',
    actionName: 'DEMO_SPOT_MARKET_STATUS_UPDATED',
    targetEntityType: 'spot_markets',
    targetEntityId: updatedMarket.id,
    outcome: 'SUCCESS',
    justification: notes,
    previousValues: { activationStatus: existingMarket.activationStatus },
    newValues: { activationStatus: updatedMarket.activationStatus },
    ipAddress: meta.ipAddress ?? null,
    requestCorrelationId: meta.correlationId,
  });

  const all = await listMarketsWithLiveRevalidation({ includeIneligible: true });
  return all.find((m) => m.id === updatedMarket.id)!;
}

export async function decideCustomerKycAdmin(
  ctx: SyncedAuthIdentity,
  kycId: string,
  decision: 'APPROVED' | 'REJECTED' | 'UNDER_REVIEW',
  notes: string,
  meta: RequestMetadata,
) {
  if (!ctx.permissions.includes('kyc:decide')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Only authorized Compliance Officers with kyc:decide may decide KYC.');
  }
  const cleanNotes = cleanText(notes, 1000);
  if (cleanNotes.length < 10) {
    throw new ServiceError(400, 'DECISION_NOTES_REQUIRED', 'decisionNotes (>= 10 chars) is required.');
  }

  const db = getDb();
  const rows = await db.select().from(kycVerifications).where(eq(kycVerifications.id, kycId)).limit(1);
  if (rows.length === 0) {
    throw new ServiceError(404, 'KYC_NOT_FOUND', 'KYC verification record not found.');
  }
  const kyc = rows[0];
  if (kyc.userId === ctx.user.id) {
    throw new ServiceError(403, 'SEPARATION_OF_DUTIES_VIOLATION', 'Compliance Officer cannot approve/reject their own KYC.');
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(kycVerifications)
      .set({
        status: decision,
        sanctionsScreenStatus: decision === 'APPROVED' ? 'CLEARED' : decision === 'REJECTED' ? 'FLAGGED' : 'PENDING',
        reviewedByUserId: ctx.user.id,
        decisionNotes: cleanNotes,
        reviewedAt: now,
      })
      .where(eq(kycVerifications.id, kycId))
      .returning();

    await createNotification(
      {
        recipientUserId: kyc.userId,
        notificationType: 'KYC_STATUS_UPDATED',
        titleEn: `Account Verification Status: ${decision}`,
        titleAr: `تحديث حالة التحقق من الهوية: ${decision}`,
        bodyEn: cleanNotes,
        bodyAr: cleanNotes,
      },
      tx,
    );

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'compliance-audit',
        actionName: `KYC_${decision}`,
        targetEntityType: 'kyc_verifications',
        targetEntityId: kycId,
        outcome: 'SUCCESS',
        justification: cleanNotes,
        previousValues: { status: kyc.status },
        newValues: { status: decision },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return row;
  });

  return updated;
}

export async function getExecutiveDashboardStats(ctx: SyncedAuthIdentity) {
  if (!ctx.permissions.some((p) => ['audit:read', 'rbac:read', 'exchange:support_read', 'listing:admin'].includes(p))) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Insufficient permissions for executive dashboard overview.');
  }
  const db = getDb();
  const [usersCount, listingsCount, certsCount, marketsCount, ordersCount, kycCount] = await Promise.all([
    db.select({ count: sql`count(*)` }).from(users),
    db.select({ count: sql`count(*)` }).from(listingApplications),
    db.select({ count: sql`count(*)` }).from(halalCertificates),
    db.select({ count: sql`count(*)` }).from(spotMarkets),
    db.select({ count: sql`count(*)` }).from(demoSpotOrders),
    db.select({ count: sql`count(*)` }).from(kycVerifications),
  ]);

  return {
    executionMode: 'DEMO_ONLY',
    custodyEnabled: false,
    marginEnabled: false,
    totals: {
      users: Number(usersCount[0]?.count ?? 0),
      listingApplications: Number(listingsCount[0]?.count ?? 0),
      halalCertificates: Number(certsCount[0]?.count ?? 0),
      spotMarkets: Number(marketsCount[0]?.count ?? 0),
      demoOrders: Number(ordersCount[0]?.count ?? 0),
      kycSubmissions: Number(kycCount[0]?.count ?? 0),
    },
    systemHealth: 'OPERATIONAL',
    timestamp: new Date().toISOString(),
  };
}

export async function updateUserAccountStatusAdmin(
  ctx: SyncedAuthIdentity,
  targetUserId: string,
  newStatus: 'ACTIVE' | 'SUSPENDED' | 'RESTRICTED',
  reason: string,
  meta: RequestMetadata,
) {
  if (!ctx.permissions.includes('rbac:assign') && !ctx.permissions.includes('listing:admin')) {
    throw new ServiceError(403, 'RBAC_FORBIDDEN', 'Insufficient permissions to update user account status.');
  }
  const cleanReason = cleanText(reason, 500);
  if (cleanReason.length < 10) {
    throw new ServiceError(400, 'REASON_REQUIRED', 'Detailed audit justification (>= 10 chars) is required.');
  }
  if (targetUserId === ctx.user.id) {
    throw new ServiceError(403, 'SELF_MODIFICATION_PROHIBITED', 'Administrators cannot modify their own account status.');
  }

  const db = getDb();
  const now = new Date();

  const updated = await db.transaction(async (tx) => {
    const [user] = await tx.update(users).set({ accountStatus: newStatus, updatedAt: now }).where(eq(users.id, targetUserId)).returning();
    if (!user) {
      throw new ServiceError(404, 'USER_NOT_FOUND', 'Target user account not found.');
    }

    await appendAuditLog(
      {
        actorUserId: ctx.user.id,
        actorFirebaseUid: ctx.user.firebaseUid,
        actorRoleCode: ctx.roles[0],
        moduleBoundary: 'admin-console',
        actionName: `USER_ACCOUNT_STATUS_${newStatus}`,
        targetEntityType: 'users',
        targetEntityId: targetUserId,
        outcome: 'SUCCESS',
        justification: cleanReason,
        newValues: { accountStatus: newStatus },
        ipAddress: meta.ipAddress ?? null,
        requestCorrelationId: meta.correlationId,
      },
      tx,
    );

    return user;
  });

  return updated;
}

