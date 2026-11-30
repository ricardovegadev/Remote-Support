# Checklist y Expediente para Revisión Legal — Remote Support 365

**Fecha de preparación:** 29 de noviembre de 2026  
**Estado:** Borrador técnico-operativo para revisión de abogado especialista en derecho digital, comercio electrónico, protección de datos y modelos marketplace.  
**Nota de alcance:** `src/components/LegalDocsModal.tsx` **no** ha sido modificado todavía; los textos legales definitivos en español y su versión en inglés se publicarán únicamente tras la validación jurídica de este documento (previsto en Fase 3 · Entrega 2).

---

## 1. Modelo de negocio y arquitectura real a reflejar en los contratos

- **Naturaleza de la plataforma:** Marketplace bajo demanda de soporte técnico remoto (modelo tipo Uber).
- **Relación con técnicos:** La plataforma **NO emplea** a los especialistas; actúan como contratistas independientes que se postulan, aprueban KYC + evaluación técnica y atienden tickets de forma voluntaria.
- **Flujo de pago:** Pre-autorización bancaria (`Stripe` con `capture_method: 'manual'` / `PayPal` con `intent: 'AUTHORIZE'`), captura únicamente tras confirmación del cliente o resolución verificada, y liberación a `$0 USD` en caso de no resolución o fallo físico de hardware confirmado.
- **Asistente IA de autoayuda:** Pre-clasificación segura previa al pago, limitada a guías reversibles revisadas editorialmente (`reviewed[lang] === true`) con escalamiento automático ante casos de alto riesgo y aviso explícito *"La IA puede equivocarse. Tú decides cada paso."*

---

## 2. Lista de verificación de 10 puntos para el abogado

| # | Área legal | Qué debe validar / redactar el abogado | Riesgo si queda sin definir |
|---|---|---|---|
| **1** | **Razón social, domicilio y jurisdicción** | Definir entidad operadora oficial, RUC/Tax ID, domicilio legal, correo legal de notificaciones (`legal@...`), ley aplicable y fuero/arbitraje. | Nulidad de cláusulas de foro y sanciones administrativas por falta de identificación del proveedor. |
| **2** | **Rol de intermediación (Marketplace vs. Empleador)** | Delimitar claramente que Remote Support 365 es un intermediario tecnológico y los técnicos son prestadores independientes; fijar régimen fiscal/facturación de comisión y liquidación neta. | Riesgo de recalificación laboral y responsabilidad solidaria ilimitada. |
| **3** | **Términos de pre-autorización, garantía $0 y disputas** | Validar plazos de vigencia de retenciones Stripe/PayPal (hasta 7 días estándar en tarjetas), condiciones objetivas de captura/liberación, ajuste de tarifa consentido por el cliente y procedimiento de contracargos. | Pérdida de disputas bancarias (chargebacks) y reclamos por publicidad engañosa. |
| **4** | **Consentimiento de acceso remoto (RustDesk)** | Validar cláusula de consentimiento informado previo a sesión remota: control visualizado en todo momento, facultad del cliente de revocar/cerrar sesión instantáneamente y prohibición de solicitar contraseñas bancarias o códigos 2FA. | Responsabilidad civil/penal por acceso no autorizado o daños indirectos. |
| **5** | **Descargo de responsabilidad del Asistente IA** | Aprobar cláusula que aclare que la autoayuda IA es orientativa y gratuita, no constituye diagnóstico infalible ni garantía técnica, y excluye casos de alto riesgo (malware, pérdida de archivos, fallo de disco, datos bancarios). | Reclamos por daños derivados de pasos ejecutados voluntariamente por el usuario. |
| **6** | **Base legal y política de privacidad (LOPDP / GDPR / CCPA)** | Validar bases de legitimación (ejecución contractual, obligación legal/fiscal, consentimiento explícito para cookies opcionales y marketing) y transferencias internacionales de datos hacia EE. UU./UE. | Multas regulatorias por falta de base legal o transferencias sin salvaguardas (SCC/DPF). |
| **7** | **Plazos reales de retención y borrado automatizado** | Fijar plazos exactos de retención por categoría de dato (tickets, chats, logs de auditoría, pagos/facturación, KYC de técnicos, contadores IA) para implementar tareas automáticas de purga alineadas 1:1 con el texto legal. | Incumplimiento de principio de limitación del plazo de conservación (Art. 5.1.e GDPR / LOPDP) o declaración falsa. |
| **8** | **Minimización de datos: reemplazo de fecha de nacimiento por `+18`** | Aprobar sustitución de `client_birth_date` por declaración jurada/checkbox `+18` en clientes, manteniendo fecha de nacimiento e identificación únicamente en KYC de técnicos. | Recolección excesiva de datos personales innecesarios para la finalidad del servicio. |
| **9** | **Procedimiento ARCO / DSR (acceso, rectificación, supresión, portabilidad)** | Validar el flujo actual con verificación OTP por correo, plazos de respuesta legal y alcance real de anonimización (qué tablas se anonimizan vs. qué registros contables/fiscales deben conservarse bloqueados). | Incumplimiento de solicitudes de supresión o borrado indebido de evidencia fiscal obligatoria. |
| **10** | **Estrategia bilingüe (ES / EN) y control de versiones** | Aprobar publicación de traducción informativa al inglés con cláusula de prevalencia del español, esquema de versionado (`terms_version`) y auditoría del idioma mostrado (`terms_language`). | Conflictos de interpretación entre versiones idiomáticas en disputas internacionales. |

