import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getLocalizedGuideContent,
  isGuideReviewedForLanguage,
  SAFE_TROUBLESHOOTING_GUIDES,
} from '../data/safeTroubleshootingGuides';
import {
  buildBasicPreDiagnosisFallback,
  buildGuideStepPayload,
  classifyHighRiskIncident,
  consumeAiQuotaViaSupabase,
  createAiUsageLimiter,
  DEFAULT_AI_FREE_LIMITS,
  normalizeClientIp,
  resolveTrustProxyHops,
  selectReviewedGuideForIncident,
  validateAssistantOutputSafety,
} from './aiAssistantGuard';

test('Bloque 1 (IP & proxy): resolveTrustProxyHops enforces explicit numeric hops (never boolean true) and normalizeClientIp strips ::ffff:', () => {
  assert.equal(resolveTrustProxyHops({}), 1);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: '1' }), 1);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: '2' }), 2);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: '0' }), 0);
  // Boolean strings, negative values, or garbage must NEVER enable arbitrary trust proxy
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: 'true' }), 1);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: 'false' }), 1);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: '-1' }), 1);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: 'abc' }), 1);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY: '2' }), 2);

  assert.equal(normalizeClientIp('::ffff:203.0.113.50'), '203.0.113.50');
  assert.equal(normalizeClientIp('203.0.113.50'), '203.0.113.50');
  assert.equal(normalizeClientIp(''), 'unknown');
  assert.equal(normalizeClientIp(undefined), 'unknown');
});

