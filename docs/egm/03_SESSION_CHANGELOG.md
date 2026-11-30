# 03 · SESSION CHANGELOG — Bitácora Cronológica de Remote Support 365

> Registro cronológico inverso (lo más reciente arriba) de los hitos verificados en el proyecto.

---

## [2026-11-29] · v3.18 Optimización UI Móvil (< 768px): Texto Justificado, Jerarquía Tipográfica, Reducción Hero e Imagen
### Cambios implementados (74/74 pruebas aprobadas · 0 errores)
- **1. Texto Justificado y Jerarquía Visual Profesional en Móvil (`text-justify sm:text-left hyphens-auto break-words`):**
  - Aplicada justificación completa (`text-justify`) combinada con división automática de palabras (`hyphens-auto`) y ajuste de desbordamiento (`break-words`) a todos los párrafos y bloques de texto descriptivo en la versión móvil (introducción, sección de diagnóstico, tarjetas de soluciones, FAQ y pie de página), eliminando espacios vacíos irregulares en el margen derecho.
  - Refinada la escala tipográfica, pesos y contrastes en pantallas estrechas (`< 768px`) manteniendo intacta la vista de escritorio (`>= 768px`).
- **2. Optimización Hero y Carrusel en Móvil (`HeroSection.tsx`):**
  - Reducido el espacio vertical antes de la imagen principal del hero (`pt-4 sm:pt-14 pb-8 sm:pb-12`), mejorando la densidad y compacidad visual.
  - Reducido el selector del carrusel / cápsula de puntos de progreso un 20% en pantallas móviles (`scale-[0.8] sm:scale-100 origin-bottom-right`).
- **3. Integridad y Pruebas:**
  - Respetada estrictamente la paleta de colores original, el fondo base, la lógica funcional, los precios en USD (`$15`, `$29`, `$39`) y las pruebas automatizadas (74/74 aprobadas).

---

## [2026-11-29] · v3.17 Correcciones Fase 2 (Bloque 1) + Documento Legal (Bloque 2) + Fase 3 · Entrega 1: Portal Público y Asistente IA Bilingüe (ES / EN)
### Cambios implementados (Bloque 1 + Bloque 2 + Fase 3 Entrega 1 · 74/74 pruebas aprobadas · 0 errores)
- **Bloque 1 · 3 Correcciones Obligatorias de Fase 2:**
  1. **IP real detrás de Google Cloud Run sin spoofing (`server.ts`, `src/utils/aiAssistantGuard.ts`):**
     - Configurado `app.set('trust proxy', resolveTrustProxyHops(...))` con número explícito de saltos (`TRUST_PROXY_HOPS`, default `1` para Cloud Run; prohibido booleano `true`).
     - Eliminada la lectura de `x-forwarded-for.split(',')[0]` en `createRateLimiter`, `GET /api/public/geo-currency` y `POST /api/ai/receptionist`; ahora se consume `req.ip` resuelto por Express y normalizado con `normalizeClientIp` + hash `SHA-256` (`hashClientIpKey`).
     - Prueba HTTP anti-spoofing añadida: `X-Forwarded-For: 1.1.1.1, 203.0.113.50` y `9.9.9.9, 203.0.113.50` se agrupan bajo `203.0.113.50` y bloquean en el límite `ip_daily`.
  2. **Contadores persistentes y atómicos en Supabase (`supabase/migrations/20261129010000_ai_assistant_quota_counters.sql`, `supabase/schema.sql`, `src/utils/aiAssistantGuard.ts`, `server.ts`):**
     - Tabla `public.ai_assistant_usage_counters` (RLS + `REVOKE ALL FROM anon, authenticated`) y RPC atómica única `public.consume_ai_assistant_quota` (`INSERT ... ON CONFLICT DO UPDATE`) exclusiva para `service_role`. Fallback en memoria únicamente para pruebas unitarias y desarrollo local sin Supabase.
  3. **Botones rápidos sin consumo de cuota, límites amigables para oficina y guías bilingües (`src/data/safeTroubleshootingGuides.ts`, `src/utils/aiAssistantGuard.ts`, `src/services/aiService.ts`, `server.ts`, `src/components/DiagnosticWizard.tsx`):**
     - Navegación local de pasos (`navigationMode: 'local_step'`) con `0` llamadas a Gemini y `0` consumo de cuota (`source: 'guide'`, `quotaConsumed: false`).
     - Nuevos límites por defecto: **`8` llamadas IA/sesión**, **`60` llamadas IA/IP/día (UTC)** y **`$5.00 USD/día`** global (`$0.002/llamada`).
     - Las 9 guías migradas a `reviewed: { es: false, en: false }` con contenido completo en español e inglés y compuerta estricta por idioma (`reviewed[lang] === true`).
- **Bloque 2 · Documento para Revisión Legal (`docs/legal/revision-abogado.md`):**
  - Creado el documento consolidado con lista de verificación de 10 puntos para abogado y 4 apartados detallados: subprocesadores reales, brecha exacta entre retención declarada e implementada, reemplazo de `client_birth_date` por declaración `+18` en clientes (manteniendo fecha + ID en KYC de técnicos) y estrategia de publicación legal en inglés para Entrega 2. **`src/components/LegalDocsModal.tsx` permanece intacto.**
- **Bloque 3 · Fase 3 · Entrega 1 (Solo ES y EN — Portal Público y Asistente IA):**
  - Creados `src/context/LanguageContext.tsx` (persistencia en `localStorage` bajo `rs365_language_v1` y sincronización de `document.documentElement.lang`) y `src/i18n/publicPortalTranslations.ts`.
  - Selector visible **`ES / EN`** en `Header` (desktop + drawer móvil) y traducción completa ES/EN de `Header`, `HeroSection`, `LandingSections`, `FaqSection`, `Footer`, `CookieConsentBanner`, `DiagnosticWizard`, `StickySectionNav` y `ScrollProgressRail`.
  - Respuestas del asistente IA 100% en español o 100% en inglés según `lang` (pre-clasificador de alto riesgo, guías revisadas, advertencias de desconexión, filtro de seguridad y fallback honesto *"Pre-diagnóstico básico"* / *"Basic pre-diagnosis"*).

### Verificación técnica (TDD + Playwright + Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **74/74 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `< 500 kB`, `AdminPanelView` aislado con `React.lazy`.
- `npm run factory:gate`: exit `0`.
- Verificación visual en navegador real (`playwright-cli` en `1440×900` y `390×844`): persistencia `ES → EN` tras recarga, `0` fugas de español en vista inglesa, respuesta `"Basic pre-diagnosis"` + disclaimer en inglés, `0 px` de desbordamiento horizontal y `0` errores en consola.

---

## [2026-11-29] · v3.16 Fase 2: Asistente IA Gratuito Acotado a Guías Revisadas, Seguridad Determinista y Límites de Gasto + ADRs (Orden 4→5→7→6)
### Cambios implementados (Solo Fase 2 + ADRs actualizados · 72/72 pruebas aprobadas · 0 errores)
- **1. Actualización de ADRs y Nuevo Orden Oficial (`docs/egm/01_DECISION_LOG.md`):**
  - Documentado el orden oficial **`Fase 4 → Fase 5 → Fase 7 → Fase 6`**, actualizaciones a **ADR-08** (solo técnicos `Disponible`, botón reintentar tras `void`, *"Sin datos aún"* sin historial), **ADR-09** (invitación opaca no omite KYC ni evaluación), **ADR-11** (`audit_logs` append-only, cero números de cuenta bancaria, liberación solo tras garantía), **ADR-12** (Cloud Scheduler con OIDC e idempotencia) y nuevo **ADR-13** (evidencia doble de sesión + registro de No-Show repetido).
- **2. Catálogo de Guías Pre-Escritas Reversibles (`src/data/safeTroubleshootingGuides.ts`):**
  - Creadas **9 guías paso a paso** exclusivamente reversibles para Windows, todas inicializadas con **`reviewed: false`** por defecto hasta auditoría humana, con `disconnectWarning` explícito antes de pasos que corten internet (Wi-Fi, renovación IP/DNS y VPN).
- **3. Motor Determinista de Seguridad, Límites y Fallback Honesto (`src/utils/aiAssistantGuard.ts`, `server.ts`, `src/types/support.ts`, `src/services/aiService.ts`, `src/components/DiagnosticWizard.tsx`):**
  - **Pre-clasificador determinista antes de Gemini:** escala directamente a especialista sin autoayuda ni gasto IA ante malware/virus, pérdida de archivos, BSOD repetidos, fallo de disco, cuenta hackeada o datos bancarios.
  - **Regla estricta `reviewed === true` + 1 paso a la vez:** Gemini solo selecciona guías aprobadas del catálogo y explica un paso por turno; si una guía está en `false` o el modelo falla, responde honestamente con **"Pre-diagnóstico básico"** sin improvisar pasos ni afirmar causas.
  - **Filtro determinista post-modelo:** bloquea pasos destructivos (`regedit`, `diskpart`, `format`, `rm -rf`, desactivar Defender/Firewall) y solicitudes de contraseñas, códigos 2FA/OTP o acceso remoto.
  - **Límites en servidor:** `6` mensajes/sesión, `18` mensajes/IP/día (UTC) y tope diario global de gasto IA de `$5.00 USD/día` (`$0.002/llamada` estimado, configurable por variables de entorno), sin OTP y con registro de métrica **"resuelto por IA"** en `public.ai_interactions` (`resolved_without_ticket: true`).
  - **UI del chat (`DiagnosticWizard.tsx`):** botones de respuesta rápida dinámicos, banner ámbar de advertencia antes de cortes de red, trazabilidad de `sessionId` y aviso visible *"La IA puede equivocarse. Tú decides cada paso."*

### Verificación técnica (TDD + Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **72/72 pruebas aprobadas** (`fail 0`, incluyendo 4 pruebas unitarias en `src/utils/aiAssistantGuard.test.ts` + prueba HTTP integral de Fase 2 en `src/server/server.test.ts`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `429.30 kB` (`gzip: 103.72 kB`, `< 500 kB`), `AdminPanelView` aislado con `React.lazy` (`179.69 kB`).
- `npm run factory:gate`: exit `0` sin errores.

---

## [2026-11-29] · v3.15 Fase 1: Blindaje RLS Marketplace, Textos Honestos, USD Único, Lista de Espera Pyme y ADRs A–E
### Cambios implementados (Solo Fase 1 + ADRs aprobados · 67/67 pruebas aprobadas · 0 errores)
- **1. ADRs Registrados (`docs/egm/01_DECISION_LOG.md`):**
  - Documentados **ADR-08 (ADR-A Despacho atómico)**, **ADR-09 (ADR-B Invitaciones opacas con origen)**, **ADR-10 (ADR-C Panel de métricas reales del dueño)**, **ADR-11 (ADR-D Liquidaciones semanales manuales con referencia y `audit_logs`)** y **ADR-12 (ADR-E Google Cloud Scheduler obligatorio)**, más reglas de gobierno para Fase 2 y Fase 3 (solo ES/EN).
- **2. Blindaje RLS Marketplace y Bolsa Sin PII (`supabase/migrations/20261129000000_rls_marketplace_isolation.sql`, `supabase/schema.sql`, `server.ts`, `src/utils/ticketLogic.ts`, `src/services/supportAdapter.ts`, `src/types/support.ts`):**
  - Migración SQL idempotente con `public.is_org_staff_manager(uuid)`, endurecimiento de políticas RLS en `tickets`, `ticket_messages` y `remote_sessions` para que `technician` únicamente vea/acceda a sus propios tickets asignados, y RPC `public.get_unassigned_ticket_pool()` que expone exclusivamente metadatos sin PII de tickets sin asignar con `payment_status = 'authorized'` y `status = 'ready_to_connect'`.
  - Endurecido `public.claim_ticket_atomically` para exigir `payment_status = 'authorized'`, restringido `GET /api/tickets/:code` mediante `canOperatorReadTicketPii` (`403` para técnicos no asignados), añadido `GET /api/operator/ticket-pool` y script de prueba SQL transaccional `scripts/verify-rls-isolation.sql`.
- **3. Honestidad Comercial, Windows Activo, USD Único y Standby Pyme (`src/config/features.ts`, `src/config/businessConfig.ts`, `src/utils/adminLogic.ts`, `src/context/CurrencyContext.tsx`, `Header.tsx`, `HeroSection.tsx`, `LandingSections.tsx`, `DiagnosticWizard.tsx`, `FaqSection.tsx`, `ConnectionRoom.tsx`):**
  - Bloqueada la interfaz pública a **USD únicamente** (eliminado selector de país/moneda del header y precios), retiradas afirmaciones sin respaldo (*"Más solicitado"*, tiempos estimados sin histórico, *"especialista certificado"*, add-on duplicado `$12`), unificado el lenguaje de garantía (*Preautorización → captura tras confirmación → liberación a `$0 USD`*), aclarado **Windows activo · Mac, Linux y Mobile: Pronto**, y movidos planes Pyme mensuales detrás de `ENABLE_PYME_PLANS: false` mostrando **Lista de espera Pyme** (standby no destructivo).

### Verificación técnica (TDD + Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **67/67 pruebas aprobadas** (`fail 0`, incluyendo prueba unitaria/paridad SQL de Fase 1 en `src/utils/ticketLogic.test.ts` e integración HTTP en `src/server/server.test.ts`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `428.89 kB` (`gzip: 104.24 kB`, `< 500 kB`), `AdminPanelView` aislado en chunk `React.lazy` (`179.69 kB`).
- `npm run factory:gate`: exit `0` sin errores.

---

## [2026-11-29] · v3.14 Fase 0: Endurecimiento Financiero, Acceso Estricto de Salas y Correcciones Críticas de UI
### Cambios implementados (Solo Fase 0 aprobada)
- **1. Seguridad de Captura Financiera (`server.ts`, `src/utils/ticketLogic.ts`, `src/App.tsx`):**
  - Eliminado fallback de captura local para tickets inexistentes/no persistidos en `POST /api/payments/capture` (`403` cliente / `404` operador sin ticket) y eliminada aceptación de `amountUsd`/`monthlyResolvedCount` enviados por el cliente (`App.tsx` + `server.ts`).
  - Integrada función pura `evaluateCaptureEligibility` que exige `payment_status === 'authorized'`, ventana vigente de pre-autorización (`72h` PayPal / `114h` Stripe + validación en vivo contra `latest_charge.capture_before` y PayPal `expiration_time`), ausencia de disputas y estado `pending_client_confirmation` o `client_confirmed_at`.
- **2. Limpieza de Etiquetas `DEMO` / Simulado en Producción (`HeroSection.tsx`, `TechnicianApplicationsPanel.tsx`, `TechnicianApplicationDrawer.tsx`, `DashboardOverview.tsx`, `AnalyticsSecuritySettingsView.tsx`):**
  - Restringidas las insignias/tarjetas `DEMO` y textos `"modo simulado"` a entornos no productivos (`!import.meta.env.PROD`).
- **3. Paridad Visual Sí/No en Cierre, Banner Móvil `390px` y Selección Explícita de Tickets (`ConnectionRoom.tsx`, `CookieConsentBanner.tsx`, `TechPortalView.tsx`, `TicketsInboxView.tsx`):**
  - Unificado el peso visual y layout en grid de 2 columnas (`getClosureActionButtonClasses`) para los botones *"Sí, mi incidencia quedó resuelta"* y *"No, el problema persiste (Solicitar revisión)"* manteniendo `0` estrellas preseleccionadas.
  - Compactado el banner inferior de cookies a `390px` sin desbordamiento horizontal y eliminada la selección silenciosa `tickets[0]` / `filteredTickets[0]` en favor de `resolveExplicitTicketSelection` y parámetro `?ticket=`.

---

## [2026-11-28] · v3.13 Protocolo de Reconexión y Recuperación Automática por Correo
### Cambios implementados (TDD Red → Green · 63/63 pruebas aprobadas · 0 errores)
- **1. Feature Flag, Esquema SQL Incremental y Tipado (`src/config/features.ts`, `supabase/schema.sql`, `src/types/support.ts`):**
  - Añadidas banderas `ENABLE_AUTO_RECOVERY_EMAIL = true`, `ACTIVE_STANDBY_SECONDS = 300` (5 min) y `RECOVERY_WINDOW_HOURS = 24`.
  - Columnas añadidas en `public.tickets` (`disconnected_at`, `reconnection_deadline_at`, `recovery_email_sent_at`, `recovery_token`, `reconnection_attempts`, `diagnostic_snapshot`) con soporte para estados `reconnecting_standby`, `paused_disconnected` y `closed_partial`, más índice parcial y RLS segura.
- **2. Backend de Heartbeat, Espera Activa e Idempotencia con Resend (`server.ts`, `src/server/transactionalEmailService.ts`, `src/utils/reconnectionLogic.ts`):**
  - Creado servicio transaccional con Resend API y fallback seguro a enlace manual, junto con endpoints `/api/tickets/:code/heartbeat` (auto-reconexión si el cliente regresa en ≤ 5 min), `/api/tickets/:code/trigger-standby`, `/api/tickets/:code/send-recovery-email` (idempotente) y `/api/tickets/:code/resume` (valida `recovery_token` y activa ventana prioritaria de 3 min para el especialista).
  - Motor de barrido automático cada 60 s que gestiona el paso de `reconnecting_standby` a `paused_disconnected` (correo único) y de `paused_disconnected` a `closed_partial` tras 24 h con anulación de pre-autorización a `$0 USD`.
- **3. Sala del Cliente y Panel del Especialista (`ConnectionRoom.tsx`, `TicketsInboxView.tsx`, `WorkforceDispatchView.tsx`, `App.tsx`):**
  - Cliente: Heartbeat cada 20 s, monitoreo `online`/`offline` y reanudación automática de estado con limpieza del parámetro `?recovery_token=` en la URL.
  - Especialista: Banner ámbar con cuenta regresiva en vivo `MM:SS` en `reconnecting_standby`, botón para copiar enlace de recuperación en `paused_disconnected`, alerta de retorno con ventana de 3 min y botón de 1 clic para liberar el ticket a la cola prioritaria con el `diagnostic_snapshot` íntegro.

