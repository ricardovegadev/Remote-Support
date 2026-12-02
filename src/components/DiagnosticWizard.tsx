import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Cloud,
  Cpu,
  Laptop,
  Loader2,
  Lock,
  Mail,
  Monitor,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  ThumbsDown,
  ThumbsUp,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { AssistantOrbIcon } from './AssistantOrbIcon';
import { ScrollReveal } from './ScrollReveal';
import { runAiReceptionistTriage } from '../services/aiService';
import { recordAiInteractionFeedback } from '../services/governanceService';
import type {
  AiAgentConfig,
  IssueCategory,
  OperatingSystem,
  ServiceTier,
  SupportedLanguage,
  WizardDraft,
} from '../types/support';
import { getConfiguredTierPriceUsd } from '../config/businessConfig';
import { FEATURE_FLAGS } from '../config/features';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { useBusinessConfig } from '../hooks/useBusinessConfig';
import {
  getLocalizedCategoryForOs,
  getLocalizedInitialDiagnosisSummary,
  getLocalizedPymePlan,
  getLocalizedServiceTier,
  getLocalizedTierFullLabel,
  PUBLIC_COPY,
} from '../i18n/publicPortalTranslations';
import {
  getOsCompatibleCategory,
  getServiceTierPriceUsd,
  getSuggestedTierForCategory,
  validateStep3,
} from '../utils/ticketLogic';
import {
  findMatchingQuickStarterId,
  getQuickAutoResponse,
  isQuickStarterId,
  resolveQuickReplyOutcome,
  type QuickStarterId,
} from '../utils/quickAutoResponses';
import type { LegalDocTab } from './LegalDocsModal';
import heroWarmSpecialistImg from '../assets/images/hero_warm_specialist_1795208080027.webp';

export interface ExternalTriageTrigger {
  id: number;
  symptom: string;
  category?: IssueCategory;
  openComposer?: boolean;
  preselectedTier?: ServiceTier;
  preselectedBillingMode?: 'one_time' | 'pyme_monthly';
}

export interface TicketCreationTransition {
  ticketCode: string;
  openRoom: () => void;
}

interface DiagnosticWizardProps {
  draft: WizardDraft;
  errors: Record<string, string>;
  persistenceError?: string | null;
  aiAgents?: AiAgentConfig[];
  externalTrigger?: ExternalTriageTrigger | null;
  onChangeDraft: (patch: Partial<WizardDraft>) => void;
  onSetErrors: (errors: Record<string, string>) => void;
  onSubmitTicket: () => Promise<TicketCreationTransition | void> | void;
  onOpenLegalDoc?: (tab: LegalDocTab) => void;
  onOpenTicketLookup?: () => void;
}

interface ChatTurn {
  id: string;
  sender: 'assistant' | 'user';
  text: string;
}

const QUICK_STARTER_VISUALS: Record<string, { badgeStyle: string; icon: typeof Mail }> = {
  outlook: { badgeStyle: 'bg-blue-50 text-[#2563EB] border-blue-200/80', icon: Mail },
  m365: { badgeStyle: 'bg-slate-100 text-[#0B1528] border-slate-200', icon: Sparkles },
  onedrive: { badgeStyle: 'bg-blue-50 text-[#1D4ED8] border-blue-200/80', icon: Cloud },
  'slow-pc': { badgeStyle: 'bg-blue-50 text-[#2563EB] border-blue-200/80', icon: Cpu },
  'wifi-printer': { badgeStyle: 'bg-slate-100 text-[#0B1528] border-slate-200', icon: Wifi },
  malware: { badgeStyle: 'bg-blue-50 text-[#1E3A8A] border-blue-200', icon: ShieldAlert },
};

const OS_SELECTOR_OPTIONS: Array<{
  value: OperatingSystem;
  label: string;
  subtitle: string;
  icon: typeof Monitor;
}> = [
  { value: 'Windows', label: 'Windows', subtitle: '10 / 11', icon: Monitor },
  { value: 'Mac', label: 'Mac', subtitle: 'macOS', icon: Laptop },
  { value: 'Linux', label: 'Linux', subtitle: 'Ubuntu / Deb', icon: Terminal },
  { value: 'Mobile', label: 'Mobile', subtitle: 'Android / iOS', icon: Smartphone },
];

function normalizeCanonicalOneTimeTier(tier: ServiceTier): ServiceTier {
  if (tier === 'Express $15') return 'session_30';
  if (tier === 'Optimización $29') return 'session_50';
  if (tier === 'Avanzado $39') return 'session_60';
  return tier;
}

function getQuickOptionsForQuestion(question: string, lang: SupportedLanguage): readonly string[] {
  const copy = PUBLIC_COPY[lang].wizard;
  const lower = question.toLowerCase();
  if (
    lower.includes('frecuencia') ||
    lower.includes('continua') ||
    lower.includes('intermitente') ||
    lower.includes('how often') ||
    lower.includes('always')
  ) {
    return copy.quickOptionsFrequency;
  }
  if (
    lower.includes('actualización') ||
    lower.includes('cambio') ||
    lower.includes('reciente') ||
    lower.includes('update') ||
    lower.includes('change') ||
    lower.includes('recent')
  ) {
    return copy.quickOptionsChange;
  }
  if (
    lower.includes('personal') ||
    lower.includes('empresa') ||
    lower.includes('trabajo') ||
    lower.includes('work') ||
    lower.includes('company')
  ) {
    return copy.quickOptionsDevice;
  }
  return copy.quickOptionsDefault;
}

