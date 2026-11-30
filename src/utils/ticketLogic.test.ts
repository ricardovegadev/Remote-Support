import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FEATURE_FLAGS } from '../config/features';
import { DEFAULT_SERVICE_PLANS } from './adminLogic';
import {
  canAccessSection,
  canChangeTeamMemberRole,
  canInviteTeamRole,
  canManageMemberRole,
  canToggleTeamMemberStatus,
  hasPermission,
} from './rbac';
import { computeOperationalTelemetry } from './telemetryLogic';
import {
  applyBusinessConfigFromServer,
  buildServerBusinessConfig,
  computeNetCommissionBreakdown,
  getActiveBusinessConfig,
} from '../config/businessConfig';
import {
  PRICING_CONFIG,
  formatUsd,
  getFromBasePriceCopy,
  getSpecialistCommissionPercent,
  getTimePlanPriceUsd,
} from '../config/pricing';
import {
  ADULT_RESTRICTION_ERROR,
  buildRustDeskDeepLink,
  buildTechnicalResolutionSummary,
  calculateAgeFromBirthDate,
  calculateNetTechnicianPayout,
  canClaimTicket,
  canOperatorReadTicketPii,
  CATEGORY_OPTIONS,
  computeAverageResponseMinutes,
  computeDashboardMetrics,
  computeUpdatedTechnicianRating,
  createTicketFromDraft,
  estimateGatewayFeeUsd,
  formatCategoryForOs,
  formatElapsedSessionDuration,
  formatPublicTechnicianShortName,
  formatRustDeskId,
  generateTicketCode,
  getClientRatingLabel,
  getInitials,
  getOsCompatibleCategory,
  getPaymentStatusLabel,
  getRustDeskInstallerUrl,
  getServiceTierPriceUsd,
  getSuggestedTierForCategory,
  getTechnicianCommissionTier,
  getTicketStatusLabel,
  hydrateRedactedPoolTicket,
  isAdultBirthDate,
  isValidUuid,
  LEGAL_TERMS_VERSION,
  matchTechnicianForTicket,
  NDA_CLIENT_VERSION,
  NDA_TECH_VERSION,
  normalizeRustDeskId,
  OFFICIAL_RUSTDESK_RELEASES_URL,
  parseAppRoute,
  projectUnassignedPoolTicket,
  shouldRedirectLegacySpecialistsPath,
  sortTicketsByUrgencyAndSla,
  TECHNICIAN_COMMISSION_TIERS,
  validateRegistrationPassword,
  validateRustDeskId,
  validateStep1,
  validateStep2,
  validateStep3,
} from './ticketLogic';
import {
  buildKycFileReference,
  findSpecialistCountry,
  KYC_MAX_FILE_BYTES,
  validateKycFile,
} from './kycValidation';
import {
  ASSESSMENT_DURATION_SECONDS,
  TECHNICIAN_ASSESSMENT_QUESTIONS,
} from './techEvaluation';
import {
  evaluateTechnicianAssessment,
  TECH_ASSESSMENT_ANSWER_KEY,
} from '../server/techAssessmentKey';
import type { SupportTicket, WizardDraft } from '../types/support';

test('generateTicketCode produces RS-XXXX format', () => {
  const code = generateTicketCode(() => 0.5);
  assert.match(code, /^RS-\d{4}$/);
});

test('getInitials generates distinct initials using first and last word', () => {
  assert.equal(getInitials('Empresa demostrativa A'), 'EA');
  assert.equal(getInitials('Empresa demostrativa B'), 'EB');
  assert.equal(getInitials('Cliente demostrativo C'), 'CC');
  assert.equal(getInitials('Carlos Mendoza'), 'CM');
  assert.equal(getInitials('Soporte'), 'SO');
});

test('RustDesk ID normalization, formatting, validation, and deep link', () => {
  assert.equal(normalizeRustDeskId('123 456 7899'), '123456789');
  assert.equal(formatRustDeskId('123456789'), '123 456 789');
  assert.equal(validateRustDeskId('12345').valid, false);
  assert.equal(validateRustDeskId('123 456 789').valid, true);
  assert.equal(
    buildRustDeskDeepLink('123 456 789'),
    'rustdesk://connection/new/123456789'
  );
  assert.equal(buildRustDeskDeepLink(null), null);
});

test('wizard step validations catch missing or malformed inputs', () => {
  const emptyDraft: WizardDraft = {
    step: 1,
    category: null,
    operatingSystem: null,
    serviceTier: 'Express $15',
    description: '',
    clientName: '',
    clientEmail: '',
  };

  assert.equal(validateStep1(emptyDraft).valid, false);
  assert.equal(validateStep1({ ...emptyDraft, category: 'Impresoras' }).valid, true);
  assert.equal(validateStep2(emptyDraft).valid, false);
  assert.equal(
    validateStep2({
      ...emptyDraft,
      operatingSystem: 'Mac',
      description: 'Impresora HP no responde desde esta mañana en macOS',
    }).valid,
    true
  );
  assert.equal(
    validateStep3({ ...emptyDraft, clientName: 'A', clientEmail: 'mal' }).valid,
    false
  );
  // Under-18 user must be blocked
  const under18Result = validateStep3({
    ...emptyDraft,
    clientName: 'Laura Mendoza',
    clientEmail: 'laura@estudio.ec',
    birthDate: '2012-06-15',
    termsAccepted: true,
  });
  assert.equal(under18Result.valid, false);
  assert.equal(under18Result.errors.birthDate, ADULT_RESTRICTION_ERROR);

  // Unchecked terms must be blocked
  const noTermsResult = validateStep3({
    ...emptyDraft,
    clientName: 'Laura Mendoza',
    clientEmail: 'laura@estudio.ec',
    birthDate: '1992-05-14',
    termsAccepted: false,
  });
  assert.equal(noTermsResult.valid, false);

  assert.equal(
    validateStep3({
      ...emptyDraft,
      clientName: 'Laura Mendoza',
      clientEmail: 'laura@estudio.ec',
      birthDate: '1992-05-14',
      termsAccepted: true,
    }).valid,
    true
  );
});

test('calculateAgeFromBirthDate and isAdultBirthDate enforce strict +18 boundary', () => {
  const ref = new Date(Date.UTC(2026, 10, 18)); // 2026-11-18
  assert.equal(calculateAgeFromBirthDate('2008-11-18', ref), 18);
  assert.equal(isAdultBirthDate('2008-11-18', ref), true);
  assert.equal(calculateAgeFromBirthDate('2008-11-19', ref), 17);
  assert.equal(isAdultBirthDate('2008-11-19', ref), false);
  assert.equal(calculateAgeFromBirthDate('2026-02-30', ref), null);
  assert.equal(calculateAgeFromBirthDate('2027-01-01', ref), null);
});

test('createTicketFromDraft, computeDashboardMetrics, and computeAverageResponseMinutes calculate KPIs accurately', () => {
  const t1 = createTicketFromDraft(
    {
      step: 3,
      category: 'Redes/Wi-Fi',
      operatingSystem: 'Windows',
      serviceTier: 'Express $15',
      description: 'VPN corporativa falla al autenticar desde casa',
      clientName: 'Carlos Andrade',
      clientEmail: 'Carlos@Empresa.com',
      birthDate: '1990-03-22',
      termsAccepted: true,
      marketingOptIn: false,
    },
    { nowIso: '2026-11-13T10:00:00.000Z', randomFn: () => 0.42 }
  );

  assert.match(t1.ticket_code, /^RS-\d{4}$/);
  assert.equal(t1.status, 'waiting_payment');
  assert.equal(t1.payment_status, 'pending');
  assert.equal(t1.is_adult_verified, true);
  assert.equal(t1.terms_version, LEGAL_TERMS_VERSION);
  assert.equal(t1.terms_accepted_at, '2026-11-13T10:00:00.000Z');
  assert.equal(t1.marketing_opt_in, false);
  assert.equal(getServiceTierPriceUsd('Avanzado $39'), 39);
  assert.equal(canClaimTicket(t1), true);

  const claimedTicket: SupportTicket = {
    ...t1,
    id: '11111111-1111-4111-8111-111111111191',
    ticket_code: 'RS-9001',
    service_tier: 'Optimización $29',
    payment_status: 'paid',
    status: 'in_progress',
    assigned_to: '30000000-0000-4000-8000-000000000001',
    assigned_technician_id: '30000000-0000-4000-8000-000000000001',
    assigned_technician_name: 'Carlos Mendoza',
    created_at: '2026-11-13T09:00:00.000Z',
    claimed_at: '2026-11-13T09:02:00.000Z',
  };
  assert.equal(canClaimTicket(claimedTicket), false);

  const resolvedTicket: SupportTicket = {
    ...t1,
    id: '11111111-1111-4111-8111-111111111192',
    ticket_code: 'RS-9002',
    service_tier: 'Avanzado $39',
    payment_status: 'paid',
    status: 'resolved',
    created_at: '2026-11-13T08:00:00.000Z',
    claimed_at: '2026-11-13T08:04:00.000Z',
  };
  assert.equal(canClaimTicket(resolvedTicket), false);

  const sampleTickets: SupportTicket[] = [t1, claimedTicket, resolvedTicket];

  const metrics = computeDashboardMetrics(sampleTickets, '2026-11-13T12:00:00.000Z');
  assert.equal(metrics.pendingCount, 1);
  assert.equal(metrics.activeSessionsCount, 1);
  assert.equal(metrics.resolvedTodayCount, 1);
  assert.equal(metrics.revenueUsd, 68);

  const avgResponse = computeAverageResponseMinutes(sampleTickets);
  assert.equal(avgResponse.minutes, 3);
  assert.equal(avgResponse.formatted, '3.0 min');
  assert.equal(avgResponse.sampleCount, 2);

  const noResponseData = computeAverageResponseMinutes([t1], [
    {
      id: '00000000-0000-4000-8000-000000000199',
      organization_id: '00000000-0000-4000-8000-000000000001',
      ticket_code: t1.ticket_code,
      client_name: t1.client_name,
      technician_name: 'Carlos Mendoza',
      rustdesk_id: '123456789',
      agent_type: 'temporary',
      status: 'active',
      started_at: '2026-11-13T10:05:00.000Z',
      ended_at: null,
      duration_minutes: 45,
    },
  ]);
  assert.equal(noResponseData.minutes, null);
  assert.equal(noResponseData.formatted, 'Sin datos');
  assert.equal(noResponseData.sampleCount, 0);

  const summaryWithPrev = buildTechnicalResolutionSummary(t1, 'Se reinstaló perfil VPN.', true);
  assert.match(summaryWithPrev, /Se reinstaló perfil VPN\./);
  assert.match(summaryWithPrev, /Recomendación preventiva:/);

  const summaryWithoutPrev = buildTechnicalResolutionSummary(t1, 'Se reinstaló perfil VPN.', false);
  assert.equal(summaryWithoutPrev.includes('Recomendación preventiva:'), false);
});

