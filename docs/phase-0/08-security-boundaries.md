# 08. Security Boundary Documentation

## 1. Trust Boundaries

1. **Browser <-> API Gateway**: Zero secrets in client bundle (`VITE_*` strictly excludes API keys, DB credentials, and signing secrets). All mutations require verified Firebase ID Tokens (`Authorization: Bearer`) checked server-side.
2. **Firebase Auth <-> PostgreSQL RBAC**: Firebase authenticates identity (`uid`, email verification). PostgreSQL `user_roles` is the sole authority for permissions. No client-supplied role claims are ever trusted.
3. **Halal Exchange <-> Halal Certification Platform**: Read-only mTLS/signed webhook integration. Halal Exchange verifies SHA-256 certificate digests against the upstream public key; it cannot forge or mutate Sharia verdicts.
4. **Application <-> Private Object Storage**: KYC identity documents and project whitepapers reside in private buckets with zero public ACLs. Time-limited signed URLs (max 5 minutes) are issued only after server-side RBAC check and audit logging.
5. **Application <-> Gemini AI Proxy**: Runs strictly on the Node.js server (`/api/v1/governance/advisory`). Input text is sanitized; outputs are watermarked `ADVISORY_ONLY` and persisted in `ai_advisory_logs` with `is_authoritative = FALSE`.

## 2. Prohibited Capabilities (Verified at Architecture & Schema Level)

- **No Private-Key Custody / Withdrawal Signing**: No HSM key-generation, mnemonic storage, or transaction-signing module exists in the repository.
- **No Margin / Leverage / Interest Products**: Excluded from types, PostgreSQL `CHECK` constraints, and API schemas.
- **No Production Fund Simulation**: Demo trading endpoints enforce `EXCHANGE_EXECUTION_MODE === 'DEMO_ONLY'` and tag every response with `isDemo: true`.
