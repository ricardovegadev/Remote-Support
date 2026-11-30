> **[ARCHIVADO / OBSOLETO — 2026-11-30]**
> Los ADRs vigentes (ADR-01 a ADR-13) fueron migrados y reconciliados con las tarifas actuales (`$25 / $40 / $50` y `55% / 58% / 60%`) en **`02-DOCS/wiki/architecture/adr-decisions.md`**. La fuente única de verdad del proyecto es **`02-DOCS/wiki/`**.

# 01 · DECISION LOG (ADR) — Decisiones Arquitectónicas Inmutables

> **Regla de Oro:** Ninguna iteración futura ni sesión asistida por IA puede revertir estas decisiones sin una aprobación explícita del propietario del producto y la creación de un nuevo ADR que sustituya al anterior.

---

## ADR-01 · Flujo de Descarga Oficial de RustDesk sin Blobs Sintéticos ni Variables Obligatorias
- **Estado:** Aceptado e Inmutable
- **Decisión:** Utilizar exclusivamente el endpoint del servidor `/api/rustdesk/official-download` (con override opcional vía `VITE_RUSTDESK_WINDOWS_URL` / `VITE_RUSTDESK_MAC_URL`) para entregar instaladores reales de RustDesk en red pública.
- **Prohibido:** Generar archivos `Blob` sintéticos/falsos en el navegador o exigir variables de entorno obligatorias de servidor/clave RustDesk (`relay`/`key`) en la Etapa 1 del cliente.
- **Justificación:** El cliente final solo debe abrir el ejecutable oficial, copiar su ID de 9 dígitos y pegarlo en el Paso 2 sin fricción técnica ni bloqueos de red.

---

## ADR-02 · Métodos de Pago Oficiales sin "Link" en el Checkout
- **Estado:** Aceptado e Inmutable
- **Decisión:** Mantener el checkout expreso apilado con **Google Pay (`G Pay`) + PayPal + Stripe** más el formulario directo de **Tarjeta (`VISA / MC / AMEX`)**, usando los logotipos vectoriales SVG oficiales de `src/components/PaymentBrandLogos.tsx`.
- **Prohibido:** Introducir "Link" como método o botón de pago en el checkout o sustituir los SVGs de marca por texto plano.
- **Justificación:** Maximiza la confianza fintech, la conversión móvil y la claridad de marca en la Sala de Conexión (`/sesion/:code`) y el Portal Público.

---

## ADR-03 · UUIDs v4 RFC 4122 Obligatorios en Esquema, Semillas y Entidades
- **Estado:** Aceptado e Inmutable
- **Decisión:** Toda entidad persistida (`organizations`, `tickets`, `organization_members`, `profiles`, `audit_logs`, `ticket_messages`) debe usar identificadores **UUID v4 RFC 4122** válidos (`generateUuid()` e `isValidUuid()` en `src/utils/ticketLogic.ts`).
- **Prohibido:** Usar IDs legibles en texto plano como `'org-1'`, `'tech-1'` o `'ticket-demo-1'` en datos semilla o payloads hacia Supabase.
- **Justificación:** Evita errores `22P02` (`invalid input syntax for type uuid`) en PostgreSQL, políticas RLS y llamadas RPC como `claim_ticket_atomically`.

---

## ADR-04 · Modelo Oficial `gemini-2.5-flash` en `server.ts` con Fallback Determinista
- **Estado:** Aceptado e Inmutable
- **Decisión:** Los 3 endpoints de IA en `server.ts` (`/api/ai/receptionist`, `/api/ai/report` y `/api/ai/assistant`) deben usar el identificador de modelo activo **`gemini-2.5-flash`** a través de `@google/genai` en el servidor, manteniendo una respuesta fallback determinista cuando `GEMINI_API_KEY` no esté presente o falle.
- **Prohibido:** Exponer `GEMINI_API_KEY` en el cliente (`VITE_*`), llamar a Gemini desde el navegador o usar identificadores de modelo experimentales/inválidos en `server.ts`.
- **Justificación:** Garantiza seguridad de credenciales, resiliencia operativa ante cuotas o ausencia de clave y etiquetado transparente (`✦ Generado por IA · Revisado por especialista`).