test('parseAppRoute resolves /, /dashboard, /portal, and /sesion/[ticket_code]', () => {
  assert.deepEqual(parseAppRoute('/'), { view: 'landing', ticketCode: null });
  assert.deepEqual(parseAppRoute('/portal'), { view: 'landing', ticketCode: null });
  assert.deepEqual(parseAppRoute('/dashboard'), { view: 'tech_portal', ticketCode: null });
  assert.deepEqual(parseAppRoute('/ruta-inexistente'), { view: 'landing', ticketCode: null });
  assert.deepEqual(parseAppRoute('/sesion/rs-8492'), {
    view: 'connection_room',
    ticketCode: 'RS-8492',
  });
});

test('isValidUuid validates RFC 4122 UUIDs and rejects legacy string IDs', () => {
  assert.equal(isValidUuid('00000000-0000-4000-8000-000000000001'), true);
  assert.equal(isValidUuid('11111111-1111-4111-8111-111111111107'), true);
  assert.equal(isValidUuid('org-rs365-hq'), false);
  assert.equal(isValidUuid('tech-lead-01'), false);
  assert.equal(isValidUuid(null), false);
});

test('getRustDeskInstallerUrl uses configured custom env URLs or /api/rustdesk/official-download fallback', () => {
  assert.equal(
    getRustDeskInstallerUrl('Windows', 'temporary', {}),
    '/api/rustdesk/official-download?os=Windows'
  );
  assert.equal(
    getRustDeskInstallerUrl('Mac', 'temporary', {
      macUrl: OFFICIAL_RUSTDESK_RELEASES_URL,
    }),
    '/api/rustdesk/official-download?os=Mac'
  );
  assert.equal(
    getRustDeskInstallerUrl('Windows', 'temporary', {
      windowsUrl: 'https://cdn.remotesupport365.com/rustdesk-win.exe',
      macUrl: 'https://cdn.remotesupport365.com/rustdesk-mac.dmg',
    }),
    'https://cdn.remotesupport365.com/rustdesk-win.exe'
  );
  assert.equal(
    getRustDeskInstallerUrl('Mac', 'installed', {
      windowsUrl: 'https://cdn.remotesupport365.com/rustdesk-win.exe',
      macUrl: 'https://cdn.remotesupport365.com/rustdesk-mac.dmg',
    }),
    'https://cdn.remotesupport365.com/rustdesk-mac.dmg'
  );
  assert.equal(
    getRustDeskInstallerUrl('Linux', 'temporary', {}),
    '/api/rustdesk/official-download?os=Linux'
  );
  assert.equal(
    getRustDeskInstallerUrl('Mobile', 'temporary', {}),
    '/api/rustdesk/official-download?os=Mobile'
  );
});

test('Phase 2 + PRICING_CONFIG: service tier pricing exposes real prices ($25/$40/$50 + historical fallback) without strikethrough regular prices', () => {
  const config = buildServerBusinessConfig();
  assert.equal(PRICING_CONFIG.baseTicketUsd, 25);
  assert.equal(PRICING_CONFIG.hardwareDiagnosticFeeUsd, 10);
  assert.equal(PRICING_CONFIG.hardwareDiagnosticFeeEnabled, false);
  assert.equal(formatUsd(25), '$25 USD');
  assert.equal(getFromBasePriceCopy('es'), 'Desde $25 USD');
  assert.equal(getFromBasePriceCopy('en'), 'From $25 USD');
  assert.equal(getTimePlanPriceUsd('session_30'), 25);
  assert.equal(getTimePlanPriceUsd('session_50'), 40);
  assert.equal(getTimePlanPriceUsd('session_60'), 50);

  assert.equal(getServiceTierPriceUsd('session_30'), 25);
  assert.equal(getServiceTierPriceUsd('session_50'), 40);
  assert.equal(getServiceTierPriceUsd('session_60'), 50);
  // Historical closed/existing tiers continue resolving deterministically
  assert.equal(getServiceTierPriceUsd('Express $15'), 15);
  assert.equal(getServiceTierPriceUsd('Optimización $29'), 29);
  assert.equal(getServiceTierPriceUsd('Avanzado $39'), 39);
  assert.equal(getServiceTierPriceUsd('Pyme Esencial $39/mes'), 39);
  assert.equal(getServiceTierPriceUsd('Pyme Corporativo $79/mes'), 79);
  for (const tier of config.serviceTiers) {
    assert.equal('regularPriceUsd' in tier, false);
    assert.equal('discountLabel' in tier, false);
  }
  for (const plan of config.pymePlans) {
    assert.equal('regularPriceUsd' in plan, false);
  }
});

test('createTicketFromDraft supports Pyme monthly plans with accurate $79/mes billing', () => {
  const pymeTicket = createTicketFromDraft(
    {
      step: 3,
      category: 'Otro',
      operatingSystem: 'Windows',
      serviceTier: 'Pyme Corporativo $79/mes',
      billingMode: 'pyme_monthly',
      description: 'Activación de monitoreo continuo para 15 estaciones',
      clientName: 'Clínica Central',
      clientEmail: 'ti@clinicacentral.ec',
      birthDate: '1988-09-10',
      termsAccepted: true,
      marketingOptIn: false,
    },
    { nowIso: '2026-11-18T10:00:00.000Z', randomFn: () => 0.25 }
  );

  assert.equal(pymeTicket.service_tier, 'Pyme Corporativo $79/mes');
  assert.equal(getServiceTierPriceUsd(pymeTicket.service_tier), 79);
  assert.equal(pymeTicket.billing_mode, 'pyme_monthly');
  assert.equal(pymeTicket.subscription_status, 'none');
  assert.equal(pymeTicket.agent_type, 'installed');
  assert.equal(pymeTicket.priority, 'high');
});

test('10-service launch catalog maps suggested time-session tiers accurately and preserves legacy categories', () => {
  assert.equal(CATEGORY_OPTIONS.length, 10);

  // session_30 ($25)
  assert.equal(getSuggestedTierForCategory('Aplicaciones que no arrancan'), 'session_30');
  assert.equal(getSuggestedTierForCategory('Problemas de Wi-Fi o red'), 'session_30');
  assert.equal(getSuggestedTierForCategory('Errores de Microsoft 365 y Outlook'), 'session_30');
  assert.equal(getSuggestedTierForCategory('Configuración de impresoras'), 'session_30');

  // session_50 ($40)
  assert.equal(getSuggestedTierForCategory('Windows lento o bajo rendimiento'), 'session_50');
  assert.equal(getSuggestedTierForCategory('Eliminación de malware y virus'), 'session_50');
  assert.equal(getSuggestedTierForCategory('Actualizaciones de Windows'), 'session_50');

  // session_60 ($50)
  assert.equal(getSuggestedTierForCategory('Pantallazos azules (BSOD)'), 'session_60');
  assert.equal(getSuggestedTierForCategory('Recuperación de archivos'), 'session_60');
  assert.equal(getSuggestedTierForCategory('VPN y acceso remoto'), 'session_60');

  // Retrocompatibilidad con categorías heredadas
  assert.equal(getSuggestedTierForCategory('Impresoras'), 'session_30');
  assert.equal(getSuggestedTierForCategory('Correo/Office'), 'session_30');
  assert.equal(getSuggestedTierForCategory('Sistema Operativo/Lentitud'), 'session_50');
  assert.equal(getSuggestedTierForCategory('Redes/Wi-Fi'), 'session_30');
  assert.equal(getSuggestedTierForCategory('Otro'), 'session_30');
});

test('createTicketFromDraft generates cryptographic 64-char hex client_session_token when randomFn is omitted', () => {
  const baseDraft: WizardDraft = {
    step: 3,
    category: 'Errores de Microsoft 365 y Outlook',
    operatingSystem: 'Windows',
    serviceTier: 'Express $15',
    billingMode: 'one_time',
    description: 'Outlook no sincroniza correos tras actualizar Windows',
    clientName: 'Ana Lucía Paredes',
    clientEmail: 'ana@empresa.ec',
    birthDate: '1991-04-12',
    termsAccepted: true,
    marketingOptIn: false,
  };

  const tA = createTicketFromDraft(baseDraft);
  const tB = createTicketFromDraft(baseDraft);

  assert.match(tA.client_session_token, /^[a-f0-9]{64}$/);
  assert.match(tB.client_session_token, /^[a-f0-9]{64}$/);
  assert.notEqual(tA.client_session_token, tB.client_session_token);
  assert.equal(tA.consent_accepted, false);
});

test('parseAppRoute resolves /red-especialistas and flags legacy specialist aliases for silent redirect', () => {
  assert.deepEqual(parseAppRoute('/red-especialistas'), {
    view: 'technician_apply',
    ticketCode: null,
  });
  assert.deepEqual(parseAppRoute('/red-especialistas/'), {
    view: 'technician_apply',
    ticketCode: null,
  });
  assert.deepEqual(parseAppRoute('/postular'), {
    view: 'technician_apply',
    ticketCode: null,
  });
  assert.deepEqual(parseAppRoute('/trabaja-con-nosotros'), {
    view: 'technician_apply',
    ticketCode: null,
  });
  assert.equal(shouldRedirectLegacySpecialistsPath('/postular'), true);
  assert.equal(shouldRedirectLegacySpecialistsPath('/POSTULAR/'), true);
  assert.equal(shouldRedirectLegacySpecialistsPath('/red-especialistas'), false);
});

test('KYC validation enforces MIME allowlist, 4 MB ceiling, and metadata-only references', () => {
  assert.equal(
    validateKycFile({ name: 'dni.pdf', type: 'application/pdf', size: 512_000 }, 'id_document').valid,
    true
  );
  assert.equal(
    validateKycFile({ name: 'selfie.pdf', type: 'application/pdf', size: 200_000 }, 'kyc_selfie').valid,
    false
  );
  assert.equal(
    validateKycFile({ name: 'selfie.jpg', type: 'image/jpeg', size: 900_000 }, 'kyc_selfie').valid,
    true
  );
  assert.equal(
    validateKycFile(
      { name: 'oversized.png', type: 'image/png', size: KYC_MAX_FILE_BYTES + 1 },
      'id_document'
    ).valid,
    false
  );
  const ref = buildKycFileReference(
    { name: '../../mi cédula.pdf', type: 'application/pdf', size: 120_000 },
    'id_document',
    'app-123'
  );
  assert.equal(ref.storage_bucket, 'kyc-documents');
  assert.equal(ref.storage_path.includes('..'), false);
  const ec = findSpecialistCountry('Ecuador');
  assert.equal(ec?.dialCode, '+593');
  assert.equal(ec?.defaultTimezone, 'America/Guayaquil');
});

test('NDA version constants expose official dual NDA identifiers', () => {
  assert.equal(NDA_CLIENT_VERSION, 'NDA-CLIENT-v1.0-2026');
  assert.equal(NDA_TECH_VERSION, 'NDA-TECH-v1.0-2026');
});

