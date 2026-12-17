-- ============================================================================
-- HALAL EXCHANGE - PHASE 5: CUSTOMER EXCHANGE & DEMO SPOT TRADING EXPERIENCE
-- Migration: 0005_phase5_customer_exchange.sql
-- Preserves Phases 1-4 records; PostgreSQL authoritative; DEMO_ONLY enforced.
-- ============================================================================

-- 1. Extend spot_markets with explicit authorized activation & simulated data provenance
ALTER TABLE spot_markets
  ADD COLUMN IF NOT EXISTS listing_application_id UUID REFERENCES listing_applications(id),
  ADD COLUMN IF NOT EXISTS activation_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_ACTIVATION',
  ADD COLUMN IF NOT EXISTS activated_by_user_id UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS activation_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_simulated_benchmark BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS market_data_source VARCHAR(64) NOT NULL DEFAULT 'SIMULATED_DEMO_REFERENCE',
  ADD COLUMN IF NOT EXISTS change_24h_pct NUMERIC(10, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS demo_volume_24h NUMERIC(24, 8) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS high_24h NUMERIC(24, 8) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS low_24h NUMERIC(24, 8) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS price_series_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_spot_markets_activation_status') THEN
    ALTER TABLE spot_markets
      ADD CONSTRAINT chk_spot_markets_activation_status
      CHECK (activation_status IN ('PENDING_ACTIVATION', 'DEMO_ACTIVE', 'PAUSED', 'SUSPENDED', 'DELISTED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_spot_markets_simulated_flag') THEN
    ALTER TABLE spot_markets
      ADD CONSTRAINT chk_spot_markets_simulated_flag
      CHECK (is_simulated_benchmark = TRUE);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_spot_markets_activation ON spot_markets(activation_status, market_mode);

-- 2. Extend demo_spot_orders with full open/filled/cancelled lifecycle & reserved tracking
ALTER TABLE demo_spot_orders
  ADD COLUMN IF NOT EXISTS filled_quantity NUMERIC(24, 8) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reserved_notional_demo NUMERIC(24, 8) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reserved_base_qty NUMERIC(24, 8) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS filled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_demo_order_status_enum') THEN
    ALTER TABLE demo_spot_orders
      ADD CONSTRAINT chk_demo_order_status_enum
      CHECK (demo_status IN ('DEMO_OPEN', 'DEMO_ACCEPTED', 'DEMO_FILLED', 'DEMO_CANCELLED', 'DEMO_REJECTED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_demo_orders_user_status ON demo_spot_orders(user_id, demo_status, created_at DESC);

-- 3. Simulated Customer Demo Account Balances (explicitly simulated & isolated)
CREATE TABLE IF NOT EXISTS demo_account_balances (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    asset_symbol        VARCHAR(24) NOT NULL,
    available_balance   NUMERIC(24, 8) NOT NULL DEFAULT 0,
    reserved_balance    NUMERIC(24, 8) NOT NULL DEFAULT 0,
    is_simulated        BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_simulated = TRUE),
    balance_label       VARCHAR(48) NOT NULL DEFAULT 'SIMULATED_DEMO_ONLY',
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, asset_symbol),
    CHECK (available_balance >= 0 AND reserved_balance >= 0)
);
CREATE INDEX IF NOT EXISTS idx_demo_balances_user ON demo_account_balances(user_id);

-- 4. Simulated Demo Portfolio Transaction Ledger
CREATE TABLE IF NOT EXISTS demo_portfolio_transactions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    spot_market_id      UUID REFERENCES spot_markets(id),
    demo_order_id       UUID REFERENCES demo_spot_orders(id),
    tx_type             VARCHAR(36) NOT NULL
                        CHECK (tx_type IN ('SIMULATED_INITIAL_CREDIT', 'SIMULATED_RESET_CREDIT', 'ORDER_RESERVE', 'ORDER_CANCEL_RELEASE', 'ORDER_FILL_DEBIT', 'ORDER_FILL_CREDIT')),
    asset_symbol        VARCHAR(24) NOT NULL,
    amount              NUMERIC(24, 8) NOT NULL,
    balance_after       NUMERIC(24, 8) NOT NULL,
    is_simulated        BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_simulated = TRUE),
    reference_note      TEXT NOT NULL DEFAULT '',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_demo_portfolio_tx_user ON demo_portfolio_transactions(user_id, created_at DESC);

-- 5. Customer Market Watchlists
CREATE TABLE IF NOT EXISTS customer_watchlists (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    spot_market_id      UUID NOT NULL REFERENCES spot_markets(id) ON DELETE CASCADE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, spot_market_id)
);
CREATE INDEX IF NOT EXISTS idx_customer_watchlists_user ON customer_watchlists(user_id);

