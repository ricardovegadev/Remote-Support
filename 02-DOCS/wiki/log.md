# Wiki Log

Append-only log of ingests, queries, and maintenance passes.

## [2026-11-30] bootstrap | harness APPLY

- Created `CLAUDE.md` and `AGENTS.md` at workspace root.
- Created `01-TOOLS/` with `_TEMPLATE`, `STRIPE`, `GOOGLE_AI`, and `SUPABASE`.
- Initialized `02-DOCS/inbox/`, `02-DOCS/raw/`, `02-DOCS/wiki/index.md`, `02-DOCS/wiki/gaps.md`, and `02-DOCS/wiki/operations/tooling-overview.md`.
- Logged decision in `02-DOCS/wiki/harness/decisions.md`.

## [2026-11-30] sdd-init + constitution | SDD calibrated and v1.0.0 ratified

- Refreshed `.rsc/skill-registry.md` (273 skills).
- Created `02-DOCS/wiki/sdd/config.yaml` (stack, `npm`, `tsx --test`, `npm run lint/test/build`).
- Ratified `02-DOCS/wiki/sdd/constitution.md` (`v1.0.0`) and created root `REVIEW.md`.
- Updated `02-DOCS/wiki/index.md` and marked SDD gap `[FILLED 2026-11-30]` in `02-DOCS/wiki/gaps.md`.

## [2026-11-30] compile | baseline architecture wiki

- Compiled `stack/frontend-vite.md`, `architecture/server-bff.md`, `database/supabase-rls.md`, and `payments/stripe-paypal.md` from current `origin/main` (`7901194`) sources.
- Updated `02-DOCS/wiki/index.md`.

## [2026-11-30] docs | update server-bff.md after modularization merge

- Synced `main` (`f2b60fd`), deleted obsolete `refactor/server-modularization-phase1..4` (local & remote).
- Updated `02-DOCS/wiki/architecture/server-bff.md` with the modular `src/server/{core,services,routes}/` map and `server.ts` (`408` lines).

## [2026-11-30] consolidate | migrate ADRs & archive docs/egm/

- Migrated ADR-01..ADR-13 to `02-DOCS/wiki/architecture/adr-decisions.md` (reconciled with `src/config/pricing.ts`: `$25/$40/$50` and `55%/58%/60%`).
- Amended `02-DOCS/wiki/sdd/constitution.md` (`v1.0.1`) Principle 7 to match current time-session pricing.
- Archived `docs/egm/` (`00_ELEPHANT_MEMORY.md`, `01_DECISION_LOG.md`, `README.md`) pointing to `02-DOCS/wiki/`.
