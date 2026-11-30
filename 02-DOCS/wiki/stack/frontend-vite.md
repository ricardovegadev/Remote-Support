---
title: Frontend Stack (React 19 + Vite 8 + Tailwind CSS v4)
topic: stack
updated: 2026-11-30
sources:
  - package.json
  - vite.config.ts
  - src/index.css
  - src/config/pricing.ts
  - docs/egm/00_ELEPHANT_MEMORY.md
---

# Frontend Stack (React 19 + Vite 8 + Tailwind CSS v4)

Remote Support 365 runs a React `19.0.1` + TypeScript (`tsc --noEmit`) SPA bundled with Vite `8.3.0` and styled with Tailwind CSS `v4` (`@tailwindcss/vite`).

## Design Tokens & Typography (`src/index.css`)

- **Palette:** Navy (`#0b1528`, `#0f1d36`, `#11213d`, `#162847`), Electric Blue (`#2563eb`), Emerald (`#10b981`), Canvas (`#f6f8fb` / `#f8fafc`).
- **Dark mode:** `@custom-variant dark (&:where(.dark, .dark *));` with `ThemeContext`.
- **Fonts:** `Plus Jakarta Sans` (`--font-display`), `Inter` (`--font-sans`), `JetBrains Mono` (`--font-mono`).

## Vite & Cloud Run Preview (`vite.config.ts`)

- `allowedHosts` enables `.run.app` when `DISABLE_HMR === 'true'` or Cloud Run env vars (`K_SERVICE`, `K_REVISION`, `K_CONFIGURATION`, `CLOUD_RUN_TIMEOUT_SECONDS`) are set, plus `APP_URL` / `PREVIEW_HOSTS` / `.trycloudflare.com` (`ALLOW_QUICK_TUNNEL=true`).
- `rolldownOptions.output.codeSplitting` groups vendor chunks.

## Key Frontend Modules

- **i18n & Currency:** `src/context/LanguageContext.tsx`, `src/i18n/publicPortalTranslations.ts`, `src/context/CurrencyContext.tsx`, `src/utils/currency.ts`.
- **Pricing source of truth:** `src/config/pricing.ts` (`PRICING_CONFIG` for `session_30` `$25`, `session_50` `$40`, `session_60`).
- **Observability:** `@sentry/react` + `src/services/frontendMonitoring.ts` reporting to `/api/monitoring/errors` and `/api/monitoring/performance`.

## Related

- [Server BFF Architecture](../architecture/server-bff.md)
- [Stripe & PayPal Payments](../payments/stripe-paypal.md)
- [Knowledge Base Index](../index.md)
