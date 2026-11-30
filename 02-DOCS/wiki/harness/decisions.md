# Harness Decisions Log

Append-only log of workspace and architecture decisions. Entries are never edited or deleted.

---

## 2026-11-30 — Bootstrap Harness on `chore/harness-bootstrap` from `origin/main`

- **Context:** `refactor/server-modularization-phase4` (`c2a487c`) diverged from `origin/main` (`7901194`) with conflicts in `server.ts` against `+52,448` lines of recent work (Factory Engineering V3, payment security hardening, bilingual AI assistant).
- **Decision:** Desacoplar el bootstrap de RSC Harness en una rama independiente (`chore/harness-bootstrap`) creada desde `origin/main` (`7901194`), sin tocar `server.ts` ni código runtime.
- **Outcome:** Se generaron `CLAUDE.md`, `AGENTS.md`, `01-TOOLS/` (`STRIPE`, `GOOGLE_AI`, `SUPABASE`) y la estructura base `02-DOCS/`.