### Verificación técnica (TDD + Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **63/63 pruebas aprobadas** (`fail 0`, incluyendo nuevas pruebas unitarias en `ticketLogic.test.ts` e integración HTTP en `server.test.ts`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `461.36 kB` (`gzip: 109.90 kB`, `< 500 kB`), `reconnectionLogic` aislado en chunk de `9.71 kB`.
- `npm run factory:gate`: exit `0` sin errores.

---

## [2026-11-28] · v3.12 Zona de Peligro: Limpieza Total de Plataforma en `/admin` + Estado Inicial Real en 0 con Supabase
### Cambios implementados (TDD Red → Green · 0 errores)
- **1. Endpoint Seguro `POST /api/admin/system/reset` (`server.ts`, `.env.support`, `src/utils/adminLogic.ts`):**
  - Valida JWT de Supabase (`Authorization: Bearer <token>`) y verifica estrictamente en `public.organization_members` que el usuario esté `active` con rol `owner` o `admin` (`403` para `supervisor`, `technician` o `client`), exige frase exacta `LIMPIAR PLATAFORMA` (`400` si no coincide) y respeta el candado de producción `NODE_ENV === 'production' && LOCK_PLATFORM_RESET === 'true'` (`403`).
  - Limpia tablas operativas y de telemetría (`ticket_messages`, `technician_payouts`, `payments`, `policy_infractions`, `ai_interactions`, `behavioral_events`, `remote_sessions`, `client_devices`, `enterprise_leads`, `technician_applications`, `tickets`, `audit_logs`), miembros/perfiles no-owner y organizaciones secundarias, preservando la organización HQ (`00000000-0000-4000-8000-000000000001`, con `ai_credits_used = 0`), catálogo de planes/comisiones y cuentas `owner` (reiniciando contadores a `0`, `rating = 5.0` y `sanction_level = 'none'`).
  - Vacía opcionalmente archivos de prueba en el bucket privado `kyc-documents` cuando `clearStorageKyc === true` y registra un único asiento inmutable `PLATFORM_FULL_RESET` en `public.audit_logs`.
- **2. Tarjeta y Modal de Confirmación en `/admin` (`AdminCommissionsAccessTab.tsx`, `AdminPanelView.tsx`, `src/App.tsx`):**
  - Integrada tarjeta discreta con borde rojo suave (**Zona de Peligro · Reinicio de Plataforma**) al final de **Comisiones y Accesos**, visible exclusivamente para `owner`/`admin` activos, con modal que detalla elementos eliminados vs preservados, checkbox opcional para bucket KYC e input obligatorio `LIMPIAR PLATAFORMA`.
  - Tras `{ ok: true }`, purga únicamente llaves `rs365_*` en `localStorage`/`sessionStorage` preservando llaves `sb-*` de Supabase Auth y restablece el estado de la aplicación en `00` sin cerrar la sesión del propietario.
- **3. Estado Inicial Real sin Datos Demo (`src/services/supportAdapter.ts`, `src/App.tsx`):**
  - Cuando `isSupabaseConfigured()` es `true` y las tablas operativas en Supabase están vacías, retorna `[]` sin reinyectar `SEED_TICKETS`, `SEED_DEVICES` ni `SEED_SESSIONS`, y sincroniza `tickets = []` en `App.tsx`.

### Verificación técnica (TDD + Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **61/61 pruebas aprobadas** (`fail 0`, incluyendo pruebas unitarias de RBAC/frase/storage en `src/utils/adminLogic.test.ts` y prueba HTTP integral `POST /api/admin/system/reset` en `src/server/server.test.ts`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `458.41 kB` (`gzip: 109.19 kB`, `< 500 kB`), `AdminPanelView` aislado en chunk `React.lazy` (`179.69 kB`).
- `npm run factory:gate`: exit `0` sin errores.

---

## [2026-11-28] · v3.11 Bloque B Completo: Centro de Analítica Integral en `/admin` + Gobernanza (IA, Anti-Desintermediación, Sanciones y Ranking Interno) + Expediente KYC en Drawer + SEO Técnico
### Cambios implementados (TDD Red → Green · 5 entregables · 0 errores)
- **1. Centro de Analítica Integral en `/admin` (`src/components/admin/AdminAnalyticsTab.tsx`, `AdminFinanceTab.tsx`, `AdminPanelView.tsx`, `src/utils/adminLogic.ts`, `src/App.tsx`):**
  - Consolidado módulo de analítica en 4 paneles claros (**A. Comportamental y Embudo**, **B. Recepcionista IA y Autoservicio**, **C. Operación, SLA y Contingencias**, **D. Finanzas, Reembolsos y Evidencia Anti-Contracargo**) con filtros de rango (`7d`, `30d`, `90d`, `Todo`), exportación **CSV** (protegida contra inyección de fórmulas) y **JSON**, más botón 1-clic **"Evidencia JSON"** para contracargos en Analítica y Finanzas (excluyendo `client_session_token`).
- **2. Evaluación Cliente ↔ IA y Filtro Anti-Desintermediación (`DiagnosticWizard.tsx`, `TicketChatPanel.tsx`, `src/utils/chatGuard.ts`, `src/services/governanceService.ts`, `server.ts`, `supabase/schema.sql`):**
  - Añadidos botones compactos `Me ayudó` / `Necesito especialista` y telemetría de autorresolución en `DiagnosticWizard.tsx` conectados a `POST /api/ai/interactions` y `public.ai_interactions`.
  - Implementado motor `inspectChatMessage` en `TicketChatPanel.tsx` (conectado en `ConnectionRoom.tsx` y `TicketsInboxView.tsx`) que bloquea teléfonos, correos personales, enlaces de mensajería/pagos externos y solicitudes de contraseñas/2FA (permitiendo IDs RustDesk de 9 dígitos), muestra alerta inmediata y registra extractos redactados en `POST /api/chat/infractions` (`public.policy_infractions`).
- **3. Desempeño, Sanciones/Baneo y Ranking Interno Top 5/10 (`InternalSpecialistRankingCard.tsx`, `AdminCommissionsAccessTab.tsx`, `WorkforceDispatchView.tsx`, `server.ts`):**
  - Creado ranking interno estricto (visible solo en `/dashboard` y `/admin`, nunca en el portal público) con alternancia Top 5 / Top 10, puntaje compuesto, CSAT, FCR, SLA y badges (`Élite`, `Top SLA`, `0 Disputas`).
  - Integrado panel de alertas preventivas y sanciones (`Advertencia`, `Suspender ofertas`, `Banear cuenta`) vía `POST /api/admin/members/:id/sanction` con bloqueo de `owner`/auto-sanción, suspensión de ofertas y registro inmutable en `audit_logs`, junto con tabla de infracciones `policy_infractions`.
- **4. Expediente Completo KYC y Evaluación en Drawer (`TechnicianApplicationDrawer.tsx`, `TechnicianApplicationsPanel.tsx`, `server.ts`, `src/services/technicianApplicationService.ts`):**
  - Implementado Drawer lateral completo con datos personales/`+18`, visor seguro con URLs firmadas (120 s) de Documento de Identidad y Selfie KYC vía `GET /api/admin/technician-applications/:id/kyc-url`, checkbox de validación humana KYC, certificaciones y especialidades con iconos semánticos, acordeón de las 10 preguntas de evaluación, sello `NDA-TECH-v1.0-2026` y panel de decisión con selector de `approved_specialties` y generación de enlace único de 72 h.
- **5. SEO Técnico y Tráfico Orgánico (`index.html`, `public/robots.txt`, `public/sitemap.xml`):**
  - Actualizado `index.html` con metadatos completos, OpenGraph, Twitter Card, `canonical` y JSON-LD `@graph` (`ProfessionalService` cubriendo las 10 soluciones de soporte IT remoto y tarifas fijas + `FAQPage` alineada a las 5 preguntas frecuentes).
  - Creados `public/robots.txt` (permitiendo `/` y `/red-especialistas`, bloqueando `/admin`, `/dashboard`, `/sesion/`, `/registro-tecnico` y `/api/`) y `public/sitemap.xml`.

### Verificación técnica (TDD + Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **59/59 pruebas aprobadas** (`fail 0`, incluyendo 3 nuevas pruebas TDD Bloque B para `chatGuard`, analítica integral/chargeback/CSV y ranking interno/alertas de sanción).
- `npm run build` (`vite build`): **0 errores** · chunk principal `456.37 kB` (`gzip: 108.55 kB`, `< 500 kB`), `AdminPanelView` (`167.21 kB`), `TechPortalView` (`350.84 kB`), `ConnectionRoom` (`277.18 kB`), `InternalSpecialistRankingCard` (`12.86 kB`) y `chatGuard` (`3.71 kB`) en chunks diferidos.
- `npm run factory:gate`: exit `0` sin errores.

---

## [2026-11-28] · v3.10 Bloque A Completo: Contingencias Operativas (Escenarios 1, 5, 6, 7, 8 y 9) + Remediación P0/P1
### Cambios implementados (TDD Red → Green · 6 entregables · 0 errores)
- **[P0 + P1] Modelo Único CSAT/Disputas y Reasignación con Notas de Traspaso (`supabase/schema.sql`, `server.ts`, `TicketReassignModal.tsx`, `TicketsInboxView.tsx`, `WorkforceDispatchView.tsx`):**
  - Verificada la unificación total sobre `client_rating`, `client_feedback`, `dispute_reason` y `disputed_at` (con compatibilidad de payload `rating`/`csat_rating` y `comment`/`csat_comment`) y el flujo de reasignación/escalamiento con handover `>= 15` caracteres y regla de caja sin doble cobro.
- **[Escenario 1] Propuesta de Ajuste de Tarifa con Autorización Explícita del Cliente (`server.ts`, `src/utils/ticketLogic.ts`, `TicketContingencyModals.tsx`, `TicketsInboxView.tsx`, `ConnectionRoom.tsx`):**
  - Endpoint `POST /api/tickets/:id/price-adjustment/propose` (RBAC de operador; registra `price_adjustment_proposal` sin mutar `service_tier` unilateralmente) y `POST /api/tickets/:id/price-adjustment/respond` protegido por `x-ticket-token` con comparación *timing-safe* (`403` si el token falta o no coincide).
  - Tarjeta interactiva en `/sesion/:code` para que el cliente elija explícitamente **"Autorizar nueva tarifa"** o **"Mantener plan actual / Cancelar"**.
- **[Escenario 5] Protocolo de Fallo Físico de Hardware (`server.ts`, `supabase/schema.sql`, `TicketContingencyModals.tsx`, `ConnectionRoom.tsx`):**
  - Endpoint `POST /api/tickets/:id/hardware-fault` y estado `closed_hardware_fault` con componente dañado + diagnóstico verificado (`>= 15` caracteres), anulación automática de pre-autorización a `$0` en Stripe/PayPal (`payment_status = 'voided'`, `resolution_outcome = 'hardware_fault'`), cancelación a `$0` de `technician_payouts` pendientes y generación de **Informe Oficial de Diagnóstico de Hardware** imprimible/descargable en `/sesion/:code`.
- **[Escenario 6] Checklist Obligatorio de 4 Puntos e Informe Técnico Estandarizado (`src/utils/ticketLogic.ts`, `src/services/aiService.ts`, `TicketsInboxView.tsx`):**
  - Checklist interactivo obligatorio (`backup_precaution`, `root_cause_identified`, `actions_executed`, `client_functional_validation`) que bloquea el cierre del ticket hasta completarse al 100 % y plantilla estandarizada (`buildStandardizedTechnicalReport`, manual y vía IA) con tiempo de respuesta SLA, duración de sesión, causa raíz, acciones y recomendaciones preventivas.
- **[Escenarios 7, 8 y 9] Plan B sin Instalación + Pausa por Interrupción de Red o Energía (`server.ts`, `ConnectionRoom.tsx`, `TicketsInboxView.tsx`):**
  - Guía colapsable de SmartScreen en 2 pasos, bloque desplegable **Plan B sin instalación** (Windows Asistencia Rápida `Ctrl+Win+Q` / macOS Compartir Pantalla) y banner offline (`navigator.onLine`) en `/sesion/:code`.
  - Endpoint `POST /api/tickets/:id/pause` (`action: 'pause' | 'resume'`) con estado `paused_connection_lost`, congelación de SLA y `auto_capture_at = null`, y ventana de reconexión de 24 h sin doble cobro con enlace copiable `/sesion/:code`.

### Verificación técnica (TDD + Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **56/56 pruebas aprobadas** (`fail 0`, incluyendo 3 nuevas pruebas unitarias de Escenarios 1, 5, 6 y 9 y 1 prueba HTTP integral de contingencias Bloque A).
- `npm run build` (`vite build`): **0 errores** · chunk principal `436.27 kB` (`gzip: 102.77 kB`, `< 500 kB`), `ConnectionRoom` (`277.10 kB`), `TechPortalView` (`315.50 kB`) y `AdminPanelView` (`129.66 kB`) en `React.lazy`.
- `npm run factory:gate`: exit `0` sin errores.

---

## [2026-11-28] · v3.9 Remediación P0 + P1: Modelo Único CSAT/Disputas y Reasignación/Escalamiento con Notas de Traspaso
### Cambios implementados (TDD Red → Green · 0 errores)
- **[P0] Consolidación de Modelo Único de CSAT y Disputas (`supabase/schema.sql`, `server.ts`, `src/utils/ticketLogic.ts`, `src/types/support.ts`, `src/services/supportAdapter.ts`):**
  - Unificada toda la lectura y escritura sobre `client_rating`, `client_feedback`, `dispute_reason` y `disputed_at` en `public.tickets` (DDL base, bloque idempotente `ALTER TABLE` y `GRANT SELECT` a `authenticated` sin `client_session_token`).
  - Añadido `normalizeCsatSubmission` en `src/utils/ticketLogic.ts` y cableado en `POST /api/tickets/:id/csat` para aceptar tanto `rating`/`comment` como alias heredados (`csat_rating`/`csat_comment`), persistiendo siempre en las columnas unificadas.
  - Eliminadas las referencias huérfanas a `csat_rating`/`csat_comment` en `src/services/supportAdapter.ts` y `server.ts`, garantizando paridad 100 % con `POST /api/payments/capture`, `ConnectionRoom.tsx`, `WorkforceDispatchView.tsx` y `TicketsInboxView.tsx`.
- **[P1] Reasignación y Escalamiento con Notas de Traspaso (`server.ts`, `supabase/schema.sql`, `src/components/dashboard/TicketReassignModal.tsx`, `TicketsInboxView.tsx`, `WorkforceDispatchView.tsx`, `TechPortalView.tsx`, `src/App.tsx`):**
  - Actualizado `POST /api/admin/tickets/:id/reassign` (y replicada la RPC `admin_reassign_ticket` en `supabase/schema.sql`) con validación de notas obligatorias de traspaso (`>= 15` caracteres vía `validateHandoverNotes`), RBAC (`owner`, `admin`, `supervisor` o técnico asignado vía `canReassignOrEscalateTicket`), verificación de organización, nota interna `'system'` en `ticket_messages` y regla de caja estricta (nunca modifica `payment_status` ni duplica `technician_payouts`).
  - Integrado el botón **"Reasignar / Escalar"** y el modal compacto `<TicketReassignModal />` en `TicketsInboxView.tsx` y `WorkforceDispatchView.tsx` con envío de JWT Supabase, confirmación tipo *toast* y fallback local limpio.

### Verificación técnica (TDD + Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **52/52 pruebas aprobadas** (`fail 0`, incluyendo pruebas unitarias de normalización CSAT/disputas, validación de handover/RBAC y prueba HTTP end-to-end de `/api/admin/tickets/:id/reassign`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `~412 kB` (`< 500 kB`), `TechPortalView` (`285 kB`) y `AdminPanelView` (`127 kB`) aislados en `React.lazy`.
- `npm run factory:gate`: exit `0` sin errores.

---

## [2026-11-28] · v3.8 Renombrado Global `/red-especialistas` y Formulario Compacto de Identidad & KYC (con Selfie) en 1 Pantalla
### Cambios implementados (4 bloques · 0 ocurrencias visibles de "postular" / "postulante")
- **Renombrado Técnico Global (`src/App.tsx`, `src/utils/ticketLogic.ts`, `src/components/Footer.tsx`, `src/components/LegalDocsModal.tsx`, `src/utils/rbac.ts`, `src/server/gmailService.ts`, `server.ts`, `WorkforceDispatchView.tsx`):**
  - Renombrada la ruta principal `/postular` a **`/red-especialistas`** con redirección silenciosa (`history.replaceState`) desde `/postular` y `/trabaja-con-nosotros` → `/red-especialistas`.
  - Sustituida toda etiqueta visible, correo transaccional, permiso RBAC y mensaje de servidor de `"postular"` / `"postulación"` / `"postulante"` por **`Incorporación Técnica`**, **`Red de Especialistas`**, **`Perfil del Especialista`** y **`Solicitudes de Ingreso`**.
