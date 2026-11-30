---
type: spec
title: Spec — Evidencia Doble de Cierre y Control de No-Show (Fase 5)
description: WHAT y WHY para exigir evidencia doble de cierre (autorización cliente + inicio técnico + heartbeat mutuo configurable) y registrar/marcar clientes con no-show repetido.
tags: [sdd, spec, phase-5, closure-evidence, no-show, heartbeat]
timestamp: 2026-11-30T17:32:00Z
topic: sdd
slug: closure-evidence-no-show
status: clarified
---

# Spec — Evidencia Doble de Cierre y Control de No-Show (Fase 5)

> Slug: `closure-evidence-no-show` · Status: clarified · Created: 2026-11-30
> Inherits: [constitution](../constitution.md) · ADRs: [ADR-06 / ADR-08 / ADR-11](../../architecture/adr-decisions.md)

## Problem & why

Actualmente, un ticket puede marcarse como `pending_client_confirmation` sin verificar en el servidor que existió una sesión real con presencia simultánea de cliente y especialista, y aunque `resolution_outcome = 'client_absent'` existe como valor de anulación (`$0`), no existe un registro histórico por cliente que permita detectar y marcar reincidencias de "no se presentó" (`no_show`).

## Cost of not building it

- **Cierres prematuros o sin respaldo:** Un técnico podría intentar cerrar un ticket sin consentimiento explícito del cliente (`consent_accepted`), sin inicio efectivo del técnico (`claimed_at`) o sin evidencia de presencia mutua (`heartbeat`), debilitando la defensa ante contracargos (chargebacks) y la confianza del cliente.
- **Abuso / pérdida operativa por no-shows:** Clientes que solicitan asistencia repetidamente y no se presentan a la conexión consumen tiempo de especialistas sin quedar marcados como reincidentes.

## The cheapest alternative

Confiar en validaciones visuales en el frontend (`disabled` en botones) y revisar manualmente en `audit_logs` si un cliente faltó antes. Esto es vulnerable a llamadas directas a la API y no ofrece señales tempranas al equipo técnico.

## Goals

- **Evidencia doble obligatoria para cerrar como resuelto (`POST /api/tickets/:code/close-resolved`):**
  1. **Autorización del cliente:** `consent_accepted === true` y pre-autorización/pago vigente (`authorized` o `paid`).
  2. **Inicio por el técnico:** ticket reclamado/iniciado por un especialista (`assigned_to`/`assigned_technician_id` y `claimed_at` presentes).
  3. **Presencia mutua (`heartbeat`) mínima configurable:** latidos persistidos tanto del cliente como del técnico (`client_first_heartbeat_at`..`client_last_heartbeat_at` y `technician_first_heartbeat_at`..`technician_last_heartbeat_at`) con ventana de solapamiento `>= CLOSURE_MIN_PRESENCE_MINUTES` (por defecto `3` minutos, configurable por variable de entorno).
- **Registro y marcaje de `no_show` (`client_absent`) repetido:**
  - Endpoint dedicado `POST /api/tickets/:code/no-show` (y sincronización automática al usar `POST /api/payments/void` con `resolutionOutcome = 'client_absent'`).
  - Registro idempotente por `ticket_id` en `public.client_no_show_records` (indexado por `lower(client_email)`), con anulación `$0` si estaba pre-autorizado (`authorized`).
  - Marcaje automático en tickets nuevos y vistas de operador (`client_no_show_count`, `is_repeat_no_show`) cuando el conteo previo alcanza `NO_SHOW_REPEAT_THRESHOLD` (por defecto `2`, configurable por env), **sin exponer PII** (`client_email`) en la bolsa sin reclamar.

## Non-goals / out of scope

- No se bloquea ni se rechaza automáticamente la creación de tickets de un cliente con `no_show` repetido (solo se **registra y marca** para visibilidad operativa; un bloqueo automático requeriría flujo de apelación/revisión administrativa aparte).
- No se rompe la compatibilidad del flujo `ADR-06` de captura directa en pruebas sandbox que omiten `close-resolved`.
- No se modifica el flujo de fallo de hardware (`closed_hardware_fault`), que tiene su propio reporte de taller y anulación `$0`.

## Users & context

- **Especialista asignado / Supervisor / Admin:** Necesita un botón claro para registrar `no_show` cuando el cliente no aparece, ver la insignia de alerta `"No-show repetido (N)"` si el cliente es reincidente, y recibir feedback exacto si intenta cerrar un ticket antes de cumplir la evidencia doble.
- **Cliente:** Mantiene intacta la garantía *"Si no te lo resolvemos, no pagas"* (`$0` void en `no_show`) y la certeza de que un cierre requiere su consentimiento + sesión real verificada.

## Acceptance criteria

- Given un ticket sin `consent_accepted`, sin `claimed_at`/técnico asignado, o sin `heartbeat` mutuo de al menos `CLOSURE_MIN_PRESENCE_MINUTES`, When un operador llama a `POST /api/tickets/:code/close-resolved`, Then el servidor responde `409 Conflict` indicando exactamente qué evidencia falta y no cambia el estado del ticket.
- Given un ticket con `consent_accepted = true`, técnico asignado con `claimed_at` y latidos de cliente + técnico con solapamiento `>= CLOSURE_MIN_PRESENCE_MINUTES`, When un operador autorizado llama a `POST /api/tickets/:code/close-resolved`, Then el ticket pasa a `pending_client_confirmation` con `closure_evidence_verified_at` registrado y queda auditado.
- Given un ticket autorizado o en progreso donde el cliente no se presentó, When un operador autorizado llama a `POST /api/tickets/:code/no-show` (o `void` con `client_absent`), Then se registra exactamente un `client_no_show_records` por ticket, se anula la pre-autorización a `$0` (`voided`) si aplicaba, y se actualiza `no_show_marked_at`.
- Given un cliente con `>= NO_SHOW_REPEAT_THRESHOLD` (default `2`) registros de `no_show`, When crea un nuevo ticket o se consulta la bolsa/detalle de operador, Then el ticket incluye `client_no_show_count` e `is_repeat_no_show = true` (sin exponer `client_email` en la bolsa sin reclamar) y el portal técnico muestra la insignia de alerta correspondiente.

## Points to clarify

- **suposición tomada** — El mínimo de presencia mutua por defecto será `CLOSURE_MIN_PRESENCE_MINUTES = 3` minutos y el umbral de reincidencia `NO_SHOW_REPEAT_THRESHOLD = 2` incidentes previos, ambos configurables por variables de entorno para calibrar en producción o pruebas sin tocar código.
- **suposición tomada** — La presencia mutua se mide como el solapamiento entre la ventana `[client_first_heartbeat_at, client_last_heartbeat_at]` y `[technician_first_heartbeat_at, technician_last_heartbeat_at]` persistida por `POST /api/tickets/:code/heartbeat`. *Riesgo:* Bajo; sobrevive reinicios de servidor en Cloud Run al persistirse en PostgreSQL/Supabase.
