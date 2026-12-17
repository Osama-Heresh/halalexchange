import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { authFetch } from '../../lib/firebase.ts';
import { TRANSLATIONS } from '../../shared/i18n/translations.ts';
import type {
  AuthenticatedSessionContext,
  DemoPortfolioSummary,
  DemoSpotMarket,
  DemoSpotOrderRecord,
  LocaleCode,
  SimulatedOrderBookLevel,
} from '../../shared/types/domain.ts';

interface SpotDemoPortalViewProps {
  locale: LocaleCode;
  authSession: AuthenticatedSessionContext | null;
  onOpenAuthModal: () => void;
}

type TabKey = 'trade' | 'portfolio' | 'assets' | 'account' | 'admin';

export function SpotDemoPortalView({ locale, authSession, onOpenAuthModal }: SpotDemoPortalViewProps) {
  const t = TRANSLATIONS[locale];
  const isAr = locale === 'ar';

  const [activeTab, setActiveTab] = useState<TabKey>('trade');
  const [markets, setMarkets] = useState<DemoSpotMarket[]>([]);
  const [selectedPair, setSelectedPair] = useState('BTC/USDC');
  const [marketDetail, setMarketDetail] = useState<{
    market: DemoSpotMarket;
    orderBook: { bids: SimulatedOrderBookLevel[]; asks: SimulatedOrderBookLevel[]; disclaimer: string };
  } | null>(null);

  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [quantity, setQuantity] = useState('0.50');
  const [limitPrice, setLimitPrice] = useState('94280');
  const [portfolio, setPortfolio] = useState<DemoPortfolioSummary | null>(null);
  const [orders, setOrders] = useState<DemoSpotOrderRecord[]>([]);
  const [accountOverview, setAccountOverview] = useState<any>(null);
  const [adminOps, setAdminOps] = useState<any>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(false);

  const canTrade = authSession?.permissions.includes('spot_demo:trade') ?? false;
  const canAdminActivate = authSession?.permissions.includes('spot_market:activate') ?? false;

  const fetchMarkets = async () => {
    try {
      const res = await authFetch('/api/v1/exchange/markets?includeIneligible=true');
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setMarkets(payload.data.markets);
        const defaultMkt = payload.data.markets.find((m: DemoSpotMarket) => m.symbolPair === selectedPair) || payload.data.markets[0];
        if (defaultMkt) {
          setSelectedPair(defaultMkt.symbolPair);
          setLimitPrice(String(defaultMkt.referencePrice));
        }
      }
    } catch (err) {
      console.error('Failed to fetch markets:', err);
    }
  };

  const fetchMarketDetail = async (pair: string) => {
    try {
      const res = await authFetch(`/api/v1/exchange/markets/${encodeURIComponent(pair)}`);
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setMarketDetail(payload.data);
      }
    } catch (err) {
      console.error('Failed to fetch market detail:', err);
    }
  };

  const fetchPortfolioAndOrders = async () => {
    if (!authSession) return;
    try {
      const [portRes, ordRes, accRes] = await Promise.all([
        authFetch('/api/v1/exchange/portfolio'),
        authFetch('/api/v1/exchange/orders'),
        authFetch('/api/v1/exchange/account/overview'),
      ]);
      const [portPayload, ordPayload, accPayload] = await Promise.all([portRes.json(), ordRes.json(), accRes.json()]);

      if (portRes.ok && portPayload.ok) setPortfolio(portPayload.data);
      if (ordRes.ok && ordPayload.ok) setOrders(ordPayload.data.items);
      if (accRes.ok && accPayload.ok) setAccountOverview(accPayload.data);
    } catch (err) {
      console.error('Failed to fetch portfolio/orders:', err);
    }
  };

  const fetchAdminOps = async () => {
    if (!authSession) return;
    try {
      const res = await authFetch('/api/v1/admin/exchange/operations');
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setAdminOps(payload.data);
      }
    } catch (err) {
      console.error('Failed to fetch admin operations:', err);
    }
  };

  useEffect(() => {
    void fetchMarkets();
  }, []);

  useEffect(() => {
    if (selectedPair) {
      void fetchMarketDetail(selectedPair);
    }
  }, [selectedPair]);

  useEffect(() => {
    if (authSession) {
      void fetchPortfolioAndOrders();
      if (canAdminActivate || authSession.roles.some((r) => ['PLATFORM_OWNER', 'SUPER_ADMINISTRATOR', 'COMPLIANCE_OFFICER'].includes(r))) {
        void fetchAdminOps();
      }
    }
  }, [authSession]);

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!authSession) {
      onOpenAuthModal();
      return;
    }
    setSubmitting(true);
    setStatusMessage(null);

    try {
      const res = await authFetch('/api/v1/exchange/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbolPair: selectedPair,
          side,
          orderType,
          quantity: Number(quantity),
          limitPrice: orderType === 'LIMIT' ? Number(limitPrice) : undefined,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Order placement failed');
      }

      setStatusMessage({
        type: 'success',
        text: isAr
          ? `تم تنفيذ/حفظ الأمر التجريبي بنجاح (${payload.data.order.id}). الرصيد المحاكي محدث في PostgreSQL.`
          : `Successfully placed DEMO spot order (${payload.data.order.id}). Simulated balance updated in PostgreSQL.`,
      });

      await fetchPortfolioAndOrders();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Order failed' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPortfolio = async () => {
    if (!authSession) return;
    if (!window.confirm(isAr ? 'هل أنت متأكد من إعادة ضبط المحفظة التجريبية إلى 100,000 USDC؟' : 'Reset demo portfolio balance to $100,000 DEMO USDC?')) {
      return;
    }
    try {
      const res = await authFetch('/api/v1/exchange/portfolio/reset', { method: 'POST' });
      const payload = await res.json();
      if (res.ok && payload.ok) {
        setPortfolio(payload.data);
        setStatusMessage({
          type: 'success',
          text: isAr ? 'تمت إعادة ضبط المحفظة التجريبية بنجاح.' : 'Demo portfolio reset successfully to $100,000 USDC.',
        });
        await fetchPortfolioAndOrders();
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Reset failed' });
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      const res = await authFetch(`/api/v1/exchange/orders/${orderId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Cancelled by customer in UI' }),
      });
      const payload = await res.json();
      if (res.ok && payload.ok) {
        await fetchPortfolioAndOrders();
        setStatusMessage({ type: 'success', text: isAr ? 'تم إلغاء الأمر التجريبي بنجاح.' : 'Order cancelled successfully.' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message });
    }
  };

  const handleSimulateFill = async (orderId: string) => {
    try {
      const res = await authFetch(`/api/v1/exchange/orders/${orderId}/simulate-fill`, { method: 'POST' });
      const payload = await res.json();
      if (res.ok && payload.ok) {
        await fetchPortfolioAndOrders();
        setStatusMessage({ type: 'success', text: isAr ? 'تم تنفيذ المحاكاة بنجاح للأمر المحدود.' : 'Simulated limit order fill completed.' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message });
    }
  };

  const handleToggleWatchlist = async (marketId: string, currentlyWatchlisted: boolean) => {
    if (!authSession) {
      onOpenAuthModal();
      return;
    }
    try {
      await authFetch('/api/v1/exchange/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spotMarketId: marketId, add: !currentlyWatchlisted }),
      });
      await fetchMarkets();
    } catch (err) {
      console.error('Watchlist toggle error:', err);
    }
  };

  const filteredMarkets = markets.filter((m) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      m.symbolPair.toLowerCase().includes(q) ||
      (m.baseAssetSymbol || '').toLowerCase().includes(q) ||
      (m.assetNameEn || '').toLowerCase().includes(q) ||
      (m.certificateNumber || '').toLowerCase().includes(q)
    );
  });

  const currentMarket = marketDetail?.market || markets.find((m) => m.symbolPair === selectedPair) || markets[0];

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* DEMO Safeguard Banner */}
      <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-amber-900 space-y-1">
          <div className="font-bold uppercase tracking-wider">
            {isAr ? 'بيئة تداول تجريبية صارمة (EXCHANGE_EXECUTION_MODE = DEMO_ONLY)' : 'Strict Demo Exchange Environment (EXCHANGE_EXECUTION_MODE = DEMO_ONLY)'}
          </div>
          <p className="text-amber-800 leading-relaxed">
            {isAr
              ? 'لا توجد تداولات حقيقية، أو أموال، أو حفظ مفاتيح، أو رافعة مالية، أو عقود مشتقة. جميع الأرصدة والأوامر تدار محلياً في قاعدة بيانات PostgreSQL لأغراض العرض والتقييم.'
              : 'Zero real trading, custody, leverage, derivatives, or margin. All balances and spot orders are simulated in PostgreSQL. Fully compliant with Heresh Technologies governance rules.'}
          </p>
        </div>
      </div>

      {/* Workspace Header & Navigation Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102B46]">
            {isAr ? 'منصة التداول الفوري وبوابة العميل (تجريبي)' : 'Customer Exchange Portal & Spot Trading'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {isAr
              ? 'إدارة محفظتك التجريبية، تداول أصول رقمية معتمدة شرعياً، وفحص شروط الإدراج.'
              : 'Simulated spot exchange, 5-pillar certified assets, portfolio ledger, and Sharia compliance governance.'}
          </p>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-2 md:pb-0">
          {[
            { key: 'trade', labelEn: 'Spot Markets & Trading', labelAr: 'الأسواق والتداول' },
            { key: 'portfolio', labelEn: 'Demo Portfolio', labelAr: 'المحفظة التجريبية' },
            { key: 'assets', labelEn: 'Asset Information', labelAr: 'معلومات الأصول' },
            { key: 'account', labelEn: 'Customer Account', labelAr: 'حساب العميل' },
            ...(adminOps || canAdminActivate ? [{ key: 'admin', labelEn: 'Admin Operations', labelAr: 'عمليات الإدارة' }] : []),
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as TabKey)}
              className={`px-4 py-2 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                activeTab === tab.key
                  ? 'bg-[#102B46] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {isAr ? tab.labelAr : tab.labelEn}
            </button>
          ))}
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-4 rounded-lg text-sm border flex items-center justify-between ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button onClick={() => setStatusMessage(null)} className="text-xs font-bold underline ml-4">
            {isAr ? 'إغلاق' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 1: SPOT MARKETS & TRADING DESK */}
      {/* ================================================================== */}
      {activeTab === 'trade' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Markets Directory & Order Book */}
          <div className="lg:col-span-7 space-y-6">
            {/* Markets Selector & Search */}
            <div className="p-5 rounded-xl border border-slate-200 bg-white shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#102B46]">
                  {isAr ? 'أسواق التداول الفوري المعتمدة' : 'Certified Spot Markets Directory'}
                </h2>
                <div className="relative w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    placeholder={isAr ? 'بحث بالرمز أو اسم المشروع...' : 'Search pair, asset, certificate...'}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto pr-1">
                {filteredMarkets.map((mkt) => {
                  const isSelected = mkt.symbolPair === selectedPair;
                  const refPrice = Number(mkt.referencePrice);
                  return (
                    <div
                      key={mkt.id}
                      onClick={() => {
                        setSelectedPair(mkt.symbolPair);
                        setLimitPrice(String(refPrice));
                      }}
                      className={`p-3.5 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${
                        isSelected
                          ? 'border-[#168B74] bg-emerald-50/40 ring-1 ring-[#168B74]'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-[#102B46]" dir="ltr">
                            {mkt.symbolPair}
                          </span>
                          {!mkt.eligibleForDemoTrading && (
                            <span className="px-1.5 py-0.5 text-[10px] bg-red-100 text-red-800 rounded font-semibold">
                              Locked
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[140px]">
                          {mkt.assetNameEn} · {mkt.certificateNumber}
                        </div>
                      </div>

                      <div className="text-end" dir="ltr">
                        <div className="font-mono-tabular text-sm font-semibold text-[#102B46]">
                          ${refPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-xs font-mono-tabular text-[#168B74]">
                          {(mkt.change24hPct || 0) >= 0 ? `+${(mkt.change24hPct || 0).toFixed(2)}%` : `${(mkt.change24hPct || 0).toFixed(2)}%`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Simulated Order Book & Price Chart Summary */}
            {currentMarket && marketDetail && (
              <div className="p-5 rounded-xl border border-slate-200 bg-white shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#102B46]" dir="ltr">
                      {currentMarket.symbolPair} — Simulated Order Book
                    </h3>
                    <p className="text-xs text-slate-500">
                      {currentMarket.assetNameEn} · {currentMarket.blockchainNetwork} · {currentMarket.certificateNumber}
                    </p>
                  </div>
                  <span className="text-xs px-2 py-1 bg-slate-100 rounded text-slate-700 font-mono">
                    DEMO ORDER BOOK
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono-tabular">
                  {/* Asks (Sells) */}
                  <div className="space-y-1">
                    <div className="text-slate-400 font-semibold mb-1 flex justify-between">
                      <span>Ask Price ($)</span>
                      <span>Amount</span>
                    </div>
                    {marketDetail.orderBook.asks.slice(0, 5).map((ask, idx) => (
                      <div key={idx} className="flex justify-between text-red-700 bg-red-50/50 px-2 py-1 rounded">
                        <span>${ask.price.toFixed(2)}</span>
                        <span>{ask.quantity}</span>
                      </div>
                    ))}
                  </div>

                  {/* Bids (Buys) */}
                  <div className="space-y-1">
                    <div className="text-slate-400 font-semibold mb-1 flex justify-between">
                      <span>Bid Price ($)</span>
                      <span>Amount</span>
                    </div>
                    {marketDetail.orderBook.bids.slice(0, 5).map((bid, idx) => (
                      <div key={idx} className="flex justify-between text-[#168B74] bg-emerald-50/50 px-2 py-1 rounded">
                        <span>${bid.price.toFixed(2)}</span>
                        <span>{bid.quantity}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <p className="text-[11px] text-slate-400 italic">{marketDetail.orderBook.disclaimer}</p>
              </div>
            )}
          </div>

          {/* Right Column: Order Ticket & Open Orders */}
          <div className="lg:col-span-5 space-y-6">
            <form onSubmit={handlePlaceOrder} className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold text-[#102B46]">
                  {isAr ? 'تذكرة التداول الفوري التجريبي' : 'Demo Spot Order Ticket'}
                </h2>
                <span className="text-xs font-mono bg-amber-100 text-amber-900 px-2 py-0.5 rounded font-semibold">
                  {selectedPair}
                </span>
              </div>

              {!currentMarket?.eligibleForDemoTrading && (
                <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800 rounded-md">
                  {currentMarket?.eligibilityReason || 'Market is currently ineligible for demo trading.'}
                </div>
              )}

              {/* Buy / Sell Switch */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSide('BUY')}
                  className={`py-2 text-xs font-bold rounded-md transition-colors ${
                    side === 'BUY' ? 'bg-[#168B74] text-white shadow' : 'text-slate-600 hover:text-[#102B46]'
                  }`}
                >
                  {isAr ? 'شراء فوري' : 'Buy (DEMO)'}
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SELL')}
                  className={`py-2 text-xs font-bold rounded-md transition-colors ${
                    side === 'SELL' ? 'bg-[#102B46] text-white shadow' : 'text-slate-600 hover:text-[#102B46]'
                  }`}
                >
                  {isAr ? 'بيع فوري' : 'Sell (DEMO)'}
                </button>
              </div>

              {/* Order Type */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">{isAr ? 'نوع الأمر' : 'Order Type'}</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOrderType('MARKET')}
                    className={`py-2 text-xs font-semibold border rounded-md ${
                      orderType === 'MARKET' ? 'border-[#102B46] bg-slate-50 text-[#102B46]' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {isAr ? 'سعر السوق (Market)' : 'Market Order'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderType('LIMIT')}
                    className={`py-2 text-xs font-semibold border rounded-md ${
                      orderType === 'LIMIT' ? 'border-[#102B46] bg-slate-50 text-[#102B46]' : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {isAr ? 'سعر محدد (Limit)' : 'Limit Order'}
                  </button>
                </div>
              </div>

              {/* Quantity */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  {isAr ? 'الكمية' : 'Quantity'} ({currentMarket?.baseAssetSymbol})
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  required
                  dir="ltr"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
                />
              </div>

              {orderType === 'LIMIT' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600">
                    {isAr ? 'السعر المحدد ($ USDC)' : 'Limit Price ($ USDC)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    dir="ltr"
                    value={limitPrice}
                    onChange={(e) => setLimitPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-md focus:outline-none focus:border-[#168B74]"
                  />
                </div>
              )}

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600 space-y-1">
                <div className="flex justify-between">
                  <span>Simulated Benchmark Price:</span>
                  <span className="font-mono font-semibold">${Number(currentMarket?.referencePrice || 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span>Estimated Notional:</span>
                  <span className="font-mono font-semibold">
                    ${(Number(quantity || 0) * (orderType === 'LIMIT' ? Number(limitPrice || 0) : Number(currentMarket?.referencePrice || 0))).toLocaleString('en-US', { minimumFractionDigits: 2 })} USDC
                  </span>
                </div>
              </div>

              {!authSession && (
                <div className="p-3 rounded-md bg-amber-50 border border-amber-200 flex items-center justify-between text-xs">
                  <span>{isAr ? 'يجب تسجيل الدخول للتداول التجريبي.' : 'Sign in required for DEMO trading.'}</span>
                  <button type="button" onClick={onOpenAuthModal} className="font-bold text-[#168B74] hover:underline">
                    {isAr ? 'دخول' : 'Sign In'}
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !currentMarket?.eligibleForDemoTrading}
                className="w-full py-3 px-4 text-sm font-bold text-white bg-[#102B46] hover:bg-[#183b5e] disabled:opacity-50 rounded-md transition-colors"
              >
                {isAr ? 'تنفيذ الأمر التجريبي (DEMO)' : 'Execute DEMO Spot Order'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2: DEMO PORTFOLIO & BALANCES */}
      {/* ================================================================== */}
      {activeTab === 'portfolio' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm space-y-2">
              <span className="text-xs text-slate-500 uppercase font-semibold">
                {isAr ? 'إجمالي قيمة المحفظة (محاكي)' : 'Total Simulated Portfolio Value'}
              </span>
              <div className="text-3xl font-bold font-mono text-[#102B46]" dir="ltr">
                ${portfolio?.totalSimulatedUsdValue.toLocaleString('en-US', { minimumFractionDigits: 2 }) ?? '100,000.00'}
              </div>
              <p className="text-xs text-slate-500">100% Simulated DEMO USDC Starter Balance & Spot Holdings</p>
            </div>

            <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm space-y-2">
              <span className="text-xs text-slate-500 uppercase font-semibold">
                {isAr ? 'الأرصدة المتاحة' : 'Available Simulated Liquidity'}
              </span>
              <div className="text-3xl font-bold font-mono text-[#168B74]" dir="ltr">
                ${portfolio?.availableUsdValue.toLocaleString('en-US', { minimumFractionDigits: 2 }) ?? '100,000.00'}
              </div>
              <p className="text-xs text-slate-500">Ready for spot order placement</p>
            </div>

            <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col justify-between">
              <div className="space-y-1">
                <span className="text-xs text-slate-500 uppercase font-semibold">
                  {isAr ? 'إعادة ضبط المحفظة التجريبية' : 'Reset Demo Portfolio'}
                </span>
                <p className="text-xs text-slate-600">Restores $100,000 DEMO USDC starter funds & clears open orders.</p>
              </div>
              <button
                onClick={handleResetPortfolio}
                className="mt-4 px-4 py-2 bg-amber-100 text-amber-900 font-semibold text-xs rounded-md hover:bg-amber-200 transition-colors flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                {isAr ? 'إعادة ضبط الرصيد' : 'Reset Portfolio to $100K'}
              </button>
            </div>
          </div>

          {/* Balances & Holdings Table */}
          <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm space-y-4">
            <h2 className="text-base font-bold text-[#102B46]">
              {isAr ? 'أرصدة الحساب والعملات المحاكية' : 'Simulated Account Asset Balances'}
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-3 px-3 text-start">Asset</th>
                    <th className="py-3 px-3 text-end">Available</th>
                    <th className="py-3 px-3 text-end">Reserved (Open Orders)</th>
                    <th className="py-3 px-3 text-end">Total Balance</th>
                    <th className="py-3 px-3 text-end">Simulated USD Value</th>
                    <th className="py-3 px-3 text-end">Allocation (%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono-tabular">
                  {portfolio?.balances?.map((b) => (
                    <tr key={b.id}>
                      <td className="py-3 px-3 font-bold text-[#102B46]" dir="ltr">
                        {b.assetSymbol}
                      </td>
                      <td className="py-3 px-3 text-end">{b.availableBalance.toLocaleString()}</td>
                      <td className="py-3 px-3 text-end text-amber-800">{b.reservedBalance.toLocaleString()}</td>
                      <td className="py-3 px-3 text-end font-semibold">{b.totalBalance.toLocaleString()}</td>
                      <td className="py-3 px-3 text-end">${b.simulatedUsdValue.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                      <td className="py-3 px-3 text-end text-[#168B74]">{b.allocationPct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Active Orders & Transaction History */}
          <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm space-y-4">
            <h2 className="text-base font-bold text-[#102B46]">
              {isAr ? 'سجل الأوامر والعمليات التجريبية' : 'Active Orders & Transaction Ledger'}
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-3 px-3 text-start">Pair / ID</th>
                    <th className="py-3 px-3 text-start">Side & Type</th>
                    <th className="py-3 px-3 text-end">Quantity</th>
                    <th className="py-3 px-3 text-end">Price</th>
                    <th className="py-3 px-3 text-start">Status</th>
                    <th className="py-3 px-3 text-end">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        {isAr ? 'لا توجد أوراَم أو صفقات مسجلة بعد.' : 'No orders in session ledger.'}
                      </td>
                    </tr>
                  ) : (
                    orders.map((ord) => (
                      <tr key={ord.id} className="font-mono-tabular">
                        <td className="py-3 px-3 font-semibold text-[#102B46]" dir="ltr">
                          {ord.symbolPair}
                        </td>
                        <td className="py-3 px-3">
                          <span className={ord.side === 'BUY' ? 'text-[#168B74] font-bold' : 'text-blue-700 font-bold'}>
                            {ord.side}
                          </span>{' '}
                          · {ord.orderType}
                        </td>
                        <td className="py-3 px-3 text-end">{ord.quantity}</td>
                        <td className="py-3 px-3 text-end">${Number(ord.executionPrice || ord.limitPrice || 0).toLocaleString()}</td>
                        <td className="py-3 px-3">
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-800">
                            {ord.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-end space-x-2">
                          {(ord.status === 'DEMO_OPEN' || ord.status === 'DEMO_ACCEPTED') && (
                            <>
                              <button
                                onClick={() => handleSimulateFill(ord.id)}
                                className="px-2.5 py-1 bg-emerald-100 text-[#168B74] rounded font-semibold text-[11px]"
                              >
                                Simulate Fill
                              </button>
                              <button
                                onClick={() => handleCancelOrder(ord.id)}
                                className="px-2.5 py-1 bg-red-100 text-red-800 rounded font-semibold text-[11px]"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 3: ASSET INFORMATION & CERTIFICATE PROFILES */}
      {/* ================================================================== */}
      {activeTab === 'assets' && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm space-y-4">
            <h2 className="text-base font-bold text-[#102B46]">
              {isAr ? 'معلومات الأصول والشهادات الشرعية الموثقة' : 'Authoritative Asset & Certificate Profiles'}
            </h2>
            <p className="text-xs text-slate-600">
              {isAr
                ? 'يتم جلب تفاصيل المشاريع وعقود الشبكات وبصمات الوثائق حصراً من السجل الموثق لمنصة الاعتماد الحلال.'
                : 'Project profiles, smart contract addresses, and Sharia standard references sourced directly from authoritative records.'}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              {markets.map((m) => (
                <div key={m.id} className="p-5 rounded-lg border border-slate-200 bg-slate-50/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold text-[#102B46]" dir="ltr">
                      {m.symbolPair}
                    </span>
                    <span className="px-2 py-0.5 text-xs bg-emerald-100 text-[#168B74] font-semibold rounded">
                      {m.certStatus}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs text-slate-600">
                    <div>
                      <strong className="text-slate-800">Project:</strong> {m.projectName} ({m.assetNameEn})
                    </div>
                    <div>
                      <strong className="text-slate-800">Certificate ID:</strong> {m.certificateNumber}
                    </div>
                    <div>
                      <strong className="text-slate-800">Sharia Standard:</strong> {m.shariaStandardRef}
                    </div>
                    <div>
                      <strong className="text-slate-800">Network:</strong> {m.blockchainNetwork}
                    </div>
                    <div className="font-mono text-[11px] truncate text-slate-500" dir="ltr">
                      <strong>Contract:</strong> {m.contractAddress}
                    </div>
                  </div>

                  {m.conditionsRestrictions && (
                    <div className="p-2 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-900">
                      <strong>Conditions:</strong> {m.conditionsRestrictions}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 4: CUSTOMER ACCOUNT & SECURITY */}
      {/* ================================================================== */}
      {activeTab === 'account' && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h2 className="text-base font-bold text-[#102B46]">
                {isAr ? 'ملف العميل وحالة التحقق من الهوية (KYC)' : 'Customer Account & KYC Verification'}
              </h2>
              <span className="px-2.5 py-1 bg-emerald-100 text-[#168B74] font-semibold text-xs rounded-md">
                {accountOverview?.user?.accountStatus || 'ACTIVE'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div className="space-y-3">
                <div>
                  <span className="text-xs text-slate-500 block">Email Address</span>
                  <span className="font-semibold text-[#102B46]">{accountOverview?.user?.email || authSession?.user.email}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Assigned Roles</span>
                  <span className="font-mono text-xs text-slate-700">{authSession?.roles.join(', ')}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">KYC Status</span>
                  <span className="font-semibold text-amber-800">{accountOverview?.kyc?.status || 'NOT_SUBMITTED'}</span>
                </div>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Security & Preferences</h3>
                <div className="space-y-2 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>MFA Enrolled:</span>
                    <span className="font-semibold">{accountOverview?.user?.mfaEnrolled ? 'Yes' : 'No'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Order Fill Notifications:</span>
                    <span className="font-semibold">{accountOverview?.preferences?.orderFillNotifications ? 'Enabled' : 'Disabled'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Demo Mode Acknowledged:</span>
                    <span className="font-semibold">{accountOverview?.preferences?.demoAcknowledgedAt ? 'Yes' : 'No'}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 5: ADMIN OPERATIONS INTEGRATION */}
      {/* ================================================================== */}
      {activeTab === 'admin' && adminOps && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl border border-slate-200 bg-white shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-[#102B46]">
                {isAr ? 'لوحة عمليات الإدارة وإصدار أسواق الإدراج' : 'Admin Operations & Market Activation Console'}
              </h2>
              <span className="text-xs px-2 py-1 bg-purple-100 text-purple-900 font-semibold rounded">
                RBAC Gated: spot_market:activate
              </span>
            </div>

            <p className="text-xs text-slate-600">
              {isAr
                ? 'تفعيل أسواق التداول الفوري التجريبي حصراً للمشاريع الحاصلة على موافقة نهائية في بوابة إدراج المرحلة 4 واجتياز المحاور الخمسة.'
                : 'Activate demo spot markets strictly for projects with APPROVED Phase 4 listing applications and verified 5-pillar due diligence.'}
            </p>

            <div className="space-y-3 pt-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Approved Listings Awaiting Spot Activation</h3>
              <div className="space-y-2">
                {adminOps.approvedListingsAwaitingMarket?.length === 0 ? (
                  <p className="text-xs text-slate-500">No approved listing applications currently awaiting market activation.</p>
                ) : (
                  adminOps.approvedListingsAwaitingMarket?.map((app: any) => (
                    <div key={app.id} className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-xs font-bold text-[#102B46]" dir="ltr">
                          {app.assetSymbol} · {app.projectName} ({app.referenceNumber})
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {app.blockchainNetwork} · {app.contractAddress}
                        </div>
                      </div>
                      <button
                        onClick={async () => {
                          try {
                            const res = await authFetch('/api/v1/admin/exchange/markets/activate', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                listingApplicationId: app.id,
                                referencePrice: 100,
                                minOrderQty: 0.1,
                                priceTickSize: 0.01,
                                activationStatus: 'DEMO_ACTIVE',
                                activationNotes: 'Activated by authorized administrator following Phase 4 committee approval.',
                              }),
                            });
                            const payload = await res.json();
                            if (res.ok && payload.ok) {
                              setStatusMessage({ type: 'success', text: `Successfully activated market for ${app.assetSymbol}` });
                              await fetchMarkets();
                              await fetchAdminOps();
                            } else {
                              throw new Error(payload?.error?.message);
                            }
                          } catch (err: any) {
                            setStatusMessage({ type: 'error', text: err.message });
                          }
                        }}
                        className="px-3 py-1.5 bg-[#168B74] text-white rounded font-semibold text-xs hover:bg-[#126d5c]"
                      >
                        Activate Spot Market
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