---

## 3. Detalle técnico de los 4 puntos críticos de auditoría

### 3.1. Subprocesadores reales actualmente integrados en el código

El código de producción utiliza los siguientes proveedores externos que deben figurar explícitamente en la Política de Privacidad y en el DPA (Data Processing Addendum):

1. **Google Cloud (Cloud Run & Balanceador L7)**
   - **Rol:** Infraestructura de cómputo donde se aloja la aplicación web y la API (`server.ts`).
   - **Datos tratados:** Tráfico HTTPS, IP real del cliente (resuelta tras `TRUST_PROXY_HOPS = 1`), metadatos técnicos de petición y logs operativos.
2. **Supabase (PostgreSQL, Auth, RLS, Storage)**
   - **Rol:** Base de datos relacional principal, autenticación de operadores/técnicos/clientes y almacenamiento de archivos (adjuntos de tickets y documentos KYC de técnicos).
   - **Datos tratados:** Perfiles, tickets, mensajes de sala, auditoría, registros de pre-autorización/pago, solicitudes KYC y contadores de cuota IA (`ai_assistant_usage_counters`, usando hash SHA-256 de IP y no IP en claro).
3. **Google Gemini API (`@google/genai`)**
   - **Rol:** Asistente de autoayuda guiada (`/api/ai/receptionist`), generador de reporte técnico (`/api/ai/report`) y copiloto del técnico (`/api/ai/assistant`).
   - **Datos tratados:** Descripción del problema técnico, sistema operativo, categoría y respuestas de seguimiento. **No** se envían números de tarjeta ni contraseñas; un pre-clasificador determinista bloquea casos con datos bancarios o cuentas comprometidas antes de invocar al modelo.
4. **Stripe**
   - **Rol:** Procesador de pagos con tarjeta bajo modalidad de pre-autorización manual (`capture_method: 'manual'`), captura o liberación y webhooks firmados.
   - **Datos tratados:** Datos de pago tokenizados, correo del cliente, monto e identificador de ticket (`ticket_code`). La plataforma nunca almacena PAN ni CVV.
5. **PayPal**
   - **Rol:** Procesador alternativo de pagos bajo modalidad de autorización (`intent: 'AUTHORIZE'`), captura/anulación (`void`) y webhooks verificados.
   - **Datos tratados:** Orden de pago, autorización, correo de cuenta PayPal y referencia del ticket.
6. **Resend (`src/server/transactionalEmailService.ts`)**
   - **Rol:** Proveedor oficial de correo transaccional (notificaciones de recuperación de sesión, despacho de tickets y avisos operativos vía `RESEND_API_KEY`).
   - **Datos tratados:** Dirección de correo del destinatario, nombre y contenido transaccional (incluyendo enlace de recuperación con token).
7. **Nota importante sobre Gmail SMTP (`src/server/gmailService.ts`):**
   - Actualmente el repositorio también contiene un módulo de envío vía SMTP de Gmail (`GMAIL_USER` / `GMAIL_APP_PASSWORD`) usado para códigos OTP de privacidad ARCO, confirmaciones iniciales de ticket y correos de aprobación/rechazo de técnicos.
   - **Recomendación para el abogado y operación:** Decidir si se divulga Google Workspace / Gmail como subprocesador adicional o si se migra todo el envío a Resend antes de lanzar a producción pública para simplificar el listado de subprocesadores y mejorar entregabilidad (SPF/DKIM/DMARC).
8. **Aclaración técnica sobre RustDesk (acceso remoto):**
   - Remote Support 365 enlaza la descarga oficial del cliente de escritorio RustDesk y **no** integra credenciales permanentes ni acceso desatendido.
   - **Punto que debe confirmar el abogado junto con arquitectura:** Si en producción los clientes usan los servidores públicos de relay de RustDesk (`rustdesk.com`) o un servidor relay propio autoalojado (`hbbs`/`hbbr`). En ambos casos, la sesión está cifrada de extremo a extremo y el `rustdesk_id` temporal guardado en el ticket se purga automáticamente al resolverse el caso.

---

### 3.2. Brecha exacta entre el texto de retención y lo que hoy hace realmente el código

Para evitar cualquier declaración inexacta frente a usuarios o reguladores, se documenta el estado real del repositorio a la fecha:

- **Qué dice actualmente `src/components/LegalDocsModal.tsx` (líneas 153–168):**
  - El texto actual fue redactado con honestidad operativa indicando que **aún no existe un borrado automático programado** y que los plazos exactos están pendientes de definición formal.
