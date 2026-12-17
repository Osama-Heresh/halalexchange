# 03. Database Entity & Relationship Design (PostgreSQL)

Authoritative DDL resides in `/database/schema.sql`. Firestore is explicitly excluded from storing financial, compliance, KYC, RBAC, or listing records.

## Entity Relationship Diagram

```
[roles] ──< [role_permissions] >── [permissions]
   │
   ▼
[user_roles] >── [users] ──< [kyc_verifications] (human Compliance Officer sign-off required)
                    │
                    ├──< [demo_spot_orders] (is_demo = TRUE, product_type = 'SPOT')
                    │         │
                    │         ▼
[halal_certificates] ──< [spot_markets] (market_mode = 'DEMO_ONLY', product_type = 'SPOT')
        │                     │
        ▼                     │
[listing_applications] ───────┘
        │
        └──< [listing_pillar_assessments] (TECHNICAL, LEGAL, SECURITY, LIQUIDITY, RISK)

[exchange_partners] (custody_model = 'PARTNER_SEGREGATED', status = 'DISCONNECTED' in Phase 0–1)
[ai_advisory_logs] (is_authoritative = FALSE)
[audit_logs] (append-only immutable ledger with correlation UUID & actor role)
```

## Core Integrity Rules Enforced in SQL

1. **Mandatory Certification Link**: `listing_applications.halal_certificate_id` is `NOT NULL` referencing `halal_certificates(id)`. Uncertified assets cannot enter the listing pipeline.
2. **Independent 5-Pillar Assessment**: `listing_pillar_assessments` enforces `UNIQUE (application_id, pillar_domain)` across `TECHNICAL`, `LEGAL`, `SECURITY`, `LIQUIDITY`, and `RISK`, preventing single-reviewer bypass.
3. **Spot-Only Enforcement**: `spot_markets.product_type` and `demo_spot_orders.product_type` carry `CHECK (product_type = 'SPOT')`.
4. **Demo Isolation**: `demo_spot_orders.is_demo` carries `CHECK (is_demo = TRUE)` so simulated demo orders can never pollute future production settlement tables.
5. **Human-Only Approvals**: `kyc_verifications` enforces `chk_kyc_human_reviewer`, requiring a non-null human `reviewed_by_user_id` before reaching `APPROVED` or `REJECTED`. `ai_advisory_logs` enforces `CHECK (is_authoritative = FALSE)`.