- **Paso 2 Compacto de Identidad y KYC en 1 Pantalla (`src/components/TechnicianApplyView.tsx`, `src/utils/kycValidation.ts`):**
  - Rediseñado en rejilla de 3 columnas en escritorio (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3`, `p-4 sm:p-5`) donde todos los campos y botones inferiores caben en un solo viewport Desktop (`1280×800` → `ctaBottom: 717 px <= 800 px`; `1440×900` → `ctaBottom: 747 px <= 900 px`).
  - Integrados: teléfono/WhatsApp con prefijo automático según país, selector de país (LATAM, EE. UU., España) sincronizado con zona horaria IANA, bloqueo inmediato `+18`, tipo y número de documento (`Cédula / DNI` o `Pasaporte`), disponibilidad (`Parcial`/`Amplia`) + idiomas (`ES`/`EN`), píldoras compactas de especialidades y bloque KYC en línea de 3 tarjetas (Documento de identidad `*`, Selfie sosteniendo documento `*` y hasta 2 Certificaciones opcionales) con nota de privacidad LOPDP/GDPR.
- **Persistencia Segura y Revisión KYC en Operaciones (`src/types/support.ts`, `src/services/supportAdapter.ts`, `supabase/schema.sql`, `server.ts`, `src/components/dashboard/TechnicianApplicationsPanel.tsx`):**
  - Añadidas columnas `phone`, `timezone`, `document_type`, `document_number`, `id_document_ref`, `kyc_selfie_ref`, `certification_files` y `languages`, bucket privado `kyc-documents` (`public = false`, límite 4 MB, RLS solo `is_org_admin`) y helper `uploadKycDocumentToStorage` (solo metadatos en estado local, cero binarios en `localStorage`).
  - Actualizado el panel **Solicitudes de Ingreso (`/red-especialistas`)** en `WorkforceDispatchView.tsx` para mostrar expediente completo de identidad, estado de documento + selfie KYC y certificaciones adjuntas antes de aprobar.

### Verificación técnica (Quality Gates + Playwright)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **49/49 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `418.98 kB` (`gzip: 98.08 kB`, `< 500 kB`).
- `npm run factory:gate`: completado sin errores.
- Playwright (`1280×800`, `1440×900`, Lenovo Tab P12 `800×1280`, Motorola Signature `390×844`): redirección silenciosa `/postular` → `/red-especialistas`, `0` ocurrencias visibles de `"postul"`, Paso 2 visible al 100 % en 1 pantalla sin scroll (`717 px <= 800 px`), sincronización país→prefijo/zona horaria (`México → +52 / America/Mexico_City`), bloqueo inmediato `<18`, **`0 px` overflow horizontal** y **0 errores de consola**.

---

## [2026-11-28] · v3.7 Selector de Tema Claro/Oscuro en Header y Paleta Nocturna Complementaria (`#0B1528`)
### Cambios implementados
- **Estado y Persistencia de Tema (`src/context/ThemeContext.tsx`, `src/main.tsx`, `index.html`):**
  - Creado `ThemeProvider` y hook `useTheme()` con persistencia en `localStorage` (`rs365_theme_pref_v1`), sincronización entre pestañas (`storage` event), `html.dark`, `data-theme`, `color-scheme` y actualización dinámica de `<meta name="theme-color">`.
  - Añadido script inline pre-pintado en `index.html` para aplicar `html.dark` antes del primer renderizado y evitar parpadeo (*FOUC*) al recargar.
- **Selector de Tema en Header (`src/components/Header.tsx`):**
  - Integrado botón accesible con íconos `Moon`/`Sun` (`data-testid="header-theme-toggle"`, `aria-pressed`) junto al selector de país en la barra superior y control de apariencia completo (`data-testid="mobile-theme-toggle"`) en el cajón móvil.
- **Paleta Nocturna Complementaria basada en `#0B1528` (`src/index.css`, `src/components/LandingSections.tsx`, `src/components/ScrollProgressRail.tsx`, `src/components/StickySectionNav.tsx`):**
  - Habilitado `@custom-variant dark (&:where(.dark, .dark *));` en Tailwind v4 con jerarquía cromática nocturna (`#060D1A` lienzo profundo, `#081121` bandas alternas, `#0B1528` tarjetas principales, `#0F1D36`/`#142544` controles elevados, bordes `#1E3356`/`#2C4775`, tipografía `#F1F5F9`/`#CBD5E1`/`#A8B8D0` con contraste WCAG AA ≥ 4.5:1 y acentos `#60A5FA`/`#34D399`).
  - Protegidos los badges de logotipos de pasarelas de pago (`.payment-brand-badge`) para mantener su contraste original en modo oscuro y preservado el modo claro intacto.

### Verificación técnica (Quality Gates + Playwright)
- `npm test`: **48/48 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `412.72 kB` (`gzip: 96.03 kB`, `< 500 kB`).
- Playwright (`1440×900`, Lenovo Tab P12 `1280×800` / `800×1280`, Motorola Signature `390×844`): alternancia claro/oscuro desde Header y menú móvil, persistencia tras recarga (`localStorage`), paleta nocturna (`rgb(8, 17, 33)` / `rgb(11, 21, 40)` / `#F1F5F9` / `#FBBF24`), **`0 px` overflow horizontal** y **0 errores de consola**.

---

## [2026-11-28] · v3.6 Animaciones Bidireccionales de Scroll y Riel Vertical de Progreso GPU (`ScrollProgressRail`)
### Cambios implementados (Portal Público de Clientes exclusivamente)
- **Animaciones Bidireccionales (`src/hooks/useScrollReveal.ts`, `src/index.css`):**
  - Actualizado `useScrollReveal` con valor por defecto `once: false`, `threshold: 0.08` y `rootMargin: '-40px 0px -40px 0px'` para evitar *flicker* en bordes: activa `.is-visible` al entrar y la remueve al salir completamente del viewport para re-animar suavemente al regresar desde arriba o abajo.
  - Reiniciado `transition-delay: 0ms` en `.reveal-up:not(.is-visible)` y mantenido el fallback permanente visible bajo `@media (prefers-reduced-motion: reduce)`.
- **Línea Vertical de Seguimiento GPU (`src/components/ScrollProgressRail.tsx`):**
  - Creado riel vertical acelerado por GPU (`passive: true` + `requestAnimationFrame`) que actualiza `transform: scaleY(progress)` (`transform-origin: top`) sobre pista base `w-[2px]` (`#CBD5E1`/`#E2E8F0`), línea degradada `from-[#2563EB] via-[#1D4ED8] to-[#10B981]` y punta luminosa pulsante de `8px` que avanza y retrocede en tiempo real con el scroll.
  - En Desktop y Tablet (`>= 768px`) incluye nodos interactivos alineados al riel (`Inicio`, `Diagnóstico`, `Cómo funciona`, `Soluciones`, `Planes`, `FAQ`) que se iluminan al alcanzarse, se apagan al retroceder y permiten navegación suave por clic. En móvil (`< 768px`) muestra riel ultra-fino pegado a `left-1.5` sin nodos de texto (`0 px` overflow).
- **Integración Aislada (`src/App.tsx`):**
  - Montado `<ScrollProgressRail />` únicamente dentro de la vista pública Landing (`/`, `/portal`), confirmado ausente en `/dashboard`, `/admin`, `/sesion/:code` y `/postular`.

### Verificación técnica (Quality Gates + Playwright)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **48/48 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `408.27 kB` (`gzip: 94.92 kB`, `< 500 kB`).
- `npm run factory:gate`: clasificación determinista evaluada sin tocar rutas, tarifas, pagos ni paneles privados.
- Playwright (`1440×900`, Lenovo Tab P12 `1280×800` / `800×1280`, Motorola Signature `390×844`): **`0 px` overflow horizontal**, bidireccionalidad de `.reveal-up` y `scaleY` (`0 → 0.99 → 0`) verificadas, nodos `1 → 6 → 1` y aislamiento de rutas confirmado.

---

## [2026-11-28] · v3.5 Interacciones y Animaciones Editoriales de Alta Conversión en Portal de Clientes
### Cambios implementados (5 bloques · Sin librerías externas de animación)
- **Motor Ligero de Scroll-Reveal y Micro-Animaciones (`src/hooks/useScrollReveal.ts`, `src/index.css`, `src/components/ScrollReveal.tsx`):**
  - Creado hook `useScrollReveal(options)` con `IntersectionObserver` (`threshold: 0.12`, `rootMargin: '0px 0px -40px 0px'`, `once: true`) y fallback inmediato cuando `prefers-reduced-motion: reduce` está activo o el nodo ya se encuentra en el viewport inicial.
  - Definidas utilidades CSS con curva `cubic-bezier(0.16, 1, 0.3, 1)`: `.reveal-up` (`500ms`), escalonamiento `.stagger-1`–`.stagger-4` (`65ms`–`260ms`), `.cta-arrow-shift` (`translateX(4px)` en `200ms`), `.accordion-panel` (`grid-template-rows: 0fr → 1fr` en `280ms`), `.wizard-stage-enter` (`260ms`) y `.assistant-focus-ring` (`900ms`).
  - Eliminados/desactivados loops continuos pesados (`blur-xl` + `animate-perspective-shadow`, `animate-card-sheen`, órbitas y flotaciones perpetuas en viewports táctiles `<= 1023px`) para garantizar 60 fps en Lenovo Tab P12 y Motorola Signature.
- **Hero Limpio y Navegación Anclada Suave (`src/components/HeroSection.tsx`, `src/App.tsx`):**
  - Entrada escalonada `.stagger-1`–`.stagger-4` en ceja, titular, subtítulo, tarjeta demo interactiva, carrusel, CTAs y accesos rápidos diarios táctiles (`active:scale-[0.98]`, `hover:border-[#2563EB]`).
  - `.cta-arrow-shift` en CTA primario (`Iniciar diagnóstico →`) con desplazamiento suave a `#diagnostico` y pulso de foco `.assistant-focus-ring` en `diagnostic-assistant-card`. Eliminado doble envoltorio `duration-1000` en `src/App.tsx`.
- **Transiciones Inline en el Asistente (`src/components/DiagnosticWizard.tsx`, `src/App.tsx`):**
  - Transiciones `260ms` `.wizard-stage-enter` al alternar pasos del triaje, mostrar respuesta `ai-receptionist-result` y abrir selector de tarifas.
  - Confirmación inline animada (`¡Listo! Ticket RS-XXXX creado — Abriendo tu Sala de Conexión...`) con check esmeralda `.animate-scale-up-check` y botón de respaldo `"Abrir sala ahora"` antes de navegar a `/sesion/:code`.
- **Rejillas Escalonadas, Bloque de Confianza y Acordeón FAQ (`src/components/LandingSections.tsx`, `src/components/FaqSection.tsx`):**
  - `useScrollReveal` + `.stagger-1`–`.stagger-4` en *Cómo funciona*, *garantías operativas*, *soluciones técnicas* y *tarjetas de precios* (con transición suave al alternar *Clientes Finales* vs *Empresas SaaS* y filtros de categoría).
  - Bloque *"Tu equipo. Tus decisiones."* con reveal limpio y micro-checks `#10B981` escalonados.
  - `FaqSection.tsx` migrado a `.accordion-panel` (`grid-template-rows: 0fr → 1fr`) cubriendo pre-autorización *"si no se resuelve, no pagas"*, privacidad sin contraseñas por chat, conexión rápida con RustDesk y cancelación en 1 clic, con navegación completa por teclado (`aria-expanded`, `aria-controls`, `role="region"`).

### Verificación técnica (Quality Gates + Revisores UI/UX)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **48/48 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `dist/assets/index-*.js` = **`401.78 kB`** (`gzip: 93.36 kB`, `< 500 kB`).
- `npm run factory:gate`: clasificación determinista **MEDIO** (sin tocar rutas, tarifas, `+18`, pasarelas, `server.ts` ni `supabase/schema.sql`).
- Playwright (`1440×900`, Lenovo Tab P12 `1280×800` / `800×1280`, Motorola Signature `390×844`): **`0 px` overflow horizontal**, `44/44` reveals visibles al hacer scroll, foco Hero→`#diagnostico` y acordeón FAQ verificados, **`0` errores de consola**.

---

## [2026-11-27] · v3.4 Misión Software Factory Autónoma — Guías Interactivas Contextuales por Rol, Animaciones y Quality Gates Completos
### Cambios implementados
- **Guías Interactivas Contextuales (`src/components/ContextualQuickGuide.tsx`, `HeroSection.tsx`, `DashboardOverview.tsx`, `AdminPanelView.tsx`):**
  - Implementado componente reutilizable `ContextualQuickGuide` que provee un recorrido rápido interactivo de 3 pasos específico para cada rol (`client`, `technician`, `admin`), totalmente descartable (`dismissible`) con persistencia en `localStorage`.
  - Integrado en la página principal (`/` / Hero para Clientes), en el Centro de Operaciones (`/dashboard` para Especialistas) y en el Panel Ejecutivo (`/admin` para Propietarios/Admins).
- **Consolidación y Auditoría Autónoma Completa:**
  - Verificación exhaustiva de flujos autónomos de extremo a extremo para los 3 actores sin fricción ni callejones sin salida.
  - Respeto estricto de preferencias de accesibilidad (`prefers-reduced-motion`) y optimización de paquetes para mantener el chunk principal por debajo de 500 kB.

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **48/48 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `399.23 kB` (`< 500 kB`).
- `npm run factory:gate`: clasificación determinista **ALTO** confirmada.

---

## [2026-11-27] · v3.3 Panel Ejecutivo Aislado (`/admin`) — Finanzas, Planes CRUD, Comisiones por Rol, Analítica GDPR y Telemetría en Vivo (`ADR-07`)
### Cambios implementados
- **Enrutado Aislado con `React.lazy()` y Guardia RBAC Fail-Closed (`src/App.tsx`, `src/utils/ticketLogic.ts`, `src/utils/adminLogic.ts`, `src/components/admin/AdminPanelView.tsx`, `Header.tsx`, `DashboardSidebar.tsx`, `TechPortalView.tsx`):**
  - Creada ruta `/admin` empaquetada en chunk diferido (`AdminPanelView-*.js`), manteniendo el chunk principal en `399.27 kB` (`< 500 kB`).
  - Guardia RBAC estricta (`canAccessAdminPanel`): solo permite acceso a usuarios autenticados activos con rol `'owner'` o `'admin'`; bloquea `'technician'`, `'supervisor'`, `'client'`, suspendidos y anónimos mostrando una pantalla limpia de acceso restringido.
  - Enlaces discretos **"Panel Ejecutivo"** en `Header.tsx` y **"Panel Ejecutivo (/admin)"** en `DashboardSidebar.tsx` visibles únicamente para `owner`/`admin`.
- **5 Módulos Ejecutivos (`src/components/admin/`):**
  - `AdminFinanceTab.tsx`: KPIs financieros reales (Pagado, Pre-autorizado, Comisiones pasarela, Utilidad neta, Cuentas por pagar 48 h vs. Listo), Disponibilidad de fuerza técnica, Sesiones activas, Historial de pagos filtrable y Liquidación por lotes (`paid_out`) con registro en `audit_logs`.
  - `AdminPlansTab.tsx`: CRUD completo de `service_plans` (crear, editar, duplicar, activar/desactivar, eliminar con confirmación inline sin `window.alert`/`window.confirm`), tramos de volumen (`tier_min_volume`–`tier_max_volume`) y simulador en vivo de precio y pasarela.
  - `AdminCommissionsAccessTab.tsx`: Matriz editable de `commission_rules` diferenciada por `member_type` (`internal`, `freelancer`, `network`) + volumen mensual sobre neto, Simulador de Reparto Neto en vivo y gestión RBAC integrada con invitaciones de 72 h (`createDirectTeamInvite`) y protección anti-degradación de `owner`.
  - `AdminAnalyticsTab.tsx` + `src/utils/analyticsTracker.ts`: Tracking de interacción estrictamente condicionado a `rs365_cookie_consent`, instrumentado en Hero, `DiagnosticWizard`, selección de planes y `ConnectionRoom`, con KPIs, reparto por dispositivo, Top Elementos Clicados y Embudo de Conversión de 5 etapas.
  - `AdminTelemetryTab.tsx` + `GET /api/admin/telemetry` en `server.ts`: Endpoint protegido (`requireOperatorAuth` + `requireAdminOrOwnerRole`) con métricas Node.js OS (`node:os`), buffer circular de latencia/errores HTTP y ping con conteos exactos a Supabase, polling configurable (`5s`/`15s`/`Pausado`) y gráfico SVG ligero de 20 muestras.
- **SQL Idempotente, TDD y Risk Gate (`supabase/schema.sql`, `src/utils/adminLogic.test.ts`, `src/server/server.test.ts`, `scripts/factory-risk-gate.mjs`):**
  - Añadidas tablas idempotentes `public.service_plans`, `public.commission_rules` y `public.behavioral_events` con UUID v4 y políticas RLS estrictas en `supabase/schema.sql` (Sección 18).
  - Clasificado `src/utils/adminLogic.ts` como riesgo **ALTO** en `scripts/factory-risk-gate.mjs`.
  - Ciclo TDD estricto (*Rojo → Verde*): 4 pruebas unitarias en `src/utils/adminLogic.test.ts` + prueba HTTP RBAC de `GET /api/admin/telemetry` en `src/server/server.test.ts`.

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **48/48 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores** · chunk principal `399.27 kB` (`< 500 kB`) · chunk lazy `AdminPanelView` `129.40 kB`.
- `npm run factory:gate`: clasificación determinista **ALTO** confirmada (`src/utils/adminLogic.ts`, `server.ts`, `supabase/schema.sql`).
- Playwright (`1440×900`, `1280×800`, `390×844`): `0 px` overflow horizontal, ocultamiento RBAC verificado y `0` errores de consola.

---

## [2026-11-27] · v3.2 Cierre de Checklist (`SI-04`) y Precios Automáticos en Moneda Local por Área Geográfica
### Cambios implementados
- **Checklist y Gobernanza V3 (`.agent/rules/00-factory-standards.md`, `.agent/skills/security-reviewer/SKILL.md`, `docs/egm/04_FACTORY_METRICS.md`):**
  - Promovida la regla de automejora **`SI-04`** (paridad obligatoria entre `supabase/schema.sql` y las migraciones en `supabase/migrations/` en cada cambio SQL, validando `REVOKE SELECT` + `GRANT SELECT (cols)` sin `client_session_token` y cálculo `+18` en `handle_new_user()`).
  - Registrada aprobación de Puerta 2 sobre los parches `v3.1` (`supabase/schema.sql` listo para ejecución idempotente en Supabase SQL Editor).
- **Motor de Moneda Local Geográfica (`src/utils/currency.ts`, `src/context/CurrencyContext.tsx`, `server.ts`, `src/main.tsx`):**
  - Añadido soporte automático para **16 divisas** (`USD`, `EUR`, `MXN`, `COP`, `PEN`, `CLP`, `ARS`, `BRL`, `CRC`, `DOP`, `GTQ`, `UYU`, `BOB`, `PYG`, `CAD`, `GBP`) mediante detección escalonada: cabeceras geo-IP de CDN/proxy (`cf-ipcountry`, `x-vercel-ip-country`, `x-appengine-country`, `x-country-code`, `x-geo-country`) → `Accept-Language` → zona horaria IANA y `navigator.language` en navegador.
  - Creado endpoint público `GET /api/public/geo-currency` en `server.ts` con actualización de tipos de cambio vía `open.er-api.com` (caché 12 h, timeout 1.8 s y tasas de respaldo seguras).
  - Preservada intacta la **facturación oficial en USD** en servidor (`$15/$29/$39`, Pyme `$39/$79`, `ADR-02`/`ADR-06`), mostrando siempre la equivalencia transparente (`≈ $15 USD · tarifa oficial`).
- **Superficies Localizadas y Selector Accesible (`Header.tsx`, `HeroSection.tsx`, `LandingSections.tsx`, `DiagnosticWizard.tsx`, `ConnectionRoom.tsx`):**
  - Integrado selector de moneda en `Header.tsx` (escritorio y cajón móvil) y barra de precios en `LandingSections.tsx` con persistencia en `localStorage` (`rs365_currency_pref_v1`).
  - Localizadas tarifas en Hero, tarjetas Puntual/Pyme/SaaS, `DiagnosticWizard` y resumen de checkout en `ConnectionRoom` (p. ej. `$53.600 COP`, `$139.400 COP / mes` sin prefijos duplicados).
  - Verificación visual real en Playwright (`1440×900` y `390×844`): `0 px` overflow horizontal y `0` errores de consola.

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **42/42 pruebas aprobadas** (`fail 0`, incluyendo pruebas unitarias de `src/utils/currency.ts` y pruebas HTTP de `/api/public/geo-currency`).
- `npm run build` (`vite build`): **0 errores, 0 advertencias** · chunk principal `< 500 kB`.

---

## [2026-11-27] · v3.1 Auditoría Integral de Plataforma (Orquestación Factory Engineering V3)
### Diagnóstico y remediaciones TDD aplicadas (Ciclo 1 → Ciclo 2: 4/4 PASS)
- **Seguridad SQL y Paridad RLS (`supabase/schema.sql` · `SEC-01`):** Sincronizado el esquema maestro de forma 100 % no destructiva e idempotente con `20261124000000_launch_hardening_and_parity.sql`:
  - `claim_ticket_atomically` filtra `anonymized_at is null` y retorna `to_jsonb(v_ticket) - 'client_session_token'`.
  - Sustituido `grant select on public.tickets to authenticated` amplio por `revoke select` + `grant select (...)` por columna excluyendo `client_session_token` e incluyendo todas las columnas de `ADR-06` y NDA (`client_nda_version`, `client_nda_accepted_at` añadidas con `add column if not exists`).
  - `handle_new_user()` calcula `is_adult_verified` estrictamente en SQL a partir de `birth_date <= (current_date - interval '18 years')::date` en lugar de confiar en metadatos del cliente.
  - `update_ticket_as_staff` purga automáticamente `rustdesk_id = null` al resolver tickets con agente temporal; eliminadas definiciones duplicadas de `is_org_member` e `is_org_admin`.
- **Seguridad de Pagos Authorize/Capture/Void e IA (`server.ts`, `src/server/server.test.ts` · `SEC-02a/b`):**
  - Ciclo TDD estricto (*Rojo → Verde*): añadida prueba HTTP real verificando rechazo `403` sin token, anti-spoofing de `monthlyResolvedCount`, idempotencia `alreadyCaptured`/`alreadyVoided` (`200`) y conflictos de estado (`409` al anular un ticket ya pagado o capturar uno anulado).
  - En `POST /api/payments/capture`, el conteo mensual resuelto del técnico se calcula exclusivamente en servidor (ignorando `req.body.monthlyResolvedCount`) y prevalecen `ticket.payment_authorization_id` y `ticket.payment_gateway` persistidos en servidor.
  - Delimitación `<user_input>...</user_input>` añadida en `/api/ai/report` y `/api/ai/assistant` en paridad con `/api/ai/receptionist`.
- **Calidad de Código, Risk Gate y Pulido UI (`scripts/factory-risk-gate.mjs`, `scripts/factory-risk-gate.test.mjs`, `TechnicianEarningsChart.tsx`, `supportAdapter.ts`, `src/index.css` · `CODE-01/02`):**
  - Añadido `src/utils/techEvaluation.ts` a la clasificación de riesgo **ALTO** en `factory-risk-gate.mjs` (TDD Rojo → Verde).
  - Eliminados los 2 usos de `any` explícito restantes (`0` coincidencias en `src/` y `server.ts`).
  - Añadida `.animate-scale-up-check` a `@media (prefers-reduced-motion: reduce)` en `src/index.css`.
  - Verificación multi-dispositivo real con Playwright (`1440×900`, Lenovo Tab P12 `1280×800` / `800×1280`, móvil `390×844`, `/sesion/RS-NOEXISTE` y `/postular`): `0 px` overflow horizontal, `0` errores de consola y `0` vulnerabilidades en `bun audit` (307 paquetes).

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **40/40 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores, 0 advertencias** · chunk principal `dist/assets/index-Cuh1CFid.js` = **`302.62 kB`** (`gzip: 68.86 kB`, `< 500 kB`).
- `npm run factory:gate`: **0 errores** (clasificación determinista ALTO verificada incluyendo `src/utils/techEvaluation.ts`).

---

## [2026-11-27] · v3.0 Upgrade Definitivo a Factory Engineering V3 (Infraestructura de Fábrica)
### Cambios implementados (6 bloques · Sin modificar UI ni lógica de negocio de RS365)
- **Bloque 1 · Enrutamiento de Modelos y Experimentos (`.agent/rules/02-model-routing.md`):** Definida matriz de asignación entre modelos rápidos/económicos (copy, CSS, refactor menor, `code-reviewer`) y modelos de alto razonamiento (arquitectura, SQL/RLS, `server.ts` pagos, `security-reviewer` con modelo distinto al Builder y `factory-approver`), más regla de experimentación controlada de 1 sola variable por experimento comparando coste vs. calidad.
- **Bloque 2 · Regla TDD Obligatoria para el Builder (`.agent/workflows/tdd-builder.md`):** Establecido ciclo estricto *Rojo → Confirmar fallo con `npm test` → Verde* antes de tocar lógica financiera (`src/utils/ticketLogic.ts`), evaluación (`src/utils/techEvaluation.ts`), endpoints críticos (`server.ts`) o scripts deterministas, con lista anti-tautologías.
- **Bloque 3 · 4 Subagentes Revisores Independientes con Contexto Limpio (`.agent/skills/`):** Creadas 4 skills aisladas sin historial del Builder, con dictamen `PASS/FAIL`, puntaje `1–5` y prohibiciones explícitas:
  - `.agent/skills/security-reviewer/SKILL.md` (RLS, SQL, tokens criptográficos, bloqueo +18, secretos y capture/void de pagos; modelo distinto al Builder).
  - `.agent/skills/ux-reviewer/SKILL.md` (flujos de usuario, fricción, cantidad de pasos y coherencia con perfiles de `00_ELEPHANT_MEMORY.md`).
  - `.agent/skills/ui-reviewer/SKILL.md` (auditoría visual desktop, Lenovo Tab P12 y móvil; contraste WCAG AA, `0 px` overflow y paleta azul marino/eléctrico).
  - `.agent/skills/code-reviewer/SKILL.md` (limpieza, tipado estricto, ausencia de dead code, pruebas no redundantes/tautológicas y respeto a ADRs).
- **Bloque 4 · Orquestador Approver (`.agent/skills/factory-approver/SKILL.md`):** Consolida los 4 dictámenes (`security`, `ux`, `ui`, `code`); si alguno es `FAIL`, devuelve lista accionable al Builder (máx. 3 ciclos); solo entrega al Gatekeeper de Riesgo cuando los 4 están en `PASS`.
- **Bloque 5 · Hook Determinista de Riesgo (`scripts/factory-risk-gate.mjs`, `scripts/factory-risk-gate.test.mjs`, `package.json`):** Script Node.js puro (sin IA) expuesto como `npm run factory:gate` que inspecciona el diff de Git y clasifica riesgo **ALTO** (bloquea auto-merge y exige Puertas Humanas 1 y 2 para `supabase/schema.sql`, `server.ts`, `AuthModal.tsx`, `ticketLogic.ts`, `.env*`), **MEDIO** (`src/components/**`, `src/services/**`) y **BAJO** (`docs/**`, copy/estilos menores), acompañado de 4 pruebas unitarias.
- **Bloque 6 · Métricas, Automejora y Protocolo Maestro (`docs/egm/04_FACTORY_METRICS.md`, `.agent/FACTORY_PROTOCOL.md`):** Creado tablero vivo de métricas por sesión y sección *"Patrones Recurrentes → Propuestas de Automejora"* (regla ≥2 incidencias → parche a `.agent/rules/`), e integrada la cadena completa V3 en `.agent/FACTORY_PROTOCOL.md` (`Entrada Unificada → Spec Writer → Builder TDD → 4 Revisores en Paralelo → Approver → Gatekeeper + factory:gate → Métricas/Automejora`).

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **39/39 pruebas aprobadas** (`fail 0`, incluyendo 4 pruebas deterministas de `factory-risk-gate.test.mjs`).
- `npm run build` (`vite build`): **0 errores, 0 advertencias** · chunk principal `dist/assets/index-xFSSmzAV.js` = **`302.58 kB`** (`gzip: 68.84 kB`, intacto).
- `npm run factory:gate`: **0 errores** (clasificación determinista ALTO / MEDIO / BAJO verificada).

---

## [2026-11-27] · v2.29 Seguridad de Cuenta, Gestión de Equipo/Roles e Invitación Directa de Especialistas
### Cambios implementados (4 bloques)
- **Bloque 1 · Cambio y Recuperación de Contraseña (`AnalyticsSecuritySettingsView.tsx`, `AuthModal.tsx`):** Añadida tarjeta **"Seguridad de mi cuenta"** en Configuración con campos `Nueva contraseña` (mín. 8 caracteres) y `Confirmar nueva contraseña` con botones de mostrar/ocultar, conectada a `supabase.auth.updateUser({ password })` con feedback claro y respaldo controlado en modo local. Alineado enlace **"¿Olvidaste tu contraseña?"** en `AuthModal.tsx` con `supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })`.
- **Bloque 2 · Gestión de Equipo y Roles (`AnalyticsSecuritySettingsView.tsx`, `src/utils/rbac.ts`, `src/types/support.ts`, `src/services/supportAdapter.ts`, `TechPortalView.tsx`, `App.tsx`):** Incorporado el rol `supervisor` en tipos, matriz RBAC y esquema SQL idempotente (`supabase/schema.sql`). Añadida sección **"Equipo y Roles"** en Configuración (visible solo para `owner` y `admin`) con listado de miembros (nombre, correo, rol y estado Activo/Suspendido), formulario exclusivo del `owner` para invitar `admin` o `supervisor` con enlace de 72 h y botón **"Copiar enlace"**, selector de rol y botón `Suspender / Reactivar` bloqueando estrictamente cualquier degradación o suspensión del `owner`.
- **Bloque 3 · Invitación Directa de Especialistas (`WorkforceDispatchView.tsx`):** Añadido botón **"Invitar Especialista Directo"** (visible para `owner`, `admin` y `supervisor`) con modal compacto de Nombre, Correo y multi-selección de especialidades aprobadas (`approved_specialties`), generando un enlace único `/registro-tecnico?token=...` válido por 72 h (sin pasar por `/postular`) con botón **"Copiar enlace"**.
- **Bloque 4 · Backend de Invitaciones, Registro Multi-Rol y Auditoría (`server.ts`, `technicianApplicationService.ts`, `TechnicianRegisterView.tsx`):** Creados `POST /api/team/invite` y `PATCH /api/team/members/:memberId` con tokens criptográficos de 256 bits almacenados como hash SHA-256, caducidad de 72 h, consumo atómico de un solo uso, validación estricta de RBAC/anti-bloqueo del `owner` y registro inmutable en `audit_logs`. Actualizado `/registro-tecnico?token=...` para activar cuentas `technician`, `admin` y `supervisor` mostrando claramente el rol asignado en la vista de bienvenida y CTA.

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **35/35 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores, 0 advertencias** · chunk principal `dist/assets/index-xFSSmzAV.js` = **`302.58 kB`** (`gzip: 68.84 kB`).

---

## [2026-11-27] · v2.28 Transición Framer-Motion en Botón de Resolución, Gráfico Recharts Bruto vs Neto, Timeline de Estados y Control de Rol en Header
### Cambios implementados
- **Transición Framer-Motion en Botón de Resolución (`ConnectionRoom.tsx`):** Añadida animación con `framer-motion` (`AnimatePresence`, resortes `stiffness`/`damping`) mostrando un checkmark verde expansivo sobre el botón *"Sí, mi incidencia quedó resuelta"* al hacer clic, antes de disparar el flujo de confirmación.
- **Gráfico de Barras Recharts (`TechnicianEarningsChart.tsx`):** Componente financiero con `recharts` integrado en `TechPortalView` y `WorkforceDispatchView` para visualizar ingresos brutos frente a netos con selector de rango de tiempo personalizable (*7 días, 30 días, 3 meses, histórico*).
- **Línea de Tiempo de Estados (`ConnectionTimeline.tsx`):** Componente visual en la sala de conexión que consume el historial de estados y timestamps del ticket (*creado → pre-autorizado → resuelto → pagado*), brindando total transparencia al usuario sobre la caja y garantía de 48 h.
- **Control de Acceso en Header (`Header.tsx`):** Botón *"Centro de Operaciones"* condicionado estrictamente al rol de operador (`owner`, `admin`, `supervisor`, `technician`), ocultándolo correctamente para usuarios con rol `client`.

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **34/34 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores, 0 advertencias**.

---

## [2026-11-27] · v2.27 Flujo Completo de Pre-Autorización (Authorize & Capture), Doble Confirmación 1–5★, Cálculo sobre Neto y Tesorería Semanal (`ADR-06`)
### Cambios implementados (6 bloques)
- **Bloque 1 · Decisión Arquitectónica (`docs/egm/01_DECISION_LOG.md`):** Registrado **`ADR-06`** definiendo el flujo oficial de operaciones y caja (pre-autorización antes de conectar, doble confirmación al cierre con ventana de 48 h y calificación 1–5★, captura real o anulación `$0` comisión, comisiones sobre ingreso neto tras pasarela y custodia 48 h + liquidación por lotes semanales).
- **Bloque 2 · Esquema SQL Idempotente y Tipos (`supabase/schema.sql`, `src/types/support.ts`):** Ampliados `tickets.status` (`pending_client_confirmation`, `refunded`) y `payment_status` (`authorized`, `voided`), añadidas columnas idempotentes en `public.tickets` (`payment_gateway`, `payment_authorization_id`, `auto_capture_at`, `client_confirmed_at`, `client_rating` 1–5, `client_feedback`, `resolution_outcome`) y `public.technician_payouts` (`payment_gateway`, `gateway_fee_usd`, `net_amount_usd`, `platform_net_usd`, `payout_batch_reference`, `paid_out_at`, estado `cancelled`), actualizando RPCs/políticas RLS.
- **Bloque 3 · Backend Authorize, Capture & Void (`server.ts`):** Configurada captura manual en Stripe (`capture_method: 'manual'`) y autorización en PayPal (`intent: 'AUTHORIZE'`), nuevos endpoints `POST /api/payments/capture` (token cliente con `timingSafeEqual` o Admin/Owner, cálculo neto y registro en `technician_payouts`) y `POST /api/payments/void` (Admin/Owner, liberación `$0` comisión y cancelación de liquidación).
- **Bloque 4 · Doble Confirmación y Evaluación 1–5★ (`src/components/ConnectionRoom.tsx`):** Tarjeta destacada al pasar a `pending_client_confirmation` con resumen técnico, aviso de auto-captura 48 h, selector accesible de 1 a 5 estrellas (`role="radiogroup"`) con nombre corto del técnico y etiquetas dinámicas (*Deficiente* a *Excelente*), comentario opcional de 300 caracteres, botón de confirmación/captura y botón de solicitud de revisión.
- **Bloque 5 · Motor Financiero sobre Neto, Controles Admin y Tesorería Semanal (`src/utils/ticketLogic.ts`, `src/utils/ticketLogic.test.ts`, `src/services/supportAdapter.ts`, `TicketsInboxView.tsx`, `WorkforceDispatchView.tsx`, `TechPortalView.tsx`, `App.tsx`):** `estimateGatewayFeeUsd` y `calculateNetTechnicianPayout` con invariante exacta de centavos (`technicianNetUsd + platformNetUsd === netAmountUsd`), recalculo real de calificación promedio del técnico, controles Admin de auto-captura/anulación con motivo (`software_unresolved`, `hardware_fault`, `client_absent`), panel **Mis Ganancias Netas** del técnico (En validación 48 h / Disponible semanal / Liquidado + desglose por ticket) y panel **Tesorería Semanal** del Admin separando *Pasivo a Técnicos* de *Margen de Plataforma* con liquidación por lotes (`paid_out`).
- **Bloque 6 · Coherencia Legal y Contractual (`src/components/LegalDocsModal.tsx`, `src/components/TechnicianApplyView.tsx`):** Alineada la Política de Reembolsos con la garantía *"Si no te lo resolvemos, no pagas"* (pre-autorización, ventana de 48 h y anulación `$0`), y actualizados el NDA Técnico (`NDA-TECH-v1.0-2026`) y `/postular` con comisión sobre neto tras pasarela, custodia 48 h, lotes semanales y modalidad de contratista independiente.

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **34/34 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores, 0 advertencias** · chunk principal `dist/assets/index-DVCnsoXk.js` = **`326.63 kB`** (`gzip: 76.80 kB`).

---

## [2026-11-27] · v2.26 Verificación y Blindaje Final del Core (Pre-Template · Estaciones 3 y 4)
### Auditoría y correcciones aplicadas (4 bloques)
- **Bloque 1 · Base de Datos y RLS (`supabase/schema.sql`) — Corregido:**
  - Confirmado `OK`: sin cláusulas `tg_op`/`return new` fuera de funciones `RETURNS trigger`, `audit_ticket_security_changes()` valida `if tg_op = 'INSERT'` antes de leer `OLD.*`, y todos los UUIDs semilla cumplen RFC 4122 v4.
  - Corregido: `tickets.client_session_token` alineado de `gen_random_bytes(24)` a `gen_random_bytes(32)` (64 hex); incorporadas en el esquema canónico las tablas operativas `public.payments` y `public.technician_payouts` con PKs UUID v4, `organization_id`, `enable row level security`, `revoke all` y políticas RLS estrictas.
- **Bloque 2 · Tokens Criptográficos y Privacidad de Sesión (`src/utils/ticketLogic.ts`, `src/App.tsx`, `src/services/supportAdapter.ts`) — OK:**
  - Verificado sin cambios necesarios: `createTicketFromDraft` usa `crypto.getRandomValues(new Uint8Array(32))` (64 hex) en runtime reservando `randomFn` solo para tests; `/sesion/:code` inexistente muestra acceso denegado sin exponer `tickets[0]`; `supportAdapter.ts` limpia `client_session_token` antes de persistir en `localStorage` y almacena `rs365_room_tokens_v1` únicamente en `sessionStorage`.
- **Bloque 3 · Seguridad de Endpoints en Servidor (`server.ts`) — Corregido:**
  - Confirmado `OK`: `crypto.timingSafeEqual` en `/api/payments/stripe/verify-session` y `/api/payments/paypal/capture-order`; validación de sesión/rol de operador en `/api/ai/report`, `/api/ai/assistant` y rutas admin de postulantes; `TRUST_PROXY` configurable; caché de 15 min + macOS `aarch64` en `/api/rustdesk/official-download`; `/api/health` mínimo (`{ ok: true }`).
  - Corregido: separación explícita **Android (`.apk`) vs iOS (App Store oficial)** en `/api/rustdesk/official-download` para `os=Mobile`, y aislamiento `systemInstruction` + delimitador `<user_input>...</user_input>` contra inyección de prompts en `/api/ai/receptionist`.
- **Bloque 4 · Rendimiento del Bundle y Assets (`src/services/frontendMonitoring.ts`, `src/components/HeroSection.tsx`, `public/`) — Corregido:**
  - Confirmado `OK`: vistas y modales pesados (`TechPortalView`, `ConnectionRoom`, `AuthModal`, `LegalDocsModal`, `TicketLookupModal`, `TechnicianApplyView`, `TechnicianRegisterView`) ya lazy-loaded con `React.lazy()` + `Suspense`.
  - Corregido: carga diferida dinámica de `@sentry/react` en `src/services/frontendMonitoring.ts` reduciendo el chunk inicial `index-*.js` de `610.19 kB` a **`316.35 kB`** (`gzip: 73.92 kB`, 0 advertencias `> 500 kB`); añadido `loading={index === 0 ? 'eager' : 'lazy'}` + `decoding="async"` en los slides de `HeroSection.tsx`; eliminadas 2 capturas huérfanas en `public/assets/aistudio/` conservando el activo OG activo.

### Verificación técnica (Quality Gates)
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **31/31 pruebas aprobadas** (`fail 0`).
- `npm run build` (`vite build`): **0 errores, 0 advertencias** · chunk principal `dist/assets/index-CiJ-ocnu.js` = **`316.35 kB`** (`gzip: 73.92 kB`).

---

## [2026-11-27] · v2.25 Instalación de Estructura Documental Software Factory (`.agent/rules/` y `.agent/FACTORY_PROTOCOL.md`)
### Cambios implementados
- **Separación de Estándares Universales vs Contexto del Proyecto (sin cambios en `src/`, `server.ts` ni `supabase/schema.sql`):**
  - **`.agent/rules/00-factory-standards.md`:** Creadas las reglas universales 100 % reutilizables de la Software Factory (stack de referencia React 19 + TS `strict` + Vite 8 + Tailwind v4 + Express + Supabase + Gemini `gemini-2.5-flash` + `Dockerfile` multi-etapa; arquitectura `src/core/` vs `src/modules/`, feature flags no destructivos, `React.lazy()`; seguridad UUID v4 RFC 4122, RLS Multi-Tenant, tokens criptográficos 32 bytes / 64 hex sin `Math.random()`, cero secretos en `VITE_*`, validación JWT/sesión en servidor y prohibición de fallback `items[0]`; UI/UX mobile-first, WCAG AA, +18, casillas legales desmarcadas, cookies, ARCO, etiquetado IA, PCI-DSS y Quality Gates).
  - **`.agent/FACTORY_PROTOCOL.md`:** Documentado el protocolo operativo repetible de **5 Estaciones** (EGM/ADR → Contratos/SQL/Flags/Tests → Construcción Modular + Skills + *Goldfish Reset* → Quality Gates + `qa-auditor` solo lectura → Despliegue `Dockerfile` con aprobación humana + *Backporting* a `saas-factory-starter`), incluyendo la **Plantilla de Arranque para Sesión Limpia (*Goldfish Reset*)** lista para copiar.
  - **`.agent/rules/01-project-context.md`:** Creado el contexto exclusivo de **Remote Support 365** (referencia EGM obligatoria, paleta corporativa `#0B192C`/`#0B1528`, `#2563EB`, `#10B981`, `#F8FAFC`, dispositivos Desktop / Lenovo Tab P12 / Motorola Signature, catálogo comercial separado Puntual `$15/$29/$39` + complementos `+$12`/`+$9`, Pyme `$39/$79`, SaaS `$29/$49/$79`, motor RustDesk vía `/api/rustdesk/official-download` en red pública oficial y pasarelas Google Pay, PayPal, Stripe y Tarjeta VISA/MC/AMEX sin "Link").

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm test`: **31/31 pruebas aprobadas**.
- `npm run build` (`vite build`): **0 errores**.

---

## [2026-11-25] · v2.24 Refinamiento Final UX/UI Móvil: Título en 2 Líneas, Subtítulo en 3 Líneas, Márgenes y Categorías en 2 Columnas (`HeroSection.tsx`)
### Cambios implementados
- **Optimización Móvil Avanzada (`src/components/HeroSection.tsx`):**
  - **Jerarquía y Espaciado General:** Título en 2 líneas exactas (`text-[36px]`) y subtítulo en 3 líneas limpias (`text-[14.5px]`) abarcando todo el ancho de la pantalla (`w-full max-w-none`). Margen vertical consistente entre secciones.
  - **Controles de Carrusel y CTAs:** Indicadores semitransparentes y botonera uniforme de acciones principales (`grid grid-cols-2`).
  - **Agrupación de Categorías:** Iconos de ayuda en cuadrícula simétrica de 2 columnas (`grid grid-cols-2 sm:grid-cols-3`) con botones en ancho completo (`w-full`) adaptados en 2 líneas sin desbordes.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.23 Cumplimiento Integral de Directrices UX/UI Móvil (`HeroSection.tsx`)
### Cambios implementados
- **Refinamiento UX/UI Móvil (`src/components/HeroSection.tsx`):**
  - **Jerarquía y Espaciado:** Añadido margen superior e inferior al minitítulo (`my-3 sm:my-4`) y espaciados de intersección consistentes entre bloques.
  - **Tipografía y Contenedor:** Aumentada la fuente del título principal a `text-[34px]` y del subtítulo a `text-sm`, optimizando el aprovechamiento del ancho de pantalla.
  - **Carrusel y CTAs:** Controles semitransparentes y botones de acción principais estandarizados en ancho uniforme (`grid grid-cols-2`).
  - **Agrupación de Categorías:** Iconos de ayuda distribuidos en una cuadrícula simétrica de 2 columnas (`grid grid-cols-2 sm:grid-cols-3`) con botones flexibles en ancho completo, asegurando que textos largos como *"Impresoras y Wi-Fi"* se adapten a dos líneas sin cortes.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.22 Ajuste Full-Width y Aumento de Fuente en Título y Subtítulo Móvil (`HeroSection.tsx`)
### Cambios implementados
- **Optimización Tipográfica y de Ancho (`src/components/HeroSection.tsx`):**
  - **Título Principal:** Aumentada la fuente a `text-[32px]` y ajustado con `w-full max-w-none` para ocupar el ancho total de la pantalla en 2 líneas.
  - **Subtítulo:** Aumentada la fuente a `text-sm` (~14px) con `w-full max-w-none` y `text-balance` para ajustarse y llenar perfectamente todo el ancho de la pantalla en exactamente **3 líneas**.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.21 Aumento de Tamaño de Fuente en Subtítulo Móvil (`HeroSection.tsx`)
### Cambios implementados
- **Optimización Tipográfica del Subtítulo (`src/components/HeroSection.tsx`):**
  - Aumentado el tamaño de fuente móvil a `text-[13.5px]` con `w-full max-w-none` y `text-balance` para que el texto se ajuste y llene perfectamente todo el ancho de la pantalla en exactamente **3 líneas** limpias.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.20 Ajuste Full-Width de Subtítulo en 3 Líneas (`HeroSection.tsx`)
### Cambios implementados
- **Optimización de Ancho Completo para Subtítulo Móvil (`src/components/HeroSection.tsx`):**
  - Configurado el subtítulo con `w-full max-w-none sm:max-w-xl` y `text-[12px] sm:text-lg` junto a `text-balance` para que ocupe de forma uniforme todo el ancho de la pantalla en exactamente **3 líneas** limpias sin desbordes.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.19 Optimización de Padding, Título en 2 Líneas y Subtítulo en 3 Líneas (`HeroSection.tsx`)
### Cambios implementados
- **Estructura y Tipografía Móvil (`src/components/HeroSection.tsx`):**
  - **Título Principal:** Ajustado para distribuirse exactamente en **2 líneas** limpias (`"Tu problema IT, un paso / más cerca de resolverse."`) adaptado al ancho de la pantalla.
  - **Subtítulo:** Configurado para ocupar exactamente **3 líneas** fluidas con espaciado optimizado (`text-[11px] sm:text-lg w-full leading-snug sm:leading-relaxed text-balance py-0.5`).
  - **Espaciado y Padding:** Reorganizados los márgenes y separaciones entre elementos para una experiencia visual móvil impecable.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.18 Optimización de Rendimiento y Desarrollo (`package.json`, `vite.config.ts`)
### Cambios implementados
- **Script de Limpieza (`package.json`):**
  - Actualizado el script `"clean"` para borrar de forma completa `dist`, `node_modules/.vite` y `server.js`.
- **Caché de Validaciones de Archivos (`vite.config.ts`):**
  - Añadida la configuración `server.fs.cachedChecks: true` para reducir el impacto de las validaciones de archivos en el sistema de ficheros durante el desarrollo local.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.17 Refinamiento de Subtítulo Móvil en Hero (`HeroSection.tsx`)
### Cambios implementados
- **Optimización de Subtítulo (`src/components/HeroSection.tsx`):**
  - Reducido ligeramente el tamaño de fuente en móvil (`text-[11px] sm:text-lg`) y ajustado el padding/ancho (`w-full py-0`) para garantizar que el texto se distribuya en máximo dos líneas limpias sin desbordar el contenedor ni generar saltos de línea irregulares, cubriendo todo el ancho de la pantalla con perfecta coherencia visual.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.16 Cumplimiento de Directrices de Diseño UX/UI Móvil (`HeroSection.tsx`)
### Cambios implementados
- **Ajustes de Interfaz Móvil (`src/components/HeroSection.tsx`):**
  - **Jerarquía y Espaciado:** Añadido margen superior e inferior al minitítulo (`my-2.5 sm:my-3`) para separarlo limpiamente del título principal.
  - **Ajuste de Texto:** Subtítulo optimizado con `text-balance` y espaciado vertical (`py-0.5`) para mostrarse en máximo dos líneas limpias sin palabras huérfanas.
  - **Elementos del Carrusel:** Flechas y paginación con fondo semitransparente (`bg-slate-900/35 backdrop-blur-md`).
  - **Alineación de Acciones Principales:** Botones de acción principales en cuadrícula uniforme de 2 columnas (`grid grid-cols-2`).
  - **Agrupación de Categorías / Contenedor:** Las 3 micro-garantías organizadas en una sola línea horizontal fluida (`flex flex-row items-center justify-between sm:justify-start gap-x-2 sm:gap-x-4`).

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.15 Optimización de SEO Técnico y Open Graph Avanzado (`index.html`)
### Cambios implementados
- **Metadatos y Estructura de Datos SEO en `index.html`:**
  - Añadidas dimensiones de imagen Open Graph (`og:image:width: 1200`, `og:image:height: 630`) y color de tema (`theme-color: #0B1528`).
  - Incorporados metadatos geográficos y de indexación avanzados (`geo.region`, `geo.placename`, `robots` con `max-image-preview:large`).
  - Actualizado el esquema JSON-LD a `ProfessionalService` con catálogo de ofertas detallado (`hasOfferCatalog` para Express $15, Optimización $29 y Avanzado $39) para optimizar la indexación en motores de búsqueda y redes sociales.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.14 Refinamiento Experto UX/UI Móvil: Text Balance en Subtítulo, Carrusel Semitransparente, CTAs Uniformes y Fila Horizontal Centrada con Envoltura de Texto (`HeroSection.tsx`)
### Cambios implementados
- **Jerarquía y Adaptación Móvil (`src/components/HeroSection.tsx`):**
  - **Subtítulo:** Añadido `text-balance` para garantizar distribución limpia en máximo dos líneas sin palabras huérfanas en dispositivos móviles.
  - **Carrusel:** Controles con fondo semitransparente optimizado (`bg-slate-900/35 backdrop-blur-md`).
  - **Botones de Acción:** Ancho estandarizado uniforme (`grid grid-cols-2`) centrado.
  - **Categorías / Accesos Directos:** Distribuidos en una fila horizontal centrada con envoltura de texto adaptativa (`flex flex-wrap items-center justify-center gap-2 w-full` con botones `whitespace-normal`), permitiendo que títulos largos como "Impresoras y Wi-Fi" se adapten sin desbordamientos y preservando la simetría visual.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.13 Refinamiento UX/UI Móvil: Desactivación de OS secundarios, Subtítulo en 2 líneas, Carrusel Semitransparente, CTAs Uniformes y Cuadrícula 2x3 de Shortcuts (`DiagnosticWizard.tsx`, `HeroSection.tsx`)
### Cambios implementados
- **Desactivación de OS Secundarios (`DiagnosticWizard.tsx`):**
  - Los botones de selección de sistema operativo **Mac**, **Linux** y **Mobile** se muestran desactivados con indicador visual `(Pronto)` y título `"Disponible próximamente"`, manteniendo exclusivamente **Windows** activo por defecto.
- **Optimizaciones de Diseño Móvil (`HeroSection.tsx`):**
  - **Subtítulo:** Ajustado el interlineado y tamaño para asegurar que fluya limpiamente en máximo dos líneas en pantallas móviles.
  - **Controles del Carrusel:** Flechas de navegación e indicadores de progreso actualizados con fondo semitransparente (`bg-slate-900/35 backdrop-blur-md`) para restar peso visual y destacar el contenido fotográfico.
  - **Acciones Principales:** Estandarizados los botones principales (`Iniciar diagnóstico` y `Así funciona`) en una cuadrícula de 2 columnas (`grid grid-cols-2`) de ancho uniforme y centrado.
  - **Accesos Directos ("Ayuda para tu día a día"):** Distribuidos en una cuadrícula de 3 columnas (`grid grid-cols-3`) formando dos filas horizontales centradas que ocupan todo el ancho de la pantalla.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.12 Optimización de Espaciado y Padding en Hero para Vista Móvil (`HeroSection.tsx`)
### Cambios implementados
- **Optimización de Altura y Espaciado en Móvil (`src/components/HeroSection.tsx`):**
  - Reducidos los paddings exteriores (`pt-4 pb-4` en lugar de `pt-6 pb-6`), gaps de grid y espaciados verticales en la versión móvil, además de ajustar la proporción del carrusel a `aspect-[16/10]` y compactar los botones y textos.
  - Esto garantiza que los botones de acción (`Iniciar diagnóstico`, `Así funciona`) y las micro-garantías ubicadas debajo del carrusel se muestren completos y visibles en la vista inicial de pantallas móviles y tabletas (`Lenovo Tab P12`), sin recortes ni desbordamientos verticales.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.11 Adición de Sección de Preguntas Frecuentes (FAQ) Estilo Acordeón (`FaqSection.tsx`)
### Cambios implementados
- **Componente FAQ Acordeón (`src/components/FaqSection.tsx`):**
  - Creada la sección interactiva de preguntas frecuentes con animación de apertura/cierre, flechas indicadoras, accesibilidad completa (`aria-expanded`) y diseño sobrio corporativo.
  - Integrada en la página principal (`src/App.tsx`) para resolver dudas comunes sobre seguridad, RustDesk, pagos, tarifas y garantías, reduciendo la fricción en la creación de tickets.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.10 Actualización de Título de Reclutamiento en Tarjeta de Pie de Página (`LandingSections.tsx`)
### Cambios implementados
- **Actualización de Título en Tarjeta de Reclutamiento:**
  - Cambiado a `"¿Eres especialista certificado en soporte TI? Colabora en nuestra red exclusiva bajo demanda"` para enfatizar el rigor de selección y certificación.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm run build` (`vite build`): **0 errores**.

---

## [2026-11-25] · v2.9 Integración de Monitoreo de Rendimiento y Errores Frontend (Sentry + Web Vitals)
### Cambios implementados
- **Módulo de Monitoreo Silencioso (`src/services/frontendMonitoring.ts`):**
  - Integrado `@sentry/react` junto con captura global de errores (`window.onerror`), promesas rechazadas (`unhandledrejection`), y Core Web Vitals (`LCP`, `CLS`, `TTFB`, `PageLoad` con `PerformanceObserver`) para el Portal de Clientes y el Centro de Operaciones.
  - Añadidos endpoints BFF en `server.ts` (`POST /api/monitoring/errors` y `POST /api/monitoring/performance`) para procesar y registrar telemetría de rendimiento y errores en tiempo real sin alterar la interfaz de usuario (cumpliendo la regla de interfaz limpia).
  - Inicializado automáticamente al arranque en `src/main.tsx`.

### Verificación técnica
- `npm test` (`31/31` pruebas aprobadas).
- `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-25] · v2.8 Actualización de Eyebrow y Subtítulo del Hero (`HeroSection.tsx`)
### Cambios implementados
- **Actualización de Copys en `src/components/HeroSection.tsx`:**
  - Eyebrow cambiado a `"Soporte remoto con IA + Especialistas"`.
  - Subtítulo cambiado a `"Cuéntanos qué ocurre. Nuestro asistente IA te guía gratis con pasos seguros; si necesitas conexión remota, un especialista certificado lo resuelve contigo."`.
  - Ningún otro componente, botón, estilo o carrusel fue modificado.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm run build` (`vite build`): **0 errores**.

---

## [2026-11-25] · v2.7 Reubicación de CTAs y Micro-Garantías del Hero debajo del Carrusel (`HeroSection.tsx`)
### Cambios implementados
- **Reubicación Quirúrgica en `src/components/HeroSection.tsx`:**
  - Movidos exclusivamente el bloque de botones de acción (`Iniciar diagnóstico →`, `Así funciona ↓`) y las micro-garantías (`Tú decides cada paso`, `Sin contraseñas por chat`, `Desde $15 USD`) desde debajo del párrafo descriptivo hacia directamente debajo del contenedor del carrusel de imágenes con espaciado superior `mt-6`.
  - Conservados intactos todos los estilos, clases CSS, iconos, animaciones, textos, handlers (`onClick`), carrusel, barra superior (`Header.tsx`) y resto de secciones.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**.
- `npm run build` (`vite build`): **0 errores**.
- Verificación visual en navegador real (Escritorio `1440x900`, Tablet Lenovo Tab P12 `1280x800` / `800x1280` y Móvil `390x844`): alineación limpia debajo del carrusel, `0` errores de consola y `0` desbordamiento horizontal.

---

## [2026-11-21] · v2.6 Remediación Fase 2: Rendimiento, Supabase Completo, Accesibilidad y Limpieza (`AUD-12`–`AUD-22`)
### Cambios implementados
- **Optimización de Peso, Imágenes y Code-Splitting (`src/App.tsx`, `vite.config.ts`, `src/components/HeroSection.tsx`, `src/components/DiagnosticWizard.tsx`):**
  - Purgados **20 archivos de imagen huérfanos** (~8.8 MB): 17 PNG sin referencia en `public/assets/aistudio/` (conservando `image_d9221c48.png`) y 3 JPG residuales en `src/assets/images/`.
  - Convertidos `TechPortalView`, `ConnectionRoom`, `LegalDocsModal` y `AuthModal` a `React.lazy` + `<Suspense>` (con montaje condicional de modales) y configurado `build.rolldownOptions.output.codeSplitting` en `vite.config.ts` (`react-vendor`, `supabase-vendor`, `lucide-vendor`), dejando el entry bundle inicial en **250.69 kB** (gzip 58.09 kB) y eliminando por completo las advertencias de chunks > 500 kB.
  - Añadidas dimensiones explícitas (`width`/`height`) en las imágenes del carrusel (`HeroSection.tsx`) con `loading="eager"` + `fetchPriority="high"` en el slide inicial y `loading="lazy"` en los slides 1–3, más `width={24} height={24} loading="lazy" decoding="async"` en el avatar miniatura de `DiagnosticWizard.tsx`.
- **Sincronización Completa con Supabase y Consumo Real de Créditos IA (`supabase/schema.sql`, `server.ts`, `src/services/supportAdapter.ts`, `src/services/aiService.ts`, `src/components/dashboard/AiWorkforceView.tsx`):**
  - Añadida la tabla `public.enterprise_leads` con RLS (inserción pública controlada y lectura exclusiva para operadores activos/admins), columnas `ticket_code`, `client_name`, `technician_name` en `public.remote_sessions`, y políticas RLS para sincronización de `client_devices`, `remote_sessions` y `audit_logs` por miembros activos.
  - Conectados a Supabase (con fallback transparente a `localStorage`) los ajustes de `organizations`, disponibilidad e invitaciones de `organization_members`, `client_devices`, `remote_sessions`, `ai_agents_config`, `audit_logs` y `enterprise_leads`, además de suscripción Realtime en `ai_agents_config` e hidratación completa al iniciar sesión.
  - Implementado el contador real `recordAiCreditsUsage()` en `server.ts` y `supportAdapter.incrementAiAgentCredits()` para incrementar `ai_agents_config.credits_used` y `organizations.ai_credits_used` en cada llamada a `/api/ai/receptionist`, `/api/ai/report` y `/api/ai/assistant`; diferenciados los 3 agentes en vivo (`En vivo`) de los 3 agentes de hoja de ruta (`Próximamente`) en `AiWorkforceView.tsx`.
  - Eliminado el banner obsoleto de «Persistencia parcial» en `TechPortalView.tsx`.
- **Motor RustDesk, Limpieza de Código y SEO (`server.ts`, `package.json`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/components/AppErrorBoundary.tsx`, `src/index.css`, `src/components/PaymentBrandLogos.tsx`):**
  - Actualizado `/api/rustdesk/official-download` con caché en memoria (30 min), detección de arquitectura macOS Apple Silicon (`aarch64`/`arm64`) vs Intel/Universal y enrutamiento móvil (App Store para iOS y `.apk` oficial para Android).
  - Añadido botón/guía fallback de «Copiar ID» junto a los deep-links `rustdesk://` en `TicketsInboxView.tsx` y `DevicesAndSessionsView.tsx`.
  - Eliminado código muerto: `addonBackup` en `server.ts`, `detectCardNetwork` en `PaymentBrandLogos.tsx`, `.bg-tech-grid` en `src/index.css`, `icon` sin uso en `DAILY_APP_SHORTCUTS` (`HeroSection.tsx`), prop sin uso `relayDomain` (`App.tsx`/`ConnectionRoom.tsx`) y `onOpenPublicPortal` en `DashboardOverview.tsx`.
  - Movidas dependencias de build (`vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`) a `devDependencies`, limpiado `tsconfig.json`, añadido favicon SVG + meta tags SEO/OpenGraph/Twitter + JSON-LD `WebApplication` en `index.html`, unificado `<AppErrorBoundary>` en `main.tsx` ocultando stack/mensajes técnicos en producción y liberando `window.onerror`/`onunhandledrejection` al completar el arranque.
