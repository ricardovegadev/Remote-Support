/**
 * Domain types for Remote Support 365 (Remix Integral — Dashboard V1 Unified)
 * Aligned 1:1 with `supabase/schema.sql`.
 */

export type UserRole = 'client' | 'technician' | 'admin' | 'owner' | 'supervisor';

export type OrganizationPlanTier =
  | 'internal_hq'
  | 'starter_29'
  | 'growth_49'
  | 'scale_79';

export type DispatchMode = 'smart' | 'manual' | 'round_robin';

export type MemberTierType = 'internal' | 'freelancer' | 'network';

export type TechnicianAvailability = 'available' | 'busy' | 'paused' | 'offline';

export type TechnicianSpecialty =
  | 'Windows & BSOD'
  | 'Soporte macOS'
  | 'Soporte Linux & Servidores'
  | 'Microsoft 365 & Outlook'
  | 'Impresoras'
  | 'Redes & VPN'
  | 'Seguridad & Malware'
  | 'Recuperación de Datos';

export type AgentInstallType = 'temporary' | 'installed';

export type TicketPriority = 'high' | 'medium' | 'low';

export type LaunchIssueCategory =
  | 'Windows lento o bajo rendimiento'
  | 'Aplicaciones que no arrancan'
  | 'Pantallazos azules (BSOD)'
  | 'Problemas de Wi-Fi o red'
  | 'Errores de Microsoft 365 y Outlook'
  | 'Configuración de impresoras'
  | 'Eliminación de malware y virus'
  | 'Recuperación de archivos'
  | 'Actualizaciones de Windows'
  | 'VPN y acceso remoto';

export type LegacyIssueCategory =
  | 'Impresoras'
  | 'Correo/Office'
  | 'Sistema Operativo/Lentitud'
  | 'Redes/Wi-Fi'
  | 'Otro';

export type IssueCategory = LaunchIssueCategory | LegacyIssueCategory;

export type OperatingSystem = 'Windows' | 'Mac' | 'Linux' | 'Mobile';

export type TimeSessionTier = 'session_30' | 'session_50' | 'session_60';

export type LegacyServiceTier =
  | 'Express $15'
  | 'Optimización $29'
  | 'Avanzado $39'
  | 'Pyme Esencial $39/mes'
  | 'Pyme Corporativo $79/mes';

export type ServiceTier = TimeSessionTier | LegacyServiceTier;

export type PaymentStatus = 'pending' | 'authorized' | 'paid' | 'voided' | 'refunded';

export type PaymentGateway = 'stripe' | 'google_pay' | 'paypal' | 'sandbox';

export type ResolutionOutcome =
  | 'resolved'
  | 'software_unresolved'
  | 'hardware_fault'
  | 'client_absent';

export type TicketStatus =
  | 'waiting_payment'
  | 'ready_to_connect'
  | 'in_progress'
  | 'reconnecting_standby'
  | 'paused_disconnected'
  | 'paused_connection_lost'
  | 'pending_client_confirmation'
  | 'resolved'
  | 'closed_hardware_fault'
  | 'closed_partial'
  | 'refunded';

export interface DiagnosticSnapshot {
  captured_at: string;
  status_before_disconnect?: string;
  category?: string;
  os_type?: string;
  service_tier?: string;
  rustdesk_id?: string | null;
  ai_diagnosis_summary?: string | null;
  resolution_notes?: string | null;
  last_message_preview?: string | null;
  message_count?: number;
  priority_return_until?: string | null;
  client_returned_at?: string | null;
  notes?: string | null;
}

export interface PriceAdjustmentProposal {
  current_tier: ServiceTier;
  proposed_tier: ServiceTier;
  current_price_usd: number;
  proposed_price_usd: number;
  difference_usd: number;
  justification: string;
  proposed_by: string;
  proposed_at: string;
  status: 'pending' | 'approved' | 'rejected';
  responded_at?: string | null;
}

export interface HardwareDiagnosisReport {
  ticket_code: string;
  client_name: string;
  os_type: OperatingSystem;
  component: string;
  diagnosis: string;
  workshop_recommendation: string;
  technician_name: string;
  issued_at: string;
  charge_usd: 0;
  report_text: string;
}

