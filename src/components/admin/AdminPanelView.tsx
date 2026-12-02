import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Code2,
  DollarSign,
  Headphones,
  LayoutDashboard,
  Lock,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Terminal,
  X,
  Zap,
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
import { getInitials } from '../../utils/ticketLogic';
import { AdminFinanceTab } from './AdminFinanceTab';
import { AdminPlansTab } from './AdminPlansTab';
import { AdminCommissionsAccessTab } from './AdminCommissionsAccessTab';
import { AdminAnalyticsTab } from './AdminAnalyticsTab';
import { AdminTelemetryTab } from './AdminTelemetryTab';
import { AdminNetAnalyticsTab } from './AdminNetAnalyticsTab';
import { AdminDevDocsTab } from './AdminDevDocsTab';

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

interface AdminTabItem {
  id: AdminTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

const ADMIN_NAV_GROUPS: Array<{
  groupLabel: string;
  items: AdminTabItem[];
}> = [
  {
    groupLabel: 'GENERAL',
    items: [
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
    ],
  },
  {
    groupLabel: 'GOBERNANZA',
    items: [
      {
        id: 'commissions_access',
        label: 'Comisiones y Accesos',
        shortLabel: 'Comisiones',
        icon: Percent,
      },
    ],
  },
  {
    groupLabel: 'OBSERVABILIDAD',
    items: [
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
        badge: 'LIVE',
      },
      {
        id: 'net_analytics',
        label: 'Analítica de Red',
        shortLabel: 'Red',
        icon: Terminal,
        badge: '0 DB',
      },
    ],
  },
  {
    groupLabel: 'INGENIERÍA',
    items: [
      {
        id: 'dev_docs',
        label: 'Docs Dev',
        shortLabel: 'Docs Dev',
        icon: Code2,
        badge: 'RBAC',
      },
    ],
  },
];

