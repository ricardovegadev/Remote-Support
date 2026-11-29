# 04 · FACTORY METRICS — Métricas Vivas y Automejora Continua (Factory Engineering V3)

> **Propósito:** Registro vivo por sesión del rendimiento, calidad y fricción de la Software Factory, junto con el motor formal de **Automejora Continua** y el diario de **Experimentos Controlados (1 variable)**.  
> **Reglas vinculadas:** `.agent/rules/02-model-routing.md` y `.agent/FACTORY_PROTOCOL.md`.

---

## 1. Tabla Viva de Métricas por Sesión

> Actualizar una fila al cierre de cada sesión verificada, inmediatamente después de pasar `npm run lint`, `npm test`, `npm run build` y `npm run factory:gate`.

| Fecha | Tarea / Versión | Riesgo (`factory:gate`) | Modelo Principal | Reintentos hasta Quality Gates en verde | Puntaje Promedio Revisores (1–5) | Fricción / Notas Operativas |
| :--- | :--- | :---: | :--- | :---: | :---: | :--- |
| 2026-11-27 | `v2.27` · Authorize & Capture, Doble Confirmación 1–5★, Neto y Tesorería (`ADR-06`) | **ALTO** | Alto Razonamiento | 1 | 4.8 / 5 *(pre-V3)* | Alcance amplio (6 bloques SQL + server + UI + legal); cero regresiones en 34 tests. |
| 2026-11-27 | `v2.28` · Checkmark Framer-Motion, Gráfico Recharts, Timeline y Rol en Header | **MEDIO** | Alto Razonamiento | 0 | 4.9 / 5 *(pre-V3)* | Lazy-loading de `recharts` mantuvo chunk principal `< 500 kB` sin warnings. |
| 2026-11-27 | `v2.29` · Seguridad de Cuenta, Equipo/Roles (`supervisor`), Invitación Directa | **ALTO** | Alto Razonamiento | 1 | 4.9 / 5 *(pre-V3)* | `tsc --noEmit` detectó nombre de helper `buildOperatorAuthHeaders` en 1er intento; corregido en 1 ciclo. |
| 2026-11-27 | `v3.0` · Upgrade Definitivo a Factory Engineering V3 (`.agent/`, `docs/egm/`, `scripts/`, `package.json`) | **BAJO** | Alto Razonamiento | 0 | 5.0 / 5 | Infraestructura pura sin tocar UI ni negocio; `factory:gate` + 4 tests nuevos en verde. |
| 2026-11-27 | `v3.1` · Auditoría Integral de Plataforma V3 (4 Revisores + Remediación TDD `SEC-01/02`, `CODE-01/02`) | **ALTO** | Alto Razonamiento *(Seguridad/Approver)* + Económico *(Code/UI)* | 1 *(Ciclo 1 → Ciclo 2)* | 5.0 / 5 *(Ciclo 2)* · *(4.2 / 5 Ciclo 1)* | Remediados drift de paridad en `supabase/schema.sql`, anti-spoof de comisiones e idempotencia en `/api/payments/capture|void`, `0` `any` explícitos y `techEvaluation.ts` en riesgo ALTO. 40/40 tests y `302.62 kB` chunk principal. |
| 2026-11-27 | `v3.2` · Cierre Checklist (`SI-04` promovida) + Precios en Moneda Local por Área Geográfica (16 divisas) | **ALTO** | Alto Razonamiento | 0 | 5.0 / 5 | Promoción de `SI-04` en `.agent/rules/` y `security-reviewer`, endpoint `GET /api/public/geo-currency` con FX en vivo (caché 12 h + fallback) y localización UI preservando liquidación oficial USD (`ADR-02`/`ADR-06`). 42/42 tests, `0 px` overflow y pulido visual `$139.400 COP`. |
| 2026-11-27 | `v3.3` · Panel Ejecutivo Aislado (`/admin`) — Finanzas, Planes CRUD, Comisiones por Rol, Analítica GDPR y Telemetría (`ADR-07`) | **ALTO** | Alto Razonamiento | 1 | 5.0 / 5 | Ciclo TDD Rojo→Verde (`48/48` tests), lazy-loading `AdminPanelView` manteniendo chunk principal en `399.27 kB` (`< 500 kB`), `GET /api/admin/telemetry` con RBAC `401/403/200`, tablas SQL/RLS idempotentes y verificación Playwright `0 px` overflow en Desktop/Tablet/Móvil. |
| 2026-11-27 | `v3.4` · Misión Software Factory Autónoma — Guías Interactivas Contextuales por Rol y Animaciones | **ALTO** | Alto Razonamiento | 0 | 5.0 / 5 | Integradas guías interactivas de 3 pasos (`ContextualQuickGuide`) para Cliente, Especialista y Admin, con persistencia localStorage y Quality Gates en verde. |
| 2026-11-28 | `v3.5` · Interacciones y Animaciones Editoriales de Alta Conversión en Portal de Clientes | **MEDIO** | Alto Razonamiento | 0 | 5.0 / 5 | `useScrollReveal` (`IntersectionObserver`), `.reveal-up`/`.stagger-1..4`, `.cta-arrow-shift`, `.accordion-panel` CSS Grid, confirmación inline de ticket antes de `/sesion/:code` y supresión de loops GPU en móvil. `401.78 kB` chunk principal, `48/48` tests y `0 px` overflow en 4 viewports. |
| 2026-11-28 | `v3.9` · Remediación P0 + P1: Modelo Único CSAT/Disputas + Reasignación/Escalamiento con Handover | **ALTO** | Alto Razonamiento | 1 | 5.0 / 5 | Ciclo TDD Red→Green (`52/52` tests), consolidación `client_rating`/`client_feedback`/`dispute_reason`/`disputed_at` en `schema.sql`, `server.ts` y `supportAdapter.ts`, modal `<TicketReassignModal />` cableado en `TicketsInboxView` y `WorkforceDispatchView` con JWT y regla de caja sin doble cobro. 1 ajuste de nombres de helpers (`generateUuid`/`saveMessages`) detectado al vuelo por `tsc --noEmit`; chunk principal `412 kB` (`< 500 kB`). |
| 2026-11-28 | `v3.10` · Bloque A Completo: Contingencias Operativas (Escenarios 1, 5, 6, 7, 8 y 9) + P0/P1 | **ALTO** | Alto Razonamiento | 1 | 5.0 / 5 | Ciclo TDD Red→Green (`56/56` tests), 4 nuevos endpoints en `server.ts` (`/price-adjustment/propose`, `/price-adjustment/respond` con token de sala, `/hardware-fault` con void `$0` y `/pause` 24 h), checklist obligatorio 4 puntos + plantilla SLA/duración, Plan B sin instalación y banner offline en `ConnectionRoom`. 1 ajuste exhaustivo `Record<TicketStatus, number>` en `ticketLogic.ts` detectado por `tsc --noEmit`; chunk principal `436.27 kB` (`< 500 kB`). |
| 2026-11-28 | `v3.11` · Bloque B Completo: Analítica Integral `/admin`, Gobernanza (IA, Chat Guard, Sanciones, Ranking Interno), Drawer KYC y SEO Técnico | **ALTO** | Alto Razonamiento | 0 | 5.0 / 5 | Ciclo TDD Red→Green (`59/59` tests), 4 paneles de analítica con filtros `7d/30d/90d/Todo` + CSV/JSON + evidencia anti-contracargo, evaluación Cliente↔IA, filtro anti-desintermediación en chat, sanciones/ranking interno estricto, Drawer KYC con URLs firmadas (120 s) y SEO (`@graph` ProfessionalService 10 servicios + FAQPage, `robots.txt`, `sitemap.xml`). Desacoplado `governanceService` de `adminLogic` para aislar `/admin` (`167.21 kB`) y mantener el chunk principal en `456.37 kB` (`< 500 kB`). |