test('getTechnicianCommissionTier & getSpecialistCommissionPercent enforce 55/58/60% rules and handle edge inputs', () => {
  assert.deepEqual(
    TECHNICIAN_COMMISSION_TIERS.map((tier) => tier.commissionPercent),
    [55, 58, 60]
  );

  // Base fallback: 55% for numeric/default inputs (including negative and NaN defensive clamping)
  assert.equal(getTechnicianCommissionTier(-10).id, 'base');
  assert.equal(getTechnicianCommissionTier(-10).commissionPercent, 55);
  assert.equal(getTechnicianCommissionTier(Number.NaN).id, 'base');
  assert.equal(getTechnicianCommissionTier(Number.NaN).commissionPercent, 55);
  assert.equal(getTechnicianCommissionTier(0).commissionPercent, 55);
  assert.equal(getTechnicianCommissionTier(250).commissionPercent, 55);

  // Incentive 58%: 4.0–4.7★, <= 5 min response, highDemandEligible
  assert.equal(
    getTechnicianCommissionTier({ ratingStars: 4.0, avgResponseMinutes: 5, highDemandEligible: true }).id,
    'incentive_fast'
  );
  assert.equal(
    getTechnicianCommissionTier({ ratingStars: 4.7, avgResponseMinutes: 3, highDemandEligible: true })
      .commissionPercent,
    58
  );

  // Incentive 60%: >= 4.8★, <= 5 min response, highDemandEligible
  assert.equal(
    getTechnicianCommissionTier({ ratingStars: 4.8, avgResponseMinutes: 5, highDemandEligible: true }).id,
    'incentive_elite'
  );
  assert.equal(
    getTechnicianCommissionTier({ ratingStars: 5.0, avgResponseMinutes: 2, highDemandEligible: true })
      .commissionPercent,
    60
  );

  // Missing any condition falls back to 55%
  assert.equal(
    getSpecialistCommissionPercent({ ratingStars: 5.0, avgResponseMinutes: 6, highDemandEligible: true }),
    55
  );
  assert.equal(
    getSpecialistCommissionPercent({ ratingStars: 3.9, avgResponseMinutes: 2, highDemandEligible: true }),
    55
  );
  assert.equal(
    getSpecialistCommissionPercent({ ratingStars: 5.0, avgResponseMinutes: 2, highDemandEligible: false }),
    55
  );
});

test('evaluateTechnicianAssessment scores technical/attitude dimensions and recommendation rules', () => {
  assert.equal(ASSESSMENT_DURATION_SECONDS, 900);
  assert.equal(TECHNICIAN_ASSESSMENT_QUESTIONS.length, 10);

  const technicalQuestions = TECHNICIAN_ASSESSMENT_QUESTIONS.filter(
    (q) => q.dimension === 'technical'
  );
  const attitudeQuestions = TECHNICIAN_ASSESSMENT_QUESTIONS.filter(
    (q) => q.dimension === 'attitude'
  );
  assert.equal(technicalQuestions.length, 5);
  assert.equal(attitudeQuestions.length, 5);

  // 10/10 -> recommended_approve
  const allCorrect: Record<string, string> = {};
  for (const q of TECHNICIAN_ASSESSMENT_QUESTIONS) {
    allCorrect[q.id] = TECH_ASSESSMENT_ANSWER_KEY[q.id];
  }
  const perfect = evaluateTechnicianAssessment(allCorrect);
  assert.equal(perfect.technicalScore, 100);
  assert.equal(perfect.attitudeScore, 100);
  assert.equal(perfect.totalScore, 100);
  assert.equal(perfect.unansweredCount, 0);
  assert.equal(perfect.recommendation, 'recommended_approve');

  // 4/5 technical (80%) + 4/5 attitude (80%) -> total 80% -> recommended_approve
  const solidAnswers: Record<string, string> = {};
  technicalQuestions.forEach((q, idx) => {
    solidAnswers[q.id] = idx < 4 ? TECH_ASSESSMENT_ANSWER_KEY[q.id] : 'wrong';
  });
  attitudeQuestions.forEach((q, idx) => {
    solidAnswers[q.id] = idx < 4 ? TECH_ASSESSMENT_ANSWER_KEY[q.id] : 'wrong';
  });
  const solid = evaluateTechnicianAssessment(solidAnswers);
  assert.equal(solid.technicalScore, 80);
  assert.equal(solid.attitudeScore, 80);
  assert.equal(solid.totalScore, 80);
  assert.equal(solid.recommendation, 'recommended_approve');

  // Edge case: 5/5 technical (100%) + 3/5 attitude (60%) -> total 80% >= 75, but attitude < 80 -> manual_review
  const lowAttitudeAnswers: Record<string, string> = {};
  technicalQuestions.forEach((q) => {
    lowAttitudeAnswers[q.id] = TECH_ASSESSMENT_ANSWER_KEY[q.id];
  });
  attitudeQuestions.forEach((q, idx) => {
    lowAttitudeAnswers[q.id] = idx < 3 ? TECH_ASSESSMENT_ANSWER_KEY[q.id] : 'wrong';
  });
  const lowAttitude = evaluateTechnicianAssessment(lowAttitudeAnswers);
  assert.equal(lowAttitude.technicalScore, 100);
  assert.equal(lowAttitude.attitudeScore, 60);
  assert.equal(lowAttitude.totalScore, 80);
  assert.equal(lowAttitude.recommendation, 'manual_review');

  // 3/5 technical + 3/5 attitude -> total 60% -> manual_review
  const midAnswers: Record<string, string> = {};
  technicalQuestions.forEach((q, idx) => {
    midAnswers[q.id] = idx < 3 ? TECH_ASSESSMENT_ANSWER_KEY[q.id] : 'wrong';
  });
  attitudeQuestions.forEach((q, idx) => {
    midAnswers[q.id] = idx < 3 ? TECH_ASSESSMENT_ANSWER_KEY[q.id] : 'wrong';
  });
  const mid = evaluateTechnicianAssessment(midAnswers);
  assert.equal(mid.totalScore, 60);
  assert.equal(mid.recommendation, 'manual_review');

  // Empty answers -> 0% -> recommended_reject
  const empty = evaluateTechnicianAssessment({});
  assert.equal(empty.totalScore, 0);
  assert.equal(empty.unansweredCount, 10);
  assert.equal(empty.recommendation, 'recommended_reject');
});

test('parseAppRoute resolves /registro-tecnico to technician_register', () => {
  assert.deepEqual(parseAppRoute('/registro-tecnico'), {
    view: 'technician_register',
    ticketCode: null,
  });
  assert.deepEqual(parseAppRoute('/REGISTRO-TECNICO/'), {
    view: 'technician_register',
    ticketCode: null,
  });
});

test('validateRegistrationPassword enforces min 8 chars, letters + numbers, and match', () => {
  assert.equal(validateRegistrationPassword('abc123', 'abc123').valid, false);
  assert.equal(validateRegistrationPassword('abcdefgh', 'abcdefgh').valid, false);
  assert.equal(validateRegistrationPassword('12345678', '12345678').valid, false);
  assert.equal(validateRegistrationPassword('Soporte2026', 'Otra2026').valid, false);
  assert.equal(validateRegistrationPassword('Soporte2026', 'Soporte2026').valid, true);
});

test('Phase 3 RBAC governance enforces role hierarchy and section permissions', () => {
  assert.equal(hasPermission('owner', 'rbac:manage'), true);
  assert.equal(hasPermission('admin', 'applications:review'), true);
  assert.equal(hasPermission('technician', 'tickets:claim'), true);
  assert.equal(hasPermission('technician', 'rbac:manage'), false);
  assert.equal(hasPermission('technician', 'applications:review'), false);

  assert.equal(canAccessSection('owner', 'security'), true);
  assert.equal(canAccessSection('admin', 'settings'), true);
  assert.equal(canAccessSection('technician', 'tickets'), true);
  assert.equal(canAccessSection('technician', 'security'), false);
  assert.equal(canAccessSection('technician', 'settings'), false);

  assert.equal(canManageMemberRole('owner', 'admin', 'owner'), true);
  assert.equal(canManageMemberRole('admin', 'technician', 'admin'), true);
  assert.equal(canManageMemberRole('admin', 'owner', 'technician'), false);
  assert.equal(canManageMemberRole('admin', 'technician', 'owner'), false);
  assert.equal(canManageMemberRole('technician', 'technician', 'admin'), false);
});

test('Team & Roles governance enforces supervisor scope, invite rules, and owner anti-lockout', () => {
  // Supervisor can manage workforce & review applications, but cannot manage RBAC or billing settings
  assert.equal(hasPermission('supervisor', 'workforce:manage'), true);
  assert.equal(hasPermission('supervisor', 'applications:review'), true);
  assert.equal(hasPermission('supervisor', 'rbac:manage'), false);
  assert.equal(hasPermission('supervisor', 'settings:manage'), false);

  // Invite rules: only owner can invite admin/supervisor; owner/admin/supervisor can invite specialist; nobody invites owner
  assert.equal(canInviteTeamRole('owner', 'admin'), true);
  assert.equal(canInviteTeamRole('owner', 'supervisor'), true);
  assert.equal(canInviteTeamRole('owner', 'technician'), true);
  assert.equal(canInviteTeamRole('owner', 'owner'), false);
  assert.equal(canInviteTeamRole('admin', 'admin'), false);
  assert.equal(canInviteTeamRole('admin', 'supervisor'), false);
  assert.equal(canInviteTeamRole('admin', 'technician'), true);
  assert.equal(canInviteTeamRole('supervisor', 'technician'), true);
  assert.equal(canInviteTeamRole('supervisor', 'admin'), false);
  assert.equal(canInviteTeamRole('technician', 'technician'), false);

  // Owner protection: never downgrade or suspend owner, even by owner
  assert.equal(canChangeTeamMemberRole('owner', 'owner', 'admin'), false);
  assert.equal(canChangeTeamMemberRole('owner', 'admin', 'supervisor'), true);
  assert.equal(canChangeTeamMemberRole('owner', 'technician', 'owner'), false);
  assert.equal(canChangeTeamMemberRole('admin', 'technician', 'supervisor'), false);
  assert.equal(canToggleTeamMemberStatus('owner', 'owner'), false);
  assert.equal(canToggleTeamMemberStatus('owner', 'admin'), true);
  assert.equal(canToggleTeamMemberStatus('owner', 'supervisor'), true);
  assert.equal(canToggleTeamMemberStatus('admin', 'technician'), false);
});

