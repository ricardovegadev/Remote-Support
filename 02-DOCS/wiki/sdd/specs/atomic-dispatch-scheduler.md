---
type: spec
title: Spec — Despacho Atómico Multicanal, Notificaciones y Cloud Scheduler (ADR-08 + ADR-12)
description: WHAT y WHY para notificar a técnicos compatibles al pre-autorizar, reescalar a los 5 min, anular a $0 tras 15 min sin cobertura y proteger el barrido periódico con OIDC e idempotencia.
tags: [sdd, spec, adr-08, adr-12, dispatch, scheduler]
timestamp: 2026-11-30T16:55:00Z
topic: sdd
slug: atomic-dispatch-scheduler
status: clarified
---

# Spec — Despacho Atómico Multicanal, Notificaciones y Cloud Scheduler (ADR-08 + ADR-12)

> Slug: `atomic-dispatch-scheduler` · Status: clarified · Created: 2026-11-30
> Inherits: [constitution](../constitution.md) · ADRs: [ADR-08 & ADR-12](../../architecture/adr-decisions.md)

## Problem & why

Actualmente, cuando un cliente completa la pre-autorización de su solicitud (`authorized`), el ticket aparece en la bolsa de técnicos pero no dispara una notificación multicanal inmediata ni un recordatorio automático si nadie lo toma, ni libera la retención de fondos (`$0` void) si expira el tiempo máximo de espera sin cobertura. Como consecuencia, el cliente puede esperar indefinidamente con una retención abierta y los técnicos compatibles disponibles pueden no enterarse a tiempo de una solicitud activa.

## Cost of not building it

Sin despacho notificado ni expiración automática `$0`:
- Se pierden oportunidades de atención porque técnicos en estado `Disponible` no reciben aviso inmediato por correo y panel.
- Quedan pre-autorizaciones retenidas en pasarela sin cobertura real, incumpliendo la garantía comercial *"Si no te lo resolvemos, no pagas"*.
- Los clientes ven tiempos de espera poco claros o quedan atrapados sin una ruta directa de reintento.

## The cheapest alternative

Depender únicamente de que los técnicos recarguen manualmente su bolsa en el panel y que un administrador anule manualmente los tickets expirados. Esto no escala, no avisa al técnico por correo y deja al cliente sin notificación ni botón de reintento automático cuando no hay cobertura.

## Goals

- Notificar automáticamente (correo transaccional + alerta en panel) únicamente a técnicos en estado `Disponible` compatibles por especialidad y sistema operativo al confirmarse la pre-autorización (`authorized`), sin exponer PII del cliente antes de la aceptación atómica.
- Mostrar al cliente una espera estimada honesta basada en histórico real, o `"Sin datos aún"` cuando no exista historial suficiente.
- Reenviar un recordatorio automático tras `5` minutos (configurable) si el ticket sigue sin técnico asignado.
- Anular automáticamente la pre-autorización a `$0` (`void`) tras `15` minutos (configurable) sin aceptación, avisar al cliente por correo y en su sala, y ofrecerle el botón *"Reintentar solicitud"* que crea un nuevo ticket pre-llenado con los datos de su diagnóstico.
- Ejecutar los barridos periódicos de forma idempotente desde un endpoint interno autenticado mediante token OIDC de Google Cloud Scheduler (con verificador inyectable en pruebas automatizadas).

## Non-goals / out of scope

- No se modifica el flujo de captura posterior al cierre (`pending_client_confirmation`, auto-captura de 48h ni liquidación semanal manual — ADR-11 / Fase 6–7).
- No se introducen tiempos de espera estimados ficticios ni datos semilla simulados cuando la base de datos está configurada.
- No se rediseña el portal `/red-especialistas` ni el flujo de diagnóstico previo del cliente.
- No se implementa un demonio `setInterval` en producción para procesos periódicos críticos (prohibido por ADR-12).

## Users & context

