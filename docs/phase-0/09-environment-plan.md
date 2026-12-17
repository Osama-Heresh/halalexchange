# 09. Development & Production Environment Plan

## Environment Matrix

| Dimension | Local Development | Staging / Sandbox (Demo) | Production (Post-Authorization Only) |
| :--- | :--- | :--- | :--- |
| **Execution Mode** | `DEMO_ONLY` | `DEMO_ONLY` | `PRODUCTION_AUTHORIZED` (Locked until partner + legal sign-off) |
| **Database** | Local / Dev PostgreSQL 16 (`halal_exchange_dev`) | Managed Cloud SQL PostgreSQL (Private VPC) | Managed Cloud SQL PostgreSQL (HA, Point-in-Time Recovery, Encrypted) |
| **Cache** | Local / Dev Redis | Managed Redis (TLS + Auth) | Managed Redis Cluster (Private VPC) |
| **Authentication** | Firebase Auth Dev Project | Firebase Auth Staging Project | Firebase Auth Production Project + Mandatory Hardware/App MFA for Internal Roles |
| **Object Storage** | Private Dev Bucket | Private Staging Bucket (CMEK) | Private Prod Bucket (CMEK + Object Lock for Compliance) |
| **CI/CD Pipeline** | PR checks (`tsc --noEmit`, `vite build`, unit/schema lint) | GitHub Actions -> Staging deploy on `main` merge | GitHub Actions -> Manual Compliance & Platform Owner approval gate + signed container |

## GitHub CI/CD Quality Gates

1. `npm run lint` (`tsc --noEmit`) — zero TypeScript errors.
2. `npm run build` — verified production client bundle.
3. SQL DDL lint & migration check — confirms no destructive table drops and preserves spot-only `CHECK` constraints.
4. Secret scanning — blocks any commit containing `GEMINI_API_KEY`, private keys, or database credentials.
