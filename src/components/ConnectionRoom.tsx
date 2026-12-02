import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Cpu,
  CreditCard,
  DollarSign,
  Download,
  ExternalLink,
  HardDriveDownload,
  KeyRound,
  Loader2,
  Lock,
  MonitorCheck,
  OctagonX,
  PauseCircle,
  Printer,
  Receipt,
  Share2,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { getLocalizedTierFullLabel } from '../i18n/publicPortalTranslations';
import { trackBehaviorEvent } from '../utils/analyticsTracker';
import type {
  AgentInstallType,
  SupportTicket,
  TicketMessage,
} from '../types/support';
import {
  formatCategoryForOs,
  formatElapsedSessionDuration,
  formatPublicTechnicianShortName,
  formatRustDeskId,
  getAgentDownloadMeta,
  getClientRatingLabel,
  getClosureActionButtonClasses,
  getPaymentStatusLabel,
  getRustDeskInstallerUrl,
  getServiceTierPriceUsd,
  getTicketStatusLabel,
  normalizeRustDeskId,
  validateRustDeskId,
} from '../utils/ticketLogic';
import { TicketChatPanel } from './TicketChatPanel';
import { ResolutionFeedbackCard } from './ResolutionFeedbackCard';
import type { LegalDocTab } from './LegalDocsModal';
import {
  CardNetworkBadges,
  GooglePayLogo,
  PayPalLogo,
  StripeLogo,
} from './PaymentBrandLogos';

import { getConfiguredTierPriceUsd } from '../config/businessConfig';
import { useBusinessConfig } from '../hooks/useBusinessConfig';
import { supportAdapter } from '../services/supportAdapter';
import {
  CLIENT_HEARTBEAT_INTERVAL_MS,
  formatCountdownMmSs,
} from '../utils/reconnectionLogic';

interface ConnectionRoomProps {
  ticket: SupportTicket;
  messages: TicketMessage[];
  persistenceError?: string | null;
  onDismissError?: () => void;
  onMarkAgentDownloaded: (ticketId: string, agentType: AgentInstallType) => Promise<void>;
  onSaveRustDeskId: (
    ticketId: string,
    rustdeskId: string,
    consentAccepted: boolean
  ) => Promise<boolean | void>;
  onConfirmPayment: (ticketId: string) => Promise<boolean | void>;
  onConfirmClientResolution?: (
    ticketId: string,
    rating: number,
    feedback: string
  ) => Promise<boolean | void>;
  onReportProblemPersists?: (
    ticketId: string,
    feedback: string
  ) => Promise<boolean | void>;
  onRespondPriceAdjustment?: (
    ticketId: string,
    decision: 'approve' | 'reject'
  ) => Promise<{ ok: boolean; error?: string }>;
  onSendClientMessage: (ticketId: string, messageText: string) => Promise<void>;
  onResetToNewTicket: () => void;
  onOpenLegalDoc?: (tab: LegalDocTab) => void;
  onExportClientData?: (ticketId: string, verifiedExportPayload?: unknown) => void;
  onAnonymizeClientData?: (ticketId: string, anonymizedAt?: string) => Promise<boolean | void>;
  recoveryResumedNotice?: string | null;
  onDismissRecoveryNotice?: () => void;
  onTicketHeartbeatUpdate?: (ticketId: string, patch: Partial<SupportTicket>) => void;
  onRetriedTicketCreated?: (newTicket: SupportTicket) => void;
}

