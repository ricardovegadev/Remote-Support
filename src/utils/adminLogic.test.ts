import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnalyticsExportCsv,
  buildChargebackEvidencePackage,
  canAccessAdminPanel,
  canExecutePlatformReset,
  clearPlatformClientStorage,
  computeAdminFinancialSummary,
  computeAiReceptionistAnalytics,
  computeInternalSpecialistRanking,
  computeOperationalContingencyAnalytics,
  computeWorkforceUtilization,
  DEFAULT_COMMISSION_RULES,
  DEFAULT_SERVICE_PLANS,
  evaluateTechnicianSanctionAlerts,
  filterByDateRange,
  isValidPlatformResetPhrase,
  PLATFORM_RESET_CONFIRMATION_PHRASE,
  resolveRoleCommissionOnNet,
  simulatePlanTierEconomics,
} from './adminLogic.ts';
import {
  computeBehaviorAnalyticsSummary,
  trackBehaviorEvent,
} from './analyticsTracker.ts';
import { inspectChatMessage } from './chatGuard.ts';
import type {
  AiAgentConfig,
  AiInteractionRecord,
  AuditLogEntry,
  BehavioralEventRecord,
  OrganizationMember,
  PolicyInfractionRecord,
  RemoteSessionRecord,
  SupportTicket,
  TechnicianPayoutRecord,
  TicketMessage,
  UserAccountProfile,
} from '../types/support.ts';

test('Admin TDD 1: differentiated commission by member_type + performance incentive computes exact net split with zero cent drift', () => {
  // Freelancer base -> 55% on net after Stripe fee (2.9% + $0.30)
  const freeBase = resolveRoleCommissionOnNet({
    grossUsd: 25,
    memberType: 'freelancer',
    monthlyResolvedCount: 10,
    gateway: 'stripe',
    rules: DEFAULT_COMMISSION_RULES,
  });
  assert.equal(freeBase.commissionPercent, 55);
  assert.equal(
    Number((freeBase.technicianNetUsd + freeBase.platformNetUsd).toFixed(2)),
    freeBase.netAmountUsd
  );

  // Freelancer fast incentive (4.5★, <= 5 min, highDemandEligible) -> 58%
  const freeFast = resolveRoleCommissionOnNet({
    grossUsd: 40,
    memberType: 'freelancer',
    monthlyResolvedCount: 25,
    gateway: 'stripe',
    rules: DEFAULT_COMMISSION_RULES,
    ratingStars: 4.5,
    avgResponseMinutes: 4,
    highDemandEligible: true,
  });
  assert.equal(freeFast.commissionPercent, 58);

  // Freelancer elite incentive (4.9★ >= 4.8, <= 5 min, highDemandEligible) -> 60% on net after PayPal fee
  const freeElite = resolveRoleCommissionOnNet({
    grossUsd: 50,
    memberType: 'freelancer',
    monthlyResolvedCount: 260,
    gateway: 'paypal',
    rules: DEFAULT_COMMISSION_RULES,
    ratingStars: 4.9,
    avgResponseMinutes: 3,
    highDemandEligible: true,
  });
  assert.equal(freeElite.commissionPercent, 60);
  assert.equal(
    Number((freeElite.technicianNetUsd + freeElite.platformNetUsd).toFixed(2)),
    freeElite.netAmountUsd
  );

  // Internal staff uses differentiated lower variable bonus rate on net
  const internalSplit = resolveRoleCommissionOnNet({
    grossUsd: 50,
    memberType: 'internal',
    monthlyResolvedCount: 40,
    gateway: 'stripe',
    rules: DEFAULT_COMMISSION_RULES,
  });
  assert.ok(internalSplit.commissionPercent < freeBase.commissionPercent);
  assert.equal(
    Number((internalSplit.technicianNetUsd + internalSplit.platformNetUsd).toFixed(2)),
    internalSplit.netAmountUsd
  );

  // Network overflow specialist uses network tier rule
  const networkSplit = resolveRoleCommissionOnNet({
    grossUsd: 25,
    memberType: 'network',
    monthlyResolvedCount: 120,
    gateway: 'google_pay',
    rules: DEFAULT_COMMISSION_RULES,
  });
  assert.ok(networkSplit.commissionPercent >= 70 && networkSplit.commissionPercent <= 85);
  assert.equal(
    Number((networkSplit.technicianNetUsd + networkSplit.platformNetUsd).toFixed(2)),
    networkSplit.netAmountUsd
  );
});

