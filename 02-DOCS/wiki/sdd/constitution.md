---
type: constitution
title: Remote Support 365 — Constitution
description: Principios no negociables de arquitectura, seguridad, autenticación, pagos, calidad, Supabase y flujo de entrega para Remote Support 365.
tags: [sdd, constitution]
timestamp: 2026-11-30T18:02:00Z
topic: sdd
version: v1.0.0
ratified: 2026-11-30
last_amended: 2026-11-30
---

# Remote Support 365 — Constitution (v1.0.0)

## Contexto base

- **Objetivo:** Mantener y mejorar la plataforma **Remote Support 365** (`software`, alcance `complex`).
- **Stack canónico:** Frontend SPA en React 19 + Vite 8 + Tailwind CSS v4 + TypeScript; backend BFF/API en Node.js (`>=22.18.0` / `node:24-slim` en Docker) + Express 4; BaaS en Supabase (Auth, PostgreSQL, RLS, Realtime, RPC); pasarelas Stripe y PayPal; IA con `@google/genai`.
- **Flujo de entrega:** Ramas con Pull Request (`--workflow branches`); `main` está cerrada a commits directos.

---

## 1. Principios arquitectónicos

1. **Separación SPA + BFF privilegiado:** El navegador (`src/`) nunca posee secretos ni llaves administrativas; toda operación con `SUPABASE_SERVICE_ROLE_KEY`, Stripe, PayPal, Gemini o SMTP pasa por el servidor Express (`server.ts` y `src/server/`).
2. **Paridad de despliegue en contenedor:** Todo módulo importado por `server.ts` debe residir en rutas copiadas por `Dockerfile` (`server.ts`, `src/server/`, `src/utils/techEvaluation.ts`, `src/types/`). Si se agrega una ruta nueva para el servidor, debe actualizarse `Dockerfile` en el mismo cambio.
3. **Resiliencia con fallback explícito:** La capa `src/services/supportAdapter.ts` mantiene fallback en `localStorage` + `BroadcastChannel` para desarrollo sin Supabase; en `NODE_ENV=production`, las operaciones críticas de tickets, pagos, postulaciones y telemetría deben fallar cerrado (`503`) si falta Supabase o configuración requerida.
4. **Feature flags no destructivos:** Los módulos B2B multitenant en standby se controlan mediante `src/config/features.ts` (`ENABLE_SAAS_MULTITENANT`, `ENABLE_TECHNICIAN_RECRUITMENT`) sin eliminar esquemas ni contratos existentes.

## 2. Reglas de seguridad

5. **Cero secretos en el bundle cliente:** Ninguna clave privada (`SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PAYPAL_CLIENT_SECRET`, `GEMINI_API_KEY`, credenciales SMTP) puede usar el prefijo `VITE_` ni exponerse en respuestas HTTP.
6. **Cabeceras de seguridad obligatorias:** `server.ts` mantiene `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy` y `Strict-Transport-Security` (en producción), además de `app.disable('x-powered-by')`.
7. **Validación y calificación autoritativa en servidor:** Ningún puntaje (evaluación de técnicos en `/api/technicians/apply`), precio, rol o verificación de mayoría de edad (+18) enviado por el cliente es confiable; el servidor recalcula y valida en backend y/o SQL.
8. **Rate limiting en endpoints públicos y sensibles:** Las rutas `/api/ai`, `/api/payments` (excepto `/stripe/webhook`), `/api/tickets`, `/api/technicians/apply` y rutas admin deben mantener limitadores de tasa explícitos.
9. **Autoría humana en Git:** Todos los commits y PRs pertenecen al usuario configurado en Git; queda prohibido añadir `Co-Authored-By` de IA o pies generados automáticamente.

## 3. Política de autenticación