export type ClosureChecklistKey =
  | 'backup_precaution'
  | 'root_cause_identified'
  | 'actions_executed'
  | 'client_functional_validation';

export type ClosureChecklistState = Record<ClosureChecklistKey, boolean>;

export type TechnicianPayoutStatus =
  | 'pending'
  | 'scheduled'
  | 'paid'
  | 'paid_out'
  | 'reversed'
  | 'cancelled';

export type SpecialistCommissionPercent = 55 | 58 | 60 | 65 | 75 | 80 | 85;

export interface NetTechnicianPayoutBreakdown {
  grossUsd: number;
  gateway: PaymentGateway;
  gatewayFeeUsd: number;
  netAmountUsd: number;
  commissionPercent: SpecialistCommissionPercent;
  technicianNetUsd: number;
  platformNetUsd: number;
}

export interface TechnicianPayoutRecord {
  id: string;
  organization_id: string;
  ticket_id: string;
  ticket_code: string;
  service_tier: ServiceTier;
  technician_id: string;
  technician_name: string;
  payment_gateway: PaymentGateway;
  gross_amount_usd: number;
  gateway_fee_usd: number;
  net_amount_usd: number;
  commission_percent: SpecialistCommissionPercent;
  payout_amount_usd: number;
  platform_net_usd: number;
  status: TechnicianPayoutStatus;
  warranty_releases_at: string;
  available_at?: string | null;
  payout_batch_reference?: string | null;
  paid_out_at?: string | null;
  created_at: string;
}

export type MessageSenderRole = 'client' | 'technician' | 'system';

export type AppView =
  | 'landing'
  | 'connection_room'
  | 'tech_portal'
  | 'admin_panel'
  | 'technician_apply'
  | 'technician_register';

export type DashboardSection =
  | 'overview'
  | 'tickets'
  | 'devices'
  | 'sessions'
  | 'workforce'
  | 'ai_workforce'
  | 'analytics'
  | 'security'
  | 'settings';

export type AiAgentKey =
  | 'ai_receptionist'
  | 'ai_dispatcher'
  | 'ai_technician_assistant'
  | 'ai_follow_up'
  | 'ai_report_generator'
  | 'ai_operations_manager';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  plan_tier: OrganizationPlanTier;
  dispatch_mode: DispatchMode;
  rustdesk_relay_domain: string;
  payment_gateway: 'stripe' | 'paypal' | 'stripe_paypal';
  ai_credits_monthly: number;
  ai_credits_used: number;
  subscription_auto_renew?: boolean;
  subscription_canceled_at?: string | null;
  created_at: string;
}

export type MemberSanctionLevel =
  | 'none'
  | 'warning'
  | 'offers_suspended'
  | 'banned';

export interface OrganizationMember {
  id: string;
  organization_id: string;
  user_id: string | null;
  full_name: string;
  email: string;
  member_type: MemberTierType;
  role: 'owner' | 'admin' | 'supervisor' | 'technician';
  agreed_ticket_rate_usd: number;
  status: 'active' | 'invited' | 'suspended';
  specialties: TechnicianSpecialty[];
  availability_status: TechnicianAvailability;
  accepting_requests: boolean;
  rating: number;
  resolved_count: number;
  sanction_level?: MemberSanctionLevel;
  sanction_reason?: string | null;
  sanctioned_at?: string | null;
}

export type SupportedLanguage = 'es' | 'en';

export interface AiActiveGuideStep {
  stepNumber: number;
  title: string;
  instruction: string;
  disconnectWarning?: string;
}

export interface AiReceptionistTriage {
  followUpQuestions: string[];
  selfServiceSteps?: string[];
  needsRemoteSpecialist?: boolean;
  selectedAnswers?: Record<number, string>;
  preDiagnosis: string;
  suggestedCategory?: IssueCategory;
  suggestedTier: ServiceTier;
  estimatedMinutes: number;
  confidenceNote: string;
  source: 'gemini' | 'fallback' | 'guide';
  /** Fase 2/3: Asistente acotado a guías revisadas bilingües (ES / EN) */
  lang?: SupportedLanguage;
  quotaConsumed?: boolean;
  fallbackMode?: 'basic_prediagnosis';
  activeGuideId?: string | null;
  activeGuideTitle?: string | null;
  activeStepIndex?: number;
  totalGuideSteps?: number;
  hasNextStep?: boolean;
  activeStep?: AiActiveGuideStep | null;
  quickReplies?: string[];
  escalatedBySafety?: boolean;
  safetyReason?: string;
  guidePendingReview?: boolean;
  limitReached?: 'session' | 'ip_daily' | 'global_budget';
  remainingSessionMessages?: number;
}

