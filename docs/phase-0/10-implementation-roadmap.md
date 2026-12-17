# 10. Phase-by-Phase Implementation Plan

## Phase 0 (Current Deliverable): Master Foundation & Architecture
- Complete technical architecture, 3-product boundary rules, PostgreSQL DDL schema, API v1 specification, 8-role RBAC matrix, EN/AR RTL/LTR design system, navigation IA, security boundaries, and interactive Phase 0 modular shell.

## Phase 1: Core Infrastructure, Auth & Authoritative Persistence
1. Provision managed PostgreSQL (Cloud SQL) and apply `/database/schema.sql` via versioned migrations.
2. Configure Firebase Authentication (`uid` sync) with PostgreSQL `users` and `user_roles` upsert.
3. Seed the 8 RBAC roles and least-privilege permissions; enforce server-side RBAC middleware on all `/api/v1/*` routes.
4. Stand up append-only `audit_logs` middleware and Redis rate-limiting.

## Phase 2: Halal Certificate Registry & Project Listing Portal
1. Integrate read-only cryptographic sync with the upstream **Halal Certification Platform**.
2. Configure private object storage signed uploads for project whitepapers and technical disclosures.
3. Build the 5-pillar Listing Committee review workspace (Technical, Legal, Security, Liquidity, Risk) with dual-control sign-off.
4. Enable optional server-side Gemini advisory summarization for committee briefs (strictly non-authoritative).

## Phase 3: Compliance / KYC Workflow & Customer Demo Spot Portal
1. Build Compliance Officer KYC review queue with sanctions screening integration and human-only approval controls.
2. Connect persistent PostgreSQL `demo_spot_orders` ledger and Redis simulated order-book matching (`DEMO_ONLY` banner locked).
3. Complete full WCAG AA & RTL/LTR localization QA across Arabic and English.

## Phase 4: Partner Exchange Integration & Regulatory Authorization Gate
1. Integrate approved licensed exchange & custody partner adapter (`exchange_partners`).
2. External penetration testing, Sharia governance audit, and Wyoming / applicable jurisdictional compliance verification.
3. Controlled transition from `DEMO_ONLY` to authorized production spot markets under dual executive & compliance sign-off.
