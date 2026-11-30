---
type: spec
title: Spec — Autocaptura 48h y Liberación de Fondos con Cloud Scheduler OIDC (Fase 7)
description: WHAT y WHY para autocapturar tickets cerrados con evidencia doble tras 48h sin confirmación ni disputa del cliente y liberar pagos técnicos tras la ventana de retención.
tags: [sdd, spec, phase-7, adr-11, adr-12, auto-capture, scheduler]
timestamp: 2026-11-30T18:00:00Z
topic: sdd
slug: auto-capture-48h-scheduler
status: clarified
---

# Spec — Autocaptura 48h y Liberación de Fondos con Cloud Scheduler OIDC (Fase 7)

> Slug: `auto-capture-48h-scheduler` · Status: clarified · Created: 2026-11-30
> Inherits: [constitution](../constitution.md) · ADRs: [ADR-06 / ADR-11 / ADR-12](../../architecture/adr-decisions.md)

## Problem & why

Cuando un especialista cierra un ticket con evidencia doble verificada (`pending_client_confirmation`), se abre una ventana de `48` horas (`auto_capture_at`) para que el cliente confirme o abra disputa. Sin embargo, actualmente no existe un barrido automático autenticado por Cloud Scheduler que:
1. Ejecute de forma atómica e idempotente la autocaptura en pasarela cuando vence la ventana de `48` horas sin confirmación ni disputa del cliente.
2. Bloquee estrictamente la autocaptura si existe disputa abierta o evidencia doble incompleta.
3. Libere a estado disponible (`scheduled`) los pagos del técnico (`technician_payouts`) una vez superada su ventana de retención de `48` horas sin contracargo ni disputa.

## Cost of not building it

- **Vencimiento silencioso de pre-autorizaciones:** Si el cliente no hace clic en confirmar dentro de 48h y nadie dispara manualmente la captura, la retención puede expirar en Stripe/PayPal dejando el servicio resuelto sin cobro.
- **Riesgo de doble captura o cobro indebido:** Sin idempotencia estricta (`scheduler_job_runs` + transición atómica `authorized -> paid`), reintentos de Cloud Scheduler o disputas concurrentes podrían duplicar pagos o cobrar casos en disputa.
- **Liquidaciones retenidas indefinidamente:** Los `technician_payouts` quedan en `pending` sin transición automática a `scheduled` tras las 48h de garantía.

## The cheapest alternative

Depender de que un administrador ejecute manualmente `POST /api/payments/capture` ticket por ticket después de 48h. No escala y expone a que venzan autorizaciones en pasarela.

## Goals

- Reutilizar la autenticación OIDC de Google Cloud Scheduler (`schedulerAuth.ts`, con verificador inyectable en `ServerAppDeps`) y la tabla `scheduler_job_runs` para garantizar idempotencia estricta en `POST /api/internal/auto-capture-sweep`.
- Ejecutar autocaptura atómica e idempotente sobre tickets en `pending_client_confirmation` con `payment_status = 'authorized'` cuya ventana `auto_capture_at <= now` haya vencido, **únicamente** si:
  1. No existe disputa activa (`disputed_at IS NULL`, `dispute_reason IS NULL`, y `resolution_outcome` nulo o `'resolved'`).
  2. La evidencia doble de cierre está completa (`closure_evidence_verified_at != null` o `evaluateClosureEvidence` válido).
  3. La ventana máxima de la pasarela (Stripe/PayPal) sigue vigente.
- Bloquear explícitamente (`blockedDisputed` / `blockedIncompleteEvidence`) cualquier ticket con disputa activa o evidencia incompleta, sin capturarlo.
- Crear/actualizar el registro en `technician_payouts` con ventana de retención de `48` horas (`available_at = now + 48h`, configurable vía `PAYOUT_RELEASE_HOLD_HOURS`) y promover a `scheduled` los payouts maduros (`available_at <= now`) sin disputa.

## Non-goals / out of scope

- No se automatizan transferencias bancarias/Stripe Connect externas (la liquidación semanal por lotes sigue siendo manual/controlada por administración).
- No se usa `setInterval` en producción (prohibido por ADR-12).
- No se relaja la regla de evidencia doble de Fase 5.

## Users & context

- **Cloud Scheduler (producción):** Invoca periódicamente `POST /api/internal/auto-capture-sweep` con token OIDC válido y cabeceras `x-cloudscheduler-jobname` / `x-cloudscheduler-scheduletime`.
- **Especialista:** Recibe acreditación justa tras las 48h de confirmación tácita y ve sus pagos liberados a estado `scheduled` tras la ventana de retención.
- **Cliente:** Conserva sus 48h completas para confirmar o disputar antes de cualquier autocaptura; si disputa o falta evidencia, nunca se autocaptura.

## Acceptance criteria

- Given un ticket `pending_client_confirmation` con `payment_status = 'authorized'`, evidencia doble verificada, sin disputa y `auto_capture_at <= now`, When se ejecuta `POST /api/internal/auto-capture-sweep` con OIDC válido, Then el ticket pasa atómicamente a `payment_status = 'paid'`, `status = 'resolved'`, `auto_captured_at = now`, se registra `technician_payouts` en `pending` con `available_at = now + 48h`, y se audita en `audit_logs`.
- Given un ticket vencido pero con `disputed_at != null`, `dispute_reason != null` o `resolution_outcome = 'software_unresolved'`, When se ejecuta el barrido, Then el ticket NO se captura (`blockedDisputed`) y permanece intacto.
- Given un ticket vencido en `pending_client_confirmation` sin `closure_evidence_verified_at` ni evidencia doble válida (`consent_accepted`, `claimed_at`, heartbeat mutuo), When se ejecuta el barrido, Then el ticket NO se captura (`blockedIncompleteEvidence`).
- Given una segunda ejecución del barrido con la misma `idempotencyKey` (o sobre un ticket ya capturado), When se invoca el endpoint, Then responde de forma idempotente (`skippedIdempotent: true` o `alreadyCaptured`) sin doble cobro ni doble payout.
- Given una petición a `POST /api/internal/auto-capture-sweep` sin token OIDC válido, When se invoca, Then responde `401` o `403` sin modificar datos.
- Given un `technician_payouts` en estado `pending` cuyo `available_at <= now` y cuyo ticket no tiene disputa, When corre el barrido, Then su estado pasa a `scheduled` (liberado para liquidación).