export interface CategoryOption {
  id: LaunchIssueCategory;
  label: string;
  summary: string;
  typicalResolutionTime: string;
  suggestedTier: ServiceTier;
  examples: string[];
}

export interface WizardDraft {
  step: 1 | 2 | 3;
  category: IssueCategory | null;
  operatingSystem: OperatingSystem | null;
  serviceTier: ServiceTier;
  userLockedTier?: boolean;
  billingMode?: 'one_time' | 'pyme_monthly';
  description: string;
  clientName: string;
  clientEmail: string;
  birthDate?: string;
  termsAccepted?: boolean;
  marketingOptIn?: boolean;
  aiTriage?: AiReceptionistTriage | null;
}

export interface UnassignedPoolTicket {
  id: string;
  organization_id: string;
  organization_name: string;
  ticket_code: string;
  category: IssueCategory;
  os_type: OperatingSystem;
  service_tier: ServiceTier;
  price_usd: number;
  priority: TicketPriority;
  status: TicketStatus;
  payment_status: PaymentStatus;
  created_at: string;
  client_no_show_count?: number;
  is_repeat_no_show?: boolean;
  auto_captured_at?: string | null;
  payout_available_at?: string | null;
}

export interface SupportTicket {
  id: string;
  ticket_code: string;
  organization_id: string;
  organization_name: string;
  category: IssueCategory;
  os_type: OperatingSystem;
  service_tier: ServiceTier;
  billing_mode?: 'one_time' | 'pyme_monthly';
  priority: TicketPriority;
  problem_description: string;
  ai_diagnosis_summary: string;
  ai_diagnosis?: AiReceptionistTriage | null;
  human_reviewed_at?: string | null;
  human_reviewed_by?: string | null;
  /** True cuando el ticket proviene de la bolsa sin asignar y su PII permanece oculta hasta aceptarlo */
  is_pool_redacted?: boolean;
  client_name: string;
  client_email: string;
  client_birth_date?: string | null;
  is_adult_verified?: boolean;
  terms_accepted_at?: string | null;
  terms_version?: string | null;
  marketing_opt_in?: boolean;
  subscription_status?: 'none' | 'active' | 'past_due' | 'canceled';
  anonymized_at?: string | null;
  /** 9-digit RustDesk ID entered by the client inside `/sesion/[ticket_code]` */
  rustdesk_id: string | null;
  agent_type: AgentInstallType;
  agent_downloaded: boolean;
  consent_accepted: boolean;
  consent_accepted_at: string | null;
  payment_status: PaymentStatus;
  payment_gateway?: PaymentGateway | null;
  payment_authorization_id?: string | null;
  payment_reference?: string | null;
  paid_at?: string | null;
  auto_capture_at?: string | null;
  client_confirmed_at?: string | null;
  client_rating?: number | null;
  client_feedback?: string | null;
  dispute_reason?: string | null;
  disputed_at?: string | null;
  resolution_outcome?: ResolutionOutcome | null;
  status: TicketStatus;
  assigned_to: string | null;
  assigned_technician_id: string | null;
  assigned_technician_name: string | null;
  assigned_technician_specialty?: string | null;
  assigned_technician_verified?: boolean;
  assigned_technician_sessions_count?: number | null;
  assigned_technician_rating?: number | null;
  resolution_notes: string | null;
  client_session_token: string;
  claimed_at?: string | null;
  resolved_at?: string | null;
  created_at: string;
  stripe_subscription_id?: string | null;
  price_adjustment_proposal?: PriceAdjustmentProposal | null;
  hardware_diagnosis_report?: HardwareDiagnosisReport | null;
  paused_at?: string | null;
  reconnect_expires_at?: string | null;
  pause_reason?: string | null;
  disconnected_at?: string | null;
  reconnection_deadline_at?: string | null;
  recovery_email_sent_at?: string | null;
  recovery_token?: string | null;
  reconnection_attempts?: number;
  diagnostic_snapshot?: DiagnosticSnapshot | null;
  dispatch_notified_at?: string | null;
  dispatch_reminder_sent_at?: string | null;
  dispatch_expired_at?: string | null;
  retried_from_ticket_id?: string | null;
  client_first_heartbeat_at?: string | null;
  client_last_heartbeat_at?: string | null;
  technician_first_heartbeat_at?: string | null;
  technician_last_heartbeat_at?: string | null;
  closure_evidence_verified_at?: string | null;
  no_show_marked_at?: string | null;
  no_show_marked_by?: string | null;
  no_show_reason?: string | null;
  client_no_show_count?: number;
  is_repeat_no_show?: boolean;
  auto_captured_at?: string | null;
  payout_available_at?: string | null;
}

