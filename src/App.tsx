import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import {
  DiagnosticWizard,
  type ExternalTriageTrigger,
} from './components/DiagnosticWizard';
import { Footer } from './components/Footer';
import { FaqSection } from './components/FaqSection';
import { Header } from './components/Header';
import { HeroSection } from './components/HeroSection';
import { LandingSections } from './components/LandingSections';
import type { LegalDocTab } from './components/LegalDocsModal';
import { ScrollProgressRail } from './components/ScrollProgressRail';
import { StickySectionNav } from './components/StickySectionNav';
import { FEATURE_FLAGS } from './config/features';
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabaseClient';
import {
  applyTechnicianSanction,
  fetchAiInteractionsForAdmin,
  fetchPolicyInfractionsForAdmin,
  loadAiInteractions,
  loadPolicyInfractions,
} from './services/governanceService';
import { updateTeamMemberAccess } from './services/technicianApplicationService';

const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const ConnectionRoom = lazy(() =>
  import('./components/ConnectionRoom').then((m) => ({
    default: m.ConnectionRoom,
  }))
);
const LegalDocsModal = lazy(() =>
  import('./components/LegalDocsModal').then((m) => ({
    default: m.LegalDocsModal,
  }))
);
const TechnicianApplyView = lazy(() =>
  import('./components/TechnicianApplyView').then((m) => ({
    default: m.TechnicianApplyView,
  }))
);
const TechnicianRegisterView = lazy(() =>
  import('./components/TechnicianRegisterView').then((m) => ({
    default: m.TechnicianRegisterView,
  }))
);
const TechPortalView = lazy(() =>
  import('./components/TechPortalView').then((m) => ({
    default: m.TechPortalView,
  }))
);
const TicketLookupModal = lazy(() =>
  import('./components/TicketLookupModal').then((m) => ({
    default: m.TicketLookupModal,
  }))
);
const AdminPanelView = lazy(() => import('./components/admin/AdminPanelView'));
import {
  haveRecordsChanged,
  haveTicketsChanged,
  sortTicketsDeterministically,
  supportAdapter,
} from './services/supportAdapter';
import type {
  AgentInstallType,
  AiAgentConfig,
  AiInteractionRecord,
  AppView,
  AuditLogEntry,
  BehavioralEventRecord,
  ClientDevice,
  CommissionRuleRecord,
  DispatchMode,
  IssueCategory,
  MemberTierType,
  Organization,
  OrganizationMember,
  PolicyInfractionRecord,
  RemoteSessionRecord,
  ResolutionOutcome,
  SanctionActionType,
  ServicePlanRecord,
  ServiceTier,
  SupportTicket,
  TechnicianAvailability,
  TechnicianPayoutRecord,
  TechnicianSpecialty,
  TicketMessage,
  UserAccountProfile,
  WizardDraft,
} from './types/support';
import {
  loadBehavioralEvents,
  trackBehaviorEvent,
} from './utils/analyticsTracker';
import { readCookieConsent } from './utils/cookieConsent';
import {
  applyClientPriceAdjustmentDecision,
  buildConnectionPausePatch,
  buildHardwareFaultClosure,
  createPriceAdjustmentProposal,
  createTicketFromDraft,
  generateUuid,
  getServiceTierPriceUsd,
  INITIAL_WIZARD_DRAFT,
  parseAppRoute,
  shouldRedirectLegacySpecialistsPath,
} from './utils/ticketLogic';

const PUBLIC_PORTAL_ORG_ID = '00000000-0000-4000-8000-000000000001';

function triggerJsonDownload(filename: string, jsonText: string) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

function resolveAppRoute(pathname: string): { view: AppView; ticketCode: string | null } {
  const parsed = parseAppRoute(pathname);
  if (
    parsed.view === 'technician_apply' &&
    !FEATURE_FLAGS.ENABLE_TECHNICIAN_RECRUITMENT
  ) {
    return { view: 'landing', ticketCode: null };
  }
  return parsed;
}

function consumeRoomTokenFromUrl(ticketCode: string | null): void {
  if (typeof window === 'undefined' || !ticketCode) return;
  const params = new URLSearchParams(window.location.search);
  if (params.has('payment') || params.get('gateway') === 'paypal') return;
  const urlToken = params.get('token')?.trim();
  if (!urlToken) return;
  supportAdapter.saveRoomToken(ticketCode, urlToken);
  params.delete('token');
  const nextQuery = params.toString();
  const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
  window.history.replaceState(window.history.state, '', cleanUrl);
}