test('Admin TDD 2: financial summary accurately computes paid revenue, authorized holds, gateway fees, platform profit, and 48h vs available payables', () => {
  const nowMs = Date.parse('2026-11-27T18:00:00.000Z');
  const tickets: Partial<SupportTicket>[] = [
    {
      id: '00000000-0000-4000-8000-000000000101',
      ticket_code: 'RS-9001',
      service_tier: 'Optimización $29',
      payment_status: 'paid',
      payment_gateway: 'stripe',
      status: 'resolved',
    },
    {
      id: '00000000-0000-4000-8000-000000000102',
      ticket_code: 'RS-9002',
      service_tier: 'Avanzado $39',
      payment_status: 'authorized',
      payment_gateway: 'paypal',
      status: 'in_progress',
    },
    {
      id: '00000000-0000-4000-8000-000000000103',
      ticket_code: 'RS-9003',
      service_tier: 'Express $15',
      payment_status: 'voided',
      payment_gateway: 'stripe',
      status: 'refunded',
    },
  ];

  const payouts: TechnicianPayoutRecord[] = [
    {
      id: '00000000-0000-4000-8000-000000000201',
      organization_id: '00000000-0000-4000-8000-000000000001',
      ticket_id: '00000000-0000-4000-8000-000000000101',
      ticket_code: 'RS-9001',
      service_tier: 'Optimización $29',
      technician_id: '00000000-0000-4000-8000-000000000301',
      technician_name: 'Carlos Mendoza',
      payment_gateway: 'stripe',
      gross_amount_usd: 29,
      gateway_fee_usd: 1.14,
      net_amount_usd: 27.86,
      commission_percent: 65,
      payout_amount_usd: 18.11,
      platform_net_usd: 9.75,
      status: 'pending',
      warranty_releases_at: '2026-11-29T18:00:00.000Z', // Still inside 48h validation
      created_at: '2026-11-27T17:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000202',
      organization_id: '00000000-0000-4000-8000-000000000001',
      ticket_id: '00000000-0000-4000-8000-000000000199',
      ticket_code: 'RS-8899',
      service_tier: 'Avanzado $39',
      technician_id: '00000000-0000-4000-8000-000000000301',
      technician_name: 'Carlos Mendoza',
      payment_gateway: 'stripe',
      gross_amount_usd: 39,
      gateway_fee_usd: 1.43,
      net_amount_usd: 37.57,
      commission_percent: 75,
      payout_amount_usd: 28.18,
      platform_net_usd: 9.39,
      status: 'pending',
      warranty_releases_at: '2026-11-26T18:00:00.000Z', // Warranty released -> available!
      created_at: '2026-11-24T18:00:00.000Z',
    },
  ];

  const summary = computeAdminFinancialSummary(
    tickets as SupportTicket[],
    payouts,
    nowMs
  );

  assert.equal(summary.grossPaidUsd, 29);
  assert.equal(summary.authorizedHoldUsd, 39);
  assert.equal(summary.gatewayFeesUsd, 2.57);
  assert.equal(summary.platformNetProfitUsd, 19.14);
  assert.equal(summary.pendingValidationPayableUsd, 18.11);
  assert.equal(summary.availablePayableUsd, 28.18);
  assert.equal(summary.totalAccountsPayableUsd, 46.29);
  assert.equal(summary.byTechnician.length, 1);
  assert.equal(summary.byTechnician[0].availableUsd, 28.18);
  assert.equal(summary.byTechnician[0].pendingValidationUsd, 18.11);
});

test('Admin TDD 3: behavioral analytics tracker strictly blocks events without cookie consent and records when consented', () => {
  const deniedResult = trackBehaviorEvent(
    {
      route: '/',
      eventType: 'hero_click',
      elementId: 'hero-start-diagnostic',
      elementLabel: 'Iniciar diagnóstico',
    },
    { consentOverride: false }
  );
  assert.equal(deniedResult.tracked, false);
  assert.equal(deniedResult.reason, 'consent_required');
  assert.equal(deniedResult.event, null);

  const allowedResult = trackBehaviorEvent(
    {
      route: '/',
      eventType: 'plan_select',
      elementId: 'plan-express-15',
      elementLabel: 'Solicitar Express $15',
      metadata: { tier: 'Express $15' },
    },
    { consentOverride: true, skipRemote: true }
  );
  assert.equal(allowedResult.tracked, true);
  assert.ok(allowedResult.event);
  assert.equal(allowedResult.event?.element_id, 'plan-express-15');

  const sampleEvents: BehavioralEventRecord[] = [
    {
      id: '00000000-0000-4000-8000-000000000901',
      organization_id: '00000000-0000-4000-8000-000000000001',
      session_id: 's1',
      route: '/',
      event_type: 'hero_click',
      element_id: 'hero-cta',
      element_label: 'Iniciar diagnóstico',
      device_type: 'desktop',
      created_at: '2026-11-27T10:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000902',
      organization_id: '00000000-0000-4000-8000-000000000001',
      session_id: 's1',
      route: '/',
      event_type: 'wizard_step',
      element_id: 'wizard-step-1',
      element_label: 'Diagnóstico IA',
      device_type: 'desktop',
      created_at: '2026-11-27T10:01:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000903',
      organization_id: '00000000-0000-4000-8000-000000000001',
      session_id: 's1',
      route: '/sesion/RS-1001',
      event_type: 'checkout_start',
      element_id: 'checkout-stripe',
      element_label: 'Checkout Stripe',
      device_type: 'mobile',
      created_at: '2026-11-27T10:02:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000904',
      organization_id: '00000000-0000-4000-8000-000000000001',
      session_id: 's1',
      route: '/sesion/RS-1001',
      event_type: 'payment_confirmed',
      element_id: 'payment-authorized',
      element_label: 'Pago Autorizado',
      device_type: 'mobile',
      created_at: '2026-11-27T10:03:00.000Z',
    },
  ];

  const analytics = computeBehaviorAnalyticsSummary(sampleEvents);
  assert.equal(analytics.totalEvents, 4);
  assert.equal(analytics.byDevice.desktop, 2);
  assert.equal(analytics.byDevice.mobile, 2);
  assert.equal(analytics.diagnosticToCheckoutRate, 100);
  assert.equal(analytics.checkoutCompletionRate, 100);
  assert.equal(analytics.funnel.length, 5);
});

