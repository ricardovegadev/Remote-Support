---
title: Stripe & PayPal Payment Architecture (PCI-DSS)
topic: payments
updated: 2026-11-30
sources:
  - server.ts
  - src/config/pricing.ts
  - docs/egm/00_ELEPHANT_MEMORY.md
---

# Stripe & PayPal Payment Architecture (PCI-DSS)

All card and wallet flows run through server-side endpoints in `server.ts` using hosted Stripe Checkout and PayPal Orders v2. Card PAN/CVC/expiration are never captured in React state.

## Server Endpoints (`server.ts`)

- **Stripe:**
  - `POST /api/payments/stripe/create-session`
  - `GET /api/payments/stripe/verify-session`
  - `POST /api/payments/stripe/webhook`
  - `POST /api/payments/stripe/billing-portal`
- **PayPal:**
  - `POST /api/payments/paypal/create-order`
  - `POST /api/payments/paypal/capture-order`
  - `POST /api/payments/paypal/webhook`
- **Authorization / Capture / Void & Sandbox:**
  - `POST /api/payments/capture`
  - `POST /api/payments/void`
  - `POST /api/payments/sandbox/dispatch-webhook`
  - `GET /api/admin/payments`

## Pricing & Tier Separation

- **Time-based session plans (`src/config/pricing.ts`):** `session_30` (`$25 USD`), `session_50` (`$40 USD`), `session_60`.
- **Commercial separation:** Punctual on-demand support, Pyme monthly plans (`$39/$79`), and SaaS multi-tenant plans (`$29/$49/$79`) remain strictly separated across UI, types, and server validation.

## Related

- [Express BFF Architecture](../architecture/server-bff.md)
- [Operational Tooling Overview](../operations/tooling-overview.md)
- [Knowledge Base Index](../index.md)