test('Phase 3 computeOperationalTelemetry aggregates AI quota, sessions, and OS breakdown', () => {
  const sampleTicket = createTicketFromDraft({
    step: 3,
    category: 'Windows lento o bajo rendimiento',
    operatingSystem: 'Windows',
    serviceTier: 'Optimización $29',
    description: 'Equipo lento al iniciar',
    clientName: 'Ana Pérez',
    clientEmail: 'ana@example.com',
    birthDate: '1992-05-10',
    termsAccepted: true,
    marketingOptIn: false,
  });

  const snapshot = computeOperationalTelemetry({
    tickets: [sampleTicket],
    sessions: [
      {
        id: '00000000-0000-4000-8000-000000000101',
        organization_id: '00000000-0000-4000-8000-000000000001',
        ticket_code: sampleTicket.ticket_code,
        client_name: 'Ana Pérez',
        technician_name: 'Carlos Mendoza',
        rustdesk_id: '123456789',
        agent_type: 'temporary',
        status: 'active',
        started_at: new Date().toISOString(),
        ended_at: null,
        duration_minutes: 18,
      },
    ],
    devices: [
      {
        id: '00000000-0000-4000-8000-000000000201',
        organization_id: '00000000-0000-4000-8000-000000000001',
        client_name: 'Ana Pérez',
        client_email: 'ana@example.com',
        device_name: 'PC-ANA-01',
        os_type: 'Windows',
        rustdesk_id: '123456789',
        agent_type: 'installed',
        plan_name: 'Pyme Esencial',
        is_online: true,
        last_seen_at: new Date().toISOString(),
      },
    ],
    aiAgents: [],
    organization: {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Remote Support 365',
      slug: 'remote-support-365',
      plan_tier: 'internal_hq',
      dispatch_mode: 'smart',
      rustdesk_relay_domain: '',
      payment_gateway: 'stripe_paypal',
      ai_credits_monthly: 500,
      ai_credits_used: 125,
      created_at: new Date().toISOString(),
    },
  });

  assert.equal(snapshot.totalTickets, 1);
  assert.equal(snapshot.activeSessionsCount, 1);
  assert.equal(snapshot.avgSessionDurationMin, 18);
  assert.equal(snapshot.onlineDevicesCount, 1);
  assert.equal(snapshot.aiCreditsUsed, 125);
  assert.equal(snapshot.aiQuotaUtilizationPct, 25);
  assert.deepEqual(snapshot.osBreakdown, [
    { os: 'Windows', count: 1, pct: 100 },
  ]);
});

test('Phase 1: getOsCompatibleCategory and formatCategoryForOs prevent Windows labels on Mac/Linux/Mobile', () => {
  assert.equal(
    getOsCompatibleCategory('Windows lento o bajo rendimiento', 'Mac'),
    'Sistema Operativo/Lentitud'
  );
  assert.equal(
    getOsCompatibleCategory('Actualizaciones de Windows', 'Linux'),
    'Sistema Operativo/Lentitud'
  );
  assert.equal(
    getOsCompatibleCategory('Windows lento o bajo rendimiento', 'Windows'),
    'Windows lento o bajo rendimiento'
  );

  assert.equal(
    formatCategoryForOs('Sistema Operativo/Lentitud', 'Mac'),
    'macOS lento o bajo rendimiento'
  );
  assert.equal(
    formatCategoryForOs('Sistema Operativo/Lentitud', 'Linux'),
    'Linux lento o alto consumo'
  );
  assert.equal(
    formatCategoryForOs('Sistema Operativo/Lentitud', 'Mobile'),
    'Dispositivo móvil lento o sin espacio'
  );

  const macDraft: WizardDraft = {
    step: 3,
    operatingSystem: 'Mac',
    category: 'Windows lento o bajo rendimiento',
    serviceTier: 'Optimización $29',
    description: 'Mi MacBook Pro va muy lento al abrir apps',
    clientName: 'Sofía Test',
    clientEmail: 'sofia.test@example.com',
    birthDate: '1992-05-10',
    termsAccepted: true,
  };

  const macTicket = createTicketFromDraft(macDraft);
  assert.equal(macTicket.os_type, 'Mac');
  assert.equal(macTicket.category, 'Sistema Operativo/Lentitud');
  assert.equal(macTicket.human_reviewed_at, null);
  assert.equal(macTicket.human_reviewed_by, null);
  assert.ok(
    !macTicket.ai_diagnosis_summary.toLowerCase().includes('windows'),
    'Mac diagnosis summary should not reference Windows'
  );
});

test('Phase 1: matchTechnicianForTicket enforces OS specialty compatibility', () => {
  const macTicket = {
    os_type: 'Mac' as const,
    category: 'Sistema Operativo/Lentitud' as const,
  };
  const windowsTicket = {
    os_type: 'Windows' as const,
    category: 'Pantallazos azules (BSOD)' as const,
  };

  const windowsOnlyTech = {
    full_name: 'Carlos Mendoza',
    specialties: ['Windows & BSOD', 'Redes & VPN'] as SupportTicket['category'] extends never ? never : ('Windows & BSOD' | 'Redes & VPN')[],
  };
  const macSpecialistTech = {
    full_name: 'Sofía Paredes',
    specialties: ['Soporte macOS', 'Redes & VPN'] as ('Soporte macOS' | 'Redes & VPN')[],
  };

  const winOnMac = matchTechnicianForTicket(macTicket, windowsOnlyTech);
  assert.equal(winOnMac.compatible, false);
  assert.match(winOnMac.reason, /macOS/i);

  const macOnMac = matchTechnicianForTicket(macTicket, macSpecialistTech);
  assert.equal(macOnMac.compatible, true);
  assert.ok(macOnMac.matchedSpecialties.includes('Soporte macOS'));

  const macOnWinBsod = matchTechnicianForTicket(windowsTicket, macSpecialistTech);
  assert.equal(macOnWinBsod.compatible, false);

  const winOnWinBsod = matchTechnicianForTicket(windowsTicket, windowsOnlyTech);
  assert.equal(winOnWinBsod.compatible, true);
});

test('Phase 1: service tier pricing resolves session plans ($25/$40/$50) and historical tiers with zero addon uplift', () => {
  assert.equal(getServiceTierPriceUsd('session_30'), 25);
  assert.equal(getServiceTierPriceUsd('session_50'), 40);
  assert.equal(getServiceTierPriceUsd('session_60'), 50);
  assert.equal(getServiceTierPriceUsd('Express $15'), 15);
  assert.equal(getServiceTierPriceUsd('Optimización $29'), 29);
  assert.equal(getServiceTierPriceUsd('Avanzado $39'), 39);
});

test('Phase 2: computeNetCommissionBreakdown deducts gateway fees and operational cost before applying commission %', () => {
  const sessionBase = computeNetCommissionBreakdown({
    grossUsd: 25,
    commissionPercent: 55,
    feeConfig: {
      paymentFeePercent: 2.9,
      paymentFeeFixedUsd: 0.3,
      operationalCostUsd: 1.5,
    },
  });
  // 25 * 0.029 + 0.30 = 1.025 -> 1.03
  // 25 - 1.03 - 1.50 = 22.47 net distributable
  // 22.47 * 0.55 = 12.3585 -> 12.36 payout
  assert.equal(sessionBase.grossUsd, 25);
  assert.equal(sessionBase.paymentFeeUsd, 1.03);
  assert.equal(sessionBase.operationalCostUsd, 1.5);
  assert.equal(sessionBase.netDistributableUsd, 22.47);
  assert.equal(sessionBase.technicianPayoutUsd, 12.36);
  assert.equal(sessionBase.platformMarginUsd, 10.11);

  const sessionElite = computeNetCommissionBreakdown({
    grossUsd: 50,
    commissionPercent: 60,
    feeConfig: {
      paymentFeePercent: 2.9,
      paymentFeeFixedUsd: 0.3,
      operationalCostUsd: 1.5,
    },
  });
  // 50 * 0.029 + 0.30 = 1.75
  // 50 - 1.75 - 1.50 = 46.75 net
  // 46.75 * 0.60 = 28.05 payout
  assert.equal(sessionElite.paymentFeeUsd, 1.75);
  assert.equal(sessionElite.netDistributableUsd, 46.75);
  assert.equal(sessionElite.technicianPayoutUsd, 28.05);
  assert.equal(sessionElite.platformMarginUsd, 18.7);

  const zeroGross = computeNetCommissionBreakdown({
    grossUsd: 0,
    commissionPercent: 60,
  });
  assert.equal(zeroGross.technicianPayoutUsd, 0);
  assert.equal(zeroGross.netDistributableUsd, 0);
});

test('Phase 2: buildServerBusinessConfig reads env overrides and applyBusinessConfigFromServer syncs UI helpers', () => {
  const prevSession30 = process.env.BUSINESS_TIER_SESSION_30_USD;
  const prevOpCost = process.env.BUSINESS_OPERATIONAL_COST_USD;
  const prevBasePct = process.env.BUSINESS_COMMISSION_BASE_PCT;

  try {
    process.env.BUSINESS_TIER_SESSION_30_USD = '27';
    process.env.BUSINESS_OPERATIONAL_COST_USD = '2.25';
    process.env.BUSINESS_COMMISSION_BASE_PCT = '57';

    const overridden = buildServerBusinessConfig();
    assert.equal(
      overridden.serviceTiers.find((t) => t.id === 'session_30')?.priceUsd,
      27
    );
    assert.equal(overridden.feeConfig.operationalCostUsd, 2.25);
    assert.equal(overridden.commissionTiers[0]?.commissionPercent, 57);

    applyBusinessConfigFromServer(overridden);
    assert.equal(getActiveBusinessConfig().feeConfig.operationalCostUsd, 2.25);
    assert.equal(getServiceTierPriceUsd('session_30'), 27);
    assert.equal(getTechnicianCommissionTier(0).commissionPercent, 57);
  } finally {
    if (prevSession30 === undefined) delete process.env.BUSINESS_TIER_SESSION_30_USD;
    else process.env.BUSINESS_TIER_SESSION_30_USD = prevSession30;
    if (prevOpCost === undefined) delete process.env.BUSINESS_OPERATIONAL_COST_USD;
    else process.env.BUSINESS_OPERATIONAL_COST_USD = prevOpCost;
    if (prevBasePct === undefined) delete process.env.BUSINESS_COMMISSION_BASE_PCT;
    else process.env.BUSINESS_COMMISSION_BASE_PCT = prevBasePct;
    applyBusinessConfigFromServer(buildServerBusinessConfig());
  }
});

test('Phase 3: sortTicketsByUrgencyAndSla prioritizes unresolved high-urgency and oldest SLA tickets first', () => {
  const baseTicket = createTicketFromDraft(
    {
      step: 3,
      category: 'Redes/Wi-Fi',
      operatingSystem: 'Windows',
      serviceTier: 'Express $15',
      description: 'Sin acceso a red corporativa',
      clientName: 'Cliente Base',
      clientEmail: 'base@example.com',
      birthDate: '1990-01-01',
      termsAccepted: true,
    },
    { nowIso: '2026-11-20T10:00:00.000Z', randomFn: () => 0.1 }
  );

  const resolvedHigh: SupportTicket = {
    ...baseTicket,
    id: '00000000-0000-4000-8000-000000000011',
    ticket_code: 'RS-1001',
    priority: 'high',
    status: 'resolved',
    created_at: '2026-11-20T08:00:00.000Z',
    resolved_at: '2026-11-20T09:00:00.000Z',
  };
  const lowOld: SupportTicket = {
    ...baseTicket,
    id: '00000000-0000-4000-8000-000000000012',
    ticket_code: 'RS-1002',
    priority: 'low',
    status: 'ready_to_connect',
    created_at: '2026-11-20T07:00:00.000Z',
  };
  const highNewerReady: SupportTicket = {
    ...baseTicket,
    id: '00000000-0000-4000-8000-000000000013',
    ticket_code: 'RS-1003',
    priority: 'high',
    status: 'ready_to_connect',
    created_at: '2026-11-20T10:05:00.000Z',
  };
  const highOlderReady: SupportTicket = {
    ...baseTicket,
    id: '00000000-0000-4000-8000-000000000014',
    ticket_code: 'RS-1004',
    priority: 'high',
    status: 'ready_to_connect',
    created_at: '2026-11-20T09:30:00.000Z',
  };
  const highWaitingPayment: SupportTicket = {
    ...baseTicket,
    id: '00000000-0000-4000-8000-000000000015',
    ticket_code: 'RS-1005',
    priority: 'high',
    status: 'waiting_payment',
    created_at: '2026-11-20T09:00:00.000Z',
  };
  const mediumInProgress: SupportTicket = {
    ...baseTicket,
    id: '00000000-0000-4000-8000-000000000016',
    ticket_code: 'RS-1006',
    priority: 'medium',
    status: 'in_progress',
    created_at: '2026-11-20T09:15:00.000Z',
  };

  const sorted = sortTicketsByUrgencyAndSla([
    resolvedHigh,
    lowOld,
    highNewerReady,
    highWaitingPayment,
    mediumInProgress,
    highOlderReady,
  ]);

  assert.deepEqual(
    sorted.map((t) => t.ticket_code),
    ['RS-1004', 'RS-1003', 'RS-1005', 'RS-1006', 'RS-1002', 'RS-1001']
  );
});

