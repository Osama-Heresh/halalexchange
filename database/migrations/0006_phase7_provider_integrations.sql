-- Phase 7: External Provider Integration & Sandbox Infrastructure Migration

CREATE TABLE IF NOT EXISTS provider_integrations_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key VARCHAR(64) NOT NULL UNIQUE,
  provider_name VARCHAR(128) NOT NULL,
  category VARCHAR(32) NOT NULL, -- 'MARKET_DATA', 'LIQUIDITY', 'KYC', 'BLOCKCHAIN', 'CERTIFICATION', 'NOTIFICATION'
  environment VARCHAR(16) NOT NULL DEFAULT 'SANDBOX', -- 'SANDBOX', 'PRODUCTION'
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_configured BOOLEAN NOT NULL DEFAULT FALSE,
  base_url VARCHAR(255),
  rate_limit_per_minute INT NOT NULL DEFAULT 60,
  timeout_ms INT NOT NULL DEFAULT 5000,
  last_health_status VARCHAR(32) DEFAULT 'UNTESTED', -- 'HEALTHY', 'DEGRADED', 'ERROR', 'UNTESTED'
  last_tested_at TIMESTAMP WITH TIME ZONE,
  last_error_message TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_integration_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key VARCHAR(64) NOT NULL,
  event_type VARCHAR(64) NOT NULL, -- 'CONNECTION_TEST', 'DATA_SYNC', 'WEBHOOK_RECEIVED', 'RATE_LIMIT_HIT', 'ERROR'
  status VARCHAR(32) NOT NULL, -- 'SUCCESS', 'FAILED', 'WARNING'
  latency_ms INT DEFAULT 0,
  request_payload JSONB,
  response_payload JSONB,
  error_message TEXT,
  correlation_id VARCHAR(64),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key VARCHAR(64) NOT NULL,
  endpoint_url VARCHAR(255) NOT NULL,
  event_topic VARCHAR(64) NOT NULL,
  payload_json JSONB NOT NULL,
  signature_header VARCHAR(128),
  delivery_status VARCHAR(32) NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'SUCCESS', 'FAILED', 'RETRYING'
  attempts INT NOT NULL DEFAULT 0,
  last_response_code INT,
  error_message TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW() NOT NULL
);

-- Seed default provider configs (sandbox / unconfigured by default)
INSERT INTO provider_integrations_config (provider_key, provider_name, category, environment, is_enabled, is_configured, base_url)
VALUES
  ('MARKET_COINGECKO_SANDBOX', 'CoinGecko Sandbox Market Data', 'MARKET_DATA', 'SANDBOX', FALSE, FALSE, 'https://api.coingecko.com/api/v3'),
  ('KYC_SUMSUB_SANDBOX', 'Sumsub Sandbox Identity Verification', 'KYC', 'SANDBOX', FALSE, FALSE, 'https://api.sumsub.com'),
  ('BLOCKCHAIN_INFURA_SANDBOX', 'Infura Read-Only Blockchain RPC', 'BLOCKCHAIN', 'SANDBOX', FALSE, FALSE, 'https://mainnet.infura.io/v3'),
  ('CERT_SYNC_WEBHOOK', 'Halal Certification Platform Sync', 'CERTIFICATION', 'SANDBOX', FALSE, FALSE, 'https://cert.halalexchange.internal/api/webhook'),
  ('NOTIF_SENDGRID_SANDBOX', 'SendGrid Email & Webhook Delivery', 'NOTIFICATION', 'SANDBOX', FALSE, FALSE, 'https://api.sendgrid.com/v3')
ON CONFLICT (provider_key) DO NOTHING;