---

## ADR-05 · Prohibición de Casillas Pre-Marcadas y Bloqueo Estricto de Menores de 18 Años
- **Estado:** Aceptado e Inmutable
- **Decisión:** Todas las casillas legales (Términos, Privacidad, Reembolsos) y de marketing deben iniciar **desmarcadas por defecto (`false`)**, y todo flujo de registro o emisión de ticket (`AuthModal`, `TechPortalView`, `DiagnosticWizard`) debe exigir fecha de nacimiento verificando **edad ≥ 18 años** antes de persistir datos.
- **Prohibido:** Pre-marcar consentimientos (`defaultChecked` / `true` inicial), omitir la validación de fecha de nacimiento `+18` o eliminar las herramientas de portabilidad JSON, borrado/anonimización ARCO y cancelación en 1 clic.
- **Justificación:** Cumplimiento obligatorio GDPR / LOPDP, validez contractual del consentimiento de acceso remoto y trazabilidad legal auditada (`terms_accepted_at`, `terms_version`, `is_adult_verified`).

---

## ADR-06 · Flujo Oficial de Operaciones y Caja (Pre-Autorización, Doble Confirmación 1–5★, Neto y Tesorería Semanal)
- **Estado:** Aceptado e Inmutable
- **Decisión:**
  1. **Pre-autorización obligatoria antes de conectar (`authorized`):** Todos los servicios puntuales ($15 / $29 / $39) ejecutan un bloqueo/retención de fondos (`capture_method: 'manual'` en Stripe / Google Pay e `intent: 'AUTHORIZE'` en PayPal) antes de habilitar la conexión remota. El cliente nunca paga por adelantado si el problema no se resuelve.
  2. **Doble confirmación al cierre con evaluación 1–5★ (`pending_client_confirmation`):** Cuando el especialista concluye la sesión y presiona *"Resolver incidencia"*, el ticket pasa a estado `pending_client_confirmation` (programando `auto_capture_at = +48 h`) y muestra en la Sala de Conexión una tarjeta interactiva para que el cliente confirme la resolución, califique al especialista de 1 a 5 estrellas (`client_rating`) y deje un comentario opcional (`client_feedback`), o reporte que el problema persiste (deteniendo la auto-captura y escalando a revisión).
  3. **Captura real (`paid`) o anulación sin costo (`voided`):** Al confirmar el cliente (o por auto-captura administrativa tras 48 h sin reclamo), el servidor ejecuta la captura real (`/api/payments/capture`) pasando el ticket a `resolved` + `paid`. Si la incidencia de software no se resuelve o corresponde a falla de hardware / ausencia del cliente (`software_unresolved`, `hardware_fault`, `client_absent`), el administrador ejecuta `/api/payments/void` liberando la retención con **$0 comisión de pasarela**, marcando `payment_status = 'voided'`, `status = 'refunded'` y cancelando la liquidación del técnico (`cancelled`).
  4. **Comisión del técnico estrictamente sobre ingreso neto:** Los niveles de participación (`65 % / 75 % / 80 % / 85 %`) se calculan siempre sobre la **Base Neta** (`Bruto − Comisión de Pasarela`), garantizando cuadratura exacta al centavo (`technicianNetUsd + platformNetUsd === netAmountUsd`).
  5. **Custodia de garantía de 48 h y Tesorería Semanal (`paid_out`):** Los montos capturados permanecen en estado de validación durante la ventana de garantía de 48 h antes de pasar a *Disponible para retiro semanal*. La tesorería separa explícitamente *Pasivo Reservado a Técnicos* de *Margen Neto de Plataforma* y liquida por lotes semanales registrando `payout_batch_reference` y `paid_out_at`.
- **Prohibido:** Cobrar en captura inmediata servicios puntuales sin doble confirmación, calcular comisiones técnicas sobre el monto bruto antes de comisiones de pasarela, o mezclar pasivos de técnicos con margen operativo en reportes de tesorería.
- **Justificación:** Cumple al 100 % la promesa comercial *"Si no te lo resolvemos, no pagas"*, elimina pérdidas por comisiones no reembolsables de pasarela ante anulaciones (`void`), asegura la calidad del servicio mediante evaluación real 1–5★ y blinda la contabilidad financiera del marketplace.