- **Accesibilidad WCAG AA, Teclado y Reseteo Multi-Organización (`Header.tsx`, `CookieConsentBanner.tsx`, `DashboardSidebar.tsx`, `TechPortalView.tsx`, `DiagnosticWizard.tsx`, `AuthModal.tsx`, `LandingSections.tsx`, `Footer.tsx`, `TicketChatPanel.tsx`, `TicketsInboxView.tsx`, `DevicesAndSessionsView.tsx`, `WorkforceDispatchView.tsx`):**
  - Añadido cierre por tecla `Escape` en menú móvil (`Header`), banner de cookies (`CookieConsentBanner`), drawer lateral (`DashboardSidebar`) y popover de notificaciones (`TechPortalView`).
  - Extraídos los botones de enlaces legales fuera de `<label>` y añadidos pares `htmlFor`/`id` explícitos en todos los formularios de registro, cookies, invitación de freelancers y modal `+ Nueva solicitud`.
  - Elevado el contraste de placeholders, separadores e íconos sobre fondos claros (`text-slate-500` / `placeholder:text-slate-500`) y oscuros (`text-slate-300`), añadido `aria-hidden="true"` a numerales decorativos en `LandingSections.tsx`, derivadas dinámicamente las iniciales del operador con `getInitials(...)` en lugar de `AD` fijo, y reseteados filtros locales al cambiar de organización.

