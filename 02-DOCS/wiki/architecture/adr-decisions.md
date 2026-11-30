---
title: Architectural Decision Records (ADR-01 to ADR-13)
topic: architecture
updated: 2026-11-30
sources:
  - docs/egm/01_DECISION_LOG.md
  - src/config/pricing.ts
  - src/config/businessConfig.ts
---

# Architectural Decision Records (ADR-01 – ADR-13)

> Migrated and reconciled from `docs/egm/01_DECISION_LOG.md` (archived). Pricing and commission figures reflect current `src/config/pricing.ts` (`$25 / $40 / $50` time-session plans and `55% / 58% / 60%` net commissions).

## Core Implemented Decisions (ADR-01 – ADR-07)

- **ADR-01 · RustDesk Official Download:** Use `/api/rustdesk/official-download` (with optional `VITE_RUSTDESK_WINDOWS_URL` / `VITE_RUSTDESK_MAC_URL` overrides). Never generate synthetic browser `Blob`s or require manual relay/key env vars for clients.
- **ADR-02 · Official Payment Methods without "Link":** Keep stacked Express Checkout (**Google Pay + PayPal + Stripe**) plus hosted card checkout (**VISA / MC / AMEX** via `PaymentBrandLogos.tsx`). Never introduce "Link" buttons.
- **ADR-03 · RFC 4122 UUID v4 Everywhere:** All persisted entities (`organizations`, `tickets`, `organization_members`, `profiles`, `audit_logs`, `ticket_messages`) must use valid RFC 4122 UUIDs (`isValidUuid()`). Never use plain-text IDs (`'org-1'`, `'tech-1'`).
- **ADR-04 · Server-Only `gemini-2.5-flash` with Deterministic Fallback:** AI endpoints (`/api/ai/receptionist`, `/api/ai/report`, `/api/ai/assistant`) use `gemini-2.5-flash` via `@google/genai` strictly on the server with deterministic fallbacks. Never expose `GEMINI_API_KEY` to `src/`.
- **ADR-05 · GDPR / LOPDP & Strict `+18` Gate:** Legal/marketing checkboxes start unchecked (`false`); registration and ticket creation enforce `age >= 18` via DOB; ARCO JSON export, OTP-verified erasure, and 1-click cancellation remain active.
- **ADR-06 · Pre-Authorization, Dual Confirmation 1–5★, Net Commission & Weekly Treasury:**
  - Punctual sessions (`$25 / $40 / $50` for 30/50/60 min, plus historical `$15/$29/$39` fallback) pre-authorize (`authorized`, manual capture) before remote connection.
  - Technician resolution moves ticket to `pending_client_confirmation` (`+48h` `auto_capture_at`) with 1–5★ CSAT or dispute escalation.
  - Capture (`/api/payments/capture`) marks `resolved` + `paid`; unresolved software / hardware fault / no-show executes `/api/payments/void` (`$0` gateway fee, `voided`).
  - Specialist commissions (`55%` base, `58%/60%` performance incentive in `PRICING_CONFIG.commission`) are computed strictly on **Net** (`Gross - Gateway Fee`), with `technicianNetUsd + platformNetUsd === netAmountUsd`.
- **ADR-07 · Isolated `/admin` Panel, Role-Based Commissions, GDPR Analytics & Telemetry:**
  - Lazy-loaded `/admin` chunk (`AdminPanelView`); fail-closed RBAC (`owner` / `admin` only in UI, BFF `requireAdminOrOwnerRole`, and RLS `is_org_admin`).
  - `trackBehaviorEvent` requires explicit `rs365_cookie_consent` analytics opt-in.
  - `GET /api/admin/telemetry` exposes Node OS + HTTP circular buffer + Supabase health.

## Roadmap & Governance Decisions (ADR-08 – ADR-13)

- **ADR-08 (ADR-A) · Atomic Multichannel Dispatch & `$0` Auto-Void:** Notify compatible `Disponible` technicians on `authorized`; unlock PII only after `claim_ticket_atomically`; show `"Sin datos aún"` when no real wait history exists; auto-void `$0` on timeout.
- **ADR-09 (ADR-B) · Opaque Specialist Invites:** External recruiting uses non-enumerable opaque invite tokens tracking `source`/`campaign`, without bypassing KYC, technical assessment, or NDA.
- **ADR-10 (ADR-C) · Real Owner Metrics in `/admin`:** Demand by hour/day, expired/unclaimed `$0` voids, real acceptance time, low-coverage hours, funnel conversion, AI self-resolution (`ai_interactions.resolved_without_ticket`), and per-technician refunds/disputes (never synthetic data when Supabase is active).
- **ADR-11 (ADR-D) · Manual Audited Weekly Payouts, Append-Only `audit_logs` & Zero Bank Numbers:** Manual `paid_out` batches after warranty window with mandatory external receipt reference; `audit_logs` strictly append-only (no `UPDATE`/`DELETE`); never store IBAN/CLABE/routing numbers.
- **ADR-12 (ADR-E) · Periodic Jobs via Google Cloud Scheduler (OIDC + Idempotency):** Scheduled sweeps (dispatch timeout `$0` void, reconnection/recovery emails, auto-capture) run via Cloud Scheduler OIDC-authenticated HTTP endpoints with DB idempotency, never in-process `setInterval` in production.
- **ADR-13 · Dual Session Evidence & Repeat No-Show Tracking:** Closing as resolved requires client authorization + active session + simultaneous heartbeat; No-Show voids `$0` and tracks repeat No-Show history.

## Additional Governance Adjustments

- **AI Receptionist Guardrails (Phase 2):** Pre-written guides default to `reviewed[lang]: false`; assistant serves only `reviewed[lang] === true` step-by-step, with deterministic high-risk pre-classifier, post-model safety filter, session/IP/daily caps, and `ai_interactions` logging.
- **Bilingual i18n (Phase 3):** Strictly Spanish (`es`) and English (`en`), verified at `1440px` and `390px`.

## Related

- [Express BFF Architecture](server-bff.md)
- [Stripe & PayPal Payments](../payments/stripe-paypal.md)
- [Constitution](../sdd/constitution.md)
- [Knowledge Base Index](../index.md)