test('Phase 3: formatElapsedSessionDuration formats mm:ss and hh:mm:ss deterministically', () => {
  const start = '2026-11-20T10:00:00.000Z';
  assert.equal(
    formatElapsedSessionDuration(start, Date.parse('2026-11-20T10:04:09.000Z')),
    '04:09'
  );
  assert.equal(
    formatElapsedSessionDuration(start, Date.parse('2026-11-20T11:05:12.000Z')),
    '01:05:12'
  );
  assert.equal(formatElapsedSessionDuration(null, Date.now()), '00:00');
});

test('ADR-06: estimateGatewayFeeUsd applies Stripe/Google Pay 2.9%+$0.30, PayPal 5.4%+$0.30 and 4.5%+$0.30 fallback', () => {
  assert.equal(estimateGatewayFeeUsd(25, 'stripe'), 1.03);
  assert.equal(estimateGatewayFeeUsd(25, 'google_pay'), 1.03);
  assert.equal(estimateGatewayFeeUsd(40, 'stripe'), 1.46);
  assert.equal(estimateGatewayFeeUsd(50, 'stripe'), 1.75);

  assert.equal(estimateGatewayFeeUsd(25, 'paypal'), 1.65);
  assert.equal(estimateGatewayFeeUsd(40, 'paypal'), 2.46);
  assert.equal(estimateGatewayFeeUsd(50, 'paypal'), 3.0);

  assert.equal(estimateGatewayFeeUsd(40, 'sandbox'), 2.1);
  assert.equal(estimateGatewayFeeUsd(0, 'stripe'), 0);
});

test('ADR-06: calculateNetTechnicianPayout calculates exact net splits for $25, $40, $50 across 55/58/60% with zero cent drift', () => {
  const prices = [25, 40, 50];
  const gateways = ['stripe', 'paypal'] as const;
  const profiles = [
    undefined, // 55% base
    { ratingStars: 4.5, avgResponseMinutes: 4, highDemandEligible: true }, // 58% incentive
    { ratingStars: 4.9, avgResponseMinutes: 3, highDemandEligible: true }, // 60% incentive
  ];

  for (const gross of prices) {
    for (const gateway of gateways) {
      for (const profile of profiles) {
        const res = calculateNetTechnicianPayout(gross, profile, gateway);
        const expectedFee = estimateGatewayFeeUsd(gross, gateway);
        const expectedNet = Math.round((gross - expectedFee) * 100) / 100;
        assert.equal(res.grossUsd, gross);
        assert.equal(res.gatewayFeeUsd, expectedFee);
        assert.equal(res.netAmountUsd, expectedNet);
        assert.equal(
          Math.round((res.technicianNetUsd + res.platformNetUsd) * 100) / 100,
          res.netAmountUsd,
          `Exact cent sum failed for $${gross} (${gateway})`
        );
      }
    }
  }

  // Spot check concrete values across all 3 tiers (55 / 58 / 60%)
  const stripe25Base = calculateNetTechnicianPayout(25, 0, 'stripe');
  assert.equal(stripe25Base.commissionPercent, 55);
  assert.equal(stripe25Base.netAmountUsd, 23.97);
  assert.equal(stripe25Base.technicianNetUsd, 13.18);
  assert.equal(stripe25Base.platformNetUsd, 10.79);

  assert.equal(
    calculateNetTechnicianPayout(40, { ratingStars: 4.5, avgResponseMinutes: 4, highDemandEligible: true }, 'stripe')
      .commissionPercent,
    58
  );

  const paypal50Elite = calculateNetTechnicianPayout(
    50,
    { ratingStars: 4.9, avgResponseMinutes: 3, highDemandEligible: true },
    'paypal'
  );
  assert.equal(paypal50Elite.commissionPercent, 60);
  assert.equal(paypal50Elite.gatewayFeeUsd, 3.0);
  assert.equal(paypal50Elite.netAmountUsd, 47.0);
  assert.equal(paypal50Elite.technicianNetUsd, 28.2);
  assert.equal(paypal50Elite.platformNetUsd, 18.8);
});

test('ADR-06: 1-5 star rating recalculation, short name formatting, and extended status labels', () => {
  assert.equal(computeUpdatedTechnicianRating(5.0, 0, 4), 4);
  assert.equal(computeUpdatedTechnicianRating(5.0, 3, 1), 4);
  assert.equal(computeUpdatedTechnicianRating(4.8, 4, 5), 4.84);
  assert.equal(computeUpdatedTechnicianRating(4.5, 2, 99), 4.67); // clamps to 5

  assert.equal(formatPublicTechnicianShortName('Carlos Mendoza'), 'Carlos M.');
  assert.equal(formatPublicTechnicianShortName('  Ana  María López '), 'Ana M.');
  assert.equal(getClientRatingLabel(1), 'Deficiente');
  assert.equal(getClientRatingLabel(5), 'Excelente');
  assert.equal(getPaymentStatusLabel('authorized'), 'Pre-autorizado');
  assert.equal(getPaymentStatusLabel('voided'), 'Anulado ($0)');
  assert.equal(getTicketStatusLabel('pending_client_confirmation'), 'Esperando confirmación');
  assert.equal(getTicketStatusLabel('refunded'), 'Anulado / Reembolsado');
});

test('Geo-Currency: detects country from timezone/locale and formats transparent local prices without mutating USD base', async () => {
  const {
    convertUsdToLocal,
    DEFAULT_USD_RATES,
    detectCountryFromBrowser,
    extractCountryFromAcceptLanguage,
    formatLocalPrice,
    getCurrencyForCountry,
  } = await import('./currency');

  assert.equal(detectCountryFromBrowser({ timeZone: 'America/Mexico_City', locale: 'es-MX' }), 'MX');
  assert.equal(detectCountryFromBrowser({ timeZone: 'America/Bogota', locale: 'en-US' }), 'CO');
  assert.equal(detectCountryFromBrowser({ timeZone: 'America/Guayaquil', locale: 'es-EC' }), 'EC');
  assert.equal(detectCountryFromBrowser({ timeZone: 'Europe/Madrid', locale: 'es-ES' }), 'ES');
  assert.equal(detectCountryFromBrowser({ timeZone: 'UTC', locale: 'es-PE' }), 'PE');
  assert.equal(extractCountryFromAcceptLanguage('es-CL,es;q=0.9,en;q=0.8'), 'CL');
  assert.equal(extractCountryFromAcceptLanguage('pt-BR,pt;q=0.9'), 'BR');

  assert.equal(getCurrencyForCountry('EC'), 'USD');
  assert.equal(getCurrencyForCountry('MX'), 'MXN');
  assert.equal(getCurrencyForCountry('CO'), 'COP');
  assert.equal(getCurrencyForCountry('ES'), 'EUR');
  assert.equal(getCurrencyForCountry('ZZ'), 'USD');

  const usd15 = formatLocalPrice(15, 'USD', DEFAULT_USD_RATES);
  assert.equal(usd15.primary, '$15 USD');
  assert.equal(usd15.isConverted, false);
  assert.equal(usd15.usdReference, null);

  const customRates = { ...DEFAULT_USD_RATES, MXN: 20, COP: 4000, EUR: 0.92 };
  assert.equal(convertUsdToLocal(15, 'MXN', customRates), 300);
  assert.equal(convertUsdToLocal(15, 'COP', customRates), 60000);
  assert.equal(convertUsdToLocal(15, 'EUR', customRates), 13.8);

  const mxn29 = formatLocalPrice(29, 'MXN', customRates);
  assert.equal(mxn29.isConverted, true);
  assert.equal(mxn29.amountUsd, 29);
  assert.equal(mxn29.amountLocal, 580);
  assert.equal(mxn29.usdReference, '≈ $29 USD');
  assert.equal(mxn29.primary, '$580 MXN');
  assert.equal(mxn29.compact, '$580 MXN');

  const eur79 = formatLocalPrice(79, 'EUR', customRates, { suffix: '/mes' });
  assert.equal(eur79.isConverted, true);
  assert.equal(eur79.usdReference, '≈ $79 USD/mes');
  assert.match(eur79.primary, /EUR\/mes$/);
});

