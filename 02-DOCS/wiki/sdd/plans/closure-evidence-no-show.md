---
type: plan
title: Plan — Evidencia Doble de Cierre y Control de No-Show (Fase 5)
description: Blueprint técnico, migración SQL aditiva y mapa de slices para evidencia doble de cierre y registro/marcaje de no-show repetido.
tags: [sdd, plan, phase-5, closure-evidence, no-show]
timestamp: 2026-11-30T17:32:00Z
topic: sdd
slug: closure-evidence-no-show
status: approved
---

# Plan — Evidencia Doble de Cierre y Control de No-Show (Fase 5)

> Spec: [../specs/closure-evidence-no-show.md](../specs/closure-evidence-no-show.md) · Constitution: [../constitution.md](../constitution.md) · Status: approved
> Last updated: 2026-11-30

## 0. Global Constraints

- **Configurable thresholds (env):**
  - `CLOSURE_MIN_PRESENCE_MINUTES` (default `3`, `>= 0`).
  - `NO_SHOW_REPEAT_THRESHOLD` (default `2`, `>= 1`).
- **Persistence over in-memory:** `POST /api/tickets/:code/heartbeat` must persist first/last client & technician heartbeat timestamps on `tickets` (Supabase + sandbox), not only in `clientHeartbeatRegistry`.
- **Zero PII in unassigned pool:** `is_repeat_no_show` and `client_no_show_count` are exposed as operational risk flags without leaking `client_email` or `client_name` in `GET /api/operator/ticket-pool`.
- **Idempotency:** `client_no_show_records` enforces `UNIQUE (ticket_id)` so repeated `no-show` or `void(client_absent)` calls never double-count the same ticket.
- **Verification & Tier 2:** `npm run lint && npm test && npm run build` must pass on every slice. `ticketRoutes.ts`, `paymentRoutes.ts`, `ticketLogic.ts`, and `supabase/migrations/*` are Tier 2.

## 1. Architecture & Contracts

```text
[ Client Room ] --(heartbeat: client)--> [ POST /api/tickets/:code/heartbeat ]
[ Tech Portal ] --(heartbeat: tech)---->         | (persists first/last timestamps)
                                                 v
[ Tech Portal ] --(close-resolved)-----> [ evaluateClosureEvidence() ]
                                           |-- 409 if missing consent / claim / overlap >= Xm
                                           '-- 200 -> status = pending_client_confirmation
                                                      + closure_evidence_verified_at

[ Tech Portal ] --(no-show)------------> [ POST /api/tickets/:code/no-show ]
                                           |-- insert client_no_show_records (unique ticket_id)
                                           |-- void $0 if authorized (Stripe/PayPal/sandbox)
                                           '-- compute noShowCount & isRepeatNoShow (>= Y)
```

### Pure Domain Helper (`src/utils/ticketLogic.ts`)
- `evaluateClosureEvidence(ticket, { minPresenceMinutes, nowMs? })`:
  - Returns `{ ok: true, presenceMinutes, requiredMinutes }` OR `{ ok: false, missing: ClosureMissingReason[], presenceMinutes, requiredMinutes, error }`.
  - Checks:
    1. `consent_accepted === true` and `payment_status === 'authorized' || payment_status === 'paid'`.
    2. `Boolean(ticket.assigned_technician_id || ticket.assigned_to)` and `Boolean(ticket.claimed_at)`.
    3. Overlap between `[client_first_heartbeat_at, client_last_heartbeat_at]` and `[technician_first_heartbeat_at, technician_last_heartbeat_at]` `>= minPresenceMinutes * 60_000`.

### Server Service (`src/server/services/closureNoShowService.ts`)
- `recordTicketHeartbeatTimestamps(ticket, role, nowIso)`: updates `client_first_heartbeat_at` / `client_last_heartbeat_at` or `technician_first_heartbeat_at` / `technician_last_heartbeat_at` in Supabase (`tickets`) and `sandboxTickets`.
- `recordClientNoShow({ ticket, actorUserId, actorRole, reason, nowIso })`:
  - Idempotently inserts into `public.client_no_show_records` (or `sandboxNoShowRecords`).
  - Voids `$0` if `payment_status === 'authorized'` (reusing existing gateway void helper / state update).
  - Returns `{ noShowCount, isRepeatNoShow, threshold, alreadyRecorded }`.
- `getClientNoShowSummary(clientEmail)`: returns `{ noShowCount, isRepeatNoShow, threshold }`.

