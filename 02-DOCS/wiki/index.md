# Knowledge Base Index

> **OKF v0.1 reserved file** — `index.md` carries **no frontmatter**. Links are
> standard markdown, relative to this file (`topic/article.md`), NEVER wikilinks.

## harness

Workspace control plane, user register, and append-only decisions.

| Article | Summary | Updated | Score |
|---------|---------|---------|-------|
| [User Profile](harness/user-profile.md) | Register (`technical`) and workspace goal | 2026-11-30 | 1.0 |
| [Harness Decisions Log](harness/decisions.md) | Append-only log of workspace decisions | 2026-11-30 | 1.0 |

## sdd

Spec-Driven Development configuration and non-negotiables.

| Article | Summary | Updated | Score |
|---------|---------|---------|-------|
| [Constitution](sdd/constitution.md) | Project non-negotiables (`v1.0.1`, ratified) | 2026-11-30 | 1.0 |
| [SDD Config](sdd/config.yaml) | Calibrated stack, test runners, and review budget | 2026-11-30 | 1.0 |
| [Spec: Server Modularization](sdd/specs/server-modularization.md) | Clarified WHAT/WHY contract for re-aligning `server.ts` modularization | 2026-11-30 | 1.0 |
| [Plan: Server Modularization](sdd/plans/server-modularization.md) | Technical blueprint and Slice 0–6 map from `main` (`ad6f3b5`) | 2026-11-30 | 1.0 |
| [Spec: Atomic Dispatch & Scheduler](sdd/specs/atomic-dispatch-scheduler.md) | Clarified WHAT/WHY for ADR-08 + ADR-12 (5m reminder, 15m `$0` void, OIDC) | 2026-11-30 | 1.0 |
| [Plan: Atomic Dispatch & Scheduler](sdd/plans/atomic-dispatch-scheduler.md) | Technical blueprint, SQL migration, and Slice 1–4 map | 2026-11-30 | 1.0 |
| [Spec: Closure Evidence & No-Show](sdd/specs/closure-evidence-no-show.md) | Clarified WHAT/WHY for Phase 5 (double closure evidence + repeat no-show control) | 2026-11-30 | 1.0 |
| [Plan: Closure Evidence & No-Show](sdd/plans/closure-evidence-no-show.md) | Technical blueprint, SQL migration, and Slice 1–4 map | 2026-11-30 | 1.0 |
| [Spec: Auto-Capture 48h & Scheduler](sdd/specs/auto-capture-48h-scheduler.md) | Clarified WHAT/WHY for Phase 7 (48h auto-capture, dispute/evidence guards, OIDC) | 2026-11-30 | 1.0 |
| [Plan: Auto-Capture 48h & Scheduler](sdd/plans/auto-capture-48h-scheduler.md) | Technical blueprint, SQL migration, and Slice 1–3 map | 2026-11-30 | 1.0 |
| [Spec: Admin Dev Analytics](sdd/specs/admin-net-analytics.md) | Clarified WHAT/WHY for traffic, active users, DB pressure, and scaling/security alerts | 2026-12-01 | 1.0 |
| [Plan: Admin Dev Analytics](sdd/plans/admin-net-analytics.md) | Technical blueprint and Slice 1–3 map (zero Supabase overhead) | 2026-12-01 | 1.0 |

## operations

Operational tooling for external providers (`01-TOOLS/`).

| Article | Summary | Updated | Score |
|---------|---------|---------|-------|
| [Operational Tooling Overview](operations/tooling-overview.md) | Catalog of `STRIPE`, `GOOGLE_AI`, and `SUPABASE` CLI smoke-tests | 2026-11-30 | 1.0 |

## ops

Operational runbooks, backups, and disaster recovery procedures.

| Article | Summary | Updated | Score |
|---------|---------|---------|-------|
| [Disaster Recovery & Automated Backup Runbook](ops/disaster-recovery.md) | RPO 24h / RTO 30m, SHA-256 verification, `pg_restore`, and pre-reset snapshot policy | 2026-12-02 | 1.0 |

## stack

Frontend stack, design tokens, and Vite/Cloud Run configuration.

| Article | Summary | Updated | Score |
|---------|---------|---------|-------|
| [Frontend Stack](stack/frontend-vite.md) | React 19, Vite 8, Tailwind v4 tokens, i18n, and pricing config | 2026-11-30 | 1.0 |

## architecture

Backend BFF endpoints and server boundaries.

| Article | Summary | Updated | Score |
|---------|---------|---------|-------|
| [Express BFF Architecture](architecture/server-bff.md) | Endpoint map in `server.ts` across telemetry, tickets, AI, payments, and admin | 2026-11-30 | 1.0 |
| [Architectural Decisions (ADR-01–13)](architecture/adr-decisions.md) | Migrated ADRs reconciled with `$25/$40/$50` pricing and `55/58/60%` net commissions | 2026-11-30 | 1.0 |

## database

Supabase PostgreSQL schema, RLS, and migrations.

| Article | Summary | Updated | Score |
|---------|---------|---------|-------|
| [Supabase Schema & RLS](database/supabase-rls.md) | Core tables, atomic RPCs, and 8 migrations | 2026-11-30 | 1.0 |

## payments

PCI-DSS checkout and server-side payment verification.

| Article | Summary | Updated | Score |
|---------|---------|---------|-------|
| [Stripe & PayPal Payments](payments/stripe-paypal.md) | Hosted Stripe Checkout, PayPal Orders v2, and tier separation | 2026-11-30 | 1.0 |