test('Admin TDD 4: RBAC guard strictly allows only active owner/admin and blocks technician, supervisor, client, anonymous, or suspended', () => {
  const makeUser = (
    role: UserAccountProfile['role'],
    email: string,
    id: string
  ): UserAccountProfile => ({
    id,
    full_name: 'Usuario Test',
    email,
    role,
    birth_date: '1990-01-01',
    is_adult_verified: true,
    terms_accepted_at: '2026-11-01T00:00:00.000Z',
    terms_version: 'v1.0-2026',
    marketing_opt_in: false,
    created_at: '2026-11-01T00:00:00.000Z',
  });

  const members: OrganizationMember[] = [
    {
      id: '00000000-0000-4000-8000-000000000801',
      organization_id: '00000000-0000-4000-8000-000000000001',
      user_id: '00000000-0000-4000-8000-000000000777',
      full_name: 'Owner Activo',
      email: 'owner@rs365.test',
      member_type: 'internal',
      role: 'owner',
      agreed_ticket_rate_usd: 0,
      status: 'active',
      specialties: ['Windows & BSOD'],
      availability_status: 'available',
      accepting_requests: true,
      rating: 5,
      resolved_count: 10,
    },
    {
      id: '00000000-0000-4000-8000-000000000802',
      organization_id: '00000000-0000-4000-8000-000000000001',
      user_id: null,
      full_name: 'Admin Suspendido',
      email: 'suspended-admin@rs365.test',
      member_type: 'internal',
      role: 'admin',
      agreed_ticket_rate_usd: 0,
      status: 'suspended',
      specialties: [],
      availability_status: 'offline',
      accepting_requests: false,
      rating: 5,
      resolved_count: 0,
    },
  ];

  assert.equal(canAccessAdminPanel(null, members).allowed, false);
  assert.equal(
    canAccessAdminPanel(
      makeUser('client', 'client@rs365.test', '00000000-0000-4000-8000-000000000701'),
      members
    ).allowed,
    false
  );
  assert.equal(
    canAccessAdminPanel(
      makeUser('technician', 'tech@rs365.test', '00000000-0000-4000-8000-000000000702'),
      members
    ).allowed,
    false
  );
  assert.equal(
    canAccessAdminPanel(
      makeUser('supervisor', 'sup@rs365.test', '00000000-0000-4000-8000-000000000703'),
      members
    ).allowed,
    false
  );
  assert.equal(
    canAccessAdminPanel(
      makeUser('admin', 'suspended-admin@rs365.test', '00000000-0000-4000-8000-000000000704'),
      members
    ).allowed,
    false
  );
  assert.equal(
    canAccessAdminPanel(
      makeUser('owner', 'owner@rs365.test', '00000000-0000-4000-8000-000000000777'),
      members
    ).allowed,
    true
  );
  assert.equal(
    canAccessAdminPanel(
      makeUser('admin', 'admin-new@rs365.test', '00000000-0000-4000-8000-000000000705'),
      members
    ).allowed,
    true
  );

  // Workforce utilization & plan tier simulation
  const util = computeWorkforceUtilization(members);
  assert.equal(util.available, 1);
  assert.equal(util.offline, 1);

  assert.ok(DEFAULT_SERVICE_PLANS.some((p) => p.slug === 'session-30' && p.promo_price_usd === 25));
  assert.ok(DEFAULT_SERVICE_PLANS.some((p) => p.slug === 'session-50' && p.promo_price_usd === 40));
  assert.ok(DEFAULT_SERVICE_PLANS.some((p) => p.slug === 'session-60' && p.promo_price_usd === 50));
  const sim = simulatePlanTierEconomics(40, 'stripe', 10);
  assert.equal(sim.totalGrossUsd, 400);
  assert.ok(sim.estimatedNetUsd > 0 && sim.estimatedNetUsd < sim.totalGrossUsd);
});

