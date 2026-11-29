import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  DollarSign,
  Globe,
  Lock,
  Menu,
  Percent,
  ShieldAlert,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import type {
  AdminTab,
  AiAgentConfig,
  AiInteractionRecord,
  AuditLogEntry,
  BehavioralEventRecord,
  CommissionRuleRecord,
  OrganizationMember,
  PolicyInfractionRecord,
  RemoteSessionRecord,
  SanctionActionType,
  ServicePlanRecord,
  SupportTicket,
  TechnicianPayoutRecord,
  TicketMessage,
  UserAccountProfile,
} from '../../types/support';
import { canAccessAdminPanel } from '../../utils/adminLogic';
import { getRoleLabel } from '../../utils/rbac';
import { AdminFinanceTab } from './AdminFinanceTab';
import { AdminPlansTab } from './AdminPlansTab';
import { AdminCommissionsAccessTab } from './AdminCommissionsAccessTab';
import { AdminAnalyticsTab } from './AdminAnalyticsTab';
import { AdminTelemetryTab } from './AdminTelemetryTab';

export interface AdminPanelViewProps {
  currentUser: UserAccountProfile | null;
  members: OrganizationMember[];
  tickets: SupportTicket[];
  sessions: RemoteSessionRecord[];
  messages: TicketMessage[];
  auditLogs: AuditLogEntry[];
  aiAgents: AiAgentConfig[];
  aiInteractions: AiInteractionRecord[];
  policyInfractions: PolicyInfractionRecord[];
  payouts: TechnicianPayoutRecord[];
  servicePlans: ServicePlanRecord[];
  commissionRules: CommissionRuleRecord[];
  behavioralEvents: BehavioralEventRecord[];
  onSavePlan: (plan: ServicePlanRecord, isNew: boolean) => void;
  onDeletePlan: (planId: string) => void;
  onTogglePlanActive: (planId: string) => void;
  onSaveCommissionRule: (rule: CommissionRuleRecord, isNew: boolean) => void;
  onToggleCommissionRuleActive: (ruleId: string) => void;
  onSettleTechnicianBatch: (technicianId: string, technicianName: string, batchRef: string) => void;
  onMembersChange: (members: OrganizationMember[]) => void;
  onApplySanction: (
    memberId: string,
    action: SanctionActionType,
    reason: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onAuditLog: (action: string, targetRef: string) => void;
  onPlatformResetComplete?: (payload: {
    auditEntry?: AuditLogEntry;
    clearedTables?: string[];
  }) => void;
  onRefreshBehavioralEvents: () => void;
  onNavigateDashboard: () => void;
  onNavigateHome: () => void;
  onOpenAuthModal: () => void;
}

const ADMIN_TABS: Array<{
  id: AdminTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'finance',
    label: 'Finanzas y Operación',
    shortLabel: 'Finanzas',
    icon: DollarSign,
  },
  {
    id: 'plans',
    label: 'Planes y Tarifas',
    shortLabel: 'Planes',
    icon: Tag,
  },
  {
    id: 'commissions_access',
    label: 'Comisiones y Accesos',
    shortLabel: 'Comisiones',
    icon: Percent,
  },
  {
    id: 'analytics',
    label: 'Analítica de Interacción',
    shortLabel: 'Analítica',
    icon: BarChart3,
  },
  {
    id: 'telemetry',
    label: 'Telemetría en Vivo',
    shortLabel: 'Telemetría',
    icon: Activity,
  },
];

