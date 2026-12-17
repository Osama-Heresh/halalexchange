# 05. Role-Based Access Control (RBAC) Matrix

All 8 roles follow **strict least-privilege** and **separation-of-duties** rules. A single user cannot self-approve a listing, modify audit logs, or bypass human review.

## Legend
- **R**: Read (scoped to least privilege)
- **C**: Create / Submit
- **V**: Review / Verify (non-final or domain-scoped)
- **A**: Approve / Final Sign-Off
- **—**: Explicitly Denied (`403 Forbidden` + Audit Log)

| Resource / Action | Platform Owner | Super Admin | Compliance Officer | Sharia Reviewer | Listing Committee | Customer Support | Project Applicant | Individual Customer |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Platform Architecture & Config** | R / A | R / C | R | R | R | — | — | — |
| **User Role Assignments (RBAC)** | R / A | R / C | R | — | — | — | — | — |
| **Halal Certificate Sync & Sharia Check** | R | R | R | R / V | R | R | R (Public) | R (Public) |
| **Project Listing Application** | R | R | R | R / V | R | — | C / R (Own) | — |
| **5-Pillar Listing Assessment (Tech/Legal/Sec/Liq/Risk)** | R | R | R / V | R | R / V / A | — | R (Summary) | — |
| **Final Market Listing Activation** | A (Dual) | C | V (Gate) | V (Gate) | A (Dual) | — | — | — |
| **Customer KYC / Sanctions Review** | — | — | R / V / A | — | — | R (Masked) | — | C / R (Own) |
| **Demo Spot Trading Workspace** | — | — | R (Audit) | — | — | R (Ticket) | — | C / R (Own) |
| **Exchange Partner Connector Auth** | A (Dual) | C | V (Gate) | — | — | — | — | — |
| **Immutable Audit Logs** | R | R | R | R (Sharia) | R (Listing) | — | — | — |
| **AI Advisory Assist (Gemini)** | R | R | C / R | C / R | C / R | — | — | — |

## Non-Negotiable Separation-of-Duties Invariants

1. **AI Non-Authority**: Gemini AI has zero RBAC role and cannot execute `APPROVE` on Sharia status, asset listing, KYC verification, or partner authorization.
2. **Audit Log Immutability**: Even `PLATFORM_OWNER` and `SUPER_ADMINISTRATOR` have `READ`-only access to `audit_logs` via the application tier; `UPDATE` and `DELETE` are revoked at the PostgreSQL database role level.
3. **Dual-Control on Market Activation**: Enabling a market requires (a) verified valid Halal certificate (`SHARIA_GOVERNANCE_REVIEWER`), (b) all 5 pillars passed (`LISTING_COMMITTEE_MEMBER`), (c) compliance sign-off (`COMPLIANCE_OFFICER`), and (d) operational activation (`PLATFORM_OWNER` / `SUPER_ADMINISTRATOR`).
4. **Support Isolation**: `CUSTOMER_SUPPORT` views masked PII and demo order support context only; cannot approve KYC, adjust balances, or override compliance holds.
