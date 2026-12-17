# 07. Navigation Structure — Desktop, Tablet & Mobile

## Top Bar Contract (Public & Workspace Header)
Three-zone single-row header:
1. **Brand Zone**: Single-line `Halal Exchange` (`شعار منصة حلال إكسشينج`) wordmark.
2. **Primary Navigation Zone (5 Top-Level Destinations)**:
   - **Overview** (`نظرة عامة`) — Public institutional site, ecosystem boundaries, and spot-only principles.
   - **Certificates** (`سجل الشهادات`) — Halal Certificate Registry verification lookup.
   - **Spot Demo** (`تداول تجريبي`) — Clearly labelled `DEMO` spot trading workspace.
   - **Listings** (`إدراج المشاريع`) — Project Listing Portal & 5-pillar assessment workflow.
   - **Governance** (`الحوكمة والرقابة`) — RBAC Matrix, Database Schema, API Spec, Compliance & Audit Blueprint.
3. **Primary Action Zone**: Compact bilingual toggle (`EN / العربية`) + active Role Preview / Portal selector.

## Responsive Behavior
- **Desktop (`>= 1024px`)**: Full horizontal 3-zone header + split institutional workspace navigation where required.
- **Tablet (`768px–1023px`)**: Condensed spacing, responsive 2-column grids, sticky top bar under 72px.
- **Mobile (`< 768px`)**: Single-row header (`<= 64px`) with clean drawer navigation (`< 15%` viewport height cap).
