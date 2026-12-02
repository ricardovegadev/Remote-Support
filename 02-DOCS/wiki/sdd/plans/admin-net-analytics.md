---
type: plan
title: Plan — Analítica de Desarrollo, Tráfico, Seguridad y Escalado (Admin)
description: Blueprint técnico y mapa de slices para el colector en memoria, endpoint RBAC, motor de alertas y pestaña AdminNetAnalyticsTab.
tags: [sdd, plan, admin, dev-analytics, telemetry, scaling]
timestamp: 2026-12-01T12:15:00Z
topic: sdd
slug: admin-net-analytics
status: approved
---

# Plan — Analítica de Desarrollo, Tráfico, Seguridad y Escalado (Admin)

> Spec: [../specs/admin-net-analytics.md](../specs/admin-net-analytics.md) · Constitution: [../constitution.md](../constitution.md) · Status: approved
> Last updated: 2026-12-01

## 0. Global Constraints

- **Zero Supabase overhead:** `GET /api/admin/net-analytics` must NOT query Supabase. All counters live in bounded in-memory ring buffers (`MAX_WINDOW_EVENTS = 2000`, `MAX_ENDPOINTS = 100`, `MAX_IP_BUCKETS = 200`).
- **Privacy & Security:** Mask client IPs (`192.168.x.x` / last octet redacted), normalize dynamic route params (`/api/tickets/:code/...`, `/api/tickets/:id/...`), and protect the endpoint with `requireOperatorAuth` + `requireAdminOrOwnerRole`.
- **UI/UX Standards:** Corporate palette (`#0B192C`, `#2563EB`, `#10B981`, `#F8FAFC`), WCAG AA contrast, `0 px` horizontal overflow on Desktop/Lenovo Tab P12/mobile `375px`, and polling floor `>= 60s` (paused when `document.hidden`).
- **No SQL migration required:** Pure in-memory observability + TypeScript/React UI.

## 1. Architecture & Contracts

```text
[ Express HTTP Middleware (server.ts) ]
   |-- records method, normalizedPath, statusCode, durationMs, reqBytes, resBytes, maskedIp, role
   v
[ src/server/core/telemetry.ts ] (bounded in-memory ring buffers)
   |-- trackDbOperation(kind: 'read' | 'write' | 'rpc', target)
   |-- trackExternalCall(provider: 'supabase' | 'stripe' | 'paypal' | 'gemini' | 'resend', ok, latencyMs)
   |-- trackActiveOperator(userId, role)
   '-- buildDevAnalyticsSnapshot({ activeClientsCount, nowMs })
         |
         v
[ src/utils/netAnalyticsLogic.ts ] (pure deterministic alert engine)
   '-- evaluateScalingAndSecurityAlerts(snapshot) -> DevAlert[]
         |
         v
[ GET /api/admin/net-analytics ] (owner/admin RBAC, 0 DB queries)
         |
         v
[ src/components/admin/AdminNetAnalyticsTab.tsx ] (mounted in AdminPanelView)
```

## 2. Exact Slice Map (ordered)

| Slice | Scope & Files | Risk Tier | Gate |
|---|---|---|---|
| **Slice 1 (Pure Alert Engine + Types)** | `src/types/support.ts` (`AdminTab` += `'dev_analytics'`, `DevAnalyticsSnapshot`, `DevAnalyticsAlert`), `src/utils/netAnalyticsLogic.ts` (`normalizeApiRoutePath`, `maskIpAddress`, `evaluateScalingAndSecurityAlerts`) + `src/utils/netAnalyticsLogic.test.ts` | Tier 1 | `npm run lint && npm test && npm run build` |
| **Slice 2 (In-Memory Collector + Endpoint)** | `src/server/core/telemetry.ts` (ring-buffer traffic/bytes/endpoint/operator/DB/provider counters + `buildDevAnalyticsSnapshot`), `server.ts` (enrich HTTP timing middleware with path/bytes/IP/429), `src/server/core/auth.ts` (track active operators), `src/server/routes/teamGovernanceRoutes.ts` (`GET /api/admin/net-analytics`) + `src/server/server.test.ts` HTTP tests | Tier 2 (`server.ts`, `auth.ts`, `teamGovernanceRoutes.ts`) | `npm run lint && npm test && npm run build` |
| **Slice 3 (Admin UI Tab)** | `src/components/admin/AdminNetAnalyticsTab.tsx` (KPIs de tráfico entrante/saliente, usuarios activos cliente/operador, tabla Top Endpoints + presión DB/proveedores, panel de Alertas de Seguridad y Escalado con recomendaciones, refresco manual / 60s pausable) + `src/components/admin/AdminPanelView.tsx` (nueva pestaña `Analítica Dev`) | Tier 1 | `npm run lint && npm test && npm run build` + Factory V3 review + `npm run factory:gate` |
