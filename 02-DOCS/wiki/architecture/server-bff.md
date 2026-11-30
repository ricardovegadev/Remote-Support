---
title: Express BFF Architecture (server.ts)
topic: architecture
updated: 2026-11-30
sources:
  - server.ts
  - src/server/gmailService.ts
  - src/server/transactionalEmailService.ts
---

# Express BFF Architecture (`server.ts`)

`server.ts` serves the Express `4` API and mounts Vite middlewares in development (or `dist/` in production). All AI keys, payment secrets, and admin/operator endpoints are isolated on the server.

## Endpoint Groups

- **Health & Public Config:** `GET /api/health`, `GET /api/schema-status`, `GET /api/config/business`, `GET /api/public/availability`, `GET /api/public/geo-currency`, `GET /api/rustdesk/official-download`.
- **Telemetry & Monitoring:** `GET /api/telemetry/summary` (`requireOperatorAuth`), `GET /api/admin/telemetry`, `POST /api/monitoring/errors`, `POST /api/monitoring/performance`, `POST /api/telemetry/events`.
- **Tickets & Reconnection:** `POST /api/tickets`, `GET /api/tickets/:code`, `GET /api/operator/ticket-pool`, `POST /api/operator/tickets` (`requireOperatorAuth`), `POST /api/tickets/:id/csat`, `POST /api/admin/tickets/:id/reassign`, `POST /api/tickets/:id/price-adjustment/{propose,respond}`, `POST /api/tickets/:id/hardware-fault`, `POST /api/tickets/:id/pause`, `POST /api/tickets/:code/{heartbeat,trigger-standby,send-recovery-email,resume}`, `POST /api/internal/reconnection-sweep`.
- **Privacy (ARCO):** `POST /api/privacy/otp/request`, `POST /api/privacy/export`, `POST /api/privacy/erase` (rate-limited).
- **AI (`@google/genai`):** `POST /api/ai/receptionist`, `POST /api/ai/report` (`requireOperatorAuth`), `POST /api/ai/assistant` (`requireOperatorAuth`), `POST /api/ai/interactions`, `GET /api/admin/ai-interactions`.
- **Payments:** Stripe (`webhook`, `create-session`, `verify-session`, `billing-portal`), PayPal (`create-order`, `capture-order`, `webhook`), unified `capture`/`void`, and `sandbox/dispatch-webhook`.
- **Workforce, Team & Governance:** `POST /api/technicians/apply`, `GET /api/technicians/invite/:token`, `POST /api/technicians/register`, `POST /api/team/invite`, `PATCH /api/team/members/:memberId`, `POST /api/chat/infractions`, plus `/api/admin/*` endpoints (`technician-applications`, `kyc-url`, `payments`, `policy-infractions`, `members/:id/sanction`, `system/reset`).

## Related

- [Frontend Stack](../stack/frontend-vite.md)
- [Supabase Schema & RLS](../database/supabase-rls.md)
- [Stripe & PayPal Payments](../payments/stripe-paypal.md)
- [Knowledge Base Index](../index.md)
