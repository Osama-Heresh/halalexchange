# 04. API Endpoint Specification (v1)

All endpoints run over TLS 1.3 under `/api/v1/*`. Protected endpoints require a verified Firebase ID token (`Authorization: Bearer <token>`) mapped to an authoritative PostgreSQL `users` + `user_roles` record.

## Standard Response & Error Envelope

```json
{
  "ok": true,
  "data": {},
  "meta": {
    "executionMode": "DEMO_ONLY",
    "correlationId": "uuid-v4",
    "timestamp": "2026-12-15T00:00:00Z"
  }
}
```

## Endpoint Matrix

| Method | Path | Module Boundary | Allowed Roles | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Infrastructure | Public | Service readiness & execution mode (`DEMO_ONLY`). |
| `GET` | `/api/v1/architecture/overview` | Governance | Public | Phase 0 ecosystem boundaries & safeguards summary. |
| `GET` | `/api/v1/certificates` | Certificate Registry | Public (verified mirror) | Search & verify active Halal certificates issued by Halal Certification Platform. |
| `POST` | `/api/v1/certificates/sync` | Certificate Registry | `SHARIA_GOVERNANCE_REVIEWER`, `SUPER_ADMINISTRATOR` | Trigger cryptographic SHA-256 verification sync from upstream Certification Platform. |
| `GET` | `/api/v1/markets/demo` | Exchange Integration / Spot | Public | List spot-only markets (`market_mode = 'DEMO_ONLY'`, `product_type = 'SPOT'`). |
| `POST` | `/api/v1/orders/demo` | Customer Portal | `INDIVIDUAL_CUSTOMER` (KYC Approved / Demo Enabled) | Submit a **DEMO-only** spot order (`LIMIT` or `MARKET`). Rejects any margin/leverage field with `400`. |
| `GET` | `/api/v1/listings/applications` | Project Listing Portal | `PROJECT_APPLICANT` (own), `LISTING_COMMITTEE_MEMBER`, `COMPLIANCE_OFFICER`, `SHARIA_GOVERNANCE_REVIEWER` | View asset listing applications and 5-pillar review progress. |
| `POST` | `/api/v1/listings/applications` | Project Listing Portal | `PROJECT_APPLICANT` | Create listing application; requires valid `external_cert_number` verified against `halal_certificates`. |
| `POST` | `/api/v1/listings/applications/:id/assessments` | Project Listing Portal | `LISTING_COMMITTEE_MEMBER` | Record independent Technical, Legal, Security, Liquidity, or Risk assessment. |
| `GET` | `/api/v1/compliance/kyc` | Compliance & Audit | `COMPLIANCE_OFFICER`, `CUSTOMER_SUPPORT` (read-only masked) | List KYC verification queue with signed private document access. |
| `PATCH` | `/api/v1/compliance/kyc/:id/decision` | Compliance & Audit | `COMPLIANCE_OFFICER` | Human compliance decision (`APPROVED` / `REJECTED`). Blocked for AI & Support. |
| `GET` | `/api/v1/admin/rbac/matrix` | Admin Console | `PLATFORM_OWNER`, `SUPER_ADMINISTRATOR`, `COMPLIANCE_OFFICER` | Inspect authoritative RBAC role & permission matrix. |
| `POST` | `/api/v1/admin/roles/assign` | Admin Console | `PLATFORM_OWNER`, `SUPER_ADMINISTRATOR` | Assign least-privilege role with mandatory `grant_reason` & audit entry. |
| `GET` | `/api/v1/audit/logs` | Compliance & Audit | `COMPLIANCE_OFFICER`, `PLATFORM_OWNER`, `SUPER_ADMINISTRATOR` | Read-only query of immutable `audit_logs`. |
| `POST` | `/api/v1/governance/advisory` | Server-Side AI Proxy | `COMPLIANCE_OFFICER`, `SHARIA_GOVERNANCE_REVIEWER`, `LISTING_COMMITTEE_MEMBER` | Gemini server-side summarization/translation assist (`is_authoritative: false`). |