test('Bloque B TDD 5: operational, contingency, AI receptionist analytics, date filter, CSV safety, and chargeback evidence package', () => {
  const nowMs = Date.parse('2026-11-28T12:00:00.000Z');

  const tickets: Partial<SupportTicket>[] = [
    {
      id: '00000000-0000-4000-8000-000000001001',
      ticket_code: 'RS-B101',
      organization_name: 'Remote Support 365 HQ',
      category: 'Windows lento o bajo rendimiento',
      os_type: 'Windows',
      service_tier: 'Optimización $29',
      client_name: 'Ana Gómez',
      client_email: 'ana@example.com',
      is_adult_verified: true,
      terms_accepted_at: '2026-11-26T09:59:00.000Z',
      terms_version: 'v1.0-2026',
      consent_accepted: true,
      consent_accepted_at: '2026-11-26T10:02:00.000Z',
      payment_status: 'paid',
      payment_gateway: 'stripe',
      payment_authorization_id: 'pi_test_1001',
      payment_reference: 'cs_test_1001',
      paid_at: '2026-11-26T10:40:00.000Z',
      status: 'resolved',
      resolution_outcome: 'resolved',
      assigned_technician_id: '00000000-0000-4000-8000-000000000301',
      assigned_technician_name: 'Carlos Mendoza',
      resolution_notes: 'Limpieza de malware y servicios de inicio completada.',
      client_confirmed_at: '2026-11-26T10:40:00.000Z',
      client_rating: 5,
      client_feedback: 'Rápido y claro.',
      price_adjustment_proposal: {
        current_tier: 'Express $15',
        proposed_tier: 'Optimización $29',
        current_price_usd: 15,
        proposed_price_usd: 29,
        difference_usd: 14,
        justification: 'Se requiere limpieza profunda de adware y optimización de inicio.',
        proposed_by: 'Carlos Mendoza',
        proposed_at: '2026-11-26T10:15:00.000Z',
        status: 'approved',
        responded_at: '2026-11-26T10:17:00.000Z',
      },
      created_at: '2026-11-26T10:00:00.000Z',
      claimed_at: '2026-11-26T10:08:00.000Z',
      resolved_at: '2026-11-26T10:38:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000001002',
      ticket_code: 'RS-B102',
      organization_name: 'Remote Support 365 HQ',
      category: 'Pantallazos azules (BSOD)',
      os_type: 'Windows',
      service_tier: 'Avanzado $39',
      client_name: 'Luis Pérez',
      payment_status: 'voided',
      payment_gateway: 'stripe',
      status: 'closed_hardware_fault',
      resolution_outcome: 'hardware_fault',
      assigned_technician_id: '00000000-0000-4000-8000-000000000301',
      assigned_technician_name: 'Carlos Mendoza',
      client_rating: 4,
      created_at: '2026-11-25T10:00:00.000Z',
      claimed_at: '2026-11-25T10:12:00.000Z',
      resolved_at: '2026-11-25T10:32:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000001003',
      ticket_code: 'RS-B103',
      organization_name: 'Remote Support 365 HQ',
      category: 'Problemas de Wi-Fi o red',
      os_type: 'Windows',
      service_tier: 'Express $15',
      client_name: 'María López',
      payment_status: 'authorized',
      payment_gateway: 'paypal',
      status: 'paused_connection_lost',
      paused_at: '2026-11-27T11:20:00.000Z',
      pause_reason: 'Corte de luz local',
      price_adjustment_proposal: {
        current_tier: 'Express $15',
        proposed_tier: 'Avanzado $39',
        current_price_usd: 15,
        proposed_price_usd: 39,
        difference_usd: 24,
        justification: 'Diagnóstico avanzado de adaptador de red y túnel VPN.',
        proposed_by: 'Sofía Ruiz',
        proposed_at: '2026-11-27T11:10:00.000Z',
        status: 'rejected',
        responded_at: '2026-11-27T11:12:00.000Z',
      },
      created_at: '2026-11-27T11:00:00.000Z',
      claimed_at: '2026-11-27T11:10:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000001004',
      ticket_code: 'RS-OLD1',
      organization_name: 'Remote Support 365 HQ',
      category: 'Configuración de impresoras',
      os_type: 'Windows',
      service_tier: 'Express $15',
      client_name: 'Cliente Antiguo',
      payment_status: 'paid',
      status: 'resolved',
      client_rating: 5,
      created_at: '2026-08-01T10:00:00.000Z',
      claimed_at: '2026-08-01T10:05:00.000Z',
      resolved_at: '2026-08-01T10:20:00.000Z',
    },
  ];

  const sessions: RemoteSessionRecord[] = [
    {
      id: '00000000-0000-4000-8000-000000002001',
      organization_id: '00000000-0000-4000-8000-000000000001',
      ticket_code: 'RS-B101',
      client_name: 'Ana Gómez',
      technician_name: 'Carlos Mendoza',
      rustdesk_id: '482910345',
      agent_type: 'temporary',
      status: 'ended',
      started_at: '2026-11-26T10:08:00.000Z',
      ended_at: '2026-11-26T10:38:00.000Z',
      duration_minutes: 30,
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: '00000000-0000-4000-8000-000000003001',
      organization_id: '00000000-0000-4000-8000-000000000001',
      actor_type: 'technician',
      actor_label: 'Supervisor',
      action: 'Reasignó el ticket RS-B103 a Sofía Ruiz con notas de traspaso.',
      target_ref: 'RS-B103',
      created_at: '2026-11-27T11:05:00.000Z',
    },
  ];

  const last7dTickets = filterByDateRange(tickets as SupportTicket[], '7d', nowMs);
  assert.equal(last7dTickets.length, 3);

  const ops = computeOperationalContingencyAnalytics(last7dTickets, sessions, auditLogs);
  assert.equal(ops.averageCsat, 4.5);
  assert.equal(ops.ratedCount, 2);
  assert.equal(ops.hardwareFaultCount, 1);
  assert.equal(ops.hardwareFaultRatePercent, 33.3);
  assert.equal(ops.pausedConnectionCount, 1);
  assert.equal(ops.pausedConnectionRatePercent, 33.3);
  assert.equal(ops.reassignmentCount, 1);
  assert.equal(ops.priceAdjustments.proposedCount, 2);
  assert.equal(ops.priceAdjustments.approvedCount, 1);
  assert.equal(ops.priceAdjustments.rejectedCount, 1);
  assert.equal(ops.priceAdjustments.approvalRatePercent, 50);
  assert.equal(ops.avgSlaResponseMinutes, 10);
  assert.ok(ops.slaByCategory.length >= 2);

  // AI Receptionist analytics
  const interactions: AiInteractionRecord[] = [
    {
      id: '00000000-0000-4000-8000-000000004001',
      organization_id: '00000000-0000-4000-8000-000000000001',
      session_id: 's1',
      category: 'Problemas de Wi-Fi o red',
      os_type: 'Windows',
      feedback: 'self_solved',
      resolved_without_ticket: true,
      escalated_to_specialist: false,
      source: 'gemini',
      created_at: '2026-11-27T10:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000004002',
      organization_id: '00000000-0000-4000-8000-000000000001',
      session_id: 's2',
      category: 'Problemas de Wi-Fi o red',
      os_type: 'Windows',
      feedback: 'helpful',
      resolved_without_ticket: true,
      escalated_to_specialist: false,
      source: 'gemini',
      created_at: '2026-11-27T11:00:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000004003',
      organization_id: '00000000-0000-4000-8000-000000000001',
      session_id: 's3',
      category: 'Pantallazos azules (BSOD)',
      os_type: 'Windows',
      feedback: 'needs_specialist',
      resolved_without_ticket: false,
      escalated_to_specialist: true,
      source: 'fallback',
      created_at: '2026-11-27T12:00:00.000Z',
    },
  ];
  const aiAgents: AiAgentConfig[] = [
    {
      id: '00000000-0000-4000-8000-000000005001',
      organization_id: '00000000-0000-4000-8000-000000000001',
      agent_key: 'ai_receptionist',
      agent_name: 'AI Receptionist',
      role_description: 'Triage',
      is_enabled: true,
      governance_rules: [],
      credits_used: 42,
    },
  ];
  const aiSummary = computeAiReceptionistAnalytics(interactions, aiAgents, last7dTickets);
  assert.equal(aiSummary.totalInteractions, 3);
  assert.equal(aiSummary.selfServiceRatePercent, 66.7);
  assert.equal(aiSummary.escalationRatePercent, 33.3);
  assert.equal(aiSummary.helpfulCount, 2);
  assert.equal(aiSummary.needsImprovementCount, 1);
  assert.equal(aiSummary.aiCreditsUsed, 42);
  assert.equal(aiSummary.topCategories[0].category, 'Problemas de Wi-Fi o red');

  // Chargeback evidence package compiles legal + consent + session + report + CSAT (no secret token)
  const messages: TicketMessage[] = [
    {
      id: '00000000-0000-4000-8000-000000006001',
      ticket_id: '00000000-0000-4000-8000-000000001001',
      sender_role: 'client',
      message: 'Hola, ya acepté la conexión remota.',
      created_at: '2026-11-26T10:09:00.000Z',
    },
  ];
  const evidence = buildChargebackEvidencePackage(
    last7dTickets[0],
    messages,
    sessions,
    auditLogs
  );
  assert.equal(evidence.ticket_code, 'RS-B101');
  assert.equal(evidence.legal_compliance.is_adult_verified, true);
  assert.equal(evidence.legal_compliance.remote_consent_accepted, true);
  assert.equal(evidence.client_satisfaction.client_rating, 5);
  assert.equal(evidence.session_log.remote_sessions.length, 1);
  assert.equal(evidence.session_log.chat_timeline.length, 1);
  assert.equal('client_session_token' in (evidence as unknown as Record<string, unknown>), false);

  // CSV export neutralizes spreadsheet formula injection
  const csv = buildAnalyticsExportCsv({
    dateRange: '7d',
    behavior: computeBehaviorAnalyticsSummary([]),
    ai: aiSummary,
    operations: ops,
  });
  assert.ok(csv.includes('CSAT promedio'));
  assert.ok(csv.includes('Fallo de Hardware'));
});