- **Cliente final:** Pre-autorizó su pago y espera en su Sala de Conexión a que un especialista tome su caso; necesita saber si hay espera real o `"Sin datos aún"`, y recuperar su retención a `$0` con opción clara de reintentar si nadie puede atenderlo.
- **Especialista compatible (`Disponible`):** Necesita enterarse de inmediato (panel + correo) cuando entra un ticket acorde a su especialidad y sistema operativo, sin ver datos personales del cliente hasta aceptarlo atómicamente.
- **Operador / Sistema programado (Cloud Scheduler):** Ejecuta el barrido periódico de forma segura (OIDC) e idempotente para reescalar o expirar solicitudes sin duplicar notificaciones ni anular tickets ya reclamados.

## What the user can do

- **Técnico `Disponible` compatible:** Recibe aviso multicanal cuando un ticket entra como `authorized`, recibe recordatorio si sigue sin asignar a los `5` minutos, y puede reclamarlo atómicamente desde la bolsa (momento en el que recién se desbloquean PII e ID de RustDesk).
- **Cliente:** Ve la estimación de espera real o `"Sin datos aún"` en su sala; si pasan `15` minutos sin asignación, ve el aviso de expiración sin costo (`$0`), recibe confirmación por correo y puede pulsar *"Reintentar solicitud"* para generar un nuevo ticket pre-llenado con los mismos datos del diagnóstico.
- **Cloud Scheduler (o administrador autorizado):** Invoca el barrido periódico con token OIDC válido para procesar recordatorios y expiraciones `$0` de manera idempotente.

## What result they get

- **Al pre-autorizar (`authorized`):** Solo técnicos `Disponible` compatibles reciben notificación (sin PII del cliente); los no disponibles o incompatibles no son notificados.
- **A los `X = 5` minutos sin técnico:** Se envía un único recordatorio por ticket a los técnicos `Disponible` compatibles (idempotente ante ejecuciones repetidas del barrido).
- **A los `Y = 15` minutos sin técnico:** El ticket pasa a estado expirado/anulado con `payment_status = 'voided'` (`$0` en pasarela), se registra en auditoría, se envía correo al cliente y su sala muestra el aviso + botón *"Reintentar solicitud"*.
- **Al pulsar *"Reintentar solicitud"*:** Se crea un nuevo ticket en estado inicial de pre-autorización con los mismos datos de diagnóstico, conservando intacto el registro `voided` y los `audit_logs` del ticket expirado.

## What it must respect

- **ADR-08 & ADR-12** en [adr-decisions.md](../../architecture/adr-decisions.md): cero PII antes de la aceptación atómica, cero `setInterval` en producción, validación OIDC obligatoria e idempotencia estricta.
- **Principios de [constitution.md](../constitution.md):** `tsc --noEmit` limpio, `npm test` completo en verde en Windows, `npm run build` exitoso, rutas Tier 2 (`paymentRoutes.ts` / `ticketRoutes.ts`) revisables, cumplimiento GDPR/+18 y separación estricta de planes (`$25/$40/$50`, Pyme, SaaS).

## How it proves it

1. Pruebas automatizadas en `npm test` (incluyendo pruebas HTTP de integración en el servidor) que cubren:
   - Notificación selectiva únicamente a técnicos `Disponible` compatibles al pasar a `authorized` (sin PII en la alerta).
   - Visualización de `"Sin datos aún"` cuando no existe histórico real.
   - Idempotencia del recordatorio a los `5` min ante múltiples ejecuciones del barrido.
   - Anulación automática `$0` (`voided`) a los `15` min cuando no hay técnico, bloqueo de anulación si el ticket ya fue reclamado atómicamente, correo al cliente y creación de nuevo ticket pre-llenado al reintentar.
   - Rechazo (`401`/`403`) del endpoint de barrido sin token OIDC válido y aceptación con verificador OIDC inyectado.
2. `npm run lint` (`tsc --noEmit`), `npm test` completo y `npm run build` con salida `0`.

## Behaviour