---

## ADR-07 · Panel Ejecutivo Aislado (`/admin`), Comisiones Diferenciadas por Rol, Analítica GDPR y Telemetría en Vivo
- **Estado:** Aceptado e Inmutable
- **Decisión:**
  1. **Ruta aislada con carga diferida (`React.lazy()`):** Todo el módulo ejecutivo (`/admin`) se empaqueta en un chunk separado (`AdminPanelView`) sin incrementar el bundle principal (`< 500 kB`).
  2. **Guardia RBAC estricta fail-closed:** Tanto en frontend (`canAccessAdminPanel` en `src/utils/adminLogic.ts`) como en backend (`requireOperatorAuth` + `requireAdminOrOwnerRole` en `GET /api/admin/telemetry`) y base de datos (`public.is_org_admin(organization_id)` en RLS), el acceso está restringido exclusivamente a miembros activos con rol `'owner'` o `'admin'`. Los roles `'technician'`, `'supervisor'`, `'client'`, suspendidos o anónimos nunca reciben renderizado de módulos financieros ni telemetría.
  3. **Catálogo de Planes y Matriz de Comisiones sobre Neto (`service_plans`, `commission_rules`):** Tarifas vigentes ($15 / $29 / $39, Pyme $39 / $79, SaaS $29 / $49 / $79 y add-ons) y reglas de comisión diferenciadas por `member_type` (`internal`, `freelancer`, `network`) + volumen mensual calculadas estrictamente sobre ingreso neto post-pasarela con exactitud al centavo.
  4. **Analítica de Interacción condicionada a GDPR (`behavioral_events`):** `trackBehaviorEvent` exige consentimiento analítico explícito (`hasAnalyticsConsent()` sobre `rs365_cookie_consent`); en ausencia de consentimiento, bloquea toda captura.
  5. **Telemetría en Vivo Protegida (`GET /api/admin/telemetry`):** Expone métricas reales de Node.js OS (`cpuCores`, `loadAvg`, `rssMb`, `heapUsedMb`, `uptime`), buffer circular de latencia/errores HTTP y ping con conteos exactos a Supabase, protegido por Bearer token y RBAC Owner/Admin.
- **Prohibido:** Renderizar datos financieros o telemetría a usuarios no autenticados o sin rol `owner`/`admin`, registrar eventos de interacción sin consentimiento GDPR o importar el módulo `/admin` de forma síncrona en el chunk principal.
- **Justificación:** Aísla la gobernanza ejecutiva y financiera del flujo operativo diario (`/dashboard`), mantiene el rendimiento del portal público y garantiza cumplimiento legal, contable y de seguridad en producción.

---

## ADR-08 (ADR-A) · Despacho Atómico Multicanal y Anulación `$0` por Falta de Aceptación
- **Estado:** Aceptado e Inmutable (Planificado para Fase 4; base RLS y bolsa `payment_status = 'authorized'` en Fase 1)
- **Decisión:**
  1. Al confirmarse la preautorización de un ticket (`payment_status = 'authorized'`), la plataforma notifica simultáneamente por correo transaccional (servicio existente / Resend) y alerta en panel **únicamente a técnicos compatibles** (especialidad + sistema operativo) que estén en estado **`Disponible`**.
  2. El primer especialista que acepta toma el ticket de forma exclusiva mediante `public.claim_ticket_atomically`, desbloqueando recién en ese instante los datos de contacto y el ID de RustDesk del cliente.
  3. Si ningún especialista acepta en `X` minutos, un job programado (ver ADR-12 / ADR-E) reenvía el aviso a técnicos `Disponible` compatibles y muestra al cliente una espera estimada honesta; **si no existe historial real, debe mostrar `"Sin datos aún"`** (nunca tiempos inventados).
  4. Superado el tiempo máximo de espera sin asignación, el sistema anula automáticamente la preautorización a **`$0` (`void`)**, avisa al cliente por correo y en su sala, y le ofrece un **botón explícito para reintentar** la solicitud.