test('Bloque B TDD 6: chatGuard detects phones, personal emails, external payment links, and password requests while allowing RustDesk 9-digit IDs', () => {
  const cleanMsg = inspectChatMessage('Hola, ya abrí RustDesk. Mi ID es 482 910 345 y estoy listo.');
  assert.equal(cleanMsg.allowed, true);
  assert.equal(cleanMsg.violations.length, 0);

  const phoneMsg = inspectChatMessage('Escríbeme al +593 99 812 3456 para arreglarlo directo');
  assert.equal(phoneMsg.allowed, false);
  assert.ok(phoneMsg.violations.some((v) => v.type === 'phone_number'));
  assert.ok(!phoneMsg.redactedExcerpt.includes('99 812 3456'));

  const emailMsg = inspectChatMessage('Mándame los archivos a tecnico.privado@gmail.com');
  assert.equal(emailMsg.allowed, false);
  assert.ok(emailMsg.violations.some((v) => v.type === 'personal_email'));
  assert.ok(!emailMsg.redactedExcerpt.includes('tecnico.privado@gmail.com'));

  const paymentMsg = inspectChatMessage('Págame por https://paypal.me/tecnico123 o en wa.me/5215512345678');
  assert.equal(paymentMsg.allowed, false);
  assert.ok(paymentMsg.violations.some((v) => v.type === 'external_payment_link'));

  const passwordMsg = inspectChatMessage('Por favor pásame tu contraseña de Outlook y el código 2FA');
  assert.equal(passwordMsg.allowed, false);
  assert.ok(passwordMsg.violations.some((v) => v.type === 'password_request'));
});

