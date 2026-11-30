---
type: constitution
title: Remote Support 365 — Constitution
description: The non-negotiable principles every rsc-sdd phase obeys.
tags: [sdd, constitution]
timestamp: 2026-11-30T16:50:00-05:00
topic: sdd
version: v1.0.1
---

# Remote Support 365 — Constitution

> Version: v1.0.1 · Ratified: 2026-11-30 · Last amended: 2026-11-30
> The non-negotiable principles every rsc-sdd phase obeys. Canonical product/architecture context lives in `02-DOCS/wiki/index.md` and `src/config/pricing.ts`.

## 1. Stack canon

1. Primary runtime & language: TypeScript (`7.0.2`, strict `tsc --noEmit`) on Node `>=22.12.0`, pinned in `package.json`.
2. Fixed frameworks: React `19` + Vite `8` + Tailwind CSS `v4` (frontend), Express `4` BFF (`server.ts`), and Supabase PostgreSQL/RLS (`supabase/schema.sql`). Changing any core framework requires a MAJOR amendment.
3. Package manager: `npm` (with `package-lock.json` / `bun.lock` kept consistent; never commit `node_modules/`).

## 2. Quality bar

4. Type checking must pass cleanly (`npm run lint` / `tsc --noEmit`, zero errors) before any commit or PR.
5. Production bundle must build cleanly (`npm run build` / `vite build`) before merge.
6. Tests gate the merge: follow red → green → refactor for new logic and run `npm test` (`tsx --test`); never ship tautological tests.

## 3. Conventions

7. Commercial & pricing boundaries: punctual on-demand time-session tiers (`$25/$40/$50` for 30/50/60 min in `src/config/pricing.ts`, with historical `$15/$29/$39` fallback), Pyme monthly plans (`$39/$79`), and SaaS plans (`$29/$49/$79`) remain strictly separated in UI, types (`src/types/support.ts`), and server validation (`server.ts` / `src/server/`).
8. Commit messages: Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `chore(scope): ...`, `refactor(scope): ...`).

## 4. Branching & shipping

9. Work happens on a branch off `main` and merges via PR. Direct pushes of feature work to `main` are not allowed.
10. **Git authorship is the human's.** Commits and PRs are authored by the configured git user — no `Co-Authored-By` AI trailers or "generated with" footers.

## 5. Security, payments & legal floor

11. No secret is ever committed (`01-TOOLS/**/.env`, `.env.support`, API keys). AI keys (`GEMINI_API_KEY`) and payment secrets (`STRIPE_SECRET_KEY`, `PAYPAL_CLIENT_SECRET`) run exclusively on the server (`server.ts`), never in `src/` client bundles.
12. PCI-DSS compliance: card PAN/CVC/expiration are never captured or stored in React state; card/wallet flows use hosted Stripe Checkout or PayPal Orders with server-side verification.
13. Legal & GDPR/+18 compliance: strict `+18` date-of-birth gate, opt-in checkboxes unchecked by default, ARCO export/anonymization, and 1-click subscription cancellation must remain intact.
14. Multi-tenant isolation: Supabase queries and RPCs (`claim_ticket_atomically`) must preserve RLS tenant boundaries and RFC 4122 UUID validation (`isValidUuid`).

## 6. UX / accessibility floor

15. Minimum accessibility & responsive bar: WCAG AA contrast (`>= 4.5:1`), `Escape` modal dismissal, `:focus-visible` indicators, 0 px horizontal overflow across Desktop, Lenovo Tab P12, and mobile, and corporate palette (`#0B192C`, `#2563EB`, `#10B981`, `#F8FAFC`).

## 7. Knowledge & decisions

16. Every significant decision is appended to `02-DOCS/wiki/harness/decisions.md` or `02-DOCS/wiki/sdd/decisions.md` (and `docs/egm/01_DECISION_LOG.md` when architectural).

## Definition of Done (the merge bar `verify` runs against)

A change ships only when ALL hold:

- [ ] `npm run lint` (`tsc --noEmit`) passes with zero errors (principle 4).
- [ ] `npm run build` succeeds (principle 5).
- [ ] `npm test` passes for all relevant suites (principle 6).
- [ ] Pricing/catalog separation and Conventional Commits respected (principles 7-8).
- [ ] On a branch off `main`, authored by the human (principles 9-10).
- [ ] No secrets committed; server-only AI/payments, PCI-DSS, +18/GDPR, and RLS isolation preserved (principles 11-14).
- [ ] WCAG AA and responsive targets verified for UI changes (principle 15).
- [ ] Significant decisions logged (principle 16).

## Amendment log (append-only)

| Date | Version | Change | Why |
|------|---------|--------|-----|
| 2026-11-30 | v1.0.0 | Ratified initial constitution. | SDD baseline after harness bootstrap. |
| 2026-11-30 | v1.0.1 | Updated Principle 7 to `$25/$40/$50` time-session tiers (`src/config/pricing.ts`) and pointed canonical context to `02-DOCS/wiki/`. | Reconciled against `docs/egm/` archival. |
