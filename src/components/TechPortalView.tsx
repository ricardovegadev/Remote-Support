import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Copy,
  Lock,
  Menu,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { FEATURE_FLAGS } from '../config/features';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';

const SCHEMA_DEPLOYMENT_GUIDE = `-- Remote Support 365 · Guía de despliegue de base de datos Supabase
-- Por seguridad, el esquema completo y las políticas RLS no se empaquetan en el bundle público del navegador.
-- Aplica el esquema y las migraciones directamente desde el repositorio del proyecto:
--
-- 1. Instalación inicial (base vacía):
--    Ejecuta supabase/schema.sql en el SQL Editor de Supabase o mediante CLI.
--
-- 2. Actualización y endurecimiento RLS en proyecto existente:
--    supabase db push
--    (Aplica supabase/migrations/20261121000000_security_and_schema_alignment.sql)
--
-- 3. Variables requeridas en el servidor (nunca con prefijo VITE_):
--    SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
`;
import type {
  AiAgentConfig,
  AuditLogEntry,
  ClientDevice,
  DashboardSection,
  DispatchMode,
  IssueCategory,
  MemberTierType,
  OperatingSystem,
  Organization,
  OrganizationMember,
  RemoteSessionRecord,
  ResolutionOutcome,
  ServiceTier,
  SupportTicket,
  TechnicianAvailability,
  TechnicianPayoutRecord,
  TechnicianSpecialty,
  TicketMessage,
  WizardDraft,
} from '../types/support';
import {
  ADULT_RESTRICTION_ERROR,
  calculateAgeFromBirthDate,
  CATEGORY_OPTIONS,
  formatCategoryForOs,
  getInitials,
  getOsCompatibleCategory,
  isValidEmail,
  LEGAL_TERMS_VERSION,
  resolveExplicitTicketSelection,
  SERVICE_TIER_OPTIONS,
} from '../utils/ticketLogic';
import {
  canAccessSection,
  type OrganizationRole,
} from '../utils/rbac';
import { recordTelemetryEvent } from '../services/telemetryService';

async function resolveOperatorSessionProfile(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  userId: string
): Promise<{
  allowed: boolean;
  profileRole: string | null;
  memberRole: OrganizationRole | null;
}> {
  const [memberResult, profileResult] = await Promise.all([
    supabase
      .from('organization_members')
      .select('id, role, status')
      .eq('user_id', userId)
      .limit(5),
    supabase.from('profiles').select('role').eq('id', userId).maybeSingle(),
  ]);
  const profileRole =
    !profileResult.error && typeof profileResult.data?.role === 'string'
      ? profileResult.data.role
      : null;

  if (!memberResult.error && memberResult.data && memberResult.data.length > 0) {
    const activeRow = memberResult.data.find((m) => m.status === 'active');
    if (!activeRow) {
      return { allowed: false, profileRole, memberRole: null };
    }
    const rawRole = activeRow.role;
    const memberRole: OrganizationRole =
      rawRole === 'owner' ||
      rawRole === 'admin' ||
      rawRole === 'supervisor' ||
      rawRole === 'technician'
        ? rawRole
        : 'technician';
    return { allowed: true, profileRole, memberRole };
  }

  const allowed = profileRole === 'admin';
  return {
    allowed,
    profileRole,
    memberRole: allowed ? 'owner' : null,
  };
}
import type { LegalDocTab } from './LegalDocsModal';
import { DashboardSidebar } from './DashboardSidebar';
import { AiWorkforceView } from './dashboard/AiWorkforceView';
import {
  AnalyticsView,
  OrganizationSettingsView,
  SecurityAuditView,
} from './dashboard/AnalyticsSecuritySettingsView';
import { DashboardOverview } from './dashboard/DashboardOverview';
import {
  DevicesDirectoryView,
  RemoteSessionsView,
} from './dashboard/DevicesAndSessionsView';
import { TicketsInboxView } from './dashboard/TicketsInboxView';
import { WorkforceDispatchView } from './dashboard/WorkforceDispatchView';
import { TechnicianEarningsCard } from './dashboard/TechnicianEarningsCard';
import type {
  ContingencyActionResult,
  HardwareFaultPayload,
  PriceAdjustmentPayload,
} from './dashboard/TicketContingencyModals';
import type {
  TicketReassignPayload,
  TicketReassignResult,
} from './dashboard/TicketReassignModal';
import { lazy, Suspense } from 'react';
const TechnicianEarningsChart = lazy(() =>
  import('./dashboard/TechnicianEarningsChart').then((m) => ({
    default: m.TechnicianEarningsChart,
  }))
);