10. **Operadores por JWT + membresía activa:** Toda ruta de operador (`/api/operator/*`, `/api/admin/*`, `/api/telemetry/*`, `/api/ai/report`, `/api/ai/assistant`) debe pasar por `requireOperatorAuth`, que valida el Bearer JWT contra `supabase.auth.getUser` y exige membresía activa en `organization_members` (o `profiles.role === 'admin'`). Acciones administrativas exigen además `requireAdminOrOwnerRole` (`owner` o `admin`).
11. **Aislamiento de salas anónimas de cliente:** Los clientes sin cuenta acceden a `/sesion/[ticket_code]` únicamente con `ticket_code` + `client_session_token` (64 chars hex criptográficos), validados con comparación en tiempo constante (`safeTokenEquals`) en servidor y `is_client_room_authorized` en RLS.
12. **Onboarding técnico tokenizado:** Las invitaciones a técnicos aprobados almacenan únicamente el hash SHA-256 del token (`invite_token_hash`) con expiración obligatoria (`invite_expires_at`) y uso único (`invite_used_at`).
13. **Aislamiento estricto del modo sandbox:** El bypass de autenticación sandbox (`x-demo-role` y almacén en RAM) solo puede activarse cuando `NODE_ENV !== 'production'` y `PAYMENTS_MODE === 'sandbox'` sin Supabase configurado.

## 4. Política de pagos

14. **Precios autoritativos en servidor:** Todo cobro Stripe o PayPal calcula su monto exclusivamente mediante `getAuthoritativePrice` en servidor; cualquier discrepancia de moneda (`USD`), `amount_total`, `service_tier`, `billing_mode` o `ticketCode` rechaza la transacción.
15. **Entorno `live` obligatorio en producción:** En `NODE_ENV=production`, `PAYMENTS_MODE` debe ser `'live'` y PayPal debe operar con `PAYPAL_MODE=live`; de lo contrario `/api/payments/*` responde `503`.
16. **Verificación criptográfica de webhooks:** `/api/payments/stripe/webhook` recibe cuerpo crudo (`express.raw`) y valida `stripe-signature` con `stripe.webhooks.constructEvent` antes de mutar estado.
17. **Ledger inmutable y split de comisiones:** Todo pago verificado (`markTicketPaid`) debe registrar de forma idempotente una fila en `public.payments` (clave única `(provider, provider_reference)`) calculando `commission_percent` (`65 | 75 | 80 | 85`), `technician_payout_usd` y `platform_fee_usd` a 2 decimales exactos. Los reembolsos (`charge.refunded`) y disputas CSAT deben reflejarse en `public.payments.status` (`refunded` / `disputed`).

## 5. Estándares TypeScript

18. **Tipado estricto sin excepciones silenciosas:** `tsconfig.json` mantiene `"strict": true`, `"noEmit": true` y `"moduleResolution": "bundler"`. El comando `npm run lint` (`tsc --noEmit`) debe finalizar con 0 errores antes de cualquier commit.
19. **Cero `any` injustificados en contratos nuevos:** Nuevos módulos en `src/server/`, `src/services/` y `src/utils/` deben definir interfaces/tipos explícitos y validar entradas externas (`unknown`) antes de operar sobre ellas.

## 6. Requisitos de testing

20. **Suite verde obligatoria:** `npm test` debe pasar al 100% (`0` fallos) antes de abrir o mergear un PR.
21. **Compatibilidad multiplataforma (Windows + Linux):** Ningún test puede invocar binarios locales asumiendo rutas POSIX (como `./node_modules/.bin/tsx`); los subprocesos deben lanzarse con `process.execPath` (`--import tsx`) o resolución portátil.
22. **Cobertura de lógica crítica:** Todo cambio en cálculo de precios, comisiones, RBAC, validación +18, parseo de rutas o calificación de evaluaciones debe incluir pruebas unitarias deterministas ejecutadas por `npm test`.

## 7. Uso obligatorio de ramas y PR

23. **Rama `main` cerrada:** Ningún cambio de código, esquema o documentación del arnés se commitea directamente en `main`.
24. **Convención de ramas y PR:** Cada tarea se desarrolla en una rama dedicada (`feat/*`, `fix/*`, `chore/*`, `docs/*`) y se integra mediante Pull Request revisable.