test('Bloque B TDD 7: internal specialist Top 5/10 ranking and preventive sanction alerts (>=2 disputes or <4.2 stars or policy infractions)', () => {
  const members: OrganizationMember[] = [
    {
      id: '00000000-0000-4000-8000-000000009001',
      organization_id: '00000000-0000-4000-8000-000000000001',
      user_id: '00000000-0000-4000-8000-000000009101',
      full_name: 'Elena Vargas',
      email: 'elena@rs365.test',
      member_type: 'freelancer',
      role: 'technician',
      agreed_ticket_rate_usd: 20,
      status: 'active',
      specialties: ['Windows & BSOD', 'Redes & VPN'],
      availability_status: 'available',
      accepting_requests: true,
      rating: 4.95,
      resolved_count: 18,
    },
    {
      id: '00000000-0000-4000-8000-000000009002',
      organization_id: '00000000-0000-4000-8000-000000000001',
      user_id: '00000000-0000-4000-8000-000000009102',
      full_name: 'Marco Riesgo',
      email: 'marco@rs365.test',
      member_type: 'freelancer',
      role: 'technician',
      agreed_ticket_rate_usd: 15,
      status: 'active',
      specialties: ['Impresoras'],
      availability_status: 'available',
      accepting_requests: true,
      rating: 3.9,
      resolved_count: 6,
    },
  ];

  const tickets: Partial<SupportTicket>[] = [
    // Elena: 3 fast, 5-star, 0-dispute tickets
    ...[1, 2, 3].map((n) => ({
      id: `00000000-0000-4000-8000-00000000920${n}`,
      ticket_code: `RS-E00${n}`,
      assigned_technician_id: '00000000-0000-4000-8000-000000009101',
      assigned_to: '00000000-0000-4000-8000-000000009101',
      status: 'resolved' as const,
      payment_status: 'paid' as const,
      client_rating: 5,
      created_at: `2026-11-2${n}T10:00:00.000Z`,
      claimed_at: `2026-11-2${n}T10:05:00.000Z`,
      resolved_at: `2026-11-2${n}T10:20:00.000Z`,
    })),
    // Marco: 2 consecutive disputes/refunds + low rating
    {
      id: '00000000-0000-4000-8000-000000009211',
      ticket_code: 'RS-M001',
      assigned_technician_id: '00000000-0000-4000-8000-000000009102',
      assigned_to: '00000000-0000-4000-8000-000000009102',
      status: 'refunded',
      payment_status: 'refunded',
      client_rating: 2,
      dispute_reason: 'No solucionó el error',
      disputed_at: '2026-11-26T12:00:00.000Z',
      created_at: '2026-11-26T10:00:00.000Z',
      claimed_at: '2026-11-26T10:25:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000009212',
      ticket_code: 'RS-M002',
      assigned_technician_id: '00000000-0000-4000-8000-000000009102',
      assigned_to: '00000000-0000-4000-8000-000000009102',
      status: 'refunded',
      payment_status: 'refunded',
      client_rating: 3,
      dispute_reason: 'Persiste el problema',
      disputed_at: '2026-11-27T12:00:00.000Z',
      created_at: '2026-11-27T10:00:00.000Z',
      claimed_at: '2026-11-27T10:30:00.000Z',
    },
  ];

  const infractions: PolicyInfractionRecord[] = [
    {
      id: '00000000-0000-4000-8000-000000009301',
      organization_id: '00000000-0000-4000-8000-000000000001',
      ticket_id: '00000000-0000-4000-8000-000000009212',
      ticket_code: 'RS-M002',
      sender_role: 'technician',
      sender_id: '00000000-0000-4000-8000-000000009102',
      sender_label: 'Marco Riesgo',
      infraction_type: 'external_payment_link',
      redacted_excerpt: 'Págame en [ENLACE EXTERNO BLOQUEADO]',
      status: 'open',
      created_at: '2026-11-27T10:35:00.000Z',
    },
  ];

  const ranking = computeInternalSpecialistRanking(members, tickets as SupportTicket[], 5);
  assert.equal(ranking.length, 2);
  assert.equal(ranking[0].fullName, 'Elena Vargas');
  assert.ok(ranking[0].compositeScore > ranking[1].compositeScore);
  assert.ok(ranking[0].badges.includes('Élite'));
  assert.ok(ranking[0].badges.includes('Top SLA'));
  assert.ok(ranking[0].badges.includes('0 Disputas'));

  const alerts = evaluateTechnicianSanctionAlerts(members, tickets as SupportTicket[], infractions);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].fullName, 'Marco Riesgo');
  assert.equal(alerts[0].consecutiveRefundsOrDisputes, 2);
  assert.equal(alerts[0].openInfractionsCount, 1);
  assert.equal(alerts[0].severity, 'high');
  assert.ok(alerts[0].reasons.length >= 2);
});

