---
type: spec
title: Spec — Analítica de Desarrollo, Tráfico, Seguridad y Escalado (Admin)
description: WHAT y WHY para una nueva sección de Analítica de Desarrollo en el Panel de Administración que mida tráfico entrante/saliente, usuarios activos, presión sobre Supabase y alertas de seguridad/escalado con cero sobrecarga a la BD.
tags: [sdd, spec, admin, dev-analytics, telemetry, scaling, supabase]
timestamp: 2026-12-01T12:15:00Z
topic: sdd
slug: admin-net-analytics
status: clarified
---

# Spec — Analítica de Desarrollo, Tráfico, Seguridad y Escalado (Admin)

> Slug: `admin-net-analytics` · Status: clarified · Created: 2026-12-01
> Inherits: [constitution](../constitution.md)

## Problem & why

El panel de administración cuenta actualmente con telemetría básica de CPU/RAM/latencia (`AdminTelemetryTab`), pero no ofrece visibilidad granular sobre:
- El volumen y dirección del tráfico (**entrante HTTP** y **saliente hacia Supabase / proveedores externos**).
- Los **usuarios activos reales** diferenciados por rol (**clientes en sala** vs **operadores/técnicos activos**).
- Qué **endpoints o patrones de uso** están generando consumo excesivo hacia Supabase (egreso, lecturas/escrituras por minuto, errores `429`/`404`/`5xx`).
- **Alertas accionables de seguridad y escalado** que indiquen cuándo activar medidas de protección o escalar el backend (Cloud Run) y la base de datos (Supabase).

## Goals

- Añadir una sección dedicada **`Analítica Dev`** (`dev_analytics`) en el Panel de Administración (`AdminPanelView`), accesible exclusivamente para `owner` y `admin` activos.
- Medir **100% en memoria en el servidor BFF** (con buffers circulares acotados y **cero queries adicionales a Supabase**):
  1. **Tráfico entrante y saliente:** peticiones totales, `req/min` (último minuto y últimos 5 min), bytes entrantes (`ingressBytes`) y salientes (`egressBytes`), errores `4xx`, `429` (rate-limit) y `5xx`, latencia `p50`/`p95`.
  2. **Top Endpoints consumidores:** rutas normalizadas (sin IDs ni tokens) ordenadas por volumen, latencia media y tasa de error.
  3. **Presión sobre Base de Datos y Servicios Externos:** llamadas registradas hacia Supabase (`reads`, `writes`, `rpc`, `calls/min`) y hacia servicios externos (`Gemini`, `Stripe`, `PayPal`, `Resend`).
  4. **Usuarios activos en tiempo real:** conteo de **clientes activos** (heartbeats recientes en `clientHeartbeatRegistry`) y **operadores activos** (sesiones autenticadas recientes en ventana de 5 min), más detección de *top talkers* por IP enmascarada (sin PII).
  5. **Motor de Alertas de Seguridad y Escalado:** reglas deterministas con severidad (`ok` / `warning` / `critical`) y recomendaciones concretas para escalar servidor/BD o mitigar abuso.
- Mantener **cero sobrecarga en Supabase**: `GET /api/admin/net-analytics` responde desde memoria y el frontend usa refresco manual o intervalo mínimo de `60s` pausado en pestañas ocultas.

## Non-goals / out of scope

- No se persisten logs de tráfico HTTP por petición en Supabase (evitaría precisamente el problema de consumo excesivo que buscamos controlar).
- No se ejecuta auto-escalado directo sobre la API de GCP/Supabase; el panel entrega métricas y recomendaciones claras para acción operativa.
- No se expone ninguna PII ni IPs completas en la respuesta (solo IPs enmascaradas y conteos agregados).

## Acceptance criteria

- Given un usuario no autenticado o con rol `technician`/`client`, When solicita `GET /api/admin/net-analytics`, Then el servidor responde `401` o `403`.
- Given un `owner`/`admin` autenticado, When solicita `GET /api/admin/net-analytics`, Then responde `200` con métricas de tráfico (`ingress`/`egress`, `rpm`, `p50`/`p95`, `429`/`4xx`/`5xx`), `topEndpoints`, `activeUsers` (`clients`, `operators`), `dbTraffic`, `externalProviders` y `alerts`, ejecutando **0 queries a Supabase**.
- Given ráfagas de tráfico que superan umbrales de CPU, memoria, tasa `5xx`, `429`/RBAC denegados o presión DB, When se evalúa el motor de alertas (`evaluateScalingAndSecurityAlerts`), Then devuelve alertas con severidad y acción recomendada verificable en pruebas unitarias.
- Given la vista `AdminNetAnalyticsTab` en Desktop, Lenovo Tab P12 y móvil `375px`, Then renderiza sin overflow horizontal (`0 px`), contraste WCAG AA y refresco pausado si `document.hidden === true`.
