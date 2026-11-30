---
type: plan
title: Plan — Autocaptura 48h y Liberación de Fondos con Cloud Scheduler OIDC (Fase 7)
description: Blueprint técnico, migración SQL aditiva y mapa de slices para autocaptura atómica 48h y liberación de payouts con OIDC e idempotencia.
tags: [sdd, plan, phase-7, adr-11, adr-12, auto-capture, scheduler]
timestamp: 2026-11-30T18:00:00Z
topic: sdd
slug: auto-capture-48h-scheduler
status: approved
---

# Plan — Autocaptura 48h y Liberación de Fondos con Cloud Scheduler OIDC (Fase 7)

> Spec: [../specs/auto-capture-48h-scheduler.md](../specs/auto-capture-48h-scheduler.md) · Constitution: [../constitution.md](../constitution.md) · Status: approved
> Last updated: 2026-11-30

## 0. Global Constraints

- **OIDC & Idempotency (ADR-12):** Reuse `buildRequireSchedulerOidc(deps)` (`src/server/core/schedulerAuth.ts`) and `public.scheduler_job_runs` (`idempotency_key` deduplication). Zero `setInterval` in production.
- **Double-evidence & Dispute Guard (Fase 5 + ADR-11):** Never auto-capture if `disputed_at != null`, `dispute_reason != null`, `resolution_outcome` is non-resolved, or `evaluateClosureEvidence` fails (unless `closure_evidence_verified_at != null` already verified it at closure).
- **48h Payout Hold Window:** `PAYOUT_RELEASE_HOLD_HOURS` env var (default `48`). Auto-captured or confirmed payouts start `pending` with `available_at = now + holdHours` and transition to `scheduled` once `available_at <= now` without active dispute.
- **Single-payout invariant:** `technician_payouts` enforces unique `ticket_id` so retries/concurrency never create duplicate payouts.
- **Verification & Tier 2:** `npm run lint && npm test && npm run build` must exit `0` per slice. `paymentRoutes.ts`, `ticketRoutes.ts`, `ticketLogic.ts`, and `supabase/migrations/*` are Tier 2.

## 1. Architecture & Contracts

```text
[ Cloud Scheduler ] --(OIDC Bearer)--> [ requireSchedulerOidc ]
                                               |
                                               v
                               [ POST /api/internal/auto-capture-sweep ]
                                               |
                        +----------------------+----------------------+
                        | 1) scheduler_job_runs idempotency check     |
                        v                                             v
        [ evaluateAutoCaptureCandidate() ]             [ releaseMaturePayouts() ]
          |-- disputed? -> block (blockedDisputed)       |-- available_at <= now & !disputed
          |-- missing double evidence? -> block          '-- pending -> scheduled
          '-- eligible & due -> gateway capture + atomic ticket paid + payout(pending, +48h)
```

### Pure Domain Helper (`src/utils/ticketLogic.ts`)
- `evaluateAutoCaptureCandidate(ticket, { minPresenceMinutes, nowMs })`:
  - Checks `status === 'pending_client_confirmation'`, `payment_status === 'authorized'`, `auto_capture_at <= nowMs`.
  - Blocks if `disputed_at`, `dispute_reason`, or `(resolution_outcome && resolution_outcome !== 'resolved')` -> `{ eligible: false, reason: 'disputed' }`.
  - Blocks if `!ticket.closure_evidence_verified_at` AND `!evaluateClosureEvidence(ticket, { minPresenceMinutes }).ok` -> `{ eligible: false, reason: 'incomplete_evidence' }`.
  - Calls `evaluateCaptureEligibility({ ticket, actor: 'admin', parsedRating: null, authoritativeAmountUsd, nowMs })` to verify gateway window.

### Server Service (`src/server/services/autoCaptureService.ts`)
- `runAutoCaptureSweep({ deps?, nowMs?, idempotencyKey? })`:
  - Deduplicates via `scheduler_job_runs` (or `sandboxSchedulerRuns` in sandbox).
  - Scans `pending_client_confirmation` + `authorized` tickets (`auto_capture_at <= nowIso`).
  - Evaluates `evaluateAutoCaptureCandidate`; counts `captured`, `blockedDisputed`, `blockedIncompleteEvidence`, `blockedExpiredGateway`, `errors`.
  - Executes gateway capture (Stripe/PayPal/sandbox), performs conditional atomic update (`payment_status = 'paid'`, `status = 'resolved'`, `auto_captured_at = nowIso`, `payout_available_at = now + 48h`), inserts idempotent `technician_payouts` (`status: 'pending'`, `available_at: now + 48h`), and writes `audit_logs`.
  - Promotes mature `pending` payouts (`available_at <= nowIso`, ticket not disputed) to `scheduled` (`payoutsReleased` count).
  - Records summary in `scheduler_job_runs`.

### Route (`src/server/routes/paymentRoutes.ts`)
- `POST /api/internal/auto-capture-sweep` protected by `buildRequireSchedulerOidc(deps)`, reading `idempotencyKey` from body or `x-cloudscheduler-jobname:x-cloudscheduler-scheduletime` headers, allowing `nowMs` override only when `!isProduction`.

## 2. Additive SQL Migration

File: **`supabase/migrations/20261130020000_auto_capture_and_payout_release.sql`** (non-destructive, idempotent):
- `ALTER TABLE public.tickets`:
  - `ADD COLUMN IF NOT EXISTS auto_captured_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS payout_available_at timestamptz`
- Partial index `idx_tickets_autocapture_due` on `public.tickets (auto_capture_at) WHERE status = 'pending_client_confirmation' AND payment_status = 'authorized' AND disputed_at IS NULL`.
- `ALTER TABLE public.technician_payouts`:
  - `ADD COLUMN IF NOT EXISTS available_at timestamptz`
- Unique index `idx_technician_payouts_ticket_unique` on `public.technician_payouts (ticket_id) WHERE ticket_id IS NOT NULL`.

## 3. Exact Slice Map (ordered)

| Slice | Scope & Files | Risk Tier | Gate |
|---|---|---|---|
| **Slice 1 (SQL + Domain Logic)** | `supabase/migrations/20261130020000_auto_capture_and_payout_release.sql`, `src/types/support.ts`, `src/server/core/config.ts` (`getPayoutReleaseHoldHours`), `src/utils/ticketLogic.ts` (`evaluateAutoCaptureCandidate`) + `src/utils/ticketLogic.test.ts` | Tier 2 (`supabase/migrations/`, `ticketLogic.ts`) | `npm run lint && npm test && npm run build` |
| **Slice 2 (Auto-Capture Service)** | `src/server/services/autoCaptureService.ts` (48h sweep, dispute/evidence guards, gateway capture, idempotent `technician_payouts` with `available_at`, payout release `pending -> scheduled`, `scheduler_job_runs` idempotency) + `src/server/services/ticketService.ts` (`PayableTicket` fields & `sandboxPayouts` / `available_at`) | Tier 1/2 | `npm run lint && npm test && npm run build` |
| **Slice 3 (OIDC Route & HTTP Tests)** | `src/server/routes/paymentRoutes.ts` (`POST /api/internal/auto-capture-sweep` + `available_at` on manual capture payout) + `src/server/server.test.ts` HTTP integration tests (OIDC 401/403, 48h capture, dispute block, incomplete-evidence block, idempotency, 48h payout release) | Tier 2 (`paymentRoutes.ts`) | `npm run lint && npm test && npm run build` |
