# 06. Bilingual Design System (English LTR & Arabic RTL)

## 1. Brand Color System (60-30-10 Institutional Discipline)

- **Canvas (60%)**: `#FFFFFF` Pure White (`--hx-canvas`) & `#F8FAFC` Slate-50 subtle surface (`--hx-surface`).
- **Institutional Navy (30% structure & primary authority)**: `#102B46` (`--hx-navy`). Used for primary headers, institutional typography, active navigation indicators, and high-trust containers.
- **Emerald Primary Action (10% accent)**: `#168B74` (`--hx-emerald`). Used for primary verified actions, Sharia verification anchors, and active focus states.
- **Positive Execution / Confirmation**: `#22C55E` (`--hx-green`). Used strictly paired with explicit text labels (never color alone) for valid certificate verification and spot buy confirmations.
- **DEMO Mode Institutional Notice**: Warm Slate/Amber border (`#D97706` / `#FEF3C7` surface) reserved exclusively for unambiguous `DEMO` trading labels.

## 2. Bilingual Typography Pairing

| Role | English (LTR) | Arabic (RTL) | Technical Rule |
| :--- | :--- | :--- | :--- |
| **Display & UI Sans** | `Plus Jakarta Sans` (500, 600, 700) | `IBM Plex Sans Arabic` (500, 600, 700) | `text-wrap: balance` on headlines; no all-caps shouting. |
| **Body Prose** | `Plus Jakarta Sans` (400, 500) | `IBM Plex Sans Arabic` (400, 500) | `15px–16px`, line-height `1.6` (EN) / `1.75` (AR for diacritic clearance). |
| **Financial & Data Numerals** | `IBM Plex Mono` (`tabular-nums`) | `IBM Plex Mono` (`tabular-nums`, `dir="ltr"`) | Prices, quantities, SHA-256 digests, and timestamps remain `dir="ltr"` inside RTL layouts for decimal integrity. |

## 3. Complete RTL / LTR Logical Rules

1. **Root Document Switching**: Toggling language updates `<html lang="ar" dir="rtl">` or `<html lang="en" dir="ltr">`.
2. **CSS Logical Properties Only**: Use `ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`, and `border-s` / `border-e` instead of physical `ml-`, `mr-`, `left-`, `right-`.
3. **Directional Icons**: Arrows (`ArrowRight`, `ChevronRight`) mirror via `rtl:rotate-180`; financial charts, order book prices, and ticker pairs stay numerically anchored (`dir="ltr"`).
4. **Zero-Pill Metadata**: Dates, categories, and certificate metadata render as unboxed typographic rows separated by `·`, avoiding crowded pill badges.