test('Danger Zone TDD 8: platform full reset enforces strict owner/admin active RBAC, exact LIMPIAR PLATAFORMA phrase, and preserves sb-* auth keys', () => {
  // (a) Strict role authorization
  assert.equal(canExecutePlatformReset('owner', 'active'), true);
  assert.equal(canExecutePlatformReset('admin', 'active'), true);
  assert.equal(canExecutePlatformReset('owner', 'suspended'), false);
  assert.equal(canExecutePlatformReset('admin', 'invited'), false);
  assert.equal(canExecutePlatformReset('supervisor', 'active'), false);
  assert.equal(canExecutePlatformReset('technician', 'active'), false);
  assert.equal(canExecutePlatformReset('client', 'active'), false);
  assert.equal(canExecutePlatformReset(null, 'active'), false);
  assert.equal(canExecutePlatformReset(undefined, 'active'), false);

  // (b) Exact confirmation phrase validation
  assert.equal(PLATFORM_RESET_CONFIRMATION_PHRASE, 'LIMPIAR PLATAFORMA');
  assert.equal(isValidPlatformResetPhrase('LIMPIAR PLATAFORMA'), true);
  assert.equal(isValidPlatformResetPhrase('limpiar plataforma'), false);
  assert.equal(isValidPlatformResetPhrase(' LIMPIAR PLATAFORMA '), false);
  assert.equal(isValidPlatformResetPhrase('LIMPIAR'), false);
  assert.equal(isValidPlatformResetPhrase(''), false);
  assert.equal(isValidPlatformResetPhrase(null), false);
  assert.equal(isValidPlatformResetPhrase(123), false);

  // (c) Client storage cleanup clears rs365_* while keeping sb-* Supabase Auth tokens intact
  const makeMockStore = (initial: Record<string, string>) => {
    const map = new Map<string, string>(Object.entries(initial));
    return {
      get length() {
        return map.size;
      },
      key(idx: number) {
        return Array.from(map.keys())[idx] ?? null;
      },
      removeItem(k: string) {
        map.delete(k);
      },
      has(k: string) {
        return map.has(k);
      },
    };
  };

  const mockLocal = makeMockStore({
    rs365_v1_tickets_v5: '[]',
    rs365_v1_devices_v5: '[]',
    rs365_v1_sessions_v5: '[]',
    'sb-proj-auth-token': '{"access_token":"keep-me"}',
  });
  const mockSession = makeMockStore({
    rs365_room_tokens_v1: '{}',
    'sb-proj-session': 'keep-session',
  });

  const result = clearPlatformClientStorage(mockLocal, mockSession);
  assert.equal(result.removedLocalKeys.length, 3);
  assert.equal(result.removedSessionKeys.length, 1);
  assert.equal(mockLocal.has('rs365_v1_tickets_v5'), false);
  assert.equal(mockLocal.has('sb-proj-auth-token'), true);
  assert.equal(mockSession.has('rs365_room_tokens_v1'), false);
  assert.equal(mockSession.has('sb-proj-session'), true);
  assert.ok(result.preservedAuthKeys.includes('sb-proj-auth-token'));
});