test('Country Selector: supports accent-insensitive search, country metadata, and private IP filtering', async () => {
  const {
    SUPPORTED_COUNTRIES,
    filterCountries,
    getCountryOption,
    isPrivateIpAddress,
  } = await import('./currency');

  assert.ok(SUPPORTED_COUNTRIES.length >= 20);
  assert.equal(getCountryOption('CO').currencyCode, 'COP');
  assert.equal(getCountryOption('UK').code, 'GB');
  assert.equal(getCountryOption('ZZ').code, 'US');

  // Accent-insensitive search by country name, ISO code, or currency code
  assert.ok(filterCountries('mexico').some((c) => c.code === 'MX'));
  assert.ok(filterCountries('peru').some((c) => c.code === 'PE'));
  assert.ok(filterCountries('espana').some((c) => c.code === 'ES'));
  assert.ok(filterCountries('cop').some((c) => c.code === 'CO'));
  assert.equal(filterCountries('noexiste123').length, 0);

  // Private/loopback IP filter prevents unnecessary external geo-IP requests
  assert.equal(isPrivateIpAddress('127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('10.0.0.5'), true);
  assert.equal(isPrivateIpAddress('172.20.1.4'), true);
  assert.equal(isPrivateIpAddress('192.168.1.10'), true);
  assert.equal(isPrivateIpAddress('8.8.8.8'), false);
  assert.equal(isPrivateIpAddress('181.39.12.44'), false);
});

test('P0 Unified CSAT: normalizeCsatSubmission maps standard and legacy payload aliases to client_rating/client_feedback/dispute_reason', async () => {
  const { normalizeCsatSubmission } = await import('./ticketLogic');

  // 1. Standard resolved payload
  const std = normalizeCsatSubmission({
    resolved: true,
    rating: 5,
    comment: '  Atención rápida y clara  ',
  });
  assert.equal(std.ok, true);
  if (std.ok) {
    assert.equal(std.value.resolved, true);
    assert.equal(std.value.client_rating, 5);
    assert.equal(std.value.client_feedback, 'Atención rápida y clara');
    assert.equal(std.value.dispute_reason, null);
  }

  // 2. Legacy aliases (csat_rating / csat_comment) normalized to unified columns
  const legacy = normalizeCsatSubmission({
    resolved: true,
    csat_rating: 4,
    csat_comment: 'Todo bien resuelto',
  });
  assert.equal(legacy.ok, true);
  if (legacy.ok) {
    assert.equal(legacy.value.client_rating, 4);
    assert.equal(legacy.value.client_feedback, 'Todo bien resuelto');
    assert.equal(legacy.value.dispute_reason, null);
  }

  // 3. Invalid rating rejected
  const badRange = normalizeCsatSubmission({ resolved: true, rating: 7 });
  assert.equal(badRange.ok, false);

  const missingRating = normalizeCsatSubmission({ resolved: true });
  assert.equal(missingRating.ok, false);

  // 4. Dispute payload (resolved=false) requires >=10 chars and clears rating/feedback
  const shortDispute = normalizeCsatSubmission({
    resolved: false,
    disputeReason: 'Muy corto',
  });
  assert.equal(shortDispute.ok, false);

  const validDispute = normalizeCsatSubmission({
    resolved: false,
    dispute_reason: 'El error de impresora volvió al reiniciar el equipo.',
  });
  assert.equal(validDispute.ok, true);
  if (validDispute.ok) {
    assert.equal(validDispute.value.resolved, false);
    assert.equal(validDispute.value.client_rating, null);
    assert.equal(validDispute.value.client_feedback, null);
    assert.equal(
      validDispute.value.dispute_reason,
      'El error de impresora volvió al reiniciar el equipo.'
    );
  }
});

test('P1 Reassign & Handover: validateHandoverNotes and canReassignOrEscalateTicket enforce >=15 chars and RBAC', async () => {
  const {
    HANDOVER_NOTES_MIN_LENGTH,
    validateHandoverNotes,
    canReassignOrEscalateTicket,
  } = await import('./ticketLogic');

  assert.equal(HANDOVER_NOTES_MIN_LENGTH, 15);
  assert.equal(validateHandoverNotes('').ok, false);
  assert.equal(validateHandoverNotes('   corto 123   ').ok, false);

  const validNotes = validateHandoverNotes(
    '  Se diagnosticó driver corrupto; se probó reinicio de spooler, requiere nivel 2.  '
  );
  assert.equal(validNotes.ok, true);
  if (validNotes.ok) {
    assert.equal(
      validNotes.value,
      'Se diagnosticó driver corrupto; se probó reinicio de spooler, requiere nivel 2.'
    );
  }

  const techA = '00000000-0000-4000-8000-000000000101';
  const techB = '00000000-0000-4000-8000-000000000102';
  const activeTicket = {
    status: 'in_progress' as const,
    assigned_technician_id: techA,
    assigned_to: techA,
  };
  const readyTicket = {
    status: 'ready_to_connect' as const,
    assigned_technician_id: null,
    assigned_to: null,
  };
  const resolvedTicket = {
    status: 'resolved' as const,
    assigned_technician_id: techA,
    assigned_to: techA,
  };

  assert.equal(canReassignOrEscalateTicket(activeTicket, 'owner', techB), true);
  assert.equal(canReassignOrEscalateTicket(activeTicket, 'admin', techB), true);
  assert.equal(canReassignOrEscalateTicket(activeTicket, 'supervisor', techB), true);
  assert.equal(canReassignOrEscalateTicket(activeTicket, 'technician', techA), true);
  assert.equal(canReassignOrEscalateTicket(activeTicket, 'technician', techB), false);
  assert.equal(canReassignOrEscalateTicket(readyTicket, 'admin', techB), true);
  assert.equal(canReassignOrEscalateTicket(readyTicket, 'technician', techA), false);
  assert.equal(canReassignOrEscalateTicket(resolvedTicket, 'owner', techB), false);
});

test('Scenario 1: Price adjustment blocks unilateral technician changes and applies new tier only with explicit client authorization', async () => {
  const {
    createPriceAdjustmentProposal,
    applyClientPriceAdjustmentDecision,
  } = await import('./ticketLogic');

  // Rejects short justification or non-upgrade tier
  const shortJust = createPriceAdjustmentProposal({
    currentTier: 'session_30',
    proposedTier: 'session_50',
    justification: 'Muy corto',
    proposedBy: 'Ing. Carlos Ruiz',
  });
  assert.equal(shortJust.ok, false);

  const sameTier = createPriceAdjustmentProposal({
    currentTier: 'session_60',
    proposedTier: 'session_50',
    justification: 'Diagnóstico completo detectó corrupción de sectores de arranque.',
    proposedBy: 'Ing. Carlos Ruiz',
  });
  assert.equal(sameTier.ok, false);

  // Valid proposal keeps original tier untouched (status = pending)
  const proposed = createPriceAdjustmentProposal({
    currentTier: 'session_30',
    proposedTier: 'session_60',
    justification: 'Se detectó pantallazo azul BSOD recurrente por corrupción de kernel y requiere reparación avanzada.',
    proposedBy: 'Ing. Carlos Ruiz',
    nowIso: '2026-11-28T10:00:00.000Z',
  });
  assert.equal(proposed.ok, true);
  if (!proposed.ok) return;
  assert.equal(proposed.proposal.status, 'pending');
  assert.equal(proposed.proposal.current_price_usd, 25);
  assert.equal(proposed.proposal.proposed_price_usd, 50);

  const baseTicket = {
    service_tier: 'session_30' as const,
    price_adjustment_proposal: proposed.proposal,
  };

  // Unilateral attempt without client authorization MUST be blocked
  const unilateral = applyClientPriceAdjustmentDecision(baseTicket, 'approve', false);
  assert.equal(unilateral.ok, false);

  // Explicit client rejection preserves original tier
  const rejected = applyClientPriceAdjustmentDecision(baseTicket, 'reject', true);
  assert.equal(rejected.ok, true);
  if (rejected.ok) {
    assert.equal(rejected.service_tier, 'session_30');
    assert.equal(rejected.price_adjustment_proposal.status, 'rejected');
  }

  // Explicit client approval updates tier to session_60
  const approved = applyClientPriceAdjustmentDecision(baseTicket, 'approve', true);
  assert.equal(approved.ok, true);
  if (approved.ok) {
    assert.equal(approved.service_tier, 'session_60');
    assert.equal(approved.price_adjustment_proposal.status, 'approved');
  }
});

test('Scenario 5: Hardware fault protocol produces closed_hardware_fault, $0 auto-void, and official workshop report', async () => {
  const { buildHardwareFaultClosure } = await import('./ticketLogic');

  const shortDiag = buildHardwareFaultClosure(
    {
      ticket_code: 'RS-HW01',
      client_name: 'Ana Torres',
      os_type: 'Windows',
      service_tier: 'Optimización $29',
    },
    {
      component: 'SSD',
      diagnosis: 'Dañado',
      technicianName: 'Ing. Carlos Ruiz',
    }
  );
  assert.equal(shortDiag.ok, false);

  const closure = buildHardwareFaultClosure(
    {
      ticket_code: 'RS-HW01',
      client_name: 'Ana Torres',
      os_type: 'Windows',
      service_tier: 'Optimización $29',
    },
    {
      component: 'Unidad SSD NVMe principal',
      diagnosis:
        'Lecturas SMART críticas (98% sectores reasignados) y fallos I/O físicos irreversibles por software.',
      workshopRecommendation: 'Reemplazar unidad NVMe M.2 y clonar partición en banco técnico.',
      technicianName: 'Ing. Carlos Ruiz',
      nowIso: '2026-11-28T12:00:00.000Z',
    }
  );
  assert.equal(closure.ok, true);
  if (closure.ok) {
    assert.equal(closure.status, 'closed_hardware_fault');
    assert.equal(closure.payment_status, 'voided');
    assert.equal(closure.resolution_outcome, 'hardware_fault');
    assert.equal(closure.payoutAmountUsd, 0);
    assert.match(closure.report.report_text, /INFORME OFICIAL DE DIAGNÓSTICO DE HARDWARE/i);
    assert.match(closure.report.report_text, /\$0/);
    assert.match(closure.report.report_text, /Unidad SSD NVMe principal/);
  }
});

test('Scenario 6 & 9: Mandatory 4-point checklist, standardized report with SLA/duration, and 24h connection pause freeze', async () => {
  const {
    MANDATORY_CLOSURE_CHECKLIST_ITEMS,
    isClosureChecklistComplete,
    buildStandardizedTechnicalReport,
    buildConnectionPausePatch,
  } = await import('./ticketLogic');

  assert.equal(MANDATORY_CLOSURE_CHECKLIST_ITEMS.length, 4);
  assert.equal(
    isClosureChecklistComplete({
      backup_precaution: true,
      root_cause_identified: true,
      actions_executed: true,
      client_functional_validation: false,
    }),
    false
  );
  assert.equal(
    isClosureChecklistComplete({
      backup_precaution: true,
      root_cause_identified: true,
      actions_executed: true,
      client_functional_validation: true,
    }),
    true
  );

  const report = buildStandardizedTechnicalReport({
    ticket: {
      ticket_code: 'RS-SLA1',
      os_type: 'Windows',
      service_tier: 'Optimización $29',
      problem_description: 'Windows lento al iniciar sesión.',
      created_at: '2026-11-28T10:00:00.000Z',
      claimed_at: '2026-11-28T10:08:00.000Z',
    },
    rootCause: 'Servicio de indexación corrupto y 14 apps de inicio.',
    actionsTaken: 'Se depuró arranque, se ejecutó DISM/SFC y se optimizó almacenamiento.',
    nowIso: '2026-11-28T10:33:00.000Z',
  });
  assert.match(report, /Tiempo de respuesta SLA:\s*8 min/i);
  assert.match(report, /Duración de sesión:\s*25 min/i);
  assert.match(report, /Causa raíz:/i);
  assert.match(report, /Acciones realizadas:/i);
  assert.match(report, /Recomendaciones preventivas:/i);

  const pausePatch = buildConnectionPausePatch({
    nowIso: '2026-11-28T10:00:00.000Z',
  });
  assert.equal(pausePatch.status, 'paused_connection_lost');
  assert.equal(pausePatch.paused_at, '2026-11-28T10:00:00.000Z');
  assert.equal(pausePatch.reconnect_expires_at, '2026-11-29T10:00:00.000Z');
  assert.equal(pausePatch.auto_capture_at, null);
});

test('Reconnection Protocol: in_progress -> reconnecting_standby -> paused_disconnected, idempotency, and <=5m / >5m resume', async () => {
  const {
    buildPartialClosurePatch,
    buildRecoveryRoomUrl,
    buildStandbyTransitionPatch,
    evaluateHeartbeatRecovery,
    evaluateRecoveryEmailTransition,
    evaluateRecoveryResume,
    formatCountdownMmSs,
    isRecoveryWindowExpired,
    isStandbyExpired,
  } = await import('./reconnectionLogic');
  const {
    ACTIVE_STANDBY_SECONDS,
    ENABLE_AUTO_RECOVERY_EMAIL,
    RECOVERY_WINDOW_HOURS,
  } = await import('../config/features');

  assert.equal(ENABLE_AUTO_RECOVERY_EMAIL, true);
  assert.equal(ACTIVE_STANDBY_SECONDS, 300);
  assert.equal(RECOVERY_WINDOW_HOURS, 24);

  const baseTicket = {
    ticket_code: 'RS-8841',
    status: 'in_progress' as const,
    category: 'Problemas de Wi-Fi o red',
    os_type: 'Windows',
    service_tier: 'Express $15',
    rustdesk_id: '482910334',
    ai_diagnosis_summary: 'Adaptador Wi-Fi con pérdida de paquetes en router.',
    reconnection_attempts: 0,
    recovery_email_sent_at: null as string | null,
    recovery_token: '11111111-2222-4333-8444-555555555555',
  };

  // 1. Transición in_progress -> reconnecting_standby (ventana 5 min + 24h + snapshot)
  const standbyPatch = buildStandbyTransitionPatch(baseTicket, {
    nowIso: '2026-11-28T12:00:00.000Z',
    messageCount: 6,
    lastMessagePreview: 'Reiniciando el servicio WLAN AutoConfig...',
  });
  assert.equal(standbyPatch.status, 'reconnecting_standby');
  assert.equal(standbyPatch.disconnected_at, '2026-11-28T12:00:00.000Z');
  assert.equal(standbyPatch.reconnection_deadline_at, '2026-11-28T12:05:00.000Z');
  assert.equal(standbyPatch.reconnect_expires_at, '2026-11-29T12:00:00.000Z');
  assert.equal(standbyPatch.auto_capture_at, null);
  assert.equal(standbyPatch.diagnostic_snapshot.message_count, 6);
  assert.equal(standbyPatch.diagnostic_snapshot.rustdesk_id, '482910334');

  const standbyTicket = { ...baseTicket, ...standbyPatch };
  assert.equal(
    formatCountdownMmSs(standbyTicket.reconnection_deadline_at, Date.parse('2026-11-28T12:02:15.000Z')).label,
    '02:45'
  );
  assert.equal(isStandbyExpired(standbyTicket, Date.parse('2026-11-28T12:04:59.000Z')), false);
  assert.equal(isStandbyExpired(standbyTicket, Date.parse('2026-11-28T12:05:01.000Z')), true);

  // 2. Reconexión por heartbeat dentro del límite de 5 minutos (<= 5 min)
  const quickResume = evaluateHeartbeatRecovery(standbyTicket, {
    nowIso: '2026-11-28T12:03:20.000Z',
  });
  assert.equal(quickResume.resumed, true);
  if (quickResume.resumed) {
    assert.equal(quickResume.patch.status, 'in_progress');
    assert.equal(quickResume.patch.reconnection_attempts, 1);
    assert.equal(quickResume.patch.disconnected_at, null);
    assert.equal(quickResume.patch.reconnection_deadline_at, null);
  }

  // 3. Heartbeat fuera del límite (> 5 min) no auto-reanuda por standby sino marca expirado
  const lateHeartbeat = evaluateHeartbeatRecovery(standbyTicket, {
    nowIso: '2026-11-28T12:06:00.000Z',
  });
  assert.equal(lateHeartbeat.resumed, false);
  if (!lateHeartbeat.resumed) {
    assert.equal(lateHeartbeat.expired, true);
  }

  // 4. Envío de correo de recuperación estrictamente idempotente
  const firstEmail = evaluateRecoveryEmailTransition(standbyTicket, {
    nowIso: '2026-11-28T12:05:05.000Z',
  });
  assert.equal(firstEmail.alreadySent, false);
  assert.equal(firstEmail.shouldSend, true);
  if (firstEmail.shouldSend) {
    assert.equal(firstEmail.patch.status, 'paused_disconnected');
    assert.equal(firstEmail.patch.recovery_email_sent_at, '2026-11-28T12:05:05.000Z');
    assert.equal(firstEmail.patch.auto_capture_at, null);

    const pausedTicket = { ...standbyTicket, ...firstEmail.patch };
    const duplicateEmail = evaluateRecoveryEmailTransition(pausedTicket, {
      nowIso: '2026-11-28T12:08:00.000Z',
    });
    assert.equal(duplicateEmail.alreadySent, true);
    assert.equal(duplicateEmail.shouldSend, false);

    // 5. Reanudación fuera del límite de 5 minutos usando recovery_token válido (dentro de 24h)
    const recoveryUrl = buildRecoveryRoomUrl(
      'https://remotesupport365.com',
      pausedTicket.ticket_code,
      pausedTicket.recovery_token
    );
    assert.equal(
      recoveryUrl,
      'https://remotesupport365.com/sesion/RS-8841?recovery_token=11111111-2222-4333-8444-555555555555'
    );

    const invalidTokenRes = evaluateRecoveryResume(pausedTicket, {
      tokenMatches: false,
      nowIso: '2026-11-28T13:00:00.000Z',
    });
    assert.equal(invalidTokenRes.ok, false);
    if (!invalidTokenRes.ok) assert.equal(invalidTokenRes.reason, 'invalid_token');

    const validResume = evaluateRecoveryResume(pausedTicket, {
      tokenMatches: true,
      nowIso: '2026-11-28T13:00:00.000Z',
    });
    assert.equal(validResume.ok, true);
    if (validResume.ok) {
      assert.equal(validResume.patch.status, 'in_progress');
      assert.equal(validResume.patch.reconnection_attempts, 1);
      assert.equal(validResume.priorityReturnUntil, '2026-11-28T13:03:00.000Z');
      assert.equal(
        validResume.diagnosticSnapshot.priority_return_until,
        '2026-11-28T13:03:00.000Z'
      );
    }

    // 6. Ventana de 24h superada -> rechazo de resume y cierre parcial ($0)
    const expiredResume = evaluateRecoveryResume(pausedTicket, {
      tokenMatches: true,
      nowIso: '2026-11-29T12:01:00.000Z',
    });
    assert.equal(expiredResume.ok, false);
    if (!expiredResume.ok) assert.equal(expiredResume.reason, 'expired');

    assert.equal(
      isRecoveryWindowExpired(pausedTicket, Date.parse('2026-11-29T12:01:00.000Z')),
      true
    );
    const partialClosure = buildPartialClosurePatch(pausedTicket, {
      nowIso: '2026-11-29T12:01:00.000Z',
    });
    assert.equal(partialClosure.status, 'closed_partial');
    assert.equal(partialClosure.payment_status, 'voided');
    assert.equal(partialClosure.auto_capture_at, null);
    assert.match(partialClosure.resolution_notes, /INFORME PARCIAL DE CIERRE/i);
  }
});

test('Fase 0: evaluateCaptureEligibility, resolveExplicitTicketSelection, and closure button parity', async () => {
  const {
    AUTO_CAPTURE_WINDOW_HOURS,
    PREAUTH_WINDOW_HOURS_BY_GATEWAY,
    evaluateCaptureEligibility,
    getClosureActionButtonClasses,
    resolveExplicitTicketSelection,
  } = await import('./ticketLogic');

  assert.ok(
    AUTO_CAPTURE_WINDOW_HOURS < PREAUTH_WINDOW_HOURS_BY_GATEWAY.paypal &&
      AUTO_CAPTURE_WINDOW_HOURS < PREAUTH_WINDOW_HOURS_BY_GATEWAY.stripe,
    'Auto-capture window N must remain strictly shorter than shortest gateway pre-auth window'
  );

  const nowMs = Date.parse('2026-11-29T12:00:00.000Z');
  const authorizedAt = '2026-11-28T12:00:00.000Z';
  const autoCaptureFuture = '2026-11-30T12:00:00.000Z';

  // Pending / un-authorized blocked
  const pendingRes = evaluateCaptureEligibility({
    ticket: { status: 'pending_client_confirmation', payment_status: 'pending' },
    actor: 'client',
    parsedRating: 5,
    authoritativeAmountUsd: 29,
    nowMs,
  });
  assert.equal(pendingRes.eligible, false);

  // Authorized but not pending confirmation blocked
  const inProgressRes = evaluateCaptureEligibility({
    ticket: { status: 'in_progress', payment_status: 'authorized', authorized_at: authorizedAt },
    actor: 'client',
    parsedRating: 5,
    authoritativeAmountUsd: 29,
    nowMs,
  });
  assert.equal(inProgressRes.eligible, false);

  // Expired PayPal pre-auth (>72h) blocked
  const expiredPaypal = evaluateCaptureEligibility({
    ticket: {
      status: 'pending_client_confirmation',
      payment_status: 'authorized',
      payment_gateway: 'paypal',
      authorized_at: '2026-11-26T10:00:00.000Z',
    },
    actor: 'client',
    parsedRating: 5,
    authoritativeAmountUsd: 29,
    nowMs,
  });
  assert.equal(expiredPaypal.eligible, false);

  // Admin cannot auto-capture before 48h window without client confirmation
  const earlyAdmin = evaluateCaptureEligibility({
    ticket: {
      status: 'pending_client_confirmation',
      payment_status: 'authorized',
      payment_gateway: 'stripe',
      authorized_at: authorizedAt,
      auto_capture_at: autoCaptureFuture,
    },
    actor: 'admin',
    parsedRating: null,
    authoritativeAmountUsd: 29,
    nowMs,
  });
  assert.equal(earlyAdmin.eligible, false);

  // Client with valid rating 1..5 inside active window passes with authoritative price
  const validClient = evaluateCaptureEligibility({
    ticket: {
      status: 'pending_client_confirmation',
      payment_status: 'authorized',
      payment_gateway: 'paypal',
      authorized_at: authorizedAt,
      auto_capture_at: autoCaptureFuture,
    },
    actor: 'client',
    parsedRating: 5,
    authoritativeAmountUsd: 29,
    nowMs,
  });
  assert.equal(validClient.eligible, true);
  if (validClient.eligible) assert.equal(validClient.amountUsd, 29);

  // Strict explicit ticket selection without silent tickets[0] fallback
  const pool = [
    { id: 't-1', ticket_code: 'RS-1001', organization_id: 'org-1' },
    { id: 't-2', ticket_code: 'RS-1002', organization_id: 'org-1' },
  ];
  assert.equal(resolveExplicitTicketSelection(pool, null, 'org-1'), null);
  assert.equal(resolveExplicitTicketSelection(pool, 'RS-9999', 'org-1'), null);
  assert.equal(resolveExplicitTicketSelection(pool, 'rs-1002', 'org-1'), 't-2');
  assert.equal(resolveExplicitTicketSelection(pool, 't-1', 'org-1'), 't-1');

  // Closure Sí / No buttons share identical sizing, padding, rounding, font weight and shadow classes
  const confirmCls = getClosureActionButtonClasses('confirm').split(/\s+/);
  const persistCls = getClosureActionButtonClasses('persist').split(/\s+/);
  for (const structuralClass of [
    'w-full',
    'min-h-[44px]',
    'px-4',
    'py-2.5',
    'rounded-xl',
    'text-xs',
    'sm:text-sm',
    'font-bold',
    'shadow-sm',
  ]) {
    assert.ok(confirmCls.includes(structuralClass), `confirm missing ${structuralClass}`);
    assert.ok(persistCls.includes(structuralClass), `persist missing ${structuralClass}`);
  }
});

test('Fase 1 RLS Isolation: technician PII guard, authorized-only non-PII pool projection, SQL migration parity, and Pyme/add-on cleanup', () => {
  const techA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const techB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';

  const unassignedAuthorized = createTicketFromDraft(
    {
      step: 3,
      category: 'Problemas de Wi-Fi o red',
      operatingSystem: 'Windows',
      serviceTier: 'session_30',
      description: 'Wi-Fi se desconecta cada pocos minutos en Windows 11',
      clientName: 'Cliente Privado Pool',
      clientEmail: 'privado.pool@example.com',
      birthDate: '1990-01-15',
      termsAccepted: true,
    },
    { nowIso: '2026-11-29T10:00:00.000Z' }
  );
  unassignedAuthorized.payment_status = 'authorized';
  unassignedAuthorized.status = 'ready_to_connect';
  unassignedAuthorized.rustdesk_id = '987654321';

  const unassignedPending: SupportTicket = {
    ...unassignedAuthorized,
    id: '11111111-1111-4111-8111-111111111202',
    ticket_code: 'RS-7702',
    payment_status: 'pending',
    status: 'waiting_payment',
  };

  const assignedToTechB: SupportTicket = {
    ...unassignedAuthorized,
    id: '11111111-1111-4111-8111-111111111203',
    ticket_code: 'RS-7703',
    status: 'in_progress',
    assigned_to: techB,
    assigned_technician_id: techB,
  };

  // 1. RBAC PII guard: technician blocked on unassigned & other-tech tickets; allowed only on own
  assert.equal(canOperatorReadTicketPii({ userId: techA, role: 'technician' }, unassignedAuthorized), false);
  assert.equal(canOperatorReadTicketPii({ userId: techA, role: 'technician' }, assignedToTechB), false);
  assert.equal(canOperatorReadTicketPii({ userId: techB, role: 'technician' }, assignedToTechB), true);
  assert.equal(canOperatorReadTicketPii({ userId: 'owner-1', role: 'owner' }, unassignedAuthorized), true);
  assert.equal(canOperatorReadTicketPii({ userId: 'sup-1', role: 'supervisor' }, assignedToTechB), true);

  // 2. Unassigned pool requires payment_status = 'authorized' and strips ALL PII fields
  assert.equal(projectUnassignedPoolTicket(unassignedPending), null);
  assert.equal(projectUnassignedPoolTicket(assignedToTechB), null);

  const poolItem = projectUnassignedPoolTicket(unassignedAuthorized);
  assert.ok(poolItem);
  assert.equal(poolItem.category, 'Problemas de Wi-Fi o red');
  assert.equal(poolItem.os_type, 'Windows');
  assert.equal(poolItem.price_usd, 25);
  assert.equal(poolItem.payment_status, 'authorized');
  for (const forbiddenPiiKey of [
    'client_name',
    'client_email',
    'client_birth_date',
    'rustdesk_id',
    'problem_description',
    'client_session_token',
  ]) {
    assert.equal(forbiddenPiiKey in (poolItem as unknown as Record<string, unknown>), false);
  }

  // Redacted UI hydration keeps PII masked until claimed
  const redactedTicket = hydrateRedactedPoolTicket(poolItem);
  assert.equal(redactedTicket.is_pool_redacted, true);
  assert.equal(redactedTicket.client_email, '');
  assert.equal(redactedTicket.rustdesk_id, null);

  // 3. SQL migration + schema.sql SI-04 parity check
  const migrationSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261129000000_rls_marketplace_isolation.sql'),
    'utf8'
  );
  const pricingMigrationSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/20261129020000_pricing_session_tiers.sql'),
    'utf8'
  );
  const schemaSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/schema.sql'),
    'utf8'
  );
  for (const [label, sql] of [
    ['migration', migrationSql],
    ['schema.sql', schemaSql],
  ] as const) {
    assert.ok(sql.includes('function public.is_org_staff_manager'), `${label} missing is_org_staff_manager`);
    assert.ok(sql.includes('assigned_to = (select auth.uid())'), `${label} missing technician assigned_to isolation`);
    assert.ok(sql.includes('function public.get_unassigned_ticket_pool()'), `${label} missing get_unassigned_ticket_pool`);
    assert.ok(sql.includes("t.payment_status = 'authorized'"), `${label} pool missing payment_status='authorized' filter`);
    assert.ok(sql.includes("and payment_status = 'authorized'"), `${label} claim_ticket_atomically missing authorized guard`);
  }
  for (const [label, sql] of [
    ['pricing migration', pricingMigrationSql],
    ['schema.sql', schemaSql],
  ] as const) {
    assert.ok(sql.includes("'session_30'"), `${label} missing session_30 tier`);
    assert.ok(sql.includes("'session_50'"), `${label} missing session_50 tier`);
    assert.ok(sql.includes("'session_60'"), `${label} missing session_60 tier`);
    assert.ok(sql.includes("'Express $15'"), `${label} missing historical Express $15 tier compatibility`);
    assert.ok(sql.includes('default 55'), `${label} missing default 55% commission`);
  }

  // Ensure get_unassigned_ticket_pool return signature has zero PII columns
  const poolFnBlock = pricingMigrationSql.slice(
    pricingMigrationSql.indexOf('function public.get_unassigned_ticket_pool()'),
    pricingMigrationSql.indexOf('revoke all on function public.get_unassigned_ticket_pool()')
  );
  for (const piiCol of ['client_name', 'client_email', 'rustdesk_id', 'problem_description', 'client_session_token']) {
    assert.equal(poolFnBlock.includes(piiCol), false, `pool RPC must not expose ${piiCol}`);
  }

  // 4. Fase 1 catalog & feature flag checks
  assert.equal(FEATURE_FLAGS.ENABLE_PYME_PLANS, false);
  assert.equal(DEFAULT_SERVICE_PLANS.some((p) => p.slug === 'addon-priority-12'), false);
});