- **Qué existe REALMENTE implementado hoy en el código:**
  1. **NO existe ningún proceso automático (cron / `pg_cron` / Cloud Scheduler)** que purgue por antigüedad las tablas `tickets`, `ticket_messages`, `audit_logs`, `profiles`, `payments`, `ai_assistant_usage_counters` ni los archivos KYC en Supabase Storage.
  2. **Único borrado automático activo:** La función RPC `update_ticket_as_staff` (`supabase/migrations/20261124000000_launch_hardening_and_parity.sql`) limpia automáticamente el campo temporal `rustdesk_id = null` cuando un ticket pasa a estado resuelto/cerrado.
  3. **Anonimización manual a solicitud del titular (ARCO con OTP):** Existen los endpoints `POST /api/privacy/otp/request`, `POST /api/privacy/export` y `POST /api/privacy/erase` (`server.ts`) que permiten al cliente verificar su correo con un OTP de un solo uso y solicitar exportación JSON o anonimización de sus tickets.
     - **Alcance real actual de `/api/privacy/erase`:** Sobrescribe en `public.tickets` los campos `client_name`, `client_email`, `client_birth_date`, `rustdesk_id`, `marketing_opt_in` y marca `anonymized_at`.
     - **Tablas que NO se anonimizan ni borran hoy automáticamente en ese flujo:** `ticket_messages` (si el cliente escribió datos personales dentro del chat), `audit_logs`, `payments` / `payment_records`, `auth.users` y `technician_applications` (documentos KYC).
- **Decisión jurídica requerida:**
  - Confirmar el cuadro oficial de retención (por ejemplo: `rustdesk_id` = purga inmediata al cerrar; chats operativos y borradores = X meses; tickets anonimizados = X meses; comprobantes de pago/comisiones fiscales = 5 a 7 años según normativa tributaria; documentos KYC de técnicos rechazados vs. aprobados = X días/años; `ai_assistant_usage_counters` = 30 días).
  - Una vez aprobado por el abogado, ingeniería implementará los jobs automáticos de purga y actualizará la Política de Privacidad exactamente a la par del código.

---

### 3.3. Reemplazo de fecha de nacimiento completa del cliente por declaración `+18`

- **Situación actual:** El flujo de creación de ticket del cliente solicita `client_birth_date` (fecha de nacimiento exacta) únicamente para validar que el solicitante sea mayor de edad (`>= 18` años).
- **Análisis de minimización de datos (Art. 5.1.c GDPR / Art. 10 LOPDP):**
  - La fecha de nacimiento completa es un dato de alto valor para suplantación de identidad y no resulta estrictamente necesaria para prestar soporte técnico remoto a un consumidor.
- **Propuesta técnica para validación legal:**
  1. **Portal de clientes y tickets:** Reemplazar el campo de fecha de nacimiento completa por una casilla obligatoria de declaración expresa: *"Confirmo que soy mayor de 18 años y tengo capacidad legal para autorizar esta sesión remota"*, guardando únicamente un booleano (`is_adult_confirmed: true`) y su marca temporal (`age_confirmed_at`).
  2. **Onboarding / KYC de técnicos contratistas:** **Mantener** la recolección de fecha de nacimiento completa y verificación documental (ID oficial) exclusivamente en `technician_applications`, donde sí existe necesidad legal, fiscal y de verificación de identidad (prevención de fraude y pagos a contratistas).
- **Pregunta concreta al abogado:** ¿Aprueba eliminar `client_birth_date` del formulario público de clientes y sustituirlo por declaración `+18`, manteniendo fecha de nacimiento completa solo para KYC de técnicos?

---

### 3.4. Estrategia para publicar los textos legales en inglés (previsto para Entrega 2)

En la Fase 3 · Entrega 1 se habilita el selector `ES / EN` en el portal público y el asistente IA, manteniendo `LegalDocsModal.tsx` intacto hasta recibir revisión jurídica. Para **Entrega 2** proponemos el siguiente esquema:

1. **Traducción informativa con cláusula de prevalencia:**
   - Mostrar al usuario que navega en `EN` una versión clara en inglés de Términos de Servicio, Política de Privacidad, Política de Cookies y Consentimiento de Acceso Remoto, encabezada con un aviso visible:
     > *"This English version is provided for your convenience. In the event of any discrepancy or legal dispute, the Spanish version governs and prevails."*
2. **Versionado y trazabilidad de aceptación:**
   - Registrar en base de datos y auditoría al crear tickets o cuentas:
     - `terms_version` (ej. `2026-12-v1`)
     - `terms_language` (`'es'` o `'en'`)
     - `terms_accepted_at` (timestamp UTC)
3. **Validación previa a publicación:**
   - No publicar los textos en inglés como vinculantes sin visto bueno expreso del abogado sobre jurisdicción, limitación de responsabilidad y garantías de consumidor aplicables en EE. UU. / mercados angloparlantes.

---

## 4. Próximos pasos tras la revisión del abogado

1. Completar los datos societarios y la matriz de retención oficial de la Sección 2 y 3.2.
2. Confirmar la aprobación del cambio `client_birth_date` → declaración `+18` para clientes.
3. Aprobar la cláusula de prevalencia del español para la traducción al inglés en `LegalDocsModal.tsx` (Fase 3 · Entrega 2).
4. Autorizar el plan de implementación de purgas automáticas alineadas al cuadro de retención aprobado.
