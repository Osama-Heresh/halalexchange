# 02. Application Folder Structure — Modular Monorepo Foundation

Phase 0 establishes strict modular separation so teams can develop, audit, and deploy domains independently without leaking privileges across boundaries.

```
halal-exchange/
├── .env.example                          # Server-side environment variable contract (zero secrets)
├── index.html                            # Bilingual root HTML shell + typography preload
├── metadata.json                         # Application identity & server-side Gemini capability
├── package.json                          # Runtime & build scripts (tsx dev, node start, vite build)
├── server.ts                             # Express + Vite server entry point & API router mount
├── database/
│   ├── schema.sql                        # Authoritative PostgreSQL 16+ DDL & constraints
│   └── seeds/                            # Phase 1+ RBAC role & permission seed scripts
├── docs/
│   └── phase-0/                          # Complete Phase 0 Architecture & Governance Blueprint
│       ├── 01-technical-architecture.md
│       ├── 02-folder-structure.md
│       ├── 03-database-erd.md
│       ├── 04-api-specification.md
│       ├── 05-rbac-matrix.md
│       ├── 06-bilingual-design-system.md
│       ├── 07-navigation-structure.md
│       ├── 08-security-boundaries.md
│       ├── 09-environment-plan.md
│       └── 10-implementation-roadmap.md
└── src/
    ├── main.tsx                          # Client hydration entry point
    ├── index.css                         # Tailwind v4 + Brand tokens + RTL/LTR logical utilities
    ├── App.tsx                           # Top-level modular shell & workspace router
    ├── shared/                           # Cross-cutting contracts (zero business-specific leakage)
    │   ├── i18n/                         # EN/AR dictionaries, RTL direction controller, number/date formatters
    │   ├── types/                        # Shared TypeScript domain contracts (RBAC, Market, Cert, API)
    │   └── ui/                           # Reusable institutional design system components
    ├── modules/                          # 7 Strictly Separated Product Modules
    │   ├── public-website/               # Institutional landing, ecosystem boundaries, safeguards
    │   ├── certificate-registry/         # Read-only Halal Certificate verification & registry lookup
    │   ├── customer-portal/              # DEMO Spot Exchange terminal & portfolio preview (DEMO_ONLY)
    │   ├── project-listing-portal/       # Issuer portal & 5-pillar listing gate tracker
    │   ├── exchange-integration/         # Partner adapter status & Phase 2+ integration contract view
    │   ├── admin-console/                # RBAC matrix, user role governance, system boundary controls
    │   └── compliance-audit/             # KYC human-review queue, audit log ledger, AI advisory monitor
    └── server/                           # Backend Modular API & Middleware (Node.js / TypeScript)
        ├── config/                       # Execution mode lock (`DEMO_ONLY`), environment validation
        ├── middleware/                   # Auth verification, RBAC policy guard, audit trail emitter
        ├── routes/                       # Domain-scoped Express routers (/api/v1/*)
        └── services/                     # Halal cert verifier, Gemini server-side advisory proxy
```
