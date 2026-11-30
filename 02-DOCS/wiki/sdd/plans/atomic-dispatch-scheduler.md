---
type: plan
title: Plan — Despacho Atómico Multicanal, Notificaciones y Cloud Scheduler (ADR-08 + ADR-12)
description: Blueprint técnico, migración SQL no destructiva y mapa de slices para ADR-08 y ADR-12.
tags: [sdd, plan, adr-08, adr-12, dispatch, scheduler]
timestamp: 2026-11-30T17:00:00Z
topic: sdd
slug: atomic-dispatch-scheduler
status: approved
---

# Plan — Despacho Atómico Multicanal, Notificaciones y Cloud Scheduler (ADR-08 + ADR-12)

> Spec: [../specs/atomic-dispatch-scheduler.md](../specs/atomic-dispatch-scheduler.md) · Constitution: [../constitution.md](../constitution.md) · Status: approved
> Last updated: 2026-11-30

## 0. Global Constraints

- **Dispatch thresholds:** `DISPATCH_REMINDER_MINUTES` default `5` (`X = 5` min); `DISPATCH_EXPIRY_MINUTES` default `15` (`Y = 15` min). Both configurable via env.
- **Zero PII before claim:** Dispatch emails & panel alerts never include `client_name`, `client_email`, `client_birth_date`, `rustdesk_id`, or raw `problem_description` PII before `claim_ticket_atomically`.
- **Honest wait estimate:** When no real acceptance-time history exists, return `estimatedWaitMinutes: null` and UI renders `"Sin datos aún"`.
- **Atomic `$0` void & retry:** Unclaimed expired tickets transition conditionally (`assigned_to IS NULL` and `payment_status = 'authorized'`) to `payment_status = 'voided'`, `status = 'refunded'`, `dispatch_expired_at = now`. Retry creates a **new** pre-filled ticket (`retried_from_ticket_id`), leaving expired ticket + `audit_logs` intact.
- **Cloud Scheduler OIDC (ADR-12):** Sweep endpoint requires valid Google Cloud OIDC token (verified via `ServerAppDeps.verifySchedulerOidcToken` or JWKS/Google `tokeninfo` in prod; admin bearer fallback allowed only when `!isProduction`), plus `idempotency_key` deduplication. Never use `setInterval` in production.
- **Verification & Tier 2:** `npm run lint && npm test && npm run build` must exit `0` per slice. `paymentRoutes.ts`, `ticketRoutes.ts`, `supabase/migrations/*` are Tier 2 (`REVIEW.md`).

## 1. Context & constraints

- Acceptance criteria: Spec §Acceptance #1–#6 (selective compatible `Disponible` notifications, `"Sin datos aún"`, 5m idempotent reminder, 15m `$0` void + client notice + retry new ticket, OIDC `401/403` fail-closed).
- Constitution rules: TypeScript strict, server-only secrets, PCI-DSS, GDPR/+18, RLS isolation, human authorship.
- Out of scope: Capture/48h auto-capture (Phase 7), weekly manual payouts (Phase 6), physical `gcloud scheduler` provisioning command (deploy runbook).

## 2. Architecture

```text
[ paymentRoutes / ticket authorized ]
       |
       v
[ dispatchService.notifyCompatibleTechnicians ] ---> [ transactionalEmailService (Resend) ]
       ^                                                (no PII: category, OS, tier, code)
       |
[ Cloud Scheduler ] --(OIDC Bearer)--> [ schedulerAuth ] --> [ POST /api/internal/dispatch-sweep ]
                                                                    |
                                           +------------------------+------------------------+
                                           | (age >= X=5m, !reminded)                        | (age >= Y=15m, !claimed)
                                           v                                                 v
                              [ reminder (idempotent) ]                        [ void $0 + client email + audit ]
```

- **`src/server/core/schedulerAuth.ts`** *(internal)* — Verifies Google Cloud Scheduler OIDC Bearer token (`aud`, `iss`, `email`) with injectable `deps.verifySchedulerOidcToken` for tests; fail-closed in production.
- **`src/server/services/dispatchService.ts`** *(internal)* — Compatible `Disponible` technician matching (OS + specialty), zero-PII email dispatch, idempotent `5m` reminder sweep, conditional `15m` `$0` void (Stripe/PayPal/sandbox) + client notification, and `scheduler_job_runs` idempotency guard.
- **`src/server/routes/ticketRoutes.ts` & `paymentRoutes.ts`** *(internal, Tier 2)* — Trigger initial dispatch on `authorized`, expose `POST /api/internal/dispatch-sweep`, and `POST /api/tickets/:code/retry` (creates new pre-filled ticket from expired/voided ticket).
- **`src/components/ConnectionRoom.tsx` & `LandingSections` / `publicRoutes.ts`** *(internal)* — Show `"Sin datos aún"` when `estimatedWaitMinutes === null` and render expiration notice + *"Reintentar solicitud"* CTA when `dispatch_expired_at` is set.