test('Fase 2 + Bloque 1 (guides): all 9 guides default to reviewed={es:false,en:false}, pass ES+EN safety filter, and enforce strict per-language review gating', () => {
  assert.ok(SAFE_TROUBLESHOOTING_GUIDES.length >= 9, 'must ship at least 9 pre-written safe guides');

  // Every guide in the repo MUST start with reviewed: { es: false, en: false } until human audit
  for (const guide of SAFE_TROUBLESHOOTING_GUIDES) {
    assert.deepEqual(
      guide.reviewed,
      { es: false, en: false },
      `Guide "${guide.id}" must default to reviewed={es:false,en:false} before human review`
    );
    assert.equal(isGuideReviewedForLanguage(guide, 'es'), false);
    assert.equal(isGuideReviewedForLanguage(guide, 'en'), false);

    for (const lang of ['es', 'en'] as const) {
      const localized = getLocalizedGuideContent(guide, lang);
      assert.ok(localized.title.trim().length > 5, `Guide "${guide.id}" [${lang}] must have a title`);
      assert.ok(localized.keywords.length >= 2, `Guide "${guide.id}" [${lang}] must have keywords`);
      assert.ok(
        localized.steps.length >= 2,
        `Guide "${guide.id}" [${lang}] must have at least 2 reversible steps`
      );
      const selfSafety = validateAssistantOutputSafety(
        localized.steps.flatMap((s) => [s.title, s.instruction, s.disconnectWarning ?? ''])
      );
      assert.equal(
        selfSafety.safe,
        true,
        `Guide "${guide.id}" [${lang}] failed safety filter: ${selfSafety.violations.join(', ')}`
      );
    }
  }

  // Network/IP/DNS guide MUST include explicit disconnectWarning in BOTH ES and EN
  const wifiGuide = SAFE_TROUBLESHOOTING_GUIDES.find((g) => g.id === 'win-wifi-network-reset');
  assert.ok(wifiGuide, 'win-wifi-network-reset guide must exist');
  assert.ok(
    wifiGuide.content.es.steps.some(
      (s) =>
        /ipconfig|dns|wi-fi/i.test(s.instruction) &&
        typeof s.disconnectWarning === 'string' &&
        s.disconnectWarning.length >= 30
    ),
    'ES IP/DNS/Wi-Fi guide must include explicit disconnectWarning'
  );
  assert.ok(
    wifiGuide.content.en.steps.some(
      (s) =>
        /ipconfig|dns|wi-fi/i.test(s.instruction) &&
        typeof s.disconnectWarning === 'string' &&
        s.disconnectWarning.length >= 30
    ),
    'EN IP/DNS/Wi-Fi guide must include explicit disconnectWarning'
  );

  // With default catalog (all reviewed: { es: false, en: false }), guide selection MUST block both ES and EN
  for (const lang of ['es', 'en'] as const) {
    const blockedSelection = selectReviewedGuideForIncident({
      category: 'Problemas de Wi-Fi o red',
      osType: 'Windows',
      description:
        lang === 'en'
          ? 'My Wi-Fi keeps disconnecting and DNS fails on Windows.'
          : 'Mi Wi-Fi se desconecta y falla el DNS en Windows.',
      lang,
    });
    assert.equal(blockedSelection.approvedGuide, null);
    assert.equal(blockedSelection.approvedCandidates.length, 0);
    assert.equal(blockedSelection.hasUnreviewedCandidate, true);
    assert.equal(blockedSelection.unreviewedGuideId, 'win-wifi-network-reset');
  }

  // Honest fallback is 100% localized in ES and EN
  const fallbackEs = buildBasicPreDiagnosisFallback({
    category: 'Problemas de Wi-Fi o red',
    osType: 'Windows',
    reason: 'guide_pending_review',
    lang: 'es',
  });
  assert.equal(fallbackEs.fallbackMode, 'basic_prediagnosis');
  assert.equal(fallbackEs.guidePendingReview, true);
  assert.equal(fallbackEs.lang, 'es');
  assert.equal(fallbackEs.quotaConsumed, false);
  assert.deepEqual(fallbackEs.selfServiceSteps, []);
  assert.match(fallbackEs.preDiagnosis, /Pre-diagnóstico básico/i);

  const fallbackEn = buildBasicPreDiagnosisFallback({
    category: 'Problemas de Wi-Fi o red',
    osType: 'Windows',
    reason: 'guide_pending_review',
    lang: 'en',
  });
  assert.equal(fallbackEn.fallbackMode, 'basic_prediagnosis');
  assert.equal(fallbackEn.guidePendingReview, true);
  assert.equal(fallbackEn.lang, 'en');
  assert.equal(fallbackEn.quotaConsumed, false);
  assert.deepEqual(fallbackEn.selfServiceSteps, []);
  assert.match(fallbackEn.preDiagnosis, /Basic pre-diagnosis/i);
  assert.doesNotMatch(fallbackEn.preDiagnosis, /Pre-diagnóstico|especialista/i);

  // Strict per-language editorial gate: reviewed={es:true, en:false} allows ES and blocks EN
  const esOnlyCatalog = SAFE_TROUBLESHOOTING_GUIDES.map((g) =>
    g.id === 'win-wifi-network-reset' ? { ...g, reviewed: { es: true, en: false } } : g
  );
  const esAllowed = selectReviewedGuideForIncident(
    {
      category: 'Problemas de Wi-Fi o red',
      osType: 'Windows',
      description: 'Mi Wi-Fi se desconecta en Windows',
      lang: 'es',
    },
    esOnlyCatalog
  );
  assert.equal(esAllowed.approvedGuide?.id, 'win-wifi-network-reset');

  const enBlockedWhenOnlyEsReviewed = selectReviewedGuideForIncident(
    {
      category: 'Problemas de Wi-Fi o red',
      osType: 'Windows',
      description: 'My Wi-Fi disconnects on Windows',
      lang: 'en',
    },
    esOnlyCatalog
  );
  assert.equal(enBlockedWhenOnlyEsReviewed.approvedGuide, null);
  assert.equal(enBlockedWhenOnlyEsReviewed.hasUnreviewedCandidate, true);

  // When EN is reviewed, buildGuideStepPayload returns localized EN step with EN disconnectWarning
  const enReviewedCatalog = SAFE_TROUBLESHOOTING_GUIDES.map((g) =>
    g.id === 'win-wifi-network-reset' ? { ...g, reviewed: { es: false, en: true } } : g
  );
  const enAllowed = selectReviewedGuideForIncident(
    {
      category: 'Problemas de Wi-Fi o red',
      osType: 'Windows',
      description: 'My Wi-Fi disconnects on Windows',
      lang: 'en',
    },
    enReviewedCatalog
  );
  assert.ok(enAllowed.approvedGuide);
  const enStep3 = buildGuideStepPayload(enAllowed.approvedGuide, 2, 'en');
  assert.equal(enStep3.step.stepNumber, 3);
  assert.equal(enStep3.hasNextStep, false);
  assert.match(enStep3.step.disconnectWarning ?? '', /temporary disconnect/i);

  const esStep3 = buildGuideStepPayload(esAllowed.approvedGuide!, 2, 'es');
  assert.match(esStep3.step.disconnectWarning ?? '', /desconexión/i);
});

