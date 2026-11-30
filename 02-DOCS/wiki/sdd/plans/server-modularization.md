---
type: plan
title: Plan — Modularización del servidor BFF (re-alineada a main)
description: Blueprint técnico y mapa de slices incrementales para modularizar server.ts desde main (ad6f3b5).
tags: [sdd, plan, architecture, refactor]
timestamp: 2026-11-30T15:54:00Z
topic: sdd
slug: server-modularization
status: approved
---

# Plan — Modularización del servidor BFF (re-alineada a `main`)

> Spec: [../specs/server-modularization.md](../specs/server-modularization.md) · Constitution: [../constitution.md](../constitution.md) · Status: approved
> Last updated: 2026-11-30

## 0. Global Constraints

- **Base source:** Extract 100% from `main` (`ad6f3b5`); use `refactor/server-modularization-phase1..4` only as naming/structure reference.
- **Runtime:** Node `>= 22.12.0`, TypeScript strict (`npm run lint` = `tsc --noEmit`, 0 errors), Vite `8` (`npm run build`).
- **Verification gate per slice:** `npm run lint`, full `npm test` (including `src/server/server.test.ts` on Windows without `ENOENT`), and `npm run build` must all exit `0`.
- **Review budget:** Target `<= 400` net changed/added logic lines per deliverable slice (`config.yaml`), or split large route groups into sub-slices before opening PRs.
- **Tier 2 / Always-human paths:** `server.ts` and payment/auth modules require explicit human review (`REVIEW.md`).
- **Zero behavioral drift:** No new endpoints, no pricing/plan changes, no DB schema/RLS changes, no secret exposure, no `Co-Authored-By` AI footers.

## 1. Context & constraints

- Acceptance criteria: Spec §Acceptance #1 (Windows `server.test.ts` passes), #2 (HTTP contract parity per slice), #3 (`lint` + `test` + `build` exit `0` per slice), #4 (`server.ts` reduced to app bootstrap, global middleware, router mounting, and lifecycle).
- Constitution rules: TypeScript strictness, server-only secrets (`GEMINI_API_KEY`, `STRIPE_SECRET_KEY`, `PAYPAL_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`), PCI-DSS, GDPR/+18, and RLS isolation.
- Out of scope: No cherry-picks from `refactor/server-modularization-phase1..4`, no new features, no frontend changes.

## 2. Architecture

```text
[ server.ts (bootstrap + global middleware + Vite/static + listen) ]
    |-- mounts --> [ src/server/routes/*.ts ]  (HTTP validation, auth, rate-limit, response)
                        |
                        v
                   [ src/server/services/*.ts ] (domain logic: tickets, gemini, payments)
                        |
                        v
                   [ src/server/core/*.ts ]     (config, auth/RBAC, rateLimit, telemetry)
```

- **`server.ts`** *(internal)* — Express app factory (`createApp` / startup), CORS/JSON/raw-body middleware, router mounting, Vite dev middleware / static `dist/` serving, and `listen`.
- **`src/server/core/`** *(internal)* — Environment/mode config, Supabase admin client, operator/admin auth guards, rate limiter, and HTTP telemetry helpers.
- **`src/server/services/`** *(internal)* — Pure/reusable domain services (Gemini AI client/retry/fallbacks, ticket loading/state helpers, payment fee/payout/capture helpers).
- **`src/server/routes/`** *(internal)* — Express `Router` modules grouped by domain, preserving exact paths, middleware order, and status codes.

**Top architectural decision:** Incremental **strangler-fig extraction by domain** directly from `main` (`ad6f3b5`) rather than a big-bang rewrite — each slice moves one cohesive domain out of `server.ts`, mounts its router, and proves parity with `npm run lint && npm test && npm run build`.

## 3. Interfaces & contracts

```text
core/config:
  getPaymentMode(), isSandboxPaymentsEnabled(), getSupabaseAdmin(),
  hasConfiguredSupabaseServer(), isLocalSandboxOnly(), isValidTicketCode(),
  isValidUuid(), safeTokenEquals(), extractRoomToken(), isAdultBirthDate()

core/auth:
  resolveOperatorFromRequest(req) -> OperatorContext | null
  buildRequireOperatorAuth(deps?) -> ExpressMiddleware
  requireAdminOrOwnerRole(req, res, next)

core/rateLimit:
  resolveTrustedClientIp(req), hashClientIpKey(ip),
  createRateLimiter(maxRequests, windowMs) -> ExpressMiddleware

core/telemetry:
  recordHttpSample(statusCode, durationMs), formatServerUptime(seconds),
  pushServerTelemetry(...)

routes/<domain>.ts:
  create<Domain>Router(deps) -> express.Router
  - invariant: exact same HTTP method, path, rate-limiter, auth middleware, status codes, and JSON shape as main (ad6f3b5)
```