test('Fase 5: evaluateClosureEvidence enforces client consent, tech start, and configurable mutual heartbeat overlap', async () => {
  const { evaluateClosureEvidence } = await import('./ticketLogic.ts');

  const baseNow = Date.parse('2026-11-30T17:00:00.000Z');
  const isoAt = (offsetMin: number) => new Date(baseNow + offsetMin * 60_000).toISOString();

  // Missing all 3 pillars
  const missingAll = evaluateClosureEvidence(
    {
      consent_accepted: false,
      payment_status: 'pending',
      assigned_to: null,
      claimed_at: null,
    },
    { minPresenceMinutes: 3 }
  );
  assert.equal(missingAll.ok, false);
  if (!missingAll.ok) {
    assert.deepEqual(missingAll.missing, [
      'client_authorization_missing',
      'technician_start_missing',
      'mutual_heartbeat_missing',
    ]);
  }

  // Insufficient overlap (client 0..4m, tech 2..4m => 2m < 3m)
  const shortOverlap = evaluateClosureEvidence(
    {
      consent_accepted: true,
      payment_status: 'authorized',
      assigned_technician_id: 'tech-1',
      claimed_at: isoAt(0),
      client_first_heartbeat_at: isoAt(0),
      client_last_heartbeat_at: isoAt(4),
      technician_first_heartbeat_at: isoAt(2),
      technician_last_heartbeat_at: isoAt(4),
    },
    { minPresenceMinutes: 3 }
  );
  assert.equal(shortOverlap.ok, false);
  if (!shortOverlap.ok) {
    assert.deepEqual(shortOverlap.missing, ['insufficient_presence_duration']);
    assert.equal(shortOverlap.presenceMinutes, 2);
  }

  // Valid double evidence (overlap 1..5m => 4m >= 3m)
  const valid = evaluateClosureEvidence(
    {
      consent_accepted: true,
      payment_status: 'authorized',
      assigned_technician_id: 'tech-1',
      claimed_at: isoAt(0),
      client_first_heartbeat_at: isoAt(0),
      client_last_heartbeat_at: isoAt(5),
      technician_first_heartbeat_at: isoAt(1),
      technician_last_heartbeat_at: isoAt(6),
    },
    { minPresenceMinutes: 3 }
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.presenceMinutes, 4);
    assert.equal(valid.requiredMinutes, 3);
  }
});