### Routes
- `POST /api/tickets/:code/heartbeat` (`ticketRoutes.ts`): persists heartbeat timestamps via `recordTicketHeartbeatTimestamps`.
- `POST /api/tickets/:code/close-resolved` (`ticketRoutes.ts`): operator auth (assigned tech/supervisor/admin/owner), validates `evaluateClosureEvidence`, transitions to `pending_client_confirmation`, sets `closure_evidence_verified_at` and `auto_capture_at`, writes `audit_logs`.
- `POST /api/tickets/:code/no-show` (`ticketRoutes.ts`): operator auth, calls `recordClientNoShow`, writes `audit_logs`, returns updated ticket & `noShowCount` / `isRepeatNoShow`.
- `POST /api/payments/void` (`paymentRoutes.ts`): when `resolutionOutcome === 'client_absent'`, also calls `recordClientNoShow` idempotently.
- `POST /api/tickets`, `GET /api/operator/ticket-pool`, `GET /api/tickets/:code` (`ticketRoutes.ts`): enrich with `client_no_show_count` and `is_repeat_no_show` (no PII leaked in pool).

## 2. Additive SQL Migration

File: **`supabase/migrations/20261130010000_closure_evidence_and_no_show.sql`** (100% non-destructive, idempotent):
- `ALTER TABLE public.tickets`:
  - `ADD COLUMN IF NOT EXISTS client_first_heartbeat_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS client_last_heartbeat_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS technician_first_heartbeat_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS technician_last_heartbeat_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS closure_evidence_verified_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS no_show_marked_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS no_show_marked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL`
  - `ADD COLUMN IF NOT EXISTS no_show_reason text`
  - `ADD COLUMN IF NOT EXISTS client_no_show_count integer NOT NULL DEFAULT 0`
  - `ADD COLUMN IF NOT EXISTS is_repeat_no_show boolean NOT NULL DEFAULT false`
- `CREATE TABLE IF NOT EXISTS public.client_no_show_records`:
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `client_email text NOT NULL`
  - `organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL`
  - `ticket_id uuid NOT NULL UNIQUE REFERENCES public.tickets(id) ON DELETE CASCADE`
  - `ticket_code text NOT NULL`
  - `marked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL`
  - `reason text`
  - `created_at timestamptz NOT NULL DEFAULT now()`
- Index `idx_client_no_show_email` on `public.client_no_show_records (lower(client_email), created_at DESC)`.
- `ALTER TABLE public.client_no_show_records ENABLE ROW LEVEL SECURITY;` (service_role only).

## 3. Exact Slice Map (ordered)

| Slice | Scope & Files | Risk Tier | Gate |
|---|---|---|---|
| **Slice 1 (SQL + Domain Logic)** | `supabase/migrations/20261130010000_closure_evidence_and_no_show.sql`, `src/types/support.ts`, `src/server/core/config.ts` (`getClosureMinPresenceMinutes`, `getNoShowRepeatThreshold`), `src/utils/ticketLogic.ts` (`evaluateClosureEvidence`) + `src/utils/ticketLogic.test.ts` | Tier 2 (`supabase/migrations/`, `ticketLogic.ts`) | `npm run lint && npm test && npm run build` |
| **Slice 2 (Service Layer)** | `src/server/services/closureNoShowService.ts` (heartbeat persistence, idempotent `recordClientNoShow` + `$0` void, `getClientNoShowSummary`) + `src/server/services/ticketService.ts` (`PayableTicket` fields) + `src/server/core/sandboxStore.ts` (`sandboxNoShowRecords`) | Tier 1/2 | `npm run lint && npm test && npm run build` |
| **Slice 3 (Routes & HTTP Tests)** | `src/server/routes/ticketRoutes.ts` (persist heartbeats, `POST /api/tickets/:code/close-resolved`, `POST /api/tickets/:code/no-show`, enrich `POST /api/tickets`, `ticket-pool`, `GET /api/tickets/:code`), `src/server/routes/paymentRoutes.ts` (sync `client_absent` void -> `recordClientNoShow`) + `src/server/server.test.ts` HTTP integration tests | Tier 2 (`ticketRoutes.ts`, `paymentRoutes.ts`) | `npm run lint && npm test && npm run build` |
| **Slice 4 (Tech Portal & App UI)** | `src/components/TicketsManagementView.tsx`, `src/components/TechPortalView.tsx`, `src/App.tsx`: show `"No-show repetido (N)"` badge, `"Registrar no se presentó"` action calling `/no-show`, and wire `handleResolveTicket` through `/close-resolved` with clear missing-evidence feedback | Tier 1 | `npm run lint && npm test && npm run build` |