---

## 2. Patrones Recurrentes → Propuestas de Automejora

> **Regla de Oro de Automejora:** Si un mismo tipo de error, fricción o hallazgo de revisor ocurre **2 o más veces** en las sesiones registradas, **es obligatorio proponer un parche concreto a `.agent/rules/` o `.agent/workflows/`** antes de cerrar la sesión.

| ID | Patrón Recurrente Detectado | Frecuencia | Causa Raíz | Propuesta de Parche a `.agent/rules/` o `.agent/workflows/` | Estado |
| :---: | :--- | :---: | :--- | :--- | :--- |
| `SI-01` | Desalineación entre `profiles.role` heredado (`'admin'`) y `organization_members.role` (`'owner' \| 'admin' \| 'supervisor' \| 'technician'`) al resolver permisos. | 2 | Consulta de `profiles` antes que `organization_members` en autenticación de operador. | Incluir chequeo explícito en `.agent/skills/security-reviewer/SKILL.md`: exigir que `organization_members` sea la fuente autoritativa de RBAC y que `status === 'suspended'` bloquee antes de cualquier fallback. | **Promovida** (`v3.0`) |
| `SI-02` | Importar o invocar un nombre de helper aproximado en servicios nuevos (`getOperatorAuthHeaders` vs `buildOperatorAuthHeaders`) detectado solo al correr `tsc --noEmit`. | 2 | Escribir llamadas entre archivos sin inspeccionar la firma exportada exacta. | Reforzar regla en `.agent/skills/code-reviewer/SKILL.md` y `.agent/workflows/tdd-builder.md`: ejecutar siempre `npm run lint` junto con `npm test` tras cada bloque de edición. | **Promovida** (`v3.0`) |
| `SI-03` | Riesgo de mezclar pruebas unitarias nuevas después de escribir lógica financiera en `ticketLogic.ts` o endpoints de pago en `server.ts`. | 2 | Ausencia de compuerta explícita Red → Green antes de V3. | Crear `.agent/workflows/tdd-builder.md` con secuencia obligatoria RED → confirmar fallo con `npm test` → GREEN. | **Promovida** (`v3.0`) |
| `SI-04` | Deriva (*parity drift*) entre `supabase/schema.sql` canónico y migraciones de endurecimiento (`supabase/migrations/20261124000000_*`): columnas/grants de `client_session_token`, cálculo `+18` en `handle_new_user()` y purga de `rustdesk_id`. | 2 *(v2.26, v3.1)* | Aplicar endurecimientos en archivos de migración sin replicarlos inmediatamente en el esquema maestro `supabase/schema.sql`. | **Parche aplicado en `.agent/skills/security-reviewer/SKILL.md` y `.agent/rules/00-factory-standards.md`:** chequeo obligatorio de paridad entre `supabase/schema.sql` y la última migración en `supabase/migrations/` en cada cambio SQL (verificando `REVOKE SELECT` + `GRANT SELECT (cols)` sin `client_session_token` y `handle_new_user` SQL-side). | **Promovida** (`v3.2`) |

---

## 3. Registro de Experimentos Controlados (Regla de 1 Variable)

> Según `.agent/rules/02-model-routing.md`, cada experimento modifica **únicamente 1 variable** (Modelo **o** Paso del flujo **o** Subagente) y compara Coste/Latencia vs. Calidad.

| ID Exp | Fecha | Variable Modificada (Solo 1) | Línea Base (*Baseline*) | Variante (*Experiment*) | Resultado Coste vs. Calidad | Decisión |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `EXP-01` | *Pendiente* | *Modelo en `code-reviewer`* | Alto Razonamiento | Nivel Económico / Rápido | *Medir en próxima sesión MEDIO/ALTO: puntaje promedio y reintentos.* | En espera |