export interface UserAccountProfile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  organization_id?: string | null;
  birth_date: string;
  is_adult_verified: boolean;
  terms_accepted_at: string;
  terms_version: string;
  marketing_opt_in: boolean;
  subscription_plan?: string | null;
  subscription_status?: 'none' | 'active' | 'past_due' | 'canceled';
  created_at: string;
}

export interface CookieConsentPreferences {
  essential: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
  version: string;
}

export interface TicketMessage {
  id: string;
  ticket_id: string;
  sender_role: MessageSenderRole;
  message: string;
  created_at: string;
}

export interface ClientDevice {
  id: string;
  organization_id: string;
  client_name: string;
  client_email: string;
  device_name: string;
  os_type: OperatingSystem;
  rustdesk_id: string;
  agent_type: AgentInstallType;
  plan_name: string;
  is_online: boolean;
  last_seen_at: string;
}

export interface RemoteSessionRecord {
  id: string;
  organization_id: string;
  ticket_code: string;
  client_name: string;
  technician_name: string;
  rustdesk_id: string;
  agent_type: AgentInstallType;
  status: 'active' | 'ended';
  started_at: string;
  ended_at: string | null;
  duration_minutes: number;
}

export interface AiGovernanceRule {
  id: string;
  label: string;
  enabled: boolean;
}

export interface AiAgentConfig {
  id: string;
  organization_id: string;
  agent_key: AiAgentKey;
  agent_name: string;
  role_description: string;
  is_enabled: boolean;
  governance_rules: AiGovernanceRule[];
  credits_used: number;
}

export interface AuditLogEntry {
  id: string;
  organization_id: string;
  actor_type: 'technician' | 'ai_agent' | 'client' | 'system';
  actor_label: string;
  action: string;
  target_ref: string;
  created_at: string;
}

export interface DashboardMetrics {
  pendingCount: number;
  activeSessionsCount: number;
  resolvedTodayCount: number;
  revenueUsd: number;
}

export interface EnterpriseLead {
  id: string;
  companyName: string;
  contactEmail: string;
  teamSize: string;
  planInterest?: string;
  createdAt: string;
}

export type WorkModality = 'half_time' | 'full_time';

export type ApplicationStatus =
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'registered';

export type AssessmentRecommendation =
  | 'recommended_approve'
  | 'manual_review'
  | 'recommended_reject';

export interface TechnicianCommissionTier {
  id: 'base' | 'incentive_fast' | 'incentive_elite' | 'pro' | 'senior' | 'elite';
  label: string;
  minIncidents: number;
  maxIncidents: number | null;
  rangeLabel: string;
  commissionPercent: number;
  description: string;
}

export type IdentityDocumentType = 'cedula_dni' | 'passport';

export type SpecialistLanguage = 'ES' | 'EN';

export interface KycFileReference {
  file_name: string;
  mime_type: string;
  size_bytes: number;
  storage_bucket: string;
  storage_path: string;
  uploaded_at: string;
  status: 'uploaded' | 'pending_upload';
}