- **Main path:** Ticket pre-autorizado (`authorized`) → notificación inmediata a técnicos `Disponible` compatibles → si no se reclama antes de `5` min, el barrido envía un recordatorio idempotente → si no se reclama antes de `15` min, el barrido ejecuta `void` `$0`, actualiza estado, notifica al cliente y habilita *"Reintentar solicitud"* (creando un nuevo ticket pre-llenado).
- **Edge cases:**
  - Un técnico reclama el ticket exactamente al minuto `15` antes o durante el barrido: la transición condicional atómica impide anular un ticket ya reclamado (`assigned_to != null` / `status !== 'ready_to_connect'`).
  - Ejecuciones concurrentes o repetidas del barrido por reintentos de Cloud Scheduler: no reenvían recordatorios duplicados ni ejecutan `void` dos veces.
  - Cero técnicos `Disponible` compatibles al momento de pre-autorizar o sin historial previo de tiempos: muestra `"Sin datos aún"` sin inventar minutos.
- **Error paths:**
  - Token OIDC ausente, expirado, con `audience`/`issuer` inválido o sin permiso: el endpoint de barrido responde `401`/`403` sin modificar tickets.
  - Fallo temporal del proveedor de correo o pasarela durante el barrido: se registra el fallo de forma segura y el ticket queda elegible para reintento idempotente en el siguiente barrido sin marcar falsamente la acción como completada.

## Acceptance criteria

- Given un ticket recién pre-autorizado (`authorized`), When se dispara el despacho inicial, Then únicamente los técnicos activos en estado `Disponible` compatibles por especialidad y sistema operativo reciben la alerta, y la alerta no incluye correo, nombre completo ni ID de RustDesk del cliente.
- Given un sistema sin histórico real de aceptación de tickets, When el cliente o el portal consulta la espera estimada, Then el sistema devuelve/muestra `"Sin datos aún"` sin inventar minutos.
- Given un ticket `authorized` sin asignar tras `5` minutos, When se ejecuta el barrido de despacho una o más veces, Then se envía exactamente un recordatorio a técnicos compatibles y ejecuciones posteriores no duplican el envío.
- Given un ticket `authorized` sin asignar tras `15` minutos, When se ejecuta el barrido de despacho, Then la pre-autorización se anula a `$0` (`payment_status = 'voided'`), el cliente recibe notificación y su sala muestra el botón *"Reintentar solicitud"*.
- Given un ticket expirado y anulado (`voided`), When el cliente activa *"Reintentar solicitud"*, Then se crea un nuevo ticket pre-llenado con los datos del diagnóstico sin alterar el ticket anterior ni sus `audit_logs`.
- Given una petición al endpoint de barrido de despacho sin token OIDC válido (ni autorización administrativa válida en pruebas), When se invoca el endpoint, Then responde `401` o `403` sin ejecutar cambios.

## Points to clarify

- **suposición tomada** — Las alertas en panel para técnicos compatibles se hidratan mediante la bolsa existente + estado/marca de despacho en el ticket (sin requerir WebSockets adicionales ni un nuevo servicio de push en esta entrega). *Base:* `organization_members` y `tickets` ya operan con Supabase Realtime y polling de bolsa. *Riesgo:* Bajo; si se requiere push nativo/WebPush en el futuro, se añade como canal adicional sobre el mismo evento.
- **suposición tomada** — En entorno local/sandbox sin credenciales reales de Google Cloud OIDC, el endpoint de barrido acepta un verificador OIDC inyectable en `ServerAppDeps` (para pruebas) o fallback administrativo explícito únicamente fuera de producción. *Base:* Mismo patrón ya validado en `ServerAppDeps` y `reconnection-sweep`. *Riesgo:* En producción debe exigirse OIDC válido de forma estricta (`fail-closed`).
- **decisión diferida** — La creación física del job en Google Cloud Scheduler (`gcloud scheduler jobs create http ...`) en el proyecto GCP de producción se documentará en el runbook/plan de despliegue y queda fuera del código automatizado de pruebas locales.