### Verificación técnica
- `npm run build` (`vite build`): **0 errores y 0 advertencias de chunks > 500 kB** (`index` 250.69 kB / gzip 58.09 kB, `TechPortalView` 259.93 kB, `ConnectionRoom` 53.82 kB, `AuthModal` 20.43 kB, `LegalDocsModal` 19.39 kB, `react-vendor` 425.68 kB, `supabase-vendor` 216.00 kB, `lucide-vendor` 15.92 kB).
- `npm test`: **13/13 pruebas unitarias aprobadas**.
- `compile_applet` y `lint_applet` (`tsc --noEmit`): **0 errores**.

---

## [2026-11-21] · v2.5 Remediación Fase 1: Seguridad, Supabase, Pagos, Aislamiento Multi-Tenant y Flujo Comercial (`AUD-01`–`AUD-11`, `AUD-16`, `AUD-17`)
### Cambios implementados
- **Desbloqueo de Supabase y Tokens Criptográficos (`supabase/schema.sql`, `src/utils/ticketLogic.ts`, `src/services/supportAdapter.ts`):**
  - Movida la guarda `if tg_op = 'INSERT' ... return new; end if;` desde el bloque anónimo `do $$ ... end $$;` al inicio de la función trigger `public.audit_ticket_security_changes()`, evitando `record "old" is not assigned yet` y permitiendo la ejecución limpia de la migración e inserciones.
  - Añadidas la política RLS `tickets_insert_org_member` para operadores autenticados (`consent_accepted = false`) y la RPC controlada `SECURITY DEFINER` `public.update_own_ticket_as_authenticated(...)` (con `grant execute ... to authenticated`) para permitir que usuarios autenticados actualicen o anonimicen únicamente sus propios tickets sin abrir `UPDATE` directo sobre columnas de pago/estado.
  - Corregido `createTicketFromDraft` en `src/utils/ticketLogic.ts` para dejar `options?.randomFn` estrictamente `undefined` en tiempo de ejecución, garantizando tokens `client_session_token` de **64 caracteres hexadecimales** generados con `crypto.getRandomValues(new Uint8Array(32))` compatibles con RLS `tickets_insert_public`.
  - Actualizados los 7 tokens semilla en `SEED_TICKETS` a cadenas hexadecimales válidas de 64 caracteres.
