import React, { useState } from 'react';
import {
  BookOpen,
  Code2,
  Database,
  KeyRound,
  Layers,
  Layout,
  Lock,
  Server,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type { DevAccessScope, DevDocsSection } from '../../types/support';
import { canAccessDevDocsSection } from '../../utils/rbac';

interface ScopeOption {
  id: DevAccessScope;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SCOPE_OPTIONS: ScopeOption[] = [
  {
    id: 'full_owner',
    label: 'Owner Global',
    shortLabel: 'Owner',
    description: 'Visión técnica completa de arquitectura, API, BD, frontend y memoria.',
    icon: ShieldCheck,
  },
  {
    id: 'dev_backend',
    label: 'Especialista Backend',
    shortLabel: 'Backend',
    description: 'Express BFF, contratos HTTP, variables de servidor y guardrails RBAC.',
    icon: Server,
  },
  {
    id: 'dev_frontend',
    label: 'Especialista Frontend',
    shortLabel: 'Frontend',
    description: 'React 19, Tailwind v4, contratos API cliente, WCAG AA y lazy routes.',
    icon: Layout,
  },
  {
    id: 'dev_db',
    label: 'Especialista Base de Datos',
    shortLabel: 'Base de Datos',
    description: 'PostgreSQL Supabase, políticas RLS, RPC atómicas y migraciones.',
    icon: Database,
  },
];

const ENV_MATRIX: Array<{
  name: string;
  domain: 'backend' | 'db' | 'frontend';
  requiredInProd: boolean;
  purpose: string;
}> = [
  {
    name: 'SUPABASE_URL',
    domain: 'db',
    requiredInProd: true,
    purpose: 'Endpoint del proyecto Supabase utilizado exclusivamente en el servidor.',
  },
  {
    name: 'SUPABASE_SERVICE_ROLE_KEY',
    domain: 'db',
    requiredInProd: true,
    purpose: 'Clave privilegiada solo servidor para RPCs, auditoría y validación RLS.',
  },
  {
    name: 'VITE_SUPABASE_URL',
    domain: 'frontend',
    requiredInProd: true,
    purpose: 'URL pública de Supabase para Auth cliente y Realtime acotado a sala.',
  },
  {
    name: 'VITE_SUPABASE_ANON_KEY',
    domain: 'frontend',
    requiredInProd: true,
    purpose: 'Clave anónima sujeta estrictamente a políticas RLS en PostgreSQL.',
  },
  {
    name: 'STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET',
    domain: 'backend',
    requiredInProd: true,
    purpose: 'Pre-autorización (manual capture), captura 48h, void $0 y firma de webhooks.',
  },
  {
    name: 'PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET / PAYPAL_MODE',
    domain: 'backend',
    requiredInProd: false,
    purpose: 'Órdenes y captura PayPal OAuth2 con verificación server-side.',
  },
  {
    name: 'GEMINI_API_KEY',
    domain: 'backend',
    requiredInProd: true,
    purpose: 'Triaje IA (gemini-2.5-flash) exclusivamente desde el BFF Express.',
  },
  {
    name: 'GMAIL_USER / GMAIL_APP_PASSWORD',
    domain: 'backend',
    requiredInProd: true,
    purpose: 'Correos transaccionales (OTP ARCO, recuperación 24h, onboarding técnico).',
  },
  {
    name: 'APP_URL / TRUST_PROXY',
    domain: 'backend',
    requiredInProd: true,
    purpose: 'Previene Host Header Injection y fija origen canónico en Cloud Run.',
  },
];

const API_CONTRACTS: Array<{
  domain: string;
  endpoints: string[];
  auth: string;
}> = [
  {
    domain: 'Triaje IA y Asistente',
    endpoints: [
      'POST /api/ai/receptionist',
      'POST /api/ai/assistant',
      'POST /api/ai/report',
      'POST /api/ai/interactions',
    ],
    auth: 'Rate-limit anti-spoofing IP + cuota persistente + filtro de seguridad',
  },
  {
    domain: 'Tickets, Sala Segura y Marketplace',
    endpoints: [
      'POST /api/tickets',
      'GET /api/tickets/:code/room',
      'POST /api/tickets/:code/claim',
      'GET /api/operator/ticket-pool',
      'POST /api/tickets/:code/heartbeat',
      'POST /api/tickets/:code/resume',
    ],
    auth: 'Token criptográfico 64-hex (x-ticket-token) para cliente · Bearer Supabase para operadores',
  },
  {
    domain: 'Pagos Authorize / Capture / Void $0',
    endpoints: [
      'POST /api/payments/stripe/create-session',
      'GET /api/payments/stripe/verify-session',
      'POST /api/payments/paypal/create-order',
      'POST /api/payments/capture',
      'POST /api/payments/void',
    ],
    auth: 'Verificación criptográfica de webhook + idempotencia + evidencia de doble cierre',
  },
  {
    domain: 'Gobernanza y Telemetría Admin',
    endpoints: [
      'GET /api/admin/telemetry',
      'GET /api/admin/net-analytics (0 DB)',
      'POST /api/admin/tickets/:id/reassign',
      'POST /api/admin/system/reset',
    ],
    auth: 'Guardia RBAC estricta fail-closed (owner / admin activo vía Bearer JWT)',
  },
];

const PERMISSION_ROWS: Array<{
  capability: string;
  full_owner: string;
  dev_backend: string;
  dev_frontend: string;
  dev_db: string;
}> = [
  {
    capability: 'Arquitectura, Contratos y Memoria Técnica',
    full_owner: 'Permitido',
    dev_backend: 'Permitido',
    dev_frontend: 'Permitido',
    dev_db: 'Permitido',
  },
  {
    capability: 'Variables de Entorno (solo nombres, 0 secretos)',
    full_owner: 'Permitido',
    dev_backend: 'Backend',
    dev_frontend: 'Bloqueado',
    dev_db: 'Supabase / BD',
  },
  {
    capability: 'Esquema SQL, Políticas RLS y Migraciones',
    full_owner: 'Permitido',
    dev_backend: 'Solo lectura',
    dev_frontend: 'Bloqueado',
    dev_db: 'Permitido',
  },
  {
    capability: 'Sistema de Diseño, Tokens WCAG AA y Rutas Lazy',
    full_owner: 'Permitido',
    dev_backend: 'Bloqueado',
    dev_frontend: 'Permitido',
    dev_db: 'Bloqueado',
  },
  {
    capability: 'Finanzas Globales, Márgenes, Tesorería y PII Clientes',
    full_owner: 'Permitido',
    dev_backend: 'Bloqueado',
    dev_frontend: 'Bloqueado',
    dev_db: 'Bloqueado',
  },
];

export const AdminDevDocsTab: React.FC = () => {
  const [scope, setScope] = useState<DevAccessScope>('full_owner');

  const show = (section: DevDocsSection) => canAccessDevDocsSection(scope, section);
  const isDevScope = scope !== 'full_owner';

  const visibleEnvVars = ENV_MATRIX.filter((item) => {
    if (scope === 'full_owner') return true;
    if (scope === 'dev_db') return item.domain === 'db';
    if (scope === 'dev_backend') return item.domain === 'backend' || item.domain === 'db';
    return false;
  });

  return (
    <div data-testid="admin-dev-docs-tab" className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
            <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Gobernanza Técnica · Acceso Segmentado</span>
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-[#0B192C]">
            Documentación Interna para Desarrolladores
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Referencia técnica acotada por especialidad (Backend, Frontend, Base de Datos) sin exponer finanzas globales, tesorería ni secretos.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 shrink-0 self-start sm:self-auto">
          <Lock className="h-3.5 w-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
          <span>0 secretos · 0 datos financieros</span>
        </div>
      </div>

      {/* Selector de Vista Segmentada */}
      <section
        aria-label="Selector de perfil técnico segmentado"
        className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
            Vista segmentada por rol técnico
          </p>
          <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#0B192C]">
            scope: {scope}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Perfil de documentación técnica"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
        >
          {SCOPE_OPTIONS.map((option) => {
            const Icon = option.icon;
            const selected = scope === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-testid={`dev-docs-scope-${option.id}`}
                onClick={() => setScope(option.id)}
                className={`min-h-[44px] rounded-xl border p-3 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  selected
                    ? 'border-[#2563EB] bg-blue-50/70 shadow-xs'
                    : 'border-slate-200 bg-[#F8FAFC] hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      selected ? 'text-[#2563EB]' : 'text-slate-600'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-bold text-[#0B192C]">
                    {option.label}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-slate-600">
                  {option.description}
                </p>
              </button>
            );
          })}
        </div>

        {isDevScope && (
          <div
            role="status"
            data-testid="dev-docs-isolation-notice"
            className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950 flex items-start gap-2"
          >
            <ShieldCheck className="h-4 w-4 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Aislamiento activo ({scope}):</strong> esta vista oculta secciones fuera de tu dominio y bloquea el acceso a ingresos, márgenes, cuentas por pagar y PII de clientes.
            </span>
          </div>
        )}
      </section>

      {/* 1. Arquitectura del Sistema */}
      {show('architecture') && (
        <section
          data-testid="dev-docs-section-architecture"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-[#2563EB] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#0B192C]">
              1. Arquitectura del Sistema y Topología
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-1.5">
              <p className="font-bold text-[#0B192C]">Frontend SPA (Vite 8 + React 19)</p>
              <p className="text-slate-600 leading-relaxed">
                Tailwind CSS v4, TypeScript estricto (<code className="font-mono">tsc --noEmit</code>), rutas administrativas y de operador separadas con <code className="font-mono">React.lazy</code>.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-1.5">
              <p className="font-bold text-[#0B192C]">BFF Express 4 (Cloud Run)</p>
              <p className="text-slate-600 leading-relaxed">
                Entrypoint en <code className="font-mono">server.ts</code> + rutas modulares (<code className="font-mono">src/server/routes/*</code>). Centraliza IA Gemini, Stripe/PayPal, RBAC y telemetría.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-1.5">
              <p className="font-bold text-[#0B192C]">Supabase PostgreSQL + RLS</p>
              <p className="text-slate-600 leading-relaxed">
                Aislamiento multi-tenant, toma atómica vía RPC <code className="font-mono">claim_ticket_atomically</code>, ledger <code className="font-mono">payments</code> y <code className="font-mono">technician_payouts</code>.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 2. Variables de Entorno Requeridas (0 secretos) */}
      {show('env_vars') && (
        <section
          data-testid="dev-docs-section-env_vars"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-[#10B981] shrink-0" aria-hidden="true" />
              <h3 className="text-base font-bold text-[#0B192C]">
                2. Variables de Entorno Requeridas (Nombres y Propósito · Sin Secretos)
              </h3>
            </div>
            <span className="text-[11px] font-medium text-slate-600">
              Plantilla en <code className="font-mono">.env.support</code>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">Variable</th>
                  <th className="py-2 px-3">Dominio</th>
                  <th className="py-2 px-3">Prod</th>
                  <th className="py-2 pl-3">Propósito</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleEnvVars.map((envVar) => (
                  <tr key={envVar.name}>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B192C]">
                      {envVar.name}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                        {envVar.domain}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          envVar.requiredInProd
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {envVar.requiredInProd ? 'Obligatoria' : 'Opcional'}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 text-slate-600 leading-relaxed">
                      {envVar.purpose}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 3. Contratos API por Dominio */}
      {show('api_contracts') && (
        <section
          data-testid="dev-docs-section-api_contracts"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-[#2563EB] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#0B192C]">
              3. Contratos HTTP y Seguridad de Endpoints
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {API_CONTRACTS.map((group) => (
              <div
                key={group.domain}
                className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-2"
              >
                <p className="text-xs font-bold text-[#0B192C]">{group.domain}</p>
                <ul className="space-y-1 font-mono text-[11px] text-[#1D4ED8]">
                  {group.endpoints.map((ep) => (
                    <li key={ep} className="break-all">
                      {ep}
                    </li>
                  ))}
                </ul>
                <p className="pt-1.5 border-t border-slate-200 text-[11px] text-slate-600">
                  <strong>Control:</strong> {group.auth}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. Base de Datos, RLS y Migraciones */}
      {show('database_rls') && (
        <section
          data-testid="dev-docs-section-database_rls"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-[#10B981] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#0B192C]">
              4. Esquema Supabase, Políticas RLS y Migraciones
            </h3>
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-700 leading-relaxed">
            <li>
              <strong>Aislamiento Marketplace (RLS):</strong> técnicos no acceden a PII del cliente ni a <code className="font-mono">client_session_token</code> hasta tomar el ticket vía RPC <code className="font-mono">claim_ticket_atomically</code>.
            </li>
            <li>
              <strong>Esquema y migraciones:</strong> aplicar cambios ordenados en <code className="font-mono">supabase/migrations/</code> y mantener paridad con <code className="font-mono">supabase/schema.sql</code>. Despliegue manual vía <code className="font-mono">supabase-migrations.yml</code>.
            </li>
            <li>
              <strong>Validación de aislamiento:</strong> ejecutar <code className="font-mono">scripts/verify-rls-isolation.sql</code> tras cualquier cambio de políticas.
            </li>
          </ul>
        </section>
      )}

      {/* 5. Guías de Frontend, Diseño y Accesibilidad */}
      {show('frontend_ui') && (
        <section
          data-testid="dev-docs-section-frontend_ui"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center gap-2">
            <Layout className="h-5 w-5 text-[#2563EB] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#0B192C]">
              5. Estándares Frontend, Paleta Corporativa y WCAG AA
            </h3>
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-700 leading-relaxed">
            <li>
              <strong>Paleta oficial:</strong> Navy <code className="font-mono">#0B192C</code> / <code className="font-mono">#0B1528</code>, Azul Eléctrico <code className="font-mono">#2563EB</code>, Esmeralda <code className="font-mono">#10B981</code> y fondo claro <code className="font-mono">#F8FAFC</code>.
            </li>
            <li>
              <strong>Modo nocturno (<code className="font-mono">html.dark</code>):</strong> mantener contraste ≥ 4.5:1 en alertas ámbar, azules y esmeralda mediante overrides en <code className="font-mono">src/index.css</code>.
            </li>
            <li>
              <strong>Responsividad:</strong> 0 px de overflow horizontal en Desktop (1440px), Lenovo Tab P12 (1280×800) y Móvil (375×812), con touch targets <code className="font-mono">min-h-[44px]</code> en móvil.
            </li>
            <li>
              <strong>Tarifas canónicas:</strong> importar siempre desde <code className="font-mono">src/config/pricing.ts</code> y formatear nombres con <code className="font-mono">getLocalizedTierFullLabel</code> (nunca exponer slugs crudos).
            </li>
          </ul>
        </section>
      )}

      {/* 6. Memoria Persistente y Fuente Única de Verdad */}
      {show('memory_docs') && (
        <section
          data-testid="dev-docs-section-memory_docs"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-[#2563EB] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#0B192C]">
              6. Memoria Persistente y Documentación Canónica
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1">
              <p className="font-mono font-bold text-[#0B192C]">02-DOCS/wiki/index.md</p>
              <p className="text-slate-600">
                Índice maestro del LLM wiki: constitución SDD, ADRs y decisiones de arquitectura vigentes.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1">
              <p className="font-mono font-bold text-[#0B192C]">CLAUDE.md · AGENTS.md</p>
              <p className="text-slate-600">
                Reglas operativas, comandos oficiales (`lint`, `test`, `build`) y mapa del repositorio.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1">
              <p className="font-mono font-bold text-[#0B192C]">docs/egm/00_ELEPHANT_MEMORY.md</p>
              <p className="text-slate-600">
                Referencia histórica archivada (reemplazada por <code className="font-mono">02-DOCS/wiki/</code> y <code className="font-mono">src/config/pricing.ts</code>).
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 7. Matriz de Permisos Mínimos (Least Privilege) */}
      {show('permissions_matrix') && (
        <section
          data-testid="dev-docs-section-permissions_matrix"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#10B981] shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold text-[#0B192C]">
              7. Matriz de Permisos Mínimos por Perfil Técnico
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">Dominio / Capacidad</th>
                  <th className="py-2 px-3">Owner Global</th>
                  <th className="py-2 px-3">Backend</th>
                  <th className="py-2 px-3">Frontend</th>
                  <th className="py-2 pl-3">Base de Datos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PERMISSION_ROWS.map((row) => (
                  <tr key={row.capability}>
                    <td className="py-2.5 pr-3 font-semibold text-[#0B192C]">
                      {row.capability}
                    </td>
                    {([row.full_owner, row.dev_backend, row.dev_frontend, row.dev_db] as const).map(
                      (val, idx) => (
                        <td key={idx} className="py-2.5 px-3">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              val === 'Bloqueado'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200/80'
                                : val === 'Permitido'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
                            }`}
                          >
                            {val}
                          </span>
                        </td>
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