const ADMIN_TABS: AdminTabItem[] = ADMIN_NAV_GROUPS.flatMap((group) => group.items);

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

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

  const handleTabSelect = (tabId: AdminTab) => {
    setActiveTab(tabId);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = (isMobile: boolean) => {
    const isCompact = !isMobile && sidebarCollapsed;

    return (
      <div className="flex flex-col h-full bg-[#0B1528] text-white border-r border-[#16243E] select-none">
        {/* Cabecera */}
        <div
          className={`h-16 px-4 border-b border-[#16243E] flex items-center ${
            isCompact ? 'justify-center' : 'justify-between'
          } gap-2 shrink-0`}
        >
          {!isCompact && (
            <button
              type="button"
              onClick={() => handleTabSelect('finance')}
              className="flex items-center gap-3 text-left min-w-0"
            >
              <span
                aria-hidden="true"
                className="w-9 h-9 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(37,99,235,0.4)]"
              >
                <Headphones className="w-4 h-4" strokeWidth={2.2} />
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block text-[13px] font-bold tracking-[0.04em] text-white truncate">
                  REMOTE SUPPORT
                </span>
                <span className="block text-[10px] font-medium tracking-[0.14em] text-[#94A3B8] truncate mt-0.5">
                  365 · PANEL EJECUTIVO
                </span>
              </span>
            </button>
          )}

          {isMobile ? (
            <button
              type="button"
              aria-label="Cerrar menú lateral"
              onClick={() => setMobileMenuOpen(false)}
              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#162847] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              aria-label={
                sidebarCollapsed
                  ? 'Expandir menú lateral'
                  : 'Colapsar menú lateral'
              }
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#162847] transition-colors shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Espacio de Trabajo */}
        {!isCompact && (
          <div className="px-3.5 pt-4 pb-2 relative">
            <div
              data-testid="admin-sidebar-workspace-badge"
              className="w-full rounded-xl bg-[#111E35] border border-[#1E2E4A] px-3 py-2.5 flex items-center gap-2.5 text-left"
            >
              <span className="w-8 h-8 rounded-lg bg-[#1B2B48] text-white text-xs font-bold flex items-center justify-center shrink-0">
                RS
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block text-xs font-semibold text-white truncate">
                  Remote Support 365
                </span>
                <span className="block text-[11px] text-[#94A3B8] truncate">
                  Panel Ejecutivo · /admin
                </span>
              </span>
            </div>
          </div>
        )}

        {/* Grupos de Navegación */}
        <nav
          aria-label="Navegación del Panel Ejecutivo"
          className="flex-1 px-3 py-3 space-y-5 overflow-y-auto scrollbar-transparent"
        >
          {ADMIN_NAV_GROUPS.map((group) => (
            <div key={group.groupLabel} className="space-y-1">
              {!isCompact && (
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#94A3B8]">
                  {group.groupLabel}
                </p>
              )}

              {group.items.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    title={isCompact ? tab.label : undefined}
                    onClick={() => handleTabSelect(tab.id)}
                    className={`w-full flex items-center ${
                      isCompact ? 'justify-center px-2' : 'justify-between px-3'
                    } py-2.5 rounded-xl text-[13px] transition-colors border-l-[3px] ${
                      isActive
                        ? 'bg-[#162C52] border-[#3B82F6] text-white font-semibold shadow-sm'
                        : 'border-transparent text-[#94A3B8] hover:bg-[#11213D] hover:text-white font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#60A5FA]' : 'text-[#94A3B8]'
                        }`}
                        aria-hidden="true"
                      />
                      {!isCompact && (
                        <span className="truncate">{tab.label}</span>
                      )}
                    </span>

                    {!isCompact && tab.badge !== undefined && (
                      <span
                        className={`shrink-0 whitespace-nowrap font-mono tabular-nums text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                          isActive
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-[#1B2D4B] text-[#94A3B8]'
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Pie de Barra Lateral */}
        <div className="p-3.5 border-t border-[#16243E] space-y-3 shrink-0">
          {!isCompact && (
            <div className="rounded-xl bg-[#0F1C33] border border-[#1C2C49] p-3.5 space-y-1.5">
              <Zap className="w-4 h-4 text-[#3B82F6]" aria-hidden="true" />
              <p className="text-xs font-semibold text-white">
                Panel Ejecutivo
              </p>
              <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                Gobernanza financiera, tarifas, comisiones y telemetría aislada.
              </p>
            </div>
          )}

          <button
            type="button"
            data-testid="admin-sidebar-operations-link"
            title={isCompact ? 'Centro de Operaciones (/dashboard)' : undefined}
            aria-label={isCompact ? 'Ir al Centro de Operaciones' : undefined}
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigateDashboard();
            }}
            className={`w-full min-h-[44px] rounded-xl bg-[#162C52] hover:bg-[#1D3A6B] border border-[#2563EB]/40 text-xs font-semibold text-white flex items-center transition-colors ${
              isCompact ? 'justify-center px-2' : 'justify-between px-3 py-2'
            }`}
          >
            {!isCompact && <span>Centro de Operaciones</span>}
            <LayoutDashboard
              className="w-4 h-4 text-[#10B981] shrink-0"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            data-testid="admin-sidebar-public-portal-link"
            title={isCompact ? 'Portal Cliente' : undefined}
            aria-label={isCompact ? 'Ir al Portal Cliente' : undefined}
            onClick={() => {
              setMobileMenuOpen(false);
              onNavigateHome();
            }}
            className={`w-full min-h-[44px] rounded-xl bg-[#111E35] hover:bg-[#162847] border border-[#1E2E4A] text-xs font-medium text-[#CBD5E1] hover:text-white flex items-center transition-colors ${
              isCompact ? 'justify-center px-2' : 'justify-between px-3 py-2'
            }`}
          >
            {!isCompact && <span>Portal Cliente</span>}
            <ArrowUpRight
              className="w-4 h-4 text-[#60A5FA] shrink-0"
              aria-hidden="true"
            />
          </button>

          <div
            className={`flex items-center ${
              isCompact ? 'justify-center' : 'justify-between'
            } gap-2 px-1`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-full bg-[#1E2E4A] text-white text-xs font-bold flex items-center justify-center shrink-0">
                {getInitials(currentUser.full_name)}
              </span>
              {!isCompact && (
                <div className="min-w-0 leading-tight">
                  <p className="text-xs font-semibold text-white truncate">
                    {currentUser.full_name}
                  </p>
                  <p className="text-[11px] text-[#94A3B8] truncate">
                    {currentUser.email || 'Cuenta administrativa'}
                  </p>
                  <p className="text-[10px] font-semibold text-[#60A5FA] truncate mt-0.5">
                    RBAC · {resolvedRoleLabel}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="admin-panel"
      className="min-h-screen flex bg-[#F6F8FB] text-[#0F172A] overflow-x-clip"
    >
      {/* Desktop Full-Height Sticky & Collapsible Sidebar (260px exact width) */}
      <aside
        data-testid="admin-sidebar-desktop"
        className={`hidden lg:block shrink-0 self-stretch min-h-screen bg-[#0A1426] border-r border-[#16243E] transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-[260px]'
        }`}
      >
        <div
          className={`sticky top-0 h-screen z-30 transition-all duration-200 ${
            sidebarCollapsed ? 'w-20' : 'w-[260px]'
          }`}
        >
          {renderSidebarContent(false)}
        </div>
      </aside>

      {/* Mobile/Tablet Touch Drawer */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menú lateral del Panel Ejecutivo"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-[#0B1528]/60 backdrop-blur-[1px]"
            aria-hidden="true"
          />
          <div className="relative w-[260px] max-w-[85vw] h-full z-10">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}

      {/* Contenido Principal */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6">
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
          {activeTab === 'net_analytics' && <AdminNetAnalyticsTab />}
          {activeTab === 'dev_docs' && <AdminDevDocsTab />}
        </main>
      </div>
    </div>
  );
};

export default AdminPanelView;