- **Blindaje de Endpoints de Pagos, IA y Salud (`server.ts`, `src/services/aiService.ts`):**
  - Exigida validación de `sessionToken` (`x-ticket-token` o query/body) comparada en tiempo constante (`crypto.timingSafeEqual`) en `GET /api/payments/stripe/verify-session`, `POST /api/payments/paypal/capture-order`, `create-session` y `create-order`.
  - Protegidos `/api/ai/report` y `/api/ai/assistant` con verificación de JWT de Supabase Auth (`Authorization: Bearer <token>` + verificación de membresía activa / rol técnico o admin cuando Supabase está configurado), adjuntando el token desde `aiService.ts`.
  - Encapsuladas todas las entradas de usuario en bloques `<user_input>...</user_input>` con instrucciones explícitas anti-prompt-injection en `/api/ai/receptionist`, `/api/ai/report` y `/api/ai/assistant`.
  - Configurado `app.set('trust proxy', Number(process.env.TRUST_PROXY || 1))` de forma incondicional y ocultado el detalle interno `geminiStatus` en `/api/health` cuando `NODE_ENV === 'production'`.
- **Aislamiento Multi-Tenant, Privacidad de Sesión, ARCO y Perfiles (`src/App.tsx`, `src/services/supportAdapter.ts`, `src/components/TechPortalView.tsx`, `src/components/AuthModal.tsx`):**
  - Definida la constante `PUBLIC_PORTAL_ORG_ID` en `App.tsx` para vincular siempre el portal público a HQ, reservando `activeOrgId` exclusivamente para el panel `/dashboard`.
  - Eliminado el fallback global de agentes IA entre organizaciones (`tenantAiAgents.length > 0 ? tenantAiAgents : aiAgents`); cada organización inicializa sus propias copias aisladas con UUIDs propios vía `supportAdapter.ensureOrganizationAiAgents`.
  - Eliminado el fallback `tickets[0]` en `activeTicket` y el botón `Abrir sala {tickets[0].ticket_code}` en la vista de ticket no encontrado.
  - Migrado `rs365_room_tokens_v1` a `window.sessionStorage` (limpiando claves legadas en `localStorage`) y omitido `client_session_token` al serializar `rs365_v1_tickets_v5` en `localStorage`.
  - Convertido `handleDeletePersonalData` en `async` para esperar la anonimización completa de tickets antes de cerrar sesión (`handleSignOutAccount`).
  - Hidratado el perfil real desde `public.profiles` en `AuthModal.tsx` tras `signInWithPassword` en lugar de usar `role: 'client'` / `birth_date` fijos, y eliminado el hardcode de aceptación legal en el modal interno `+ Nueva solicitud` de `TechPortalView.tsx` (`consent_accepted: false`).
- **Flujo Comercial, Accesos Directos, Checkout y Copy Legal (`src/components/HeroSection.tsx`, `src/components/DiagnosticWizard.tsx`, `src/components/ConnectionRoom.tsx`, `src/components/LegalDocsModal.tsx`):**
  - Al pulsar cualquier plan (`Express $15`, `Optimización $29`, `Avanzado $39`, `Pyme Esencial $39/mes`, `Pyme Corporativo $79/mes`), se abre el chat del `DiagnosticWizard` con banner visible del plan preseleccionado y bloqueo `userLockedTier: true` para que el triaje IA sugiera sin sobrescribir la tarifa elegida.
  - Enviadas respuestas estructuradas `followUpAnswers` en `handleRefineWithAnswers`.
  - Corregido el mapeo de **OneDrive** a `Errores de Microsoft 365 y Outlook` ($15) y **Wi-Fi, red e impresoras** a `Problemas de Wi-Fi o red` ($15), reservando `VPN y acceso remoto` ($39) para VPN corporativa/RDP.
  - Eliminado `window.open(...)` en `ConnectionRoom.tsx` para entornos embebidos (reemplazado por enlace seguro `<a target="_blank" rel="noopener noreferrer">`), habilitado el complemento `+$12 USD` en todos los servicios `one_time`, mostrado el importe total real en el badge `PAGADO · USD $XX.00`, sustituido `"Compartir enlace de $5 USD"` por `"Compartir enlace de soporte"` y unificada la redacción de la Garantía de resolución con reembolso en Hero, Wizard, Sala de Conexión y Modal Legal.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`), `npm test` (`13/13`), y `npm run build` (`vite build`) verificados con `0` errores.

---

## [2026-11-20] · v2.4 Reorganización Estructural del Hero (`HeroSection.tsx`) — Carrusel Superior Libre, CTAs Inmediatos y Tarjeta de Asistente de Altura Fija (`h-[340px]`)
### Cambios implementados
- **Reorganización del Layout del Hero (`src/components/HeroSection.tsx`):**
  - Ubicado el carrusel fotográfico de 4 escenas en la parte superior ocupando todo el ancho de forma completamente libre, despejada y sin obstrucciones.
  - Colocados los botones de acción principal (`Iniciar diagnóstico`, `Así funciona`) y las 3 micro-garantías de confianza (`Tú decides cada paso`, `Sin contraseñas por chat`, `Desde $15 USD`) **exclusivamente justo debajo del contenedor del carrusel**.
  - Posicionados debajo de los CTAs el título (`Tu problema IT, un paso más cerca de resolverse.`), el subtítulo empático y la **tarjeta flotante interactiva del asistente** con altura fija estricta (`h-[340px]`).
  - Mantenida la barra inferior de accesos directos por aplicación (`Ayuda para tu día a día`).

### Verificación técnica
- `npm run lint` (`tsc --noEmit`), `npm test` (`12/12`), `npm run build` (`vite build`), y `compile_applet` verificados exitosamente con `0` errores y `0` regresiones.

---

## [2026-11-20] · v2.3 Animaciones del Hero, Carrusel 4 Escenas, Simulación Conversacional en Vivo, Ícono Interactivo `AssistantOrbIcon` y Scroll Reveal por Sección
### Cambios implementados
- **Ícono Interactivo del Asistente (`src/components/AssistantOrbIcon.tsx`):**
  - Creado emblema SVG animado propio con núcleo luminoso azul zafiro, anillos orbitales contrarrotativos y barras armónicas vivas (`idle` / `thinking` / `ready`) en lugar de un ícono genérico de chatbot, integrado en la tarjeta flotante del Hero y en el `DiagnosticWizard`.
- **Hero Animado + Carrusel de 4 Escenas Restaurado (`src/components/HeroSection.tsx`):**
  - Mantenida la estructura luminosa actual (`#F4F7FB` → blanco → `#F8FAFC`) con entrada escalonada (`animate-fade-up`), lavados ambientales con deriva suave (`animate-ambient-drift`) y tarjeta de confianza con flotación sutil (`animate-float-gentle`).
  - Restaurado el carrusel automático de 4 escenas (`hero_warm_specialist`, `hero_remote_support_screens`, `hero_windows_fix_screen`, `hero_clean_workstation`) con crossfade suave, efecto Ken Burns sutil, controles `<` / `>`, pausa al pasar el cursor e indicadores de progreso estilo cápsula sincronizados con la etiqueta inferior.