export default function App() {
  const initialRoute =
    typeof window !== 'undefined'
      ? resolveAppRoute(window.location.pathname)
      : { view: 'landing' as AppView, ticketCode: null };

  const [activeView, setActiveView] = useState<AppView>(initialRoute.view);
  const [wizardDraft, setWizardDraft] = useState<WizardDraft>(INITIAL_WIZARD_DRAFT);
  const [wizardErrors, setWizardErrors] = useState<Record<string, string>>({});
  const [externalTriageTrigger, setExternalTriageTrigger] =
    useState<ExternalTriageTrigger | null>(null);

  const [organizations, setOrganizations] = useState<Organization[]>(() =>
    supportAdapter.loadOrganizations()
  );
  const [activeOrgId, setActiveOrgId] = useState<string>(
    () =>
      supportAdapter.loadOrganizations()[0]?.id ??
      '00000000-0000-4000-8000-000000000001'
  );
  const [members, setMembers] = useState<OrganizationMember[]>(() =>
    supportAdapter.loadMembers()
  );
  const [devices, setDevices] = useState<ClientDevice[]>(() =>
    supportAdapter.loadDevices()
  );
  const [sessions, setSessions] = useState<RemoteSessionRecord[]>(() =>
    supportAdapter.loadSessions()
  );
  const [aiAgents, setAiAgents] = useState<AiAgentConfig[]>(() =>
    supportAdapter.loadAiAgents()
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() =>
    supportAdapter.loadAuditLogs()
  );
  const [payouts, setPayouts] = useState<TechnicianPayoutRecord[]>(() =>
    supportAdapter.loadTechnicianPayouts()
  );
  const [servicePlans, setServicePlans] = useState<ServicePlanRecord[]>(() =>
    supportAdapter.loadServicePlans()
  );
  const [commissionRules, setCommissionRules] = useState<CommissionRuleRecord[]>(() =>
    supportAdapter.loadCommissionRules()
  );
  const [behavioralEvents, setBehavioralEvents] = useState<BehavioralEventRecord[]>(() =>
    loadBehavioralEvents()
  );
  const [aiInteractions, setAiInteractions] = useState<AiInteractionRecord[]>(() =>
    loadAiInteractions()
  );
  const [policyInfractions, setPolicyInfractions] = useState<PolicyInfractionRecord[]>(() =>
    loadPolicyInfractions()
  );

  const [tickets, setTickets] = useState<SupportTicket[]>(() =>
    supportAdapter.loadTickets()
  );
  const [messages, setMessages] = useState<TicketMessage[]>(() =>
    supportAdapter.loadMessages()
  );
  const [activeTicketCode, setActiveTicketCode] = useState<string | null>(() => {
    if (initialRoute.view === 'connection_room' && initialRoute.ticketCode) {
      consumeRoomTokenFromUrl(initialRoute.ticketCode);
    }
    return initialRoute.ticketCode;
  });
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [roomAccessState, setRoomAccessState] = useState<
    'idle' | 'checking' | 'authorized' | 'denied'
  >(() =>
    initialRoute.view === 'connection_room' && initialRoute.ticketCode
      ? 'checking'
      : 'idle'
  );
  const [roomAccessError, setRoomAccessError] = useState<string | null>(null);
  const [recoveryResumedNotice, setRecoveryResumedNotice] = useState<string | null>(null);

  const [currentUser, setCurrentUser] = useState<UserAccountProfile | null>(() =>
    supportAdapter.loadUserProfile()
  );
  const [legalDocTab, setLegalDocTab] = useState<LegalDocTab | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [ticketLookupOpen, setTicketLookupOpen] = useState(false);
  const [cookieBannerOpen, setCookieBannerOpen] = useState<boolean>(
    () => typeof window !== 'undefined' && !readCookieConsent()
  );

  const [isHydratingSession, setIsHydratingSession] = useState<boolean>(false);
  const landingContainerRef = useRef<HTMLDivElement | null>(null);

  const syncRequestSeqRef = useRef(0);
  const ticketsRef = useRef<SupportTicket[]>(tickets);
  ticketsRef.current = tickets;
  const activeViewRef = useRef<AppView>(activeView);
  activeViewRef.current = activeView;

  const matchedTicket = activeTicketCode
    ? tickets.find(
        (ticket) =>
          String(ticket?.ticket_code ?? '').toUpperCase() ===
          activeTicketCode.toUpperCase()
      ) ?? null
    : null;

  const activeTicket = matchedTicket;

  const activeTicketMessages = activeTicket
    ? messages.filter((msg) => msg.ticket_id === activeTicket.id)
    : [];

  useEffect(() => {
    setAiAgents((prev) => {
      let next = supportAdapter.ensureOrganizationAiAgents(PUBLIC_PORTAL_ORG_ID, prev);
      if (activeOrgId && activeOrgId !== PUBLIC_PORTAL_ORG_ID) {
        next = supportAdapter.ensureOrganizationAiAgents(activeOrgId, next);
      }
      return next === prev ? prev : next;
    });
  }, [activeOrgId]);

  const navigateToRoute = useCallback(
    (path: string, view: AppView, code: string | null = null) => {
      setActiveView(view);
      setActiveTicketCode(code);
      if (typeof window !== 'undefined' && window.location.pathname !== path) {
        window.history.pushState({ view, code }, '', path);
      }
    },
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      setWizardDraft((prev) => ({
        ...prev,
        category: prev.category ?? 'Problemas de Wi-Fi o red',
      }));
    }

    if (
      FEATURE_FLAGS.ENABLE_TECHNICIAN_RECRUITMENT &&
      shouldRedirectLegacySpecialistsPath(window.location.pathname)
    ) {
      window.history.replaceState(
        window.history.state,
        '',
        `/red-especialistas${window.location.search}${window.location.hash}`
      );
    }

    const onPopState = () => {
      if (
        FEATURE_FLAGS.ENABLE_TECHNICIAN_RECRUITMENT &&
        shouldRedirectLegacySpecialistsPath(window.location.pathname)
      ) {
        window.history.replaceState(
          window.history.state,
          '',
          `/red-especialistas${window.location.search}${window.location.hash}`
        );
      }
      const parsed = resolveAppRoute(window.location.pathname);
      if (parsed.view === 'connection_room' && parsed.ticketCode) {
        consumeRoomTokenFromUrl(parsed.ticketCode);
      }
      setActiveView(parsed.view);
      setActiveTicketCode(parsed.ticketCode);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (activeView !== 'connection_room' || !activeTicketCode) {
      setRoomAccessState('idle');
      setRoomAccessError(null);
      return;
    }
    consumeRoomTokenFromUrl(activeTicketCode);
    let cancelled = false;
    setRoomAccessState('checking');
    setRoomAccessError(null);

    void (async () => {
      if (typeof window !== 'undefined') {
        const searchParams = new URLSearchParams(window.location.search);
        const recoveryTokenParam = searchParams.get('recovery_token')?.trim();
        if (recoveryTokenParam) {
          searchParams.delete('recovery_token');
          const nextSearch = searchParams.toString();
          const cleanedUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
          window.history.replaceState(window.history.state, '', cleanedUrl);

          try {
            const resumeRes = await fetch(
              `/api/tickets/${encodeURIComponent(activeTicketCode)}/resume`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ recovery_token: recoveryTokenParam }),
              }
            );
            const resumeJson = (await resumeRes.json()) as {
              ok?: boolean;
              error?: string;
              clientSessionToken?: string;
              ticket?: SupportTicket;
              messages?: TicketMessage[];
            };
            if (cancelled) return;
            if (!resumeRes.ok || !resumeJson.ok || !resumeJson.ticket) {
              setRoomAccessState('denied');
              setRoomAccessError(
                resumeJson.error ??
                  'El enlace de recuperación expiró o no es válido para esta sala.'
              );
              return;
            }
            if (resumeJson.clientSessionToken) {
              supportAdapter.saveRoomToken(activeTicketCode, resumeJson.clientSessionToken);
            }
            const resumedTicket = resumeJson.ticket;
            setTickets((prev) => {
              const merged = sortTicketsDeterministically([
                resumedTicket,
                ...prev.filter(
                  (t) =>
                    t.id !== resumedTicket.id &&
                    String(t.ticket_code).toUpperCase() !==
                      String(resumedTicket.ticket_code).toUpperCase()
                ),
              ]);
              supportAdapter.saveTickets(merged);
              return merged;
            });
            if (Array.isArray(resumeJson.messages) && resumeJson.messages.length > 0) {
              const incoming = resumeJson.messages;
              setMessages((prev) => {
                const incomingIds = new Set(incoming.map((m) => m.id));
                return [...prev.filter((m) => !incomingIds.has(m.id)), ...incoming];
              });
            }
            setRecoveryResumedNotice(
              'Tu sesión se reanudó correctamente desde el enlace de recuperación. Restauramos tu historial de chat y notificamos al especialista.'
            );
            setRoomAccessState('authorized');
            return;
          } catch {
            if (cancelled) return;
            setRoomAccessState('denied');
            setRoomAccessError(
              'No se pudo validar el enlace de recuperación. Verifica tu conexión e intenta nuevamente.'
            );
            return;
          }
        }
      }

      const storedToken = supportAdapter.getRoomToken(activeTicketCode);
      let operatorAccessToken: string | null = null;
      if (!storedToken && isSupabaseConfigured()) {
        const supabase = getSupabaseClient();
        const sessionRes = supabase ? await supabase.auth.getSession() : null;
        operatorAccessToken = sessionRes?.data.session?.access_token ?? null;
      }

      const authRes = await supportAdapter.fetchAuthorizedRoomTicket(
        activeTicketCode,
        storedToken,
        operatorAccessToken
      );
      if (cancelled) return;

      if (!authRes.ok || !authRes.ticket) {
        setRoomAccessState('denied');
        setRoomAccessError(
          authRes.error ??
            'No pudimos validar el enlace privado de esta sala. Abre el enlace completo que recibiste en tu correo o busca tu ticket con tu código.'
        );
        return;
      }

      const serverTicket = authRes.ticket;
      setTickets((prev) => {
        const merged = sortTicketsDeterministically([
          serverTicket,
          ...prev.filter(
            (t) =>
              t.id !== serverTicket.id &&
              String(t.ticket_code).toUpperCase() !==
                String(serverTicket.ticket_code).toUpperCase()
          ),
        ]);
        supportAdapter.saveTickets(merged);
        return merged;
      });
      if (authRes.messages && authRes.messages.length > 0) {
        const incoming = authRes.messages;
        setMessages((prev) => {
          const incomingIds = new Set(incoming.map((m) => m.id));
          return [...prev.filter((m) => !incomingIds.has(m.id)), ...incoming];
        });
      }
      setRoomAccessState('authorized');
    })();

    return () => {
      cancelled = true;
    };
  }, [activeView, activeTicketCode]);

  useEffect(() => {
    let isMounted = true;
    const supabaseEnabled = isSupabaseConfigured();
    const syncOptions = activeTicketCode ? { ticketCode: activeTicketCode } : undefined;
    const hasLocalTicketMatch = activeTicketCode
      ? ticketsRef.current.some(
          (ticket) =>
            String(ticket?.ticket_code ?? '').toUpperCase() ===
            activeTicketCode.toUpperCase()
        )
      : false;
    const needsRemoteTicketLookup =
      activeViewRef.current === 'connection_room' &&
      Boolean(activeTicketCode) &&
      !hasLocalTicketMatch &&
      supabaseEnabled;

    let safetyTimer: number | null = null;
    if (needsRemoteTicketLookup) {
      setIsHydratingSession(true);
      safetyTimer = window.setTimeout(() => {
        if (isMounted) setIsHydratingSession(false);
      }, 4000);
    } else {
      setIsHydratingSession((prev) => (prev ? false : prev));
    }

    const syncFromRemote = (
      clearHydratingOnDone: boolean,
      scope: 'full' | 'tickets' | 'messages' | 'profiles' | 'ai_agents' = 'full'
    ) => {
      const activeLocalTicket = activeTicketCode
        ? ticketsRef.current.find(
            (t) =>
              String(t?.ticket_code ?? '').toUpperCase() ===
              activeTicketCode.toUpperCase()
          )
        : undefined;
      const requestSeq = ++syncRequestSeqRef.current;
      void supportAdapter
        .syncFromSupabaseIfConfigured({
          ...(syncOptions ?? {}),
          ...(activeLocalTicket?.id ? { ticketId: activeLocalTicket.id } : {}),
          includeAdminTables:
            activeView === 'tech_portal' || activeView === 'admin_panel',
          scope,
        })
        .then((res) => {
          if (!isMounted || requestSeq !== syncRequestSeqRef.current) return;
          if (!res.ok && res.error) {
            setPersistenceError(res.error);
            return;
          }
          if (res.data.organizations && res.data.organizations.length > 0) {
            const nextOrgs = res.data.organizations;
            setOrganizations((prev) =>
              haveRecordsChanged(prev, nextOrgs) ? nextOrgs : prev
            );
          }
          if (res.data.members && res.data.members.length > 0) {
            const nextMembers = res.data.members;
            setMembers((prev) =>
              haveRecordsChanged(prev, nextMembers) ? nextMembers : prev
            );
          }
          if (Array.isArray(res.data.tickets)) {
            const dedupedById = new Map<string, SupportTicket>();
            for (const ticket of res.data.tickets) {
              dedupedById.set(ticket.id, ticket);
            }
            const nextTickets = sortTicketsDeterministically(
              Array.from(dedupedById.values())
            );
            setTickets((prev) =>
              haveTicketsChanged(prev, nextTickets) ? nextTickets : prev
            );
          }
          if (res.data.messages) {
            const nextMessages = res.data.messages;
            setMessages((prev) =>
              haveRecordsChanged(prev, nextMessages) ? nextMessages : prev
            );
          }
          if (res.data.devices) {
            const nextDevices = res.data.devices;
            setDevices((prev) =>
              haveRecordsChanged(prev, nextDevices) ? nextDevices : prev
            );
          }
          if (res.data.sessions) {
            const nextSessions = res.data.sessions;
            setSessions((prev) =>
              haveRecordsChanged(prev, nextSessions) ? nextSessions : prev
            );
          }
          if (res.data.aiAgents && res.data.aiAgents.length > 0) {
            const nextAiAgents = res.data.aiAgents;
            setAiAgents((prev) =>
              haveRecordsChanged(prev, nextAiAgents) ? nextAiAgents : prev
            );
          }
          if (res.data.auditLogs) {
            const nextAuditLogs = res.data.auditLogs;
            setAuditLogs((prev) =>
              haveRecordsChanged(prev, nextAuditLogs) ? nextAuditLogs : prev
            );
          }
        })
        .finally(() => {
          if (!clearHydratingOnDone) return;
          if (safetyTimer !== null) window.clearTimeout(safetyTimer);
          if (isMounted) setIsHydratingSession(false);
        });
    };

    const isRealtimeView =
      activeView === 'connection_room' ||
      activeView === 'tech_portal' ||
      activeView === 'admin_panel';
    const hasOperatorSession = Boolean(currentUser && currentUser.role !== 'client');
    const shouldSyncWithSupabase =
      isRealtimeView && (Boolean(activeTicketCode) || hasOperatorSession);

    if (shouldSyncWithSupabase) {
      syncFromRemote(true, 'full');
    }

    const unsubscribe = supportAdapter.subscribeRealtime(
      (scope) => {
        if (!isSupabaseConfigured()) {
          const nextTickets = supportAdapter.loadTickets();
          const nextMessages = supportAdapter.loadMessages();
          const nextMembers = supportAdapter.loadMembers();
          const nextOrgs = supportAdapter.loadOrganizations();
          setTickets((prev) =>
            haveTicketsChanged(prev, nextTickets) ? nextTickets : prev
          );
          setMessages((prev) =>
            haveRecordsChanged(prev, nextMessages) ? nextMessages : prev
          );
          setMembers((prev) =>
            haveRecordsChanged(prev, nextMembers) ? nextMembers : prev
          );
          setOrganizations((prev) =>
            haveRecordsChanged(prev, nextOrgs) ? nextOrgs : prev
          );
        }

        const nextDevices = supportAdapter.loadDevices();
        const nextSessions = supportAdapter.loadSessions();
        const nextAiAgents = supportAdapter.loadAiAgents();
        const nextAuditLogs = supportAdapter.loadAuditLogs();
        setDevices((prev) =>
          haveRecordsChanged(prev, nextDevices) ? nextDevices : prev
        );
        setSessions((prev) =>
          haveRecordsChanged(prev, nextSessions) ? nextSessions : prev
        );
        setAiAgents((prev) =>
          haveRecordsChanged(prev, nextAiAgents) ? nextAiAgents : prev
        );
        setAuditLogs((prev) =>
          haveRecordsChanged(prev, nextAuditLogs) ? nextAuditLogs : prev
        );

        if (isSupabaseConfigured() && shouldSyncWithSupabase) {
          syncFromRemote(false, scope ?? 'full');
        }
      },
      {
        enabled: shouldSyncWithSupabase,
        ticketCode: activeTicketCode,
        isOperator: hasOperatorSession,
        debounceMs: 2000,
      }
    );

    const supabase = supabaseEnabled ? getSupabaseClient() : null;
    const hydrateSessionUser = async (
      authUser: {
        id: string;
        email?: string | null;
        created_at?: string;
        user_metadata?: Record<string, unknown> | null;
      } | null
    ) => {
      if (!supabase || !isMounted) return;
      if (!authUser) {
        supportAdapter.clearUserProfile();
        setCurrentUser(null);
        return;
      }
      try {
        const hydrated = await supportAdapter.hydrateAuthenticatedUserProfile(
          supabase,
          authUser
        );
        if (!isMounted) return;
        supportAdapter.saveUserProfile(hydrated);
        setCurrentUser(hydrated);
      } catch {
        // Keep existing local state if transient network error occurs
      }
    };

    if (supabase) {
      void supabase.auth.getSession().then(({ data }) => {
        if (!isMounted) return;
        void hydrateSessionUser(data.session?.user ?? null);
      });
    }

    const authSubscription = supabase
      ? supabase.auth.onAuthStateChange((event, session) => {
          if (!isMounted) return;
          if (event === 'SIGNED_OUT') {
            supportAdapter.clearUserProfile();
            setCurrentUser(null);
            return;
          }
          if (
            session?.user &&
            (event === 'SIGNED_IN' || event === 'USER_UPDATED')
          ) {
            void hydrateSessionUser(session.user);
            if (shouldSyncWithSupabase) syncFromRemote(false, 'full');
          } else if (session?.user && event === 'INITIAL_SESSION') {
            void hydrateSessionUser(session.user);
          }
        }).data.subscription
      : null;

    return () => {
      isMounted = false;
      if (safetyTimer !== null) window.clearTimeout(safetyTimer);
      authSubscription?.unsubscribe();
      unsubscribe();
    };
  }, [activeView, activeTicketCode, currentUser?.id, currentUser?.role]);

  const scrollToElement = (elementId: string) => {
    window.requestAnimationFrame(() => {
      const target = document.getElementById(elementId);
      if (!target) return;
      if (elementId === 'diagnostico') {
        const assistantCard = target.querySelector<HTMLElement>(
          '[data-testid="diagnostic-assistant-card"]'
        );
        const focusEl = assistantCard ?? target;
        const rect = focusEl.getBoundingClientRect();
        const headerOffset = 76;
        const availableHeight = window.innerHeight - headerOffset;
        const targetTop =
          rect.height <= availableHeight
            ? window.scrollY +
              rect.top -
              headerOffset -
              Math.max(0, (availableHeight - rect.height) / 2)
            : window.scrollY + rect.top - headerOffset;
        window.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
        return;
      }
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleNavigateSection = (sectionId: string) => {
    if (activeView !== 'landing') {
      navigateToRoute('/', 'landing', null);
      window.setTimeout(() => scrollToElement(sectionId), 60);
    } else {
      scrollToElement(sectionId);
    }
  };

  const handleReturnHome = () => {
    navigateToRoute('/', 'landing', null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenTechnicianApply = () => {
    if (!FEATURE_FLAGS.ENABLE_TECHNICIAN_RECRUITMENT) {
      navigateToRoute('/', 'landing', null);
      return;
    }
    navigateToRoute('/red-especialistas', 'technician_apply', null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartDiagnostic = () => {
    trackBehaviorEvent({
      route: '/',
      eventType: 'hero_click',
      elementId: 'hero-start-diagnostic',
      elementLabel: 'Iniciar diagnóstico',
    });
    setWizardErrors({});
    setWizardDraft((prev) => ({
      ...prev,
      step: 1,
      operatingSystem: prev.operatingSystem ?? 'Windows',
    }));
    setExternalTriageTrigger({
      id: Date.now(),
      symptom: '',
      openComposer: true,
    });
    if (activeView !== 'landing') {
      navigateToRoute('/', 'landing', null);
    }
  };

  const handleQuickStartSymptom = (payload: {
    symptom: string;
    category?: IssueCategory;
  }) => {
    const cleanSymptom = payload.symptom.trim();
    if (!cleanSymptom) {
      handleStartDiagnostic();
      return;
    }
    trackBehaviorEvent({
      route: '/',
      eventType: 'hero_click',
      elementId: 'hero-quick-symptom',
      elementLabel: payload.category ?? cleanSymptom.slice(0, 48),
      metadata: { category: payload.category ?? null },
    });
    setWizardErrors({});
    setWizardDraft((prev) => ({
      ...prev,
      step: 1,
      category: payload.category ?? prev.category,
      operatingSystem: prev.operatingSystem ?? 'Windows',
    }));
    setExternalTriageTrigger({
      id: Date.now(),
      symptom: cleanSymptom,
      category: payload.category,
    });
    navigateToRoute('/', 'landing', null);
    scrollToElement('diagnostico');
  };

  const handleSelectCategoryFromLanding = (
    category: IssueCategory,
    serviceTier?: ServiceTier,
    billingMode: 'one_time' | 'pyme_monthly' = 'one_time'
  ) => {
    const resolvedTier: ServiceTier =
      serviceTier ??
      (billingMode === 'one_time' && wizardDraft.serviceTier.startsWith('Pyme')
        ? 'session_30'
        : wizardDraft.serviceTier);
    trackBehaviorEvent({
      route: '/',
      eventType: 'plan_select',
      elementId: `plan-${resolvedTier.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      elementLabel: `${resolvedTier} (${category})`,
      metadata: { billingMode, category },
    });
    const shouldLockTier = Boolean(serviceTier) || billingMode === 'pyme_monthly';
    setWizardErrors({});
    setWizardDraft((prev) => ({
      ...prev,
      step: 1,
      category,
      operatingSystem: prev.operatingSystem ?? 'Windows',
      serviceTier: resolvedTier,
      userLockedTier: shouldLockTier,
      billingMode,
    }));
    setExternalTriageTrigger({
      id: Date.now(),
      symptom:
        category !== 'Otro'
          ? `Necesito soporte técnico remoto para: ${category}.`
          : '',
      category,
      openComposer: true,
      preselectedTier: shouldLockTier ? resolvedTier : undefined,
      preselectedBillingMode: billingMode,
    });
    navigateToRoute('/', 'landing', null);
    scrollToElement('diagnostico');
  };

  const handleChangeWizardDraft = (patch: Partial<WizardDraft>) => {
    if (patch.step && patch.step !== wizardDraft.step) {
      trackBehaviorEvent({
        route: '/',
        eventType: 'wizard_step',
        elementId: `wizard-step-${patch.step}`,
        elementLabel: `Diagnóstico Paso ${patch.step}`,
        metadata: { step: patch.step },
      });
    }
    setWizardDraft((prev) => ({ ...prev, ...patch }));
  };

  const createTicketForOrganization = async (
    draft: WizardDraft,
    targetOrgId: string,
    options?: { operatorCreated?: boolean }
  ): Promise<SupportTicket | null> => {
    const targetOrg =
      organizations.find((o) => o.id === targetOrgId) ??
      organizations.find((o) => o.id === PUBLIC_PORTAL_ORG_ID) ??
      organizations[0];
    const resolvedOrgId = targetOrg?.id ?? targetOrgId;
    const newTicket = {
      ...createTicketFromDraft(draft, {
        organizationId: resolvedOrgId,
        organizationName: targetOrg?.name ?? 'Remote Support 365',
      }),
      consent_accepted: false,
      consent_accepted_at: null,
    };
    const result = await supportAdapter.persistTicket(newTicket, tickets, options);
    if (!result.ok) {
      setPersistenceError(
        result.error ?? 'No se pudo emitir el ticket. Intenta nuevamente.'
      );
      return null;
    }
    setPersistenceError(result.warning ?? null);
    setTickets(result.data);
    setAuditLogs(supportAdapter.loadAuditLogs());
    return newTicket;
  };

  const handleCreateQuickTicket = async (
    draft: WizardDraft
  ): Promise<SupportTicket | null> => {
    return createTicketForOrganization(draft, activeOrgId, { operatorCreated: true });
  };

  const handleSubmitTicket = async () => {
    const created = await createTicketForOrganization(
      wizardDraft,
      PUBLIC_PORTAL_ORG_ID
    );
    if (!created) return;
    trackBehaviorEvent({
      route: `/sesion/${created.ticket_code}`,
      eventType: 'wizard_step',
      elementId: 'wizard-submit-ticket',
      elementLabel: `Ticket creado (${created.service_tier})`,
      metadata: { serviceTier: created.service_tier, os: created.os_type },
    });
    return {
      ticketCode: created.ticket_code,
      openRoom: () => {
        navigateToRoute(
          `/sesion/${created.ticket_code}`,
          'connection_room',
          created.ticket_code
        );
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
    };
  };

  const getTicketScope = (ticketId: string) => {
    const t = tickets.find((item) => item.id === ticketId);
    return t
      ? { ticketCode: t.ticket_code, sessionToken: t.client_session_token }
      : undefined;
  };

  const handleMarkAgentDownloaded = async (
    ticketId: string,
    agentType: AgentInstallType
  ) => {
    const result = await supportAdapter.updateTicket(
      ticketId,
      { agent_downloaded: true, agent_type: agentType },
      tickets,
      getTicketScope(ticketId)
    );
    if (!result.ok) {
      setPersistenceError(result.error ?? 'Error al registrar descarga del agente.');
      return;
    }
    const updatedTicket = result.data.find((t) => t.id === ticketId);
    if (updatedTicket?.rustdesk_id) {
      setDevices((prev) =>
        supportAdapter.syncDeviceForTicket(updatedTicket, prev)
      );
    }
    setPersistenceError(null);
    setTickets(result.data);
  };

  const handleSaveRustDeskId = async (
    ticketId: string,
    rustdeskId: string,
    consentAccepted: boolean
  ): Promise<boolean> => {
    const result = await supportAdapter.updateTicket(
      ticketId,
      {
        rustdesk_id: rustdeskId,
        consent_accepted: consentAccepted,
        consent_accepted_at: consentAccepted ? new Date().toISOString() : null,
      },
      tickets,
      getTicketScope(ticketId)
    );
    if (!result.ok) {
      setPersistenceError(result.error ?? 'No se pudo guardar el ID de RustDesk.');
      return false;
    }
    const updatedTicket = result.data.find((t) => t.id === ticketId);
    if (updatedTicket) {
      setDevices((prev) =>
        supportAdapter.syncDeviceForTicket(updatedTicket, prev)
      );
      setAuditLogs(
        supportAdapter.appendAuditLog({
          organization_id: updatedTicket.organization_id,
          actor_type: 'client',
          actor_label: updatedTicket.client_name,
          action: 'Vinculó ID RustDesk 9 dígitos y aceptó consentimiento de acceso',
          target_ref: updatedTicket.ticket_code,
        })
      );
    }
    setPersistenceError(null);
    setTickets(result.data);
    return true;
  };

  const handleConfirmPayment = async (ticketId: string): Promise<boolean> => {
    const target = tickets.find((ticket) => ticket.id === ticketId);
    if (!target) {
      setPersistenceError('No se encontró el ticket para verificar el estado de pago.');
      return false;
    }

    if (isSupabaseConfigured()) {
      const isOperatorPortal = activeViewRef.current === 'tech_portal';
      const refreshed = await supportAdapter.syncFromSupabaseIfConfigured(
        isOperatorPortal ? undefined : { ticketCode: target.ticket_code }
      );
      const refreshedTicket = refreshed.data.tickets?.find(
        (ticket) => ticket.ticket_code === target.ticket_code
      );
      if (refreshed.ok && refreshed.data.tickets && refreshed.data.tickets.length > 0) {
        setTickets(refreshed.data.tickets);
      }
      if (refreshed.ok && refreshed.data.messages) {
        setMessages(refreshed.data.messages);
      }
      if (!refreshed.ok || !refreshedTicket || refreshedTicket.payment_status !== 'paid') {
        setPersistenceError(
          refreshed.error ??
            (isOperatorPortal
              ? 'El pago aún figura pendiente en el servidor. El cliente debe completar el checkout antes de iniciar la sesión.'
              : 'Tu pago aún se está confirmando con la pasarela. Intenta verificar nuevamente en unos segundos.')
        );
        return false;
      }
      setPersistenceError(null);
      return true;
    }

    const result = await supportAdapter.confirmPaymentAndReady(
      ticketId,
      tickets,
      getTicketScope(ticketId)
    );
    if (!result.ok) {
      setPersistenceError(result.error ?? 'Tu pago aún está en proceso de confirmación.');
      return false;
    }
    setPersistenceError(null);
    setTickets(result.data);
    return true;
  };

  const handleStartSession = async (ticketId: string) => {
    let target = tickets.find((t) => t.id === ticketId);
    let baseTickets = tickets;
    if (!target) {
      setPersistenceError('No se encontró el ticket seleccionado.');
      return;
    }

    if (isSupabaseConfigured()) {
      if (target.payment_status !== 'paid') {
        setPersistenceError('No se puede iniciar una sesión antes de verificar el pago.');
        return;
      }
      const supabase = getSupabaseClient();
      const { data: userData, error: userError } = supabase
        ? await supabase.auth.getUser()
        : { data: { user: null }, error: new Error('Cliente Supabase no disponible.') };
      const user = userData.user;
      if (userError || !user) {
        setPersistenceError('Inicia sesión con una cuenta técnica para comenzar.');
        return;
      }
      if (target.assigned_to && target.assigned_to !== user.id) {
        setPersistenceError('Este ticket ya está asignado a otro técnico.');
        return;
      }
      if (!target.assigned_to) {
        const member = members.find(
          (item) => item.user_id === user.id && item.organization_id === target?.organization_id
        );
        if (!member) {
          setPersistenceError('Tu cuenta no tiene una membresía activa para este ticket.');
          return;
        }
        const claim = await supportAdapter.claimTicketAtomically(
          ticketId,
          user.id,
          member.full_name,
          member.specialties.join(' · '),
          tickets
        );
        if (!claim.ok) {
          setPersistenceError(claim.error ?? 'No se pudo reclamar el ticket.');
          return;
        }
        setTickets(claim.data);
        baseTickets = claim.data;
        target = claim.data.find((item) => item.id === ticketId) ?? target;
      }
    }

    const patch: Partial<SupportTicket> = { status: 'in_progress' };
    if (!isSupabaseConfigured()) {
      const orgMember =
        members.find((m) => m.organization_id === (target?.organization_id ?? activeOrgId)) ??
        members[0];
      patch.assigned_to = target.assigned_to ?? orgMember?.user_id ?? '30000000-0000-4000-8000-000000000001';
      patch.assigned_technician_id = patch.assigned_to;
      patch.assigned_technician_name = target.assigned_technician_name ?? orgMember?.full_name ?? 'Carlos Mendoza';
      patch.assigned_technician_specialty = target.assigned_technician_specialty ??
        (orgMember && Array.isArray(orgMember.specialties)
          ? orgMember.specialties.join(' · ')
          : 'Windows & BSOD · Microsoft 365 & Outlook · Redes & VPN');
      patch.claimed_at = target.claimed_at ?? new Date().toISOString();
    }
    const result = await supportAdapter.updateTicket(
      ticketId,
      patch,
      baseTickets
    );
    if (!result.ok) {
      setPersistenceError(result.error ?? 'Error al iniciar la sesión.');
      return;
    }
    const updatedTicket = result.data.find((t) => t.id === ticketId);
    if (updatedTicket) {
      setSessions((prev) =>
        supportAdapter.syncSessionForTicket(updatedTicket, prev)
      );
      if (updatedTicket.rustdesk_id) {
        setDevices((prev) =>
          supportAdapter.syncDeviceForTicket(updatedTicket, prev)
        );
      }
    }
    setPersistenceError(null);
    setTickets(result.data);
  };

  const handleClaimTicketAtomically = async (
    ticketId: string,
    techId: string,
    techName: string,
    techSpecialty: string
  ) => {
    const result = await supportAdapter.claimTicketAtomically(
      ticketId,
      techId,
      techName,
      techSpecialty,
      tickets
    );
    if (!result.ok) {
      setPersistenceError(result.error ?? 'No se pudo reclamar el ticket.');
      return;
    }
    const updatedTicket = result.data.find((t) => t.id === ticketId);
    if (updatedTicket) {
      setSessions((prev) =>
        supportAdapter.syncSessionForTicket(updatedTicket, prev)
      );
    }
    setPersistenceError(null);
    setTickets(result.data);
    setAuditLogs(supportAdapter.loadAuditLogs());
  };

  const handleMarkHumanReviewed = async (
    ticketId: string,
    reviewerName?: string
  ) => {
    const target = tickets.find((t) => t.id === ticketId);
    const nowIso = new Date().toISOString();
    const reviewedBy =
      reviewerName?.trim() ||
      target?.assigned_technician_name ||
      'Especialista de soporte';
    const result = await supportAdapter.updateTicket(
      ticketId,
      {
        human_reviewed_at: nowIso,
        human_reviewed_by: reviewedBy,
      },
      tickets
    );
    if (!result.ok) {
      setPersistenceError(
        result.error ?? 'No se pudo registrar la revisión del especialista.'
      );
      return;
    }
    if (target) {
      setAuditLogs(
        supportAdapter.appendAuditLog({
          organization_id: target.organization_id,
          actor_type: 'technician',
          actor_label: reviewedBy,
          action: 'Validó manualmente el pre-diagnóstico del ticket',
          target_ref: target.ticket_code,
        })
      );
    }
    setPersistenceError(null);
    setTickets(result.data);
  };

  const handleResolveTicket = async (ticketId: string, resolutionNotes: string) => {
    const target = tickets.find((t) => t.id === ticketId);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const autoCaptureAt = new Date(nowMs + 48 * 3600 * 1000).toISOString();
    const reviewer =
      target?.human_reviewed_by ??
      target?.assigned_technician_name ??
      'Especialista de soporte';

    let verifiedAt: string | null = null;
    if (target) {
      try {
        const headers = await getOperatorAuthHeaders();
        const closeRes = await fetch(
          `/api/tickets/${encodeURIComponent(target.ticket_code)}/close-resolved`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ resolutionNotes }),
          }
        );
        if (closeRes.status === 409 || closeRes.status === 403) {
          const errJson = (await closeRes.json().catch(() => null)) as {
            error?: string;
          } | null;
          setPersistenceError(
            errJson?.error ??
              'No se cumple la evidencia doble (autorización, inicio técnico y heartbeat mutuo) para cerrar el ticket.'
          );
          return;
        }
        if (closeRes.ok) {
          const okJson = (await closeRes.json().catch(() => null)) as {
            ticket?: { closure_evidence_verified_at?: string | null };
          } | null;
          verifiedAt = okJson?.ticket?.closure_evidence_verified_at ?? nowIso;
        } else if (isSupabaseConfigured()) {
          const errJson = (await closeRes.json().catch(() => null)) as {
            error?: string;
          } | null;
          setPersistenceError(
            errJson?.error ?? 'No se pudo verificar la evidencia doble de cierre.'
          );
          return;
        }
      } catch {
        if (isSupabaseConfigured()) {
          setPersistenceError('Error de red al verificar evidencia doble de cierre.');
          return;
        }
      }
    }

    const result = await supportAdapter.updateTicket(
      ticketId,
      {
        status: 'pending_client_confirmation',
        resolution_notes: resolutionNotes,
        auto_capture_at: autoCaptureAt,
        resolved_at: null,
        human_reviewed_at: target?.human_reviewed_at ?? nowIso,
        human_reviewed_by: reviewer,
        ...(verifiedAt ? { closure_evidence_verified_at: verifiedAt } : {}),
      },
      tickets
    );
    if (!result.ok) {
      setPersistenceError(result.error ?? 'No se pudo enviar el informe de cierre.');
      return;
    }
    const updatedTicket = result.data.find((t) => t.id === ticketId);
    if (updatedTicket) {
      setSessions((prev) =>
        supportAdapter.syncSessionForTicket(updatedTicket, prev)
      );
    }
    if (target) {
      const msgRes = await supportAdapter.appendMessage(
        ticketId,
        'technician',
        'He finalizado la intervención y publicado el informe técnico de cierre. Por favor confirma en la parte superior de tu Sala si tu incidencia quedó resuelta y califica la atención de 1 a 5 estrellas (ventana de confirmación de 48 horas).',
        messages
      );
      if (msgRes.ok) {
        setMessages(msgRes.data);
      }
      setAuditLogs(
        supportAdapter.appendAuditLog({
          organization_id: target.organization_id,
          actor_type: 'technician',
          actor_label: reviewer,
          action:
            'Marcó la incidencia como resuelta · En espera de confirmación del cliente (auto-captura 48 h)',
          target_ref: target.ticket_code,
        })
      );
    }
    setPersistenceError(null);
    setTickets(result.data);
  };

  const getOperatorAuthHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      const sessionRes = supabase ? await supabase.auth.getSession() : null;
      const accessToken = sessionRes?.data.session?.access_token;
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
    }
    return headers;
  };

  const handleClientConfirmResolution = async (
    ticketId: string,
    rating: number,
    feedback: string
  ): Promise<boolean> => {
    const target = tickets.find((t) => t.id === ticketId);
    if (!target) return false;
    const scope = getTicketScope(ticketId);
    const sessionToken =
      scope?.sessionToken ||
      supportAdapter.getRoomToken(target.ticket_code) ||
      target.client_session_token;
    const techId = target.assigned_technician_id ?? target.assigned_to;

    try {
      const captureRes = await fetch('/api/payments/capture', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { 'x-ticket-token': sessionToken } : {}),
        },
        body: JSON.stringify({
          ticketCode: target.ticket_code,
          sessionToken,
          rating,
          feedback,
          gateway: target.payment_gateway ?? 'stripe',
          authorizationId: target.payment_authorization_id ?? undefined,
        }),
      });
      if (!captureRes.ok && isSupabaseConfigured()) {
        const errJson = (await captureRes.json().catch(() => null)) as {
          error?: string;
        } | null;
        setPersistenceError(
          errJson?.error ?? 'No se pudo capturar el pago confirmado.'
        );
        return false;
      }
    } catch {
      if (isSupabaseConfigured()) {
        setPersistenceError('Error de conexión al confirmar la captura de pago.');
        return false;
      }
    }

    const nowIso = new Date().toISOString();
    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              status: 'resolved' as const,
              payment_status: 'paid' as const,
              paid_at: t.paid_at ?? nowIso,
              resolved_at: nowIso,
              client_confirmed_at: nowIso,
              client_rating: rating,
              client_feedback: feedback || null,
              resolution_outcome: 'resolved' as const,
              auto_capture_at: null,
            }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);

    const finalized = updatedTickets.find((t) => t.id === ticketId);
    let nextMembers = members;
    if (techId) {
      nextMembers = supportAdapter.updateMemberRating(techId, rating, members);
      setMembers(nextMembers);
    }
    if (finalized) {
      setSessions((prev) =>
        supportAdapter.syncSessionForTicket(finalized, prev)
      );
      setPayouts((prev) =>
        supportAdapter.recordTechnicianPayoutForTicket(
          finalized,
          nextMembers,
          prev
        )
      );
    }
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'client',
        actor_label: target.client_name,
        action: `Confirmó resolución (${rating}★) y liberó captura de pago`,
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);
    return true;
  };

  const handleClientReportUnresolved = async (
    ticketId: string,
    feedback: string
  ): Promise<boolean> => {
    const target = tickets.find((t) => t.id === ticketId);
    if (!target) return false;
    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              status: 'in_progress' as const,
              auto_capture_at: null,
              client_feedback: feedback || t.client_feedback || null,
            }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);

    const detail = feedback
      ? `El cliente reportó que el problema persiste y detuvo la auto-captura: "${feedback}"`
      : 'El cliente reportó que el problema persiste y solicitó revisión administrativa (auto-captura detenida).';
    const msgRes = await supportAdapter.appendMessage(
      ticketId,
      'client',
      detail,
      messages,
      getTicketScope(ticketId)
    );
    if (msgRes.ok) {
      setMessages(msgRes.data);
    }
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'client',
        actor_label: target.client_name,
        action:
          'Reportó persistencia del problema · Auto-captura detenida y escalado a revisión',
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);
    return true;
  };

  const handleAdminAutoCapture = async (ticketId: string): Promise<void> => {
    const target = tickets.find((t) => t.id === ticketId);
    if (!target) return;

    try {
      const headers = await getOperatorAuthHeaders();
      const res = await fetch('/api/payments/capture', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ticketCode: target.ticket_code,
          gateway: target.payment_gateway ?? 'stripe',
          authorizationId: target.payment_authorization_id ?? undefined,
        }),
      });
      if (!res.ok && isSupabaseConfigured()) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setPersistenceError(err?.error ?? 'No se pudo ejecutar la auto-captura.');
        return;
      }
    } catch {
      if (isSupabaseConfigured()) {
        setPersistenceError('Error de red al ejecutar la auto-captura.');
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              status: 'resolved' as const,
              payment_status: 'paid' as const,
              paid_at: t.paid_at ?? nowIso,
              resolved_at: nowIso,
              client_confirmed_at: t.client_confirmed_at ?? nowIso,
              resolution_outcome: 'resolved' as const,
              auto_capture_at: null,
            }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);
    const finalized = updatedTickets.find((t) => t.id === ticketId);
    if (finalized) {
      setPayouts((prev) =>
        supportAdapter.recordTechnicianPayoutForTicket(finalized, members, prev)
      );
    }
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'technician',
        actor_label: currentUser?.full_name ?? 'Administrador',
        action: 'Ejecutó auto-captura administrativa (ventana 48 h) y cerró el ticket',
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);
  };

  const handleMarkClientNoShow = async (
    ticketId: string,
    reason?: string
  ): Promise<void> => {
    const target = tickets.find((t) => t.id === ticketId);
    if (!target) return;

    let noShowCount = (target.client_no_show_count ?? 0) + 1;
    let isRepeatNoShow = noShowCount >= 2;
    try {
      const headers = await getOperatorAuthHeaders();
      const res = await fetch(
        `/api/tickets/${encodeURIComponent(target.ticket_code)}/no-show`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ reason }),
        }
      );
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as {
          noShowCount?: number;
          isRepeatNoShow?: boolean;
        } | null;
        if (typeof data?.noShowCount === 'number') noShowCount = data.noShowCount;
        if (typeof data?.isRepeatNoShow === 'boolean') isRepeatNoShow = data.isRepeatNoShow;
      } else if (isSupabaseConfigured()) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setPersistenceError(err?.error ?? 'No se pudo registrar el no-show.');
        return;
      }
    } catch {
      if (isSupabaseConfigured()) {
        setPersistenceError('Error de red al registrar no-show.');
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              payment_status: t.payment_status === 'authorized' ? ('voided' as const) : t.payment_status,
              status: t.payment_status === 'authorized' ? ('refunded' as const) : t.status,
              resolution_outcome: 'client_absent' as const,
              auto_capture_at: null,
              no_show_marked_at: nowIso,
              no_show_reason: reason ?? 'Cliente no se presentó a la sesión remota.',
              client_no_show_count: noShowCount,
              is_repeat_no_show: isRepeatNoShow,
            }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);
    setPayouts((prev) => supportAdapter.cancelTechnicianPayoutForTicket(ticketId, prev));
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'technician',
        actor_label: currentUser?.full_name ?? 'Especialista',
        action: `Registró no-show del cliente (acumulado: ${noShowCount})`,
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);
  };

  const handleAdminVoidAuthorization = async (
    ticketId: string,
    outcome: Exclude<ResolutionOutcome, 'resolved'>
  ): Promise<void> => {
    const target = tickets.find((t) => t.id === ticketId);
    if (!target) return;

    try {
      const headers = await getOperatorAuthHeaders();
      const res = await fetch('/api/payments/void', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ticketCode: target.ticket_code,
          resolutionOutcome: outcome,
          gateway: target.payment_gateway ?? 'stripe',
          authorizationId: target.payment_authorization_id ?? undefined,
        }),
      });
      if (!res.ok && isSupabaseConfigured()) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        setPersistenceError(err?.error ?? 'No se pudo anular la retención.');
        return;
      }
    } catch {
      if (isSupabaseConfigured()) {
        setPersistenceError('Error de red al anular la retención.');
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              payment_status: 'voided' as const,
              status: 'refunded' as const,
              resolution_outcome: outcome,
              auto_capture_at: null,
              resolved_at: nowIso,
            }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);
    setPayouts((prev) =>
      supportAdapter.cancelTechnicianPayoutForTicket(ticketId, prev)
    );
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'technician',
        actor_label: currentUser?.full_name ?? 'Administrador',
        action: `Anuló retención pre-autorizada ($0 comisión · motivo: ${outcome})`,
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);
  };

  const handleSettleTechnicianPayouts = (
    technicianId: string,
    batchReference: string
  ) => {
    const next = supportAdapter.settleTechnicianPayoutsBatch(
      technicianId,
      batchReference,
      payouts
    );
    setPayouts(next);
    const member = members.find(
      (m) => m.user_id === technicianId || m.id === technicianId
    );
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: activeOrgId,
        actor_type: 'technician',
        actor_label: currentUser?.full_name ?? 'Tesorería Admin',
        action: `Liquidó lote semanal (${batchReference}) a ${member?.full_name ?? technicianId}`,
        target_ref: batchReference,
      })
    );
  };

  const handleReopenTicket = async (ticketId: string) => {
    const result = await supportAdapter.updateTicket(
      ticketId,
      { status: 'in_progress', resolved_at: null },
      tickets
    );
    if (!result.ok) {
      setPersistenceError(result.error ?? 'No se pudo reabrir el ticket.');
      return;
    }
    const updatedTicket = result.data.find((t) => t.id === ticketId);
    if (updatedTicket) {
      setSessions((prev) =>
        supportAdapter.syncSessionForTicket(updatedTicket, prev)
      );
    }
    setPersistenceError(null);
    setTickets(result.data);
  };

  const handleReassignTicket = async (payload: {
    ticketId: string;
    nextTechId: string | null;
    nextTechName: string | null;
    nextTechSpecialty: string | null;
    handoverNotes: string;
  }): Promise<{ ok: boolean; error?: string; summary?: string }> => {
    const target = tickets.find((t) => t.id === payload.ticketId);
    if (!target) {
      return { ok: false, error: 'No se encontró el ticket seleccionado.' };
    }

    let serverHandoverMessage: TicketMessage | null = null;
    let resolvedNextTechName = payload.nextTechName;
    let resolvedNextTechSpecialty = payload.nextTechSpecialty;
    let resolvedStatus: SupportTicket['status'] = payload.nextTechId
      ? 'in_progress'
      : target.payment_status === 'authorized' || target.payment_status === 'paid'
        ? 'ready_to_connect'
        : 'waiting_payment';

    try {
      const supabase = getSupabaseClient();
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;
      const accessToken = session?.access_token;
      const res = await fetch(
        `/api/admin/tickets/${encodeURIComponent(payload.ticketId)}/reassign`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({
            organizationId: target.organization_id,
            nextTechId: payload.nextTechId,
            nextTechName: payload.nextTechName,
            nextTechSpecialty: payload.nextTechSpecialty,
            handoverNotes: payload.handoverNotes,
          }),
        }
      );

      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          nextTechName?: string | null;
          nextTechSpecialty?: string | null;
          status?: SupportTicket['status'];
          handoverMessage?: TicketMessage;
        } | null;
        if (json?.nextTechName !== undefined) {
          resolvedNextTechName = json.nextTechName;
        }
        if (json?.nextTechSpecialty !== undefined) {
          resolvedNextTechSpecialty = json.nextTechSpecialty;
        }
        if (json?.status) {
          resolvedStatus = json.status;
        }
        if (json?.handoverMessage) {
          serverHandoverMessage = json.handoverMessage;
        }
      } else if (isSupabaseConfigured()) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        return {
          ok: false,
          error: err?.error ?? 'No se pudo reasignar el ticket en el servidor.',
        };
      }
    } catch {
      if (isSupabaseConfigured()) {
        return {
          ok: false,
          error: 'Error de red al reasignar el ticket.',
        };
      }
    }

    const nowIso = new Date().toISOString();
    const previousAssignee = target.assigned_technician_name || 'Cola prioritaria';

    // Regla de caja: solo mutamos la asignación y el estado operativo; nunca tocamos payment_status ni payouts.
    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === payload.ticketId
          ? {
              ...t,
              assigned_to: payload.nextTechId,
              assigned_technician_id: payload.nextTechId,
              assigned_technician_name: resolvedNextTechName,
              assigned_technician_specialty: resolvedNextTechSpecialty,
              status: resolvedStatus,
              claimed_at: payload.nextTechId ? nowIso : null,
            }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);

    const handoverText = payload.nextTechId
      ? `Relevo / Escalamiento técnico (${previousAssignee} → ${resolvedNextTechName ?? 'Especialista Asignado'}): ${payload.handoverNotes}`
      : `Devuelto a cola prioritaria (desde ${previousAssignee}): ${payload.handoverNotes}`;

    const systemMsg: TicketMessage = serverHandoverMessage ?? {
      id: generateUuid(),
      ticket_id: payload.ticketId,
      sender_role: 'system',
      message: handoverText,
      created_at: nowIso,
    };
    const nextMessages = messages.some((m) => m.id === systemMsg.id)
      ? messages
      : [...messages, systemMsg];
    supportAdapter.saveMessages(nextMessages);
    setMessages(nextMessages);

    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'technician',
        actor_label: currentUser?.full_name ?? 'Operador',
        action: payload.nextTechId
          ? `Reasignó ${target.ticket_code} (${previousAssignee} → ${resolvedNextTechName ?? 'Especialista'}) con notas de traspaso (sin doble cobro)`
          : `Devolvió ${target.ticket_code} a cola prioritaria con notas de traspaso (sin doble cobro)`,
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);

    const summary = payload.nextTechId
      ? `${target.ticket_code} reasignado a ${resolvedNextTechName ?? 'nuevo especialista'} con notas de traspaso (sin doble cobro).`
      : `${target.ticket_code} devuelto a la cola prioritaria con notas de traspaso (sin doble cobro).`;
    return { ok: true, summary };
  };

  const handleProposePriceAdjustment = async (payload: {
    ticketId: string;
    proposedTier: ServiceTier;
    justification: string;
  }): Promise<{ ok: boolean; error?: string; summary?: string }> => {
    const target = tickets.find((t) => t.id === payload.ticketId);
    if (!target) {
      return { ok: false, error: 'No se encontró el ticket seleccionado.' };
    }
    const proposalCheck = createPriceAdjustmentProposal({
      currentTier: target.service_tier,
      proposedTier: payload.proposedTier,
      justification: payload.justification,
      proposedBy: target.assigned_technician_name || currentUser?.full_name || 'Especialista',
    });
    if (!proposalCheck.ok) {
      return { ok: false, error: proposalCheck.error };
    }

    let resolvedProposal = proposalCheck.proposal;
    let serverMsg: TicketMessage | null = null;

    try {
      const supabase = getSupabaseClient();
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;
      const accessToken = session?.access_token;
      const res = await fetch(
        `/api/tickets/${encodeURIComponent(payload.ticketId)}/price-adjustment/propose`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({
            proposedTier: payload.proposedTier,
            justification: payload.justification,
            proposedBy: target.assigned_technician_name || currentUser?.full_name,
          }),
        }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          proposal?: SupportTicket['price_adjustment_proposal'];
          systemMessage?: TicketMessage;
        } | null;
        if (json?.proposal) resolvedProposal = json.proposal;
        if (json?.systemMessage) serverMsg = json.systemMessage;
      } else if (isSupabaseConfigured()) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        return { ok: false, error: err?.error ?? 'No se pudo enviar la propuesta al cliente.' };
      }
    } catch {
      if (isSupabaseConfigured()) {
        return { ok: false, error: 'Error de red enviando la propuesta de ajuste.' };
      }
    }

    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === payload.ticketId
          ? { ...t, price_adjustment_proposal: resolvedProposal }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);

    const sysMsg: TicketMessage = serverMsg ?? {
      id: generateUuid(),
      ticket_id: payload.ticketId,
      sender_role: 'system',
      message: `Propuesta de ajuste de tarifa (${resolvedProposal.current_tier} → ${resolvedProposal.proposed_tier}): ${resolvedProposal.justification}. Requiere tu autorización explícita en esta sala.`,
      created_at: new Date().toISOString(),
    };
    const nextMessages = messages.some((m) => m.id === sysMsg.id)
      ? messages
      : [...messages, sysMsg];
    supportAdapter.saveMessages(nextMessages);
    setMessages(nextMessages);

    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'technician',
        actor_label: currentUser?.full_name ?? 'Operador',
        action: `Propuso ajuste de tarifa en ${target.ticket_code} (${resolvedProposal.current_tier} → ${resolvedProposal.proposed_tier}, pendiente de aprobación del cliente)`,
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);

    return {
      ok: true,
      summary: `Propuesta enviada al cliente (${resolvedProposal.current_tier} → ${resolvedProposal.proposed_tier}). Esperando autorización explícita.`,
    };
  };

  const handleClientRespondPriceAdjustment = async (
    ticketId: string,
    decision: 'approve' | 'reject'
  ): Promise<{ ok: boolean; error?: string }> => {
    const target = tickets.find((t) => t.id === ticketId);
    if (!target) {
      return { ok: false, error: 'Ticket no encontrado.' };
    }
    const localApplied = applyClientPriceAdjustmentDecision(
      {
        service_tier: target.service_tier,
        price_adjustment_proposal: target.price_adjustment_proposal,
      },
      decision,
      true
    );
    if (!localApplied.ok) {
      return { ok: false, error: localApplied.error };
    }

    let nextTier = localApplied.service_tier;
    let nextProposal = localApplied.price_adjustment_proposal;
    let serverMsg: TicketMessage | null = null;

    try {
      const roomToken =
        supportAdapter.getRoomToken(target.ticket_code) ?? target.client_session_token;
      const res = await fetch(
        `/api/tickets/${encodeURIComponent(ticketId)}/price-adjustment/respond`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(roomToken ? { 'x-ticket-token': roomToken } : {}),
          },
          body: JSON.stringify({ decision }),
        }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          service_tier?: ServiceTier;
          proposal?: SupportTicket['price_adjustment_proposal'];
          systemMessage?: TicketMessage;
        } | null;
        if (json?.service_tier) nextTier = json.service_tier;
        if (json?.proposal) nextProposal = json.proposal;
        if (json?.systemMessage) serverMsg = json.systemMessage;
      } else if (isSupabaseConfigured()) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        return { ok: false, error: err?.error ?? 'No se pudo registrar tu decisión en el servidor.' };
      }
    } catch {
      if (isSupabaseConfigured()) {
        return { ok: false, error: 'Error de red enviando tu decisión.' };
      }
    }

    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === ticketId
          ? {
              ...t,
              service_tier: nextTier,
              price_adjustment_proposal: nextProposal,
            }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);

    const sysMsg: TicketMessage = serverMsg ?? {
      id: generateUuid(),
      ticket_id: ticketId,
      sender_role: 'system',
      message:
        decision === 'approve'
          ? `El cliente autorizó explícitamente el ajuste de tarifa a ${nextTier}.`
          : `El cliente rechazó el ajuste de tarifa y mantiene su plan actual (${nextTier}).`,
      created_at: new Date().toISOString(),
    };
    const nextMessages = messages.some((m) => m.id === sysMsg.id)
      ? messages
      : [...messages, sysMsg];
    supportAdapter.saveMessages(nextMessages);
    setMessages(nextMessages);

    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'client',
        actor_label: target.client_name,
        action:
          decision === 'approve'
            ? `Autorizó ajuste de tarifa en ${target.ticket_code} a ${nextTier}`
            : `Rechazó ajuste de tarifa en ${target.ticket_code} (mantiene ${nextTier})`,
        target_ref: target.ticket_code,
      })
    );
    return { ok: true };
  };

  const handleCloseHardwareFault = async (payload: {
    ticketId: string;
    component: string;
    diagnosis: string;
    workshopRecommendation: string;
  }): Promise<{ ok: boolean; error?: string; summary?: string }> => {
    const target = tickets.find((t) => t.id === payload.ticketId);
    if (!target) {
      return { ok: false, error: 'No se encontró el ticket seleccionado.' };
    }
    const localClosure = buildHardwareFaultClosure(target, {
      component: payload.component,
      diagnosis: payload.diagnosis,
      workshopRecommendation: payload.workshopRecommendation,
      technicianName:
        target.assigned_technician_name || currentUser?.full_name || 'Especialista Remote Support 365',
    });
    if (!localClosure.ok) {
      return { ok: false, error: localClosure.error };
    }

    let report = localClosure.report;
    let serverMsg: TicketMessage | null = null;

    try {
      const supabase = getSupabaseClient();
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;
      const accessToken = session?.access_token;
      const res = await fetch(
        `/api/tickets/${encodeURIComponent(payload.ticketId)}/hardware-fault`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({
            component: payload.component,
            diagnosis: payload.diagnosis,
            workshopRecommendation: payload.workshopRecommendation,
            technicianName: target.assigned_technician_name || currentUser?.full_name,
          }),
        }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          report?: SupportTicket['hardware_diagnosis_report'];
          systemMessage?: TicketMessage;
        } | null;
        if (json?.report) report = json.report;
        if (json?.systemMessage) serverMsg = json.systemMessage;
      } else if (isSupabaseConfigured()) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        return { ok: false, error: err?.error ?? 'No se pudo cerrar por fallo de hardware.' };
      }
    } catch {
      if (isSupabaseConfigured()) {
        return { ok: false, error: 'Error de red cerrando por fallo de hardware.' };
      }
    }

    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === payload.ticketId
          ? {
              ...t,
              status: 'closed_hardware_fault' as const,
              payment_status: 'voided' as const,
              resolution_outcome: 'hardware_fault' as const,
              auto_capture_at: null,
              resolved_at: report.issued_at,
              resolution_notes: report.report_text,
              hardware_diagnosis_report: report,
            }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);
    setPayouts((prev) =>
      supportAdapter.cancelTechnicianPayoutForTicket(payload.ticketId, prev)
    );

    const sysMsg: TicketMessage = serverMsg ?? {
      id: generateUuid(),
      ticket_id: payload.ticketId,
      sender_role: 'system',
      message: `Cierre por fallo físico de hardware (${report.component}). Se generó tu Informe Oficial de Diagnóstico y se anuló el cobro ($0.00 USD).`,
      created_at: report.issued_at,
    };
    const nextMessages = messages.some((m) => m.id === sysMsg.id)
      ? messages
      : [...messages, sysMsg];
    supportAdapter.saveMessages(nextMessages);
    setMessages(nextMessages);

    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'technician',
        actor_label: report.technician_name,
        action: `Cerró ${target.ticket_code} por fallo físico de hardware (${report.component}) · Auto-void $0`,
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);

    return {
      ok: true,
      summary: `Cerrado por Fallo de Hardware (${report.component}) · Auto-void $0 e Informe Oficial emitido.`,
    };
  };

  const handleTogglePauseConnection = async (
    ticketId: string,
    action: 'pause' | 'resume',
    reason?: string
  ): Promise<{ ok: boolean; error?: string; summary?: string }> => {
    const target = tickets.find((t) => t.id === ticketId);
    if (!target) {
      return { ok: false, error: 'No se encontró el ticket seleccionado.' };
    }
    const localPause = action === 'pause' ? buildConnectionPausePatch({ reason }) : null;
    let serverMsg: TicketMessage | null = null;
    let pausedAt: string | null = localPause?.paused_at ?? null;
    let reconnectExpiresAt: string | null = localPause?.reconnect_expires_at ?? null;
    let pauseReason: string | null = localPause?.pause_reason ?? null;

    try {
      const supabase = getSupabaseClient();
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;
      const accessToken = session?.access_token;
      const res = await fetch(
        `/api/tickets/${encodeURIComponent(ticketId)}/pause`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          body: JSON.stringify({ action, reason }),
        }
      );
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          paused_at?: string | null;
          reconnect_expires_at?: string | null;
          pause_reason?: string | null;
          systemMessage?: TicketMessage;
        } | null;
        if (json?.paused_at !== undefined) pausedAt = json.paused_at;
        if (json?.reconnect_expires_at !== undefined) reconnectExpiresAt = json.reconnect_expires_at;
        if (json?.pause_reason !== undefined) pauseReason = json.pause_reason;
        if (json?.systemMessage) serverMsg = json.systemMessage;
      } else if (isSupabaseConfigured()) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        return { ok: false, error: err?.error ?? 'No se pudo actualizar la pausa de sesión.' };
      }
    } catch {
      if (isSupabaseConfigured()) {
        return { ok: false, error: 'Error de red actualizando la pausa de sesión.' };
      }
    }

    const updatedTickets = sortTicketsDeterministically(
      tickets.map((t) =>
        t.id === ticketId
          ? action === 'pause'
            ? {
                ...t,
                status: 'paused_connection_lost' as const,
                paused_at: pausedAt,
                reconnect_expires_at: reconnectExpiresAt,
                pause_reason: pauseReason,
                auto_capture_at: null,
              }
            : {
                ...t,
                status: 'in_progress' as const,
                paused_at: null,
                reconnect_expires_at: null,
                pause_reason: null,
              }
          : t
      )
    );
    supportAdapter.saveTickets(updatedTickets);
    setTickets(updatedTickets);

    const nowIso = new Date().toISOString();
    const sysMsg: TicketMessage = serverMsg ?? {
      id: generateUuid(),
      ticket_id: ticketId,
      sender_role: 'system',
      message:
        action === 'pause'
          ? `Sesión pausada por interrupción de red/energía. Reloj SLA y pre-autorización congelados por 24 h sin doble cobro. Reconecta desde /sesion/${target.ticket_code}.`
          : `Sesión reanudada correctamente sobre el mismo ticket ${target.ticket_code} (sin cargos adicionales).`,
      created_at: nowIso,
    };
    const nextMessages = messages.some((m) => m.id === sysMsg.id)
      ? messages
      : [...messages, sysMsg];
    supportAdapter.saveMessages(nextMessages);
    setMessages(nextMessages);

    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'technician',
        actor_label: currentUser?.full_name ?? 'Operador',
        action:
          action === 'pause'
            ? `Pausó ${target.ticket_code} por interrupción de red/energía (ventana de reconexión 24 h)`
            : `Reanudó ${target.ticket_code} tras interrupción de red/energía`,
        target_ref: target.ticket_code,
      })
    );
    setPersistenceError(null);

    return {
      ok: true,
      summary:
        action === 'pause'
          ? 'Sesión pausada por 24 h (SLA y pre-autorización congelados sin doble cobro).'
          : 'Sesión reanudada correctamente sobre el mismo ticket.',
    };
  };

  const handleSendMessage = async (
    ticketId: string,
    role: 'client' | 'technician',
    text: string
  ) => {
    const result = await supportAdapter.appendMessage(
      ticketId,
      role,
      text,
      messages,
      role === 'client' ? getTicketScope(ticketId) : undefined
    );
    if (!result.ok) {
      setPersistenceError(result.error ?? 'No se pudo enviar el mensaje.');
      return;
    }
    setPersistenceError(null);
    setMessages(result.data);
  };

  const handleUpdateMemberAvailability = (
    memberId: string,
    patch: Partial<{
      availability_status: TechnicianAvailability;
      specialties: TechnicianSpecialty[];
      accepting_requests: boolean;
    }>
  ) => {
    const next = supportAdapter.updateMemberAvailability(memberId, patch, members);
    setMembers(next);
  };

  const handleChangeDispatchMode = (mode: DispatchMode) => {
    const next = supportAdapter.updateOrganizationSettings(
      activeOrgId,
      { dispatch_mode: mode },
      organizations
    );
    setOrganizations(next);
  };

  const handleInviteMember = (input: {
    full_name: string;
    email: string;
    member_type: MemberTierType;
    agreed_ticket_rate_usd: number;
    specialties: TechnicianSpecialty[];
  }) => {
    const next = supportAdapter.inviteMember(
      { ...input, organization_id: activeOrgId },
      members
    );
    setMembers(next);
    setAuditLogs(supportAdapter.loadAuditLogs());
  };

  const handleUpdateMemberRole = async (
    memberId: string,
    nextRole: OrganizationMember['role']
  ): Promise<{ ok: boolean; error?: string }> => {
    const target = members.find((m) => m.id === memberId);
    if (!target || target.role === 'owner' || nextRole === 'owner') {
      return {
        ok: false,
        error: 'Bloqueo de seguridad: no está permitido degradar o modificar al Owner.',
      };
    }
    if (isSupabaseConfigured()) {
      const serverRes = await updateTeamMemberAccess({
        memberId,
        organizationId: activeOrgId,
        role: nextRole,
      });
      if (!serverRes.ok) {
        return serverRes;
      }
    }
    const next = supportAdapter.updateMemberAccess(
      memberId,
      { role: nextRole },
      members,
      currentUser?.full_name ?? 'Owner'
    );
    setMembers(next);
    setAuditLogs(supportAdapter.loadAuditLogs());
    return { ok: true };
  };

  const handleToggleMemberStatus = async (
    memberId: string,
    nextStatus: 'active' | 'suspended'
  ): Promise<{ ok: boolean; error?: string }> => {
    const target = members.find((m) => m.id === memberId);
    if (!target || target.role === 'owner') {
      return {
        ok: false,
        error: 'Bloqueo de seguridad: no está permitido suspender al Owner.',
      };
    }
    if (isSupabaseConfigured()) {
      const serverRes = await updateTeamMemberAccess({
        memberId,
        organizationId: activeOrgId,
        status: nextStatus,
      });
      if (!serverRes.ok) {
        return serverRes;
      }
    }
    const next = supportAdapter.updateMemberAccess(
      memberId,
      { status: nextStatus },
      members,
      currentUser?.full_name ?? 'Owner'
    );
    setMembers(next);
    setAuditLogs(supportAdapter.loadAuditLogs());
    return { ok: true };
  };

  const handleRecordTeamInviteAudit = (summary: {
    fullName: string;
    email: string;
    role: string;
  }) => {
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: activeOrgId,
        actor_type: 'system',
        actor_label: currentUser?.full_name ?? 'Operador',
        action: `Generó invitación directa (72 h) con rol ${summary.role} para ${summary.fullName}`,
        target_ref: summary.email,
      })
    );
  };

  const handleToggleAiAgent = (agentId: string) => {
    const next = aiAgents.map((a) =>
      a.id === agentId ? { ...a, is_enabled: !a.is_enabled } : a
    );
    supportAdapter.saveAiAgents(next);
    setAiAgents(next);
  };

  const handleToggleAiGovernanceRule = (agentId: string, ruleId: string) => {
    const next = aiAgents.map((a) => {
      if (a.id !== agentId) return a;
      return {
        ...a,
        governance_rules: a.governance_rules.map((r) =>
          r.id === ruleId ? { ...r, enabled: !r.enabled } : r
        ),
      };
    });
    supportAdapter.saveAiAgents(next);
    setAiAgents(next);
  };

  const handleSaveOrgSettings = (
    patch: Partial<
      Pick<Organization, 'name' | 'rustdesk_relay_domain' | 'payment_gateway'>
    >
  ) => {
    const next = supportAdapter.updateOrganizationSettings(
      activeOrgId,
      patch,
      organizations
    );
    setOrganizations(next);
  };

  const handleResetToNewTicket = () => {
    setWizardDraft(INITIAL_WIZARD_DRAFT);
    setWizardErrors({});
    navigateToRoute('/', 'landing', null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitEnterpriseLead = (lead: {
    companyName: string;
    contactEmail: string;
    teamSize: string;
    planInterest?: string;
  }) => {
    supportAdapter.persistEnterpriseLead({
      id: `LEAD-${Date.now()}`,
      ...lead,
      createdAt: new Date().toISOString(),
    });
  };

  const handleAuthenticated = (profile: UserAccountProfile) => {
    supportAdapter.saveUserProfile(profile);
    setCurrentUser(profile);
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: activeOrgId,
        actor_type: profile.role === 'client' ? 'client' : 'technician',
        actor_label: profile.full_name,
        action: `Acceso autenticado (+18 verificado · ${profile.terms_version})`,
        target_ref: profile.email,
      })
    );
  };

  const handleSignOutAccount = () => {
    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      if (supabase) {
        void supabase.auth.signOut();
      }
    }
    supportAdapter.clearUserProfile();
    setCurrentUser(null);
  };

  const handleExportClientData = (ticketId: string, verifiedExportPayload?: unknown) => {
    const ticket = tickets.find((t) => t.id === ticketId);
    if (!ticket || !verifiedExportPayload) {
      setPersistenceError('Se requiere verificación por código OTP enviado al correo para descargar tus datos.');
      return;
    }
    triggerJsonDownload(
      `datos-rs365-${ticket.ticket_code}.json`,
      JSON.stringify(verifiedExportPayload, null, 2)
    );
  };

  const handleExportUserOrOrgData = (verifiedExportPayload?: unknown) => {
    if (!verifiedExportPayload) {
      setPersistenceError('Se requiere verificación por código OTP enviado al correo para exportar datos.');
      return;
    }
    triggerJsonDownload(
      `portabilidad-rs365-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(verifiedExportPayload, null, 2)
    );
  };

  const handleAnonymizeClientData = async (
    ticketId: string,
    anonymizedAt?: string
  ): Promise<boolean> => {
    if (!anonymizedAt) {
      setPersistenceError('Se requiere verificación por código OTP enviado al correo para eliminar tus datos.');
      return false;
    }
    const target = tickets.find((t) => t.id === ticketId);
    const next = tickets.map((t) =>
      t.id === ticketId
        ? {
            ...t,
            client_name: 'Usuario Anonimizado',
            client_email: 'eliminado@anonimizado.invalid',
            client_birth_date: null,
            rustdesk_id: null,
            marketing_opt_in: false,
            anonymized_at: anonymizedAt,
          }
        : t
    );
    supportAdapter.saveTickets(next);
    setTickets(next);
    if (target) {
      supportAdapter.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'client',
        actor_label: 'Titular de Datos (OTP Verificado)',
        action: 'Solicitó eliminación y anonimización de datos personales verificada por OTP',
        target_ref: target.ticket_code,
      });
    }
    setPersistenceError(null);
    setAuditLogs(supportAdapter.loadAuditLogs());
    return true;
  };

  const handleDeletePersonalData = async (verified?: boolean) => {
    if (!verified) {
      setPersistenceError('Se requiere verificación por código OTP enviado al correo para eliminar datos personales.');
      return;
    }
    const actorLabel = currentUser?.full_name ?? 'Usuario / Operador';
    const nowIso = new Date().toISOString();
    if (currentUser) {
      const normalizedEmail = String(currentUser.email ?? '').toLowerCase();
      const next = tickets.map((t) =>
        String(t?.client_email ?? '').toLowerCase() === normalizedEmail
          ? {
              ...t,
              client_name: 'Usuario Anonimizado',
              client_email: 'eliminado@anonimizado.invalid',
              client_birth_date: null,
              rustdesk_id: null,
              marketing_opt_in: false,
              anonymized_at: nowIso,
            }
          : t
      );
      supportAdapter.saveTickets(next);
      setTickets(next);
    }
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: activeOrgId,
        actor_type: 'client',
        actor_label: actorLabel,
        action:
          'Solicitó eliminación y anonimización de datos personales verificada por OTP',
        target_ref: currentUser?.email ?? activeOrgId,
      })
    );
    handleSignOutAccount();
  };

  const lazyFallback = (
    <div
      role="status"
      aria-live="polite"
      className="min-h-[60vh] flex items-center justify-center bg-[#F8FAFC] px-4 py-16"
    >
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 shadow-xs text-center space-y-1">
        <p className="text-sm font-semibold text-[#0B192C]">
          Cargando módulo seguro...
        </p>
        <p className="text-xs text-slate-600">
          Preparando la interfaz de Remote Support 365.
        </p>
      </div>
    </div>
  );

  const sharedOverlays = (
    <>
      {legalDocTab !== null && (
        <Suspense fallback={null}>
          <LegalDocsModal
            isOpen={true}
            activeTab={legalDocTab}
            onSelectTab={setLegalDocTab}
            onClose={() => setLegalDocTab(null)}
          />
        </Suspense>
      )}
      {activeView !== 'tech_portal' && activeView !== 'admin_panel' && (
        <CookieConsentBanner
          isOpen={cookieBannerOpen}
          onClose={() => setCookieBannerOpen(false)}
          onOpenPrivacyPolicy={() => setLegalDocTab('privacy')}
        />
      )}
      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={true}
            currentUser={currentUser}
            onClose={() => setAuthModalOpen(false)}
            onAuthenticated={handleAuthenticated}
            onSignOut={handleSignOutAccount}
            onOpenLegalDoc={setLegalDocTab}
            onExportUserData={handleExportUserOrOrgData}
            onDeleteUserData={handleDeletePersonalData}
          />
        </Suspense>
      )}
      {ticketLookupOpen && (
        <Suspense fallback={null}>
          <TicketLookupModal
            isOpen={true}
            recentTickets={tickets.filter(
              (t) =>
                Boolean(t.client_session_token) &&
                t.organization_id === PUBLIC_PORTAL_ORG_ID
            )}
            onClose={() => setTicketLookupOpen(false)}
            onSelectTicketCode={(ticketCode) => {
              setTicketLookupOpen(false);
              navigateToRoute(
                `/sesion/${ticketCode}`,
                'connection_room',
                ticketCode
              );
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </Suspense>
      )}
    </>
  );

  const syncAdminGovernanceTelemetry = useCallback(async () => {
    setAiInteractions(loadAiInteractions());
    setPolicyInfractions(loadPolicyInfractions());
    try {
      const supabase = getSupabaseClient();
      const session = supabase
        ? (await supabase.auth.getSession()).data.session
        : null;
      const accessToken = session?.access_token ?? null;
      const [interactions, infractions] = await Promise.all([
        fetchAiInteractionsForAdmin(accessToken),
        fetchPolicyInfractionsForAdmin(accessToken),
      ]);
      setAiInteractions(interactions);
      setPolicyInfractions(infractions);
    } catch {
      // Local telemetry already loaded
    }
  }, []);

  useEffect(() => {
    if (activeView === 'admin_panel') {
      void syncAdminGovernanceTelemetry();
    }
  }, [activeView, syncAdminGovernanceTelemetry]);

  const handleOpenAdminPanel = () => {
    navigateToRoute('/admin', 'admin_panel', null);
    void supportAdapter.syncAdminCatalogFromSupabase().then((synced) => {
      setServicePlans(synced.plans);
      setCommissionRules(synced.commissionRules);
      setBehavioralEvents(synced.behavioralEvents);
    });
    void syncAdminGovernanceTelemetry();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAdminAuditLog = (action: string, targetRef: string) => {
    setAuditLogs(
      supportAdapter.appendAuditLog({
        organization_id: activeOrgId,
        actor_type: 'system',
        actor_label: currentUser?.full_name || 'Administrador',
        action,
        target_ref: targetRef,
      })
    );
  };

  const handleSaveServicePlan = (plan: ServicePlanRecord, isNew: boolean) => {
    setServicePlans((prev) => {
      const next = isNew
        ? [plan, ...prev]
        : prev.map((item) => (item.id === plan.id ? plan : item));
      supportAdapter.saveServicePlans(next);
      return next;
    });
    void supportAdapter.upsertServicePlanRemote(plan);
    handleAdminAuditLog(
      `${isNew ? 'Creó' : 'Actualizó'} el plan "${plan.name}" ($${plan.promo_price_usd} USD).`,
      plan.slug
    );
  };

  const handleDeleteServicePlan = (planId: string) => {
    const target = servicePlans.find((p) => p.id === planId);
    setServicePlans((prev) => {
      const next = prev.filter((item) => item.id !== planId);
      supportAdapter.saveServicePlans(next);
      return next;
    });
    void supportAdapter.deleteServicePlanRemote(planId);
    if (target) {
      handleAdminAuditLog(`Eliminó el plan "${target.name}" del catálogo.`, target.slug);
    }
  };

  const handleToggleServicePlanActive = (planId: string) => {
    let toggled: ServicePlanRecord | null = null;
    setServicePlans((prev) => {
      const next = prev.map((item) => {
        if (item.id !== planId) return item;
        toggled = { ...item, is_active: !item.is_active, updated_at: new Date().toISOString() };
        return toggled;
      });
      supportAdapter.saveServicePlans(next);
      return next;
    });
    if (toggled) {
      void supportAdapter.upsertServicePlanRemote(toggled);
      handleAdminAuditLog(
        `Cambió estado del plan "${(toggled as ServicePlanRecord).name}" a ${(toggled as ServicePlanRecord).is_active ? 'activo' : 'inactivo'}.`,
        (toggled as ServicePlanRecord).slug
      );
    }
  };

  const handleSaveCommissionRule = (rule: CommissionRuleRecord, isNew: boolean) => {
    setCommissionRules((prev) => {
      const next = isNew
        ? [...prev, rule]
        : prev.map((item) => (item.id === rule.id ? rule : item));
      supportAdapter.saveCommissionRules(next);
      return next;
    });
    void supportAdapter.upsertCommissionRuleRemote(rule);
    handleAdminAuditLog(
      `${isNew ? 'Creó' : 'Actualizó'} regla de comisión "${rule.tier_label}" (${rule.commission_percent}% sobre neto).`,
      rule.member_type
    );
  };

  const handleToggleCommissionRuleActive = (ruleId: string) => {
    let toggled: CommissionRuleRecord | null = null;
    setCommissionRules((prev) => {
      const next = prev.map((item) => {
        if (item.id !== ruleId) return item;
        toggled = { ...item, is_active: !item.is_active, updated_at: new Date().toISOString() };
        return toggled;
      });
      supportAdapter.saveCommissionRules(next);
      return next;
    });
    if (toggled) {
      void supportAdapter.upsertCommissionRuleRemote(toggled);
    }
  };

  const handleRefreshBehavioralEvents = () => {
    setBehavioralEvents(loadBehavioralEvents());
    void supportAdapter.syncAdminCatalogFromSupabase().then((synced) => {
      setBehavioralEvents(synced.behavioralEvents);
    });
    void syncAdminGovernanceTelemetry();
  };

  const handleApplySanction = async (
    memberId: string,
    action: SanctionActionType,
    reason: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const target = members.find((m) => m.id === memberId);
    if (!target) {
      return { ok: false, error: 'No se encontró al especialista seleccionado.' };
    }
    if (target.role === 'owner') {
      return {
        ok: false,
        error: 'Bloqueo de seguridad: no está permitido sancionar ni banear al Owner.',
      };
    }
    if (
      currentUser?.email &&
      target.email.toLowerCase() === currentUser.email.toLowerCase()
    ) {
      return {
        ok: false,
        error: 'No puedes aplicar una sanción sobre tu propia cuenta.',
      };
    }

    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      return {
        ok: false,
        error: 'Ingresa un motivo de sanción de al menos 5 caracteres.',
      };
    }

    let accessToken: string | null = null;
    try {
      const supabase = getSupabaseClient();
      const session = supabase
        ? (await supabase.auth.getSession()).data.session
        : null;
      accessToken = session?.access_token ?? null;
    } catch {
      accessToken = null;
    }

    const serverRes = await applyTechnicianSanction({
      memberId,
      action,
      reason: cleanReason,
      accessToken,
    });
    if (!serverRes.ok) {
      return serverRes;
    }

    const nowIso = new Date().toISOString();
    const nextSanctionLevel =
      action === 'warn'
        ? 'warning'
        : action === 'suspend_offers'
        ? 'offers_suspended'
        : 'banned';

    const nextMembers: OrganizationMember[] = members.map((m) => {
      if (m.id !== memberId) return m;
      return {
        ...m,
        sanction_level: nextSanctionLevel,
        sanction_reason: cleanReason,
        sanctioned_at: nowIso,
        accepting_requests: action === 'warn' ? m.accepting_requests : false,
        status: action === 'ban' ? 'suspended' : m.status,
      };
    });
    supportAdapter.saveMembers(nextMembers);
    setMembers(nextMembers);

    const actionLabel =
      action === 'warn'
        ? 'Advertencia formal'
        : action === 'suspend_offers'
        ? 'Suspensión de ofertas de tickets'
        : 'Baneo permanente de cuenta';
    handleAdminAuditLog(
      `Aplicó sanción (${actionLabel}) a ${target.full_name}: ${cleanReason}`,
      target.email
    );
    return { ok: true };
  };

  const handlePlatformResetComplete = (payload: {
    auditEntry?: AuditLogEntry;
    clearedTables?: string[];
  }) => {
    const hqOrgId = '00000000-0000-4000-8000-000000000001';
    setTickets([]);
    setMessages([]);
    setDevices([]);
    setSessions([]);
    setPayouts([]);
    setBehavioralEvents([]);
    setAiInteractions([]);
    setPolicyInfractions([]);

    setOrganizations((prev) => {
      const hq = prev.find((org) => org.id === hqOrgId);
      const nextOrgs = hq
        ? [{ ...hq, ai_credits_used: 0 }]
        : supportAdapter
            .loadOrganizations()
            .filter((org) => org.id === hqOrgId)
            .map((org) => ({ ...org, ai_credits_used: 0 }));
      supportAdapter.saveOrganizations(nextOrgs);
      return nextOrgs;
    });
    setActiveOrgId(hqOrgId);

    setMembers((prev) => {
      const preservedOwners = prev
        .filter((member) => member.role === 'owner')
        .map((owner) => ({
          ...owner,
          resolved_count: 0,
          rating: 5.0,
          sanction_level: 'none' as const,
          sanction_reason: null,
          sanctioned_at: null,
        }));
      supportAdapter.saveMembers(preservedOwners);
      return preservedOwners;
    });

    setAiAgents((prev) => {
      const nextAgents = prev
        .filter((agent) => agent.organization_id === hqOrgId)
        .map((agent) => ({ ...agent, credits_used: 0 }));
      supportAdapter.saveAiAgents(nextAgents);
      return nextAgents;
    });

    const nextAudit = payload.auditEntry ? [payload.auditEntry] : [];
    setAuditLogs(nextAudit);

    if (isSupabaseConfigured()) {
      void supportAdapter.syncFromSupabaseIfConfigured().then((res) => {
        if (!res.ok) return;
        if (Array.isArray(res.data.tickets)) setTickets(res.data.tickets);
        if (Array.isArray(res.data.messages)) setMessages(res.data.messages);
        if (Array.isArray(res.data.devices)) setDevices(res.data.devices);
        if (Array.isArray(res.data.sessions)) setSessions(res.data.sessions);
        if (Array.isArray(res.data.organizations) && res.data.organizations.length > 0) {
          setOrganizations(res.data.organizations);
        }
        if (Array.isArray(res.data.members) && res.data.members.length > 0) {
          setMembers(res.data.members);
        }
        if (Array.isArray(res.data.auditLogs)) {
          setAuditLogs(res.data.auditLogs);
        }
      });
    }
  };

  if (activeView === 'admin_panel') {
    return (
      <>
        <Suspense fallback={lazyFallback}>
          <AdminPanelView
            currentUser={currentUser}
            members={members}
            tickets={tickets}
            sessions={sessions}
            messages={messages}
            auditLogs={auditLogs}
            aiAgents={aiAgents}
            payouts={payouts}
            servicePlans={servicePlans}
            commissionRules={commissionRules}
            behavioralEvents={behavioralEvents}
            aiInteractions={aiInteractions}
            policyInfractions={policyInfractions}
            onSavePlan={handleSaveServicePlan}
            onDeletePlan={handleDeleteServicePlan}
            onTogglePlanActive={handleToggleServicePlanActive}
            onSaveCommissionRule={handleSaveCommissionRule}
            onToggleCommissionRuleActive={handleToggleCommissionRuleActive}
            onSettleTechnicianBatch={(techId, techName, batchRef) => {
              handleSettleTechnicianPayouts(techId, batchRef);
              handleAdminAuditLog(
                `Liquidó lote semanal (paid_out) a ${techName} con referencia ${batchRef}.`,
                batchRef
              );
            }}
            onApplySanction={handleApplySanction}
            onMembersChange={(nextMembers) => {
              setMembers(nextMembers);
              supportAdapter.saveMembers(nextMembers);
            }}
            onAuditLog={handleAdminAuditLog}
            onPlatformResetComplete={handlePlatformResetComplete}
            onRefreshBehavioralEvents={handleRefreshBehavioralEvents}
            onNavigateDashboard={() => {
              navigateToRoute('/dashboard', 'tech_portal', null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateHome={handleReturnHome}
            onOpenAuthModal={() => setAuthModalOpen(true)}
          />
        </Suspense>
        {sharedOverlays}
      </>
    );
  }

  if (activeView === 'tech_portal') {
    return (
      <>
        <Suspense fallback={lazyFallback}>
          <TechPortalView
            organizations={organizations}
            activeOrgId={activeOrgId}
            onSelectOrg={setActiveOrgId}
            tickets={tickets}
            messages={messages}
            members={members}
            devices={devices}
            sessions={sessions}
            aiAgents={aiAgents}
            auditLogs={auditLogs}
            payouts={payouts}
            persistenceError={persistenceError}
            onDismissPersistenceError={() => setPersistenceError(null)}
            onStartSession={handleStartSession}
            onMarkPaymentPaid={handleConfirmPayment}
            onMarkHumanReviewed={handleMarkHumanReviewed}
            onResolveTicket={handleResolveTicket}
            onAutoCaptureTicket={handleAdminAutoCapture}
            onVoidAuthorizationTicket={handleAdminVoidAuthorization}
            onMarkClientNoShow={handleMarkClientNoShow}
            onSettleTechnicianPayouts={handleSettleTechnicianPayouts}
            onReopenTicket={handleReopenTicket}
            onSendTechnicianMessage={(ticketId, text) =>
              handleSendMessage(ticketId, 'technician', text)
            }
            onInspectConnectionRoom={(ticket) => {
              navigateToRoute(
                `/sesion/${ticket.ticket_code}`,
                'connection_room',
                ticket.ticket_code
              );
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onClaimTicketAtomically={handleClaimTicketAtomically}
            onReassignTicket={handleReassignTicket}
            onProposePriceAdjustment={handleProposePriceAdjustment}
            onCloseHardwareFault={handleCloseHardwareFault}
            onTogglePauseConnection={handleTogglePauseConnection}
            onUpdateMemberAvailability={handleUpdateMemberAvailability}
            onChangeDispatchMode={handleChangeDispatchMode}
            onInviteMember={handleInviteMember}
            onUpdateMemberRole={handleUpdateMemberRole}
            onToggleMemberStatus={handleToggleMemberStatus}
            onRecordTeamInviteAudit={handleRecordTeamInviteAudit}
            onToggleAiAgent={handleToggleAiAgent}
            onToggleAiGovernanceRule={handleToggleAiGovernanceRule}
            onSaveOrgSettings={handleSaveOrgSettings}
            onCreateQuickTicket={handleCreateQuickTicket}
            onOpenPublicPortal={handleReturnHome}
            onOpenAdminPanel={handleOpenAdminPanel}
            onOpenLegalDoc={setLegalDocTab}
            onExportOrgData={handleExportUserOrOrgData}
            onDeletePersonalData={handleDeletePersonalData}
          />
        </Suspense>
        {sharedOverlays}
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FB] text-slate-900">
      <Header
        activeView={activeView}
        currentUser={currentUser}
        onNavigateSection={handleNavigateSection}
        onOpenTechPortal={() => {
          navigateToRoute('/dashboard', 'tech_portal', null);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenAdminPanel={handleOpenAdminPanel}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onOpenTicketLookup={() => setTicketLookupOpen(true)}
        onOpenTechnicianApply={handleOpenTechnicianApply}
        onReturnHome={handleReturnHome}
      />

      <main className="flex-1">
        {activeView === 'landing' && (
          <div ref={landingContainerRef} className="relative">
            <ScrollProgressRail containerRef={landingContainerRef} />
            <StickySectionNav />
            <HeroSection
              onStartDiagnostic={handleStartDiagnostic}
              onHowItWorks={() => handleNavigateSection('como-funciona')}
              onQuickStartSymptom={handleQuickStartSymptom}
            />
            <DiagnosticWizard
              draft={wizardDraft}
              errors={wizardErrors}
              persistenceError={persistenceError}
              aiAgents={aiAgents.filter(
                (a) => a.organization_id === PUBLIC_PORTAL_ORG_ID
              )}
              externalTrigger={externalTriageTrigger}
              onChangeDraft={handleChangeWizardDraft}
              onSetErrors={setWizardErrors}
              onSubmitTicket={handleSubmitTicket}
              onOpenLegalDoc={setLegalDocTab}
              onOpenTicketLookup={() => setTicketLookupOpen(true)}
            />
            <LandingSections
              onSelectCategoryForWizard={handleSelectCategoryFromLanding}
              onSubmitEnterpriseLead={handleSubmitEnterpriseLead}
              onStartDiagnostic={handleStartDiagnostic}
              onOpenTechnicianApply={handleOpenTechnicianApply}
            />
            <FaqSection />
          </div>
        )}

        {activeView === 'technician_apply' &&
          FEATURE_FLAGS.ENABLE_TECHNICIAN_RECRUITMENT && (
            <Suspense fallback={lazyFallback}>
              <TechnicianApplyView
                onReturnHome={handleReturnHome}
                onOpenLegalDoc={setLegalDocTab}
              />
            </Suspense>
          )}

        {activeView === 'technician_register' && (
          <Suspense fallback={lazyFallback}>
            <TechnicianRegisterView
              onReturnHome={handleReturnHome}
              onOpenLegalDoc={setLegalDocTab}
              onRegistered={({ profile, specialties }) => {
                handleAuthenticated(profile);
                if (specialties && specialties.length > 0) {
                  setMembers((prev) => {
                    if (prev.some((m) => m.email.toLowerCase() === profile.email.toLowerCase())) {
                      return prev;
                    }
                    const nextMember: OrganizationMember = {
                      id: profile.id,
                      organization_id: PUBLIC_PORTAL_ORG_ID,
                      user_id: profile.id,
                      full_name: profile.full_name,
                      email: profile.email,
                      member_type: 'network',
                      role: 'technician',
                      agreed_ticket_rate_usd: 15,
                      status: 'active',
                      specialties,
                      availability_status: 'offline',
                      accepting_requests: false,
                      rating: 5.0,
                      resolved_count: 0,
                    };
                    const next = [nextMember, ...prev];
                    supportAdapter.saveMembers(next);
                    return next;
                  });
                }
                window.setTimeout(() => {
                  navigateToRoute('/dashboard', 'tech_portal', null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }, 900);
              }}
            />
          </Suspense>
        )}

        {activeView === 'connection_room' && (
          roomAccessState === 'checking' || (!activeTicket && isHydratingSession) ? (
            <section
              role="status"
              aria-live="polite"
              className="py-16 bg-[#F8FAFC] min-h-[calc(100vh-12rem)]"
            >
              <div className="max-w-xl mx-auto px-4 text-center space-y-3 bg-white border border-slate-200 rounded-xl p-8">
                <Loader2
                  className="w-6 h-6 animate-spin text-[#2563EB] mx-auto"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-[#0B192C]">
                  Abriendo tu Sala Segura {activeTicketCode}...
                </p>
                <p className="text-xs text-slate-600">
                  Verificando el acceso privado a tu solicitud de soporte.
                </p>
              </div>
            </section>
          ) : roomAccessState === 'authorized' && activeTicket ? (
            <Suspense fallback={lazyFallback}>
              <ConnectionRoom
                ticket={activeTicket}
                messages={activeTicketMessages}
                persistenceError={persistenceError}
                onDismissError={() => setPersistenceError(null)}
                onMarkAgentDownloaded={handleMarkAgentDownloaded}
                onSaveRustDeskId={handleSaveRustDeskId}
                onConfirmPayment={handleConfirmPayment}
                onConfirmClientResolution={handleClientConfirmResolution}
                onReportProblemPersists={handleClientReportUnresolved}
                onRespondPriceAdjustment={handleClientRespondPriceAdjustment}
                onSendClientMessage={(ticketId, text) =>
                  handleSendMessage(ticketId, 'client', text)
                }
                onResetToNewTicket={handleResetToNewTicket}
                onOpenLegalDoc={setLegalDocTab}
                onExportClientData={handleExportClientData}
                onAnonymizeClientData={handleAnonymizeClientData}
                recoveryResumedNotice={recoveryResumedNotice}
                onDismissRecoveryNotice={() => setRecoveryResumedNotice(null)}
                onTicketHeartbeatUpdate={(ticketId, patch) => {
                  setTickets((prev) => {
                    const updated = sortTicketsDeterministically(
                      prev.map((t) => (t.id === ticketId ? { ...t, ...patch } : t))
                    );
                    supportAdapter.saveTickets(updated);
                    return updated;
                  });
                }}
                onRetriedTicketCreated={(newTicket) => {
                  supportAdapter.saveRoomToken(
                    newTicket.ticket_code,
                    newTicket.client_session_token
                  );
                  setTickets((prev) => {
                    const updated = sortTicketsDeterministically([newTicket, ...prev]);
                    supportAdapter.saveTickets(updated);
                    return updated;
                  });
                  navigateToRoute(
                    `/sesion/${newTicket.ticket_code}`,
                    'connection_room',
                    newTicket.ticket_code
                  );
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </Suspense>
          ) : (
            <section
              data-testid="room-access-denied"
              className="py-16 bg-[#F8FAFC] min-h-[calc(100vh-12rem)]"
            >
              <div className="max-w-xl mx-auto px-4 text-center space-y-4 bg-white border border-slate-200 rounded-xl p-8">
                <h1 className="text-lg font-bold text-[#0B192C]">
                  No pudimos abrir tu Sala de Conexión
                </h1>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {roomAccessError ??
                    `El enlace de acceso para la solicitud ${activeTicketCode ?? ''} no es válido o expiró. Abre el enlace completo enviado a tu correo, ingresa otro código o inicia una nueva solicitud.`}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setTicketLookupOpen(true)}
                    className="min-h-[44px] px-4 py-2 text-xs font-semibold text-[#0B192C] bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors"
                  >
                    Ingresar otro código
                  </button>
                  <button
                    type="button"
                    onClick={handleResetToNewTicket}
                    className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors"
                  >
                    Volver al Portal de Clientes
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 pt-1">
                  ¿Necesitas ayuda? Escríbenos a{' '}
                  <a
                    href="mailto:soporte@remotesupport365.com"
                    className="font-semibold text-[#2563EB] hover:underline"
                  >
                    soporte@remotesupport365.com
                  </a>
                </p>
              </div>
            </section>
          )
        )}
      </main>

      <Footer
        onNavigateSection={handleNavigateSection}
        onOpenLegalDoc={setLegalDocTab}
        onOpenCookieSettings={() => setCookieBannerOpen(true)}
        onOpenTechnicianApply={handleOpenTechnicianApply}
      />
      {sharedOverlays}
    </div>
  );
}