test('Fase 7: evaluateAutoCaptureCandidate blocks disputed or incomplete-evidence tickets and allows valid 48h due tickets', async () => {
  const { evaluateAutoCaptureCandidate } = await import('./ticketLogic.ts');

  const nowMs = Date.parse('2026-12-02T18:00:00.000Z');
  const dueAutoCaptureIso = new Date(nowMs - 60_000).toISOString();
  const authAtIso = new Date(nowMs - 50 * 3600 * 1000).toISOString();

  const disputed = evaluateAutoCaptureCandidate(
    {
      status: 'pending_client_confirmation',
      payment_status: 'authorized',
      payment_gateway: 'stripe',
      authorized_at: authAtIso,
      auto_capture_at: dueAutoCaptureIso,
      disputed_at: new Date(nowMs - 3600 * 1000).toISOString(),
      closure_evidence_verified_at: authAtIso,
    },
    { authoritativeAmountUsd: 25, minPresenceMinutes: 3, nowMs }
  );
  assert.equal(disputed.eligible, false);
  if (!disputed.eligible) assert.equal(disputed.reason, 'disputed');

  const incomplete = evaluateAutoCaptureCandidate(
    {
      status: 'pending_client_confirmation',
      payment_status: 'authorized',
      payment_gateway: 'stripe',
      authorized_at: authAtIso,
      auto_capture_at: dueAutoCaptureIso,
      consent_accepted: false,
    },
    { authoritativeAmountUsd: 25, minPresenceMinutes: 3, nowMs }
  );
  assert.equal(incomplete.eligible, false);
  if (!incomplete.eligible) assert.equal(incomplete.reason, 'incomplete_evidence');

  const eligible = evaluateAutoCaptureCandidate(
    {
      status: 'pending_client_confirmation',
      payment_status: 'authorized',
      payment_gateway: 'stripe',
      authorized_at: authAtIso,
      auto_capture_at: dueAutoCaptureIso,
      closure_evidence_verified_at: authAtIso,
    },
    { authoritativeAmountUsd: 25, minPresenceMinutes: 3, nowMs }
  );
  assert.equal(eligible.eligible, true);
  if (eligible.eligible) assert.equal(eligible.amountUsd, 25);
});