**Top architectural decision:** Isolate all matching, OIDC verification, and sweep idempotency in `dispatchService.ts` + `schedulerAuth.ts` (injectable via `ServerAppDeps`) so `paymentRoutes.ts` and `ticketRoutes.ts` only wire thin hooks, keeping Tier 2 diffs small and 100% testable in `npm test`.

## 3. Interfaces & contracts

```text
schedulerAuth.buildRequireSchedulerOidc(deps) -> ExpressMiddleware
  - returns 401/403 if missing/invalid OIDC token in production
  - invokes deps.verifySchedulerOidcToken(token) when provided

dispatchService.notifyCompatibleTechnicians(ticket, kind: 'initial' | 'reminder') -> { notifiedCount, emailProvider }
  - invariant: only active + availability_status='available' + accepting_requests=true + OS/specialty match
  - invariant: zero client PII in email payload

dispatchService.runDispatchSweep({ nowMs?, idempotencyKey? }) -> { scanned, remindersSent, expiredVoided, skippedIdempotent }
  - invariant: atomic/conditional guard prevents voiding an already-claimed ticket

POST /api/tickets/:code/retry (requires valid x-ticket-token) -> 201 { ticket: newTicket }
  - precondition: original ticket is voided/expired (dispatch_expired_at != null)
  - postcondition: new ticket created with retried_from_ticket_id = original.id; original untouched
```

## 4. Data model & SQL Migration

Independent non-destructive migration: **`supabase/migrations/20261130000000_atomic_dispatch_and_scheduler.sql`** (100% idempotent, additive only):
- `ALTER TABLE public.tickets`:
  - `ADD COLUMN IF NOT EXISTS dispatch_notified_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS dispatch_reminder_sent_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS dispatch_expired_at timestamptz`
  - `ADD COLUMN IF NOT EXISTS retried_from_ticket_id uuid REFERENCES public.tickets(id) ON DELETE SET NULL`
- Partial index `idx_tickets_dispatch_pending` on `public.tickets (payment_status, status, authorized_at) WHERE assigned_to IS NULL AND payment_status = 'authorized'`.
- `CREATE TABLE IF NOT EXISTS public.scheduler_job_runs` (`id uuid PK`, `job_name text`, `idempotency_key text UNIQUE`, `summary jsonb`, `created_at timestamptz`) with RLS enabled (no public/authenticated access; `service_role` only).

## 5. Exact Slice Map (ordered)

| Slice | Scope & Files | Risk Tier | Gate |
|---|---|---|---|
| **Slice 1 (DB + Core Auth)** | `supabase/migrations/20261130000000_atomic_dispatch_and_scheduler.sql`, `src/server/core/config.ts` (`ServerAppDeps` OIDC hook + env thresholds), `src/server/core/schedulerAuth.ts` | Tier 2 (`supabase/migrations/`) | `npm run lint && npm test && npm run build` |
| **Slice 2 (Dispatch Service)** | `src/server/services/dispatchService.ts` (compatible tech matching, zero-PII email, 5m reminder, 15m `$0` void + client email, idempotency) + `src/server/services/ticketService.ts` (`PayableTicket` fields) | Tier 1/2 | `npm run lint && npm test && npm run build` |
| **Slice 3 (Routes & Retry)** | `src/server/routes/paymentRoutes.ts` (trigger initial dispatch on `authorized`), `src/server/routes/ticketRoutes.ts` (`POST /api/internal/dispatch-sweep`, `POST /api/tickets/:code/retry`) + `src/server/server.test.ts` HTTP tests | Tier 2 (`paymentRoutes.ts`, `ticketRoutes.ts`) | `npm run lint && npm test && npm run build` |
| **Slice 4 (UI Honest Wait & Retry)** | `src/components/ConnectionRoom.tsx` / `src/components/HeroSection.tsx` (show `"Sin datos aún"` when `estimatedWaitMinutes === null`, show expired `$0` notice + *"Reintentar solicitud"* button calling `/api/tickets/:code/retry`) | Tier 1 | `npm run lint && npm test && npm run build` |

## 6. Testing & verification strategy

- HTTP integration tests in `src/server/server.test.ts` covering: selective compatible `Disponible` notification (no PII), 5m idempotent reminder, 15m `$0` void + race protection against claimed tickets, `/api/tickets/:code/retry` creating a new pre-filled ticket, and OIDC `401/403` fail-closed + injectable verifier.
- Full `npm run lint`, `npm test`, and `npm run build` on every slice.