interface TechPortalViewProps {
  organizations: Organization[];
  activeOrgId: string;
  onSelectOrg: (orgId: string) => void;
  tickets: SupportTicket[];
  messages: TicketMessage[];
  members: OrganizationMember[];
  devices: ClientDevice[];
  sessions: RemoteSessionRecord[];
  aiAgents: AiAgentConfig[];
  auditLogs: AuditLogEntry[];
  payouts?: TechnicianPayoutRecord[];
  persistenceError: string | null;
  onDismissPersistenceError: () => void;
  onStartSession: (ticketId: string) => Promise<void>;
  onMarkPaymentPaid: (ticketId: string) => Promise<boolean | void>;
  onMarkHumanReviewed?: (ticketId: string, reviewerName?: string) => Promise<void>;
  onResolveTicket: (ticketId: string, resolutionNotes: string) => Promise<void>;
  onAutoCaptureTicket?: (ticketId: string) => Promise<void>;
  onVoidAuthorizationTicket?: (
    ticketId: string,
    outcome: Exclude<ResolutionOutcome, 'resolved'>
  ) => Promise<void>;
  onMarkClientNoShow?: (ticketId: string, reason?: string) => Promise<void>;
  onSettleTechnicianPayouts?: (
    technicianId: string,
    batchReference: string
  ) => void;
  onReopenTicket: (ticketId: string) => Promise<void>;
  onSendTechnicianMessage: (
    ticketId: string,
    messageText: string
  ) => Promise<void>;
  onInspectConnectionRoom: (ticket: SupportTicket) => void;
  onClaimTicketAtomically: (
    ticketId: string,
    techId: string,
    techName: string,
    techSpecialty: string
  ) => Promise<void>;
  onReassignTicket?: (
    payload: TicketReassignPayload
  ) => Promise<TicketReassignResult>;
  onProposePriceAdjustment?: (
    payload: PriceAdjustmentPayload
  ) => Promise<ContingencyActionResult>;
  onCloseHardwareFault?: (
    payload: HardwareFaultPayload
  ) => Promise<ContingencyActionResult>;
  onTogglePauseConnection?: (
    ticketId: string,
    action: 'pause' | 'resume',
    reason?: string
  ) => Promise<ContingencyActionResult>;
  onUpdateMemberAvailability: (
    memberId: string,
    patch: Partial<{
      availability_status: TechnicianAvailability;
      specialties: TechnicianSpecialty[];
      accepting_requests: boolean;
    }>
  ) => void;
  onChangeDispatchMode: (mode: DispatchMode) => void;
  onInviteMember: (input: {
    full_name: string;
    email: string;
    member_type: MemberTierType;
    agreed_ticket_rate_usd: number;
    specialties: TechnicianSpecialty[];
  }) => void;
  onUpdateMemberRole?: (
    memberId: string,
    nextRole: OrganizationRole
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onToggleMemberStatus?: (
    memberId: string,
    nextStatus: 'active' | 'suspended'
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onRecordTeamInviteAudit?: (summary: {
    fullName: string;
    email: string;
    role: string;
  }) => void;
  onToggleAiAgent: (agentId: string) => void;
  onToggleAiGovernanceRule: (agentId: string, ruleId: string) => void;
  onSaveOrgSettings: (
    patch: Partial<
      Pick<Organization, 'name' | 'rustdesk_relay_domain' | 'payment_gateway'>
    >
  ) => void;
  onCreateQuickTicket: (draft: WizardDraft) => Promise<SupportTicket | null>;
  onOpenPublicPortal: () => void;
  onOpenAdminPanel?: () => void;
  onOpenLegalDoc?: (tab: LegalDocTab) => void;
  onExportOrgData?: (verifiedExportPayload?: unknown) => void;
  onDeletePersonalData?: (verified?: boolean) => void | Promise<void>;
}

const FALLBACK_EMPTY_ORG: Organization = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Remote Support 365',
  slug: 'remote-support-365',
  plan_tier: 'internal_hq',
  dispatch_mode: 'smart',
  rustdesk_relay_domain: 'relay.remotesupport365.com',
  payment_gateway: 'stripe_paypal',
  ai_credits_monthly: 5000,
  ai_credits_used: 0,
  created_at: new Date().toISOString(),
};

const SECTION_BREADCRUMBS: Record<DashboardSection, string> = {
  overview: 'Dashboard',
  tickets: 'Solicitudes y tickets',
  devices: 'Clientes y dispositivos',
  sessions: 'Sesiones remotas',
  workforce: 'Workforce & Dispatch',
  ai_workforce: 'AI Workforce',
  analytics: 'Informes y analítica',
  security: 'Seguridad y auditoría',
  settings: 'Configuración',
};

export function TechPortalView({
  organizations,
  activeOrgId,
  onSelectOrg,
  tickets,
  messages,
  members,
  devices,
  sessions,
  aiAgents,
  auditLogs,
  payouts = [],
  persistenceError,
  onDismissPersistenceError,
  onStartSession,
  onMarkPaymentPaid,
  onMarkHumanReviewed,
  onResolveTicket,
  onAutoCaptureTicket,
  onVoidAuthorizationTicket,
  onMarkClientNoShow,
  onSettleTechnicianPayouts,
  onReopenTicket,
  onSendTechnicianMessage,
  onInspectConnectionRoom,
  onClaimTicketAtomically,
  onReassignTicket,
  onProposePriceAdjustment,
  onCloseHardwareFault,
  onTogglePauseConnection,
  onUpdateMemberAvailability,
  onChangeDispatchMode,
  onInviteMember,
  onUpdateMemberRole,
  onToggleMemberStatus,
  onRecordTeamInviteAudit,
  onToggleAiAgent,
  onToggleAiGovernanceRule,
  onSaveOrgSettings,
  onCreateQuickTicket,
  onOpenPublicPortal,
  onOpenAdminPanel,
  onOpenLegalDoc,
  onExportOrgData,
  onDeletePersonalData,
}: TechPortalViewProps) {
  const supabaseConfigured = isSupabaseConfigured();

  const [authStatus, setAuthStatus] = useState<
    'checking' | 'unauthenticated' | 'authenticated'
  >(() => (supabaseConfigured ? 'checking' : 'unauthenticated'));

  const [operatorEmail, setOperatorEmail] = useState<string>('');
  const [operatorUserId, setOperatorUserId] = useState<string | null>(null);
  const [operatorProfileRole, setOperatorProfileRole] = useState<string | null>(null);
  const [operatorMemberRole, setOperatorMemberRole] =
    useState<OrganizationRole | null>(null);

  const [authTab, setAuthTab] = useState<'login' | 'signup'>('login');
  const [signupFullName, setSignupFullName] = useState('');
  const [signupBirthDate, setSignupBirthDate] = useState('');
  const [signupTermsAccepted, setSignupTermsAccepted] = useState(false);
  const [signupMarketingOptIn, setSignupMarketingOptIn] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeSection, setActiveSection] =
    useState<DashboardSection>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const requestedTicket = new URLSearchParams(window.location.search).get('ticket');
    return resolveExplicitTicketSelection(tickets, requestedTicket, activeOrgId);
  });
  const [activeTechId, setActiveTechId] = useState<string>(
    () =>
      members.find((m) => m.organization_id === activeOrgId)?.user_id ??
      members.find((m) => m.organization_id === activeOrgId)?.id ??
      members[0]?.user_id ??
      ''
  );
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [sqlModalOpen, setSqlModalOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Quick "+ Nueva solicitud" modal state
  const [newTicketModalOpen, setNewTicketModalOpen] = useState(false);
  const [qtClientName, setQtClientName] = useState('');
  const [qtClientEmail, setQtClientEmail] = useState('');
  const [qtCategory, setQtCategory] = useState<IssueCategory>('Configuración de impresoras');
  const [qtOs, setQtOs] = useState<OperatingSystem>('Windows');
  const [qtTier, setQtTier] = useState<ServiceTier>('Express $15');
  const [qtDescription, setQtDescription] = useState('');
  const [qtError, setQtError] = useState<string | null>(null);
  const [qtSubmitting, setQtSubmitting] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === 'Escape') {
        if (newTicketModalOpen) setNewTicketModalOpen(false);
        if (sqlModalOpen) setSqlModalOpen(false);
        if (notificationsOpen) setNotificationsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [newTicketModalOpen, sqlModalOpen, notificationsOpen]);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const supabase = getSupabaseClient();
    if (!supabase) {
      setAuthStatus('unauthenticated');
      return;
    }

    let mounted = true;

    const acceptSession = async (user: { id: string; email?: string }) => {
      const access = await resolveOperatorSessionProfile(supabase, user.id);
      if (!mounted) return;
      if (!access.allowed) {
        setOperatorUserId(null);
        setOperatorProfileRole(null);
        setOperatorMemberRole(null);
        setAuthError('Tu cuenta actual no tiene una membresía técnica activa o su acceso está suspendido. Inicia sesión con una cuenta de operador activa.');
        setAuthStatus('unauthenticated');
        return;
      }
      setOperatorUserId(user.id);
      setOperatorProfileRole(access.profileRole);
      setOperatorMemberRole(access.memberRole);
      setOperatorEmail(user.email ?? 'tecnico@remotesupport365.com');
      setAuthError(null);
      setAuthStatus('authenticated');
    };

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error || !data.session) {
        setOperatorUserId(null);
        setOperatorProfileRole(null);
        setOperatorMemberRole(null);
        setAuthStatus('unauthenticated');
      } else {
        void acceptSession(data.session.user);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!mounted) return;
        if (session?.user) {
          setAuthStatus('checking');
          queueMicrotask(() => void acceptSession(session.user));
        } else {
          setOperatorUserId(null);
          setOperatorProfileRole(null);
          setOperatorMemberRole(null);
          setAuthStatus('unauthenticated');
        }
      }
    );

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [supabaseConfigured]);

  const activeOrg =
    organizations.find((o) => o.id === activeOrgId) ??
    organizations[0] ?? { ...FALLBACK_EMPTY_ORG, id: activeOrgId || FALLBACK_EMPTY_ORG.id };

  const orgTickets = tickets.filter(
    (t) => !t.organization_id || t.organization_id === activeOrg.id
  );
  const orgMembers = members.filter((m) => m.organization_id === activeOrg.id);
  const matchedMember =
    members.find(
      (m) =>
        operatorUserId &&
        m.user_id === operatorUserId &&
        m.organization_id === activeOrg.id
    ) ??
    members.find(
      (m) =>
        operatorEmail &&
        m.email.toLowerCase() === operatorEmail.toLowerCase() &&
        m.organization_id === activeOrg.id
    ) ??
    members.find(
      (m) => operatorEmail && m.email.toLowerCase() === operatorEmail.toLowerCase()
    );
  const operatorDisplayName = matchedMember?.full_name ?? 'Operador';
  const operatorRole: OrganizationRole =
    matchedMember?.role ??
    operatorMemberRole ??
    (operatorProfileRole === 'admin' ? 'owner' : 'technician');
  const orgDevices = devices.filter((d) => d.organization_id === activeOrg.id);
  const orgSessions = sessions.filter(
    (s) => s.organization_id === activeOrg.id
  );
  const orgAiAgents = aiAgents.filter(
    (a) => a.organization_id === activeOrg.id
  );
  const orgAuditLogs = auditLogs.filter(
    (a) => !a.organization_id || a.organization_id === activeOrg.id
  );

  const openTicketsCount = orgTickets.filter(
    (t) => t.status !== 'resolved'
  ).length;

  useEffect(() => {
    if (!canAccessSection(operatorRole, activeSection)) {
      setActiveSection('overview');
    }
  }, [operatorRole, activeSection]);

  useEffect(() => {
    if (orgMembers.length > 0) {
      const hasCurrentTech = orgMembers.some(
        (m) => m.user_id === activeTechId || m.id === activeTechId
      );
      if (!hasCurrentTech) {
        const nextTech = orgMembers[0].user_id ?? orgMembers[0].id;
        setActiveTechId(nextTech);
      }
    }
  }, [activeOrg.id, orgMembers, activeTechId]);

  const selectTicketExplicitly = (ticketId: string | null) => {
    setSelectedTicketId(ticketId);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (ticketId) {
      const matched = orgTickets.find((t) => t.id === ticketId) ?? tickets.find((t) => t.id === ticketId);
      url.searchParams.set('ticket', matched?.ticket_code ?? ticketId);
    } else {
      url.searchParams.delete('ticket');
    }
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  };

  useEffect(() => {
    if (selectedTicketId) {
      if (!orgTickets.some((t) => t.id === selectedTicketId)) {
        setSelectedTicketId(null);
      }
      return;
    }
    if (typeof window !== 'undefined') {
      const requestedTicket = new URLSearchParams(window.location.search).get('ticket');
      if (requestedTicket) {
        const resolved = resolveExplicitTicketSelection(orgTickets, requestedTicket, activeOrg.id);
        if (resolved) {
          setSelectedTicketId(resolved);
        }
      }
    }
  }, [activeOrg.id, orgTickets, selectedTicketId]);

  const handleSupabaseSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) {
      setAuthError('Configura Supabase Auth (VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY) para autenticar operadores.');
      return;
    }
    if (!isValidEmail(loginEmail) || loginPassword.trim().length < 6) {
      setAuthError(
        'Ingresa un correo técnico válido y una contraseña de al menos 6 caracteres.'
      );
      return;
    }
    setAuthError(null);

    const supabase = getSupabaseClient();
    if (!supabase) {
      setAuthError('No se pudo inicializar el cliente de Supabase.');
      return;
    }
    setAuthLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      if (error) {
        setAuthError(`Autenticación rechazada: ${error.message}`);
        return;
      }
      if (data.user) {
        const access = await resolveOperatorSessionProfile(supabase, data.user.id);
        if (!access.allowed) {
          await supabase.auth.signOut();
          setAuthError('Cuenta creada. Un administrador debe invitarte a una organización antes de acceder al portal técnico.');
          return;
        }
        setOperatorUserId(data.user.id);
        setOperatorProfileRole(access.profileRole);
        setOperatorEmail(data.user.email ?? loginEmail.trim());
        setAuthStatus('authenticated');
      }
    } catch {
      setAuthError('Error de red al conectar con Supabase Auth.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSupabaseSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) {
      setAuthError('El registro técnico está deshabilitado hasta configurar Supabase Auth (VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY).');
      return;
    }
    if (signupFullName.trim().length < 2) {
      setAuthError('Ingresa tu nombre completo.');
      return;
    }
    if (!isValidEmail(loginEmail) || loginPassword.trim().length < 6) {
      setAuthError(
        'Ingresa un correo válido y una contraseña de al menos 6 caracteres.'
      );
      return;
    }
    const age = calculateAgeFromBirthDate(signupBirthDate);
    if (age === null) {
      setAuthError(
        'Ingresa tu fecha de nacimiento válida para verificar la mayoría de edad (+18 años).'
      );
      return;
    }
    if (age < 18) {
      setAuthError(ADULT_RESTRICTION_ERROR);
      return;
    }
    if (!signupTermsAccepted) {
      setAuthError(
        'Debes aceptar los Términos y Condiciones, la Política de Privacidad y la Política de Reembolsos.'
      );
      return;
    }

    setAuthError(null);
    const cleanEmail = loginEmail.trim().toLowerCase();
    const nowIso = new Date().toISOString();

    const supabase = getSupabaseClient();
    if (!supabase) {
      setAuthError('No se pudo inicializar el cliente de Supabase.');
      return;
    }
    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: loginPassword,
        options: {
          data: {
            full_name: signupFullName.trim(),
            birth_date: signupBirthDate,
            is_adult_verified: true,
            terms_accepted_at: nowIso,
            terms_version: LEGAL_TERMS_VERSION,
            marketing_opt_in: signupMarketingOptIn,
          },
        },
      });
      if (error) {
        setAuthError(`Registro rechazado: ${error.message}`);
        return;
      }
      const { data: currentUser } = await supabase.auth.getUser();
      const access = currentUser.user
        ? await resolveOperatorSessionProfile(supabase, currentUser.user.id)
        : { allowed: false, profileRole: null };
      if (!access.allowed || !currentUser.user) {
        await supabase.auth.signOut();
        setAuthError('Cuenta creada. Un administrador debe invitarte a una organización antes de acceder al portal técnico.');
        return;
      }
      setOperatorUserId(currentUser.user.id);
      setOperatorProfileRole(access.profileRole);
      setOperatorEmail(cleanEmail);
      setAuthStatus('authenticated');
    } catch {
      setAuthError('Error de red al conectar con Supabase Auth.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (supabaseConfigured) {
      const supabase = getSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
    }
    setOperatorUserId(null);
    setOperatorProfileRole(null);
    setOperatorEmail('');
    setLoginPassword('');
    setAuthStatus('unauthenticated');
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SCHEMA_DEPLOYMENT_GUIDE);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      setCopiedSql(true);
    }
  };

  const handleQuickTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qtClientName.trim().length < 2) {
      setQtError('Ingresa el nombre del cliente o empresa.');
      return;
    }
    if (!isValidEmail(qtClientEmail)) {
      setQtError('Ingresa un correo electrónico válido.');
      return;
    }
    if (qtDescription.trim().length < 10) {
      setQtError(
        'Describe brevemente el incidente técnico (mínimo 10 caracteres).'
      );
      return;
    }

    setQtError(null);
    setQtSubmitting(true);
    try {
      const created = await onCreateQuickTicket({
        step: 3,
        category: getOsCompatibleCategory(qtCategory, qtOs),
        operatingSystem: qtOs,
        serviceTier: qtTier,
        billingMode: 'one_time',
        description: qtDescription.trim(),
        clientName: qtClientName.trim(),
        clientEmail: qtClientEmail.trim(),
        birthDate: undefined,
        termsAccepted: false,
        marketingOptIn: false,
        aiTriage: null,
      });
      if (created) {
        selectTicketExplicitly(created.id);
        setActiveSection('tickets');
        setNewTicketModalOpen(false);
        setQtClientName('');
        setQtClientEmail('');
        setQtDescription('');
      }
    } finally {
      setQtSubmitting(false);
    }
  };

  // Auth Gate (only shown when Supabase auth is required or operator explicitly signed out)
  if (authStatus !== 'authenticated') {
    return (
      <section
        aria-labelledby="tech-auth-heading"
        data-testid="tech-auth-gate"
        className="min-h-screen bg-[#F6F8FB] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8"
      >
        <div className="max-w-md w-full mx-auto space-y-6">
          <button
            type="button"
            onClick={onOpenPublicPortal}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#64748B] hover:text-[#0F172A] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Ir al Portal Cliente</span>
          </button>

          <div className="bg-white border border-[#E5E9F2] rounded-xl p-6 sm:p-8 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-6">
            <div>
              <p className="text-xs font-bold tracking-tight text-[#2563EB] mb-1.5">
                Remote Support 365
              </p>
              <div className="flex items-center gap-2.5 text-[#0F172A]">
                <span className="w-9 h-9 rounded-xl bg-[#0B1528] text-[#3B82F6] flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" aria-hidden="true" />
                </span>
                <h1
                  id="tech-auth-heading"
                  className="text-xl font-bold tracking-tight"
                >
                  Centro de operaciones · Acceso
                </h1>
              </div>
              <p className="text-xs text-[#64748B] mt-2 leading-relaxed">
                {supabaseConfigured
                  ? 'Inicia sesión con tu cuenta registrada en Supabase Auth.'
                  : 'Autenticación real requerida: configura Supabase Auth (VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY) para autenticar operadores.'}
              </p>
            </div>

            {!supabaseConfigured && (
              <div
                role="alert"
                data-testid="tech-auth-unconfigured"
                className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed"
              >
                Configura Supabase Auth (<span className="font-mono">VITE_SUPABASE_URL</span> y{' '}
                <span className="font-mono">VITE_SUPABASE_ANON_KEY</span>) para autenticar operadores con RBAC real.
              </div>
            )}

            {authStatus === 'checking' ? (
              <p className="text-xs font-medium text-[#64748B] py-4">
                Verificando sesión activa en Supabase Auth...
              </p>
            ) : (
              <>
                <div
                  role="tablist"
                  aria-label="Modo de acceso de operador"
                  className="grid grid-cols-2 p-1 bg-slate-100 border border-[#E5E9F2] rounded-xl"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authTab === 'login'}
                    onClick={() => {
                      setAuthTab('login');
                      setAuthError(null);
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                      authTab === 'login'
                        ? 'bg-[#0B1528] text-white'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    Iniciar Sesión
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authTab === 'signup'}
                    onClick={() => {
                      setAuthTab('signup');
                      setAuthError(null);
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                      authTab === 'signup'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    Registrarse (+18)
                  </button>
                </div>

                <form
                  onSubmit={
                    authTab === 'login'
                      ? handleSupabaseSignIn
                      : handleSupabaseSignUp
                  }
                  noValidate
                  className="space-y-4"
                >
                  {authTab === 'signup' && (
                    <>
                      <div>
                        <label
                          htmlFor="tech-fullname"
                          className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                        >
                          Nombre completo
                        </label>
                        <input
                          id="tech-fullname"
                          type="text"
                          value={signupFullName}
                          onChange={(e) => setSignupFullName(e.target.value)}
                          placeholder="Ej. Carlos Mendoza"
                          className="w-full rounded-xl border border-[#E5E9F2] px-3.5 py-2.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="tech-birthdate"
                          className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                        >
                          Fecha de nacimiento (+18 años)
                        </label>
                        <input
                          id="tech-birthdate"
                          type="date"
                          required
                          value={signupBirthDate}
                          onChange={(e) => setSignupBirthDate(e.target.value)}
                          className="w-full rounded-xl border border-[#E5E9F2] px-3.5 py-2.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label
                      htmlFor="tech-email"
                      className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                    >
                      Correo corporativo
                    </label>
                    <input
                      id="tech-email"
                      type="email"
                      autoComplete="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="cmendoza@remotesupport365.com"
                      className="w-full rounded-xl border border-[#E5E9F2] px-3.5 py-2.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="tech-password"
                      className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                    >
                      Contraseña
                    </label>
                    <input
                      id="tech-password"
                      type="password"
                      autoComplete={
                        authTab === 'login' ? 'current-password' : 'new-password'
                      }
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="w-full rounded-xl border border-[#E5E9F2] px-3.5 py-2.5 text-sm text-[#0F172A] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                    />
                  </div>

                  {authTab === 'signup' && (
                    <div className="space-y-2.5 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E5E9F2] text-xs">
                      <div className="flex items-start gap-2 text-[#0F172A]">
                        <input
                          id="tech-signup-terms"
                          type="checkbox"
                          checked={signupTermsAccepted}
                          onChange={(e) => setSignupTermsAccepted(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#2563EB] cursor-pointer"
                        />
                        <label htmlFor="tech-signup-terms" className="cursor-pointer">
                          He leído y acepto los{' '}
                          <button
                            type="button"
                            onClick={() => onOpenLegalDoc?.('terms')}
                            className="font-semibold text-[#2563EB] hover:underline"
                          >
                            Términos y Condiciones
                          </button>
                          , la{' '}
                          <button
                            type="button"
                            onClick={() => onOpenLegalDoc?.('privacy')}
                            className="font-semibold text-[#2563EB] hover:underline"
                          >
                            Política de Privacidad
                          </button>
                          {' '}y la{' '}
                          <button
                            type="button"
                            onClick={() => onOpenLegalDoc?.('refunds')}
                            className="font-semibold text-[#2563EB] hover:underline"
                          >
                            Política de Reembolsos
                          </button>
                          .
                        </label>
                      </div>

                      <div className="flex items-start gap-2 text-[#475569]">
                        <input
                          id="tech-signup-marketing"
                          type="checkbox"
                          checked={signupMarketingOptIn}
                          onChange={(e) => setSignupMarketingOptIn(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#2563EB] cursor-pointer"
                        />
                        <label htmlFor="tech-signup-marketing" className="cursor-pointer">
                          Acepto recibir novedades y consejos técnicos por correo (puedo
                          darme de baja en cualquier momento).
                        </label>
                      </div>
                    </div>
                  )}

                  {authError && (
                    <p
                      role="alert"
                      className="text-xs font-medium text-[#DC2626]"
                    >
                      {authError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={authLoading || !supabaseConfigured}
                    className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-400 rounded-xl transition-colors"
                  >
                    {authLoading
                      ? 'Validando credenciales...'
                      : authTab === 'login'
                      ? 'Ingresar al Centro de operaciones'
                      : 'Crear cuenta técnica (+18)'}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <div
      data-testid="tech-portal"
      className="min-h-screen flex bg-[#F6F8FB] text-[#0F172A]"
    >
      <DashboardSidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        organizations={organizations}
        activeOrgId={activeOrg.id}
        onSelectOrg={onSelectOrg}
        openTicketsCount={openTicketsCount}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileDrawerOpen}
        onCloseMobile={() => setMobileDrawerOpen(false)}
        operatorName={operatorDisplayName}
        operatorRole={operatorRole}
        operatorRoleLabel={operatorEmail || 'Operador autenticado'}
        onSignOut={() => void handleSignOut()}
        onOpenPublicPortal={onOpenPublicPortal}
        onOpenAdminPanel={onOpenAdminPanel}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Exact 64px Top Bar (#FFFFFF, border-b #E5E9F2) */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#E5E9F2] px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2.5 sm:gap-4 shrink-0">
          {/* Left: Mobile drawer button + Contextual Breadcrumb */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 shrink-0">
            <button
              type="button"
              aria-label="Abrir menú lateral"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg text-[#334155] hover:bg-[#F8FAFC] transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" strokeWidth={1.9} />
            </button>

            <nav
              aria-label="Ruta actual"
              data-testid="topbar-workspace-indicator"
              className="flex flex-col justify-center min-w-0 leading-[1.25]"
            >
              <span className="inline-flex items-center gap-2 text-[12px] font-normal text-slate-600 truncate">
                <span>Workspace</span>
                <span className="text-slate-500" aria-hidden="true">
                  /
                </span>
              </span>
              <span className="text-[13px] font-bold text-[#0F172A] truncate">
                {SECTION_BREADCRUMBS[activeSection]}
              </span>
            </nav>
          </div>

          {/* Right: Search + Desktop Portal Cliente + Notification Bell + Interactive Operator Menu */}
          <div className="flex items-center justify-end gap-2.5 sm:gap-3.5 min-w-0 flex-1 sm:flex-initial">
            <div className="relative flex-1 max-w-[165px] sm:max-w-none sm:w-64 lg:w-72">
              <Search
                className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={globalSearchQuery}
                onChange={(e) => setGlobalSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && globalSearchQuery.trim() && activeSection !== 'tickets') {
                    setActiveSection('tickets');
                  }
                }}
                placeholder="Buscar solicitudes..."
                aria-label="Buscar solicitudes"
                className="w-full h-9 rounded-xl border border-[#E5E9F2] bg-[#F8FAFC] pl-9 pr-3 lg:pr-12 text-base sm:text-[13px] text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#2563EB] focus:outline-none transition-colors"
              />
              <kbd className="pointer-events-none hidden lg:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#64748B] bg-white border border-[#E5E9F2] rounded">
                ⌘K
              </kbd>
            </div>

            <div className="relative shrink-0">
              <button
                type="button"
                aria-label="Notificaciones"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((prev) => !prev)}
                className="relative w-11 h-11 rounded-full hover:bg-[#F8FAFC] flex items-center justify-center text-[#334155] transition-colors"
              >
                <Bell className="w-[19px] h-[19px]" strokeWidth={1.8} aria-hidden="true" />
                {openTicketsCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[#F97316] ring-2 ring-white"
                  />
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white border border-[#E5E9F2] rounded-xl shadow-lg p-3.5 z-40 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-[#0F172A]">
                      Actividad reciente
                    </p>
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-[#EFF6FF] text-[#2563EB]">
                      {openTicketsCount} abiertas
                    </span>
                  </div>
                  <div className="divide-y divide-[#E5E9F2] max-h-60 overflow-y-auto">
                    {orgAuditLogs.length === 0 ? (
                      <p className="py-4 text-center text-[11px] text-[#64748B]">
                        Sin actividad reciente registrada.
                      </p>
                    ) : (
                      orgAuditLogs.slice(0, 4).map((log) => (
                        <div key={log.id} className="py-2 text-xs">
                          <p className="font-semibold text-[#0F172A]">
                            {log.actor_label}
                          </p>
                          <p className="text-[#64748B] text-[11px] leading-snug">
                            {log.action} ({log.target_ref})
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <details className="relative shrink-0">
              <summary
                aria-label="Menú de cuenta de operador"
                title={`${operatorDisplayName} · ${operatorEmail}`}
                className="list-none cursor-pointer w-11 h-11 rounded-full bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] text-[12px] font-bold flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                {getInitials(operatorDisplayName)}
              </summary>
              <div className="absolute right-0 mt-2 w-60 bg-white border border-[#E5E9F2] rounded-xl shadow-lg p-2 z-40 space-y-1 text-xs">
                <div className="px-2.5 py-2 border-b border-[#E5E9F2]">
                  <p className="font-bold text-[#0F172A] truncate">{operatorDisplayName}</p>
                  <p className="text-[11px] text-[#64748B] truncate">
                    {operatorEmail}
                  </p>
                </div>
                {FEATURE_FLAGS.ENABLE_SAAS_MULTITENANT && organizations.length > 1 && (
                  <div className="py-1 border-b border-[#E5E9F2]">
                    <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Organización activa
                    </p>
                    {organizations.map((org) => (
                      <button
                        key={org.id}
                        type="button"
                        onClick={() => onSelectOrg(org.id)}
                        className={`w-full text-left px-2.5 py-2 rounded-lg truncate transition-colors ${
                          org.id === activeOrgId
                            ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold'
                            : 'text-[#334155] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        {org.name}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full min-h-[44px] text-left px-2.5 py-2 rounded-lg text-red-700 hover:bg-red-50 font-semibold"
                >
                  Cerrar sesión
                </button>
              </div>
            </details>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] w-full mx-auto">
          {persistenceError && (
            <div
              role="alert"
              data-testid="persistence-error-banner"
              className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start sm:items-center justify-between gap-4 text-xs text-red-900"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="w-4 h-4 text-red-700 shrink-0 mt-0.5 sm:mt-0"
                  aria-hidden="true"
                />
                <span className="font-medium">{persistenceError}</span>
              </div>
              <button
                type="button"
                onClick={onDismissPersistenceError}
                className="font-semibold underline shrink-0"
              >
                Descartar
              </button>
            </div>
          )}

          {activeSection === 'overview' && (() => {
            const currentTechIds = new Set(
              [operatorUserId, activeTechId].filter((id): id is string => Boolean(id))
            );
            const scopedEarningsTickets =
              operatorRole === 'technician'
                ? orgTickets.filter(
                    (t) =>
                      (t.assigned_to && currentTechIds.has(t.assigned_to)) ||
                      (t.assigned_technician_id &&
                        currentTechIds.has(t.assigned_technician_id))
                  )
                : orgTickets;
            const scopedPayouts =
              operatorRole === 'technician'
                ? payouts.filter((p) => currentTechIds.has(p.technician_id))
                : payouts;

            return (
              <div className="space-y-6">
                <DashboardOverview
                  organization={activeOrg}
                  tickets={orgTickets}
                  members={orgMembers}
                  sessions={orgSessions}
                  aiAgents={orgAiAgents}
                  supabaseConfigured={supabaseConfigured}
                  operatorRole={operatorRole}
                  searchQuery={globalSearchQuery}
                  onNavigateSection={setActiveSection}
                  onSelectTicket={(ticketId) => {
                    selectTicketExplicitly(ticketId);
                    setActiveSection('tickets');
                  }}
                  onOpenNewTicketModal={() => setNewTicketModalOpen(true)}
                />
                <TechnicianEarningsCard
                  tickets={scopedEarningsTickets}
                  technicianName={operatorDisplayName}
                  operatorRole={operatorRole}
                />
                <Suspense
                  fallback={
                    <div className="p-8 text-center text-xs text-slate-500 bg-white border border-[#E5E9F2] rounded-2xl">
                      Cargando gráfico financiero...
                    </div>
                  }
                >
                  <TechnicianEarningsChart
                    tickets={scopedEarningsTickets}
                    payouts={scopedPayouts}
                    operatorRole={operatorRole}
                  />
                </Suspense>
              </div>
            );
          })()}

          {activeSection === 'tickets' && (
            <TicketsInboxView
              organizationId={activeOrg.id}
              tickets={orgTickets}
              messages={messages}
              members={orgMembers}
              aiAgents={orgAiAgents}
              operatorRole={operatorRole}
              currentOperatorUserId={operatorUserId ?? activeTechId}
              selectedTicketId={selectedTicketId}
              externalSearchQuery={globalSearchQuery}
              onSelectTicket={selectTicketExplicitly}
              onStartSession={onStartSession}
              onMarkPaymentPaid={onMarkPaymentPaid}
              onMarkHumanReviewed={
                onMarkHumanReviewed
                  ? (ticketId) => onMarkHumanReviewed(ticketId, operatorDisplayName)
                  : undefined
              }
              onResolveTicket={onResolveTicket}
              onAutoCaptureTicket={onAutoCaptureTicket}
              onVoidAuthorizationTicket={onVoidAuthorizationTicket}
              onMarkClientNoShow={onMarkClientNoShow}
              onReassignTicket={onReassignTicket}
              onProposePriceAdjustment={onProposePriceAdjustment}
              onCloseHardwareFault={onCloseHardwareFault}
              onTogglePauseConnection={onTogglePauseConnection}
              onReopenTicket={onReopenTicket}
              onSendTechnicianMessage={onSendTechnicianMessage}
              onInspectConnectionRoom={onInspectConnectionRoom}
            />
          )}

          {activeSection === 'devices' && (
            <DevicesDirectoryView
              organizationId={activeOrg.id}
              devices={orgDevices}
            />
          )}

          {activeSection === 'sessions' && (
            <RemoteSessionsView sessions={orgSessions} />
          )}

          {activeSection === 'workforce' && (
            <WorkforceDispatchView
              organization={activeOrg}
              members={orgMembers}
              tickets={orgTickets}
              payouts={payouts}
              currentTechId={operatorUserId ?? activeTechId}
              operatorRole={operatorRole}
              onSelectActiveTech={setActiveTechId}
              onUpdateAvailability={onUpdateMemberAvailability}
              onChangeDispatchMode={onChangeDispatchMode}
              onInviteMember={onInviteMember}
              onClaimTicketAtomically={onClaimTicketAtomically}
              onReassignTicket={onReassignTicket}
              onSettleTechnicianPayouts={onSettleTechnicianPayouts}
              onRecordTeamInviteAudit={onRecordTeamInviteAudit}
            />
          )}

          {activeSection === 'ai_workforce' && (
            <AiWorkforceView
              organization={activeOrg}
              agents={orgAiAgents}
              onToggleAgent={onToggleAiAgent}
              onToggleGovernanceRule={onToggleAiGovernanceRule}
            />
          )}

          {activeSection === 'analytics' && canAccessSection(operatorRole, 'analytics') && (
            <AnalyticsView
              tickets={orgTickets}
              sessions={orgSessions}
              devices={orgDevices}
              aiAgents={orgAiAgents}
              organization={activeOrg}
              operatorRole={operatorRole}
            />
          )}

          {activeSection === 'security' && (
            <SecurityAuditView
              logs={orgAuditLogs}
              members={orgMembers}
              operatorRole={operatorRole}
              onUpdateMemberRole={(memberId, nextRole) => {
                void (async () => {
                  if (onUpdateMemberRole) {
                    await onUpdateMemberRole(memberId, nextRole);
                  } else if (supabaseConfigured) {
                    const supabase = getSupabaseClient();
                    if (supabase) {
                      await supabase
                        .from('organization_members')
                        .update({ role: nextRole })
                        .eq('id', memberId)
                        .eq('organization_id', activeOrg.id);
                    }
                  }
                  void recordTelemetryEvent({
                    category: 'rbac',
                    name: `member_role_updated_${nextRole}`,
                    status: 'ok',
                  });
                })();
              }}
              demoMode={false}
            />
          )}

          {activeSection === 'settings' && (
            <OrganizationSettingsView
              organization={activeOrg}
              supabaseConfigured={supabaseConfigured}
              operatorEmail={operatorEmail}
              operatorRole={operatorRole}
              operatorUserId={operatorUserId}
              members={orgMembers}
              onSaveSettings={onSaveOrgSettings}
              onUpdateMemberRole={onUpdateMemberRole}
              onToggleMemberStatus={onToggleMemberStatus}
              onRecordTeamInviteAudit={onRecordTeamInviteAudit}
              onOpenSqlModal={() => setSqlModalOpen(true)}
              onSignOut={() => void handleSignOut()}
              onExportOrgData={onExportOrgData}
              onDeletePersonalData={(verified) => {
                void (async () => {
                  await onDeletePersonalData?.(verified);
                  await handleSignOut();
                })();
              }}
            />
          )}
        </main>
      </div>

      {/* Modal "+ Nueva solicitud" (Dashboard V1 Aesthetic) */}
      {newTicketModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-ticket-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNewTicketModalOpen(false);
          }}
          className="fixed inset-0 z-50 bg-[#0B1528]/55 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="bg-white border border-[#E5E9F2] rounded-xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-[#E5E9F2] flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h2
                    id="new-ticket-modal-title"
                    className="text-base font-bold text-[#0F172A]"
                  >
                    Nueva solicitud de soporte
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Genera un ticket con sala RustDesk inmediata en{' '}
                    {activeOrg.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cerrar modal de nueva solicitud"
                onClick={() => setNewTicketModalOpen(false)}
                className="p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleQuickTicketSubmit(e)}
              noValidate
              className="p-6 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="qt-client-name"
                    className="block text-xs font-semibold text-[#0F172A] mb-1"
                  >
                    Cliente o empresa
                  </label>
                  <input
                    id="qt-client-name"
                    type="text"
                    value={qtClientName}
                    onChange={(e) => setQtClientName(e.target.value)}
                    placeholder="Ej. Estudio Contable Vega"
                    className="w-full rounded-xl border border-[#E5E9F2] px-3 py-2 text-base sm:text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="qt-client-email"
                    className="block text-xs font-semibold text-[#0F172A] mb-1"
                  >
                    Correo de contacto
                  </label>
                  <input
                    id="qt-client-email"
                    type="email"
                    value={qtClientEmail}
                    onChange={(e) => setQtClientEmail(e.target.value)}
                    placeholder="soporte@cliente.com"
                    className="w-full rounded-xl border border-[#E5E9F2] px-3 py-2 text-base sm:text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="qt-category"
                    className="block text-xs font-semibold text-[#0F172A] mb-1"
                  >
                    Categoría
                  </label>
                  <select
                    id="qt-category"
                    value={qtCategory}
                    onChange={(e) =>
                      setQtCategory(e.target.value as IssueCategory)
                    }
                    className="w-full rounded-xl border border-[#E5E9F2] bg-white px-2.5 py-2 text-base sm:text-xs text-[#0F172A]"
                  >
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {formatCategoryForOs(c.id, qtOs)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="qt-os"
                    className="block text-xs font-semibold text-[#0F172A] mb-1"
                  >
                    Sistema Operativo
                  </label>
                  <select
                    id="qt-os"
                    value={qtOs}
                    onChange={(e) =>
                      setQtOs(e.target.value as OperatingSystem)
                    }
                    className="w-full rounded-xl border border-[#E5E9F2] bg-white px-2.5 py-2 text-base sm:text-xs text-[#0F172A]"
                  >
                    <option value="Windows">Windows</option>
                    <option value="Mac">Mac</option>
                    <option value="Linux">Linux</option>
                    <option value="Mobile">Mobile</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="qt-tier"
                    className="block text-xs font-semibold text-[#0F172A] mb-1"
                  >
                    Nivel / Tarifa
                  </label>
                  <select
                    id="qt-tier"
                    value={qtTier}
                    onChange={(e) => setQtTier(e.target.value as ServiceTier)}
                    className="w-full rounded-xl border border-[#E5E9F2] bg-white px-2.5 py-2 text-base sm:text-xs text-[#0F172A]"
                  >
                    {SERVICE_TIER_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.id}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="qt-description"
                  className="block text-xs font-semibold text-[#0F172A] mb-1"
                >
                  Descripción del problema
                </label>
                <textarea
                  id="qt-description"
                  rows={3}
                  value={qtDescription}
                  onChange={(e) => setQtDescription(e.target.value)}
                  placeholder="Describe los síntomas o el error reportado..."
                  className="w-full rounded-xl border border-[#E5E9F2] px-3 py-2 text-xs text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div className="p-3 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-center gap-2 text-[11px] text-[#1E40AF]">
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  AI Receptionist generará el pre-diagnóstico inicial y abrirá
                  el enlace de conexión RustDesk automáticamente.
                </span>
              </div>

              {qtError && (
                <p role="alert" className="text-xs font-medium text-[#DC2626]">
                  {qtError}
                </p>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewTicketModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#475569] bg-white border border-[#E5E9F2] hover:bg-[#F8FAFC] rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={qtSubmitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-400 rounded-xl transition-colors shadow-sm"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {qtSubmitting ? 'Creando ticket...' : 'Crear solicitud'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supabase SQL Schema Modal */}
      {sqlModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sql-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSqlModalOpen(false);
          }}
          className="fixed inset-0 z-50 bg-[#0B1528]/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-[#E5E9F2] rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-[#E5E9F2] flex items-center justify-between gap-4">
              <div>
                <h2
                  id="sql-modal-title"
                  className="text-base font-bold text-[#0F172A]"
                >
                  Guía de Despliegue SQL para Supabase
                </h2>
                <p className="text-xs text-[#64748B]">
                  Aplica supabase/schema.sql y supabase/migrations/ directamente desde el repositorio
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{copiedSql ? 'Guía Copiada' : 'Copiar Guía'}</span>
                </button>
                <button
                  type="button"
                  aria-label="Cerrar visor de despliegue SQL"
                  onClick={() => setSqlModalOpen(false)}
                  className="p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <pre className="p-5 overflow-auto text-xs font-mono leading-relaxed text-[#0F172A] bg-[#F8FAFC] flex-1">
              {SCHEMA_DEPLOYMENT_GUIDE}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
