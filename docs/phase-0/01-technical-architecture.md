# 01. Complete Technical Architecture — Halal Exchange (Phase 0)

**Legal Owner:** Heresh Technologies USA LLC (Proposed Wyoming LLC)  
**Product Scope:** Sharia-Certified Digital Asset Spot Exchange (Phase 0 Foundation)

## 1. Ecosystem Separation Principles

Heresh Technologies operates a three-product ecosystem with shared strategic alignment but strict operational, credential, permission, and data boundaries:

| Product | Primary Mandate | Authoritative Boundary | Trust Relationship with Halal Exchange |
| :--- | :--- | :--- | :--- |
| **1. Halal Certification Platform** | Assesses digital assets against Sharia governance rules and issues cryptographically verifiable certificates. | Independent Sharia assessment database and signing service. | **Upstream Read-Only Provider.** Halal Exchange verifies certificate validity and digest; never edits or issues certificates. |
| **2. ExchangeMatch** | Exchange discovery, fee/liquidity comparison, and Sharia/investor education. | Public/editorial platform with independent analytics and auth context. | **External Sibling.** Zero shared customer session, zero access to Exchange KYC, order books, or admin controls. |
| **3. Halal Exchange** | Customer-facing spot exchange, project listing assessment portal, certificate registry mirror, compliance & admin consoles. | PostgreSQL transactional ledger & governance DB; server-side API; Redis ephemeral cache. | **This Application.** Enforces spot-only, non-custodial, demo-labelled trading until licensed partner authorization. |

## 2. Logical Architecture & Bounded Modules

```
┌────────────────────────────────────────────────────────────────────────────┐
│                        BILINGUAL CLIENT (React + TS)                       │
│   LTR (English) ◄────────────── i18n + RTL/LTR Engine ──────────────► RTL (Arabic) │
├────────────────┬────────────────┬──────────────────┬───────────────────────┤
│ Public Website │ Customer       │ Project Listing  │ Governance & Admin    │
│ & Cert Mirror  │ Spot Portal    │ Portal           │ Console               │
│                │ [DEMO ONLY]    │ [5-Pillar Gate]  │ [Compliance / Audit]  │
└───────┬────────┴────────┬───────┴────────┬─────────┴───────────┬───────────┘
        │ HTTPS / TLS 1.3 │ Bearer JWT     │ Signed Upload URL   │
        ▼                 ▼                ▼                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                   API GATEWAY & NODE.JS / TS BACKEND                       │
│  1. Firebase Auth JWT Verification Middleware                              │
│  2. PostgreSQL Authoritative RBAC & Least-Privilege Policy Guard           │
│  3. Spot-Only & Demo-Isolation Domain Validators                           │
│  4. Immutable Audit Logger (Every State Mutation & Access Denial)          │
├──────────────────┬─────────────────────┬───────────────────┬───────────────┤
│ Halal Cert Sync  │ Exchange Partner    │ Private Object    │ Gemini AI     │
│ Adapter          │ Integration Layer   │ Storage Broker    │ Advisory Proxy│
│ (Read-Only +     │ (Phase 2+ Adapter;  │ (Signed Put/Get;  │ (Non-Decision │
│  SHA-256 Verify) │  DEMO_ONLY Flag)    │  Zero Public ACL) │  Summaries)   │
└────────┬─────────┴──────────┬──────────┴─────────┬─────────┴───────┬───────┘
         │                    │                    │                 │
         ▼                    ▼                    ▼                 ▼
┌─────────────────┐  ┌─────────────────┐  ┌───────────────┐  ┌───────────────┐
│ PostgreSQL      │  │ Redis Cache     │  │ Private       │  │ Google Gemini │
│ (Authoritative  │  │ (Rate Limits,   │  │ Object Store  │  │ Server-Side   │
│  Ledger & RBAC) │  │  Cert Cache,    │  │ (KYC / Docs)  │  │ API Only      │
│                 │  │  Demo Orderbook)│  │               │  │               │
└─────────────────┘  └─────────────────┘  └───────────────┘  └───────────────┘
```

## 3. Non-Negotiable Architecture Guardrails

1. **Spot-Only Domain Enforcement**: Margin, leverage, futures, perpetuals, lending, borrowing, short selling, and interest-bearing instruments are excluded from the domain types, PostgreSQL `CHECK` constraints, API routes, and UI views.
2. **Demo Mode Isolation**: Until an authorized exchange infrastructure partner is contracted and regulatory approvals are verified, `EXCHANGE_EXECUTION_MODE=DEMO_ONLY` is enforced server-side. Every order record is stored in `demo_spot_orders` with `is_demo = TRUE`, never in live settlement tables.
3. **Zero Private-Key Custody**: No service in Halal Exchange generates, stores, encrypts, or signs blockchain private keys or executes on-chain withdrawals.
4. **PostgreSQL as Authoritative System of Record**: Firestore is never used as the financial, listing, KYC, or RBAC ledger. Firebase Authentication provides identity authentication (`uid`), while PostgreSQL owns roles, permissions, applications, certificates, and audit trails.
5. **AI Advisory Boundary**: Gemini runs exclusively behind `/api/v1/governance/advisory` with server-side credentials, structured prompts, audit logging (`ai_advisory_logs`), and a hard constraint (`is_authoritative = FALSE`) prohibiting final Sharia, listing, KYC, or financial approvals.