## 8. Restricciones sobre cambios en `server.ts`

25. **Prohibido agrandar el monolito con lógica nueva:** `server.ts` supera las 3,300 líneas; toda lógica de negocio nueva (p. ej. cálculos financieros, validadores, integraciones externas) debe extraerse en módulos dedicados dentro de `src/server/` con sus propias pruebas unitarias, dejando en `server.ts` únicamente el enrutado HTTP y la composición.
26. **Orden intangible de middlewares críticos:** El middleware `express.raw` para `/api/payments/stripe/webhook` debe permanecer siempre antes de `express.json`; las cabeceras de seguridad y el middleware de modo de pagos no pueden relajarse ni reordenarse detrás de rutas públicas.

## 9. Reglas para Supabase y RLS

27. **RLS habilitado por defecto:** Toda tabla nueva en `public.*` debe ejecutar `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` y definir políticas explícitas para `authenticated` y/o `anon`.
28. **Privilegios mínimos por columna (`GRANT`):** Los roles `anon` y `authenticated` solo reciben `SELECT`/`UPDATE`/`INSERT` sobre columnas explícitas; `client_session_token` permanece inaccesible por `SELECT` directo a `authenticated` y `anon` tiene prohibido `INSERT` directo en `tickets`.
29. **Funciones `SECURITY DEFINER` endurecidas:** Toda función RPC privilegiada (`claim_ticket_atomically`, `update_ticket_as_staff`, `admin_reassign_ticket`, `handle_new_user`) debe declarar `SET search_path = pg_catalog, public`, validar `auth.uid()` y verificar membresía/rol en `organization_members` o `is_org_admin()`.
30. **Migraciones incrementales únicamente:** Todo cambio de esquema se agrega como un nuevo archivo fechado en `supabase/migrations/` (manteniendo `supabase/schema.sql` alineado como referencia), sin editar retroactivamente migraciones ya aplicadas en producción.

## 10. Criterios para cambios ASDD vs FTD

31. **Cuándo usar FTD (Fast-Track Development):** Cambios acotados a un único dominio o módulo sin impacto cruzado (ajustes de UI, correcciones de tests, documentación, refactors locales, bugs aislados sin cambio de esquema ni contratos de seguridad).
32. **Cuándo es obligatorio ASDD (Agent Spec-Driven Development):**
    - Cambios en autenticación, RBAC o políticas RLS / funciones `SECURITY DEFINER`.
    - Cambios en flujos de pago, webhooks, precios, reembolsos o ledger (`public.payments`).
    - Nuevas migraciones SQL o alteraciones de contratos compartidos entre `src/`, `server.ts` y Supabase.
    - Funcionalidades multi-vista o decisiones técnicas acopladas que afecten a más de una capa del sistema.

---

## Definition of Done (barra de merge)

- [ ] `npm run lint` (`tsc --noEmit`) pasa con 0 errores.
- [ ] `npm test` pasa al 100% en el entorno local.
- [ ] `npm run build` compila el bundle de producción sin errores cuando hay cambios en frontend o `vite.config.ts`.
- [ ] Cambios en `server.ts` / `src/server/` mantienen paridad con `Dockerfile` y no exponen secretos ni modos sandbox en producción.
- [ ] Cambios en Supabase incluyen migración en `supabase/migrations/`, RLS y `GRANT` mínimos verificados.
- [ ] Trabajo realizado en rama dedicada con PR listo y decisiones relevantes registradas en `02-DOCS/wiki/harness/decisions.md`.

## Registro de enmiendas (append-only)

| Fecha | Versión | Cambio | Motivo |
| :--- | :--- | :--- | :--- |
| 2026-11-30 | draft | Borrador generado por `rsc onboard`. | Base inicial del arnés SDD. |
| 2026-11-30 | v1.0.0 | Constitución completa de Remote Support 365 (32 principios, DoD y criterios ASDD/FTD). | Ratificación inicial alineada con arquitectura, seguridad, pagos, Supabase y testing del proyecto. |
