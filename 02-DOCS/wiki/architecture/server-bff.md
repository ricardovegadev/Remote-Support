---
title: Express BFF Architecture (server.ts & src/server/)
topic: architecture
updated: 2026-11-30
sources:
  - server.ts
  - src/server/core/config.ts
  - src/server/core/auth.ts
  - src/server/core/rateLimit.ts
  - src/server/core/telemetry.ts
  - src/server/services/geminiService.ts
  - src/server/services/ticketService.ts
  - src/server/services/paymentService.ts
  - src/server/routes/publicRoutes.ts
  - src/server/routes/rustdeskRoutes.ts
  - src/server/routes/aiRoutes.ts
  - src/server/routes/ticketRoutes.ts
  - src/server/routes/privacyRoutes.ts
  - src/server/routes/paymentRoutes.ts
  - src/server/routes/technicianRoutes.ts
  - src/server/routes/teamGovernanceRoutes.ts
  - src/server/gmailService.ts
  - src/server/transactionalEmailService.ts
---

# Express BFF Architecture (`server.ts` & `src/server/`)

`server.ts` (`408` lines) acts as the Express `4` bootstrap: security headers, HTTP telemetry hook, `express.raw()` for Stripe/PayPal webhooks, `express.json()`, rate-limit/payment-mode guards, mounting the 8 domain routers, `404` catch-all, and Vite dev middleware / `dist/` static serving (`startServer`). All AI keys, payment secrets, and admin/operator endpoints are isolated on the server.

## Module Map (`src/server/`)

- **Core (`src/server/core/`):**
  - `config.ts` (`190` lines) — CLI/port config, `getSupabaseAdmin`, sandbox/live mode, validators (`isValidTicketCode`, `isValidUuid`, `safeTokenEquals`, `isAdultBirthDate`), `ServerAppDeps`, `OperatorAuthedRequest`.
  - `auth.ts` (`195` lines) — `resolveOperatorFromRequest`, `buildRequireOperatorAuth`, `requireAdminOrOwnerRole`.
  - `rateLimit.ts` (`37` lines) — `resolveTrustedClientIp`, `hashClientIpKey`, `createRateLimiter`.
  - `telemetry.ts` (`72` lines) — HTTP & server telemetry metrics, `recordHttpSample`, `formatServerUptime`, `pushServerTelemetry`.
- **Services (`src/server/services/` + mail/assessment helpers):**
  - `geminiService.ts` (`644` lines) — `@google/genai` client, key normalization, retry/error classification, launch scenario classifier, deterministic fallbacks.
  - `ticketService.ts` (`408` lines) — `PayableTicket`, sandbox stores, `loadPayableTicket`, `markTicketAuthorized`, `markTicketPaid`, `getAuthoritativePrice`, `calculateServerNetPayout`.
  - `paymentService.ts` (`64` lines) — `createStripeClient`, `getPublicBaseUrl`, `normalizeSecret`, `getPayPalBaseUrl`, `fetchPayPalAccessToken`.
  - `gmailService.ts` (`287` lines) · `transactionalEmailService.ts` (`174` lines) · `techAssessmentKey.ts` (`89` lines).
- **Routes (`src/server/routes/`):**
  - `publicRoutes.ts` (`296` lines) — `GET /api/health`, `GET /api/schema-status`, `GET /api/config/business`, `GET /api/public/availability`, `GET /api/public/geo-currency`.
  - `rustdeskRoutes.ts` (`112` lines) — `GET /api/rustdesk/official-download`.
  - `aiRoutes.ts` (`687` lines) — `POST /api/ai/receptionist`, `POST /api/ai/report`, `POST /api/ai/assistant`.
  - `ticketRoutes.ts` (`2,770` lines) — `/api/tickets*`, `/api/operator/ticket*`, `/api/admin/tickets/:id/reassign`, `/api/tickets/:code/{heartbeat,trigger-standby,send-recovery-email,resume}`, `/api/internal/reconnection-sweep`.
  - `privacyRoutes.ts` (`452` lines) — `POST /api/privacy/otp/request`, `POST /api/privacy/export`, `POST /api/privacy/erase`.
  - `paymentRoutes.ts` (`1,728` lines) — `GET /api/admin/payments`, Stripe (`webhook`, `create-session`, `verify-session`, `billing-portal`), PayPal (`create-order`, `capture-order`, `webhook`), `capture`, `void`, `sandbox/dispatch-webhook`.
  - `technicianRoutes.ts` (`1,331` lines) — `/api/technicians/{apply,invite/:token,register}`, `/api/admin/technician-applications*` (incl. `kyc-url`), `/api/team/{invite,members/:memberId}`.
  - `teamGovernanceRoutes.ts` (`1,043` lines) — `/api/telemetry/{summary,events}`, `/api/admin/telemetry`, `/api/monitoring/{errors,performance}`, `/api/ai/interactions`, `/api/admin/ai-interactions`, `/api/chat/infractions`, `/api/admin/policy-infractions`, `/api/admin/members/:id/sanction`, `POST /api/admin/system/reset`.
- **Tests:** `src/server/server.test.ts` (`2,653` lines).

## Related

- [Frontend Stack](../stack/frontend-vite.md)
- [Supabase Schema & RLS](../database/supabase-rls.md)
- [Stripe & PayPal Payments](../payments/stripe-paypal.md)
- [Plan: Server Modularization](../sdd/plans/server-modularization.md)
- [Knowledge Base Index](../index.md)