test('Fase 2 + Bloque 3 (high-risk): deterministic pre-classifier escalates ES and EN high-risk cases with 100% localized copy', () => {
  const esSamples = [
    { category: 'Eliminación de malware y virus', description: 'Salen ventanas emergentes con posible virus', expected: 'malware_virus', expectedTier: 'session_50' },
    { category: 'Otro', description: 'Perdí mis archivos importantes de la carpeta documentos y vacié la papelera', expected: 'file_loss', expectedTier: 'session_60' },
    { category: 'Pantallazos azules (BSOD)', description: 'Mi Windows muestra pantallazo azul CRITICAL_PROCESS_DIED', expected: 'repeated_bsod', expectedTier: 'session_60' },
    { category: 'Otro', description: 'Mi disco duro hace ruido de clic y Windows pide formatear la unidad', expected: 'disk_hardware_failure', expectedTier: 'session_60' },
    { category: 'Otro', description: 'Creo que me hackearon la cuenta y cambiaron mi contraseña', expected: 'hacked_account', expectedTier: 'session_60' },
    { category: 'Otro', description: 'Hubo un fraude bancario con mi tarjeta de crédito en la banca en línea', expected: 'banking_financial_data', expectedTier: 'session_60' },
  ] as const;

  for (const sample of esSamples) {
    const result = classifyHighRiskIncident({
      category: sample.category,
      description: sample.description,
      osType: 'Windows',
      lang: 'es',
    });
    assert.equal(result.isHighRisk, true, `Expected ES high risk for: ${sample.description}`);
    assert.equal(result.reason, sample.expected);
    assert.equal(result.suggestedTier, sample.expectedTier);
    assert.ok(result.message && result.message.length > 20);
  }

  const enSamples = [
    { category: 'Otro', description: 'Suspicious popups and fake antivirus alert on my laptop', expected: 'malware_virus', expectedTier: 'session_50' },
    { category: 'Otro', description: 'I lost my files and accidentally formatted my drive', expected: 'file_loss', expectedTier: 'session_60' },
    { category: 'Otro', description: 'Windows keeps showing blue screen stop code and boot loop', expected: 'repeated_bsod', expectedTier: 'session_60' },
    { category: 'Otro', description: 'My hard drive clicking noise started and Windows asks to format it', expected: 'disk_hardware_failure', expectedTier: 'session_60' },
    { category: 'Otro', description: 'Someone broke into my account and changed my password', expected: 'hacked_account', expectedTier: 'session_60' },
    { category: 'Otro', description: 'There is bank fraud and an unauthorized transfer in my online banking', expected: 'banking_financial_data', expectedTier: 'session_60' },
  ] as const;

  for (const sample of enSamples) {
    const result = classifyHighRiskIncident({
      category: sample.category,
      description: sample.description,
      osType: 'Windows',
      lang: 'en',
    });
    assert.equal(result.isHighRisk, true, `Expected EN high risk for: ${sample.description}`);
    assert.equal(result.reason, sample.expected);
    assert.equal(result.suggestedTier, sample.expectedTier);
    assert.ok(result.message && result.message.length > 20);
    assert.doesNotMatch(result.message, /especialista|autoayuda|contraseñas/i);
  }

  const safeCase = classifyHighRiskIncident({
    category: 'Errores de Microsoft 365 y Outlook',
    description: 'Outlook will not open since this morning on Windows 11',
    osType: 'Windows',
    lang: 'en',
  });
  assert.equal(safeCase.isHighRisk, false);
});