- **Prohibido:** Mostrar tickets no preautorizados (`pending`) en la bolsa pública de técnicos, notificar a técnicos fuera de estado `Disponible`, inventar tiempos de espera sin histórico real, exponer PII antes de la aceptación atómica o retener indefinidamente una preautorización sin técnico asignado.
- **Justificación:** Garantiza liquidez justa en el marketplace, protege los datos personales del cliente hasta que existe un responsable real y cumple la garantía de costo `$0` si no hay cobertura disponible.

---

## ADR-09 (ADR-B) · Invitaciones a Especialistas Externos con Código Opaco y Trazabilidad de Origen
- **Estado:** Aceptado e Inmutable (Planificado para Fase 4)
- **Decisión:** El reclutamiento de contratistas independientes externos (Discord y otras plataformas) se realiza mediante **códigos de invitación opacos** (no enumerables, un solo uso o cuota controlada) que registran el canal/origen de captación (`source` / `campaign`) e integran su redención dentro del flujo existente `/red-especialistas` sin rediseñarlo ni duplicar rutas. **Invitar con código opaco NO omite en ningún caso la verificación KYC ni la evaluación técnica obligatoria.**
- **Prohibido:** Usar enlaces secuenciales/predecibles, rediseñar el portal `/red-especialistas` fuera de alcance, o permitir que un código de invitación omita KYC, evaluación técnica o NDA.
- **Justificación:** Permite escalar la red de especialistas independientes midiendo qué comunidades (Discord u otras) convierten mejor, manteniendo intactos los controles de confianza y calidad.

---

## ADR-10 (ADR-C) · Panel del Dueño con Métricas Operativas Reales
- **Estado:** Aceptado e Inmutable (Planificado para Fase 6 — último paso del orden `4 → 5 → 7 → 6`)
- **Decisión:** El panel ejecutivo `/admin` del dueño debe calcular y presentar métricas reales derivadas de eventos y tickets persistidos:
  - Solicitudes por hora y por día (mapa de demanda).
  - Conteo de solicitudes no atendidas / expiradas (`void` por sin cobertura).
  - Tiempo real hasta aceptación (`claimed_at - authorized_at` / `created_at`).
  - Horas de baja cobertura (brecha entre demanda y técnicos en estado `Disponible`).
  - Tasa de conversión del embudo (diagnóstico → preautorización → captura).
  - Tasa de autoresolución por IA (`"resuelto por IA"` vía `ai_interactions.resolved_without_ticket`).
  - Reembolsos, anulaciones (`void`) y disputas desglosadas por técnico.
- **Prohibido:** Mostrar métricas ficticias, promedios inventados o semillas de demostración cuando Supabase está configurado.
- **Justificación:** Da al dueño visibilidad accionable para reclutar técnicos en franjas horarias críticas, auditar calidad por contratista y medir el ahorro real del asistente de autoayuda.

---

## ADR-11 (ADR-D) · Liquidación Semanal Manual Auditada, `audit_logs` Append-Only y Cero Datos Bancarios Sensibles
- **Estado:** Aceptado e Inmutable (Planificado para Fase 6 — último paso del orden `4 → 5 → 7 → 6`)
- **Decisión:**
  1. La liquidación semanal a técnicos independientes se ejecuta de forma **manual controlada** desde el panel del dueño y **solo libera pagos tras cumplirse la ventana de garantía** del ticket.
  2. Al marcar un lote como pagado (`paid_out`), es obligatorio registrar una **referencia externa** (comprobante de transferencia o correo de PayPal/Wise) y emitir automáticamente un registro en `public.audit_logs`.
  3. **`public.audit_logs` debe ser estrictamente append-only (solo inserción):** prohibidos `UPDATE` y `DELETE` sobre registros de auditoría mediante políticas RLS / triggers dedicados.
  4. **Cero almacenamiento de cuentas bancarias:** Nunca guardar números de cuenta bancaria, IBAN, CLABE ni routing numbers en la base de datos; almacenar únicamente referencia externa de comprobante o correo de PayPal/Wise.