const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUser,
  members,
  tickets,
  sessions,
  messages,
  auditLogs,
  aiAgents,
  aiInteractions,
  policyInfractions,
  payouts,
  servicePlans,
  commissionRules,
  behavioralEvents,
  onSavePlan,
  onDeletePlan,
  onTogglePlanActive,
  onSaveCommissionRule,
  onToggleCommissionRuleActive,
  onSettleTechnicianBatch,
  onMembersChange,
  onApplySanction,
  onAuditLog,
  onPlatformResetComplete,
  onRefreshBehavioralEvents,
  onNavigateDashboard,
  onNavigateHome,
  onOpenAuthModal,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('finance');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const access = useMemo(
    () => canAccessAdminPanel(currentUser, members),
    [currentUser, members]
  );

  // Guardia RBAC estricta fail-closed: nunca renderiza datos financieros si no es owner/admin activo
  if (!access.allowed || !currentUser) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0B1528] text-white">
            {access.reason === 'unauthenticated' ? (
              <Lock className="h-7 w-7 text-[#10B981]" />
            ) : (
              <ShieldAlert className="h-7 w-7 text-rose-400" />
            )}
          </div>
          <p className="mt-4 inline-block rounded-md bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
            Panel Ejecutivo · /admin
          </p>
          <h1 className="mt-2 text-xl font-bold text-[#0B1528]">
            Acceso Restringido
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            {access.reason === 'unauthenticated'
              ? 'Inicia sesión con una cuenta de Administrador (Owner o Admin) para acceder a finanzas, tarifas y telemetría.'
              : access.reason === 'suspended'
                ? 'Tu membresía administrativa se encuentra suspendida. Contacta al titular de la organización.'
                : 'Esta ruta aislada (/admin) es exclusiva para perfiles Owner y Admin. Los módulos financieros han sido bloqueados por seguridad.'}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            {access.reason === 'unauthenticated' && (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="w-full rounded-xl bg-[#2563EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Iniciar sesión administrativa
              </button>
            )}
            <button
              type="button"
              onClick={onNavigateDashboard}
              className="w-full rounded-xl bg-[#0B1528] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Volver a Operaciones (/dashboard)
            </button>
            <button
              type="button"
              onClick={onNavigateHome}
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Ir al Portal Cliente (/)
            </button>
          </div>
        </div>
      </div>
    );
  }

  const resolvedRoleLabel = getRoleLabel(
    access.resolvedRole === 'owner' ? 'owner' : 'admin'
  );

  const renderSidebarNav = (onSelectExtra?: () => void) => (
    <div className="flex h-full flex-col justify-between bg-[#0B1528] text-white">
      <div>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2563EB]">
              <ShieldCheck className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight truncate">
                Remote Support 365
              </p>
              <p className="text-[11px] font-medium text-emerald-400">
                Panel Ejecutivo · /admin
              </p>
            </div>
          </div>
          {onSelectExtra && (
            <button
              type="button"
              onClick={onSelectExtra}
              aria-label="Cerrar menú administrativo"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav aria-label="Navegación del Panel Ejecutivo" className="p-3 space-y-1">
          {ADMIN_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  onSelectExtra?.();
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition ${
                  isActive
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/10 p-4 space-y-3">
        <div className="rounded-xl bg-white/5 px-3 py-2.5">
          <p className="text-xs font-semibold text-white truncate">
            {currentUser.full_name}
          </p>
          <p className="text-[11px] text-emerald-400 font-medium">
            {resolvedRoleLabel}
          </p>
        </div>

        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onNavigateDashboard}
            className="flex w-full items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver a Operaciones (/dashboard)
          </button>
          <button
            type="button"
            onClick={onNavigateHome}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <Globe className="h-3.5 w-3.5" />
            Portal Cliente (/)
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex overflow-x-clip">
      {/* Sidebar Desktop / Tablet */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0">
        <div className="sticky top-0 h-screen">{renderSidebarNav()}</div>
      </aside>

      {/* Drawer Móvil */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl">
            {renderSidebarNav(() => setMobileMenuOpen(false))}
          </div>
        </div>
      )}

      {/* Contenido Principal */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú del Panel Ejecutivo"
              className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-[#0B1528] truncate">
                {ADMIN_TABS.find((t) => t.id === activeTab)?.label}
              </h1>
              <p className="text-xs text-slate-500 hidden sm:block">
                Entorno Administrativo Aislado · Gobernanza, Finanzas y Telemetría
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" />
              {resolvedRoleLabel}
            </span>
            <button
              type="button"
              onClick={onNavigateDashboard}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Operaciones
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'finance' && (
            <AdminFinanceTab
              tickets={tickets}
              payouts={payouts}
              members={members}
              messages={messages}
              sessions={sessions}
              auditLogs={auditLogs}
              onSettleTechnicianBatch={onSettleTechnicianBatch}
            />
          )}
          {activeTab === 'plans' && (
            <AdminPlansTab
              plans={servicePlans}
              onSavePlan={onSavePlan}
              onDeletePlan={onDeletePlan}
              onToggleActive={onTogglePlanActive}
            />
          )}
          {activeTab === 'commissions_access' && (
            <AdminCommissionsAccessTab
              commissionRules={commissionRules}
              members={members}
              tickets={tickets}
              policyInfractions={policyInfractions}
              currentUser={currentUser}
              onSaveCommissionRule={onSaveCommissionRule}
              onToggleRuleActive={onToggleCommissionRuleActive}
              onMembersChange={onMembersChange}
              onApplySanction={onApplySanction}
              onAuditLog={onAuditLog}
              onPlatformResetComplete={onPlatformResetComplete}
            />
          )}
          {activeTab === 'analytics' && (
            <AdminAnalyticsTab
              events={behavioralEvents}
              tickets={tickets}
              sessions={sessions}
              messages={messages}
              auditLogs={auditLogs}
              aiAgents={aiAgents}
              aiInteractions={aiInteractions}
              onRefreshEvents={onRefreshBehavioralEvents}
            />
          )}
          {activeTab === 'telemetry' && <AdminTelemetryTab />}
        </main>
      </div>
    </div>
  );
};

export default AdminPanelView;