- **Simulación Conversacional en Vivo en la Tarjeta Demo (`src/components/HeroSection.tsx`):**
  - Animación paso a paso entre 3 escenarios reales (*Outlook*, *Windows lento*, *Impresora Wi-Fi*): burbuja del cliente → indicador animado de escritura (`3 puntos` + estado `thinking` del `AssistantOrbIcon`) → respuesta guiada → botones clicables de acción directa, con pausa automática al hacer hover/focus y selector manual de escenario.
- **Animaciones al Deslizar por Sección (`src/components/ScrollReveal.tsx`, `src/index.css`, `DiagnosticWizard.tsx`, `LandingSections.tsx`, `Footer.tsx`):**
  - Implementado componente ligero `ScrollReveal` basado en `IntersectionObserver` (solo propiedades compositoras `transform` y `opacity`, soporte automático de `prefers-reduced-motion` y revelado inmediato en viewport) aplicado con escalonamiento suave en `#diagnostico`, `#confianza` (escudo con órbita sutil), `#como-funciona`, `#servicios`, `#planes-empresas` y `Footer`.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`), `npm test` (`12/12`), `npm run build` y verificación en Chromium headless (carrusel interactivo, simulación conversacional, desplazamiento por secciones y responsive Desktop/Tablet/Mobile con `0` errores de consola y `0` desbordamiento horizontal).

---

## [2026-11-20] · v2.2 Rediseño Luminoso y Humano del Portal Público (`HeroSection` Editorial Claro, `DiagnosticWizard` Pastel + Chat Blanco y Bloque de Confianza `#F2FBF7`)
### Cambios implementados
- **Hero Editorial Luminoso y Humano (`src/components/HeroSection.tsx`):**
  - Reemplazado el bloque oscuro por un lienzo editorial claro (`bg-gradient-to-b from-[#F4F7FB] via-white to-[#F8FAFC]`) con titular empático en dos tonos (`Tu problema IT, un paso más cerca de resolverse.`), CTAs cálidos (`Iniciar diagnóstico →` y `Así funciona ↓`) y 3 micro-garantías con checks verde esmeralda (`Tú decides cada paso`, `Sin contraseñas por chat`, `Desde $15 USD · Si no lo resolvemos, no pagas`).
  - Integrada fotografía luminosa con luz natural de especialista con auriculares (`hero_warm_specialist_1795208080027.jpg`) + **tarjeta flotante interactiva de conversación en vivo** (*Asistente Remote 365 · Disponible para ayudarte*) con botones clicables (`Nuevo Outlook`, `Outlook clásico`, `Escribir mi problema...`) e insignia flotante `IA primero · Especialista si hace falta — Contexto listo para especialista`.
  - Añadida franja inferior **AYUDA PARA TU DÍA A DÍA** con accesos directos blancos (`Windows`, `Microsoft 365`, `Outlook`, `OneDrive`, `Teams`, `Impresoras y Wi-Fi`).
- **Continuidad Visual en el Asistente (`src/components/DiagnosticWizard.tsx`, `src/App.tsx`):**
  - Eliminada toda cabecera oscura pesada; encabezado luminoso *¿Con qué necesitas ayuda?* con **6 tarjetas amplias con iconos pastel** (*Windows*, *Outlook*, *Microsoft 365*, *OneDrive*, *Teams*, *VPN y conectividad*) y enlace `¿No ves tu problema? Descríbelo con tus propias palabras →`.
  - Tarjeta blanca `rounded-3xl` con sombra suave (`shadow-xl shadow-slate-200/60`) para el chat conversacional `AI Receptionist` (`/api/ai/receptionist`), botón `Hablar con especialista` con retrato de especialista, selector OS 4-Way y transición fluida al Paso 2 de tarifa fija (`$15/$29/$39` y Pyme `$39/$79`), validación obligatoria `+18` y casillas legales sin pre-marcar.
- **Bloque de Confianza Humana (`src/components/LandingSections.tsx`):**
  - Añadida sección `#confianza` en verde menta ultra suave (`bg-[#F2FBF7] rounded-3xl`) con ilustración de escudo verde esmeralda, titular **`Tu equipo. Tus decisiones.`**, 3 garantías de privacidad/control y enlace `Empezar con tranquilidad →`, manteniendo debajo Cómo funciona en 3 pasos, 10 especialidades, tarifas `$15/$29/$39` + Pyme `$39/$79` + pestaña Empresas SaaS, Stripe/PayPal/G Pay y `/dashboard` intactos.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`), `npm test` (`12/12`), `npm run build` y auditoría visual/responsive en Chromium headless para Desktop (`1440x900`), Lenovo Tab P12 (`1280x800` y `800x1280`) y Motorola Signature (`412x915`) con `0` errores de consola y `0` desbordamiento horizontal.

---

## [2026-11-20] · v2.1 Puerta de Entrada Conversacional "IA Primero" (`HeroSection` Híbrido + `DiagnosticWizard` Conversacional en 2 Etapas)
### Cambios implementados
- **Hero Híbrido con Asistente IA en Vivo (`src/components/HeroSection.tsx`, `src/App.tsx`):**
  - Mantenidos el azul marino profundo `#0B1528`, el carrusel de 4 fotografías (incluyendo las estaciones multi-monitor actualizadas) y las 4 cápsulas inferiores (`Help Desk RS-XXXX`, `Desde $15 USD`, `Motor RustDesk`, `24/7 · Certificados`).
  - Integrada la tarjeta interactiva **"Asistente Remote 365 · Disponible"** con mensaje de confianza explícito (*"La IA te guía paso a paso. No controla tu dispositivo ni ejecuta cambios por su cuenta · Sin contraseñas por chat"*), campo de texto directo con envío inmediato y **3 píldoras de síntomas frecuentes** (*"Outlook no abre"*, *"Windows lento"*, *"Wi-Fi o impresora no conecta"*) que desplazan suavemente a `#diagnostico` con el caso precargado.
- **Asistente de Triaje Conversacional IA en 2 Etapas (`src/components/DiagnosticWizard.tsx`):**
  - **Etapa 1 — Conversación y Triaje IA (`AI Receptionist`):** Sustituida la rejilla fría de 10 tarjetas por una ventana de conversación SaaS limpia con avatar del asistente, botón secundario **"Hablar con especialista"** para escalamiento directo, selector táctil de SO (`Windows`, `Mac`, `Linux`, `Mobile`), **6 botones rápidos cotidianos** (*Windows*, *Outlook*, *Microsoft 365*, *OneDrive / Archivos*, *Teams / Apps*, *VPN y Red*) y compositor libre (`maxLength={500}`) con aviso de privacidad (*"No incluyas contraseñas ni códigos de acceso"*).
  - **Autoayuda Segura + Preguntas Breves + Escalamiento (`server.ts`, `src/services/aiService.ts`, `src/types/support.ts`):** Ampliado `/api/ai/receptionist` y su fallback con `selfServiceSteps` (2–3 comprobaciones rápidas seguras antes de escalar, con botón *"¡Me funcionó! Ya quedó resuelto"*) y `needsRemoteSpecialist`, priorizando siempre el síntoma escrito sobre la categoría inicial.
  - **Etapa 2 — Escalamiento Transparente con Tarifa Fija y Generación de Ticket:** Conserva intactos el resumen IA listo para el técnico, tarifas fijas (`$15/$29/$39` y Pyme `$39/$79`), garantía *"Si no lo resolvemos, no pagas"*, validación obligatoria `+18` años, casillas legales/marketing sin pre-marcar y redirección a `/sesion/:code`.
- **Integridad del Portal y `/dashboard`:**
  - Preservada intacta `LandingSections.tsx` (conectando las 10 tarjetas de `#servicios` directamente al triaje conversacional) y sin tocar `TechPortalView.tsx` ni `src/components/dashboard/*`.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`), `npm test` (`tsx --test src/utils/ticketLogic.test.ts`), `npm run build` (`vite build`) y auditoría responsive + flujo interactivo en Chromium headless (Desktop `1440x900`, Lenovo Tab P12 `800x1280` / `1280x800` y Motorola Signature `412x915`) con `0` errores de consola y `0` desbordamiento horizontal.

---

## [2026-11-18] · v2.0 Rediseño Visual y UX del Portal Público (`Header`, `HeroSection`, `DiagnosticWizard`, `LandingSections`, `Footer`) y Selector OS 4-Way
### Cambios implementados
- **Ritmo Visual Alternado y Micro-Animaciones (`src/index.css`, `src/components/Header.tsx`, `src/components/Footer.tsx`):**
  - Alternancia cromática entre secciones (`#0B1528` Hero con retícula técnica `.bg-tech-grid` y resplandor radial eléctrico → `#F4F7FB` Wizard con tarjeta elevada → `#FFFFFF` Cómo funciona → `#F8FAFC` Catálogo de 10 especialidades → `#FFFFFF` Planes y Tarifas → `#0B1528` Footer).
  - Barra `Header` con efecto glassmorphism (`bg-white/90 backdrop-blur-md`), subrayado animado en enlaces y transiciones táctiles (`ease-out-expo`).
  - Utilidades `@keyframes fadeUp` / `.animate-fade-up` en `src/index.css` respetando `@media (prefers-reduced-motion: reduce)`.
- **Hero Sofisticado y Cápsulas Operativas (`src/components/HeroSection.tsx`):**
  - Píldora luminosa de lanzamiento con punto verde pulsante en vivo, resplandor ambiental (`blur-3xl bg-blue-500/15`) detrás del carrusel, overlay glassmorphism oscuro y 4 indicadores operativos encapsulados con iconos Lucide (`Ticket`, `BadgeDollarSign`, `MonitorCheck`, `Award`).
- **Wizard Guiado Rediseñado + Selector OS de 4 Opciones (`src/components/DiagnosticWizard.tsx`, `src/types/support.ts`, `src/utils/ticketLogic.ts`, `server.ts`, `supabase/schema.sql`, `src/services/supportAdapter.ts`):**
  - Cabecera azul marino degradada con badge de `AI Receptionist` en vivo, stepper conectado y barra de progreso animada.
  - Paso 1 con 10 tarjetas cromáticas por categoría semántica, badge de tarifa diferenciado (`Express $15`, `Optimización $29`, `Avanzado $39`), estado activo vibrante y **selector táctil de Sistema Operativo (`Windows`, `Mac`, `Linux`, `Mobile`)** integrado de extremo a extremo hasta la descarga oficial de RustDesk (`/api/rustdesk/official-download`).
  - Paso 2 con chips de síntomas frecuentes en 1 clic por especialidad y tarjeta de pre-diagnóstico IA con acento lateral azul eléctrico (`shadow-[inset_3px_0_0_0_#2563EB]`).
  - Paso 3 preservando validación estricta `+18`, casillas sin pre-marcar, resumen de errores encima del botón de envío y CTA azul eléctrico degradado.
- **Cómo funciona, 10 Soluciones Técnicas y Planes (`src/components/LandingSections.tsx`):**
  - Pasos `01/02/03` con medallones degradados y línea conectora en escritorio; 5 pilares operativos con iconos pastel; 10 tarjetas de servicio con icono temático, tags suaves y flecha animada; tarjeta destacada **Optimización ($29)** con barra superior luminosa y transición suave al alternar pestañas `Clientes Finales` vs `Empresas SaaS`.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`), `npm test` (`tsx --test src/utils/ticketLogic.test.ts`), `npm run build` (`vite build`) y auditoría responsive/consola en Chromium headless para Desktop, Lenovo Tab P12 y Motorola Signature sin desbordamiento horizontal (`scrollWidth <= innerWidth`).

---

## [2026-11-18] · v1.9 Catálogo Oficial de 10 Servicios de Soporte Remoto, Pilares Operativos y Triaje IA Especializado
### Cambios implementados
- **Catálogo de 10 Especialidades Remotas con Retrocompatibilidad (`src/types/support.ts`, `src/utils/ticketLogic.ts`, `supabase/schema.sql`):**
  - Definidas las 10 especialidades de lanzamiento (`LaunchIssueCategory`) con tarifa sugerida (`Express $15`, `Optimización $29`, `Avanzado $39`), tiempo de resolución estimado y protocolos iniciales para `Windows lento o bajo rendimiento`, `Aplicaciones que no arrancan`, `Pantallazos azules (BSOD)`, `Problemas de Wi-Fi o red`, `Errores de Microsoft 365 y Outlook`, `Configuración de impresoras`, `Eliminación de malware y virus`, `Recuperación de archivos`, `Actualizaciones de Windows` y `VPN y acceso remoto`.
  - Mantenida compatibilidad retroactiva (`LegacyIssueCategory`) para tickets previos (`Impresoras`, `Correo/Office`, `Sistema Operativo/Lentitud`, `Redes/Wi-Fi`, `Otro`) tanto en TypeScript como en el constraint `CHECK` de `public.tickets` en `supabase/schema.sql`.
- **UI Comercial y Wizard Guiado (`HeroSection.tsx`, `LandingSections.tsx`, `DiagnosticWizard.tsx`):**
  - Actualizado el Hero y la sección `#como-funciona` con los 5 pilares operativos verificables (Help Desk `RS-XXXX`, especialistas certificados Microsoft/CompTIA/ITIL, motor RustDesk equivalente a TeamViewer/AnyDesk/RDP, cobertura 24/7 para particulares y Pyme, y SLA objetivo por nivel) sin métricas inventadas.
  - Renderizadas las 10 especialidades en `#servicios` y en el Paso 1 del Wizard con preselección automática del nivel sugerido (`getSuggestedTierForCategory`).
- **Triaje IA y Workforce Especializado (`server.ts`, `src/services/aiService.ts`, `src/services/supportAdapter.ts`, `WorkforceDispatchView.tsx`, `App.tsx`, `TechPortalView.tsx`):**
  - Actualizados el prompt, schema JSON y clasificadores fallback de `AI Receptionist` y `AI Technician Assistant` para detectar y asignar los 10 escenarios (BSOD, malware, recuperación de archivos, VPN, Outlook/365, Windows Update, etc.).
  - Actualizadas las especialidades de técnicos a `Windows & BSOD`, `Microsoft 365 & Outlook`, `Impresoras`, `Redes & VPN`, `Seguridad & Malware` y `Recuperación de Datos`, con normalización automática de valores heredados en `localStorage`.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`), `npm test` (incluyendo pruebas del catálogo de 10 servicios y retrocompatibilidad), `npm run build` y verificación visual/consola en Chromium headless sin pantalla en blanco.

---

## [2026-11-18] · v1.8 Auditoría Forense de Vista Previa (`vite.config.ts allowedHosts`, Watchdog en `index.html` y Sanitización Total)
### Causa raíz detectada
- En `vite.config.ts` (`server`), faltaba `allowedHosts: true`, lo que provocaba que el middleware de Vite 8 bloqueara con `HTTP 403 Forbidden` las peticiones proxy provenientes del dominio Cloud Run / AI Studio (`ais-dev-*.run.app`) tanto en `/` como en `/src/main.tsx`, dejando `#root` vacío en el navegador del usuario mientras `localhost:3000` respondía normal.

### Cambios implementados
- **Desbloqueo de Host en Vista Previa (`vite.config.ts`):**
  - Añadido `allowedHosts: true` en `server` manteniendo `hmr: false` en entornos Cloud Run / preview.
- **Diagnóstico Pre-Montaje en `index.html` y `src/main.tsx`:**
  - Insertado `<script>` inline ligero en `<head>` de `index.html` con `window.onerror`, `window.onunhandledrejection` y temporizador de 2 segundos que pinta una tarjeta de diagnóstico con el mensaje exacto, archivo y botón **"Limpiar datos locales y reiniciar"** si `#root` sigue vacío.
  - Verificación explícita de `App`, `./index.css`, `#root` y `createRoot` dentro de `try/catch` en `src/main.tsx` cancelando el watchdog al montar correctamente.
- **Sanitización Total de `localStorage` (`src/services/supportAdapter.ts` y `src/utils/cookieConsent.ts`):**
  - Implementado `loadSanitizedCollection` con `Array.isArray(...)` y validación de campos obligatorios en `loadOrganizations`, `loadMembers`, `loadTickets`, `loadMessages`, `loadDevices`, `loadSessions`, `loadAiAgents` y `loadAuditLogs`, descartando JSON corrupto/incompleto y regenerando semillas limpias sin lanzar excepciones.
  - Exportado `loadCookieConsent` en `src/utils/cookieConsent.ts` y limpieza automática de entradas corruptas en `readCookieConsent` / `loadUserProfile`.
  - Añadida etiqueta de marca **"Remote Support 365"** en el encabezado del portal de acceso en `src/components/TechPortalView.tsx` para visibilidad inmediata en `/`.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`), `npm test`, `npm run build`, comprobación `Host: ais-dev-*.run.app` (HTTP `200 OK`) y renderizado real en Chromium headless (`#root` con `"Remote Support 365"` y `0` errores en consola).

---

## [2026-11-18] · v1.7 Rescate Global de Errores (`window.error` / `unhandledrejection`) y Verificación en Chromium
### Cambios implementados
- **Manejador Global Pre-Montaje (`src/main.tsx`):**
  - Registrados `window.addEventListener('error', ...)` y `window.addEventListener('unhandledrejection', ...)` antes de `createRoot` para pintar un recuadro visible con borde rojo sobre `document.body` con `event.message`, origen exacto (`archivo:línea:columna`) y botón **"Limpiar caché local y recargar"** (`localStorage.clear(); location.reload()`), ignorando avisos benignos de WebSocket HMR cuando la vista previa está en modo sin HMR.
  - Sincronizado `ErrorBoundary` de `src/main.tsx` con el mismo recuadro visible de diagnóstico y botón **"Limpiar caché local y recargar"**.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**