export interface TechnicianApplication {
  id: string;
  full_name: string;
  email: string;
  phone?: string;
  country: string;
  timezone: string;
  birth_date: string;
  is_adult_verified: boolean;
  document_type?: IdentityDocumentType;
  document_number?: string;
  id_document_ref?: KycFileReference | null;
  kyc_selfie_ref?: KycFileReference | null;
  certification_files?: KycFileReference[];
  languages?: SpecialistLanguage[];
  modality: WorkModality;
  specialties: TechnicianSpecialty[];
  certifications: string;
  nda_accepted: boolean;
  nda_version: string;
  nda_signed_name: string;
  nda_accepted_at: string;
  technical_score: number;
  attitude_score: number;
  total_score: number;
  recommendation: AssessmentRecommendation;
  elapsed_seconds: number;
  answers?: Record<string, string>;
  approved_specialties?: TechnicianSpecialty[];
  kyc_human_verified?: boolean;
  status: ApplicationStatus;
  reviewer_notes?: string | null;
  reviewed_at?: string | null;
  invite_expires_at?: string | null;
  email_delivery_status?: 'not_sent' | 'sent' | 'simulated' | 'failed';
  email_sent_at?: string | null;
  debug_register_url?: string;
  created_at: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export interface AdapterResult<T> {
  ok: boolean;
  data: T;
  error?: string;
  warning?: string;
}

export interface BusinessFeeConfig {
  paymentFeePercent: number;
  paymentFeeFixedUsd: number;
  operationalCostUsd: number;
}

export interface ServiceTierConfig {
  id: ServiceTier;
  priceUsd: number;
  recommended?: boolean;
  eyebrow: string;
  summary: string;
  features: string[];
}

export interface PymePlanConfig {
  id: string;
  name: string;
  serviceTier: ServiceTier;
  priceUsd: number;
  devicesLimit: string;
  summary: string;
  features: string[];
}

export interface SaasPlanConfig {
  id: string;
  name: string;
  priceUsd: number;
  seats: string;
  summary: string;
  highlighted?: boolean;
  features: string[];
}

export interface BusinessConfig {
  currency: 'USD';
  feeConfig: BusinessFeeConfig;
  serviceTiers: ServiceTierConfig[];
  pymePlans: PymePlanConfig[];
  saasPlans: SaasPlanConfig[];
  commissionTiers: TechnicianCommissionTier[];
}

export interface NetCommissionBreakdown {
  grossUsd: number;
  paymentFeeUsd: number;
  operationalCostUsd: number;
  netDistributableUsd: number;
  commissionPercent: number;
  technicianPayoutUsd: number;
  platformMarginUsd: number;
}

export type AdminTab =
  | 'finance'
  | 'plans'
  | 'commissions_access'
  | 'analytics'
  | 'telemetry'
  | 'net_analytics'
  | 'dev_docs';

export type DevAccessScope =
  | 'dev_backend'
  | 'dev_frontend'
  | 'dev_db'
  | 'full_owner';

export type DevDocsSection =
  | 'architecture'
  | 'env_vars'
  | 'api_contracts'
  | 'database_rls'
  | 'frontend_ui'
  | 'memory_docs'
  | 'permissions_matrix';

export type ServicePlanGroup =
  | 'one_time'
  | 'pyme_monthly'
  | 'saas_monthly'
  | 'addon';

export interface ServicePlanRecord {
  id: string;
  organization_id: string;
  slug: string;
  name: string;
  plan_group: ServicePlanGroup;
  regular_price_usd: number;
  promo_price_usd: number;
  billing_period?: 'one_time' | 'monthly';
  sla_minutes: number;
  features: string[];
  is_featured: boolean;
  is_active: boolean;
  tier_min_volume: number;
  tier_max_volume: number | null;
  sort_order?: number;
  updated_at: string;
}

export interface CommissionRuleRecord {
  id: string;
  organization_id: string;
  member_type: MemberTierType;
  tier_label: string;
  min_monthly_tickets: number;
  max_monthly_tickets: number | null;
  commission_percent: number;
  min_rating_required: number;
  warranty_hold_hours: number;
  is_active: boolean;
  updated_at: string;
}

export type BehavioralDeviceType = 'desktop' | 'tablet' | 'mobile';

export interface BehavioralEventRecord {
  id: string;
  organization_id: string;
  session_id: string;
  route: string;
  event_type:
    | 'page_view'
    | 'hero_click'
    | 'wizard_step'
    | 'plan_select'
    | 'checkout_start'
    | 'payment_confirmed'
    | 'cta_click';
  element_id: string;
  element_label: string;
  device_type: BehavioralDeviceType;
  metadata?: Record<string, string | number | boolean | null>;
  created_at: string;
}

export interface AdminTelemetrySnapshot {
  success?: boolean;
  collectedAt: string;
  runtime: {
    nodeVersion: string;
    platform: string;
    uptimeSeconds: number;
    uptimeFormatted: string;
    cpuCores: number;
    loadAvg1m: number;
    loadAvg5m: number;
    loadAvg15m: number;
    cpuLoadPercent: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    heapLimitMb: number;
    heapUsedPercent: number;
    totalSystemMb: number;
    freeSystemMb: number;
  };
  http: {
    totalRequests: number;
    errors4xx: number;
    errors5xx: number;
    errorRatePercent: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
  };
  database: {
    status: 'healthy' | 'degraded' | 'fallback_local';
    latencyMs: number | null;
    counts: {
      tickets: number;
      organizationMembers: number;
      technicianPayouts: number;
      behavioralEvents: number;
    };
  };
}

export type NetAnalyticsAlertSeverity = 'info' | 'warning' | 'critical';

export type NetAnalyticsAlertCategory =
  | 'security'
  | 'database'
  | 'scaling'
  | 'providers';

export interface NetAnalyticsAlert {
  id: string;
  category: NetAnalyticsAlertCategory;
  severity: NetAnalyticsAlertSeverity;
  title: string;
  detail: string;
  metricValue: string;
  threshold: string;
  recommendedAction: string;
}

export interface NetAnalyticsEndpointStat {
  method: string;
  route: string;
  requests: number;
  requestsLast5m: number;
  errors4xx: number;
  errors429: number;
  errors5xx: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  ingressBytes: number;
  egressBytes: number;
}

export interface NetAnalyticsTopTalker {
  maskedIp: string;
  requestsLast5m: number;
  errors4xxLast5m: number;
  errors429Last5m: number;
  egressBytesLast5m: number;
  topRoute: string;
}

export interface NetAnalyticsProviderStat {
  provider: 'supabase' | 'gemini' | 'stripe' | 'paypal' | 'resend';
  label: string;
  totalCalls: number;
  callsLast5m: number;
  errors: number;
  errorRatePercent: number;
  avgLatencyMs: number;
}

export interface NetAnalyticsSnapshot {
  success?: boolean;
  collectedAt: string;
  zeroDbQueriesGuaranteed: true;
  healthStatus: 'healthy' | 'warning' | 'critical';
  healthScore: number;
  runtime: {
    uptimeSeconds: number;
    uptimeFormatted: string;
    cpuCores: number;
    cpuLoadPercent: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    heapLimitMb: number;
    heapUsedPercent: number;
  };
  traffic: {
    totalRequests: number;
    requestsLast1m: number;
    requestsLast5m: number;
    rpm1m: number;
    rpm5m: number;
    ingressBytesTotal: number;
    egressBytesTotal: number;
    ingressBytesLast5m: number;
    egressBytesLast5m: number;
    errors4xxTotal: number;
    errors429Total: number;
    errors5xxTotal: number;
    errors4xxLast5m: number;
    errors429Last5m: number;
    errors5xxLast5m: number;
    authDeniedLast5m: number;
    errorRatePercent: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
    avgLatencyMs: number;
  };
  activeUsers: {
    activeClients5m: number;
    activeOperators5m: number;
    activeOperators15m: number;
    operatorsByRole: {
      owner: number;
      admin: number;
      supervisor: number;
      technician: number;
    };
  };
  dbTraffic: {
    totalCalls: number;
    callsLast1m: number;
    callsLast5m: number;
    callsPerMinute: number;
    reads: number;
    writes: number;
    rpc: number;
    errors: number;
    errorRatePercent: number;
    avgLatencyMs: number;
    topTargets: Array<{
      target: string;
      kind: 'read' | 'write' | 'rpc';
      calls: number;
      errors: number;
    }>;
  };
  externalProviders: NetAnalyticsProviderStat[];
  topEndpoints: NetAnalyticsEndpointStat[];
  topTalkers: NetAnalyticsTopTalker[];
  alerts: NetAnalyticsAlert[];
}

export type AnalyticsDateRange = '7d' | '30d' | '90d' | 'all';

export type AiInteractionFeedback = 'helpful' | 'needs_specialist' | 'self_solved';

export interface AiInteractionRecord {
  id: string;
  organization_id: string;
  session_id: string;
  category: string;
  os_type: OperatingSystem;
  feedback: AiInteractionFeedback;
  resolved_without_ticket: boolean;
  escalated_to_specialist: boolean;
  source: 'gemini' | 'fallback';
  created_at: string;
}

export type PolicyInfractionType =
  | 'phone_number'
  | 'personal_email'
  | 'external_payment_link'
  | 'password_request';

export interface PolicyInfractionRecord {
  id: string;
  organization_id: string;
  ticket_id: string;
  ticket_code: string;
  sender_role: MessageSenderRole;
  sender_id?: string | null;
  sender_label: string;
  infraction_type: PolicyInfractionType;
  redacted_excerpt: string;
  status: 'open' | 'reviewed' | 'dismissed';
  created_at: string;
}

export type SanctionActionType = 'warn' | 'suspend_offers' | 'ban';

export type SpecialistRankingBadge = 'Élite' | 'Top SLA' | '0 Disputas';

export interface TechnicianRankingEntry {
  memberId: string;
  userId: string | null;
  fullName: string;
  memberType: MemberTierType;
  specialties: TechnicianSpecialty[];
  compositeScore: number;
  avgCsat: number;
  fcrRatePercent: number;
  avgSlaMinutes: number | null;
  resolvedCount: number;
  disputesCount: number;
  badges: SpecialistRankingBadge[];
}

export interface TechnicianSanctionAlert {
  memberId: string;
  fullName: string;
  email: string;
  role: OrganizationMember['role'];
  status: OrganizationMember['status'];
  sanctionLevel: MemberSanctionLevel;
  effectiveRating: number;
  consecutiveRefundsOrDisputes: number;
  openInfractionsCount: number;
  reasons: string[];
  severity: 'high' | 'medium';
}

export interface ChargebackEvidencePackage {
  exported_at: string;
  schema_version: 'rs365-dispute-evidence-v1';
  ticket_code: string;
  ticket_id: string;
  organization_name: string;
  service_tier: ServiceTier;
  amount_usd: number;
  payment: {
    status: PaymentStatus;
    gateway: PaymentGateway | null;
    authorization_id: string | null;
    reference: string | null;
    paid_at: string | null;
  };
  legal_compliance: {
    client_name: string;
    is_adult_verified: boolean;
    terms_accepted_at: string | null;
    terms_version: string | null;
    remote_consent_accepted: boolean;
    remote_consent_accepted_at: string | null;
  };
  price_adjustment: PriceAdjustmentProposal | null;
  session_log: {
    created_at: string;
    claimed_at: string | null;
    resolved_at: string | null;
    assigned_technician_name: string | null;
    remote_sessions: Array<{
      started_at: string;
      ended_at: string | null;
      duration_minutes: number;
      agent_type: AgentInstallType;
      status: RemoteSessionRecord['status'];
    }>;
    chat_timeline: Array<{
      sender_role: MessageSenderRole;
      created_at: string;
      message_length: number;
      excerpt: string;
    }>;
  };
  technical_report: {
    status: TicketStatus;
    resolution_outcome: ResolutionOutcome | null;
    resolution_notes: string | null;
    hardware_diagnosis_report: HardwareDiagnosisReport | null;
  };
  client_satisfaction: {
    client_confirmed_at: string | null;
    client_rating: number | null;
    client_feedback: string | null;
    dispute_reason: string | null;
    disputed_at: string | null;
  };
  audit_trail: Array<{
    actor_label: string;
    action: string;
    created_at: string;
  }>;
}