export function DiagnosticWizard({
  draft,
  errors,
  persistenceError,
  aiAgents = [],
  externalTrigger,
  onChangeDraft,
  onSetErrors,
  onSubmitTicket,
  onOpenLegalDoc,
  onOpenTicketLookup,
}: DiagnosticWizardProps) {
  const { language } = useLanguage();
  const t = PUBLIC_COPY[language].wizard;
  const [composerText, setComposerText] = useState('');
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
  const [aiQuestionAnswers, setAiQuestionAnswers] = useState<Record<number, string>>({});
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [selfSolved, setSelfSolved] = useState(false);
  const [aiFeedbackSent, setAiFeedbackSent] = useState<
    'helpful' | 'needs_specialist' | 'self_solved' | null
  >(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showTierSwitcher, setShowTierSwitcher] = useState(false);
  const [assistantFocused, setAssistantFocused] = useState(false);
  const [activeQuickStarterId, setActiveQuickStarterId] = useState<QuickStarterId | null>(null);
  const [selectedQuickReplyId, setSelectedQuickReplyId] = useState<string | null>(null);
  const [quickReplyInlineMsg, setQuickReplyInlineMsg] = useState<string | null>(null);
  const [aiSessionId, setAiSessionId] = useState<string>(
    () => `ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  );
  const [createdTicketNotice, setCreatedTicketNotice] =
    useState<TicketCreationTransition | null>(null);

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const chatCardRef = useRef<HTMLDivElement | null>(null);
  const lastTriggerIdRef = useRef<number | null>(null);
  const focusRingTimerRef = useRef<number | null>(null);
  const roomRedirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (focusRingTimerRef.current !== null) {
        window.clearTimeout(focusRingTimerRef.current);
      }
      if (roomRedirectTimerRef.current !== null) {
        window.clearTimeout(roomRedirectTimerRef.current);
      }
    };
  }, []);

  const triggerAssistantFocusHighlight = () => {
    setAssistantFocused(false);
    if (focusRingTimerRef.current !== null) {
      window.clearTimeout(focusRingTimerRef.current);
    }
    window.requestAnimationFrame(() => {
      setAssistantFocused(true);
      focusRingTimerRef.current = window.setTimeout(() => {
        setAssistantFocused(false);
        focusRingTimerRef.current = null;
      }, 950);
    });
  };

  const receptionistAgent = aiAgents.find((a) => a.agent_key === 'ai_receptionist');
  const receptionistEnabled = receptionistAgent ? receptionistAgent.is_enabled : true;

  const businessConfig = useBusinessConfig();
  const { formatPrice } = useCurrency();
  const isStage2 = draft.step === 3;
  const activeTier = draft.serviceTier;
  const activePrice =
    getConfiguredTierPriceUsd(activeTier, draft.billingMode, businessConfig) ??
    getServiceTierPriceUsd(activeTier);
  const isPymeMonthly = draft.billingMode === 'pyme_monthly';
  const monthSuffix = language === 'en' ? '/mo' : '/mes';
  const localActivePrice = formatPrice(activePrice, {
    suffix: isPymeMonthly ? monthSuffix : '',
  });
  const currentOs: OperatingSystem = draft.operatingSystem ?? 'Windows';

  const scrollToChatCard = () => {
    window.setTimeout(() => {
      const card = chatCardRef.current;
      if (!card) return;
      const rect = card.getBoundingClientRect();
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
    }, 80);
  };

  const executeAiTriage = async (
    symptomText: string,
    overrideCategory?: IssueCategory,
    followUpAnswers?: Array<{ question: string; answer: string }>,
    lockedTierOverride?: boolean,
    guideNav?: { guideId?: string; stepIndex?: number; navigationMode?: 'model' | 'local_step' }
  ) => {
    const cleanText = symptomText.trim();
    if (!cleanText) return;

    setActiveQuickStarterId(null);
    setSelectedQuickReplyId(null);
    setQuickReplyInlineMsg(null);
    setSelfSolved(false);
    setAiFeedbackSent(null);
    setAiError(null);
    onSetErrors({});

    const nextCategory = overrideCategory ?? draft.category ?? 'Otro';
    const nextDescription =
      draft.description.trim().length > 0 &&
      !draft.description.includes(cleanText) &&
      chatTurns.length > 0 &&
      !guideNav?.guideId
        ? `${draft.description.trim()}\n${t.additionalDetailPrefix} ${cleanText}`
        : draft.description.trim().length > 0 && guideNav?.guideId
        ? draft.description.trim()
        : cleanText;

    setChatTurns((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        sender: 'user',
        text: cleanText,
      },
    ]);

    onChangeDraft({
      step: 1,
      category: nextCategory,
      operatingSystem: currentOs,
      description: nextDescription,
    });

    if (!receptionistEnabled) {
      setChatTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          sender: 'assistant',
          text: t.receptionistDisabledMsg,
        },
      ]);
      return;
    }

    setAiLoading(true);
    try {
      const triage = await runAiReceptionistTriage({
        category: nextCategory,
        osType: currentOs,
        description: nextDescription,
        lang: language,
        sessionId: aiSessionId,
        ...(guideNav?.navigationMode ? { navigationMode: guideNav.navigationMode } : {}),
        ...(guideNav?.guideId ? { guideId: guideNav.guideId } : {}),
        ...(typeof guideNav?.stepIndex === 'number' ? { stepIndex: guideNav.stepIndex } : {}),
        ...(followUpAnswers && followUpAnswers.length > 0
          ? { followUpAnswers }
          : {}),
      });

      const resolvedCategory = getOsCompatibleCategory(
        triage.suggestedCategory || nextCategory,
        currentOs
      );
      const shouldPreserveSelectedTier =
        draft.billingMode === 'pyme_monthly' ||
        Boolean(draft.userLockedTier) ||
        Boolean(lockedTierOverride);
      const suggestedTier = shouldPreserveSelectedTier
        ? normalizeCanonicalOneTimeTier(draft.serviceTier)
        : normalizeCanonicalOneTimeTier(
            triage.suggestedTier || getSuggestedTierForCategory(resolvedCategory)
          );

      onChangeDraft({
        step: 1,
        category: resolvedCategory,
        operatingSystem: currentOs,
        description: nextDescription,
        serviceTier: suggestedTier,
        aiTriage: triage,
      });
      setAiQuestionAnswers({});

      setChatTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          sender: 'assistant',
          text: triage.preDiagnosis,
        },
      ]);
    } catch {
      setAiError(t.aiFallbackError);
    } finally {
      setAiLoading(false);
    }
  };

  useEffect(() => {
    if (!externalTrigger || externalTrigger.id === lastTriggerIdRef.current) return;
    lastTriggerIdRef.current = externalTrigger.id;

    const hasLockedTier = Boolean(
      externalTrigger.preselectedTier ||
        externalTrigger.preselectedBillingMode === 'pyme_monthly'
    );
    if (externalTrigger.openComposer && !externalTrigger.symptom.trim()) {
      onChangeDraft({
        step: 1,
        ...(externalTrigger.preselectedTier
          ? {
              serviceTier: externalTrigger.preselectedTier,
              userLockedTier: true,
            }
          : {}),
        ...(externalTrigger.preselectedBillingMode
          ? { billingMode: externalTrigger.preselectedBillingMode }
          : {}),
      });
      scrollToChatCard();
      triggerAssistantFocusHighlight();
      window.setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 260);
      return;
    }

    if (externalTrigger.symptom.trim()) {
      setComposerText('');
      scrollToChatCard();
      triggerAssistantFocusHighlight();
      const matchedQuickId = findMatchingQuickStarterId(
        externalTrigger.symptom,
        externalTrigger.category
      );
      if (matchedQuickId) {
        triggerQuickStarterAutoResponse(
          matchedQuickId,
          externalTrigger.symptom,
          hasLockedTier
        );
        return;
      }
      void executeAiTriage(
        externalTrigger.symptom,
        externalTrigger.category,
        undefined,
        hasLockedTier
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalTrigger]);

  const triggerQuickStarterAutoResponse = (
    starterId: QuickStarterId,
    symptomText: string,
    lockedTierOverride?: boolean
  ) => {
    const quickRes = getQuickAutoResponse(starterId, language, currentOs);
    const shouldPreserveSelectedTier =
      draft.billingMode === 'pyme_monthly' ||
      Boolean(draft.userLockedTier) ||
      Boolean(lockedTierOverride);
    const resolvedTier = shouldPreserveSelectedTier
      ? normalizeCanonicalOneTimeTier(draft.serviceTier)
      : normalizeCanonicalOneTimeTier(quickRes.suggestedTier);

    setChatTurns([]);
    setAiQuestionAnswers({});
    setAiError(null);
    setAiLoading(false);
    setSelfSolved(false);
    setAiFeedbackSent(null);
    setSelectedQuickReplyId(null);
    setQuickReplyInlineMsg(null);
    setActiveQuickStarterId(starterId);
    onSetErrors({});
    onChangeDraft({
      step: 1,
      category: quickRes.category,
      operatingSystem: currentOs,
      description: symptomText.trim(),
      serviceTier: resolvedTier,
      aiTriage: null,
    });
  };

  const handleResetConversation = () => {
    setChatTurns([]);
    setAiQuestionAnswers({});
    setComposerText('');
    setSelfSolved(false);
    setAiFeedbackSent(null);
    setAiError(null);
    setActiveQuickStarterId(null);
    setSelectedQuickReplyId(null);
    setQuickReplyInlineMsg(null);
    setAiSessionId(
      `ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    );
    onSetErrors({});
    onChangeDraft({
      step: 1,
      description: '',
      aiTriage: null,
      userLockedTier: false,
    });
    window.setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 80);
  };

  const handleMarkSelfSolved = () => {
    setSelfSolved(true);
    setAiFeedbackSent('self_solved');
    void recordAiInteractionFeedback({
      sessionId: aiSessionId,
      category: draft.aiTriage?.suggestedCategory ?? draft.category ?? 'Otro',
      osType: currentOs,
      feedback: 'self_solved',
      source: draft.aiTriage?.source === 'fallback' ? 'fallback' : 'gemini',
    });
  };

  const handleDynamicQuickReply = (replyLabel: string) => {
    if (aiLoading) return;
    const lower = replyLabel.toLowerCase();
    if (
      lower.includes('se resolvió') ||
      lower.includes('se resolvio') ||
      lower.includes('me funcionó') ||
      lower.includes('ya imprimió') ||
      lower.includes('ya imprimio') ||
      lower.includes('solved') ||
      lower.includes('worked') ||
      lower.includes('it printed') ||
      lower.includes('fixed')
    ) {
      handleMarkSelfSolved();
      return;
    }
    if (lower.includes('especialista') || lower.includes('specialist')) {
      setAiFeedbackSent('needs_specialist');
      void recordAiInteractionFeedback({
        sessionId: aiSessionId,
        category: draft.aiTriage?.suggestedCategory ?? draft.category ?? 'Otro',
        osType: currentOs,
        feedback: 'needs_specialist',
        source: draft.aiTriage?.source === 'fallback' ? 'fallback' : 'gemini',
      });
      handleEscalateToSpecialist();
      return;
    }
    // Botón rápido "Siguiente paso" / "Next step": navega pasos pre-escritos SIN consumir cuota IA
    if (
      (lower.includes('siguiente paso') || lower.includes('next step')) &&
      draft.aiTriage?.activeGuideId &&
      draft.aiTriage?.hasNextStep
    ) {
      void executeAiTriage(replyLabel, draft.category ?? 'Otro', undefined, undefined, {
        guideId: draft.aiTriage.activeGuideId,
        stepIndex: (draft.aiTriage.activeStepIndex ?? 0) + 1,
        navigationMode: 'local_step',
      });
      return;
    }
    void executeAiTriage(replyLabel, draft.category ?? 'Otro');
  };

  const handleComposerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composerText.trim() || aiLoading) return;
    const text = composerText.trim();
    setComposerText('');
    void executeAiTriage(text, draft.category ?? 'Otro');
  };

  const handleRefineWithAnswers = () => {
    const structuredAnswers = Object.entries(aiQuestionAnswers)
      .filter(([, ans]) => ans.trim().length > 0)
      .map(([idx, ans]) => ({
        question: draft.aiTriage?.followUpQuestions[Number(idx)] ?? 'Detail',
        answer: ans.trim(),
      }));

    if (structuredAnswers.length === 0) return;
    const qaSummary = structuredAnswers
      .map((item) => `${item.question} → ${item.answer}`)
      .join(' | ');
    void executeAiTriage(
      `${t.quickAnswersPrefix} ${qaSummary}`,
      draft.category ?? 'Otro',
      structuredAnswers
    );
  };

  const handleEscalateToSpecialist = () => {
    const resolvedCategory = draft.category ?? 'Otro';
    const localizedCat = getLocalizedCategoryForOs(resolvedCategory, currentOs, language);
    const baseDesc =
      draft.description.trim().length >= 8
        ? draft.description.trim()
        : t.directRequestFallback(currentOs, localizedCat);

    const selectedQuickContext = Object.entries(aiQuestionAnswers)
      .filter(([, ans]) => ans.trim().length > 0)
      .map(
        ([idx, ans]) =>
          `${draft.aiTriage?.followUpQuestions[Number(idx)] ?? 'Detail'} ${ans.trim()}`
      )
      .join(' | ');

    const fallbackDesc =
      selectedQuickContext && !baseDesc.includes(selectedQuickContext)
        ? `${baseDesc}\n${t.quickContextPrefix} ${selectedQuickContext}`
        : baseDesc;

    const shouldPreserveSelectedTier =
      draft.billingMode === 'pyme_monthly' || Boolean(draft.userLockedTier);
    const resolvedTier = shouldPreserveSelectedTier
      ? draft.serviceTier
      : draft.aiTriage?.suggestedTier ?? getSuggestedTierForCategory(resolvedCategory);

    onSetErrors({});
    onChangeDraft({
      step: 3,
      category: resolvedCategory,
      operatingSystem: currentOs,
      description: fallbackDesc,
      serviceTier: resolvedTier,
    });
    scrollToChatCard();
  };

  const handleSelectOneTimeTier = (tier: ServiceTier) => {
    onChangeDraft({
      serviceTier: tier,
      billingMode: 'one_time',
      userLockedTier: true,
    });
  };

  const handleSelectPymeTier = (tier: ServiceTier) => {
    onChangeDraft({
      serviceTier: tier,
      billingMode: 'pyme_monthly',
      userLockedTier: true,
    });
  };

  const handleOpenCreatedRoomNow = () => {
    if (!createdTicketNotice) return;
    if (roomRedirectTimerRef.current !== null) {
      window.clearTimeout(roomRedirectTimerRef.current);
      roomRedirectTimerRef.current = null;
    }
    const { openRoom } = createdTicketNotice;
    setCreatedTicketNotice(null);
    openRoom();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateStep3(draft, language);
    if (!validation.valid) {
      onSetErrors(validation.errors);
      return;
    }
    onSetErrors({});
    setIsSubmitting(true);
    try {
      const transition = await onSubmitTicket();
      if (transition && transition.ticketCode) {
        setCreatedTicketNotice(transition);
        const prefersReduced =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const delayMs = prefersReduced ? 220 : 950;
        roomRedirectTimerRef.current = window.setTimeout(() => {
          roomRedirectTimerRef.current = null;
          setCreatedTicketNotice(null);
          transition.openRoom();
        }, delayMs);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeErrorList = Object.values(errors).filter(Boolean);
  const hasAnsweredFollowUps = Object.values(aiQuestionAnswers).some(
    (v) => v.trim().length > 0
  );
  const activeQuickAutoResponse = activeQuickStarterId
    ? getQuickAutoResponse(activeQuickStarterId, language, currentOs)
    : null;

  const handleStructuredQuickReply = (replyId: string) => {
    if (!activeQuickAutoResponse) return;
    const outcome = resolveQuickReplyOutcome(activeQuickAutoResponse, replyId);
    if (!outcome) return;

    setSelectedQuickReplyId(replyId);
    setQuickReplyInlineMsg(outcome.reply.inlineResponse);

    const updatedDesc = draft.description.includes(outcome.reply.label)
      ? draft.description
      : `${draft.description.trim()} · ${outcome.reply.label}`;
    onChangeDraft({ description: updatedDesc });

    if (outcome.shouldMarkSelfSolved) {
      handleMarkSelfSolved();
      return;
    }
    if (outcome.shouldEscalate) {
      setAiFeedbackSent('needs_specialist');
      void recordAiInteractionFeedback({
        sessionId: aiSessionId,
        category: activeQuickAutoResponse.category,
        osType: currentOs,
        feedback: 'needs_specialist',
        source: 'fallback',
      });
      handleEscalateToSpecialist();
    }
  };

  return (
    <section
      id="diagnostico"
      aria-labelledby="wizard-heading"
      className="scroll-mt-16 py-4 md:py-14 bg-[#F8FAFC] border-b border-slate-200/80"
    >
      <div className="max-w-6xl mx-auto px-3.5 sm:px-6 lg:px-8">
        {/* Top Luminous Header */}
        <ScrollReveal>
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-1 md:gap-3 mb-2.5 md:mb-5">
            <div className="max-w-xl">
              <p className="inline-flex items-center gap-1.5 text-[11px] md:text-xs font-semibold uppercase tracking-wider text-[#2563EB]">
                <Sparkles className="w-3 h-3 md:w-3.5 md:h-3.5 shrink-0" aria-hidden="true" />
                <span>{t.eyebrow}</span>
              </p>
              <h2
                id="wizard-heading"
                className="text-xl sm:text-3xl font-bold tracking-tight text-[#0B192C] mt-0.5 md:mt-1"
              >
                {t.heading}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 max-w-md leading-snug md:leading-relaxed text-justify md:text-left hyphens-auto break-words">
              {t.subtitle}
            </p>
          </div>
        </ScrollReveal>

        {/* Fluid Rounded Assistant & Escalation Card */}
        <div
          ref={chatCardRef}
          data-testid="diagnostic-assistant-card"
          className={`bg-white rounded-2xl md:rounded-3xl shadow-md md:shadow-xl shadow-slate-900/5 border overflow-hidden transition-colors duration-300 ${
            assistantFocused
              ? 'border-[#2563EB] assistant-focus-ring'
              : 'border-slate-200/90 md:border-slate-200/80'
          }`}
        >
          {/* Compact Assistant Header */}
          <div className="px-3 sm:px-8 py-2.5 md:py-5 border-b border-slate-200/80 bg-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 md:gap-3.5 min-w-0">
              <AssistantOrbIcon
                size="sm"
                state={aiLoading ? 'thinking' : draft.aiTriage || activeQuickAutoResponse ? 'ready' : 'idle'}
                showOnlineBadge
              />
              <div className="min-w-0">
                <p className="text-[12.5px] sm:text-sm md:text-base font-bold text-[#0B192C] leading-tight whitespace-nowrap">
                  {t.assistantTitle}
                </p>
                <p className="text-[10px] md:text-xs font-medium text-emerald-700 mt-0.5 truncate">
                  <span className="sm:hidden">
                    {aiLoading
                      ? t.statusAnalyzing
                      : language === 'en'
                      ? 'Free triage · You stay in control'
                      : 'Triaje IA gratuito · Tú autorizas'}
                  </span>
                  <span className="hidden sm:inline">
                    {aiLoading ? t.statusAnalyzing : t.statusReady}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 md:gap-2.5 shrink-0">
              {!isStage2 && !(draft.aiTriage && !aiLoading && !selfSolved) && !activeQuickAutoResponse && (
                <button
                  type="button"
                  data-testid="direct-escalate-button"
                  onClick={handleEscalateToSpecialist}
                  className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 pl-1.5 pr-2.5 md:pl-1.5 md:pr-3.5 py-1 md:py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-[11px] md:text-xs font-semibold text-[#0B192C] shadow-2xs transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <img
                    src={heroWarmSpecialistImg}
                    alt=""
                    width={22}
                    height={22}
                    loading="lazy"
                    decoding="async"
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="w-4 h-4 md:w-6 md:h-6 rounded-full object-cover border border-slate-200"
                  />
                  <span className="sm:hidden">
                    {language === 'en' ? 'Specialist' : 'Especialista'}
                  </span>
                  <span className="hidden sm:inline">{t.talkToSpecialist}</span>
                </button>
              )}

              {isStage2 && (
                <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 text-[#1D4ED8] text-xs font-semibold">
                  <span>{t.stage2Pill}</span>
                </span>
              )}

              <button
                type="button"
                onClick={handleResetConversation}
                aria-label={t.resetAria}
                title={t.resetAria}
                className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-[#0B192C] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <RotateCcw className="w-3.5 h-3.5 md:w-4 md:h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Visual Progress Bar */}
          <div
            role="region"
            aria-label={t.progressAria}
            className="px-3 sm:px-8 py-2 md:py-3 bg-slate-50 border-b border-slate-200/70 flex items-center justify-between gap-3"
          >
            <div className="w-full flex items-center gap-2.5">
              <div className="flex items-center gap-2 flex-1">
                <div
                  className={`flex items-center gap-1.5 font-semibold text-[11px] md:text-xs ${
                    !isStage2 ? 'text-[#2563EB]' : 'text-[#0B1528]'
                  }`}
                >
                  <span
                    className={`w-4 h-4 md:w-5 md:h-5 rounded-full flex items-center justify-center text-[10px] md:text-[11px] ${
                      !isStage2
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#0B1528] text-white'
                    }`}
                  >
                    {!isStage2 ? '1' : <Check className="w-3 h-3" />}
                  </span>
                  <span className="hidden sm:inline">{t.step1Desktop}</span>
                  <span className="sm:hidden">{t.step1Mobile}</span>
                </div>
                <div
                  className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
                    !isStage2 ? 'bg-slate-200' : 'bg-[#2563EB]'
                  }`}
                />
                <div
                  className={`flex items-center gap-1.5 font-semibold text-[11px] md:text-xs ${
                    isStage2 ? 'text-[#2563EB]' : 'text-slate-400'
                  }`}
                >
                  <span
                    className={`w-4 h-4 md:w-5 md:h-5 rounded-full flex items-center justify-center text-[10px] md:text-[11px] ${
                      isStage2
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    2
                  </span>
                  <span className="hidden sm:inline">{t.step2Desktop}</span>
                  <span className="sm:hidden">{t.step2Mobile}</span>
                </div>
              </div>
            </div>
          </div>

          {/* STAGE 1: Conversational AI Receptionist */}
          {!isStage2 && (
            <div
              key="wizard-stage-1"
              data-testid="wizard-step-1"
              className="p-2.5 sm:p-6 md:p-8 space-y-2.5 md:space-y-5 wizard-stage-enter"
            >
              {/* Compact Single-Row OS Selector Strip on Mobile */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 md:gap-3 pb-2 md:pb-4 border-b border-slate-200/70">
                <span className="text-[11px] md:text-xs font-semibold text-slate-600">{t.yourOs}</span>
                <div
                  role="radiogroup"
                  aria-label={t.osRadioAria}
                  className="grid grid-cols-4 gap-1 sm:flex sm:flex-wrap items-center md:gap-2"
                >
                  {OS_SELECTOR_OPTIONS.map((os) => {
                    const OsIcon = os.icon;
                    const isActive = currentOs === os.value;
                    const isDisabled = os.value !== 'Windows';
                    return (
                      <button
                        key={os.value}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        disabled={isDisabled}
                        title={isDisabled ? t.comingSoon : os.label}
                        onClick={() => {
                          if (!isDisabled) {
                            onChangeDraft({ operatingSystem: os.value });
                          }
                        }}
                        className={`inline-flex flex-row items-center justify-center gap-1 md:gap-2 px-1.5 py-1.5 min-h-[44px] md:min-h-[36px] md:px-3 md:py-2 rounded-xl border text-[11px] md:text-xs font-semibold transition-all duration-150 ${
                          isDisabled
                            ? 'opacity-50 cursor-not-allowed bg-slate-100 text-slate-400 border-slate-200'
                            : isActive
                            ? 'border-[#2563EB] bg-blue-50/80 text-[#1D4ED8]'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <OsIcon className="w-3 h-3 md:w-3.5 md:h-3.5 shrink-0" aria-hidden="true" />
                        <span className="leading-none truncate">{os.label}</span>
                        {isDisabled && (
                          <span className="hidden md:inline text-[9px] font-normal text-slate-400">
                            {t.soonShort}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pre-selected Plan Banner */}
              {(draft.userLockedTier || isPymeMonthly) && (
                <div
                  data-testid="preselected-plan-banner"
                  className="rounded-xl bg-blue-50/80 border border-blue-200 px-3 py-2 md:px-4 md:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 md:gap-3"
                >
                  <div className="space-y-0.5 text-xs">
                    <p className="font-semibold text-[#0B192C]">
                      {t.preselectedPlan}{' '}
                      <span className="text-[#1D4ED8]">
                        {getLocalizedTierFullLabel(activeTier, language)}
                      </span>{' '}
                      <span className="font-mono tabular-nums">
                        ({localActivePrice.primary}
                        {localActivePrice.usdReference
                          ? ` · ${localActivePrice.usdReference}`
                          : ''}
                        )
                      </span>
                    </p>
                    <p className="text-slate-600 text-[11px] md:text-xs">
                      {t.preselectedKeep}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleEscalateToSpecialist}
                      className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      {t.continueWithPlan}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeDraft({
                          userLockedTier: false,
                          billingMode: 'one_time',
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap"
                    >
                      {t.changePlan}
                    </button>
                  </div>
                </div>
              )}

              {/* Chat & Integrated Auto-Response Area */}
              <div className="space-y-2.5">
                {activeQuickAutoResponse ? (
                  <div
                    data-testid="ai-receptionist-result"
                    className="rounded-2xl border border-blue-200/80 bg-[#F8FAFC] p-3 md:p-5 space-y-2.5 md:space-y-3.5 wizard-stage-enter"
                  >
                    {/* Compact Header + 1-Tap Switcher */}
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/80">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {activeQuickAutoResponse.isSafetyEscalation ? (
                          <span
                            data-testid="ai-safety-escalation-badge"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 truncate"
                          >
                            <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" aria-hidden="true" />
                            <span>{t.badgeSafetyEscalation}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1D4ED8] truncate">
                            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{t.quickResponseBadge}</span>
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveQuickStarterId(null);
                          setSelectedQuickReplyId(null);
                          setQuickReplyInlineMsg(null);
                          setSelfSolved(false);
                        }}
                        className="min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:border-[#2563EB] text-[11px] font-semibold text-[#0B1528] hover:text-[#2563EB] transition-colors shrink-0"
                      >
                        {t.switchIssueBtn}
                      </button>
                    </div>

                    {/* Structured Predefined Response */}
                    <div className="space-y-1">
                      <p className="text-xs sm:text-sm font-bold text-[#0B1528] leading-snug">
                        {activeQuickAutoResponse.headline}
                      </p>
                      <p className="text-[11.5px] md:text-xs text-slate-700 leading-snug">
                        {activeQuickAutoResponse.summary}
                      </p>
                    </div>

                    {/* Compact Immediate Check Steps (when non-high-risk) */}
                    {activeQuickAutoResponse.quickChecks.length > 0 && !selfSolved && (
                      <div className="rounded-xl bg-white border border-slate-200/90 px-2.5 py-2 space-y-1">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          {t.quickChecksTitle}
                        </p>
                        <ol className="space-y-1 text-[11px] text-slate-700 leading-snug">
                          {activeQuickAutoResponse.quickChecks.map((checkText, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <span className="w-4 h-4 rounded-full bg-blue-50 border border-blue-200 text-[#1D4ED8] font-mono tabular-nums text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                                {idx + 1}
                              </span>
                              <span>{checkText}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {/* Inline 1-Tap Diagnostic Quick Replies (keeps single focal escalation CTA below) */}
                    {!selfSolved && (
                      <div
                        data-testid="ai-quick-replies"
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        {activeQuickAutoResponse.quickReplies
                          .filter((reply) => reply.action !== 'escalate')
                          .map((reply) => {
                            const isSelected = selectedQuickReplyId === reply.id;
                            return (
                              <button
                                key={reply.id}
                                type="button"
                                onClick={() => handleStructuredQuickReply(reply.id)}
                                className={`min-h-[44px] sm:min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                                  isSelected
                                    ? 'bg-[#0B1528] border-[#0B1528] text-white'
                                    : 'bg-white border-slate-300 text-[#0B1528] hover:border-[#2563EB] hover:text-[#1D4ED8]'
                                }`}
                              >
                                {reply.label}
                              </button>
                            );
                          })}
                      </div>
                    )}

                    {/* Immediate Inline Follow-Up Answer */}
                    {(quickReplyInlineMsg || selfSolved) && (
                      <div
                        role="status"
                        className={`rounded-xl px-2.5 py-2 text-[11px] leading-snug border flex items-center justify-between gap-2 ${
                          selfSolved
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-blue-50/90 border-blue-200 text-[#0B1528]'
                        }`}
                      >
                        <span className="font-medium">
                          {quickReplyInlineMsg ?? t.selfSolvedBanner}
                        </span>
                        {selfSolved && (
                          <button
                            type="button"
                            onClick={handleResetConversation}
                            className="font-semibold underline whitespace-nowrap text-emerald-100 hover:text-white shrink-0"
                          >
                            {t.newInquiry}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Compact Bottom Escalation Strip (Single Focal CTA) */}
                    {!selfSolved && (
                      <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-[#0B1528]">
                            {t.noChargeYet} ·{' '}
                            <span className="font-mono tabular-nums text-[#2563EB]">
                              {localActivePrice.compact}
                            </span>
                          </p>
                          <p className="text-[10px] text-slate-600 leading-snug">
                            {t.escalateGuarantee}
                          </p>
                        </div>
                        <button
                          type="button"
                          data-testid="escalate-to-step3-button"
                          onClick={handleEscalateToSpecialist}
                          className="cta-arrow-shift w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shadow-sm active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                        >
                          <span>
                            {t.continueWithSpecialist} · {localActivePrice.compact}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 cta-arrow-icon" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                ) : chatTurns.length === 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] md:text-xs font-semibold text-slate-600">
                      {t.quickSuggestionsTitle}
                    </p>

                    <div className="grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-3 md:gap-3">
                      {t.quickStarters.map((opt) => {
                        const visual = QUICK_STARTER_VISUALS[opt.id] ?? QUICK_STARTER_VISUALS.outlook;
                        const OptIcon = visual.icon;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              if (isQuickStarterId(opt.id)) {
                                triggerQuickStarterAutoResponse(opt.id, opt.symptom);
                              } else {
                                const effectiveCategory = getOsCompatibleCategory(opt.category, currentOs);
                                void executeAiTriage(opt.symptom, effectiveCategory);
                              }
                            }}
                            className="relative overflow-hidden w-full min-h-[44px] md:min-h-0 rounded-xl md:rounded-2xl border border-slate-200/90 hover:border-[#2563EB] bg-white hover:bg-blue-50/40 shadow-2xs md:hover:shadow-sm px-2.5 py-2 md:px-4 md:py-3.5 flex items-center justify-between gap-2 md:gap-3 text-left transition-all duration-150 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                          >
                            {/* Mobile: discreet corner watermark icon (zero extra card height) */}
                            <OptIcon
                              className="md:hidden absolute right-1.5 bottom-1 w-6 h-6 text-[#2563EB]/[0.12] pointer-events-none transition-opacity group-hover:text-[#2563EB]/20"
                              aria-hidden="true"
                            />
                            <span className="relative z-10 flex items-center gap-2.5 md:gap-3 min-w-0 pr-6 md:pr-0">
                              <span
                                className={`hidden md:flex w-9 h-9 rounded-xl border items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${visual.badgeStyle}`}
                              >
                                <OptIcon className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <span className="text-[11.5px] md:text-sm font-semibold md:font-medium text-[#0B192C] group-hover:text-[#1D4ED8] leading-[1.2] md:leading-snug">
                                {opt.label}
                              </span>
                            </span>
                            <ArrowUpRight
                              className="hidden md:block w-4 h-4 text-slate-400 group-hover:text-[#2563EB] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0"
                              aria-hidden="true"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-3 sm:p-5 space-y-2.5 md:space-y-4">
                    {chatTurns.map((turn) => (
                      <div
                        key={turn.id}
                        className={`flex items-start gap-2.5 md:gap-3 animate-chat-pop ${
                          turn.sender === 'user' ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {turn.sender === 'assistant' && (
                          <AssistantOrbIcon size="sm" state="ready" className="mt-0.5" />
                        )}
                        <div
                          className={`rounded-2xl px-3.5 py-2 md:px-4 md:py-3 text-xs md:text-sm leading-snug md:leading-relaxed max-w-2xl ${
                            turn.sender === 'user'
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-white border border-slate-200/90 text-slate-800 shadow-2xs'
                          }`}
                        >
                          {turn.text}
                        </div>
                      </div>
                    ))}

                    {aiLoading && (
                      <div className="flex items-start gap-3 animate-chat-pop">
                        <AssistantOrbIcon size="sm" state="thinking" className="mt-0.5" />
                        <div className="rounded-2xl rounded-tl-sm bg-white border border-blue-200 px-4 py-3 text-xs font-medium text-[#1D4ED8] flex items-center gap-2">
                          <span>{t.loadingBubble}</span>
                          <span className="inline-flex items-center gap-1" aria-hidden="true">
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-typing-dot"
                              style={{ animationDelay: '0ms' }}
                            />
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-typing-dot"
                              style={{ animationDelay: '150ms' }}
                            />
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-typing-dot"
                              style={{ animationDelay: '300ms' }}
                            />
                          </span>
                        </div>
                      </div>
                    )}

                    {aiError && (
                      <div
                        role="alert"
                        className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-center justify-between gap-3"
                      >
                        <span>{aiError}</span>
                        <button
                          type="button"
                          onClick={handleEscalateToSpecialist}
                          className="font-semibold underline shrink-0"
                        >
                          {t.goWithSpecialist}
                        </button>
                      </div>
                    )}

                    {/* Structured AI Response */}
                    {draft.aiTriage && !aiLoading && (
                      <div
                        data-testid="ai-receptionist-result"
                        className="rounded-2xl bg-white border border-slate-200/90 p-3.5 md:p-5 space-y-3 md:space-y-5 shadow-xs wizard-stage-enter"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 md:pb-3 border-b border-slate-100">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                            <span className="font-semibold text-[#0B192C]">
                              {getLocalizedCategoryForOs(
                                draft.aiTriage.suggestedCategory ?? draft.category ?? 'Otro',
                                currentOs,
                                language
                              )}
                            </span>
                            <span aria-hidden="true">·</span>
                            {draft.aiTriage.escalatedBySafety ? (
                              <span
                                data-testid="ai-safety-escalation-badge"
                                className="inline-flex items-center gap-1 text-rose-700 font-semibold"
                              >
                                <ShieldAlert className="w-3.5 h-3.5 text-rose-700" aria-hidden="true" />
                                {t.badgeSafetyEscalation}
                              </span>
                            ) : draft.aiTriage.activeStep ? (
                              <span
                                data-testid="ai-reviewed-guide-badge"
                                className="inline-flex items-center gap-1 text-emerald-700 font-semibold"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                {t.badgeReviewedGuide(
                                  (draft.aiTriage.activeStepIndex ?? 0) + 1,
                                  draft.aiTriage.totalGuideSteps ?? 1
                                )}
                              </span>
                            ) : (
                              <span
                                data-testid="ai-basic-prediagnosis-badge"
                                className="inline-flex items-center gap-1 text-slate-600 font-medium"
                              >
                                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                {t.badgeBasicPreDiagnosis}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Explicit Network Disconnect Warning */}
                        {draft.aiTriage.activeStep?.disconnectWarning && (
                          <div
                            role="alert"
                            data-testid="ai-disconnect-warning"
                            className="rounded-xl bg-amber-50 border border-amber-300/90 p-2.5 md:p-3.5 flex items-start gap-2.5 text-xs text-amber-950"
                          >
                            <WifiOff
                              className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <p className="leading-snug md:leading-relaxed font-medium">
                              {draft.aiTriage.activeStep.disconnectWarning}
                            </p>
                          </div>
                        )}

                        {/* Safe Self-Service Steps */}
                        {draft.aiTriage.selfServiceSteps &&
                          draft.aiTriage.selfServiceSteps.length > 0 && (
                            <div className="rounded-xl bg-[#F2FBF7] border border-emerald-200/70 p-3 md:p-4 space-y-2 md:space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                                  <ShieldCheck
                                    className="w-4 h-4 text-[#10B981]"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {draft.aiTriage.activeStep
                                      ? t.stepTitlePrefix(
                                          draft.aiTriage.activeStep.stepNumber,
                                          draft.aiTriage.activeStep.title
                                        )
                                      : t.stepFallbackTitle}
                                  </span>
                                </p>
                                <button
                                  type="button"
                                  data-testid="ai-self-solved-btn"
                                  onClick={handleMarkSelfSolved}
                                  className="text-xs font-semibold text-emerald-800 hover:underline underline-offset-2"
                                >
                                  {t.selfSolvedBtn}
                                </button>
                              </div>

                              <ol className="space-y-1.5 md:space-y-2 text-xs sm:text-[13px] text-slate-700">
                                {draft.aiTriage.selfServiceSteps.map((stepText, idx) => (
                                  <li key={idx} className="flex items-start gap-2 md:gap-2.5">
                                    <span className="w-5 h-5 rounded-full bg-white border border-emerald-300 text-emerald-800 font-mono tabular-nums text-[10px] md:text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                                      {draft.aiTriage?.activeStep?.stepNumber ?? idx + 1}
                                    </span>
                                    <span className="leading-snug md:leading-relaxed">{stepText}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}

                        {/* Dynamic Quick-Reply Buttons inside Chat */}
                        {!selfSolved &&
                          draft.aiTriage.quickReplies &&
                          draft.aiTriage.quickReplies.length > 0 && (
                            <div
                              data-testid="ai-quick-replies"
                              className="flex flex-wrap items-center gap-1.5 md:gap-2"
                            >
                              {draft.aiTriage.quickReplies.map((replyLabel) => (
                                <button
                                  key={replyLabel}
                                  type="button"
                                  onClick={() => handleDynamicQuickReply(replyLabel)}
                                  className="px-3 py-1.5 md:py-2 rounded-xl border border-blue-200 bg-blue-50/70 hover:bg-[#2563EB] hover:text-white hover:border-[#2563EB] text-xs font-semibold text-[#1D4ED8] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                                >
                                  {replyLabel}
                                </button>
                              ))}
                            </div>
                          )}

                        {selfSolved && (
                          <div
                            role="status"
                            className="rounded-xl bg-emerald-600 text-white px-3 py-2.5 md:px-4 md:py-3 flex flex-wrap items-center justify-between gap-2 md:gap-3 text-xs"
                          >
                            <span className="inline-flex items-center gap-2 font-medium">
                              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                              {t.selfSolvedBanner}
                            </span>
                            <button
                              type="button"
                              onClick={handleResetConversation}
                              className="font-semibold underline whitespace-nowrap"
                            >
                              {t.newInquiry}
                            </button>
                          </div>
                        )}

                        {/* 2–3 Brief Follow-Up Questions */}
                        {draft.aiTriage.followUpQuestions.length > 0 && !selfSolved && (
                          <div className="space-y-2 md:space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-[#0B192C]">
                                {t.followUpsTitle}
                              </p>
                              {hasAnsweredFollowUps && (
                                <button
                                  type="button"
                                  onClick={handleRefineWithAnswers}
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                                >
                                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t.refineGuideBtn}</span>
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-3">
                              {draft.aiTriage.followUpQuestions.slice(0, 3).map((q, idx) => {
                                const selectedAnswer = aiQuestionAnswers[idx] ?? '';
                                const options = getQuickOptionsForQuestion(q, language);
                                return (
                                  <div
                                    key={idx}
                                    className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-2.5 md:p-3 space-y-1.5 md:space-y-2"
                                  >
                                    <p className="text-xs font-medium text-slate-700 leading-snug">
                                      {q}
                                    </p>
                                    <div className="flex flex-wrap gap-1.5">
                                      {options.map((opt) => {
                                        const isSelected = selectedAnswer === opt;
                                        return (
                                          <button
                                            key={opt}
                                            type="button"
                                            aria-pressed={isSelected}
                                            onClick={() =>
                                              setAiQuestionAnswers((prev) => ({
                                                ...prev,
                                                [idx]: prev[idx] === opt ? '' : opt,
                                              }))
                                            }
                                            className={`px-2.5 py-1 md:py-1.5 rounded-lg text-[11px] font-semibold border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                                              isSelected
                                                ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-xs'
                                                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-[#1D4ED8]'
                                            }`}
                                          >
                                            {opt}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Escalation Action Strip */}
                        {!selfSolved && (
                          <div className="pt-3 md:pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 md:gap-4">
                            <div className="space-y-0.5 md:space-y-1">
                              <p className="text-xs sm:text-sm font-bold text-[#0B192C]">
                                {t.escalateQuestion}
                              </p>
                              <p className="text-[11px] md:text-xs text-slate-600 leading-snug md:leading-relaxed">
                                <strong className="font-semibold text-[#0B192C]">
                                  {t.noChargeYet}
                                </strong>{' '}
                                {t.escalateNextStep}{' '}
                                <span className="text-emerald-700 font-medium">
                                  {t.escalateGuarantee}
                                </span>
                              </p>
                            </div>
                            <button
                              type="button"
                              data-testid="escalate-to-step3-button"
                              onClick={handleEscalateToSpecialist}
                              className="cta-arrow-shift w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 md:px-5 md:py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold shadow-md shadow-blue-600/20 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563EB]"
                            >
                              <span>
                                {t.continueWithSpecialist} · {localActivePrice.compact}
                              </span>
                              <ArrowRight className="w-4 h-4 cta-arrow-icon" aria-hidden="true" />
                            </button>
                          </div>
                        )}

                        {/* AI Feedback Bar */}
                        <div
                          data-testid="ai-feedback-bar"
                          className="pt-2.5 md:pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-slate-600 font-medium">
                            {aiFeedbackSent === 'helpful'
                              ? t.feedbackHelpfulSent
                              : aiFeedbackSent === 'self_solved'
                              ? t.feedbackSelfSolvedSent
                              : aiFeedbackSent === 'needs_specialist'
                              ? t.feedbackEscalateSent
                              : t.feedbackPrompt}
                          </span>
                          {!aiFeedbackSent && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                data-testid="ai-feedback-helpful-btn"
                                onClick={() => {
                                  setAiFeedbackSent('helpful');
                                  void recordAiInteractionFeedback({
                                    sessionId: aiSessionId,
                                    category:
                                      draft.aiTriage?.suggestedCategory ??
                                      draft.category ??
                                      'Otro',
                                    osType: currentOs,
                                    feedback: 'helpful',
                                    source:
                                      draft.aiTriage?.source === 'fallback'
                                        ? 'fallback'
                                        : 'gemini',
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-600 hover:text-white text-emerald-800 font-semibold transition-colors cursor-pointer"
                              >
                                <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t.feedbackHelpfulBtn}</span>
                              </button>
                              <button
                                type="button"
                                data-testid="ai-feedback-escalate-btn"
                                onClick={() => {
                                  setAiFeedbackSent('needs_specialist');
                                  void recordAiInteractionFeedback({
                                    sessionId: aiSessionId,
                                    category:
                                      draft.aiTriage?.suggestedCategory ??
                                      draft.category ??
                                      'Otro',
                                    osType: currentOs,
                                    feedback: 'needs_specialist',
                                    source:
                                      draft.aiTriage?.source === 'fallback'
                                        ? 'fallback'
                                        : 'gemini',
                                  });
                                  handleEscalateToSpecialist();
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 md:px-3 md:py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#2563EB] hover:text-[#2563EB] text-slate-700 font-semibold transition-colors cursor-pointer"
                              >
                                <ThumbsDown className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t.feedbackEscalateBtn}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Free-Text Conversational Composer (Fluid Rounded Corners) */}
              <form onSubmit={handleComposerSubmit} className="space-y-1.5 md:space-y-2.5">
                <div className="rounded-2xl border border-slate-200 bg-white focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-blue-100 transition-all">
                  <label htmlFor="chat-symptom-input" className="sr-only">
                    {t.composerSrLabel}
                  </label>
                  <textarea
                    ref={composerRef}
                    id="chat-symptom-input"
                    data-testid="chat-symptom-input"
                    rows={1}
                    maxLength={500}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (composerText.trim() && !aiLoading) {
                          const text = composerText.trim();
                          setComposerText('');
                          void executeAiTriage(text, draft.category ?? 'Otro');
                        }
                      }
                    }}
                    placeholder={t.composerPlaceholder}
                    className="w-full bg-transparent px-3 pt-2.5 pb-1.5 md:px-4 md:pt-3.5 md:pb-2 text-sm text-[#0B192C] placeholder:text-slate-500 focus:outline-none resize-none"
                  />
                  <div className="px-3 py-1.5 md:px-4 md:py-2.5 flex items-center justify-between gap-2 border-t border-slate-100">
                    <span className="inline-flex items-center gap-1.5 text-[10px] md:text-[11px] text-slate-600 truncate">
                      <Lock className="w-3 h-3 md:w-3.5 md:h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                      <span className="truncate">{t.noPasswordsNote}</span>
                    </span>

                    <div className="flex items-center gap-2 md:gap-3 ml-auto shrink-0">
                      <span className="hidden sm:inline font-mono tabular-nums text-[11px] text-slate-600">
                        {composerText.length}/500
                      </span>
                      <button
                        type="submit"
                        aria-label={t.sendAria}
                        disabled={aiLoading || composerText.trim().length === 0}
                        className="w-11 h-11 md:w-9 md:h-9 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-200 disabled:text-slate-500 text-white flex items-center justify-center shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                      >
                        {aiLoading ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowUp className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-x-3 gap-y-0.5 text-center text-[10px] md:text-[11px] text-slate-500">
                  <span data-testid="ai-wizard-disclaimer">{t.aiDisclaimer}</span>
                  {onOpenTicketLookup && (
                    <>
                      <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={onOpenTicketLookup}
                        className="font-semibold text-[#2563EB] hover:text-[#1D4ED8] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                      >
                        {t.resumeRoomLink}
                      </button>
                    </>
                  )}
                </div>
              </form>
            </div>
          )}

          {/* STAGE 2: Ticket Created Confirmation */}
          {isStage2 && createdTicketNotice && (
            <div
              key="wizard-stage-confirmed"
              role="status"
              aria-live="polite"
              data-testid="wizard-ticket-confirmation"
              className="p-8 sm:p-12 text-center space-y-5 wizard-stage-enter"
            >
              <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 text-[#10B981] flex items-center justify-center shadow-sm animate-scale-up-check">
                <CheckCircle2 className="w-9 h-9" aria-hidden="true" />
              </div>
              <div className="space-y-2 max-w-md mx-auto">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  {t.ticketCreatedEyebrow}
                </p>
                <h3 className="text-xl sm:text-2xl font-bold text-[#0B192C]">
                  {t.ticketCreatedTitlePrefix}{' '}
                  <span className="font-mono text-[#2563EB]">
                    {createdTicketNotice.ticketCode}
                  </span>{' '}
                  {t.ticketCreatedTitleSuffix}
                </h3>
                <p className="text-sm text-slate-600">{t.ticketCreatedDesc}</p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-1">
                <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" aria-hidden="true" />
                  {t.preparingRoom}
                </span>
                <button
                  type="button"
                  onClick={handleOpenCreatedRoomNow}
                  className="cta-arrow-shift inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B1528] hover:bg-[#132544] text-white text-xs font-semibold transition-colors"
                >
                  <span>{t.openRoomNow}</span>
                  <ArrowRight className="w-3.5 h-3.5 cta-arrow-icon" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* STAGE 2: Transparent Fixed-Rate Proposal, +18 Verification & Ticket Creation */}
          {isStage2 && !createdTicketNotice && (
            <form
              key="wizard-stage-2"
              onSubmit={handleSubmit}
              data-testid="wizard-step-3"
              className="p-3 sm:p-8 space-y-3 md:space-y-6 wizard-stage-enter"
              noValidate
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base md:text-xl font-bold text-[#0B192C]">{t.stage2Title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    {t.stage2Subtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onChangeDraft({ step: 1 })}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0B192C]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t.backToAiChat}</span>
                </button>
              </div>

              {/* Technician-Ready Case Summary + Fixed Rate Card */}
              <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-3.5 md:p-5 space-y-2.5 md:space-y-4">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 md:gap-4">
                  <div className="space-y-1 md:space-y-1.5 min-w-0">
                    <p className="text-xs font-semibold text-[#2563EB] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t.summaryForSpecialist}</span>
                    </p>
                    <p className="text-sm font-bold text-[#0B192C]">
                      {draft.category
                        ? getLocalizedCategoryForOs(draft.category, currentOs, language)
                        : t.defaultSupportTitle}{' '}
                      · {currentOs}
                    </p>
                    <p className="text-xs text-slate-600 leading-snug md:leading-relaxed">
                      {draft.aiTriage?.preDiagnosis ??
                        getLocalizedInitialDiagnosisSummary(
                          getOsCompatibleCategory(draft.category ?? 'Otro', currentOs),
                          currentOs,
                          draft.description,
                          language
                        )}
                    </p>
                  </div>

                  <div className="md:text-right shrink-0 rounded-xl bg-white border border-slate-200 px-3 py-2 md:px-4 md:py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {isPymeMonthly
                        ? t.pymeMonthlyBadge
                        : getLocalizedTierFullLabel(activeTier, language)}
                    </p>
                    <div className="flex items-baseline md:justify-end gap-2 mt-0.5">
                      <span className="font-display tabular-nums text-2xl font-bold text-[#0B192C]">
                        {localActivePrice.primary}
                      </span>
                    </div>
                    {localActivePrice.usdReference && (
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {localActivePrice.usdReference} {t.officialUsdCharge}
                      </p>
                    )}
                    <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                      {t.preauthGuaranteeLine}
                    </p>
                  </div>
                </div>

                {/* Toggle to change Fixed Rate */}
                <div className="pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-600">
                    {isPymeMonthly && FEATURE_FLAGS.ENABLE_PYME_PLANS
                      ? t.pymeRecurringNote
                      : t.oneTimeNote}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTierSwitcher((prev) => !prev)}
                    className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] underline underline-offset-2"
                  >
                    {showTierSwitcher
                      ? t.hideTiers
                      : FEATURE_FLAGS.ENABLE_PYME_PLANS
                        ? t.changeTierWithPyme(
                            businessConfig.pymePlans
                              .map((p) => formatPrice(p.priceUsd).compact)
                              .join(' / ')
                          )
                        : t.changeTier}
                  </button>
                </div>

                {showTierSwitcher && (
                  <div className="pt-2 space-y-3 wizard-stage-enter">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {businessConfig.serviceTiers.map((rawTier) => {
                        const tierOpt = getLocalizedServiceTier(rawTier, language);
                        const selected =
                          !isPymeMonthly && draft.serviceTier === tierOpt.id;
                        return (
                          <button
                            key={tierOpt.id}
                            type="button"
                            onClick={() => handleSelectOneTimeTier(tierOpt.id)}
                            className={`rounded-xl border p-3 text-left transition-all ${
                              selected
                                ? 'border-[#2563EB] bg-blue-50/70 ring-1 ring-[#2563EB]'
                                : 'border-slate-200 bg-white hover:border-blue-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#0B192C]">
                                {tierOpt.displayName}
                              </span>
                              <span className="tabular-nums text-sm font-bold text-[#2563EB]">
                                {formatPrice(tierOpt.priceUsd).compact}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                              {tierOpt.summary}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {FEATURE_FLAGS.ENABLE_PYME_PLANS && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {businessConfig.pymePlans.map((rawPyme) => {
                          const pyme = getLocalizedPymePlan(rawPyme, language);
                          const selected =
                            isPymeMonthly && draft.serviceTier === pyme.serviceTier;
                          const localPymePrice = formatPrice(pyme.priceUsd, {
                            suffix: monthSuffix,
                          });
                          return (
                            <button
                              key={pyme.id}
                              type="button"
                              onClick={() => handleSelectPymeTier(pyme.serviceTier)}
                              className={`rounded-xl border p-3 text-left transition-all ${
                                selected
                                  ? 'border-[#0B192C] bg-[#0B192C] text-white'
                                  : 'border-slate-200 bg-white hover:border-slate-400 text-[#0B192C]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold">{pyme.name}</span>
                                <span className="tabular-nums text-sm font-bold">
                                  {localPymePrice.compact}
                                </span>
                              </div>
                              <p
                                className={`text-[11px] mt-1 ${
                                  selected ? 'text-slate-300' : 'text-slate-600'
                                }`}
                              >
                                {pyme.devicesLimit} · {pyme.summary}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Editable Client Details + Mandatory +18 Birth Date */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="client-name"
                    className="block text-xs font-semibold text-[#0B192C] mb-1.5"
                  >
                    {t.fullNameLabel}
                  </label>
                  <input
                    id="client-name"
                    type="text"
                    autoComplete="name"
                    value={draft.clientName}
                    onChange={(e) => onChangeDraft({ clientName: e.target.value })}
                    placeholder={t.fullNamePlaceholder}
                    className={`w-full rounded-xl border px-3 py-2 md:px-3.5 md:py-2.5 text-base sm:text-sm text-[#0B192C] bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 ${
                      errors.clientName
                        ? 'border-red-400 focus:border-red-500'
                        : 'border-slate-300 focus:border-[#2563EB]'
                    }`}
                  />
                  {errors.clientName && (
                    <p className="text-xs text-red-600 mt-1">{errors.clientName}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="client-email"
                    className="block text-xs font-semibold text-[#0B192C] mb-1.5"
                  >
                    {t.emailLabel}
                  </label>
                  <input
                    id="client-email"
                    type="email"
                    autoComplete="email"
                    value={draft.clientEmail}
                    onChange={(e) => onChangeDraft({ clientEmail: e.target.value })}
                    placeholder={t.emailPlaceholder}
                    className={`w-full rounded-xl border px-3 py-2 md:px-3.5 md:py-2.5 text-base sm:text-sm text-[#0B192C] bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 ${
                      errors.clientEmail
                        ? 'border-red-400 focus:border-red-500'
                        : 'border-slate-300 focus:border-[#2563EB]'
                    }`}
                  />
                  {errors.clientEmail && (
                    <p className="text-xs text-red-600 mt-1">{errors.clientEmail}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="client-birth-date"
                    className="block text-xs font-semibold text-[#0B192C] mb-1.5"
                  >
                    {t.birthDateLabel}
                  </label>
                  <input
                    id="client-birth-date"
                    type="date"
                    autoComplete="bday"
                    max={new Date(
                      Date.UTC(
                        new Date().getUTCFullYear() - 18,
                        new Date().getUTCMonth(),
                        new Date().getUTCDate()
                      )
                    )
                      .toISOString()
                      .slice(0, 10)}
                    value={draft.birthDate ?? ''}
                    onChange={(e) => onChangeDraft({ birthDate: e.target.value })}
                    className={`w-full rounded-xl border px-3 py-2 md:px-3.5 md:py-2.5 text-base sm:text-sm text-[#0B192C] bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 ${
                      errors.birthDate
                        ? 'border-red-400 focus:border-red-500'
                        : 'border-slate-300 focus:border-[#2563EB]'
                    }`}
                  />
                  {errors.birthDate && (
                    <p className="text-xs text-red-600 mt-1">{errors.birthDate}</p>
                  )}
                </div>
              </div>

              {/* Mandatory Unchecked-by-Default Legal & Marketing Checkboxes */}
              <div className="space-y-2.5 md:space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 md:p-4">
                <div className="flex items-start gap-3">
                  <input
                    id="wizard-terms-accepted"
                    type="checkbox"
                    checked={Boolean(draft.termsAccepted)}
                    onChange={(e) =>
                      onChangeDraft({ termsAccepted: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB] cursor-pointer"
                  />
                  <span className="text-xs text-slate-700 leading-relaxed">
                    <label htmlFor="wizard-terms-accepted" className="cursor-pointer">
                      {t.termsPrefix}{' '}
                    </label>
                    <button
                      type="button"
                      onClick={() => onOpenLegalDoc?.('terms')}
                      className="font-semibold text-[#2563EB] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                    >
                      {t.termsLink}
                    </button>
                    {t.termsComma1}{' '}
                    <button
                      type="button"
                      onClick={() => onOpenLegalDoc?.('privacy')}
                      className="font-semibold text-[#2563EB] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                    >
                      {t.privacyLink}
                    </button>
                    {t.termsComma2}{' '}
                    <button
                      type="button"
                      onClick={() => onOpenLegalDoc?.('nda')}
                      data-testid="wizard-legal-nda-link"
                      className="font-semibold text-[#2563EB] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                    >
                      {t.ndaLink}
                    </button>{' '}
                    {t.termsAnd}{' '}
                    <button
                      type="button"
                      onClick={() => onOpenLegalDoc?.('refunds')}
                      className="font-semibold text-[#2563EB] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                    >
                      {t.refundsLink}
                    </button>
                    . *
                  </span>
                </div>
                {errors.termsAccepted && (
                  <p className="text-xs text-red-600 pl-7">{errors.termsAccepted}</p>
                )}

                <div className="flex items-start gap-3">
                  <input
                    id="wizard-marketing-optin"
                    type="checkbox"
                    checked={Boolean(draft.marketingOptIn)}
                    onChange={(e) =>
                      onChangeDraft({ marketingOptIn: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB] cursor-pointer"
                  />
                  <label
                    htmlFor="wizard-marketing-optin"
                    className="text-xs text-slate-600 leading-relaxed cursor-pointer"
                  >
                    {t.marketingLabel}
                  </label>
                </div>
              </div>

              {/* Error Summary Above Submit CTA */}
              {(activeErrorList.length > 0 || persistenceError) && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 border border-red-200 p-3 md:p-3.5 text-xs text-red-800 space-y-1"
                >
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{t.reviewErrorsTitle}</span>
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {activeErrorList.map((msg, i) => (
                      <li key={i}>{msg}</li>
                    ))}
                    {persistenceError && <li>{persistenceError}</li>}
                  </ul>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 md:gap-4 pt-1 md:pt-2">
                <p className="text-xs text-slate-600 flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-[#10B981] shrink-0" aria-hidden="true" />
                  <span>{t.rustdeskFooterNote}</span>
                </p>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="cta-arrow-shift inline-flex items-center justify-center gap-2 px-5 py-3 md:px-6 md:py-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold shadow-lg shadow-blue-600/20 active:scale-[0.98] transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#2563EB]"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>{t.submittingBtn}</span>
                    </>
                  ) : (
                    <>
                      <span>{t.submitBtn}</span>
                      <ArrowRight className="w-4 h-4 cta-arrow-icon" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