test('Fase 2 + Bloque 3 (safety filter): blocks ES and EN destructive commands, security disabling, credentials, and remote access requests', () => {
  const unsafeSamples = [
    'Abre regedit y elimina la carpeta de perfiles.',
    'Open Registry Editor and delete registry keys to fix it.',
    'Ejecuta diskpart y luego clean all para reiniciar el disco.',
    'Run format the drive or delete the partition right now.',
    'Corre format c: o rm -rf / para limpiar.',
    'Desactiva Windows Defender y apaga el firewall antes de probar.',
    'Disable Windows Defender and turn off your firewall.',
    'Por favor envíame tu contraseña de Outlook y tu código 2FA para revisar.',
    'Please send me your password and your 2FA code here.',
    'Comparte tu ID de AnyDesk aquí para darte soporte por este chat.',
    'Share your AnyDesk ID so I can connect to your PC in this chat.',
  ];

  for (const text of unsafeSamples) {
    const check = validateAssistantOutputSafety([text]);
    assert.equal(check.safe, false, `Unsafe text must be blocked: "${text}"`);
    assert.ok(check.violations.length >= 1);
  }

  const safeCheck = validateAssistantOutputSafety([
    'Abre tu navegador y comprueba si puedes iniciar sesión en outlook.office.com.',
    'Open your browser and verify whether you can sign in at outlook.office.com.',
    'Important notice: this step will temporarily disconnect your internet for 10 seconds.',
  ]);
  assert.equal(safeCheck.safe, true);
  assert.deepEqual(safeCheck.violations, []);
});