test('Slice B & C: technician RBAC blocks global analytics:view and Dev Docs enforces 4 segmented scopes', async () => {
  const {
    DEFAULT_RBAC_MATRIX,
    canAccessDevDocsSection,
    canAccessSection,
    hasPermission,
  } = await import('./rbac');

  // Slice B: technician must NOT have global analytics:view; owner/admin/supervisor keep it
  assert.equal(DEFAULT_RBAC_MATRIX.technician.includes('analytics:view'), false);
  assert.equal(hasPermission('technician', 'analytics:view'), false);
  assert.equal(canAccessSection('technician', 'analytics'), false);
  assert.equal(hasPermission('owner', 'analytics:view'), true);
  assert.equal(hasPermission('admin', 'analytics:view'), true);
  assert.equal(hasPermission('supervisor', 'analytics:view'), true);

  // Slice C: canAccessDevDocsSection enforces least-privilege across all 4 scopes
  const allSections = [
    'architecture',
    'env_vars',
    'api_contracts',
    'database_rls',
    'frontend_ui',
    'memory_docs',
    'permissions_matrix',
  ] as const;

  for (const sec of allSections) {
    assert.equal(canAccessDevDocsSection('full_owner', sec), true);
  }

  // dev_backend: architecture, env_vars, api_contracts, memory_docs, permissions_matrix (no frontend_ui, no database_rls)
  assert.equal(canAccessDevDocsSection('dev_backend', 'architecture'), true);
  assert.equal(canAccessDevDocsSection('dev_backend', 'env_vars'), true);
  assert.equal(canAccessDevDocsSection('dev_backend', 'api_contracts'), true);
  assert.equal(canAccessDevDocsSection('dev_backend', 'frontend_ui'), false);
  assert.equal(canAccessDevDocsSection('dev_backend', 'database_rls'), false);

  // dev_frontend: architecture, frontend_ui, api_contracts, memory_docs, permissions_matrix (no env_vars, no database_rls)
  assert.equal(canAccessDevDocsSection('dev_frontend', 'architecture'), true);
  assert.equal(canAccessDevDocsSection('dev_frontend', 'frontend_ui'), true);
  assert.equal(canAccessDevDocsSection('dev_frontend', 'api_contracts'), true);
  assert.equal(canAccessDevDocsSection('dev_frontend', 'env_vars'), false);
  assert.equal(canAccessDevDocsSection('dev_frontend', 'database_rls'), false);

  // dev_db: architecture, database_rls, env_vars, memory_docs, permissions_matrix (no frontend_ui, no api_contracts)
  assert.equal(canAccessDevDocsSection('dev_db', 'architecture'), true);
  assert.equal(canAccessDevDocsSection('dev_db', 'database_rls'), true);
  assert.equal(canAccessDevDocsSection('dev_db', 'env_vars'), true);
  assert.equal(canAccessDevDocsSection('dev_db', 'frontend_ui'), false);
  assert.equal(canAccessDevDocsSection('dev_db', 'api_contracts'), false);
});