- **Prohibido:** Marcar liquidaciones como `paid_out` sin referencia externa verificable, liberar comisiones antes de vencer la ventana de garantía, modificar/borrar asientos de `audit_logs` o almacenar números de cuenta bancaria.
- **Justificación:** Minimiza riesgo de cumplimiento PCI/financiero, garantiza integridad forense de auditoría y protege la caja ante disputas en ventana de garantía.

---

## ADR-12 (ADR-E) · Jobs Periódicos Exclusivamente vía Google Cloud Scheduler con OIDC e Idempotencia
- **Estado:** Aceptado e Inmutable (Aplicable a Fases 4 y 7)
- **Decisión:** Todos los procesos periódicos del sistema (barrido de despacho sin aceptar y anulación `$0`, barrido de reconexión/correos de recuperación y barrido de autocaptura/recordatorios) deben ejecutarse mediante **Google Cloud Scheduler** invocando endpoints HTTP internos en `server.ts` que validen obligatoriamente **token OIDC** emitido por Google Cloud (audience/issuer/service account verificados) y apliquen **idempotencia** estricta (clave de ejecución / transición condicional atómica en base de datos).
- **Prohibido:** Implementar trabajos periódicos críticos con `setInterval` o `setTimeout` en memoria dentro del proceso Express o aceptar invocaciones de jobs sin verificación OIDC e idempotencia.
- **Justificación:** Garantiza confiabilidad en producción, protección contra invocaciones no autorizadas y tolerancia a reintentos duplicados en Cloud Run.

---

## ADR-13 · Evidencia Doble de Sesión al Cierre y Registro de No-Show Repetido (Fase 5)
- **Estado:** Aceptado e Inmutable (Planificado para Fase 5)
- **Decisión:**
  1. Para cerrar un ticket como resuelto se exige **evidencia doble verificada**: (a) autorización explícita del cliente en su sala, (b) inicio de sesión remota registrado por el técnico y (c) presencia activa simultánea de ambos (*heartbeat* del cliente y del técnico) durante un mínimo de minutos configurado.
  2. La salida explícita `"Cliente no se presentó"` (No-Show) anula la preautorización a `$0 USD` (`void`) y **registra el historial de No-Show repetido por cliente** (correo/cuenta) para prevenir abuso reiterado sin cobrar sesiones no prestadas.
- **Prohibido:** Permitir que un técnico cierre unilateralmente un ticket como resuelto sin evidencia de sesión activa de ambas partes, o cobrar por un caso de No-Show.
- **Justificación:** Protege al cliente frente a cierres indebidos y aporta evidencia auditable en caso de contracargo, al tiempo que protege la disponibilidad de los técnicos frente a clientes que agendan y no se presentan reiteradamente.

---

## Orden Oficial de Ejecución y Notas de Gobernanza del Roadmap Aprobado
- **Orden oficial de ejecución posterior a Fase 3:** **`Fase 4 → Fase 5 → Fase 7 → Fase 6`** (despacho/invitaciones → OTP/evidencia doble/No-Show → autocaptura con Cloud Scheduler OIDC → panel de métricas reales y liquidación semanal manual append-only).
- **Ajuste Fase 2 (Asistente IA acotado con guías revisadas):** Las guías de autoayuda seguras deben vivir pre-escritas en el repositorio con `reviewed: false` por defecto; el asistente solo sirve guías con `reviewed === true` (un paso a la vez) y nunca inventa pasos ni causas. Incluye pre-clasificador determinista de alto riesgo, filtro post-modelo anti-destructivo/anti-contraseñas, advertencia explícita antes de cortes de red (IP/DNS), límites gratuitos por sesión y por IP/día, tope diario global de gasto IA, fallback honesto *"Pre-diagnóstico básico"*, sin OTP, y registro de métrica `"resuelto por IA"` en `public.ai_interactions`.
- **Ajuste Fase 3 (i18n estrictamente ES/EN en 2 partes):** Solo **Español (`es`) e Inglés (`en`)** — prohibido incluir Alemán (`de`) o Francés (`fr`). Entrega dividida en **Parte 1** (portal público + asistente) y **Parte 2** (panel operativo, correos y textos legales), con verificación visual obligatoria a `1440px` y `390px` en cada parte.