## 4. Data model & flow

No new entities or schema changes. All domain flows preserve existing Supabase tables/RPCs and in-memory sandbox stores:
1. Request enters `server.ts` -> global middleware (telemetry, JSON/rawBody) -> domain `Router`.
2. Route applies its existing `createRateLimiter(...)` and `requireOperatorAuth` / `requireAdminOrOwnerRole` / room-token check.
3. Route delegates to `src/server/services/*` + `getSupabaseAdmin()` (or sandbox fallback) and returns the exact existing JSON envelope.

## 5. Exact Slice Map (ordered)

| Slice | Scope & Target Files | Why this order | Gate |
|---|---|---|---|
| **Slice 0** | `src/server/server.test.ts` — fix Windows `spawn` of `tsx` (use `process.execPath` with `./node_modules/tsx/dist/cli.mjs` or `win32` `.cmd` handling) | Unblocks full `npm test` locally on Windows before touching `server.ts` | `npm run lint && npm test && npm run build` |
| **Slice 1** | `src/server/core/{config.ts,auth.ts,rateLimit.ts,telemetry.ts}` | Shared foundation required by all route modules | `npm run lint && npm test && npm run build` |
| **Slice 2** | `src/server/routes/{publicRoutes.ts,rustdeskRoutes.ts}` (`/api/health`, `/api/schema-status`, `/api/config/business`, `/api/public/*`, `/api/rustdesk/official-download`) | Smallest, lowest-risk read-only routes to validate router mounting | `npm run lint && npm test && npm run build` |
| **Slice 3** | `src/server/services/geminiService.ts` + `src/server/routes/aiRoutes.ts` (`/api/ai/*`, `/api/admin/ai-interactions`) | Isolates `@google/genai` SDK, retry, and deterministic fallbacks | `npm run lint && npm test && npm run build` |
| **Slice 4** | `src/server/services/ticketService.ts` + `src/server/routes/{ticketRoutes.ts,privacyRoutes.ts}` (`/api/tickets*`, `/api/operator/ticket*`, `/api/admin/tickets/:id/reassign`, `/api/internal/reconnection-sweep`, `/api/privacy/*`) | Isolates ticket lifecycle, reconnection, and ARCO privacy endpoints | `npm run lint && npm test && npm run build` |
| **Slice 5** | `src/server/services/paymentService.ts` + `src/server/routes/paymentRoutes.ts` (`/api/payments/*`, `/api/admin/payments`) | Tier 2 critical domain; isolated after shared helpers/tickets are stable | `npm run lint && npm test && npm run build` |
| **Slice 6** | `src/server/routes/{technicianRoutes.ts,teamGovernanceRoutes.ts}` (`/api/technicians/*`, `/api/admin/technician-applications*`, `/api/team/*`, `/api/chat/infractions`, `/api/admin/{policy-infractions,members/:id/sanction,system/reset,telemetry}`, `/api/monitoring/*`, `/api/telemetry/*`) | Completes extraction; leaves `server.ts` as pure bootstrap + router mount | `npm run lint && npm test && npm run build` |

## 6. Testing & verification strategy

- **Contract tests:** `src/server/server.test.ts` (production-mode leak checks, dev sandbox RBAC, CSAT, payments, etc.) must pass in full on Windows starting from Slice 0.
- **Unit & gate tests:** `src/utils/*.test.ts` and `scripts/factory-risk-gate.test.mjs` run via `npm test`.
- **Static & bundle checks:** `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`) on every slice.

## 7. Risks & mitigations

- **Circular imports between `server.ts` and route modules:** Mitigated by `core/` holding shared state/helpers and injecting dependencies (`create<Domain>Router(deps)`).
- **Lost hardening in large extraction:** Mitigated by extracting line-by-line from `main` (`ad6f3b5`), never copying from `refactor/server-modularization-phase1..4`, and verifying `git diff` per slice.
- **Review budget exceeded on large domains (Tickets/Payments):** Split Slice 4 or Slice 5 into sub-commits (service extraction first, router extraction second) if diff exceeds budget.