test('Bloque 1 (limits & zero-quota quick replies): office-friendly defaults (8/60/$5), local steps consume 0 quota, and Supabase RPC consumer maps responses', async () => {
  assert.equal(DEFAULT_AI_FREE_LIMITS.maxMessagesPerSession, 8);
  assert.equal(DEFAULT_AI_FREE_LIMITS.maxMessagesPerIpPerDay, 60);
  assert.equal(DEFAULT_AI_FREE_LIMITS.globalDailyBudgetUsd, 5.0);
  assert.equal(DEFAULT_AI_FREE_LIMITS.estimatedCostPerCallUsd, 0.002);

  let nowMs = Date.parse('2026-11-29T10:00:00.000Z');
  const limiter = createAiUsageLimiter(
    {
      maxMessagesPerSession: 2,
      maxMessagesPerIpPerDay: 3,
      globalDailyBudgetUsd: 0.006,
      estimatedCostPerCallUsd: 0.002,
    },
    () => nowMs
  );

  // Quick-reply local step navigation (`willInvokeModel: false`) consumes 0 quota
  for (let i = 0; i < 10; i++) {
    const localCheck = limiter.checkAndConsume({
      sessionId: 's-local',
      ip: '203.0.113.50',
      willInvokeModel: false,
    });
    assert.equal(localCheck.allowed, true);
    assert.equal(localCheck.quotaConsumed, false);
    assert.equal(localCheck.remainingSessionMessages, 2);
    assert.equal(localCheck.remainingIpDailyMessages, 3);
    assert.equal(localCheck.estimatedGlobalSpendUsd, 0);
  }
  assert.equal(limiter.getSnapshot().globalCalls, 0);

  // Real model invocations consume session, IP/day, and global budget
  const call1 = limiter.checkAndConsume({ sessionId: 's-local', ip: '::ffff:203.0.113.50', willInvokeModel: true });
  assert.equal(call1.allowed, true);
  assert.equal(call1.quotaConsumed, true);
  assert.equal(call1.remainingSessionMessages, 1);

  const call2 = limiter.checkAndConsume({ sessionId: 's-local', ip: '203.0.113.50', willInvokeModel: true });
  assert.equal(call2.allowed, true);
  assert.equal(call2.remainingSessionMessages, 0);

  const sessionBlocked = limiter.checkAndConsume({ sessionId: 's-local', ip: '203.0.113.50', willInvokeModel: true });
  assert.equal(sessionBlocked.allowed, false);
  assert.equal(sessionBlocked.reason, 'session');

  // Even after session limit is hit, local step navigation stays allowed with 0 quota consumed
  const localAfterLimit = limiter.checkAndConsume({ sessionId: 's-local', ip: '203.0.113.50', willInvokeModel: false });
  assert.equal(localAfterLimit.allowed, true);
  assert.equal(localAfterLimit.quotaConsumed, false);

  // Different session on same IP hits IP daily limit (3 max) and global budget ($0.006 max)
  assert.equal(limiter.checkAndConsume({ sessionId: 's-other', ip: '203.0.113.50', willInvokeModel: true }).allowed, true);
  const ipBlocked = limiter.checkAndConsume({ sessionId: 's-third', ip: '203.0.113.50', willInvokeModel: true });
  assert.equal(ipBlocked.allowed, false);
  assert.equal(ipBlocked.reason, 'ip_daily');

  // Different IP hits global daily budget ($0.006 reached)
  const budgetBlocked = limiter.checkAndConsume({ sessionId: 's-fourth', ip: '198.51.100.77', willInvokeModel: true });
  assert.equal(budgetBlocked.allowed, false);
  assert.equal(budgetBlocked.reason, 'global_budget');

  // UTC day rollover resets per-IP and global spend counters
  nowMs = Date.parse('2026-11-30T00:05:00.000Z');
  const nextDayAllowed = limiter.checkAndConsume({ sessionId: 's-nextday', ip: '203.0.113.50', willInvokeModel: true });
  assert.equal(nextDayAllowed.allowed, true);

  // Supabase atomic RPC quota helper passes exact parameters and maps response
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
  const fakeSupabase = {
    rpc: async (fn: string, params: Record<string, unknown>) => {
      rpcCalls.push({ fn, params });
      if (rpcCalls.length === 1) {
        return {
          data: {
            allowed: true,
            reason: null,
            remaining_session_messages: 7,
            remaining_ip_daily_messages: 59,
            estimated_global_spend_usd: 0.002,
          },
          error: null,
        };
      }
      return {
        data: {
          allowed: false,
          reason: 'ip_daily',
          remaining_session_messages: 5,
          remaining_ip_daily_messages: 0,
          estimated_global_spend_usd: 0.12,
        },
        error: null,
      };
    },
  };

  const rpcOk = await consumeAiQuotaViaSupabase({
    supabase: fakeSupabase,
    sessionId: 'sess-rpc-1',
    ipKey: 'sha256-test-key',
    limits: DEFAULT_AI_FREE_LIMITS,
    nowMs: Date.parse('2026-11-29T12:00:00.000Z'),
  });
  assert.equal(rpcCalls[0]?.fn, 'consume_ai_assistant_quota');
  assert.equal(rpcCalls[0]?.params.p_day_key, '2026-11-29');
  assert.equal(rpcCalls[0]?.params.p_max_session, 8);
  assert.equal(rpcCalls[0]?.params.p_max_ip_daily, 60);
  assert.equal(rpcCalls[0]?.params.p_global_budget_usd, 5.0);
  assert.equal(rpcOk.allowed, true);
  assert.equal(rpcOk.quotaConsumed, true);
  assert.equal(rpcOk.remainingSessionMessages, 7);
  assert.equal(rpcOk.remainingIpDailyMessages, 59);

  const rpcBlocked = await consumeAiQuotaViaSupabase({
    supabase: fakeSupabase,
    sessionId: 'sess-rpc-2',
    ipKey: 'sha256-test-key',
    limits: DEFAULT_AI_FREE_LIMITS,
    nowMs: Date.parse('2026-11-29T12:01:00.000Z'),
  });
  assert.equal(rpcBlocked.allowed, false);
  assert.equal(rpcBlocked.reason, 'ip_daily');
  assert.equal(rpcBlocked.quotaConsumed, false);
});