- `npm test` (`tsx --test src/utils/ticketLogic.test.ts`): **11/11 pruebas aprobadas**
- `npm run build` (`vite build`): **0 errores** (`dist/index.html` verificado)
- **Navegador real (Chromium headless vía `playwright-cli`):** `#root` renderizado con contenido visible (`innerHTML.length > 500`) en `/`, `/portal` y `/dashboard`, y **0 errores `pageerror`** en consola.

---

## [2026-11-18] · v1.6 ErrorBoundary en `src/main.tsx` y Blindaje Total de `localStorage` / `sessionStorage`
### Cambios implementados
- **`ErrorBoundary` directo en `src/main.tsx` (y respaldo pre-montaje):**
  - Implementado `ErrorBoundary` en `src/main.tsx` (además de `AppErrorBoundary.tsx`) capturando errores de renderizado o montaje y mostrando un recuadro visible con el **mensaje exacto del error** y el botón **"Restablecer datos locales"** (limpieza segura de claves `rs365_*` en `localStorage` y `sessionStorage`).
- **Blindaje de lectura/escritura ante datos previos en navegador (`supportAdapter.ts`, `cookieConsent.ts`, `App.tsx`, `Header.tsx`, `TechPortalView.tsx`):**
  - Validación estricta de tipo y estructura en `readCookieConsent()`, `loadUserProfile()`, `loadTickets()`, `loadMessages()`, `loadOrganizations()`, `loadMembers()`, `loadDevices()`, `loadSessions()`, `loadAiAgents()` y `loadAuditLogs()` (incluyendo normalización de arreglos `specialties` y `governance_rules` y coerción segura en `.toLowerCase()`, `.toUpperCase()`, `.trim()` y `.join()`).
  - Envueltos todos los accesos a `localStorage` y `sessionStorage` en bloques `try/catch` para evitar `TypeError` o `SecurityError` en contextos restringidos o con datos heredados.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**
- `npm test` (`tsx --test src/utils/ticketLogic.test.ts`): **11/11 pruebas aprobadas**
- `npm run build` (`vite build`): **0 errores** (`dist/index.html` + assets verificados)

---

## [2026-11-18] · v1.5 ErrorBoundary, Protección Anti-Bucle de Sincronización y Renderizado Resiliente
### Cambios implementados
- **ErrorBoundary ligero con recuperación en 1 clic (`src/components/AppErrorBoundary.tsx` y `src/main.tsx`):**
  - Envuelto `<App />` en `AppErrorBoundary` para capturar cualquier excepción en tiempo de ejecución y mostrar una pantalla de recuperación limpia con el botón **"Restablecer vista"** (sanitiza claves corruptas de `localStorage`) e **"Ir al inicio"** en lugar de una pantalla en blanco.
- **Estabilización de `useEffect` y Guardias de Cambio (`src/App.tsx` y `src/services/supportAdapter.ts`):**
  - Confirmada inicialización síncrona `useState(() => supportAdapter.loadTickets())` y estabilizado el arreglo de dependencias del `useEffect` de sincronización a `[activeTicketCode]`.
  - Añadidas `haveTicketsChanged` y `haveRecordsChanged` para actualizar el estado de React (`setTickets`, `setMessages`, `setMembers`, `setOrganizations`, etc.) únicamente cuando los datos realmente cambian.
  - Añadido `writeLocalSilentIfChanged` en `syncFromSupabaseIfConfigured` para evitar ecos innecesarios de `BroadcastChannel`, además de validación defensiva de registros en `sortTicketsDeterministically`, `loadTickets`, `getInitials` y `DashboardOverview.tsx`.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**
- `npm run build` (`vite build`): **0 errores**
- `npm test` (`tsx --test src/utils/ticketLogic.test.ts`): **11/11 pruebas aprobadas**

---

## [2026-11-18] · v1.4 Ordenamiento Determinista de Tickets y Eliminación de Carrera Realtime
### Cambios implementados
- **Ordenamiento Determinista Único (`src/services/supportAdapter.ts`):**
  - Añadida e exportada la función `sortTicketsDeterministically(list: SupportTicket[])`, que ordena de forma estable por `created_at` descendente (ms) y, ante empate de milisegundos, por `ticket_code` descendente (`b.ticket_code.localeCompare(a.ticket_code)`).
  - Añadido método `saveTickets(tickets)` y aplicado `sortTicketsDeterministically` en `loadTickets()`, `saveTickets()`, `persistTicket()`, `claimTicketAtomically()`, `updateTicket()` y `syncFromSupabaseIfConfigured()` (junto con `.order('created_at', { ascending: false }).order('ticket_code', { ascending: false })` en la consulta a Supabase y deduplicación por `id`).
- **Eliminación de Doble Renderizado Compitiendo (`src/App.tsx`):**
  - En el listener de `subscribeRealtime`, omitido `setTickets(supportAdapter.loadTickets())` cuando `isSupabaseConfigured()` está activo, esperando exclusivamente al resultado resuelto de `syncFromSupabaseIfConfigured()` con control de secuencia (`syncRequestSeqRef`) y deduplicación por `id` + `sortTicketsDeterministically`.
  - Estabilizadas las dependencias del efecto de sincronización (`[activeView, activeTicketCode]`) para evitar re-suscripciones y carreras al actualizar un ticket.
- **Claves Estables Verificadas (`DashboardOverview.tsx` y `TicketsInboxView.tsx`):**
  - Confirmado uso de `key={ticket.id}` (UUID único) en todas las filas de solicitudes recientes y bandeja de entrada.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**
- `npm run build` (`vite build`): **0 errores**
- `npm test` (`tsx --test src/utils/ticketLogic.test.ts`): **11/11 pruebas aprobadas**

---

## [2026-11-18] · v1.3 Checkout Iframe-Safe (Google Pay / Stripe / PayPal) e Hidratación Segura de `/sesion/:code`
### Cambios implementados
- **Prevención de pantalla en blanco dentro de `<iframe>` (`src/components/ConnectionRoom.tsx` y `server.ts`):**
  - Añadida detección de ejecución embebida (`isEmbeddedInIframe()`) en `ConnectionRoom.tsx`. Cuando el backend devuelve `mode === 'live'` con URL externa de Stripe Checkout o PayPal dentro de un `<iframe>`, se abre en nueva pestaña (`window.open(url, '_blank', 'noopener,noreferrer')`) y se muestra un panel de espera con enlace de respaldo y botón **"Ya completé el pago · Verificar ahora"** conectado a `GET /api/payments/stripe/verify-session` / `POST /api/payments/paypal/capture-order`.
  - En modo `sandbox`, el pago ejecuta confirmación verificada inline sin recargar la página, actualizando `payment_status = 'paid'` y mostrando el banner verde de confirmación.
  - Mejorado `getPublicBaseUrl` en `server.ts` priorizando el header `Origin` / `x-forwarded-host` activo para URLs de retorno exactas.
- **Hidratación garantizada en `/sesion/:code` (`src/App.tsx` y `src/components/ConnectionRoom.tsx`):**
  - Eliminado el riesgo de pantalla en blanco o carga infinita al recargar `/sesion/:code` o regresar con `?payment=success&session_id=...` mediante coincidencia directa de ticket, temporizador acotado de sincronización (4 s máx.) y tarjeta de recuperación si el código no existe localmente.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**
- `npm run build` (`vite build`): **0 errores**
- `npm test` (`tsx --test src/utils/ticketLogic.test.ts`): **11/11 pruebas aprobadas**

---

## [2026-11-18] · v1.2 Resiliencia en Emisión de Ticket (Paso 3) y Fallback Seguro en Supabase
### Cambios implementados
- **Feedback Inmediato y Visibilidad de Errores en `DiagnosticWizard.tsx` (Paso 3):**
  - Añadido estado `isSubmitting` con spinner y etiqueta `"Generando Sala de Conexión..."` en el botón **Generar Ticket y Sala de Conexión** mientras `onSubmitTicket` completa la persistencia y navegación.
  - Validación combinada de Pasos 1, 2 y 3 al enviar el Paso 3, mostrando cualquier error de validación o `persistenceError` directamente encima del botón de envío con accesos rápidos para completar el paso faltante.
- **Inserción Resiliente en Supabase (`src/services/supportAdapter.ts` y `src/App.tsx`):**
  - En `persistTicket` y `updateTicket`, detección automática de errores `PGRST204` / `42703` de caché de esquema (`extractMissingSchemaColumn`) para omitir columnas ausentes y reintentar la inserción/actualización en Supabase sin errores de consola; si persiste un rechazo (p. ej. constraint antiguo), guarda el ticket localmente (`rs365_local_fallback_ticket_ids_v1`) y devuelve `{ ok: true, data: nextTickets, warning }` para garantizar el ingreso inmediato a `/sesion/RS-XXXX`.
  - Preservados los tickets de respaldo local durante `syncFromSupabaseIfConfigured`, `updateTicket` y `appendMessage` para que el cliente complete RustDesk y Checkout sin interrupciones.
- **Constraints y Migración Idempotente (`supabase/schema.sql`):**
  - Asegurados los valores `'Express $15'`, `'Optimización $29'`, `'Avanzado $39'`, `'Pyme Esencial $39/mes'` y `'Pyme Corporativo $79/mes'` en `public.tickets` y `public.client_devices`, con bloque idempotente `ALTER TABLE` (incluyendo `billing_mode`, `organization_name` y columnas legales) y `notify pgrst, 'reload schema'` para bases ya provisionadas.

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**
- `npm run build` (`vite build`): **0 errores**
- `npm test` (`tsx --test src/utils/ticketLogic.test.ts`): **11/11 pruebas aprobadas**

---

## [2026-11-18] · v1.1 Cierre de Auditoría Pre-Lanzamiento — Cobros Reales, PCI-DSS, Planes Pyme y Sincronización Multi-Tenant
### Cambios implementados
- **Planes Mensuales Pyme End-to-End (`Pyme Esencial $39/mes` y `Pyme Corporativo $79/mes`):**
  - Ampliado `ServiceTier`, `SERVICE_TIER_PRICES`, `SERVICE_TIER_REGULAR_PRICES`, `PYME_PLANS`, `deriveTicketPriority` y `createTicketFromDraft` (`src/types/support.ts`, `src/utils/ticketLogic.ts`).
  - Conectados los botones **Activar Plan** en `src/components/LandingSections.tsx` con `plan.serviceTier`, conservado el plan mensual seleccionado en `src/components/DiagnosticWizard.tsx` y actualizado el `CHECK` de `service_tier` y default de `client_devices.plan_name` en `supabase/schema.sql`.
- **Integración Real de Stripe Checkout + PayPal REST API v2 + Checkout PCI-DSS:**
  - Instalado el SDK oficial `stripe` en `package.json` e implementados flujos reales en `server.ts`: creación y verificación de sesión Stripe (`POST /api/payments/stripe/create-session`, `GET /api/payments/stripe/verify-session`) y órdenes/capturas PayPal REST API v2 con OAuth2 (`POST /api/payments/paypal/create-order`, `POST /api/payments/paypal/capture-order`, `PAYPAL_MODE` en `.env.example`), manteniendo modo sandbox explícito cuando faltan credenciales.
  - Refactorizado `src/components/ConnectionRoom.tsx` eliminando inputs y estados locales de datos sensibles de tarjeta (PCI-DSS), redirigiendo el pago con tarjeta (`VISA · MC · AMEX`), Google Pay y Stripe hacia Stripe Checkout hospedado y verificando estrictamente la respuesta (`res.ok && verified === true`) y los parámetros de retorno en URL (`?payment=success&gateway=...`). (Mantiene ADR-02: sin botón "Link").
- **Hidratación de `organization_name` y Sincronización Supabase Multi-Tenant:**
  - Añadida la columna `organization_name text` a `public.tickets` en `supabase/schema.sql` y su envío en `persistTicket()` (`src/services/supportAdapter.ts`).
  - Ampliado `syncFromSupabaseIfConfigured()` y `src/App.tsx` para hidratar `organizations`, `organization_members` (combinado con `technician_profiles`) y `ticket.organization_name`, además de actualizar los planes semilla de `SEED_DEVICES` a tarifas de lanzamiento vigentes.
- **Limpieza Final, Contraste WCAG AA y Suite de Pruebas:**
  - Actualizado `package.json` (`"name": "remote-support-365"`, `"test": "tsx --test src/utils/ticketLogic.test.ts"`, eliminada dependencia sin uso `esbuild`) y `<meta name="description">` en `index.html` con tarifas desde `$15 USD` (antes `$25 USD`).
  - Mejorado el contraste WCAG AA (`≥ 4.5:1`) en insignias claras y textos secundarios de `DashboardOverview.tsx`, `TechPortalView.tsx`, `WorkforceDispatchView.tsx` y `ticketLogic.ts`.

### Archivos actualizados en esta iteración EGM
- `package.json`, `.env.example`, `index.html`, `server.ts`, `supabase/schema.sql`
- `src/types/support.ts`, `src/utils/ticketLogic.ts`, `src/utils/ticketLogic.test.ts`, `src/services/supportAdapter.ts`, `src/App.tsx`
- `src/components/LandingSections.tsx`, `src/components/DiagnosticWizard.tsx`, `src/components/ConnectionRoom.tsx`, `src/components/TechPortalView.tsx`, `src/components/dashboard/DashboardOverview.tsx`, `src/components/dashboard/WorkforceDispatchView.tsx`
- `docs/egm/00_ELEPHANT_MEMORY.md`, `docs/egm/03_SESSION_CHANGELOG.md`

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**
- `npm run build` (`vite build`): **0 errores**
- `npm test` (`tsx --test src/utils/ticketLogic.test.ts`): **11/11 pruebas aprobadas**

---

## [2026-11-18] · v1.0 Pre-Producción — Gobernanza EGM + Consolidación Completa
### Resumen de estado consolidado
- **Gobernanza Elephant–Goldfish Model (EGM):** Inicializada la documentación persistente del proyecto en `docs/egm/` (`00_ELEPHANT_MEMORY.md`, `01_DECISION_LOG.md`, `02_GOLDFISH_RESET_PROTOCOL.md`, `03_SESSION_CHANGELOG.md`) sin alterar la interfaz ni la lógica de negocio.
- **Checkout Fintech y Logos SVG Oficiales:** Implementados los componentes vectoriales `GooglePayLogo`, `PayPalLogo`, `StripeLogo` y `CardNetworkBadges` (`VISA`, `MC`, `AMEX`) en `src/components/PaymentBrandLogos.tsx`, checkout apilado (`h-12`) con autodetección de red de tarjeta por prefijo en `src/components/ConnectionRoom.tsx` y barra de métodos aceptados en `src/components/LandingSections.tsx`.
- **Entorno Preview / Cloud Run (`vite.config.ts`):** Desactivado `server.hmr = false` automáticamente en entornos Cloud Run y cuando `DISABLE_HMR === 'true'`, eliminando errores WebSocket de `@vite/client`.
- **Cumplimiento Legal, Privacidad (+18), Ética y WCAG AA:**
  - `AuthModal.tsx`, `TechPortalView.tsx` y `DiagnosticWizard.tsx`: acceso/registro conectado a Supabase Auth (con fallback demo), validación estricta `+18` por fecha de nacimiento y consentimientos desmarcados por defecto con auditoría (`terms_accepted_at`, `terms_version: "v1.0-2026"`, `marketing_opt_in`, `is_adult_verified`).
  - `LegalDocsModal.tsx` y `CookieConsentBanner.tsx`: 4 pestañas legales + banner pre-tracker (`rs365_cookie_consent`).
  - Portabilidad JSON, eliminación/anonimización ARCO y cancelación en 1 clic en `ConnectionRoom.tsx`, `AuthModal.tsx`, `AnalyticsSecuritySettingsView.tsx` y `supportAdapter.ts`.
  - Etiqueta transparente `✦ Generado por IA · Revisado por especialista` en todas las respuestas de IA y contraste WCAG AA en superficies claras y oscuras.
- **Tarifas Competitivas de Lanzamiento y Hero Interactivo:**
  - Puntual: Express ~~$25~~ **$15 USD**, Optimización ~~$40~~ **$29 USD**, Avanzado ~~$55~~ **$39 USD**; Pyme: ~~$59~~ **$39 USD/mes** y ~~$99~~ **$79 USD/mes**; SaaS separado: **$29 / $49 / $79 USD/mes**.
  - Carrusel interactivo en `HeroSection.tsx` y barra de scroll transparente en `DashboardSidebar.tsx`.
- **Backend IA, RustDesk Público y Supabase Multi-Tenant:**
  - `server.ts` operando con `gemini-2.5-flash` en los 3 endpoints `/api/ai/*` con fallback determinista.
  - Descarga dinámica oficial de RustDesk en `/api/rustdesk/official-download` sin configuración manual de servidor/clave.
  - Esquema `supabase/schema.sql` con UUIDs v4 RFC 4122, RLS multi-tenant y RPC `claim_ticket_atomically`.

### Archivos creados / actualizados en esta iteración EGM
- `docs/egm/00_ELEPHANT_MEMORY.md`
- `docs/egm/01_DECISION_LOG.md`
- `docs/egm/02_GOLDFISH_RESET_PROTOCOL.md`
- `docs/egm/03_SESSION_CHANGELOG.md`

### Verificación técnica
- `npm run lint` (`tsc --noEmit`): **0 errores**
- `npm run build` (`vite build`): **0 errores**
- `npx tsx --test src/utils/ticketLogic.test.ts`: **10/10 pruebas aprobadas**