-- 6. Customer Account Preferences
CREATE TABLE IF NOT EXISTS customer_profiles_preferences (
    user_id                     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    default_quote_currency      VARCHAR(16) NOT NULL DEFAULT 'USDC',
    order_fill_notifications    BOOLEAN NOT NULL DEFAULT TRUE,
    certificate_status_alerts   BOOLEAN NOT NULL DEFAULT TRUE,
    security_alerts             BOOLEAN NOT NULL DEFAULT TRUE,
    demo_acknowledged_at        TIMESTAMPTZ,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Phase 5 RBAC Permissions (Preserving Phases 1-4 roles/permissions)
INSERT INTO permissions (permission_code, module_boundary, action_type, description)
VALUES
  ('spot_market:activate', 'admin-console', 'ADMIN', 'Authorize activation, pause, or suspension of DEMO_ONLY spot markets'),
  ('exchange:support_read', 'admin-console', 'READ', 'Read customer KYC, simulated balances, and demo order support visibility')
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO role_permissions (role_code, permission_code)
VALUES
  ('PLATFORM_OWNER', 'spot_market:activate'),
  ('PLATFORM_OWNER', 'exchange:support_read'),
  ('SUPER_ADMINISTRATOR', 'spot_market:activate'),
  ('SUPER_ADMINISTRATOR', 'exchange:support_read'),
  ('LISTING_ADMIN', 'spot_market:activate'),
  ('LISTING_ADMIN', 'exchange:support_read'),
  ('LISTING_COMMITTEE_MEMBER', 'spot_market:activate'),
  ('LISTING_COMMITTEE_MEMBER', 'exchange:support_read'),
  ('COMPLIANCE_OFFICER', 'exchange:support_read'),
  ('CUSTOMER_SUPPORT', 'exchange:support_read')
ON CONFLICT (role_code, permission_code) DO NOTHING;

-- 8. Authorized Initial Seed for Foundation Demo Benchmark Spot Pairs (Backed strictly by VERIFIED Phase 3 Certificates)
-- PAXG (HCP-2026-PAXG-0003, PENDING_VERIFICATION) is intentionally NOT activated.
INSERT INTO spot_markets (
  symbol_pair,
  base_asset_symbol,
  quote_asset_symbol,
  halal_certificate_id,
  market_mode,
  product_type,
  reference_price,
  min_order_qty,
  price_tick_size,
  activation_status,
  activated_at,
  activation_notes,
  is_simulated_benchmark,
  market_data_source,
  change_24h_pct,
  demo_volume_24h,
  high_24h,
  low_24h,
  price_series_json
)
SELECT
  'BTC/USDC',
  'BTC',
  'USDC',
  id,
  'DEMO_ONLY',
  'SPOT',
  94280.00000000,
  0.00010000,
  0.50000000,
  'DEMO_ACTIVE',
  NOW(),
  'Foundation DEMO_ONLY benchmark pair explicitly activated against VERIFIED Halal Certificate HCP-2026-BTC-0001.',
  TRUE,
  'SIMULATED_DEMO_REFERENCE',
  1.4200,
  18420500.00000000,
  94950.00000000,
  92610.00000000,
  '[
    {"label":"-24h","price":92960,"volume":1210000,"isSimulated":true},
    {"label":"-20h","price":93180,"volume":1430000,"isSimulated":true},
    {"label":"-16h","price":92840,"volume":1590000,"isSimulated":true},
    {"label":"-12h","price":93620,"volume":1820000,"isSimulated":true},
    {"label":"-8h","price":94110,"volume":2150000,"isSimulated":true},
    {"label":"-4h","price":93890,"volume":1940000,"isSimulated":true},
    {"label":"Now","price":94280,"volume":2380000,"isSimulated":true}
  ]'::jsonb
FROM halal_certificates
WHERE external_cert_number = 'HCP-2026-BTC-0001'
  AND cert_status = 'VERIFIED'
ON CONFLICT (symbol_pair) DO NOTHING;

INSERT INTO spot_markets (
  symbol_pair,
  base_asset_symbol,
  quote_asset_symbol,
  halal_certificate_id,
  market_mode,
  product_type,
  reference_price,
  min_order_qty,
  price_tick_size,
  activation_status,
  activated_at,
  activation_notes,
  is_simulated_benchmark,
  market_data_source,
  change_24h_pct,
  demo_volume_24h,
  high_24h,
  low_24h,
  price_series_json
)
SELECT
  'ETH/USDC',
  'ETH',
  'USDC',
  id,
  'DEMO_ONLY',
  'SPOT',
  3412.50000000,
  0.00100000,
  0.10000000,
  'DEMO_ACTIVE',
  NOW(),
  'Foundation DEMO_ONLY benchmark pair explicitly activated against VERIFIED Halal Certificate HCP-2026-ETH-0002.',
  TRUE,
  'SIMULATED_DEMO_REFERENCE',
  0.8600,
  9240100.00000000,
  3458.00000000,
  3365.00000000,
  '[
    {"label":"-24h","price":3383.4,"volume":680000,"isSimulated":true},
    {"label":"-20h","price":3395.0,"volume":720000,"isSimulated":true},
    {"label":"-16h","price":3372.5,"volume":810000,"isSimulated":true},
    {"label":"-12h","price":3404.0,"volume":940000,"isSimulated":true},
    {"label":"-8h","price":3421.2,"volume":1090000,"isSimulated":true},
    {"label":"-4h","price":3401.8,"volume":960000,"isSimulated":true},
    {"label":"Now","price":3412.5,"volume":1180000,"isSimulated":true}
  ]'::jsonb
FROM halal_certificates
WHERE external_cert_number = 'HCP-2026-ETH-0002'
  AND cert_status = 'VERIFIED'
ON CONFLICT (symbol_pair) DO NOTHING;

-- 9. Record migration version
INSERT INTO schema_migrations (version, name, checksum)
VALUES ('0005', '0005_phase5_customer_exchange.sql', md5('0005_phase5_customer_exchange_v1'))
ON CONFLICT (version) DO NOTHING;