function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function ConnectionRoom({
  ticket,
  messages,
  persistenceError,
  onDismissError,
  onMarkAgentDownloaded,
  onSaveRustDeskId,
  onConfirmPayment,
  onConfirmClientResolution,
  onReportProblemPersists,
  onRespondPriceAdjustment,
  onSendClientMessage,
  onResetToNewTicket,
  onOpenLegalDoc,
  onExportClientData,
  onAnonymizeClientData,
  recoveryResumedNotice,
  onDismissRecoveryNotice,
  onTicketHeartbeatUpdate,
  onRetriedTicketCreated,
}: ConnectionRoomProps) {
  const [rustdeskInput, setRustdeskInput] = useState(
    ticket.rustdesk_id ? formatRustDeskId(ticket.rustdesk_id) : ''
  );
  const [consentChecked, setConsentChecked] = useState<boolean>(
    ticket.consent_accepted
  );
  const [clientConfirmRating, setClientConfirmRating] = useState<number>(
    ticket.client_rating ?? 0
  );
  const [clientConfirmHover, setClientConfirmHover] = useState<number>(0);
  const [clientConfirmFeedback, setClientConfirmFeedback] = useState<string>(
    ticket.client_feedback ?? ''
  );
  const [clientConfirmError, setClientConfirmError] = useState<string | null>(null);
  const [isSubmittingClientConfirm, setIsSubmittingClientConfirm] = useState(false);
  const [isExpandingSuccess, setIsExpandingSuccess] = useState(false);
  const [clientEscalatedNotice, setClientEscalatedNotice] = useState<string | null>(null);
  const [idError, setIdError] = useState<string | null>(null);
  const [idSavedNotice, setIdSavedNotice] = useState(false);
  const [isSavingRustDeskId, setIsSavingRustDeskId] = useState(false);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [localResumedBanner, setLocalResumedBanner] = useState<string | null>(null);
  const [standbyNowMs, setStandbyNowMs] = useState<number>(() => Date.now());
  const [isRespondingAdjustment, setIsRespondingAdjustment] = useState(false);
  const [adjustmentNotice, setAdjustmentNotice] = useState<string | null>(null);
  const [adjustmentError, setAdjustmentError] = useState<string | null>(null);
  const [copiedReconnectLink, setCopiedReconnectLink] = useState(false);
  const [showPlanBPanel, setShowPlanBPanel] = useState(false);
  const [estimatedWaitMinutes, setEstimatedWaitMinutes] = useState<number | null>(null);
  const [isRetryingDispatch, setIsRetryingDispatch] = useState(false);
  const [retryDispatchError, setRetryDispatchError] = useState<string | null>(null);

  const effectiveRoomToken =
    ticket.client_session_token || supportAdapter.getRoomToken(ticket.ticket_code) || '';

  useEffect(() => {
    if (ticket.assigned_technician_name || ticket.dispatch_expired_at) return;
    let cancelled = false;
    fetch('/api/public/availability')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { estimatedWaitMinutes?: unknown } | null) => {
        if (cancelled || !data) return;
        setEstimatedWaitMinutes(
          typeof data.estimatedWaitMinutes === 'number' ? data.estimatedWaitMinutes : null
        );
      })
      .catch(() => {
        if (!cancelled) setEstimatedWaitMinutes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ticket.assigned_technician_name, ticket.dispatch_expired_at]);

  const handleRetryDispatch = async () => {
    if (isRetryingDispatch) return;
    setIsRetryingDispatch(true);
    setRetryDispatchError(null);
    try {
      const response = await fetch(
        `/api/tickets/${encodeURIComponent(ticket.ticket_code)}/retry`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ticket-token': effectiveRoomToken,
          },
          body: JSON.stringify({ sessionToken: effectiveRoomToken }),
        }
      );
      const data = (await response.json().catch(() => null)) as {
        success?: boolean;
        ticket?: SupportTicket;
        error?: string;
      } | null;
      if (!response.ok || !data?.success || !data.ticket) {
        setRetryDispatchError(
          data?.error ?? 'No se pudo crear una nueva solicitud. Intenta nuevamente.'
        );
        return;
      }
      if (onRetriedTicketCreated) {
        onRetriedTicketCreated(data.ticket);
      } else if (typeof window !== 'undefined') {
        supportAdapter.saveRoomToken(data.ticket.ticket_code, data.ticket.client_session_token);
        window.location.assign(`/sesion/${data.ticket.ticket_code}`);
      }
    } catch {
      setRetryDispatchError('Error de red al reintentar la solicitud.');
    } finally {
      setIsRetryingDispatch(false);
    }
  };

  const sendClientHeartbeat = async () => {
    if (typeof window === 'undefined' || !navigator.onLine) return;
    if (!effectiveRoomToken) return;
    if (ticket.status !== 'in_progress' && ticket.status !== 'reconnecting_standby') return;
    try {
      const latestMsg = messages.length > 0 ? messages[messages.length - 1]?.message ?? null : null;
      const response = await fetch(
        `/api/tickets/${encodeURIComponent(ticket.ticket_code)}/heartbeat`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ticket-token': effectiveRoomToken,
          },
          body: JSON.stringify({
            role: 'client',
            clientSessionToken: effectiveRoomToken,
            diagnosticSnapshot: {
              rustdesk_id: ticket.rustdesk_id ?? null,
              os_type: ticket.os_type,
              category: ticket.category,
              message_count: messages.length,
              last_message_preview: latestMsg ? latestMsg.slice(0, 200) : null,
            },
          }),
        }
      );
      if (!response.ok) return;
      const data = (await response.json()) as {
        ok?: boolean;
        resumed?: boolean;
        status?: SupportTicket['status'];
        reconnection_attempts?: number;
        diagnostic_snapshot?: SupportTicket['diagnostic_snapshot'];
      };
      if (data.ok && data.resumed) {
        setLocalResumedBanner(
          'Conexión restablecida automáticamente. Tu historial y diagnóstico siguen intactos y se notificó al especialista.'
        );
        onTicketHeartbeatUpdate?.(ticket.id, {
          status: 'in_progress',
          disconnected_at: null,
          reconnection_deadline_at: null,
          paused_at: null,
          pause_reason: null,
          reconnection_attempts: data.reconnection_attempts ?? (ticket.reconnection_attempts ?? 0) + 1,
          diagnostic_snapshot: data.diagnostic_snapshot ?? ticket.diagnostic_snapshot,
        });
      } else if (data.ok && data.status === 'paused_disconnected') {
        onTicketHeartbeatUpdate?.(ticket.id, {
          status: 'paused_disconnected',
        });
      }
    } catch {
      // Silencioso en caso de microcorte de red; el siguiente ciclo reintentará
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsBrowserOnline(true);
      void sendClientHeartbeat();
    };
    const handleOffline = () => {
      setIsBrowserOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [ticket.id, ticket.ticket_code, ticket.status, effectiveRoomToken, messages.length]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (ticket.status !== 'in_progress' && ticket.status !== 'reconnecting_standby') return;
    if (!effectiveRoomToken) return;
    void sendClientHeartbeat();
    const timer = window.setInterval(() => {
      void sendClientHeartbeat();
    }, CLIENT_HEARTBEAT_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [ticket.id, ticket.ticket_code, ticket.status, effectiveRoomToken]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (ticket.status !== 'reconnecting_standby') return;
    setStandbyNowMs(Date.now());
    const tick = window.setInterval(() => setStandbyNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [ticket.status, ticket.reconnection_deadline_at]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const recoveryTokenParam = params.get('recovery_token')?.trim();
    if (!recoveryTokenParam) return;
    params.delete('recovery_token');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(window.history.state, '', nextUrl);
    void (async () => {
      try {
        const res = await fetch(
          `/api/tickets/${encodeURIComponent(ticket.ticket_code)}/resume`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ recovery_token: recoveryTokenParam }),
          }
        );
        const json = (await res.json()) as {
          ok?: boolean;
          reconnection_attempts?: number;
          diagnostic_snapshot?: SupportTicket['diagnostic_snapshot'];
        };
        if (res.ok && json.ok) {
          setLocalResumedBanner(
            'Tu sesión se reanudó correctamente desde el enlace de recuperación. Restauramos tu historial de chat y notificamos al especialista.'
          );
          onTicketHeartbeatUpdate?.(ticket.id, {
            status: 'in_progress',
            disconnected_at: null,
            reconnection_deadline_at: null,
            paused_at: null,
            pause_reason: null,
            reconnection_attempts: json.reconnection_attempts ?? (ticket.reconnection_attempts ?? 0) + 1,
            diagnostic_snapshot: json.diagnostic_snapshot ?? ticket.diagnostic_snapshot,
          });
        }
      } catch {
        // Error silencioso si la red aún se estabiliza
      }
    })();
  }, [ticket.id, ticket.ticket_code]);

  useEffect(() => {
    if (ticket.rustdesk_id) {
      setRustdeskInput(formatRustDeskId(ticket.rustdesk_id));
    }
    setConsentChecked(ticket.consent_accepted);
  }, [ticket.id, ticket.rustdesk_id, ticket.consent_accepted]);

  const handleDownloadHardwareReport = () => {
    const reportText =
      ticket.hardware_diagnosis_report?.report_text ||
      ticket.resolution_notes ||
      `INFORME OFICIAL DE DIAGNÓSTICO DE HARDWARE · ${ticket.ticket_code}`;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const blob = new Blob([reportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `Informe-Hardware-${ticket.ticket_code}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const handleCopyReconnectUrl = async () => {
    const reconnectUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/sesion/${ticket.ticket_code}`
        : `/sesion/${ticket.ticket_code}`;
    try {
      await navigator.clipboard.writeText(reconnectUrl);
    } catch {
      // Clipboard fallback ignored
    }
    setCopiedReconnectLink(true);
    window.setTimeout(() => setCopiedReconnectLink(false), 2500);
  };

  const tempAgentMeta = getAgentDownloadMeta(ticket.os_type, 'temporary');
  const installedAgentMeta = getAgentDownloadMeta(ticket.os_type, 'installed');
  const installerEnv = {
    windowsUrl: import.meta.env.VITE_RUSTDESK_WINDOWS_URL as string | undefined,
    macUrl: import.meta.env.VITE_RUSTDESK_MAC_URL as string | undefined,
  };
  const tempInstallerUrl = getRustDeskInstallerUrl(
    ticket.os_type,
    'temporary',
    installerEnv
  );
  const installedInstallerUrl = getRustDeskInstallerUrl(
    ticket.os_type,
    'installed',
    installerEnv
  );
  const businessConfig = useBusinessConfig();
  const { formatPrice } = useCurrency();
  const { language } = useLanguage();
  const localizedServiceTier = getLocalizedTierFullLabel(ticket.service_tier, language);
  const tierPrice =
    getConfiguredTierPriceUsd(
      ticket.service_tier,
      ticket.billing_mode,
      businessConfig
    ) ?? getServiceTierPriceUsd(ticket.service_tier);
  const isMonthlyPlan =
    ticket.billing_mode === 'pyme_monthly' || ticket.service_tier.startsWith('Pyme ');

  const [paidAmountUsd, setPaidAmountUsd] = useState<number | null>(null);
  const computedTotalUsd = tierPrice;
  const displayedPaidUsd = paidAmountUsd ?? computedTotalUsd;
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentSuccessNotice, setPaymentSuccessNotice] = useState<string | null>(null);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [processingMethod, setProcessingMethod] = useState<
    'google_pay' | 'paypal' | 'stripe' | 'card' | null
  >(null);
  const [pendingExternalCheckout, setPendingExternalCheckout] = useState<{
    gateway: 'stripe' | 'paypal';
    sessionId?: string;
    orderId?: string;
    url: string;
    methodLabel: string;
  } | null>(null);
  const [isVerifyingExternal, setIsVerifyingExternal] = useState(false);
  const processedReturnKeyRef = useRef<string | null>(null);
  const [referralCopied, setReferralCopied] = useState(false);
  const [confirmAnonymizeOpen, setConfirmAnonymizeOpen] = useState(false);
  const [privacyActionNotice, setPrivacyActionNotice] = useState<string | null>(null);
  const [privacyOtpChallenge, setPrivacyOtpChallenge] = useState<{
    action: 'export' | 'erase';
    challengeId: string;
    maskedEmail: string;
    devOtpPreview?: string;
  } | null>(null);
  const [privacyOtpInput, setPrivacyOtpInput] = useState('');
  const [privacyOtpBusy, setPrivacyOtpBusy] = useState(false);
  const [privacyOtpError, setPrivacyOtpError] = useState<string | null>(null);

  const isPaymentSecured =
    ticket.payment_status === 'authorized' || ticket.payment_status === 'paid';

  const [alreadyHasRustDesk, setAlreadyHasRustDesk] = useState(false);

  const isStep1Done = isPaymentSecured;
  const isStep2Locked = !isPaymentSecured;
  const isStep3Locked = !isPaymentSecured;
  const isStep2Done = Boolean(
    isPaymentSecured &&
      (ticket.agent_downloaded || ticket.rustdesk_id || alreadyHasRustDesk)
  );
  const isStep3Done = Boolean(
    isPaymentSecured && ticket.rustdesk_id && ticket.consent_accepted
  );

  type RoomStepKey = 'pay' | 'download' | 'link';
  const currentActiveStep: RoomStepKey = !isPaymentSecured
    ? 'pay'
    : !isStep2Done
    ? 'download'
    : 'link';

  const [expandedStep, setExpandedStep] = useState<RoomStepKey>(currentActiveStep);
  const prevAutoStepRef = useRef<RoomStepKey>(currentActiveStep);

  useEffect(() => {
    if (!isPaymentSecured && expandedStep !== 'pay') {
      setExpandedStep('pay');
      prevAutoStepRef.current = 'pay';
      return;
    }
    if (prevAutoStepRef.current !== currentActiveStep) {
      prevAutoStepRef.current = currentActiveStep;
      setExpandedStep(currentActiveStep);
    }
  }, [currentActiveStep, isPaymentSecured, expandedStep]);

  const handleSelectStep = (step: RoomStepKey) => {
    if (!isPaymentSecured && step !== 'pay') return;
    setExpandedStep(step);
  };

  const fullAiDiagnosisText = (
    ticket.ai_diagnosis?.preDiagnosis &&
    ticket.ai_diagnosis.preDiagnosis.trim().length >
      (ticket.ai_diagnosis_summary?.trim().length ?? 0)
      ? ticket.ai_diagnosis.preDiagnosis
      : ticket.ai_diagnosis_summary ?? ''
  ).trim();

  const isSessionActiveBarVisible =
    ticket.status !== 'resolved' &&
    ticket.status !== 'refunded' &&
    ticket.status !== 'pending_client_confirmation' &&
    (ticket.status === 'in_progress' ||
      (isPaymentSecured &&
        Boolean(ticket.rustdesk_id && ticket.consent_accepted)));

  const sessionStartedAtIso =
    ticket.claimed_at ?? ticket.consent_accepted_at ?? ticket.created_at;
  const [elapsedLabel, setElapsedLabel] = useState<string>(() =>
    formatElapsedSessionDuration(sessionStartedAtIso)
  );
  const [disconnectPanelOpen, setDisconnectPanelOpen] = useState(false);
  const [disconnectAlertSent, setDisconnectAlertSent] = useState(false);
  const [isSendingDisconnectAlert, setIsSendingDisconnectAlert] = useState(false);

  useEffect(() => {
    if (!isSessionActiveBarVisible) {
      setDisconnectPanelOpen(false);
      return;
    }
    setElapsedLabel(formatElapsedSessionDuration(sessionStartedAtIso));
    const timerId = window.setInterval(() => {
      setElapsedLabel(formatElapsedSessionDuration(sessionStartedAtIso));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [isSessionActiveBarVisible, sessionStartedAtIso]);

  const handleRequestCutAccessAlert = async () => {
    if (isSendingDisconnectAlert) return;
    setIsSendingDisconnectAlert(true);
    try {
      await onSendClientMessage(
        ticket.id,
        'El cliente solicitó cortar el acceso remoto de inmediato.'
      );
      setDisconnectAlertSent(true);
    } finally {
      setIsSendingDisconnectAlert(false);
    }
  };

  const pollWebhookSettlement = async (
    gateway: 'stripe' | 'paypal',
    refId: string
  ): Promise<boolean> => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      if (gateway === 'stripe') {
        const checkRes = await fetch(
          `/api/payments/stripe/verify-session?session_id=${encodeURIComponent(refId)}&ticket_code=${encodeURIComponent(ticket.ticket_code)}`,
          { headers: { 'x-ticket-token': ticket.client_session_token } }
        );
        const checkData = (await checkRes.json().catch(() => null)) as {
          verified?: boolean;
          webhookConfirmed?: boolean;
        } | null;
        if (checkRes.ok && (checkData?.verified || checkData?.webhookConfirmed)) {
          return true;
        }
      } else {
        const authRes = await supportAdapter.fetchAuthorizedRoomTicket(
          ticket.ticket_code,
          ticket.client_session_token
        );
        if (authRes.ok && authRes.ticket?.payment_status === 'paid') {
          return true;
        }
      }
    }
    return false;
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paymentParam = params.get('payment');
    const gatewayParam = params.get('gateway');
    const sessionId = params.get('session_id');
    const paypalToken = params.get('token') ?? params.get('orderId');

    if (!paymentParam) return;

    const cleanUrl = () => {
      window.history.replaceState({}, '', window.location.pathname);
    };

    if (ticket.payment_status === 'paid' || ticket.payment_status === 'authorized') {
      cleanUrl();
      return;
    }

    const returnKey = `${ticket.id}:${paymentParam}:${gatewayParam ?? ''}:${sessionId ?? paypalToken ?? ''}`;
    if (processedReturnKeyRef.current === returnKey) return;
    processedReturnKeyRef.current = returnKey;

    if (paymentParam === 'canceled') {
      setPaymentError(
        'El pago fue cancelado antes de completarse. Puedes intentarlo nuevamente cuando estés listo.'
      );
      cleanUrl();
      return;
    }

    if (paymentParam === 'success') {
      if ((gatewayParam === 'stripe' || !gatewayParam) && sessionId) {
        setIsProcessingPayment(true);
        setProcessingMethod('stripe');
        setPaymentError(null);
        void fetch(
          `/api/payments/stripe/verify-session?session_id=${encodeURIComponent(sessionId)}&ticket_code=${encodeURIComponent(ticket.ticket_code)}`,
          {
            headers: {
              'x-ticket-token': ticket.client_session_token,
            },
          }
        )
          .then(async (res) => {
            const data = (await res.json()) as {
              verified?: boolean;
              webhookConfirmed?: boolean;
              stripeCheckoutPaid?: boolean;
              amountUsd?: number;
              error?: string;
            };
            if (!res.ok) {
              setPaymentError(
                data.error ??
                  'Stripe no confirmó el pago todavía. Inténtalo nuevamente.'
              );
              return;
            }
            let settled = Boolean(data.verified);
            if (!settled && data.stripeCheckoutPaid) {
              setPaymentSuccessNotice(
                'Pago recibido · Confirmando tu transacción con Stripe...'
              );
              settled = await pollWebhookSettlement('stripe', sessionId);
            }
            if (!settled) {
              setPaymentSuccessNotice(null);
              setPaymentError(
                data.error ??
                  'Pago recibido en Stripe; aún estamos esperando la confirmación final. Verifica nuevamente en unos segundos.'
              );
              return;
            }
            if (typeof data.amountUsd === 'number' && Number.isFinite(data.amountUsd)) {
              setPaidAmountUsd(data.amountUsd);
            }
            await onConfirmPayment(ticket.id);
            setPendingExternalCheckout(null);
            setPaymentSuccessNotice(
              'Pago confirmado con Stripe. Tu Sala de Conexión ya está habilitada.'
            );
          })
          .catch(() => {
            setPaymentError(
              'No se pudo verificar la sesión de pago con Stripe.'
            );
          })
          .finally(() => {
            cleanUrl();
            setIsProcessingPayment(false);
            setProcessingMethod(null);
          });
      } else if (gatewayParam === 'paypal' && paypalToken) {
        setIsProcessingPayment(true);
        setProcessingMethod('paypal');
        setPaymentError(null);
        void fetch('/api/payments/paypal/capture-order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ticket-token': ticket.client_session_token,
          },
          body: JSON.stringify({
            orderId: paypalToken,
            ticketCode: ticket.ticket_code,
            sessionToken: ticket.client_session_token,
          }),
        })
          .then(async (res) => {
            const data = (await res.json()) as {
              verified?: boolean;
              webhookConfirmed?: boolean;
              captured?: boolean;
              status?: string;
              amountUsd?: number;
              error?: string;
            };
            if (!res.ok || data.status !== 'COMPLETED') {
              setPaymentError(
                data.error ??
                  'PayPal no completó la captura del pago. Inténtalo nuevamente.'
              );
              return;
            }
            let settled = Boolean(data.verified);
            if (!settled && data.captured) {
              setPaymentSuccessNotice(
                'Pago recibido · Confirmando tu transacción con PayPal...'
              );
              settled = await pollWebhookSettlement('paypal', paypalToken);
            }
            if (!settled) {
              setPaymentSuccessNotice(null);
              setPaymentError(
                data.error ??
                  'Pago recibido en PayPal; aún estamos esperando la confirmación final. Verifica nuevamente en unos segundos.'
              );
              return;
            }
            if (typeof data.amountUsd === 'number' && Number.isFinite(data.amountUsd)) {
              setPaidAmountUsd(data.amountUsd);
            }
            await onConfirmPayment(ticket.id);
            setPendingExternalCheckout(null);
            setPaymentSuccessNotice(
              'Pago confirmado con PayPal. Tu Sala de Conexión ya está habilitada.'
            );
          })
          .catch(() => {
            setPaymentError('No se pudo capturar la orden de PayPal.');
          })
          .finally(() => {
            cleanUrl();
            setIsProcessingPayment(false);
            setProcessingMethod(null);
          });
      } else {
        cleanUrl();
      }
    }
  }, [ticket.id, ticket.ticket_code, ticket.client_session_token, ticket.payment_status, onConfirmPayment]);

  const handleShareReferral = async () => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/portal?ref=${encodeURIComponent(ticket.ticket_code)}`
        : `https://remotesupport365.com/portal?ref=${encodeURIComponent(ticket.ticket_code)}`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Remote Support 365 — soporte técnico remoto',
          text: 'Conoce las tarifas vigentes y solicita soporte técnico remoto para tu equipo.',
          url: shareUrl,
        });
        setReferralCopied(true);
        window.setTimeout(() => setReferralCopied(false), 3000);
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareUrl);
    }
    setReferralCopied(true);
    window.setTimeout(() => setReferralCopied(false), 3000);
  };

  const handleVerifyPendingCheckout = async () => {
    if (!pendingExternalCheckout || isVerifyingExternal) return;
    setIsVerifyingExternal(true);
    setPaymentError(null);
    try {
      if (pendingExternalCheckout.gateway === 'stripe') {
        if (!pendingExternalCheckout.sessionId) {
          setPaymentError(
            'No hay identificador de sesión de Stripe para verificar. Inicia el pago nuevamente.'
          );
          return;
        }
        const res = await fetch(
          `/api/payments/stripe/verify-session?session_id=${encodeURIComponent(
            pendingExternalCheckout.sessionId
          )}&ticket_code=${encodeURIComponent(ticket.ticket_code)}`,
          {
            headers: {
              'x-ticket-token': ticket.client_session_token,
            },
          }
        );
        const data = (await res.json()) as {
          verified?: boolean;
          stripeCheckoutPaid?: boolean;
          payment_status?: string;
          amountUsd?: number;
          error?: string;
        };
        if (!res.ok) {
          setPaymentError(
            data.error ??
              'El pago aún figura pendiente en Stripe. Complétalo en la pestaña abierta y vuelve a pulsar "Ya completé el pago · Verificar ahora".'
          );
          return;
        }
        let settled = Boolean(data.verified);
        if (!settled && data.stripeCheckoutPaid) {
          setPaymentSuccessNotice(
            'Pago recibido · Confirmando tu transacción con Stripe...'
          );
          settled = await pollWebhookSettlement('stripe', pendingExternalCheckout.sessionId);
        }
        if (!settled) {
          setPaymentSuccessNotice(null);
          setPaymentError(
            data.error ??
              'Pago recibido en Stripe; aún estamos esperando la confirmación final. Vuelve a verificar en unos segundos.'
          );
          return;
        }
        if (typeof data.amountUsd === 'number' && Number.isFinite(data.amountUsd)) {
          setPaidAmountUsd(data.amountUsd);
        }
        setPendingExternalCheckout(null);
        await onConfirmPayment(ticket.id);
        trackBehaviorEvent({
          route: `/sesion/${ticket.ticket_code}`,
          eventType: 'payment_confirmed',
          elementId: 'payment-confirmed-stripe',
          elementLabel: `Pago Confirmado (${pendingExternalCheckout.methodLabel})`,
          metadata: { serviceTier: ticket.service_tier },
        });
        setPaymentSuccessNotice(
          `Pago verificado con ${pendingExternalCheckout.methodLabel}. Tu Sala de Conexión ya está habilitada.`
        );
      } else if (pendingExternalCheckout.gateway === 'paypal') {
        if (!pendingExternalCheckout.orderId) {
          setPaymentError(
            'No hay identificador de orden de PayPal para verificar.'
          );
          return;
        }
        const res = await fetch('/api/payments/paypal/capture-order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ticket-token': ticket.client_session_token,
          },
          body: JSON.stringify({
            orderId: pendingExternalCheckout.orderId,
            ticketCode: ticket.ticket_code,
            sessionToken: ticket.client_session_token,
          }),
        });
        const data = (await res.json()) as {
          verified?: boolean;
          captured?: boolean;
          status?: string;
          amountUsd?: number;
          error?: string;
        };
        if (!res.ok || data.status !== 'COMPLETED') {
          setPaymentError(
            data.error ??
              'PayPal aún no reporta la orden aprobada. Completa la aprobación en la pestaña abierta e inténtalo de nuevo.'
          );
          return;
        }
        let settled = Boolean(data.verified);
        if (!settled && data.captured) {
          setPaymentSuccessNotice(
            'Pago recibido · Confirmando tu transacción con PayPal...'
          );
          settled = await pollWebhookSettlement('paypal', pendingExternalCheckout.orderId);
        }
        if (!settled) {
          setPaymentSuccessNotice(null);
          setPaymentError(
            data.error ??
              'Pago recibido en PayPal; aún estamos esperando la confirmación final. Verifica nuevamente en unos segundos.'
          );
          return;
        }
        if (typeof data.amountUsd === 'number' && Number.isFinite(data.amountUsd)) {
          setPaidAmountUsd(data.amountUsd);
        }
        setPendingExternalCheckout(null);
        await onConfirmPayment(ticket.id);
        setPaymentSuccessNotice(
          'Pago verificado con PayPal. Tu Sala de Conexión ya está habilitada.'
        );
      }
    } catch {
      setPaymentError(
        'Error de red al verificar el pago externo. Inténtalo nuevamente.'
      );
    } finally {
      setIsVerifyingExternal(false);
    }
  };

  const handleExecutePayment = async (
    method: 'google_pay' | 'paypal' | 'stripe',
    isDirectCard = false
  ) => {
    trackBehaviorEvent({
      route: `/sesion/${ticket.ticket_code}`,
      eventType: 'checkout_start',
      elementId: `checkout-${isDirectCard ? 'card' : method}`,
      elementLabel: `Checkout ${isDirectCard ? 'Tarjeta (Stripe)' : method.toUpperCase()}`,
      metadata: { serviceTier: ticket.service_tier },
    });
    setIsProcessingPayment(true);
    setProcessingMethod(isDirectCard ? 'card' : method);
    setPaymentError(null);
    try {
      if (method === 'stripe' || method === 'google_pay') {
        const res = await fetch('/api/payments/stripe/create-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ticketCode: ticket.ticket_code,
            sessionToken: ticket.client_session_token,
            serviceTier: ticket.service_tier,
          }),
        });
        const data = (await res.json()) as {
          success?: boolean;
          mode?: 'sandbox' | 'live';
          verified?: boolean;
          sessionId?: string;
          url?: string | null;
          amountUsd?: number;
          error?: string;
        };

        if (!res.ok || !data.success) {
          setPaymentError(
            data.error ?? 'No se pudo iniciar la sesión segura de pago.'
          );
          return;
        }

        if (data.mode === 'live') {
          if (!data.url) {
            setPaymentError(
              'Stripe no devolvió una URL de Checkout válida. Inténtalo nuevamente.'
            );
            return;
          }

          if (isEmbeddedInIframe()) {
            const methodLabel =
              method === 'google_pay'
                ? 'Google Pay'
                : isDirectCard
                ? 'Tarjeta (Stripe Checkout)'
                : 'Stripe Checkout';
            setPendingExternalCheckout({
              gateway: 'stripe',
              sessionId: data.sessionId,
              url: data.url,
              methodLabel,
            });
            return;
          }

          window.location.assign(data.url);
          return;
        }

        const whRes = await fetch('/api/payments/sandbox/dispatch-webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ticket-token': ticket.client_session_token,
          },
          body: JSON.stringify({
            ticketCode: ticket.ticket_code,
            gateway: 'stripe',
            sessionId: data.sessionId,
          }),
        });
        if (!whRes.ok) {
          const whErr = (await whRes.json().catch(() => null)) as { error?: string } | null;
          setPaymentError(whErr?.error ?? 'No se pudo confirmar el pago de prueba.');
          return;
        }

        setPaidAmountUsd(
          typeof data.amountUsd === 'number' && Number.isFinite(data.amountUsd)
            ? data.amountUsd
            : computedTotalUsd
        );
        const confirmed = await onConfirmPayment(ticket.id);
        if (confirmed === false) return;
        setPaymentSuccessNotice(
          `Pago confirmado (${
            method === 'google_pay' ? 'Google Pay' : 'Stripe'
          }). Tu Sala de Conexión ya está habilitada.`
        );
      } else if (method === 'paypal') {
        const orderRes = await fetch('/api/payments/paypal/create-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ticketCode: ticket.ticket_code,
            sessionToken: ticket.client_session_token,
            serviceTier: ticket.service_tier,
          }),
        });
        const orderData = (await orderRes.json()) as {
          success?: boolean;
          mode?: 'sandbox' | 'live';
          orderId?: string;
          approvalUrl?: string | null;
          amountUsd?: number;
          error?: string;
        };

        if (!orderRes.ok || !orderData.success || !orderData.orderId) {
          setPaymentError(
            orderData.error ?? 'No se pudo iniciar la orden de PayPal.'
          );
          return;
        }

        if (orderData.mode === 'live') {
          if (!orderData.approvalUrl) {
            setPaymentError(
              'PayPal no devolvió enlace de aprobación. Inténtalo nuevamente.'
            );
            return;
          }

          if (isEmbeddedInIframe()) {
            setPendingExternalCheckout({
              gateway: 'paypal',
              orderId: orderData.orderId,
              url: orderData.approvalUrl,
              methodLabel: 'PayPal',
            });
            return;
          }

          window.location.assign(orderData.approvalUrl);
          return;
        }

        const whRes = await fetch('/api/payments/sandbox/dispatch-webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ticket-token': ticket.client_session_token,
          },
          body: JSON.stringify({
            ticketCode: ticket.ticket_code,
            gateway: 'paypal',
            orderId: orderData.orderId,
          }),
        });
        if (!whRes.ok) {
          const whErr = (await whRes.json().catch(() => null)) as { error?: string } | null;
          setPaymentError(whErr?.error ?? 'No se pudo confirmar el pago de prueba con PayPal.');
          return;
        }

        const captureRes = await fetch('/api/payments/paypal/capture-order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ticket-token': ticket.client_session_token,
          },
          body: JSON.stringify({
            orderId: orderData.orderId,
            ticketCode: ticket.ticket_code,
            sessionToken: ticket.client_session_token,
          }),
        });
        const captureData = (await captureRes.json()) as {
          success?: boolean;
          verified?: boolean;
          status?: string;
          amountUsd?: number;
          error?: string;
        };

        if (
          !captureRes.ok ||
          !captureData.success ||
          !captureData.verified ||
          captureData.status !== 'COMPLETED'
        ) {
          setPaymentError(
            captureData.error ??
              'No se pudo confirmar la liquidación del pago con PayPal.'
          );
          return;
        }

        setPaidAmountUsd(
          typeof captureData.amountUsd === 'number' && Number.isFinite(captureData.amountUsd)
            ? captureData.amountUsd
            : typeof orderData.amountUsd === 'number' && Number.isFinite(orderData.amountUsd)
            ? orderData.amountUsd
            : computedTotalUsd
        );
        const confirmed = await onConfirmPayment(ticket.id);
        if (confirmed === false) return;
        setPaymentSuccessNotice(
          'Pago confirmado con PayPal. Tu Sala de Conexión ya está habilitada.'
        );
      }
    } catch {
      setPaymentError('Error de red al procesar el pago. Inténtalo nuevamente.');
    } finally {
      setIsProcessingPayment(false);
      setProcessingMethod(null);
    }
  };

  const handleRustDeskInputChange = (raw: string) => {
    const digits = normalizeRustDeskId(raw);
    const formatted =
      digits.length > 6
        ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`
        : digits.length > 3
        ? `${digits.slice(0, 3)} ${digits.slice(3)}`
        : digits;
    setRustdeskInput(formatted);
    if (idError) setIdError(null);
    if (idSavedNotice) setIdSavedNotice(false);
  };

  const handleSaveRustDeskId = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingRustDeskId) return;
    const validation = validateRustDeskId(rustdeskInput);
    if (!validation.valid) {
      setIdError(validation.error ?? 'ID inválido.');
      return;
    }
    if (!consentChecked) {
      setIdError(
        'Debes aceptar el consentimiento explícito de acceso remoto supervisado antes de vincular tu ID.'
      );
      return;
    }
    setIdError(null);
    setIsSavingRustDeskId(true);
    try {
      const saved = await onSaveRustDeskId(ticket.id, validation.normalized, true);
      setIdSavedNotice(saved !== false);
    } finally {
      setIsSavingRustDeskId(false);
    }
  };

  return (
    <section
      aria-labelledby="connection-room-heading"
      data-testid="connection-room"
      className="pt-20 sm:pt-24 pb-12 bg-[#F8FAFC] min-h-[calc(100vh-12rem)]"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {persistenceError && (
          <div
            role="alert"
            className="p-4 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between gap-4 text-xs text-red-900"
          >
            <span className="font-medium">{persistenceError}</span>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                className="font-semibold underline shrink-0"
              >
                Ocultar
              </button>
            )}
          </div>
        )}

        {/* Top Breadcrumb / Route Context Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <button
            type="button"
            onClick={onResetToNewTicket}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#0B192C] transition-colors self-start"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Volver al inicio / Crear otro ticket</span>
          </button>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="font-mono text-slate-500">
              /sesion/{ticket.ticket_code}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Estado:{' '}
              <strong className="text-[#0B192C]">
                {getTicketStatusLabel(ticket.status)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Pago:{' '}
              <strong
                className={
                  ticket.payment_status === 'paid'
                    ? 'text-emerald-700'
                    : ticket.payment_status === 'authorized'
                    ? 'text-[#2563EB]'
                    : ticket.payment_status === 'voided' || ticket.payment_status === 'refunded'
                    ? 'text-slate-600'
                    : 'text-amber-700'
                }
              >
                {getPaymentStatusLabel(ticket.payment_status)}
              </strong>
            </span>
          </div>
        </div>

        {/* Banner verde de reanudación exitosa desde correo o reconexión automática */}
        {(recoveryResumedNotice || localResumedBanner) && (
          <div
            role="status"
            data-testid="room-recovery-resumed-banner"
            className="rounded-xl bg-emerald-50 border border-emerald-300 p-4 flex items-start justify-between gap-3 text-xs text-emerald-950 shadow-xs"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-bold text-emerald-950">Sesión reanudada y especialista notificado</p>
                <p className="text-emerald-900 leading-relaxed break-words">
                  {recoveryResumedNotice || localResumedBanner}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setLocalResumedBanner(null);
                onDismissRecoveryNotice?.();
              }}
              aria-label="Cerrar aviso de reconexión"
              className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] inline-flex items-center justify-center rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-100 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Detección local de interrupción de red del navegador */}
        {!isBrowserOnline && (
          <div
            role="status"
            data-testid="room-offline-banner"
            className="rounded-xl bg-amber-50 border border-amber-300 p-4 flex items-start gap-3 text-xs text-amber-950"
          >
            <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <p className="font-bold">
                Detectamos una interrupción en tu conexión. Tu diagnóstico y chat están guardados; reconectando automáticamente...
              </p>
              <p className="text-amber-900 leading-relaxed break-words">
                No vuelvas a pagar ni cierres esta pestaña: tu sala{' '}
                <span className="font-mono font-semibold">/sesion/{ticket.ticket_code}</span>{' '}
                retomará la sesión en cuanto regrese internet. Si tarda más de 5 minutos, te enviaremos un enlace directo por correo.
              </p>
            </div>
          </div>
        )}

        {/* Espera Activa (5 minutos) tras desconexión detectada en servidor */}
        {ticket.status === 'reconnecting_standby' && (
          <section
            role="status"
            data-testid="reconnecting-standby-banner"
            className="rounded-2xl bg-amber-50 border-2 border-amber-400 p-5 space-y-2.5 text-xs text-amber-950 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-950 text-[11px] font-bold">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Espera activa · Reconectando automáticamente</span>
              </span>
              {ticket.reconnection_deadline_at && (
                <span className="font-mono font-bold text-xs px-2.5 py-0.5 rounded-full bg-white border border-amber-300 text-amber-950 tabular-nums">
                  Tiempo restante: {formatCountdownMmSs(ticket.reconnection_deadline_at, standbyNowMs).label}
                </span>
              )}
            </div>
            <p className="text-amber-900 leading-relaxed">
              Detectamos una interrupción en tu conexión. Tu diagnóstico y chat están guardados y tu especialista permanece en espera activa sin cargos adicionales.
            </p>
          </section>
        )}

        {/* Sesión pausada por desconexión (> 5 min con correo automático o pausa manual 24h sin doble cobro) */}
        {(ticket.status === 'paused_disconnected' || ticket.status === 'paused_connection_lost') && (
          <section
            data-testid="paused-connection-banner"
            className="rounded-2xl bg-amber-50/90 border-2 border-amber-400 p-5 space-y-3 text-xs text-amber-950 shadow-xs"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-950 text-[11px] font-bold">
                    <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {ticket.status === 'paused_disconnected'
                        ? 'Sesión en pausa · Enlace de recuperación enviado'
                        : 'Sesión pausada · Tiempo de atención congelado'}
                    </span>
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white border border-amber-300 text-amber-900 text-[11px] font-semibold">
                    Sin doble cobro · 24 horas para retomar
                  </span>
                </div>
                <h2 className="text-sm sm:text-base font-bold text-[#0B1528] pt-1">
                  Tu asistencia quedó en pausa segura por interrupción de conexión
                </h2>
                <p className="text-amber-900 leading-relaxed break-words">
                  {ticket.pause_reason ||
                    'Pausamos el tiempo de atención y tu pre-autorización de pago. Cuando recuperes conexión, abre el enlace de recuperación enviado a tu correo y tu especialista retomará el soporte exactamente donde quedó.'}
                </p>
                {ticket.reconnect_expires_at && (
                  <p className="text-[11px] font-semibold text-amber-950">
                    Ventana de reconexión garantizada hasta:{' '}
                    {new Date(ticket.reconnect_expires_at).toLocaleString('es-EC', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyReconnectUrl()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-amber-300 hover:bg-amber-100 text-[#0B1528] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                <span>
                  {copiedReconnectLink
                    ? '¡Enlace copiado!'
                    : `Copiar enlace /sesion/${ticket.ticket_code}`}
                </span>
              </button>
            </div>
          </section>
        )}

        {/* Cierre parcial tras superar 24h sin reconexión ($0) */}
        {ticket.status === 'closed_partial' && (
          <section
            data-testid="closed-partial-banner"
            className="rounded-2xl bg-slate-50 border border-slate-300 p-5 space-y-2 text-xs text-slate-800 shadow-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-800 text-[11px] font-bold">
                <span>Cierre parcial · Pre-autorización anulada ($0 USD)</span>
              </span>
            </div>
            <p className="font-semibold text-[#0B1528]">
              La ventana de recuperación de 24 horas venció sin reconexión. No se realizó ningún cobro.
            </p>
            {ticket.resolution_notes && (
              <pre className="whitespace-pre-wrap break-words font-sans text-[11px] text-slate-700 bg-white border border-slate-200 rounded-xl p-3">
                {ticket.resolution_notes}
              </pre>
            )}
          </section>
        )}

        {/* Escenario 1: Propuesta de ajuste de tarifa con autorización explícita del cliente */}
        {ticket.price_adjustment_proposal?.status === 'pending' && (
          <section
            aria-labelledby="price-adjustment-card-heading"
            data-testid="client-price-adjustment-card"
            className="rounded-2xl bg-white border-2 border-[#2563EB] shadow-md p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[#1D4ED8] text-[11px] font-bold">
                  <DollarSign className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Propuesta de ajuste de tarifa · Requiere tu autorización</span>
                </span>
                <h2
                  id="price-adjustment-card-heading"
                  className="text-base sm:text-lg font-bold text-[#0B1528]"
                >
                  Tu especialista propone cambiar de{' '}
                  {getLocalizedTierFullLabel(
                    ticket.price_adjustment_proposal.current_tier,
                    language
                  )}{' '}
                  a{' '}
                  {getLocalizedTierFullLabel(
                    ticket.price_adjustment_proposal.proposed_tier,
                    language
                  )}
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  <strong>Justificación técnica:</strong>{' '}
                  {ticket.price_adjustment_proposal.justification}
                </p>
                <p className="text-[11px] text-slate-500">
                  Ningún cambio de tarifa se aplica sin tu aprobación expresa. Si prefieres mantener tu plan original, haz clic en «Mantener plan actual / Cancelar».
                </p>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 px-3.5 py-2.5 text-right shrink-0">
                <p className="text-[11px] text-slate-500">Nueva tarifa propuesta</p>
                <p className="text-lg font-bold text-[#0B1528] tabular-nums">
                  USD ${ticket.price_adjustment_proposal.proposed_price_usd}.00
                </p>
                <p className="text-[11px] text-[#2563EB] font-semibold tabular-nums">
                  +${ticket.price_adjustment_proposal.difference_usd} USD vs. actual
                </p>
              </div>
            </div>

            {adjustmentError && (
              <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {adjustmentError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={isRespondingAdjustment || !onRespondPriceAdjustment}
                data-testid="reject-price-adjustment-btn"
                onClick={async () => {
                  if (!onRespondPriceAdjustment) return;
                  setIsRespondingAdjustment(true);
                  setAdjustmentError(null);
                  try {
                    const res = await onRespondPriceAdjustment(ticket.id, 'reject');
                    if (!res.ok) {
                      setAdjustmentError(res.error ?? 'No se pudo registrar tu decisión.');
                    } else {
                      setAdjustmentNotice(
                        `Mantuviste tu plan actual (${localizedServiceTier}) sin cambios de tarifa.`
                      );
                    }
                  } finally {
                    setIsRespondingAdjustment(false);
                  }
                }}
                className="min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition-colors cursor-pointer disabled:opacity-60"
              >
                Mantener plan actual / Cancelar
              </button>
              <button
                type="button"
                disabled={isRespondingAdjustment || !onRespondPriceAdjustment}
                data-testid="approve-price-adjustment-btn"
                onClick={async () => {
                  if (!onRespondPriceAdjustment) return;
                  setIsRespondingAdjustment(true);
                  setAdjustmentError(null);
                  try {
                    const res = await onRespondPriceAdjustment(ticket.id, 'approve');
                    if (!res.ok) {
                      setAdjustmentError(res.error ?? 'No se pudo autorizar el ajuste.');
                    } else {
                      setAdjustmentNotice(
                        `Autorizaste la actualización a ${getLocalizedTierFullLabel(
                          ticket.price_adjustment_proposal?.proposed_tier ?? ticket.service_tier,
                          language
                        )}. Tu especialista continuará con la reparación avanzada.`
                      );
                    }
                  } finally {
                    setIsRespondingAdjustment(false);
                  }
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#10B981] hover:bg-emerald-600 rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-60"
              >
                {isRespondingAdjustment ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                )}
                <span>Autorizar nueva tarifa</span>
              </button>
            </div>
          </section>
        )}

        {adjustmentNotice && (
          <div
            role="status"
            className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-950 font-medium"
          >
            {adjustmentNotice}
          </div>
        )}

        {/* Escenario 5: Informe Oficial de Diagnóstico de Hardware ($0 auto-void) */}
        {ticket.status === 'closed_hardware_fault' && (
          <section
            aria-labelledby="hardware-fault-report-heading"
            data-testid="hardware-diagnosis-report-card"
            className="rounded-2xl bg-white border-2 border-rose-300 shadow-md p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[11px] font-bold">
                    <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Fallo Físico de Hardware Confirmado</span>
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                    Cobro $0.00 USD · Pre-autorización anulada
                  </span>
                </div>
                <h2
                  id="hardware-fault-report-heading"
                  className="text-base sm:text-lg font-bold text-[#0B1528] pt-1"
                >
                  Informe Oficial de Diagnóstico de Hardware
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Detectamos una falla física que requiere reparación en taller local. Conforme a nuestra garantía, tu método de pago fue liberado íntegramente ($0). Presenta este informe en cualquier centro de servicio técnico.
                </p>
              </div>
              <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="download-hardware-report-btn"
                  onClick={handleDownloadHardwareReport}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0B1528] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Descargar informe (.txt)</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-[#0B1528] text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Imprimir para taller</span>
                </button>
              </div>
            </div>

            {ticket.hardware_diagnosis_report ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 space-y-1">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Componente afectado</p>
                  <p className="font-semibold text-[#0B1528]">
                    {ticket.hardware_diagnosis_report.component}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 space-y-1">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Diagnóstico técnico</p>
                  <p className="text-slate-700 leading-relaxed">
                    {ticket.hardware_diagnosis_report.diagnosis}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 space-y-1">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Recomendación de taller</p>
                  <p className="text-slate-700 leading-relaxed">
                    {ticket.hardware_diagnosis_report.workshop_recommendation}
                  </p>
                </div>
              </div>
            ) : ticket.resolution_notes ? (
              <pre className="whitespace-pre-wrap rounded-xl bg-[#F8FAFC] border border-slate-200 p-3.5 text-xs text-slate-800 font-sans leading-relaxed">
                {ticket.resolution_notes}
              </pre>
            ) : null}
          </section>
        )}

        {/* Voided / Refunded Confirmation Banner */}
        {(ticket.payment_status === 'voided' || ticket.status === 'refunded') &&
          ticket.status !== 'closed_hardware_fault' && (
          <div
            data-testid="voided-authorization-banner"
            className="rounded-xl bg-slate-100 border border-slate-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-800"
          >
            <div className="space-y-1">
              <p className="font-bold text-[#0B192C]">
                {ticket.dispatch_expired_at
                  ? 'Solicitud expirada sin especialista ($0 cobrado · Garantía Remote Support 365)'
                  : 'Retención anulada sin costo ($0 comisión · Garantía Remote Support 365)'}
              </p>
              <p className="text-slate-600">
                {ticket.dispatch_expired_at
                  ? 'No pudimos asignar un especialista compatible dentro de los 15 minutos iniciales. Tu retención fue liberada automáticamente sin costo.'
                  : 'Tu método de pago fue liberado íntegramente conforme a nuestra promesa «Si no te lo resolvemos, no pagas».'}
              </p>
              {retryDispatchError && (
                <p role="alert" className="text-red-700 font-medium pt-1">
                  {retryDispatchError}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {ticket.dispatch_expired_at && (
                <button
                  type="button"
                  data-testid="retry-dispatch-btn"
                  onClick={() => void handleRetryDispatch()}
                  disabled={isRetryingDispatch}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white font-semibold transition-colors cursor-pointer"
                >
                  {isRetryingDispatch ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Creando solicitud...</span>
                    </>
                  ) : (
                    <span>Reintentar solicitud</span>
                  )}
                </button>
              )}
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-white border border-slate-300 font-semibold text-slate-700">
                {getPaymentStatusLabel(ticket.payment_status)}
              </span>
            </div>
          </div>
        )}

        {clientEscalatedNotice && (
          <div
            role="status"
            className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900 font-medium"
          >
            {clientEscalatedNotice}
          </div>
        )}

        {/* Prominent Dual-Confirmation & 1-5 Star Rating Notification Card (ADR-06) */}
        {ticket.status === 'pending_client_confirmation' && (
          <section
            aria-labelledby="client-closure-confirm-heading"
            data-testid="client-closure-confirmation-card"
            className="rounded-2xl bg-white border-2 border-[#2563EB] shadow-md p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Acción requerida · Confirmar cierre</span>
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-blue-50 text-[#1D4ED8] text-[11px] font-semibold">
                    {ticket.payment_status === 'authorized'
                      ? 'Pago pre-autorizado retenido'
                      : 'Pendiente de confirmación final'}
                  </span>
                </div>
                <h2
                  id="client-closure-confirm-heading"
                  className="text-base sm:text-lg font-bold text-[#0B192C]"
                >
                  Tu especialista marcó la incidencia como resuelta
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Revisa el informe técnico y confirma si tu equipo quedó funcionando correctamente. Si no recibimos un reclamo en las próximas{' '}
                  <strong className="text-[#0B192C]">48 horas</strong>
                  {ticket.auto_capture_at
                    ? ` (hasta ${new Date(ticket.auto_capture_at).toLocaleString('es-EC', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })})`
                    : ''}
                  , el cobro pre-autorizado se capturará automáticamente.
                </p>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 px-3.5 py-2.5 text-right shrink-0">
                <p className="text-[11px] text-slate-500">Importe pre-autorizado</p>
                <p className="text-base font-bold text-[#0B192C] tabular-nums">
                  USD ${computedTotalUsd.toFixed(2)}
                </p>
              </div>
            </div>

            {ticket.resolution_notes && (
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Resumen del informe técnico de cierre
                </p>
                <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">
                  {ticket.resolution_notes}
                </p>
              </div>
            )}

            {/* Pregunta 2: Evaluación del especialista (1 a 5 estrellas) */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0B192C]">
                  Califica la atención de{' '}
                  <span className="text-[#2563EB]">
                    {formatPublicTechnicianShortName(ticket.assigned_technician_name)}
                  </span>{' '}
                  <span className="text-red-600">*</span>
                </p>
                <span className="text-xs font-semibold text-[#0B192C] tabular-nums">
                  {clientConfirmHover || clientConfirmRating > 0
                    ? `${clientConfirmHover || clientConfirmRating} / 5 · ${getClientRatingLabel(
                        clientConfirmHover || clientConfirmRating
                      )}`
                    : 'Selecciona de 1 a 5 estrellas'}
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label={`Calificar a ${formatPublicTechnicianShortName(
                  ticket.assigned_technician_name
                )} de 1 a 5 estrellas`}
                className="flex flex-wrap items-center gap-2"
              >
                {[1, 2, 3, 4, 5].map((starValue) => {
                  const active = (clientConfirmHover || clientConfirmRating) >= starValue;
                  const checked = clientConfirmRating === starValue;
                  return (
                    <button
                      key={starValue}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      aria-label={`${starValue} estrellas: ${getClientRatingLabel(starValue)}`}
                      data-testid={`client-confirm-star-${starValue}`}
                      onMouseEnter={() => setClientConfirmHover(starValue)}
                      onMouseLeave={() => setClientConfirmHover(0)}
                      onClick={() => {
                        setClientConfirmRating(starValue);
                        if (clientConfirmError) setClientConfirmError(null);
                      }}
                      className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        checked
                          ? 'bg-amber-50 border-amber-400 text-amber-900'
                          : active
                          ? 'bg-amber-50/60 border-amber-300 text-amber-800'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <Star
                        className={`w-4 h-4 ${
                          active ? 'fill-amber-400 text-amber-500' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="tabular-nums">{starValue}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pregunta 3: Comentario opcional */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="client-closure-feedback"
                  className="text-xs font-semibold text-[#0B192C]"
                >
                  Comentario sobre la atención (opcional)
                </label>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {clientConfirmFeedback.length}/300
                </span>
              </div>
              <textarea
                id="client-closure-feedback"
                rows={2}
                maxLength={300}
                value={clientConfirmFeedback}
                onChange={(e) => setClientConfirmFeedback(e.target.value.slice(0, 300))}
                placeholder="Cuéntanos cómo fue tu experiencia o detalla si necesitas una revisión adicional..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-[#0B192C] placeholder:text-slate-500 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            {clientConfirmError && (
              <p role="alert" className="text-xs font-semibold text-red-700">
                {clientConfirmError}
              </p>
            )}

            {/* Pregunta 1: Confirmación de resolución o solicitud de revisión */}
            <div
              data-testid="closure-decision-actions"
              className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch"
            >
              <div className="relative">
                <button
                  type="button"
                  data-testid="confirm-resolution-capture-btn"
                  disabled={isSubmittingClientConfirm}
                  onClick={async () => {
                    if (clientConfirmRating < 1 || clientConfirmRating > 5) {
                      setClientConfirmError(
                        'Selecciona una calificación de 1 a 5 estrellas antes de confirmar la resolución.'
                      );
                      return;
                    }
                    setClientConfirmError(null);
                    setIsSubmittingClientConfirm(true);
                    setIsExpandingSuccess(true);
                    try {
                      await new Promise((r) => setTimeout(r, 800));
                      const ok = await onConfirmClientResolution?.(
                        ticket.id,
                        clientConfirmRating,
                        clientConfirmFeedback.trim()
                      );
                      if (ok === false) {
                        setClientConfirmError(
                          'No se pudo completar la confirmación. Inténtalo nuevamente.'
                        );
                      }
                    } finally {
                      setIsExpandingSuccess(false);
                      setIsSubmittingClientConfirm(false);
                    }
                  }}
                  className={getClosureActionButtonClasses('confirm')}
                >
                  {isSubmittingClientConfirm ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>Sí, mi incidencia quedó resuelta</span>
                </button>

                <AnimatePresence>
                  {isExpandingSuccess && (
                    <motion.div
                      initial={{ scale: 0.1, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 1.15, opacity: 0 }}
                      transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                      className="absolute inset-0 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-md z-20"
                    >
                      <motion.div
                        initial={{ scale: 0, rotate: -30 }}
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{ delay: 0.08, type: 'spring', stiffness: 400, damping: 18 }}
                        className="flex items-center gap-2 text-xs sm:text-sm font-bold"
                      >
                        <Check className="w-5 h-5 stroke-[3]" />
                        <span>¡Resuelto con éxito!</span>
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <button
                type="button"
                data-testid="report-problem-persists-btn"
                disabled={isSubmittingClientConfirm}
                onClick={async () => {
                  setClientConfirmError(null);
                  setIsSubmittingClientConfirm(true);
                  try {
                    const ok = await onReportProblemPersists?.(
                      ticket.id,
                      clientConfirmFeedback.trim()
                    );
                    if (ok !== false) {
                      setClientEscalatedNotice(
                        'Auto-captura detenida. Tu caso volvió a «En curso» y fue escalado al equipo de supervisión sin cobro hasta resolverlo.'
                      );
                    }
                  } finally {
                    setIsSubmittingClientConfirm(false);
                  }
                }}
                className={getClosureActionButtonClasses('persist')}
              >
                <span>No, el problema persiste (Solicitar revisión)</span>
              </button>
            </div>
          </section>
        )}

        {/* Sticky Active Session Bar (Technician + Elapsed Time + Red Cut Access Button) */}
        {isSessionActiveBarVisible && (
          <div
            data-testid="active-session-sticky-bar"
            className="sticky top-16 z-30 rounded-xl bg-[#0B1528] text-white border border-slate-700/90 shadow-lg px-4 py-3 space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-white">
                  <span
                    className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {ticket.status === 'in_progress'
                      ? 'Sesión remota activa'
                      : 'Conexión lista'}
                  </span>
                </span>
                <span className="text-slate-300">
                  Técnico:{' '}
                  <strong className="text-white">
                    {ticket.assigned_technician_name ?? 'Especialista asignado'}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-200 tabular-nums font-semibold">
                  <Clock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span data-testid="active-session-elapsed-time">{elapsedLabel}</span>
                </span>
              </div>

              <button
                type="button"
                data-testid="cut-access-button"
                aria-expanded={disconnectPanelOpen}
                onClick={() => setDisconnectPanelOpen((prev) => !prev)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <OctagonX className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Cortar acceso</span>
              </button>
            </div>

            {disconnectPanelOpen && (
              <div
                data-testid="disconnect-access-panel"
                className="rounded-lg bg-red-950/60 border border-red-400/40 p-3.5 text-xs text-red-50 space-y-2.5"
              >
                <p className="font-semibold text-white">
                  Cómo cortar el acceso remoto de inmediato en tu equipo:
                </p>
                <p className="text-red-100 leading-relaxed">
                  1) Haz clic en <strong>Desconectar</strong> dentro de la ventana de RustDesk o cierra completamente la aplicación RustDesk en tu equipo. Esto revoca el acceso al instante.
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isSendingDisconnectAlert || disconnectAlertSent}
                    onClick={() => void handleRequestCutAccessAlert()}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:bg-red-900/70 text-white font-semibold transition-colors"
                  >
                    <OctagonX className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {disconnectAlertSent
                        ? 'Aviso de corte enviado al técnico'
                        : isSendingDisconnectAlert
                        ? 'Enviando aviso...'
                        : 'Notificar corte al técnico en el chat'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisconnectPanelOpen(false)}
                    className="min-h-[44px] px-3 py-2 text-xs font-semibold text-red-100 hover:text-white underline"
                  >
                    Cerrar aviso
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3-Step Visual Onboarding Progress Stepper (Interactive) */}
        {ticket.status !== 'resolved' && (
          <ol
            aria-label="Progreso de conexión"
            data-testid="room-progress-stepper"
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white border border-slate-200 rounded-xl p-3 text-xs"
          >
            {(
              [
                {
                  key: 'pay' as const,
                  num: 1,
                  label: isMonthlyPlan ? 'Confirmar pago' : 'Pre-autorizar pago',
                  done: isStep1Done,
                  locked: false,
                },
                {
                  key: 'download' as const,
                  num: 2,
                  label: 'Descargar RustDesk',
                  done: isStep2Done,
                  locked: isStep2Locked,
                },
                {
                  key: 'link' as const,
                  num: 3,
                  label: 'Vincular ID',
                  done: isStep3Done,
                  locked: isStep3Locked,
                },
              ]
            ).map((step) => {
              const isCurrent = !step.done && currentActiveStep === step.key;
              return (
                <li key={step.key} className="min-w-0">
                  <button
                    type="button"
                    disabled={step.locked}
                    onClick={() => handleSelectStep(step.key)}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg border transition-colors text-left ${
                      step.done
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900 cursor-pointer'
                        : isCurrent
                        ? 'bg-blue-50/80 border-blue-300 text-[#0B192C] cursor-pointer'
                        : step.locked
                        ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed opacity-80'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                          step.done
                            ? 'bg-emerald-600 text-white'
                            : isCurrent
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {step.done ? '✓' : step.num}
                      </span>
                      <span className="font-semibold truncate">{step.label}</span>
                    </div>
                    {step.locked && (
                      <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        )}

        {/* Ticket Header & Explicit Organization / Technician Traceability */}
        <div className="scroll-mt-24 bg-[#0B192C] text-white rounded-xl p-6 sm:p-8 border border-slate-800 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <p className="text-xs font-medium text-[#10B981]">
                Sala de Conexión Cifrada del Cliente
              </p>
              <h1
                id="connection-room-heading"
                className="text-2xl sm:text-3xl font-bold tracking-tight mt-1"
              >
                Ticket{' '}
                <span className="font-mono tabular-nums" data-testid="generated-ticket-id">
                  {ticket.ticket_code}
                </span>
              </h1>
              <p className="text-sm text-slate-300 mt-2">
                {ticket.client_name} · {ticket.client_email} · {ticket.os_type} ·{' '}
                {localizedServiceTier}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <div className="bg-[#0F172A] border border-slate-700 rounded-lg px-5 py-3">
                <p className="text-xs text-slate-300">
                  Tarifa vigente
                </p>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <p className="font-display tabular-nums text-xl font-bold text-[#10B981]">
                    ${tierPrice} USD
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Explicit Traceability Bar: Organization + Assigned Technician */}
          <div
            data-testid="session-traceability-card"
            className="pt-5 border-t border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-4 flex items-start gap-3">
              <Building2
                className="w-5 h-5 text-[#2563EB] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <p className="text-[11px] text-slate-300">Organización responsable</p>
                <p className="text-sm font-semibold text-white mt-0.5">
                  {ticket.organization_name}
                </p>
                <p className="text-xs text-slate-300 mt-0.5">
                  Se registran eventos técnicos seleccionados de esta operación.
                </p>
              </div>
            </div>

            <div className="bg-[#0F172A] border border-slate-800 rounded-lg p-4 flex items-start gap-3">
              <UserCheck
                className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <p className="text-[11px] text-slate-300">Especialista asignado al equipo</p>
                <p className="text-sm font-semibold text-white">
                  {ticket.assigned_technician_name ??
                    (ticket.dispatch_expired_at
                      ? 'Solicitud expirada sin cobertura'
                      : 'Buscando especialista disponible...')}
                </p>
                {!ticket.assigned_technician_name && !ticket.dispatch_expired_at && (
                  <p
                    data-testid="dispatch-estimated-wait"
                    className="text-xs text-slate-300 inline-flex items-center gap-1.5"
                  >
                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span>
                      Espera estimada:{' '}
                      {estimatedWaitMinutes !== null
                        ? `~${estimatedWaitMinutes} min`
                        : 'Sin datos aún'}
                    </span>
                  </p>
                )}
                {ticket.assigned_technician_name && (
                  <div
                    data-testid="assigned-technician-trust-signals"
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs text-slate-200"
                  >
                    {ticket.assigned_technician_verified !== false && (
                      <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Identidad verificada</span>
                      </span>
                    )}
                    {typeof ticket.assigned_technician_sessions_count === 'number' && (
                      <span className="inline-flex items-center gap-1 tabular-nums text-slate-200">
                        <CheckCircle2 className="w-3.5 h-3.5 text-blue-300 shrink-0" aria-hidden="true" />
                        <span>
                          {ticket.assigned_technician_sessions_count > 0
                            ? `${ticket.assigned_technician_sessions_count} sesiones completadas`
                            : 'En período supervisado inicial'}
                        </span>
                      </span>
                    )}
                    {typeof ticket.assigned_technician_rating === 'number' &&
                      ticket.assigned_technician_rating > 0 && (
                        <span className="inline-flex items-center gap-1 tabular-nums text-amber-300 font-medium">
                          <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300 shrink-0" aria-hidden="true" />
                          <span>Calificación {ticket.assigned_technician_rating.toFixed(1)}/5</span>
                        </span>
                      )}
                  </div>
                )}
                <p className="text-xs text-slate-300">
                  {ticket.assigned_technician_name
                    ? `${ticket.assigned_technician_specialty ?? 'Especialista Verificado'} · Nunca te pediremos contraseñas bancarias ni códigos 2FA. Cierra o desconecta RustDesk para cortar el acceso al instante.`
                    : 'El primer especialista verificado disponible atenderá tu solicitud en cuanto esté disponible.'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* ORDERED CLOSURE FLOW: 1) Resumen de lo hecho -> 2) Comprobante -> 3) Evaluación -> 4) Referido */}
        {ticket.status === 'resolved' && (
          <div data-testid="client-closure-flow" className="space-y-6">
            {/* 1. Resumen de lo hecho */}
            <div
              data-testid="client-resolved-banner"
              className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-950 font-bold text-base">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" aria-hidden="true" />
                  <span>1. Resumen de lo realizado · Sesión finalizada</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center px-2 py-0.5 rounded bg-white border border-emerald-300 text-[11px] font-semibold text-emerald-800">
                    ✦ Generado por IA
                  </span>
                  {ticket.human_reviewed_at && ticket.human_reviewed_by && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-white border border-emerald-300 text-[11px] font-semibold text-emerald-900">
                      Revisado por {ticket.human_reviewed_by}
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs sm:text-sm text-emerald-950 whitespace-pre-line leading-relaxed pt-1">
                {ticket.resolution_notes ||
                  'El soporte remoto concluyó y la sesión fue cerrada correctamente.'}
              </p>
            </div>

            {/* 2. Comprobante */}
            <div
              data-testid="client-closure-receipt"
              className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-lg bg-slate-100 text-[#0B192C] flex items-center justify-center shrink-0">
                    <Receipt className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-[#0B192C]">
                      2. Comprobante del servicio
                    </h2>
                    <p className="text-xs text-slate-600">
                      Respaldo del ticket{' '}
                      <span className="font-mono font-semibold text-[#0B192C]">
                        {ticket.ticket_code}
                      </span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B192C] bg-[#F8FAFC] hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Printer className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                  <span>Imprimir / Guardar comprobante</span>
                </button>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <dt className="text-slate-500">Ticket</dt>
                  <dd className="font-mono font-semibold text-[#0B192C] mt-0.5">
                    {ticket.ticket_code}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Servicio contratado</dt>
                  <dd className="font-semibold text-[#0B192C] mt-0.5">
                    {localizedServiceTier}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Estado de pago</dt>
                  <dd className="font-semibold text-emerald-700 mt-0.5 tabular-nums">
                    {getPaymentStatusLabel(ticket.payment_status)} · USD $
                    {displayedPaidUsd.toFixed(2)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Fecha de cierre</dt>
                  <dd className="font-semibold text-[#0B192C] mt-0.5 tabular-nums">
                    {new Date(ticket.resolved_at ?? ticket.created_at).toLocaleDateString(
                      'es-ES',
                      { year: 'numeric', month: 'short', day: 'numeric' }
                    )}
                  </dd>
                </div>
              </dl>
            </div>

            {/* 3. Calificación y garantía */}
            <ResolutionFeedbackCard ticket={ticket} />

            {/* 4. Referido (después del resumen y comprobante) */}
            <div
              data-testid="client-closure-referral"
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-emerald-700">
                    Comparte Remote Support 365
                  </p>
                  <span className="font-mono text-[11px] text-slate-600">
                    ?ref={ticket.ticket_code}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Si el soporte te resultó útil, comparte este enlace con un colega o familiar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleShareReferral()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B192C] bg-[#F8FAFC] hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {referralCopied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                    <span>Enlace de invitación copiado</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    <span>Compartir enlace de soporte</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* AI Pre-Diagnosis Transparency Card */}
        {fullAiDiagnosisText && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0B192C]">
                Pre-diagnóstico técnico adjunto al ticket
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#1D4ED8]">
                  ✦ Generado por IA
                </span>
                {ticket.human_reviewed_at && ticket.human_reviewed_by && (
                  <span
                    data-testid="human-reviewed-badge"
                    className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800"
                  >
                    Revisado por {ticket.human_reviewed_by}
                  </span>
                )}
              </div>
            </div>
            <p
              data-testid="ai-pre-diagnosis-full-text"
              className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words"
            >
              {fullAiDiagnosisText}
            </p>
          </div>
        )}

        {/* Main Workspace: Left (Single Active Step Accordion: Pagar -> Descargar -> Vincular) & Right (Live Chat + Privacy) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {ticket.status !== 'resolved' && (
            <div className="lg:col-span-7 space-y-4 min-w-0">
              {/* STEP 1: PAGAR */}
              <div
                data-testid="room-step-pay"
                className={`bg-white border rounded-xl overflow-hidden transition-colors ${
                  expandedStep === 'pay'
                    ? 'border-[#2563EB] shadow-sm'
                    : 'border-slate-200'
                }`}
              >
                <button
                  type="button"
                  aria-expanded={expandedStep === 'pay'}
                  onClick={() => handleSelectStep('pay')}
                  className="w-full min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                        isStep1Done
                          ? 'bg-emerald-600 text-white'
                          : currentActiveStep === 'pay'
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {isStep1Done ? '✓' : '1'}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0B192C] break-words">
                        Paso 1 · {isMonthlyPlan ? 'Confirmar pago' : 'Pre-autorizar pago'}
                      </p>
                      <p className="text-xs text-slate-600 break-words tabular-nums">
                        {ticket.payment_status === 'paid'
                          ? `Pagado y capturado · USD $${displayedPaidUsd.toFixed(2)}`
                          : ticket.payment_status === 'authorized'
                          ? `Pre-autorizado · Retenido hasta confirmar cierre (USD $${displayedPaidUsd.toFixed(2)})`
                          : ticket.payment_status === 'voided'
                          ? 'Retención anulada ($0 cobrado)'
                          : `Pendiente · USD $${computedTotalUsd.toFixed(2)} (${localizedServiceTier})`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        isStep1Done
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : ticket.payment_status === 'voided' || ticket.payment_status === 'refunded'
                          ? 'bg-slate-100 text-slate-600 border border-slate-200'
                          : currentActiveStep === 'pay'
                          ? 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {isStep1Done
                        ? 'Completado'
                        : ticket.payment_status === 'voided' || ticket.payment_status === 'refunded'
                        ? 'Anulado'
                        : currentActiveStep === 'pay'
                        ? 'Activo'
                        : 'Siguiente'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 transition-transform ${
                        expandedStep === 'pay' ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {expandedStep === 'pay' && (
                  <div className="px-5 pb-6 pt-2 border-t border-slate-100 space-y-5">
                    {ticket.payment_status === 'pending' ? (
                      <div
                        data-testid="professional-checkout-module"
                        className="space-y-5"
                      >
                        <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 space-y-3">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#0B192C]">
                              {localizedServiceTier} ({formatCategoryForOs(ticket.category, ticket.os_type)})
                            </span>
                            <span className="font-bold text-emerald-700 tabular-nums text-base text-right">
                              {formatPrice(computedTotalUsd, {
                                forceDecimals: true,
                                suffix: isMonthlyPlan ? '/mes' : '',
                              }).primary}
                              {formatPrice(computedTotalUsd, {
                                forceDecimals: true,
                                suffix: isMonthlyPlan ? '/mes' : '',
                              }).usdReference && (
                                <span className="block text-[11px] font-mono font-normal text-slate-500">
                                  Cobro oficial: USD ${computedTotalUsd.toFixed(2)}
                                  {isMonthlyPlan ? '/mes' : ''}
                                </span>
                              )}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            Garantía de pre-autorización: solo se captura tras confirmar la solución; si el problema técnico no puede resolverse en sesión, liberamos la retención a $0 USD conforme a nuestra{' '}
                            <button
                              type="button"
                              onClick={() => onOpenLegalDoc?.('refunds')}
                              className="font-semibold text-[#2563EB] hover:underline"
                            >
                              Política de Garantía y Reembolsos
                            </button>
                            .
                          </p>
                          {ticket.billing_mode === 'pyme_monthly' && (
                            <p className="text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 leading-relaxed">
                              Plan mensual recurrente. Para gestionar renovación o cancelación, contacta a soporte antes del siguiente ciclo.
                            </p>
                          )}
                        </div>

                        {pendingExternalCheckout ? (
                          <div
                            data-testid="external-checkout-waiting-panel"
                            className="rounded-xl border border-blue-200 bg-blue-50/70 p-5 space-y-4"
                          >
                            <div className="space-y-1">
                              <p className="text-xs font-semibold text-[#1D4ED8]">
                                Pasarela Segura Lista ({pendingExternalCheckout.methodLabel})
                              </p>
                              <h3 className="text-base font-bold text-[#0B192C]">
                                Abre la pasarela cifrada y luego confirma tu pago aquí
                              </h3>
                              <p className="text-xs text-slate-700 leading-relaxed">
                                Abre el checkout seguro en una nueva pestaña. Al completar el pago, pulsa el botón de verificación.
                              </p>
                            </div>

                            {paymentError && (
                              <p role="alert" className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                                {paymentError}
                              </p>
                            )}

                            <div className="space-y-2.5">
                              <a
                                href={pendingExternalCheckout.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors shadow-xs"
                              >
                                <span>Abrir pasarela segura en nueva pestaña</span>
                                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                              </a>

                              <button
                                type="button"
                                disabled={isVerifyingExternal}
                                onClick={() => void handleVerifyPendingCheckout()}
                                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-700/70 rounded-lg transition-colors shadow-xs cursor-pointer"
                              >
                                {isVerifyingExternal ? (
                                  <>
                                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                    <span>Verificando pago...</span>
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                                    <span>Ya completé el pago · Verificar ahora</span>
                                  </>
                                )}
                              </button>

                              <div className="flex justify-end pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPendingExternalCheckout(null);
                                    setPaymentError(null);
                                  }}
                                  className="min-h-[44px] text-xs font-medium text-slate-600 hover:text-[#0B192C] underline"
                                >
                                  Elegir otro método
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-4">
                            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B192C]">
                                  <CreditCard className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                                  <span>Tarjeta débito / crédito vía Stripe (PCI-DSS)</span>
                                </span>
                                <CardNetworkBadges />
                              </div>

                              <p className="text-[11px] text-slate-600 leading-relaxed">
                                Ingresas tu tarjeta directamente en la pasarela cifrada de Stripe sin almacenar datos bancarios en este sitio.
                              </p>

                              {paymentError && (
                                <p role="alert" className="text-xs font-medium text-red-700">
                                  {paymentError}
                                </p>
                              )}

                              <button
                                type="button"
                                disabled={isProcessingPayment}
                                onClick={() => void handleExecutePayment('stripe', true)}
                                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-400 rounded-lg transition-colors whitespace-nowrap shadow-sm cursor-pointer disabled:cursor-not-allowed"
                              >
                                {processingMethod === 'card' || processingMethod === 'stripe' ? (
                                  <>
                                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                    <span>Abriendo pasarela segura...</span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="w-4 h-4" aria-hidden="true" />
                                    <span>
                                      {formatPrice(computedTotalUsd, { forceDecimals: true }).isConverted
                                        ? `Pagar con tarjeta / Stripe · ${formatPrice(computedTotalUsd, { forceDecimals: true }).compact} ($${computedTotalUsd.toFixed(2)} USD)`
                                        : `Pagar con tarjeta / Stripe · $${computedTotalUsd.toFixed(2)} USD`}
                                    </span>
                                  </>
                                )}
                              </button>
                            </div>

                            <div className="relative flex py-1 items-center">
                              <div className="flex-grow border-t border-slate-200" />
                              <span className="flex-shrink mx-3.5 text-slate-600 text-[11px] font-medium">
                                o paga rápido con billetera digital
                              </span>
                              <div className="flex-grow border-t border-slate-200" />
                            </div>

                            <div className={`grid gap-2.5 ${!isMonthlyPlan ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                              <button
                                type="button"
                                disabled={isProcessingPayment}
                                onClick={() => void handleExecutePayment('google_pay')}
                                aria-label={`Pagar $${computedTotalUsd.toFixed(2)} USD con Google Pay`}
                                className="w-full min-h-[44px] bg-black hover:bg-neutral-900 text-white font-medium rounded-lg flex items-center justify-center gap-2 transition-all shadow-xs disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
                              >
                                {processingMethod === 'google_pay' ? (
                                  <>
                                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                    <span className="text-xs font-semibold">Conectando...</span>
                                  </>
                                ) : (
                                  <GooglePayLogo variant="dark" />
                                )}
                              </button>

                              {!isMonthlyPlan && (
                                <button
                                  type="button"
                                  disabled={isProcessingPayment}
                                  onClick={() => void handleExecutePayment('paypal')}
                                  aria-label={`Pagar $${computedTotalUsd.toFixed(2)} USD con PayPal`}
                                  className="w-full min-h-[44px] bg-[#FFC439] hover:bg-[#F5BA2E] text-[#003087] font-bold rounded-lg flex items-center justify-center gap-2 transition-all shadow-xs disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  {processingMethod === 'paypal' ? (
                                    <>
                                      <Loader2 className="w-4 h-4 animate-spin text-[#003087]" aria-hidden="true" />
                                      <span className="text-xs font-bold">Abriendo PayPal...</span>
                                    </>
                                  ) : (
                                    <PayPalLogo />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : ticket.payment_status === 'voided' ||
                      ticket.payment_status === 'refunded' ? (
                      <div
                        data-testid="payment-voided-step-banner"
                        className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-[#0B192C]">
                            Retención liberada sin cargo · {localizedServiceTier}
                          </p>
                          <p className="text-xs text-slate-600">
                            Esta solicitud no generó cobro alguno ($0.00 USD). Puedes iniciar una
                            nueva solicitud cuando lo necesites.
                          </p>
                        </div>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-white border border-slate-300 tabular-nums text-xs font-semibold text-slate-700 shrink-0 self-start sm:self-center">
                          ANULADO · USD $0.00
                        </span>
                      </div>
                    ) : (
                      <div
                        data-testid="payment-confirmed-banner"
                        className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3">
                          <CheckCircle2
                            className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <div>
                            <p className="text-sm font-semibold text-emerald-950">
                              Pago confirmado y verificado · {localizedServiceTier}
                            </p>
                            <p className="text-xs text-emerald-800 mt-0.5">
                              {paymentSuccessNotice ??
                                'Tu ticket está habilitado para atención prioritaria.'}
                            </p>
                          </div>
                        </div>
                        <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-white border border-emerald-300 tabular-nums text-xs font-semibold text-emerald-800 shrink-0 self-start sm:self-center">
                          PAGADO · USD ${displayedPaidUsd.toFixed(2)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* STEP 2: DESCARGAR */}
              <div
                data-testid="room-step-download"
                className={`bg-white border rounded-xl overflow-hidden transition-colors ${
                  !isStep2Locked && expandedStep === 'download'
                    ? 'border-[#2563EB] shadow-sm'
                    : 'border-slate-200'
                } ${isStep2Locked ? 'opacity-80' : ''}`}
              >
                <button
                  type="button"
                  disabled={isStep2Locked}
                  aria-expanded={!isStep2Locked && expandedStep === 'download'}
                  onClick={() => handleSelectStep('download')}
                  className={`w-full min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors ${
                    isStep2Locked
                      ? 'bg-slate-50/70 cursor-not-allowed'
                      : 'hover:bg-slate-50/70 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                        isStep2Done
                          ? 'bg-emerald-600 text-white'
                          : !isStep2Locked && currentActiveStep === 'download'
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {isStep2Done ? '✓' : '2'}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0B192C] break-words">
                        Paso 2 · Descargar agente RustDesk ({ticket.os_type})
                      </p>
                      <p className="text-xs text-slate-600 break-words">
                        {isStep2Locked
                          ? 'Se desbloquea automáticamente al completar el Paso 1 (pre-autorización)'
                          : isStep2Done
                          ? alreadyHasRustDesk && !ticket.agent_downloaded
                            ? 'RustDesk listo en tu equipo'
                            : ticket.agent_type === 'installed'
                            ? 'Agente Instalado descargado'
                            : 'Agente Temporal descargado'
                          : 'Descarga directa sin configurar servidores'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        isStep2Done
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : !isStep2Locked && currentActiveStep === 'download'
                          ? 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {isStep2Locked && (
                        <Lock className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>
                        {isStep2Done
                          ? 'Completado'
                          : !isStep2Locked && currentActiveStep === 'download'
                          ? 'Activo'
                          : 'Siguiente'}
                      </span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 transition-transform ${
                        !isStep2Locked && expandedStep === 'download' ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {!isStep2Locked && expandedStep === 'download' && (
                  <div className="px-5 pb-6 pt-3 border-t border-slate-100 space-y-4">
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      Para incidencias puntuales usa el <strong>Agente Temporal</strong> sin instalación. Si cuentas con un plan mensual Pyme, usa el <strong>Agente Instalado</strong>.
                    </p>

                    {!isMonthlyPlan ? (
                      <>
                        <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <p className="text-xs font-semibold text-emerald-700">
                              Recomendado para tu ticket · Sin instalación
                            </p>
                            <p className="font-mono text-sm font-semibold text-[#0B192C] break-words">
                              {tempAgentMeta.fileName}
                            </p>
                            <p className="text-xs text-slate-600">{tempAgentMeta.sizeLabel}</p>
                            <p className="text-xs text-slate-600">{tempAgentMeta.shaHint}</p>
                          </div>

                          <a
                            href={tempInstallerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void onMarkAgentDownloaded(ticket.id, 'temporary')}
                            className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg transition-colors text-center sm:whitespace-nowrap shrink-0 max-w-full ${
                              ticket.agent_downloaded && ticket.agent_type === 'temporary'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                                : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                            }`}
                          >
                            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span className="break-words">
                              Descargar {tempAgentMeta.fileName}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
                          </a>
                        </div>

                        <details className="rounded-xl bg-white border border-slate-200 p-3.5 text-xs">
                          <summary className="cursor-pointer font-semibold text-slate-600 hover:text-[#0B192C]">
                            ¿Prefieres el Agente Instalado (Plan Mensual Pyme)?
                          </summary>
                          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-0.5 min-w-0">
                              <p className="font-mono font-semibold text-[#0B192C] break-words">
                                {installedAgentMeta.fileName}
                              </p>
                              <p className="text-slate-600">{installedAgentMeta.sizeLabel}</p>
                            </div>
                            <a
                              href={installedInstallerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => void onMarkAgentDownloaded(ticket.id, 'installed')}
                              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2 font-semibold rounded-lg bg-white text-[#0B192C] border border-slate-300 hover:bg-slate-50 transition-colors shrink-0"
                            >
                              <HardDriveDownload className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>Descargar Agente Instalado</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                            </a>
                          </div>
                        </details>
                      </>
                    ) : (
                      <>
                        <div className="p-4 rounded-xl bg-[#F8FAFC] border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <p className="text-xs font-semibold text-emerald-700">
                              Recomendado para Plan Mensual Pyme · Acceso Desatendido
                            </p>
                            <p className="font-mono text-sm font-semibold text-[#0B192C] break-words">
                              {installedAgentMeta.fileName}
                            </p>
                            <p className="text-xs text-slate-600">{installedAgentMeta.sizeLabel}</p>
                            <p className="text-xs text-slate-500">{installedAgentMeta.shaHint}</p>
                          </div>

                          <a
                            href={installedInstallerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void onMarkAgentDownloaded(ticket.id, 'installed')}
                            className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg transition-colors text-center sm:whitespace-nowrap shrink-0 max-w-full ${
                              ticket.agent_downloaded && ticket.agent_type === 'installed'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                                : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                            }`}
                          >
                            <HardDriveDownload className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span className="break-words">
                              Descargar {installedAgentMeta.fileName}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
                          </a>
                        </div>

                        <details className="rounded-xl bg-white border border-slate-200 p-3.5 text-xs">
                          <summary className="cursor-pointer font-semibold text-slate-600 hover:text-[#0B192C]">
                            ¿Prefieres usar el Agente Temporal sin instalación?
                          </summary>
                          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-0.5 min-w-0">
                              <p className="font-mono font-semibold text-[#0B192C] break-words">
                                {tempAgentMeta.fileName}
                              </p>
                              <p className="text-slate-600">{tempAgentMeta.sizeLabel}</p>
                            </div>
                            <a
                              href={tempInstallerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => void onMarkAgentDownloaded(ticket.id, 'temporary')}
                              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2 font-semibold rounded-lg bg-white text-[#0B192C] border border-slate-300 hover:bg-slate-50 transition-colors shrink-0"
                            >
                              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>Descargar Agente Temporal</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                            </a>
                          </div>
                        </details>
                      </>
                    )}

                    <div
                      data-testid="rustdesk-relay-instructions"
                      className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#0B192C]">
                        <ShieldCheck className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                        <span>Conexión Directa sin Configuración Adicional</span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Solo abre el programa descargado, copia tu ID de 9 dígitos y pégalo en el Paso 3.
                      </p>
                    </div>

                    {/* Escenarios 7 y 8: Guía SmartScreen + Plan B sin instalación */}
                    <details
                      data-testid="rustdesk-plan-b-details"
                      className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700"
                    >
                      <summary className="cursor-pointer font-semibold text-[#0B1528] select-none flex items-center justify-between gap-2">
                        <span>¿RustDesk no descarga o lo bloquea tu antivirus?</span>
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                      </summary>
                      <div className="mt-3 pt-3 border-t border-slate-200 space-y-3">
                        <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 p-3 space-y-1.5">
                          <p className="font-bold text-[#0B1528]">
                            Solución rápida en 2 pasos (Windows SmartScreen / Antivirus):
                          </p>
                          <ol className="list-decimal pl-4 space-y-1 text-slate-600 leading-relaxed">
                            <li>
                              Si aparece la pantalla azul <em>«Windows protegió su PC»</em>, haz clic en{' '}
                              <strong className="text-[#0B1528]">«Más información»</strong>.
                            </li>
                            <li>
                              Luego selecciona{' '}
                              <strong className="text-[#0B1528]">«Ejecutar de todas formas»</strong>. RustDesk es software libre auditado y no modifica tu sistema sin tu permiso.
                            </li>
                          </ol>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] text-slate-600">
                            ¿Usas un equipo corporativo bloqueado o prefieres no descargar nada?
                          </p>
                          <button
                            type="button"
                            data-testid="toggle-plan-b-btn"
                            onClick={() => setShowPlanBPanel((prev) => !prev)}
                            className="px-3 py-1.5 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-[#BFDBFE] text-[#1D4ED8] font-semibold transition-colors cursor-pointer"
                          >
                            {showPlanBPanel
                              ? 'Ocultar Plan B sin instalación'
                              : 'Activar Plan B sin instalación'}
                          </button>
                        </div>

                        {showPlanBPanel && (
                          <div
                            data-testid="plan-b-native-tools"
                            className="rounded-xl bg-[#0B1528] text-white p-4 space-y-2.5"
                          >
                            <p className="text-xs font-bold text-emerald-400">
                              Plan B nativo (0 descargas · Herramienta integrada de tu sistema)
                            </p>
                            {ticket.os_type === 'Mac' ? (
                              <div className="space-y-1 text-xs text-slate-200 leading-relaxed">
                                <p>
                                  <strong className="text-white">macOS · Compartir Pantalla nativo:</strong>{' '}
                                  Abre <em>Ajustes del Sistema → General → Compartir → Gestión Remota / Compartir Pantalla</em> o solicita por el chat de la derecha el enlace de sesión asistida sin instalación.
                                </p>
                              </div>
                            ) : (
                              <div className="space-y-1 text-xs text-slate-200 leading-relaxed">
                                <p>
                                  <strong className="text-white">Windows · Asistencia Rápida integrada:</strong>{' '}
                                  Presiona al mismo tiempo{' '}
                                  <kbd className="px-1.5 py-0.5 rounded bg-white/15 font-mono text-white">
                                    Ctrl + Win + Q
                                  </kbd>{' '}
                                  (o busca <em>«Asistencia rápida»</em> en el menú Inicio) y solicita a tu especialista el código de 6 dígitos en el chat en vivo.
                                </p>
                              </div>
                            )}
                            <p className="text-[11px] text-slate-300">
                              Escríbenos «Quiero usar Plan B» en el chat en vivo y te enviaremos el código de acceso nativo en segundos.
                            </p>
                          </div>
                        )}
                      </div>
                    </details>

                    <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <p className="text-xs text-slate-600">
                        ¿Ya tienes RustDesk descargado o instalado en este equipo?
                      </p>
                      <button
                        type="button"
                        data-testid="already-have-rustdesk-btn"
                        onClick={() => {
                          setAlreadyHasRustDesk(true);
                          void onMarkAgentDownloaded(
                            ticket.id,
                            ticket.agent_type || 'temporary'
                          );
                          setExpandedStep('link');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-[#2563EB] hover:text-white text-xs font-semibold text-[#1D4ED8] transition-colors shrink-0 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Ya tengo RustDesk · Ir al Paso 3</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 3: VINCULAR */}
              <div
                data-testid="room-step-link"
                className={`bg-white border rounded-xl overflow-hidden transition-colors ${
                  !isStep3Locked && expandedStep === 'link'
                    ? 'border-[#2563EB] shadow-sm'
                    : 'border-slate-200'
                } ${isStep3Locked ? 'opacity-80' : ''}`}
              >
                <button
                  type="button"
                  disabled={isStep3Locked}
                  aria-expanded={!isStep3Locked && expandedStep === 'link'}
                  onClick={() => handleSelectStep('link')}
                  className={`w-full min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors ${
                    isStep3Locked
                      ? 'bg-slate-50/70 cursor-not-allowed'
                      : 'hover:bg-slate-50/70 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                        isStep3Done
                          ? 'bg-emerald-600 text-white'
                          : !isStep3Locked && currentActiveStep === 'link'
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {isStep3Done ? '✓' : '3'}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0B192C] break-words">
                        Paso 3 · Vincular ID de RustDesk y autorizar acceso
                      </p>
                      <p className="text-xs text-slate-600 break-words">
                        {isStep3Locked ? (
                          'Se desbloquea al completar la pre-autorización del Paso 1'
                        ) : isStep3Done && ticket.rustdesk_id ? (
                          <>
                            ID vinculado:{' '}
                            <span className="font-mono font-semibold text-[#0B192C]">
                              {formatRustDeskId(ticket.rustdesk_id)}
                            </span>
                          </>
                        ) : (
                          'Ingresa tu ID de 9 dígitos y confirma el consentimiento'
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        isStep3Done
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : !isStep3Locked && currentActiveStep === 'link'
                          ? 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
                          : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                    >
                      {isStep3Locked && (
                        <Lock className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>
                        {isStep3Done
                          ? 'Completado'
                          : !isStep3Locked && currentActiveStep === 'link'
                          ? 'Activo'
                          : 'Siguiente'}
                      </span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 transition-transform ${
                        !isStep3Locked && expandedStep === 'link' ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {!isStep3Locked && expandedStep === 'link' && (
                  <div className="px-5 pb-6 pt-3 border-t border-slate-100 space-y-4">
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      Al abrir el agente verás un número de 9 dígitos bajo &ldquo;Su ID&rdquo;. Ingrésalo aquí para habilitar la conexión directa del especialista.
                    </p>

                    <form onSubmit={handleSaveRustDeskId} noValidate className="space-y-4">
                      <div>
                        <label
                          htmlFor="rustdesk-id-input"
                          className="block text-xs font-semibold text-[#0B192C] mb-1.5"
                        >
                          ID de RustDesk (9 dígitos)
                        </label>
                        <div className="relative">
                          <KeyRound
                            className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"
                            aria-hidden="true"
                          />
                          <input
                            id="rustdesk-id-input"
                            type="text"
                            inputMode="numeric"
                            value={rustdeskInput}
                            onChange={(e) => handleRustDeskInputChange(e.target.value)}
                            placeholder="Ej. 123 456 789"
                            className="w-full min-h-[48px] rounded-lg border border-slate-300 pl-10 pr-4 py-3 font-mono tabular-nums text-lg tracking-wider text-[#0B192C] placeholder:text-slate-500 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15"
                          />
                        </div>
                      </div>

                      <div className="p-4 rounded-lg bg-[#F8FAFC] border border-slate-200 space-y-2">
                        <div className="flex items-start gap-3">
                          <input
                            id="connection-remote-consent"
                            type="checkbox"
                            checked={consentChecked}
                            onChange={(e) => {
                              setConsentChecked(e.target.checked);
                              if (idError) setIdError(null);
                            }}
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB] cursor-pointer"
                          />
                          <span className="text-xs text-slate-700 leading-relaxed">
                            <label htmlFor="connection-remote-consent" className="cursor-pointer">
                              <strong>Consentimiento explícito de acceso remoto:</strong> Autorizo a{' '}
                              <span className="font-semibold text-[#0B192C]">
                                {ticket.organization_name}
                              </span>{' '}
                              y al especialista asignado a visualizar y operar mi equipo de forma supervisada. Puedo finalizar o revocar la sesión en cualquier momento. La sesión está protegida por nuestro{' '}
                            </label>
                            <button
                              type="button"
                              onClick={() => onOpenLegalDoc?.('nda')}
                              data-testid="connection-legal-nda-link"
                              className="font-semibold text-[#2563EB] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                            >
                              Acuerdo de Confidencialidad para Clientes (NDA)
                            </button>
                            .
                          </span>
                        </div>
                      </div>

                      {idError && (
                        <p role="alert" className="text-xs font-medium text-red-700">
                          {idError}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={isSavingRustDeskId}
                        className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
                      >
                        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                        <span>
                          {isSavingRustDeskId ? 'Vinculando...' : 'Vincular ID y Autorizar Acceso'}
                        </span>
                      </button>
                    </form>

                    {(ticket.rustdesk_id || idSavedNotice) && (
                      <div
                        data-testid="rustdesk-id-saved-banner"
                        className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-3"
                      >
                        <MonitorCheck
                          className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="text-xs text-emerald-950 space-y-1">
                          <p className="font-semibold">
                            ID RustDesk vinculado:{' '}
                            <span className="font-mono tabular-nums">
                              {formatRustDeskId(ticket.rustdesk_id)}
                            </span>
                          </p>
                          <p className="text-emerald-900/80">
                            Consentimiento registrado y enviado en tiempo real al Centro de Operaciones. Mantén el agente abierto para aceptar la conexión.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Right Column (or Full Width when resolved): Live Synchronized Chat + Privacy */}
          <div className={`${ticket.status === 'resolved' ? 'lg:col-span-12' : 'lg:col-span-5'} space-y-5`}>
            <TicketChatPanel
              ticketId={ticket.id}
              ticketCode={ticket.ticket_code}
              messages={messages}
              currentRole="client"
              senderLabel={ticket.client_name}
              clientSessionToken={ticket.client_session_token}
              disabled={ticket.status === 'resolved'}
              onSendMessage={(text) => onSendClientMessage(ticket.id, text)}
            />

            {/* GDPR / LOPDP Data Portability, Erasure & 1-Click Cancellation */}
            <details
              data-testid="room-privacy-controls"
              className="bg-white border border-slate-200 rounded-xl p-4"
            >
              <summary className="cursor-pointer list-none flex items-center justify-between gap-2 text-xs font-bold text-[#0B192C]">
                <span>Privacidad y control de datos (GDPR / LOPDP)</span>
                <span className="text-[11px] font-medium text-[#2563EB]">Ver opciones</span>
              </summary>

              <div className="mt-3.5 pt-3.5 border-t border-slate-100 space-y-3.5">
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenLegalDoc?.('nda')}
                    className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                  >
                    Leer Confidencialidad (NDA)
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLegalDoc?.('privacy')}
                    className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                  >
                    Leer Política de Privacidad
                  </button>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  No hay una política automática de eliminación configurada en esta versión.
                  Algunas funciones de IA procesan texto del incidente mediante un proveedor
                  externo; evita incluir credenciales o datos innecesarios.
                </p>

                <div className="space-y-2.5">
                  {privacyOtpChallenge ? (
                    <form
                      data-testid="room-privacy-otp-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (privacyOtpBusy) return;
                        setPrivacyOtpBusy(true);
                        setPrivacyOtpError(null);
                        void (async () => {
                          try {
                            if (privacyOtpChallenge.action === 'export') {
                              const verifyRes = await supportAdapter.exportPrivacyDataWithOtp({
                                challengeId: privacyOtpChallenge.challengeId,
                                otpCode: privacyOtpInput,
                                ticketCode: ticket.ticket_code,
                                sessionToken: ticket.client_session_token,
                              });
                              if (!verifyRes.ok) {
                                setPrivacyOtpError(verifyRes.error ?? 'Código OTP inválido.');
                                return;
                              }
                              onExportClientData?.(ticket.id, verifyRes.exportPayload);
                              setPrivacyOtpChallenge(null);
                              setPrivacyOtpInput('');
                              setPrivacyActionNotice(
                                'Verificación OTP completada. Archivo JSON con tus datos exportado.'
                              );
                            } else {
                              const verifyRes = await supportAdapter.erasePrivacyDataWithOtp({
                                challengeId: privacyOtpChallenge.challengeId,
                                otpCode: privacyOtpInput,
                                ticketCode: ticket.ticket_code,
                                sessionToken: ticket.client_session_token,
                              });
                              if (!verifyRes.ok || !verifyRes.anonymizedAt) {
                                setPrivacyOtpError(verifyRes.error ?? 'Código OTP inválido.');
                                return;
                              }
                              await onAnonymizeClientData?.(ticket.id, verifyRes.anonymizedAt);
                              setPrivacyOtpChallenge(null);
                              setConfirmAnonymizeOpen(false);
                              setPrivacyOtpInput('');
                              setPrivacyActionNotice(
                                'Verificación OTP completada. Tus datos personales fueron anonimizados.'
                              );
                            }
                          } finally {
                            setPrivacyOtpBusy(false);
                          }
                        })();
                      }}
                      className="p-3 rounded-lg bg-[#F8FAFC] border border-slate-300 space-y-2.5 text-xs"
                    >
                      <p className="font-semibold text-[#0B192C]">
                        Código de verificación enviado a{' '}
                        <span className="font-mono">{privacyOtpChallenge.maskedEmail}</span>
                      </p>
                      {privacyOtpChallenge.devOtpPreview && (
                        <p
                          data-testid="room-privacy-dev-otp"
                          className="text-[11px] font-mono bg-amber-50 border border-amber-200 text-amber-950 rounded px-2 py-1"
                        >
                          Sandbox OTP: {privacyOtpChallenge.devOtpPreview}
                        </p>
                      )}
                      <div>
                        <label
                          htmlFor="room-privacy-otp-input"
                          className="block text-[11px] font-medium text-slate-700 mb-1"
                        >
                          Ingresa el código OTP de 6 dígitos
                        </label>
                        <input
                          id="room-privacy-otp-input"
                          data-testid="room-privacy-otp-input"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={privacyOtpInput}
                          onChange={(e) => setPrivacyOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="000000"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tracking-widest text-[#0B192C] focus:border-[#2563EB] focus:outline-none"
                        />
                      </div>
                      {privacyOtpError && (
                        <p role="alert" className="text-[11px] font-medium text-red-700">
                          {privacyOtpError}
                        </p>
                      )}
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPrivacyOtpChallenge(null);
                            setPrivacyOtpInput('');
                            setPrivacyOtpError(null);
                          }}
                          className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={privacyOtpBusy || privacyOtpInput.length !== 6}
                          className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-400 rounded-md"
                        >
                          {privacyOtpBusy
                            ? 'Verificando...'
                            : privacyOtpChallenge.action === 'export'
                            ? 'Verificar y descargar'
                            : 'Verificar y eliminar'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      {onExportClientData && (
                        <button
                          type="button"
                          disabled={privacyOtpBusy}
                          onClick={() => {
                            setPrivacyOtpBusy(true);
                            setPrivacyOtpError(null);
                            setPrivacyActionNotice(null);
                            void supportAdapter
                              .requestPrivacyOtp({
                                action: 'export',
                                ticketCode: ticket.ticket_code,
                                sessionToken: ticket.client_session_token,
                              })
                              .then((res) => {
                                if (!res.ok || !res.challengeId) {
                                  setPrivacyOtpError(res.error ?? 'No se pudo enviar el código OTP.');
                                  return;
                                }
                                setPrivacyOtpInput('');
                                setPrivacyOtpChallenge({
                                  action: 'export',
                                  challengeId: res.challengeId,
                                  maskedEmail: res.maskedEmail ?? '***',
                                  devOtpPreview: res.devOtpPreview,
                                });
                              })
                              .finally(() => setPrivacyOtpBusy(false));
                          }}
                          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B192C] bg-[#F8FAFC] hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors disabled:opacity-60"
                        >
                          <Download className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                          <span>Descargar mis datos (JSON)</span>
                        </button>
                      )}

                      {onAnonymizeClientData && !ticket.anonymized_at && (
                        confirmAnonymizeOpen ? (
                          <div className="p-3 rounded-lg bg-red-50 border border-red-200 space-y-2 text-xs">
                            <p className="font-semibold text-red-900">
                              Para anonimizar tu nombre, correo e ID RustDesk enviaremos un
                              código de verificación OTP a tu correo.
                            </p>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmAnonymizeOpen(false)}
                                className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={privacyOtpBusy}
                                onClick={() => {
                                  setPrivacyOtpBusy(true);
                                  setPrivacyOtpError(null);
                                  setPrivacyActionNotice(null);
                                  void supportAdapter
                                    .requestPrivacyOtp({
                                      action: 'erase',
                                      ticketCode: ticket.ticket_code,
                                      sessionToken: ticket.client_session_token,
                                    })
                                    .then((res) => {
                                      if (!res.ok || !res.challengeId) {
                                        setPrivacyOtpError(res.error ?? 'No se pudo enviar el código OTP.');
                                        return;
                                      }
                                      setPrivacyOtpInput('');
                                      setConfirmAnonymizeOpen(false);
                                      setPrivacyOtpChallenge({
                                        action: 'erase',
                                        challengeId: res.challengeId,
                                        maskedEmail: res.maskedEmail ?? '***',
                                        devOtpPreview: res.devOtpPreview,
                                      });
                                    })
                                    .finally(() => setPrivacyOtpBusy(false));
                                }}
                                className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 font-semibold text-white bg-red-700 hover:bg-red-800 disabled:bg-slate-400 rounded-md"
                              >
                                Enviar código OTP al correo
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmAnonymizeOpen(true)}
                            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Eliminar mis datos personales</span>
                          </button>
                        )
                      )}
                    </>
                  )}

                  {!privacyOtpChallenge && privacyOtpError && (
                    <p role="alert" className="text-xs font-medium text-red-700">
                      {privacyOtpError}
                    </p>
                  )}

                  {ticket.anonymized_at && (
                    <p className="text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg px-3 py-2">
                      Datos personales anonimizados el{' '}
                      {new Date(ticket.anonymized_at).toLocaleDateString('es-ES')}.
                    </p>
                  )}

                  {privacyActionNotice && (
                    <p className="text-xs font-medium text-emerald-700">
                      {privacyActionNotice}
                    </p>
                  )}
                </div>
              </div>
            </details>
          </div>

          {/* Timeline de Transparencia de Caja y Estados (Ancho Completo) */}
          <div className="w-full col-span-full pt-2">
            {(() => {
              const formatTimelineTs = (isoStr: string | null | undefined): string => {
                if (!isoStr) return 'Pendiente';
                const date = new Date(isoStr);
                if (Number.isNaN(date.getTime())) return 'Registrado';
                return `${date.toLocaleTimeString('es-ES', {
                  hour: '2-digit',
                  minute: '2-digit',
                })} · ${date.toLocaleDateString('es-ES', {
                  day: '2-digit',
                  month: 'short',
                })}`;
              };
              const isCreatedDone = Boolean(ticket.created_at);
              const isAuthorizedDone =
                ticket.payment_status === 'authorized' ||
                ticket.payment_status === 'paid' ||
                ticket.status === 'in_progress' ||
                ticket.status === 'resolved' ||
                ticket.status === 'pending_client_confirmation';
              const isResolvedDone =
                ticket.status === 'resolved' ||
                ticket.status === 'pending_client_confirmation';
              const isPaidDone = ticket.payment_status === 'paid';

              const timelineMilestones = [
                {
                  id: 'created',
                  title: 'Ticket Creado',
                  description: 'Solicitud registrada y asignada en cola',
                  time: formatTimelineTs(ticket.created_at),
                  done: isCreatedDone,
                  icon: Clock,
                },
                {
                  id: 'authorized',
                  title: 'Pre-autorización de Pago',
                  description:
                    'Retención temporal segura en pasarela (Stripe/PayPal)',
                  time: isAuthorizedDone
                    ? formatTimelineTs(
                        ticket.paid_at ??
                          ticket.consent_accepted_at ??
                          ticket.created_at
                      )
                    : 'Pendiente',
                  done: isAuthorizedDone,
                  icon: CreditCard,
                },
                {
                  id: 'resolved',
                  title: 'Incidencia Resuelta',
                  description: 'Diagnóstico completado y doble confirmación',
                  time: formatTimelineTs(ticket.resolved_at),
                  done: isResolvedDone,
                  icon: ShieldCheck,
                },
                {
                  id: 'paid',
                  title: 'Pago Capturado & Garantía',
                  description: isPaidDone
                    ? 'Pago capturado definitivamente (Custodia 48h)'
                    : 'Pendiente de confirmación o captura',
                  time: formatTimelineTs(
                    ticket.client_confirmed_at ??
                      (ticket.payment_status === 'paid'
                        ? ticket.resolved_at
                        : null)
                  ),
                  done: isPaidDone,
                  icon: CheckCircle2,
                },
              ];

              return (
                <div
                  data-testid="connection-timeline"
                  className="w-full bg-white border border-[#E5E9F2] rounded-2xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-[#0F172A] break-words">
                        Línea de Tiempo del Servicio y Transparencia de Caja
                      </h4>
                      <p className="text-xs text-[#64748B] break-words">
                        Seguimiento de estados en tiempo real para tu ticket #
                        {ticket.ticket_code}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-mono font-semibold text-emerald-800 self-start sm:self-auto shrink-0">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Garantía 48h Activa</span>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
                    {timelineMilestones.map((step, idx) => {
                      const Icon = step.icon;
                      return (
                        <div
                          key={step.id}
                          className={`min-w-0 relative p-4 rounded-xl border transition-all flex flex-col justify-between ${
                            step.done
                              ? 'bg-emerald-50/50 border-emerald-200 text-emerald-950'
                              : 'bg-[#F8FAFC] border-slate-200 text-slate-600'
                          }`}
                        >
                          <div className="space-y-2 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                  step.done
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                <Icon className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <span className="text-[11px] font-mono font-bold text-slate-600 tabular-nums shrink-0">
                                0{idx + 1}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-[#0F172A] break-words">
                              {step.title}
                            </p>
                            <p className="text-[11px] text-slate-600 leading-relaxed break-words">
                              {step.description}
                            </p>
                          </div>
                          <p className="text-[11px] font-mono font-semibold text-[#2563EB] mt-3 pt-2 border-t border-slate-200/60 break-words">
                            {step.time}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* Expanding Green Checkmark Success Transition Overlay */}
      {isExpandingSuccess && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 backdrop-blur-md flex items-center justify-center transition-all duration-300">
          <div className="flex flex-col items-center justify-center p-8 bg-white rounded-3xl shadow-2xl border border-emerald-200 animate-scale-up-check space-y-4 max-w-sm mx-4">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-emerald-600 shadow-xl shadow-emerald-600/40 flex items-center justify-center text-white">
              <Check className="w-10 h-10 sm:w-12 sm:h-12 stroke-[3]" />
            </div>
            <div className="text-center space-y-1">
              <h4 className="text-base sm:text-lg font-bold text-[#0B192C]">
                ¡Incidencia resuelta con éxito!
              </h4>
              <p className="text-xs text-slate-600">
                Procesando captura de pago segura...
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
