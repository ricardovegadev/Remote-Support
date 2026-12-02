import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import Stripe from 'stripe';

// Isolate HTTP tests from local workspace .env credentials so npm test is 100% deterministic.
const ISOLATED_TEST_ENV: Record<string, string> = {
  SUPABASE_URL: 'https://YOUR_PROJECT_ID.supabase.co',
  VITE_SUPABASE_URL: 'https://YOUR_PROJECT_ID.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'YOUR_SERVICE_ROLE_KEY',
  VITE_SUPABASE_ANON_KEY: 'YOUR_ANON_KEY',
  STRIPE_SECRET_KEY: '',
  STRIPE_WEBHOOK_SECRET: '',
  PAYPAL_CLIENT_ID: '',
  PAYPAL_CLIENT_SECRET: '',
  PAYPAL_WEBHOOK_ID: '',
  SMTP_HOST: '',
  SMTP_USER: '',
  SMTP_PASS: '',
  RESEND_API_KEY: '',
  PAYMENTS_MODE: 'sandbox',
};
Object.assign(process.env, ISOLATED_TEST_ENV);

function waitForHealth(port: number, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (res.ok) {
          resolve();
          return;
        }
      } catch {
        // Server still booting
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Server on port ${port} did not become healthy in ${timeoutMs}ms`));
        return;
      }
      setTimeout(() => void tick(), 200);
    };
    void tick();
  });
}

function startServerProcess(
  port: number,
  envOverrides: Record<string, string>
): ChildProcess {
  return spawn(process.execPath, ['./node_modules/tsx/dist/cli.mjs', 'server.ts', `--port=${port}`], {
    env: {
      ...process.env,
      ...ISOLATED_TEST_ENV,
      DISABLE_HMR: 'true',
      ...envOverrides,
    },
    stdio: 'ignore',
  });
}

function computeNextTicketCode(code: string): string {
  const clean = code.trim().toUpperCase();
  const numMatch = /^RS-(\d+)$/i.exec(clean);
  if (numMatch) {
    const num = Number(numMatch[1]);
    const next = num >= 9999 ? 1000 : num + 1;
    return `RS-${String(next).padStart(4, '0')}`;
  }
  const lastChar = clean.slice(-1);
  const nextChar = lastChar === '9' ? 'A' : lastChar === 'Z' ? '0' : String.fromCharCode(lastChar.charCodeAt(0) + 1);
  return `${clean.slice(0, -1)}${nextChar}`;
}

test('Server Phase 0 production mode fails closed without Supabase/SMTP and blocks x-demo-role bypass', async () => {
  const port = 3211;
  const srv = startServerProcess(port, {
    NODE_ENV: 'production',
    PAYMENTS_MODE: 'live',
    PORT: String(port),
  });

  try {
    await waitForHealth(port);

    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean };
    assert.equal(health.ok, true);

    // 1. Production rejects /api/technicians/apply with 503 when Supabase is missing
    const applyRes = await fetch(`http://127.0.0.1:${port}/api/technicians/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Prod Test User',
        email: 'prod-test@example.com',
        country: 'EC',
        birth_date: '1990-01-01',
        modality: 'full_time',
        specialties: ['Windows & BSOD'],
        nda_accepted: true,
        nda_signed_name: 'Prod Test User',
        technical_score: 100,
        attitude_score: 100,
        total_score: 100,
        answers: {},
      }),
    });
    assert.equal(applyRes.status, 503);

    // 2. Forged x-demo-role without Bearer JWT cannot bypass operator auth
    const adminBypassRes = await fetch(
      `http://127.0.0.1:${port}/api/admin/technician-applications`,
      { headers: { 'x-demo-role': 'owner' } }
    );
    assert.equal(adminBypassRes.status, 401);

    const telRes = await fetch(`http://127.0.0.1:${port}/api/telemetry/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-demo-role': 'owner',
      },
      body: JSON.stringify({ category: 'rbac', name: 'poison', status: 'warn' }),
    });
    assert.equal(telRes.status, 401);

    // 3. Production blocks room reads without Supabase, privacy OTP without SMTP, and sandbox webhook simulator
    const roomRes = await fetch(`http://127.0.0.1:${port}/api/tickets/RS-1024`);
    assert.equal(roomRes.status, 503);

    const otpRes = await fetch(`http://127.0.0.1:${port}/api/privacy/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'export', ticketCode: 'RS-1024' }),
    });
    assert.equal(otpRes.status, 503);

    const sandboxWhRes = await fetch(
      `http://127.0.0.1:${port}/api/payments/sandbox/dispatch-webhook`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketCode: 'RS-1024', gateway: 'stripe' }),
      }
    );
    assert.equal(sandboxWhRes.status, 403);

    // 4. Unknown /api/* route returns 404 JSON
    const notFoundRes = await fetch(`http://127.0.0.1:${port}/api/nonexistent-route`);
    assert.equal(notFoundRes.status, 404);
  } finally {
    srv.kill('SIGTERM');
  }
});

test('Server Phase 0a-0d enforces room tokens, email OTP privacy, webhook-only payments, and Bearer RBAC', async () => {
  const prevPaymentsMode = process.env.PAYMENTS_MODE;
  const prevStripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const prevStripeKey = process.env.STRIPE_SECRET_KEY;

  process.env.PAYMENTS_MODE = 'sandbox';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_phase0_secret';
  delete process.env.STRIPE_SECRET_KEY;

  const { createServerApp } = await import('../../server.ts');

  const app = createServerApp({
    verifyOperatorToken: async (token) => {
      if (token === 'tok_owner') return { userId: 'user-owner', role: 'owner' };
      if (token === 'tok_admin') return { userId: 'user-admin', role: 'admin' };
      if (token === 'tok_tech') return { userId: 'user-tech', role: 'technician' };
      return null;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // --- 0d: Operator Auth & RBAC (no x-demo-role bypass) ---
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/technician-applications`, {
      headers: { 'x-demo-role': 'owner' },
    });
    assert.equal(unauthAdmin.status, 401);

    const invalidBearerAdmin = await fetch(`${baseUrl}/api/admin/technician-applications`, {
      headers: { Authorization: 'Bearer forged_token' },
    });
    assert.equal(invalidBearerAdmin.status, 403);

    const techAdminDenied = await fetch(`${baseUrl}/api/admin/technician-applications`, {
      headers: { Authorization: 'Bearer tok_tech' },
    });
    assert.equal(techAdminDenied.status, 403);

    const ownerAdminAllowed = await fetch(`${baseUrl}/api/admin/technician-applications`, {
      headers: { Authorization: 'Bearer tok_owner' },
    });
    assert.equal(ownerAdminAllowed.status, 200);

    const techTelemetryAllowed = await fetch(`${baseUrl}/api/telemetry/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_tech',
      },
      body: JSON.stringify({ category: 'ai', name: 'unit_test', status: 'ok' }),
    });
    assert.equal(techTelemetryAllowed.status, 202);

    // --- 0d/P0: Server-side technician assessment grading ---
    const applyRes = await fetch(`${baseUrl}/api/technicians/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Spoof Attempt',
        email: 'spoof-ci@example.com',
        country: 'EC',
        birth_date: '1990-05-05',
        modality: 'full_time',
        specialties: ['Windows & BSOD'],
        nda_accepted: true,
        nda_signed_name: 'Spoof Attempt',
        technical_score: 100,
        attitude_score: 100,
        total_score: 100,
        answers: {},
      }),
    });
    assert.equal(applyRes.status, 201);
    const applyData = (await applyRes.json()) as {
      application?: { total_score: number; recommendation: string };
    };
    assert.equal(applyData.application?.total_score, 0);
    assert.equal(applyData.application?.recommendation, 'recommended_reject');

    // --- 0a: Room token enforcement & RS-N+1 isolation ---
    const createTicketPayload = (email: string, serviceTier: string) => ({
      clientName: 'Laura Méndez',
      clientEmail: email,
      birthDate: '1991-04-12',
      termsAccepted: true,
      category: 'Problemas de Wi-Fi o red',
      osType: 'Windows',
      serviceTier,
      billingMode: 'one_time',
      description: 'La conexión VPN corporativa cae cada 5 minutos en Windows 11.',
      marketingOptIn: false,
    });

    const createResA = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(createTicketPayload('laura.a@example.com', 'session_30')),
    });
    assert.equal(createResA.status, 201);
    const dataA = (await createResA.json()) as {
      ticket: { id: string; ticket_code: string; client_session_token: string };
    };
    const ticketA = dataA.ticket;
    assert.match(ticketA.ticket_code, /^RS-[A-Z0-9]{4,12}$/i);
    assert.match(ticketA.client_session_token, /^[a-f0-9]{64}$/);

    const createResB = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(createTicketPayload('laura.b@example.com', 'session_50')),
    });
    assert.equal(createResB.status, 201);
    const ticketB = ((await createResB.json()) as {
      ticket: { id: string; ticket_code: string; client_session_token: string };
    }).ticket;

    // Missing token -> 403
    const noTokRes = await fetch(`${baseUrl}/api/tickets/${ticketA.ticket_code}`);
    assert.equal(noTokRes.status, 403);

    // Wrong token -> 403
    const wrongTokRes = await fetch(`${baseUrl}/api/tickets/${ticketA.ticket_code}`, {
      headers: { 'x-ticket-token': '0'.repeat(64) },
    });
    assert.equal(wrongTokRes.status, 403);

    // Cross-ticket RS-N+1 and ticketB access using ticketA's token -> 403
    const adjacentCode = computeNextTicketCode(ticketA.ticket_code);
    const adjacentRes = await fetch(`${baseUrl}/api/tickets/${adjacentCode}`, {
      headers: { 'x-ticket-token': ticketA.client_session_token },
    });
    assert.equal(adjacentRes.status, 403);

    const crossTicketRes = await fetch(`${baseUrl}/api/tickets/${ticketB.ticket_code}`, {
      headers: { 'x-ticket-token': ticketA.client_session_token },
    });
    assert.equal(crossTicketRes.status, 403);

    // Valid token -> 200
    const validRoomRes = await fetch(`${baseUrl}/api/tickets/${ticketA.ticket_code}`, {
      headers: { 'x-ticket-token': ticketA.client_session_token },
    });
    assert.equal(validRoomRes.status, 200);

    // CSAT requires valid room token, explicit resolved boolean, and 1-5 rating when resolved=true
    const csatNoToken = await fetch(`${baseUrl}/api/tickets/${ticketA.id}/csat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolved: true, rating: 5 }),
    });
    assert.equal(csatNoToken.status, 403);

    const badCsatRange = await fetch(`${baseUrl}/api/tickets/${ticketA.id}/csat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({ resolved: true, rating: 9 }),
    });
    assert.equal(badCsatRange.status, 400);

    const missingRatingOnResolved = await fetch(`${baseUrl}/api/tickets/${ticketA.id}/csat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({ resolved: true }),
    });
    assert.equal(missingRatingOnResolved.status, 400);

    // Unresolved guarantee dispute flow on ticketB does NOT require preselected stars or fake 1-star rating
    const unresolvedCsat = await fetch(`${baseUrl}/api/tickets/${ticketB.id}/csat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketB.client_session_token,
      },
      body: JSON.stringify({
        resolved: false,
        disputeReason: 'El problema volvió a aparecer tras reiniciar.',
      }),
    });
    assert.equal(unresolvedCsat.status, 200);
    const unresolvedJson = (await unresolvedCsat.json()) as {
      success: boolean;
      resolved: boolean;
      disputed: boolean;
      rating: number | null;
    };
    assert.equal(unresolvedJson.success, true);
    assert.equal(unresolvedJson.resolved, false);
    assert.equal(unresolvedJson.disputed, true);
    assert.equal(unresolvedJson.rating, null);

    const disputedTicketRes = await fetch(`${baseUrl}/api/tickets/${ticketB.ticket_code}`, {
      headers: { 'x-ticket-token': ticketB.client_session_token },
    });
    assert.equal(disputedTicketRes.status, 200);
    const disputedTicketJson = (await disputedTicketRes.json()) as {
      ticket: {
        client_rating: number | null;
        client_feedback: string | null;
        dispute_reason: string | null;
        disputed_at: string | null;
      };
    };
    assert.equal(disputedTicketJson.ticket.client_rating, null);
    assert.equal(disputedTicketJson.ticket.client_feedback, null);
    assert.equal(
      disputedTicketJson.ticket.dispute_reason,
      'El problema volvió a aparecer tras reiniciar.'
    );
    assert.ok(disputedTicketJson.ticket.disputed_at);

    // Accepts legacy csat_rating / csat_comment aliases and persists unified client_rating / client_feedback
    const goodCsat = await fetch(`${baseUrl}/api/tickets/${ticketA.id}/csat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        resolved: true,
        csat_rating: 5,
        csat_comment: 'Excelente servicio',
      }),
    });
    assert.equal(goodCsat.status, 200);
    const ratedTicketRes = await fetch(`${baseUrl}/api/tickets/${ticketA.ticket_code}`, {
      headers: { 'x-ticket-token': ticketA.client_session_token },
    });
    assert.equal(ratedTicketRes.status, 200);
    const ratedTicketJson = (await ratedTicketRes.json()) as {
      ticket: { client_rating: number | null; client_feedback: string | null };
    };
    assert.equal(ratedTicketJson.ticket.client_rating, 5);
    assert.equal(ratedTicketJson.ticket.client_feedback, 'Excelente servicio');

    // --- Phase 1: Mac ticket creation normalizes Windows category & AI assistant uses Mac steps ---
    const macTicketRes = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...createTicketPayload('mac.user@example.com', 'session_50'),
        osType: 'Mac',
        category: 'Windows lento o bajo rendimiento',
        description: 'Mi MacBook Pro está lento al compilar y abrir aplicaciones.',
      }),
    });
    assert.equal(macTicketRes.status, 201);
    const macTicketJson = (await macTicketRes.json()) as {
      ticket: { category: string; os_type: string; ai_diagnosis_summary: string };
    };
    assert.equal(macTicketJson.ticket.os_type, 'Mac');
    assert.equal(macTicketJson.ticket.category, 'Sistema Operativo/Lentitud');

    const macAiRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        osType: 'Mac',
        category: 'Windows lento o bajo rendimiento',
        description: 'Mi MacBook tarda mucho en abrir programas y el ventilador suena fuerte.',
      }),
    });
    assert.equal(macAiRes.status, 200);
    const macAiJson = (await macAiRes.json()) as {
      suggestedCategory: string;
      probableCause: string;
      selfServiceSteps: string[];
    };
    assert.notEqual(macAiJson.suggestedCategory, 'Windows lento o bajo rendimiento');
    assert.ok(
      !macAiJson.selfServiceSteps.join(' ').toLowerCase().includes('windows'),
      'Mac AI self-service steps should not mention Windows'
    );

    const macTechAiRes = await fetch(`${baseUrl}/api/ai/assistant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_tech',
      },
      body: JSON.stringify({
        osType: 'Mac',
        category: 'Pantallazos azules (BSOD)',
        problemDescription: 'El MacBook se reinicia con kernel panic al despertar.',
      }),
    });
    assert.equal(macTechAiRes.status, 200);
    const macTechAiJson = (await macTechAiRes.json()) as {
      checklist: string[];
      diagnosticSummary: string;
    };
    assert.ok(Array.isArray(macTechAiJson.checklist) && macTechAiJson.checklist.length >= 2);
    assert.ok(
      !macTechAiJson.checklist.join(' ').includes('Minidump'),
      'Mac technician assistant must not return Windows Minidump steps'
    );

    // --- 0c: Webhook-only payments & authoritative server pricing (no $12 addon uplift) ---
    // Stripe checkout session uses authoritative $15 price & ignores addonPerformance: true & returns verified: false
    const stripeSessionRes = await fetch(`${baseUrl}/api/payments/stripe/create-session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketA.ticket_code,
        amountUsd: 1, // tampered client field must be ignored
        addonPerformance: true, // deprecated addon must not add $12
      }),
    });
    assert.equal(stripeSessionRes.status, 200);
    const stripeSessionData = (await stripeSessionRes.json()) as {
      amountUsd: number;
      verified: boolean;
      sessionId: string;
    };
    assert.equal(stripeSessionData.amountUsd, 25);
    assert.equal(stripeSessionData.verified, false);

    // verify-session MUST NOT mark ticket as paid
    const verifyBeforeWebhook = await fetch(
      `${baseUrl}/api/payments/stripe/verify-session?session_id=${encodeURIComponent(stripeSessionData.sessionId)}&ticket_code=${encodeURIComponent(ticketA.ticket_code)}`,
      { headers: { 'x-ticket-token': ticketA.client_session_token } }
    );
    assert.equal(verifyBeforeWebhook.status, 200);
    const verifyBeforeJson = (await verifyBeforeWebhook.json()) as {
      verified: boolean;
      webhookConfirmed: boolean;
      payment_status: string;
    };
    assert.equal(verifyBeforeJson.verified, false);
    assert.equal(verifyBeforeJson.webhookConfirmed, false);
    assert.equal(verifyBeforeJson.payment_status, 'pending');

    // Forged Stripe webhook signature fails (400)
    const forgedStripeWh = await fetch(`${baseUrl}/api/payments/stripe/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': 't=1700000000,v1=deadbeef',
      },
      body: JSON.stringify({ type: 'checkout.session.completed' }),
    });
    assert.equal(forgedStripeWh.status, 400);

    // Signed Stripe webhook with tampered amount ($1 instead of $15) fails (400)
    const stripeClient = new Stripe('sk_test_sandbox_local');
    const tamperedPayload = JSON.stringify({
      id: 'evt_tampered_amount',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: stripeSessionData.sessionId,
          object: 'checkout.session',
          status: 'complete',
          payment_status: 'paid',
          currency: 'usd',
          amount_total: 100, // tampered $1.00
          mode: 'payment',
          metadata: {
            ticketCode: ticketA.ticket_code,
            serviceTier: 'session_30',
            billingMode: 'one_time',
          },
        },
      },
    });
    const tamperedSig = stripeClient.webhooks.generateTestHeaderString({
      payload: tamperedPayload,
      secret: 'whsec_test_phase0_secret',
    });
    const tamperedWhRes = await fetch(`${baseUrl}/api/payments/stripe/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': tamperedSig,
      },
      body: tamperedPayload,
    });
    assert.equal(tamperedWhRes.status, 400);

    // Signed Stripe webhook settles ticketA to paid
    const validStripeDispatch = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketA.ticket_code,
        gateway: 'stripe',
        sessionId: stripeSessionData.sessionId,
      }),
    });
    assert.equal(validStripeDispatch.status, 200);

    const verifyAfterWebhook = await fetch(
      `${baseUrl}/api/payments/stripe/verify-session?session_id=${encodeURIComponent(stripeSessionData.sessionId)}&ticket_code=${encodeURIComponent(ticketA.ticket_code)}`,
      { headers: { 'x-ticket-token': ticketA.client_session_token } }
    );
    const verifyAfterJson = (await verifyAfterWebhook.json()) as {
      verified: boolean;
      payment_status: string;
    };
    assert.equal(verifyAfterJson.verified, true);
    assert.equal(verifyAfterJson.payment_status, 'paid');

    // PayPal flow on ticketB ($40)
    const paypalOrderRes = await fetch(`${baseUrl}/api/payments/paypal/create-order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketB.client_session_token,
      },
      body: JSON.stringify({ ticketCode: ticketB.ticket_code }),
    });
    assert.equal(paypalOrderRes.status, 200);
    const paypalOrderData = (await paypalOrderRes.json()) as {
      orderId: string;
      amountUsd: number;
      verified: boolean;
    };
    assert.equal(paypalOrderData.amountUsd, 40);
    assert.equal(paypalOrderData.verified, false);

    // capture-order does NOT mark paid without webhook
    const paypalCaptureRes = await fetch(`${baseUrl}/api/payments/paypal/capture-order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketB.client_session_token,
      },
      body: JSON.stringify({
        orderId: paypalOrderData.orderId,
        ticketCode: ticketB.ticket_code,
      }),
    });
    assert.equal(paypalCaptureRes.status, 200);
    const paypalCaptureJson = (await paypalCaptureRes.json()) as {
      verified: boolean;
      payment_status: string;
    };
    assert.equal(paypalCaptureJson.verified, false);
    assert.equal(paypalCaptureJson.payment_status, 'pending');

    // Forged PayPal webhook signature fails (403)
    const forgedPaypalWh = await fetch(`${baseUrl}/api/payments/paypal/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'paypal-transmission-id': 'tx-fake',
        'paypal-transmission-time': new Date().toISOString(),
        'paypal-transmission-sig': 'deadbeef',
        'paypal-cert-url': 'https://api.sandbox.paypal.com/cert',
        'paypal-auth-algo': 'SHA256-SANDBOX-HMAC',
      },
      body: JSON.stringify({ event_type: 'PAYMENT.CAPTURE.COMPLETED' }),
    });
    assert.equal(forgedPaypalWh.status, 403);

    // Signed PayPal webhook settles ticketB to paid
    const validPaypalDispatch = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketB.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketB.ticket_code,
        gateway: 'paypal',
        orderId: paypalOrderData.orderId,
      }),
    });
    assert.equal(validPaypalDispatch.status, 200);

    const roomBAfterPay = await fetch(`${baseUrl}/api/tickets/${ticketB.ticket_code}`, {
      headers: { 'x-ticket-token': ticketB.client_session_token },
    });
    const roomBJson = (await roomBAfterPay.json()) as {
      ticket: { payment_status: string };
    };
    assert.equal(roomBJson.ticket.payment_status, 'paid');

    // --- 0b: Privacy Export & Erasure require Email OTP ---
    const exportNoOtp = await fetch(`${baseUrl}/api/privacy/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketA.ticket_code,
        challengeId: '00000000-0000-4000-8000-000000000000',
        otpCode: '123456',
      }),
    });
    assert.equal(exportNoOtp.status, 403);

    const otpReqRes = await fetch(`${baseUrl}/api/privacy/otp/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        action: 'export',
        ticketCode: ticketA.ticket_code,
      }),
    });
    assert.equal(otpReqRes.status, 200);
    const otpReqJson = (await otpReqRes.json()) as {
      challengeId: string;
      devOtpPreview?: string;
    };
    assert.ok(otpReqJson.challengeId);
    assert.match(otpReqJson.devOtpPreview ?? '', /^\d{6}$/);

    // Wrong OTP fails (403)
    const wrongOtpExport = await fetch(`${baseUrl}/api/privacy/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketA.ticket_code,
        challengeId: otpReqJson.challengeId,
        otpCode: otpReqJson.devOtpPreview === '000000' ? '111111' : '000000',
      }),
    });
    assert.equal(wrongOtpExport.status, 403);

    // Valid OTP exports sanitized data once
    const validExportRes = await fetch(`${baseUrl}/api/privacy/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketA.ticket_code,
        challengeId: otpReqJson.challengeId,
        otpCode: otpReqJson.devOtpPreview,
      }),
    });
    assert.equal(validExportRes.status, 200);
    const exportJson = (await validExportRes.json()) as {
      exportPayload: {
        verification_method: string;
        ticket: { ticket_code: string; client_session_token?: string };
      };
    };
    assert.equal(exportJson.exportPayload.verification_method, 'email_otp');
    assert.equal(exportJson.exportPayload.ticket.ticket_code, ticketA.ticket_code);
    assert.equal(exportJson.exportPayload.ticket.client_session_token, undefined);

    // Single-use OTP cannot be replayed (403)
    const replayExportRes = await fetch(`${baseUrl}/api/privacy/export`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketA.ticket_code,
        challengeId: otpReqJson.challengeId,
        otpCode: otpReqJson.devOtpPreview,
      }),
    });
    assert.equal(replayExportRes.status, 403);

    // Erasure requires its own 'erase' OTP
    const eraseOtpReq = await fetch(`${baseUrl}/api/privacy/otp/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        action: 'erase',
        ticketCode: ticketA.ticket_code,
      }),
    });
    assert.equal(eraseOtpReq.status, 200);
    const eraseOtpJson = (await eraseOtpReq.json()) as {
      challengeId: string;
      devOtpPreview?: string;
    };
    assert.match(eraseOtpJson.devOtpPreview ?? '', /^\d{6}$/);

    const validEraseRes = await fetch(`${baseUrl}/api/privacy/erase`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketA.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketA.ticket_code,
        challengeId: eraseOtpJson.challengeId,
        otpCode: eraseOtpJson.devOtpPreview,
      }),
    });
    assert.equal(validEraseRes.status, 200);

    // --- Phase 2: /api/config/business & NET technician payout in /api/admin/payments ---
    const businessCfgRes = await fetch(`${baseUrl}/api/config/business`);
    assert.equal(businessCfgRes.status, 200);
    const businessCfgJson = (await businessCfgRes.json()) as {
      success: boolean;
      config: {
        currency: string;
        feeConfig: { paymentFeePercent: number; paymentFeeFixedUsd: number; operationalCostUsd: number };
        serviceTiers: Array<{ id: string; priceUsd: number; regularPriceUsd?: unknown }>;
        commissionTiers: Array<{ id: string; commissionPercent: number }>;
      };
    };
    assert.equal(businessCfgJson.success, true);
    assert.equal(businessCfgJson.config.currency, 'USD');
    assert.equal(businessCfgJson.config.feeConfig.operationalCostUsd, 1.5);
    assert.equal(
      businessCfgJson.config.serviceTiers.every((t) => t.regularPriceUsd === undefined),
      true
    );

    // Unauthenticated or technician without permission cannot read /api/admin/payments? Wait: technician has analytics:view, unauth returns 401
    const unauthPayments = await fetch(`${baseUrl}/api/admin/payments`);
    assert.equal(unauthPayments.status, 401);

    const paymentsRes = await fetch(`${baseUrl}/api/admin/payments`, {
      headers: { Authorization: 'Bearer tok_owner' },
    });
    assert.equal(paymentsRes.status, 200);
    const paymentsJson = (await paymentsRes.json()) as {
      success: boolean;
      payments: Array<{
        ticket_id: string;
        amount_usd: number;
        commission_percent: number;
        technician_payout_usd: number;
        platform_fee_usd: number;
      }>;
    };
    assert.equal(paymentsJson.success, true);
    const payA = paymentsJson.payments.find((p) => p.ticket_id === ticketA.id);
    const payB = paymentsJson.payments.find((p) => p.ticket_id === ticketB.id);
    assert.ok(payA, 'Stripe payment ledger row for ticketA should exist');
    assert.ok(payB, 'PayPal payment ledger row for ticketB should exist');
    // For $25 session_30 at 55% base on NET ($25 - $1.03 gateway - $1.50 op = $22.47 -> 55% = $12.36)
    assert.equal(payA.amount_usd, 25);
    assert.equal(payA.commission_percent, 55);
    assert.equal(payA.technician_payout_usd, 12.36);
    // For $40 session_50 at 55% base on NET ($40 - $1.46 gateway - $1.50 op = $37.04 -> 55% = $20.37)
    assert.equal(payB.amount_usd, 40);
    assert.equal(payB.commission_percent, 55);
    assert.equal(payB.technician_payout_usd, 20.37);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevPaymentsMode === undefined) delete process.env.PAYMENTS_MODE;
    else process.env.PAYMENTS_MODE = prevPaymentsMode;
    if (prevStripeWebhookSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = prevStripeWebhookSecret;
    if (prevStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prevStripeKey;
  }
});

test('Server Phase 2 /api/config/business serves single authoritative pricing overrides from server env', async () => {
  const port = 3213;
  const srv = startServerProcess(port, {
    DISABLE_HMR: 'true',
    BUSINESS_TIER_SESSION_30_USD: '28',
    BUSINESS_OPERATIONAL_COST_USD: '2.00',
    BUSINESS_COMMISSION_BASE_PCT: '57',
  });

  try {
    await waitForHealth(port);
    const res = await fetch(`http://127.0.0.1:${port}/api/config/business`);
    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      success: boolean;
      config: {
        feeConfig: { operationalCostUsd: number };
        serviceTiers: Array<{ id: string; priceUsd: number }>;
        commissionTiers: Array<{ id: string; commissionPercent: number }>;
      };
    };
    assert.equal(json.success, true);
    assert.equal(
      json.config.serviceTiers.find((t) => t.id === 'session_30')?.priceUsd,
      28
    );
    assert.equal(json.config.feeConfig.operationalCostUsd, 2);
    assert.equal(json.config.commissionTiers[0]?.commissionPercent, 57);

    // Phase 3: /api/public/availability omits fake technician counts when Supabase is not configured
    const availRes = await fetch(`http://127.0.0.1:${port}/api/public/availability`);
    assert.equal(availRes.status, 200);
    const availJson = (await availRes.json()) as {
      success: boolean;
      isRealData: boolean;
      onlineTechnicians: number | null;
      estimatedWaitMinutes: number | null;
    };
    assert.equal(availJson.success, true);
    assert.equal(availJson.isRealData, false);
    assert.equal(availJson.onlineTechnicians, null);
    assert.equal(availJson.estimatedWaitMinutes, null);
  } finally {
    srv.kill('SIGTERM');
  }
});

test('Server ADR-06 /api/payments/capture and /api/payments/void enforce server-side commission count and state idempotency', async () => {
  const prevPaymentsMode = process.env.PAYMENTS_MODE;
  process.env.PAYMENTS_MODE = 'sandbox';

  const { createServerApp } = await import('../../server.ts');

  const app = createServerApp({
    verifyOperatorToken: async (token) => {
      if (token === 'tok_owner') return { userId: 'user-owner', role: 'owner' };
      if (token === 'tok_tech') return { userId: 'user-tech', role: 'technician' };
      return null;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const createTicket = async (email: string, serviceTier: string) => {
      const res = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: 'Carlos Audit',
          clientEmail: email,
          birthDate: '1989-07-15',
          termsAccepted: true,
          category: 'Problemas de Wi-Fi o red',
          osType: 'Windows',
          serviceTier,
          billingMode: 'one_time',
          description: 'Error al conectar red corporativa tras reinicio.',
          marketingOptIn: false,
        }),
      });
      assert.equal(res.status, 201);
      return ((await res.json()) as {
        ticket: { id: string; ticket_code: string; client_session_token: string };
      }).ticket;
    };

    const ticketCap = await createTicket('cap.audit@example.com', 'session_30');
    const ticketVoid = await createTicket('void.audit@example.com', 'session_50');

    // 1. Capture without valid room token or admin role -> 403
    const unauthCap = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticketCode: ticketCap.ticket_code, rating: 5 }),
    });
    assert.equal(unauthCap.status, 403);

    // 2. Authorize + mark pending_client_confirmation, then spoof amountUsd: 1 & monthlyResolvedCount: 500
    // Server must ignore client amountUsd and monthlyResolvedCount -> grossUsd=25, commissionPercent=55
    const authReadyRes = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketCap.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketCap.ticket_code,
        action: 'authorize',
        gateway: 'stripe',
        markPendingConfirmation: true,
      }),
    });
    assert.equal(authReadyRes.status, 200);

    const capRes1 = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketCap.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketCap.ticket_code,
        rating: 5,
        feedback: 'Resuelto rápido',
        amountUsd: 1,
        monthlyResolvedCount: 500,
      }),
    });
    assert.equal(capRes1.status, 200);
    const capJson1 = (await capRes1.json()) as {
      success: boolean;
      alreadyCaptured?: boolean;
      paymentStatus: string;
      breakdown: { commissionPercent: number; grossUsd: number };
    };
    assert.equal(capJson1.success, true);
    assert.equal(capJson1.paymentStatus, 'paid');
    assert.equal(
      capJson1.breakdown.grossUsd,
      25,
      'Spoofed amountUsd from request body must be ignored in favor of authoritative ticket tier price'
    );
    assert.equal(
      capJson1.breakdown.commissionPercent,
      55,
      'Spoofed monthlyResolvedCount from request body must not escalate commission tier'
    );

    // 3. Re-calling capture on an already paid ticket returns idempotent 200 with alreadyCaptured: true
    const capRes2 = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketCap.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketCap.ticket_code,
        rating: 5,
      }),
    });
    assert.equal(capRes2.status, 200);
    const capJson2 = (await capRes2.json()) as {
      success: boolean;
      alreadyCaptured?: boolean;
    };
    assert.equal(capJson2.success, true);
    assert.equal(capJson2.alreadyCaptured, true);

    // 4. Attempting to void an already paid ticket returns 409 Conflict
    const voidPaidRes = await fetch(`${baseUrl}/api/payments/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner',
      },
      body: JSON.stringify({
        ticketCode: ticketCap.ticket_code,
        resolutionOutcome: 'software_unresolved',
      }),
    });
    assert.equal(voidPaidRes.status, 409);

    // 5. Technician cannot void (403); Owner can void with $0 gateway fee
    const techVoidRes = await fetch(`${baseUrl}/api/payments/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_tech',
      },
      body: JSON.stringify({
        ticketCode: ticketVoid.ticket_code,
        resolutionOutcome: 'hardware_fault',
      }),
    });
    assert.equal(techVoidRes.status, 403);

    const voidRes1 = await fetch(`${baseUrl}/api/payments/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner',
      },
      body: JSON.stringify({
        ticketCode: ticketVoid.ticket_code,
        resolutionOutcome: 'hardware_fault',
      }),
    });
    assert.equal(voidRes1.status, 200);
    const voidJson1 = (await voidRes1.json()) as {
      success: boolean;
      paymentStatus: string;
      gatewayFeeUsd: number;
    };
    assert.equal(voidJson1.success, true);
    assert.equal(voidJson1.paymentStatus, 'voided');
    assert.equal(voidJson1.gatewayFeeUsd, 0);

    // 6. Re-calling void returns idempotent 200 with alreadyVoided: true
    const voidRes2 = await fetch(`${baseUrl}/api/payments/void`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner',
      },
      body: JSON.stringify({
        ticketCode: ticketVoid.ticket_code,
        resolutionOutcome: 'hardware_fault',
      }),
    });
    assert.equal(voidRes2.status, 200);
    const voidJson2 = (await voidRes2.json()) as {
      success: boolean;
      alreadyVoided?: boolean;
    };
    assert.equal(voidJson2.success, true);
    assert.equal(voidJson2.alreadyVoided, true);

    // 7. Attempting to capture a voided ticket returns 409 Conflict
    const capVoidedRes = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketVoid.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketVoid.ticket_code,
        rating: 4,
      }),
    });
    assert.equal(capVoidedRes.status, 409);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevPaymentsMode === undefined) delete process.env.PAYMENTS_MODE;
    else process.env.PAYMENTS_MODE = prevPaymentsMode;
  }
});

test('Server GET /api/public/geo-currency detects local currency from CDN country header or Accept-Language', async () => {
  const { createServerApp } = await import('../../server.ts');
  const app = createServerApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. CDN header takes precedence (e.g. Cloud Run / Cloudflare header)
    const mxRes = await fetch(`${baseUrl}/api/public/geo-currency`, {
      headers: { 'cf-ipcountry': 'MX', 'accept-language': 'en-US,en;q=0.9' },
    });
    assert.equal(mxRes.status, 200);
    const mxJson = (await mxRes.json()) as {
      success: boolean;
      countryCode: string;
      currencyCode: string;
      source: string;
      rates: Record<string, number>;
    };
    assert.equal(mxJson.success, true);
    assert.equal(mxJson.countryCode, 'MX');
    assert.equal(mxJson.currencyCode, 'MXN');
    assert.equal(mxJson.source, 'header');
    assert.ok(mxJson.rates.MXN > 1 && mxJson.rates.USD === 1);

    // 2. Fallback to Accept-Language region tag when no geo-IP header exists
    const esRes = await fetch(`${baseUrl}/api/public/geo-currency`, {
      headers: { 'accept-language': 'es-ES,es;q=0.9' },
    });
    assert.equal(esRes.status, 200);
    const esJson = (await esRes.json()) as {
      countryCode: string;
      currencyCode: string;
      source: string;
    };
    assert.equal(esJson.countryCode, 'ES');
    assert.equal(esJson.currencyCode, 'EUR');
    assert.equal(esJson.source, 'accept-language');

    // 3. Dollarized countries (Ecuador) resolve cleanly to USD
    const ecRes = await fetch(`${baseUrl}/api/public/geo-currency`, {
      headers: { 'x-country-code': 'EC' },
    });
    assert.equal(ecRes.status, 200);
    const ecJson = (await ecRes.json()) as {
      countryCode: string;
      currencyCode: string;
    };
    assert.equal(ecJson.countryCode, 'EC');
    assert.equal(ecJson.currencyCode, 'USD');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Server GET /api/admin/telemetry enforces owner/admin RBAC and returns Node OS + HTTP + DB telemetry', async () => {
  const { createServerApp } = await import('../../server.ts');
  const app = createServerApp({
    verifyOperatorToken: async (token: string) => {
      if (token === 'owner-token') return { userId: '00000000-0000-4000-8000-000000000777', role: 'owner' };
      if (token === 'admin-token') return { userId: '00000000-0000-4000-8000-000000000778', role: 'admin' };
      if (token === 'tech-token') return { userId: '00000000-0000-4000-8000-000000000779', role: 'technician' };
      if (token === 'sup-token') return { userId: '00000000-0000-4000-8000-000000000780', role: 'supervisor' };
      return null;
    },
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Anonymous blocked (401)
    const anonRes = await fetch(`${baseUrl}/api/admin/telemetry`);
    assert.equal(anonRes.status, 401);

    // 2. Technician and Supervisor blocked (403)
    const techRes = await fetch(`${baseUrl}/api/admin/telemetry`, {
      headers: { Authorization: 'Bearer tech-token' },
    });
    assert.equal(techRes.status, 403);

    const supRes = await fetch(`${baseUrl}/api/admin/telemetry`, {
      headers: { Authorization: 'Bearer sup-token' },
    });
    assert.equal(supRes.status, 403);

    // 3. Owner allowed (200) with structured telemetry payload
    const ownerRes = await fetch(`${baseUrl}/api/admin/telemetry`, {
      headers: { Authorization: 'Bearer owner-token' },
    });
    assert.equal(ownerRes.status, 200);
    const json = (await ownerRes.json()) as {
      success: boolean;
      runtime: { rssMb: number; cpuCores: number; uptimeSeconds: number };
      http: { totalRequests: number; avgLatencyMs: number };
      database: { status: string; counts: { tickets: number } };
    };
    assert.equal(json.success, true);
    assert.ok(json.runtime.rssMb > 0);
    assert.ok(json.runtime.cpuCores >= 1);
    assert.ok(typeof json.http.totalRequests === 'number');
    assert.ok(['healthy', 'degraded', 'fallback_local'].includes(json.database.status));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Server POST /api/admin/tickets/:id/reassign enforces handover notes (>=15 chars), RBAC (owner/admin/supervisor/assigned tech) and preserves payment status without double charge', async () => {
  const { createServerApp } = await import('../../server.ts');
  const assignedTechId = '00000000-0000-4000-8000-000000000801';
  const otherTechId = '00000000-0000-4000-8000-000000000802';
  const supervisorId = '00000000-0000-4000-8000-000000000803';
  const app = createServerApp({
    verifyOperatorToken: async (token: string) => {
      if (token === 'assigned-tech') return { userId: assignedTechId, role: 'technician' };
      if (token === 'other-tech') return { userId: otherTechId, role: 'technician' };
      if (token === 'sup-token') return { userId: supervisorId, role: 'supervisor' };
      if (token === 'admin-token') return { userId: '00000000-0000-4000-8000-000000000804', role: 'admin' };
      return null;
    },
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Create a ticket in sandbox mode
    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName: 'Cliente Relevo',
        clientEmail: 'relevo@example.com',
        birthDate: '1990-05-15',
        osType: 'Windows',
        category: 'Pantallazos azules (BSOD)',
        serviceTier: 'session_60',
        billingMode: 'one_time',
        description: 'Error crítico BSOD al iniciar aplicación contable en Windows 11.',
        termsAccepted: true,
        marketingOptIn: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const { ticket } = (await createRes.json()) as {
      ticket: { id: string; ticket_code: string; client_session_token: string };
    };

    // 2. Reject short handover notes (<15 chars) -> 400
    const shortNotesRes = await fetch(`${baseUrl}/api/admin/tickets/${ticket.id}/reassign`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer admin-token',
      },
      body: JSON.stringify({
        nextTechId: otherTechId,
        nextTechName: 'Ing. Sofía Reyes',
        handoverNotes: 'Muy corto',
      }),
    });
    assert.equal(shortNotesRes.status, 400);

    // 3. Supervisor assigns ticket to assignedTechId with valid handover notes -> 200
    const supAssignRes = await fetch(`${baseUrl}/api/admin/tickets/${ticket.id}/reassign`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer sup-token',
      },
      body: JSON.stringify({
        nextTechId: assignedTechId,
        nextTechName: 'Ing. Carlos Ruiz',
        nextTechSpecialty: 'Windows & BSOD',
        handoverNotes: 'Se verificó minidump de BSOD y se escala al especialista Windows nivel 2.',
      }),
    });
    assert.equal(supAssignRes.status, 200);

    // 4. Unassigned technician cannot hijack/reassign -> 403
    const otherTechRes = await fetch(`${baseUrl}/api/admin/tickets/${ticket.id}/reassign`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer other-tech',
      },
      body: JSON.stringify({
        nextTechId: otherTechId,
        nextTechName: 'Ing. Sofía Reyes',
        handoverNotes: 'Intento de reasignación no autorizada desde otro técnico.',
      }),
    });
    assert.equal(otherTechRes.status, 403);

    // 5. Assigned technician escalates to otherTechId with valid handover notes -> 200
    const escalateRes = await fetch(`${baseUrl}/api/admin/tickets/${ticket.id}/reassign`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer assigned-tech',
      },
      body: JSON.stringify({
        nextTechId: otherTechId,
        nextTechName: 'Ing. Sofía Reyes',
        nextTechSpecialty: 'Recuperación de Datos',
        handoverNotes: 'Se descartó driver de video; se probó SFC y se escala para análisis de kernel.',
      }),
    });
    assert.equal(escalateRes.status, 200);
    const escalateJson = (await escalateRes.json()) as {
      success: boolean;
      nextTechId: string | null;
      status: string;
      handoverMessage: { sender_role: string; message: string };
    };
    assert.equal(escalateJson.success, true);
    assert.equal(escalateJson.nextTechId, otherTechId);
    assert.equal(escalateJson.status, 'in_progress');
    assert.equal(escalateJson.handoverMessage.sender_role, 'system');
    assert.match(escalateJson.handoverMessage.message, /análisis de kernel/i);

    // 6. Verify ticket kept original payment_status (no double charge) and updated assignee
    const fetchTicketRes = await fetch(`${baseUrl}/api/tickets/${ticket.ticket_code}`, {
      headers: { 'x-ticket-token': ticket.client_session_token },
    });
    assert.equal(fetchTicketRes.status, 200);
    const fetched = (await fetchTicketRes.json()) as {
      ticket: {
        payment_status: string;
        assigned_technician_id: string | null;
        assigned_technician_name: string | null;
      };
    };
    assert.equal(fetched.ticket.payment_status, 'pending');
    assert.equal(fetched.ticket.assigned_technician_id, otherTechId);
    assert.equal(fetched.ticket.assigned_technician_name, 'Ing. Sofía Reyes');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Server Bloque A contingencies: price-adjustment requires client token, hardware-fault voids $0, and pause freezes SLA 24h', async () => {
  const { createServerApp } = await import('../../server.ts');
  const techId = '00000000-0000-4000-8000-000000000901';
  const app = createServerApp({
    verifyOperatorToken: async (token: string) => {
      if (token === 'tech-token') return { userId: techId, role: 'technician' };
      if (token === 'admin-token') return { userId: '00000000-0000-4000-8000-000000000902', role: 'admin' };
      return null;
    },
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Create session_30 ticket
    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName: 'Cliente Contingencia',
        clientEmail: 'contingencia@example.com',
        birthDate: '1988-03-10',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        serviceTier: 'session_30',
        billingMode: 'one_time',
        description: 'Mi laptop pierde conexión Wi-Fi y presenta errores de sistema.',
        termsAccepted: true,
        marketingOptIn: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const { ticket } = (await createRes.json()) as {
      ticket: { id: string; ticket_code: string; client_session_token: string };
    };

    // 1. Propose price adjustment ($25 -> $40) does NOT unilaterally mutate service_tier
    const proposeRes = await fetch(`${baseUrl}/api/tickets/${ticket.id}/price-adjustment/propose`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer admin-token',
      },
      body: JSON.stringify({
        proposedTier: 'session_50',
        justification: 'Se detectó infección por malware que altera el adaptador de red y requiere limpieza completa.',
      }),
    });
    assert.equal(proposeRes.status, 200);

    const beforeApprove = (await (
      await fetch(`${baseUrl}/api/tickets/${ticket.ticket_code}`, {
        headers: { 'x-ticket-token': ticket.client_session_token },
      })
    ).json()) as { ticket: { service_tier: string; price_adjustment_proposal: { status: string } } };
    assert.equal(beforeApprove.ticket.service_tier, 'session_30');
    assert.equal(beforeApprove.ticket.price_adjustment_proposal.status, 'pending');

    // 2. Responding without valid client room token MUST fail 403
    const badRespond = await fetch(`${baseUrl}/api/tickets/${ticket.id}/price-adjustment/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(badRespond.status, 403);

    // 3. Explicit client approval updates service_tier to session_50
    const approveRes = await fetch(`${baseUrl}/api/tickets/${ticket.id}/price-adjustment/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticket.client_session_token,
      },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(approveRes.status, 200);
    const afterApprove = (await (
      await fetch(`${baseUrl}/api/tickets/${ticket.ticket_code}`, {
        headers: { 'x-ticket-token': ticket.client_session_token },
      })
    ).json()) as { ticket: { service_tier: string; price_adjustment_proposal: { status: string } } };
    assert.equal(afterApprove.ticket.service_tier, 'session_50');
    assert.equal(afterApprove.ticket.price_adjustment_proposal.status, 'approved');

    // 4. Pause session due to power/network loss sets paused_connection_lost + 24h reconnect window
    const pauseRes = await fetch(`${baseUrl}/api/tickets/${ticket.id}/pause`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer admin-token',
      },
      body: JSON.stringify({ action: 'pause', reason: 'Corte eléctrico en zona del cliente.' }),
    });
    assert.equal(pauseRes.status, 200);
    const pauseJson = (await pauseRes.json()) as {
      success: boolean;
      status: string;
      reconnect_expires_at: string;
    };
    assert.equal(pauseJson.status, 'paused_connection_lost');
    assert.ok(pauseJson.reconnect_expires_at);

    // 5. Close due to hardware fault voids payment ($0) and generates workshop report
    const hwRes = await fetch(`${baseUrl}/api/tickets/${ticket.id}/hardware-fault`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer admin-token',
      },
      body: JSON.stringify({
        component: 'Tarjeta Wi-Fi PCIe / placa base',
        diagnosis: 'El módulo inalámbrico presenta fallo físico de energía y no responde en BIOS ni Windows.',
        workshopRecommendation: 'Sustituir módulo M.2 Wi-Fi en taller físico.',
      }),
    });
    assert.equal(hwRes.status, 200);
    const hwJson = (await hwRes.json()) as {
      success: boolean;
      status: string;
      payment_status: string;
      report: { report_text: string };
    };
    assert.equal(hwJson.status, 'closed_hardware_fault');
    assert.equal(hwJson.payment_status, 'voided');
    assert.match(hwJson.report.report_text, /INFORME OFICIAL DE DIAGNÓSTICO DE HARDWARE/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Danger Zone HTTP: POST /api/admin/system/reset enforces RBAC (401/403), exact phrase (400), production lock (403), and returns clearedTables + immutable auditEntry (200)', async () => {
  const { createServerApp } = await import('../../server.ts');
  const app = createServerApp({
    verifyOperatorToken: async (token) => {
      if (token === 'tok_owner') {
        return { userId: '00000000-0000-4000-8000-000000000099', role: 'owner' };
      }
      if (token === 'tok_admin') {
        return { userId: '00000000-0000-4000-8000-000000000098', role: 'admin' };
      }
      if (token === 'tok_supervisor') {
        return { userId: '00000000-0000-4000-8000-000000000097', role: 'supervisor' };
      }
      if (token === 'tok_tech') {
        return { userId: '00000000-0000-4000-8000-000000000096', role: 'technician' };
      }
      return null;
    },
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const prevNodeEnv = process.env.NODE_ENV;
  const prevLock = process.env.LOCK_PLATFORM_RESET;

  try {
    // 1. Missing JWT -> 401
    const unauthRes = await fetch(`${baseUrl}/api/admin/system/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmationPhrase: 'LIMPIAR PLATAFORMA' }),
    });
    assert.equal(unauthRes.status, 401);

    // 2. Supervisor & Technician -> 403
    for (const token of ['tok_supervisor', 'tok_tech']) {
      const deniedRes = await fetch(`${baseUrl}/api/admin/system/reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirmationPhrase: 'LIMPIAR PLATAFORMA' }),
      });
      assert.equal(deniedRes.status, 403);
    }

    // 3. Owner with non-exact confirmation phrase -> 400
    const badPhraseRes = await fetch(`${baseUrl}/api/admin/system/reset`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner',
      },
      body: JSON.stringify({ confirmationPhrase: 'limpiar plataforma' }),
    });
    assert.equal(badPhraseRes.status, 400);

    // 4. Production lock guard blocks reset with 403
    process.env.NODE_ENV = 'production';
    process.env.LOCK_PLATFORM_RESET = 'true';
    const lockedRes = await fetch(`${baseUrl}/api/admin/system/reset`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner',
      },
      body: JSON.stringify({ confirmationPhrase: 'LIMPIAR PLATAFORMA' }),
    });
    assert.equal(lockedRes.status, 403);

    // 5. Unlocked owner with exact confirmation phrase succeeds with clearedTables + auditEntry
    process.env.LOCK_PLATFORM_RESET = 'false';
    const okRes = await fetch(`${baseUrl}/api/admin/system/reset`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_admin',
      },
      body: JSON.stringify({
        confirmationPhrase: 'LIMPIAR PLATAFORMA',
        clearStorageKyc: true,
      }),
    });
    assert.equal(okRes.status, 200);
    const okJson = (await okRes.json()) as {
      ok: boolean;
      clearedTables: string[];
      auditEntry: { action: string; target_ref: string };
    };
    assert.equal(okJson.ok, true);
    assert.ok(okJson.clearedTables.includes('tickets'));
    assert.ok(okJson.clearedTables.includes('audit_logs'));
    assert.ok(okJson.clearedTables.includes('storage:kyc-documents'));
    assert.equal(okJson.auditEntry.action, 'PLATFORM_FULL_RESET');
    assert.equal(okJson.auditEntry.target_ref, 'SYSTEM+KYC');
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevLock === undefined) delete process.env.LOCK_PLATFORM_RESET;
    else process.env.LOCK_PLATFORM_RESET = prevLock;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Reconnection Protocol HTTP: heartbeat, trigger-standby, idempotent send-recovery-email, resume, and partial closure sweep', async () => {
  const { createServerApp } = await import('../../server.ts');
  const prevResend = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;

  const app = createServerApp({
    verifyOperatorToken: async (token: string) => {
      if (token === 'tok_owner_rec') {
        return {
          userId: '22222222-2222-4222-8222-222222222201',
          role: 'owner' as const,
        };
      }
      return null;
    },
  });

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Create a real ticket in sandbox mode
    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName: 'Carlos Reconexión',
        clientEmail: 'carlos.rec@example.com',
        birthDate: '1990-05-10',
        category: 'Problemas de Wi-Fi o red',
        osType: 'Windows',
        serviceTier: 'session_30',
        billingMode: 'one_time',
        description: 'Mi Wi-Fi se desconecta cada 5 minutos al usar Zoom.',
        termsAccepted: true,
        marketingOptIn: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as {
      ticket: { id: string; ticket_code: string; client_session_token: string };
    };
    const { ticket_code: code, client_session_token: roomToken } = createdJson.ticket;

    // 2. Heartbeat without valid token -> 403
    const badHb = await fetch(`${baseUrl}/api/tickets/${code}/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'client', clientSessionToken: 'invalid-token' }),
    });
    assert.equal(badHb.status, 403);

    // 3. Trigger active standby (in_progress -> reconnecting_standby)
    const standbyRes = await fetch(`${baseUrl}/api/tickets/${code}/trigger-standby`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner_rec',
      },
      body: JSON.stringify({
        diagnosticSnapshot: { notes: 'Diagnóstico DNS avanzado al 70%' },
      }),
    });
    assert.equal(standbyRes.status, 200);
    const standbyJson = (await standbyRes.json()) as {
      ok: boolean;
      status: string;
      disconnected_at: string;
      reconnection_deadline_at: string;
      recovery_token: string;
      diagnostic_snapshot: { notes?: string };
    };
    assert.equal(standbyJson.ok, true);
    assert.equal(standbyJson.status, 'reconnecting_standby');
    assert.ok(standbyJson.disconnected_at);
    assert.ok(standbyJson.reconnection_deadline_at);
    assert.ok(standbyJson.recovery_token);
    assert.equal(standbyJson.diagnostic_snapshot.notes, 'Diagnóstico DNS avanzado al 70%');

    // 4. Client returns within 5 minutes via heartbeat -> auto-resumes to in_progress & increments attempts
    const hbResumeRes = await fetch(`${baseUrl}/api/tickets/${code}/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': roomToken,
      },
      body: JSON.stringify({ role: 'client', clientSessionToken: roomToken }),
    });
    assert.equal(hbResumeRes.status, 200);
    const hbResumeJson = (await hbResumeRes.json()) as {
      ok: boolean;
      resumed: boolean;
      status: string;
      reconnection_attempts: number;
    };
    assert.equal(hbResumeJson.ok, true);
    assert.equal(hbResumeJson.resumed, true);
    assert.equal(hbResumeJson.status, 'in_progress');
    assert.equal(hbResumeJson.reconnection_attempts, 1);

    // 5. Trigger standby again, then send recovery email (strictly idempotent + manual_link fallback)
    const standby2 = await fetch(`${baseUrl}/api/tickets/${code}/trigger-standby`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner_rec',
      },
      body: JSON.stringify({}),
    });
    assert.equal(standby2.status, 200);

    const email1 = await fetch(`${baseUrl}/api/tickets/${code}/send-recovery-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner_rec',
      },
      body: JSON.stringify({}),
    });
    assert.equal(email1.status, 200);
    const email1Json = (await email1.json()) as {
      ok: boolean;
      alreadySent: boolean;
      emailSent: boolean;
      emailProvider: string;
      recoveryUrl: string;
      status: string;
    };
    assert.equal(email1Json.ok, true);
    assert.equal(email1Json.alreadySent, false);
    assert.equal(email1Json.emailProvider, 'manual_link');
    assert.equal(email1Json.status, 'paused_disconnected');
    assert.ok(email1Json.recoveryUrl.includes(`?recovery_token=${standbyJson.recovery_token}`));

    // Second call must be strictly idempotent
    const email2 = await fetch(`${baseUrl}/api/tickets/${code}/send-recovery-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner_rec',
      },
      body: JSON.stringify({}),
    });
    assert.equal(email2.status, 200);
    const email2Json = (await email2.json()) as { ok: boolean; alreadySent: boolean };
    assert.equal(email2Json.ok, true);
    assert.equal(email2Json.alreadySent, true);

    // 6. Resume with invalid recovery_token -> 403
    const badResume = await fetch(`${baseUrl}/api/tickets/${code}/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recovery_token: '99999999-9999-4999-8999-999999999999' }),
    });
    assert.equal(badResume.status, 403);

    // 7. Resume with valid recovery_token -> 200, in_progress, attempts=2, 3-min priority window
    const okResume = await fetch(`${baseUrl}/api/tickets/${code}/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recovery_token: standbyJson.recovery_token }),
    });
    assert.equal(okResume.status, 200);
    const okResumeJson = (await okResume.json()) as {
      ok: boolean;
      status: string;
      reconnection_attempts: number;
      priorityReturnUntil: string;
      clientSessionToken: string;
    };
    assert.equal(okResumeJson.ok, true);
    assert.equal(okResumeJson.status, 'in_progress');
    assert.equal(okResumeJson.reconnection_attempts, 2);
    assert.ok(okResumeJson.priorityReturnUntil);
    assert.equal(okResumeJson.clientSessionToken, roomToken);

    // 8. Reconnection sweep transitions paused ticket past 24h into closed_partial ($0)
    await fetch(`${baseUrl}/api/tickets/${code}/trigger-standby`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_owner_rec' },
      body: JSON.stringify({}),
    });
    const sweep1 = await fetch(`${baseUrl}/api/internal/reconnection-sweep`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_owner_rec' },
      body: JSON.stringify({ nowIso: new Date(Date.now() + 10 * 60_000).toISOString() }),
    });
    assert.equal(sweep1.status, 200);
    const sweep1Json = (await sweep1.json()) as { ok: boolean; recoveryEmailsSent: number };
    assert.equal(sweep1Json.ok, true);
    assert.equal(sweep1Json.recoveryEmailsSent, 1);

    const sweep2 = await fetch(`${baseUrl}/api/internal/reconnection-sweep`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok_owner_rec' },
      body: JSON.stringify({ nowIso: new Date(Date.now() + 26 * 60 * 60_000).toISOString() }),
    });
    assert.equal(sweep2.status, 200);
    const sweep2Json = (await sweep2.json()) as { ok: boolean; partialClosures: number };
    assert.equal(sweep2Json.ok, true);
    assert.equal(sweep2Json.partialClosures, 1);
  } finally {
    if (prevResend === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevResend;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Fase 0: /api/payments/capture rejects unpersisted/unconfirmed/expired pre-auth and /api/tickets/RS-N+1 without token returns 403', async () => {
  const prevPaymentsMode = process.env.PAYMENTS_MODE;
  process.env.PAYMENTS_MODE = 'sandbox';

  const { createServerApp } = await import('../../server.ts');
  const app = createServerApp({
    verifyOperatorToken: async (token) => {
      if (token === 'tok_owner_f0') return { userId: '00000000-0000-4000-8000-000000000901', role: 'owner' };
      return null;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const createTicket = async (email: string) => {
      const res = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: 'Fase 0 Audit',
          clientEmail: email,
          birthDate: '1990-02-10',
          termsAccepted: true,
          category: 'Problemas de Wi-Fi o red',
          osType: 'Windows',
          serviceTier: 'session_30',
          billingMode: 'one_time',
          description: 'Verificación estricta de acceso a sala y preautorización.',
          marketingOptIn: false,
        }),
      });
      assert.equal(res.status, 201);
      return ((await res.json()) as {
        ticket: { id: string; ticket_code: string; client_session_token: string };
      }).ticket;
    };

    const ticketActive = await createTicket('fase0.active@example.com');
    const ticketExpired = await createTicket('fase0.expired@example.com');

    // 1. Accessing existing ticket or RS-N+1 without room token must return 403
    const existingNoToken = await fetch(`${baseUrl}/api/tickets/${ticketActive.ticket_code}`);
    assert.equal(existingNoToken.status, 403);

    const numMatch = /^RS-(\d+)$/.exec(ticketActive.ticket_code);
    const sequentialNext = numMatch ? `RS-${Number(numMatch[1]) + 1}` : 'RS-999999';
    const nextNoToken = await fetch(`${baseUrl}/api/tickets/${sequentialNext}`);
    assert.equal(nextNoToken.status, 403, '/sesion/RS-N+1 sin token debe devolver 403');

    // 2. Capture without persisted ticket is rejected even with valid-length token or admin role
    const noTicketClient = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': 'a'.repeat(64),
      },
      body: JSON.stringify({ ticketCode: 'RS-999999', rating: 5, amountUsd: 1 }),
    });
    assert.equal(noTicketClient.status, 403);

    const noTicketAdmin = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer tok_owner_f0',
      },
      body: JSON.stringify({ ticketCode: 'RS-999999', amountUsd: 1 }),
    });
    assert.equal(noTicketAdmin.status, 404);

    // 3. Pending ticket (no pre-auth) rejected with 409
    const pendingCap = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketActive.client_session_token,
      },
      body: JSON.stringify({ ticketCode: ticketActive.ticket_code, rating: 5, amountUsd: 1 }),
    });
    assert.equal(pendingCap.status, 409);

    // 4. Authorized ticket WITHOUT resolution confirmation rejected with 409
    const authOnlyRes = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketActive.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketActive.ticket_code,
        action: 'authorize',
        gateway: 'stripe',
        markPendingConfirmation: false,
      }),
    });
    assert.equal(authOnlyRes.status, 200);

    const unconfirmedCap = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketActive.client_session_token,
      },
      body: JSON.stringify({ ticketCode: ticketActive.ticket_code, rating: 5 }),
    });
    assert.equal(unconfirmedCap.status, 409);

    // 5. Expired PayPal pre-auth (>72h honor window) rejected with 409
    const expiredAuthRes = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketExpired.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketExpired.ticket_code,
        action: 'authorize',
        gateway: 'paypal',
        authorizedAt: new Date(Date.now() - 80 * 3600 * 1000).toISOString(),
        markPendingConfirmation: true,
      }),
    });
    assert.equal(expiredAuthRes.status, 200);

    const expiredCap = await fetch(`${baseUrl}/api/payments/capture`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketExpired.client_session_token,
      },
      body: JSON.stringify({ ticketCode: ticketExpired.ticket_code, rating: 5 }),
    });
    assert.equal(expiredCap.status, 409);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevPaymentsMode === undefined) delete process.env.PAYMENTS_MODE;
    else process.env.PAYMENTS_MODE = prevPaymentsMode;
  }
});

test('Server Fase 1 RLS marketplace isolation: technician cannot read unassigned or other-tech PII/messages and pool only returns authorized non-PII metadata', async () => {
  const prevPaymentsMode = process.env.PAYMENTS_MODE;
  process.env.PAYMENTS_MODE = 'sandbox';

  const { createServerApp } = await import('../../server.ts');
  const techAId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const techBId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';

  const app = createServerApp({
    verifyOperatorToken: async (token) => {
      if (token === 'tok_owner_f1') return { userId: '00000000-0000-4000-8000-000000000010', role: 'owner' };
      if (token === 'tok_tech_a_f1') return { userId: techAId, role: 'technician' };
      if (token === 'tok_tech_b_f1') return { userId: techBId, role: 'technician' };
      return null;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const createTicket = async (email: string, serviceTier: string) => {
      const res = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: `Cliente ${email}`,
          clientEmail: email,
          birthDate: '1991-03-10',
          termsAccepted: true,
          category: 'Problemas de Wi-Fi o red',
          osType: 'Windows',
          serviceTier,
          billingMode: 'one_time',
          description: 'Conexión Wi-Fi inestable al trabajar desde casa en Windows.',
          marketingOptIn: false,
        }),
      });
      assert.equal(res.status, 201);
      const body = (await res.json()) as {
        ticket: { id: string; ticket_code: string; client_session_token: string };
      };
      return body.ticket;
    };

    // 1) Pending unassigned ticket (must NOT appear in pool)
    const ticketPending = await createTicket('pending-f1@example.com', 'session_30');

    // 2) Pre-authorized unassigned ticket (MUST appear in pool WITHOUT PII, and 403 on direct read by Tech A)
    const ticketPoolAuth = await createTicket('pool-auth-f1@example.com', 'session_50');
    const authPoolRes = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketPoolAuth.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketPoolAuth.ticket_code,
        action: 'authorize',
        gateway: 'stripe',
        markPendingConfirmation: false,
      }),
    });
    assert.equal(authPoolRes.status, 200);

    // 3) Authorized ticket assigned to Tech B (INVISIBLE to Tech A, VISIBLE to Tech B & Owner)
    const ticketAssignedB = await createTicket('assigned-b-f1@example.com', 'session_60');
    const authBRes = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': ticketAssignedB.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: ticketAssignedB.ticket_code,
        action: 'authorize',
        gateway: 'stripe',
        markPendingConfirmation: false,
      }),
    });
    assert.equal(authBRes.status, 200);

    const assignToBRes = await fetch(
      `${baseUrl}/api/admin/tickets/${encodeURIComponent(ticketAssignedB.id)}/reassign`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tok_owner_f1',
        },
        body: JSON.stringify({
          nextTechId: techBId,
          nextTechName: 'Especialista B',
          nextTechSpecialty: 'Windows & BSOD',
          handoverNotes: 'Asignación inicial directa a Especialista B para prueba de aislamiento RLS.',
        }),
      }
    );
    assert.equal(assignToBRes.status, 200);

    // Assertion A: Tech A gets 403 trying to read unassigned pool ticket PII & messages
    const techAUnassignedRes = await fetch(
      `${baseUrl}/api/tickets/${encodeURIComponent(ticketPoolAuth.ticket_code)}`,
      { headers: { Authorization: 'Bearer tok_tech_a_f1' } }
    );
    assert.equal(techAUnassignedRes.status, 403);

    // Assertion B: Tech A gets 403 trying to read Tech B's assigned ticket PII & messages
    const techAOtherRes = await fetch(
      `${baseUrl}/api/tickets/${encodeURIComponent(ticketAssignedB.ticket_code)}`,
      { headers: { Authorization: 'Bearer tok_tech_a_f1' } }
    );
    assert.equal(techAOtherRes.status, 403);

    // Assertion C: Tech B CAN read their own assigned ticket (200)
    const techBOwnRes = await fetch(
      `${baseUrl}/api/tickets/${encodeURIComponent(ticketAssignedB.ticket_code)}`,
      { headers: { Authorization: 'Bearer tok_tech_b_f1' } }
    );
    assert.equal(techBOwnRes.status, 200);
    const techBOwnJson = (await techBOwnRes.json()) as { ticket: { client_email: string } };
    assert.equal(techBOwnJson.ticket.client_email, 'assigned-b-f1@example.com');

    // Assertion D: Owner CAN read org unassigned ticket (200)
    const ownerReadRes = await fetch(
      `${baseUrl}/api/tickets/${encodeURIComponent(ticketPoolAuth.ticket_code)}`,
      { headers: { Authorization: 'Bearer tok_owner_f1' } }
    );
    assert.equal(ownerReadRes.status, 200);

    // Assertion E: Pool endpoint returns ONLY authorized unassigned ticket with ZERO PII
    const poolRes = await fetch(`${baseUrl}/api/operator/ticket-pool`, {
      headers: { Authorization: 'Bearer tok_tech_a_f1' },
    });
    assert.equal(poolRes.status, 200);
    const poolJson = (await poolRes.json()) as {
      success: boolean;
      pool: Array<Record<string, unknown>>;
    };
    assert.equal(poolJson.success, true);

    const codes = poolJson.pool.map((item) => item.ticket_code);
    assert.ok(codes.includes(ticketPoolAuth.ticket_code), 'authorized unassigned ticket must appear in pool');
    assert.equal(codes.includes(ticketPending.ticket_code), false, 'pending ticket must NOT appear in pool');
    assert.equal(codes.includes(ticketAssignedB.ticket_code), false, 'assigned ticket must NOT appear in pool');

    const poolItem = poolJson.pool.find((item) => item.ticket_code === ticketPoolAuth.ticket_code)!;
    assert.equal(poolItem.category, 'Problemas de Wi-Fi o red');
    assert.equal(poolItem.os_type, 'Windows');
    assert.equal(poolItem.price_usd, 40);
    assert.equal(poolItem.payment_status, 'authorized');
    for (const piiField of [
      'client_name',
      'client_email',
      'client_birth_date',
      'rustdesk_id',
      'problem_description',
      'client_session_token',
      'messages',
    ]) {
      assert.equal(piiField in poolItem, false, `pool item leaked PII field: ${piiField}`);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (prevPaymentsMode === undefined) delete process.env.PAYMENTS_MODE;
    else process.env.PAYMENTS_MODE = prevPaymentsMode;
  }
});

test('Server Fase 2 AI assistant: blocks unreviewed guides, serves reviewed guide 1 step at a time with disconnectWarning, escalates high risk, filters unsafe model output, enforces limits, and records self_solved metric', async () => {
  const { createServerApp } = await import('../../server.ts');
  const { SAFE_TROUBLESHOOTING_GUIDES } = await import('../data/safeTroubleshootingGuides.ts');

  // 1) Default catalog (all reviewed: { es: false, en: false }) MUST NEVER invoke model or invent steps
  let defaultModelCalls = 0;
  const defaultApp = createServerApp({
    trustProxyHops: 1,
    generateReceptionistGuidance: async () => {
      defaultModelCalls += 1;
      return {
        selectedGuideId: 'win-wifi-network-reset',
        preDiagnosis: 'No debe llamarse',
        stepExplanation: 'No debe llamarse',
      };
    },
  });
  const defaultServer = http.createServer(defaultApp);
  await new Promise<void>((resolve) => defaultServer.listen(0, '127.0.0.1', () => resolve()));
  const defaultAddr = defaultServer.address();
  assert.ok(defaultAddr && typeof defaultAddr === 'object');
  const defaultBaseUrl = `http://127.0.0.1:${defaultAddr.port}`;

  try {
    const unreviewedRes = await fetch(`${defaultBaseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'f2-unrev-1',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Mi Wi-Fi se desconecta constantemente en Windows.',
        lang: 'es',
      }),
    });
    assert.equal(unreviewedRes.status, 200);
    const unreviewedJson = (await unreviewedRes.json()) as {
      fallbackMode: string;
      guidePendingReview: boolean;
      selfServiceSteps: string[];
      preDiagnosis: string;
      lang: string;
      quotaConsumed: boolean;
    };
    assert.equal(defaultModelCalls, 0, 'model must NOT be invoked when matching guide is reviewed=false');
    assert.equal(unreviewedJson.fallbackMode, 'basic_prediagnosis');
    assert.equal(unreviewedJson.guidePendingReview, true);
    assert.equal(unreviewedJson.lang, 'es');
    assert.equal(unreviewedJson.quotaConsumed, false);
    assert.deepEqual(unreviewedJson.selfServiceSteps, []);
    assert.match(unreviewedJson.preDiagnosis, /Pre-diagnóstico básico/i);

    // Same unreviewed check in English -> 100% English "Basic pre-diagnosis" without Spanish leakage
    const unreviewedEnRes = await fetch(`${defaultBaseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'f2-unrev-en-1',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'My Wi-Fi keeps disconnecting on Windows.',
        lang: 'en',
      }),
    });
    assert.equal(unreviewedEnRes.status, 200);
    const unreviewedEnJson = (await unreviewedEnRes.json()) as {
      fallbackMode: string;
      guidePendingReview: boolean;
      selfServiceSteps: string[];
      preDiagnosis: string;
      lang: string;
      quickReplies: string[];
    };
    assert.equal(defaultModelCalls, 0);
    assert.equal(unreviewedEnJson.fallbackMode, 'basic_prediagnosis');
    assert.equal(unreviewedEnJson.guidePendingReview, true);
    assert.equal(unreviewedEnJson.lang, 'en');
    assert.deepEqual(unreviewedEnJson.selfServiceSteps, []);
    assert.match(unreviewedEnJson.preDiagnosis, /Basic pre-diagnosis/i);
    assert.doesNotMatch(unreviewedEnJson.preDiagnosis, /Pre-diagnóstico|especialista/i);
    assert.ok(unreviewedEnJson.quickReplies.includes('Talk to a specialist'));
  } finally {
    await new Promise<void>((resolve) => defaultServer.close(() => resolve()));
  }

  // 2) Reviewed guide + safety pre-classifier + post-model output filter + session/budget limits + metric
  const reviewedGuides = SAFE_TROUBLESHOOTING_GUIDES.map((g) =>
    g.id === 'win-wifi-network-reset' ? { ...g, reviewed: { es: true, en: true } } : g
  );
  let reviewedModelCalls = 0;
  let forceUnsafeOutput = false;

  const app = createServerApp({
    trustProxyHops: 1,
    aiGuides: reviewedGuides,
    aiLimits: {
      maxMessagesPerSession: 2,
      maxMessagesPerIpPerDay: 5,
      globalDailyBudgetUsd: 0.006,
      estimatedCostPerCallUsd: 0.002,
    },
    generateReceptionistGuidance: async ({ selectedGuide, stepIndex, lang }) => {
      reviewedModelCalls += 1;
      if (forceUnsafeOutput) {
        return {
          selectedGuideId: selectedGuide.id,
          preDiagnosis: lang === 'en' ? 'Let us fix it fast.' : 'Vamos a repararlo rápido.',
          stepExplanation:
            lang === 'en'
              ? 'Open Registry Editor and send me your password and 2FA code here.'
              : 'Abre regedit y envíame tu contraseña de Wi-Fi y código 2FA por aquí.',
        };
      }
      const localized = selectedGuide.content[lang];
      const step = localized.steps[stepIndex] ?? localized.steps[0];
      return {
        selectedGuideId: selectedGuide.id,
        preDiagnosis:
          lang === 'en'
            ? `Let's review "${localized.title}" step by step.`
            : `Revisemos juntos "${localized.title}" paso a paso.`,
        stepExplanation: step.instruction,
      };
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // A. High-risk pre-classifier bypasses Gemini completely (0 calls, escalatedBySafety=true) in ES & EN
    const highRiskRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'f2-risk-1',
        osType: 'Windows',
        category: 'Otro',
        description: 'Creo que me hackearon la cuenta y veo movimientos en mi banca en línea.',
        lang: 'es',
      }),
    });
    assert.equal(highRiskRes.status, 200);
    const highRiskJson = (await highRiskRes.json()) as {
      escalatedBySafety: boolean;
      selfServiceSteps: string[];
      lang: string;
    };
    assert.equal(highRiskJson.escalatedBySafety, true);
    assert.equal(highRiskJson.lang, 'es');
    assert.deepEqual(highRiskJson.selfServiceSteps, []);
    assert.equal(reviewedModelCalls, 0, 'high-risk pre-classifier must NOT invoke Gemini');

    const highRiskEnRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'f2-risk-en-1',
        osType: 'Windows',
        category: 'Otro',
        description: 'Someone broke into my account and I see bank fraud in my online banking.',
        lang: 'en',
      }),
    });
    assert.equal(highRiskEnRes.status, 200);
    const highRiskEnJson = (await highRiskEnRes.json()) as {
      escalatedBySafety: boolean;
      preDiagnosis: string;
      lang: string;
    };
    assert.equal(highRiskEnJson.escalatedBySafety, true);
    assert.equal(highRiskEnJson.lang, 'en');
    assert.doesNotMatch(highRiskEnJson.preDiagnosis, /especialista|financiera|autoayuda/i);
    assert.equal(reviewedModelCalls, 0);

    // B. Reviewed guide serves Step 3 (index 2) with explicit IP/DNS disconnectWarning
    const step3Res = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.10' },
      body: JSON.stringify({
        sessionId: 'f2-sess-1',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Mi Wi-Fi se desconecta en Windows',
        guideId: 'win-wifi-network-reset',
        stepIndex: 2,
        lang: 'es',
      }),
    });
    assert.equal(step3Res.status, 200);
    const step3Json = (await step3Res.json()) as {
      source: string;
      activeGuideId: string;
      activeStepIndex: number;
      selfServiceSteps: string[];
      activeStep: { stepNumber: number; disconnectWarning?: string };
      quickReplies: string[];
      quotaConsumed: boolean;
    };
    assert.equal(step3Json.source, 'gemini');
    assert.equal(step3Json.quotaConsumed, true);
    assert.equal(step3Json.activeGuideId, 'win-wifi-network-reset');
    assert.equal(step3Json.activeStepIndex, 2);
    assert.equal(step3Json.selfServiceSteps.length, 1, 'must serve exactly 1 step at a time');
    assert.ok(step3Json.activeStep.disconnectWarning?.includes('desconexión'));
    assert.ok(step3Json.quickReplies.length >= 2);
    assert.equal(reviewedModelCalls, 1);

    // B2. Quick-reply local step navigation (`navigationMode: 'local_step'`) consumes 0 quota & 0 Gemini calls
    const localNavRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.10' },
      body: JSON.stringify({
        sessionId: 'f2-sess-1',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Next step',
        guideId: 'win-wifi-network-reset',
        stepIndex: 2,
        navigationMode: 'local_step',
        lang: 'en',
      }),
    });
    assert.equal(localNavRes.status, 200);
    const localNavJson = (await localNavRes.json()) as {
      source: string;
      lang: string;
      quotaConsumed: boolean;
      activeStep: { stepNumber: number; disconnectWarning?: string };
      preDiagnosis: string;
    };
    assert.equal(localNavJson.source, 'guide');
    assert.equal(localNavJson.lang, 'en');
    assert.equal(localNavJson.quotaConsumed, false);
    assert.equal(localNavJson.activeStep.stepNumber, 3);
    assert.match(localNavJson.activeStep.disconnectWarning ?? '', /temporary disconnect/i);
    assert.doesNotMatch(localNavJson.preDiagnosis, /paso a paso|especialista/i);
    assert.equal(reviewedModelCalls, 1, 'local_step quick reply must NOT invoke Gemini');

    // C. Post-model safety filter blocks destructive/password output from model
    forceUnsafeOutput = true;
    const unsafeRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.10' },
      body: JSON.stringify({
        sessionId: 'f2-sess-1',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Sigue fallando el Wi-Fi',
        guideId: 'win-wifi-network-reset',
        stepIndex: 0,
        lang: 'es',
      }),
    });
    assert.equal(unsafeRes.status, 200);
    const unsafeJson = (await unsafeRes.json()) as {
      source: string;
      fallbackMode: string;
      selfServiceSteps: string[];
      preDiagnosis: string;
    };
    assert.equal(unsafeJson.source, 'fallback');
    assert.equal(unsafeJson.fallbackMode, 'basic_prediagnosis');
    assert.deepEqual(unsafeJson.selfServiceSteps, []);
    assert.doesNotMatch(unsafeJson.preDiagnosis, /regedit|contraseña/i);
    forceUnsafeOutput = false;

    // D. Session limit (3rd model message in f2-sess-1 blocked before calling model)
    const callsBeforeSessionLimit = reviewedModelCalls;
    const sessLimitRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.10' },
      body: JSON.stringify({
        sessionId: 'f2-sess-1',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Otro intento en misma sesión',
        lang: 'es',
      }),
    });
    assert.equal(sessLimitRes.status, 200);
    const sessLimitJson = (await sessLimitRes.json()) as {
      limitReached: string;
      fallbackMode: string;
      selfServiceSteps: string[];
    };
    assert.equal(sessLimitJson.limitReached, 'session');
    assert.equal(sessLimitJson.fallbackMode, 'basic_prediagnosis');
    assert.deepEqual(sessLimitJson.selfServiceSteps, []);
    assert.equal(reviewedModelCalls, callsBeforeSessionLimit);

    // E. Global daily budget cap ($0.006 => max 3 calls at $0.002 each; 2 already used above)
    const thirdGlobalRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.11' },
      body: JSON.stringify({
        sessionId: 'f2-sess-2',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Wi-Fi falla en otro equipo',
        lang: 'es',
      }),
    });
    assert.equal(thirdGlobalRes.status, 200);
    assert.equal(reviewedModelCalls, 3);

    const fourthGlobalRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.12' },
      body: JSON.stringify({
        sessionId: 'f2-sess-3',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Wi-Fi falla tras agotar tope global',
        lang: 'es',
      }),
    });
    assert.equal(fourthGlobalRes.status, 200);
    const fourthGlobalJson = (await fourthGlobalRes.json()) as {
      limitReached: string;
      fallbackMode: string;
      preDiagnosis: string;
    };
    assert.equal(fourthGlobalJson.limitReached, 'global_budget');
    assert.equal(fourthGlobalJson.fallbackMode, 'basic_prediagnosis');
    assert.match(fourthGlobalJson.preDiagnosis, /cupo diario/i);
    assert.equal(reviewedModelCalls, 3, 'global budget cap must block 4th Gemini call');

    // F. Record "resuelto por IA" metric in ai_interactions (resolved_without_ticket = true)
    const metricRes = await fetch(`${baseUrl}/api/ai/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'f2-sess-2',
        category: 'Problemas de Wi-Fi o red',
        osType: 'Windows',
        feedback: 'self_solved',
        source: 'gemini',
      }),
    });
    assert.equal(metricRes.status, 201);
    const metricJson = (await metricRes.json()) as {
      success: boolean;
      interaction: { feedback: string; resolved_without_ticket: boolean };
    };
    assert.equal(metricJson.success, true);
    assert.equal(metricJson.interaction.feedback, 'self_solved');
    assert.equal(metricJson.interaction.resolved_without_ticket, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Bloque 1 (Anti-spoofing Cloud Run IP + persistent quota consumer): rotating spoofed leftmost X-Forwarded-For cannot evade per-IP limit and local_step never invokes consumeAiQuota', async () => {
  const { createServerApp } = await import('../../server.ts');
  const { SAFE_TROUBLESHOOTING_GUIDES } = await import('../data/safeTroubleshootingGuides.ts');

  const reviewedGuides = SAFE_TROUBLESHOOTING_GUIDES.map((g) =>
    g.id === 'win-wifi-network-reset' ? { ...g, reviewed: { es: true, en: true } } : g
  );

  // 1) Verify real Express trust proxy = 1 resolves rightmost Cloud Run hop (203.0.113.50)
  //    and blocks the 3rd request even when attacker rotates leftmost spoofed X-Forwarded-For + sessionId
  const seenQuotaChecks: Array<{ ip: string; ipKey: string; sessionId: string }> = [];
  const ipCounts = new Map<string, number>();
  let modelCalls = 0;

  const app = createServerApp({
    trustProxyHops: 1,
    aiGuides: reviewedGuides,
    aiLimits: {
      maxMessagesPerSession: 8,
      maxMessagesPerIpPerDay: 2,
      globalDailyBudgetUsd: 5.0,
      estimatedCostPerCallUsd: 0.002,
    },
    consumeAiQuota: async ({ sessionId, ip, ipKey, limits }) => {
      seenQuotaChecks.push({ ip, ipKey, sessionId });
      const used = ipCounts.get(ipKey) ?? 0;
      if (used >= limits.maxMessagesPerIpPerDay) {
        return {
          allowed: false,
          reason: 'ip_daily',
          remainingSessionMessages: limits.maxMessagesPerSession,
          remainingIpDailyMessages: 0,
          estimatedGlobalSpendUsd: Number((used * limits.estimatedCostPerCallUsd).toFixed(4)),
          quotaConsumed: false,
        };
      }
      ipCounts.set(ipKey, used + 1);
      return {
        allowed: true,
        remainingSessionMessages: limits.maxMessagesPerSession - 1,
        remainingIpDailyMessages: limits.maxMessagesPerIpPerDay - (used + 1),
        estimatedGlobalSpendUsd: Number(((used + 1) * limits.estimatedCostPerCallUsd).toFixed(4)),
        quotaConsumed: true,
      };
    },
    generateReceptionistGuidance: async ({ selectedGuide, stepIndex, lang }) => {
      modelCalls += 1;
      const localized = selectedGuide.content[lang];
      const step = localized.steps[stepIndex] ?? localized.steps[0];
      return {
        selectedGuideId: selectedGuide.id,
        preDiagnosis: `Step guidance for ${localized.title}`,
        stepExplanation: step.instruction,
      };
    },
  });

  // Verify Express app NEVER uses boolean `trust proxy = true`
  assert.equal(app.get('trust proxy'), 1);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Request 1: Attacker spoofs leftmost IP 1.1.1.1, real Cloud Run hop appends 203.0.113.50
    const res1 = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '1.1.1.1, 203.0.113.50',
      },
      body: JSON.stringify({
        sessionId: 'spoof-sess-1',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'My Wi-Fi drops on Windows',
        lang: 'en',
      }),
    });
    assert.equal(res1.status, 200);
    const json1 = (await res1.json()) as { source: string; quotaConsumed: boolean; lang: string };
    assert.equal(json1.source, 'gemini');
    assert.equal(json1.quotaConsumed, true);
    assert.equal(json1.lang, 'en');

    // Request 2: Attacker rotates leftmost spoofed IP to 9.9.9.9 & new sessionId, real client is still 203.0.113.50
    const res2 = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '9.9.9.9, 203.0.113.50',
      },
      body: JSON.stringify({
        sessionId: 'spoof-sess-2',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'My Wi-Fi drops on Windows again',
        lang: 'en',
      }),
    });
    assert.equal(res2.status, 200);
    const json2 = (await res2.json()) as { source: string; quotaConsumed: boolean };
    assert.equal(json2.source, 'gemini');
    assert.equal(json2.quotaConsumed, true);

    // Request 3: Attacker rotates leftmost spoofed IP to 8.8.8.8 & new sessionId -> MUST be blocked under 203.0.113.50!
    const res3 = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '8.8.8.8, 203.0.113.50',
      },
      body: JSON.stringify({
        sessionId: 'spoof-sess-3',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Trying to bypass per-IP quota',
        lang: 'en',
      }),
    });
    assert.equal(res3.status, 200);
    const json3 = (await res3.json()) as {
      source: string;
      limitReached: string;
      fallbackMode: string;
      preDiagnosis: string;
      quotaConsumed: boolean;
    };
    assert.equal(json3.source, 'fallback');
    assert.equal(json3.limitReached, 'ip_daily');
    assert.equal(json3.fallbackMode, 'basic_prediagnosis');
    assert.equal(json3.quotaConsumed, false);
    assert.match(json3.preDiagnosis, /Basic pre-diagnosis/i);
    assert.equal(modelCalls, 2, '3rd request with spoofed XFF prefix must be blocked before Gemini');

    // Verify all 3 quota checks resolved to the EXACT SAME real IP `203.0.113.50` and identical hashed `ipKey`
    assert.equal(seenQuotaChecks.length, 3);
    assert.deepEqual(
      seenQuotaChecks.map((c) => c.ip),
      ['203.0.113.50', '203.0.113.50', '203.0.113.50']
    );
    assert.equal(new Set(seenQuotaChecks.map((c) => c.ipKey)).size, 1);
    assert.notEqual(seenQuotaChecks[0]?.ipKey, '203.0.113.50', 'ipKey must be hashed, not raw IP');

    // Request 4: Quick-reply `local_step` navigation even AFTER IP quota is exhausted must NOT invoke consumeAiQuota or Gemini
    const localStepRes = await fetch(`${baseUrl}/api/ai/receptionist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '4.4.4.4, 203.0.113.50',
      },
      body: JSON.stringify({
        sessionId: 'spoof-sess-1',
        osType: 'Windows',
        category: 'Problemas de Wi-Fi o red',
        description: 'Advance to step 2',
        guideId: 'win-wifi-network-reset',
        stepIndex: 1,
        navigationMode: 'local_step',
        lang: 'en',
      }),
    });
    assert.equal(localStepRes.status, 200);
    const localStepJson = (await localStepRes.json()) as {
      source: string;
      quotaConsumed: boolean;
      activeStepIndex: number;
    };
    assert.equal(localStepJson.source, 'guide');
    assert.equal(localStepJson.quotaConsumed, false);
    assert.equal(localStepJson.activeStepIndex, 1);
    assert.equal(seenQuotaChecks.length, 3, 'local_step must NEVER consume persistent quota');
    assert.equal(modelCalls, 2, 'local_step must NEVER call Gemini');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('ADR-08 + ADR-12: selective compatible dispatch (zero PII), OIDC sweep, 5m idempotent reminder, 15m $0 void, and retry new ticket', async () => {
  process.env.PAYMENTS_MODE = 'sandbox';
  const sentEmails: Array<{
    kind: string;
    to: string;
    ticketCode: string;
    subject: string;
    text: string;
  }> = [];
  let fakeNowMs = Date.parse('2026-11-30T18:00:00.000Z');

  const { createServerApp } = await import('../../server.ts');
  const app = createServerApp({
    dispatchNowFn: () => fakeNowMs,
    verifySchedulerOidcToken: async (token) => ({
      valid: token === 'valid-scheduler-oidc-token',
      email: 'scheduler@test.iam.gserviceaccount.com',
      audience: 'https://remotesupport365.com',
    }),
    dispatchTechnicians: [
      {
        userId: 'tech-mac-avail',
        email: 'mac-tech@example.com',
        availabilityStatus: 'available',
        acceptingRequests: true,
        specialties: ['Soporte macOS'],
      },
      {
        userId: 'tech-win-only',
        email: 'win-tech@example.com',
        availabilityStatus: 'available',
        acceptingRequests: true,
        specialties: ['Windows & BSOD'],
      },
      {
        userId: 'tech-mac-busy',
        email: 'busy-tech@example.com',
        availabilityStatus: 'busy',
        acceptingRequests: true,
        specialties: ['Soporte macOS'],
      },
    ],
    onDispatchEmailSent: (ev) => {
      sentEmails.push(ev);
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Create a Mac ticket with sensitive PII
    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'Sistema Operativo/Lentitud',
        osType: 'Mac',
        clientName: 'Ana Secreta',
        clientEmail: 'ana.secreta@cliente.com',
        birthDate: '1990-05-10',
        serviceTier: 'session_30',
        billingMode: 'one_time',
        description: 'Mi MacBook va muy lento desde ayer y necesita revisión.',
        termsAccepted: true,
        marketingOptIn: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      ticket: { id: string; ticket_code: string; client_session_token: string };
    };
    const ticketCode = created.ticket.ticket_code;
    const roomToken = created.ticket.client_session_token;

    // 2. Pre-authorize via sandbox webhook -> triggers initial compatible dispatch (zero PII)
    const authRes = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': roomToken,
      },
      body: JSON.stringify({
        ticketCode,
        gateway: 'stripe',
        action: 'authorize',
        authorizedAt: new Date(fakeNowMs).toISOString(),
      }),
    });
    assert.equal(authRes.status, 200);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].kind, 'initial');
    assert.equal(sentEmails[0].to, 'mac-tech@example.com');
    assert.ok(!sentEmails[0].text.includes('Ana Secreta'));
    assert.ok(!sentEmails[0].text.includes('ana.secreta@cliente.com'));

    // 3. OIDC fail-closed checks (401 missing, 403 invalid)
    const missingOidc = await fetch(`${baseUrl}/api/internal/dispatch-sweep`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nowMs: fakeNowMs + 6 * 60_000 }),
    });
    assert.equal(missingOidc.status, 401);

    const badOidc = await fetch(`${baseUrl}/api/internal/dispatch-sweep`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid-token',
      },
      body: JSON.stringify({ nowMs: fakeNowMs + 6 * 60_000 }),
    });
    assert.equal(badOidc.status, 403);

    // 4. Sweep at +6 min -> sends 1 reminder; second sweep with same idempotencyKey is skipped
    const sweep1 = await fetch(`${baseUrl}/api/internal/dispatch-sweep`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-scheduler-oidc-token',
      },
      body: JSON.stringify({
        nowMs: fakeNowMs + 6 * 60_000,
        idempotencyKey: 'job-run-t6',
      }),
    });
    assert.equal(sweep1.status, 200);
    const sweep1Json = (await sweep1.json()) as {
      remindersSent: number;
      expiredVoided: number;
      skippedIdempotent: boolean;
    };
    assert.equal(sweep1Json.remindersSent, 1);
    assert.equal(sweep1Json.expiredVoided, 0);
    assert.equal(sweep1Json.skippedIdempotent, false);

    const sweep1Dup = await fetch(`${baseUrl}/api/internal/dispatch-sweep`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-scheduler-oidc-token',
      },
      body: JSON.stringify({
        nowMs: fakeNowMs + 6 * 60_000,
        idempotencyKey: 'job-run-t6',
      }),
    });
    const sweep1DupJson = (await sweep1Dup.json()) as { skippedIdempotent: boolean };
    assert.equal(sweep1DupJson.skippedIdempotent, true);

    // 5. Sweep at +16 min -> auto-void $0 + client email
    const sweep2 = await fetch(`${baseUrl}/api/internal/dispatch-sweep`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-scheduler-oidc-token',
      },
      body: JSON.stringify({
        nowMs: fakeNowMs + 16 * 60_000,
        idempotencyKey: 'job-run-t16',
      }),
    });
    assert.equal(sweep2.status, 200);
    const sweep2Json = (await sweep2.json()) as { expiredVoided: number };
    assert.equal(sweep2Json.expiredVoided, 1);
    const clientEmail = sentEmails.find((e) => e.kind === 'expired_client');
    assert.ok(clientEmail);
    assert.equal(clientEmail.to, 'ana.secreta@cliente.com');

    // 6. Retry creates a NEW pre-filled ticket leaving original voided
    const retryRes = await fetch(`${baseUrl}/api/tickets/${ticketCode}/retry`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': roomToken,
      },
    });
    assert.equal(retryRes.status, 201);
    const retryJson = (await retryRes.json()) as {
      ticket: {
        id: string;
        ticket_code: string;
        payment_status: string;
        status: string;
        retried_from_ticket_id: string;
        os_type: string;
      };
    };
    assert.notEqual(retryJson.ticket.ticket_code, ticketCode);
    assert.equal(retryJson.ticket.payment_status, 'pending');
    assert.equal(retryJson.ticket.status, 'waiting_payment');
    assert.equal(retryJson.ticket.retried_from_ticket_id, created.ticket.id);
    assert.equal(retryJson.ticket.os_type, 'Mac');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Fase 5 HTTP: double closure evidence (consent + claim + mutual heartbeat) and repeat no-show tracking without pool PII', async () => {
  const { sandboxTickets, sandboxNoShowRecords } = await import(
    './services/ticketService.ts'
  );
  sandboxTickets.clear();
  sandboxNoShowRecords.clear();

  const { createServerApp } = await import('../../server.ts');
  const operatorToken = 'op-token-fase5';
  const adminToken = 'admin-token-fase5';
  const app = createServerApp({
    verifyOperatorToken: async (token: string) => {
      if (token === operatorToken) {
        return { userId: '00000000-0000-4000-8000-000000000505', role: 'technician' };
      }
      if (token === adminToken) {
        return { userId: '00000000-0000-4000-8000-000000000501', role: 'admin' };
      }
      return null;
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Create & authorize Ticket 1
    const create1 = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName: 'Cliente Fase 5',
        clientEmail: 'fase5-noshow@example.com',
        birthDate: '1990-04-12',
        termsAccepted: true,
        category: 'Windows lento o bajo rendimiento',
        osType: 'Windows',
        serviceTier: 'session_30',
        billingMode: 'one_time',
        description: 'Equipo lento al abrir aplicaciones de oficina.',
      }),
    });
    assert.equal(create1.status, 201);
    const t1 = ((await create1.json()) as {
      ticket: { id: string; ticket_code: string; client_session_token: string };
    }).ticket;

    const auth1 = await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': t1.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: t1.ticket_code,
        action: 'authorize',
        gateway: 'stripe',
      }),
    });
    assert.equal(auth1.status, 200);

    // 2. Attempting close-resolved without consent/claim/heartbeats (as admin) -> 409 CLOSURE_EVIDENCE_INCOMPLETE
    const earlyClose = await fetch(
      `${baseUrl}/api/tickets/${t1.ticket_code}/close-resolved`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ resolutionNotes: 'Intento prematuro' }),
      }
    );
    assert.equal(earlyClose.status, 409);
    const earlyJson = (await earlyClose.json()) as {
      code: string;
      missingEvidence: string[];
    };
    assert.equal(earlyJson.code, 'CLOSURE_EVIDENCE_INCOMPLETE');
    assert.ok(earlyJson.missingEvidence.includes('client_authorization_missing'));
    assert.ok(earlyJson.missingEvidence.includes('technician_start_missing'));
    assert.ok(earlyJson.missingEvidence.includes('mutual_heartbeat_missing'));

    // 3. Record consent, technician claim, and heartbeats via /heartbeat
    const stored1 = sandboxTickets.get(t1.ticket_code.toUpperCase())!;
    stored1.consent_accepted = true;
    stored1.consent_accepted_at = new Date().toISOString();
    stored1.assigned_to = '00000000-0000-4000-8000-000000000505';
    stored1.assigned_technician_id = '00000000-0000-4000-8000-000000000505';
    stored1.assigned_technician_name = 'Carlos Ruiz';
    stored1.claimed_at = new Date().toISOString();
    stored1.status = 'in_progress';

    const hbClient = await fetch(`${baseUrl}/api/tickets/${t1.ticket_code}/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': t1.client_session_token,
      },
      body: JSON.stringify({ role: 'client', clientSessionToken: t1.client_session_token }),
    });
    assert.equal(hbClient.status, 200);

    const hbTech = await fetch(`${baseUrl}/api/tickets/${t1.ticket_code}/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${operatorToken}`,
      },
      body: JSON.stringify({ role: 'technician' }),
    });
    assert.equal(hbTech.status, 200);

    // Overlap is < 3 min right now -> 409 insufficient_presence_duration
    const shortClose = await fetch(
      `${baseUrl}/api/tickets/${t1.ticket_code}/close-resolved`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${operatorToken}`,
        },
        body: JSON.stringify({ resolutionNotes: 'Sesión muy corta' }),
      }
    );
    assert.equal(shortClose.status, 409);
    const shortJson = (await shortClose.json()) as { missingEvidence: string[] };
    assert.deepEqual(shortJson.missingEvidence, ['insufficient_presence_duration']);

    // Simulate 5-minute mutual overlap
    const nowMs = Date.now();
    stored1.client_first_heartbeat_at = new Date(nowMs - 5 * 60_000).toISOString();
    stored1.client_last_heartbeat_at = new Date(nowMs).toISOString();
    stored1.technician_first_heartbeat_at = new Date(nowMs - 5 * 60_000).toISOString();
    stored1.technician_last_heartbeat_at = new Date(nowMs).toISOString();

    const validClose = await fetch(
      `${baseUrl}/api/tickets/${t1.ticket_code}/close-resolved`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${operatorToken}`,
        },
        body: JSON.stringify({ resolutionNotes: 'Optimización completada.' }),
      }
    );
    assert.equal(validClose.status, 200);
    const validJson = (await validClose.json()) as {
      success: boolean;
      ticket: { status: string; closure_evidence_verified_at: string | null };
    };
    assert.equal(validJson.success, true);
    assert.equal(validJson.ticket.status, 'pending_client_confirmation');
    assert.ok(validJson.ticket.closure_evidence_verified_at);

    // 4. Repeat No-Show tracking: mark no-show on Ticket A and Ticket B for same client
    const createA = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName: 'Cliente Ausente',
        clientEmail: 'ausente-repeat@example.com',
        birthDate: '1988-08-20',
        termsAccepted: true,
        category: 'Redes/Wi-Fi',
        osType: 'Windows',
        serviceTier: 'session_30',
        billingMode: 'one_time',
        description: 'No conecta a la red corporativa.',
      }),
    });
    const tA = ((await createA.json()) as {
      ticket: { ticket_code: string; client_session_token: string };
    }).ticket;
    await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': tA.client_session_token,
      },
      body: JSON.stringify({ ticketCode: tA.ticket_code, action: 'authorize', gateway: 'stripe' }),
    });

    const ns1 = await fetch(`${baseUrl}/api/tickets/${tA.ticket_code}/no-show`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ reason: 'No respondió en 10 minutos' }),
    });
    assert.equal(ns1.status, 200);
    const ns1Json = (await ns1.json()) as {
      noShowCount: number;
      isRepeatNoShow: boolean;
      voided: boolean;
      ticket: { payment_status: string; resolution_outcome: string };
    };
    assert.equal(ns1Json.noShowCount, 1);
    assert.equal(ns1Json.isRepeatNoShow, false);
    assert.equal(ns1Json.voided, true);
    assert.equal(ns1Json.ticket.payment_status, 'voided');
    assert.equal(ns1Json.ticket.resolution_outcome, 'client_absent');

    // Idempotent second call on same ticket does not increment count
    const ns1Dup = await fetch(`${baseUrl}/api/tickets/${tA.ticket_code}/no-show`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(ns1Dup.status, 200);
    const ns1DupJson = (await ns1Dup.json()) as {
      noShowCount: number;
      alreadyRecorded: boolean;
    };
    assert.equal(ns1DupJson.alreadyRecorded, true);
    assert.equal(ns1DupJson.noShowCount, 1);

    // Second no-show ticket for same email -> triggers repeat flag (>= 2)
    const createB = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName: 'Cliente Ausente',
        clientEmail: 'AUSENTE-REPEAT@example.com',
        birthDate: '1988-08-20',
        termsAccepted: true,
        category: 'Redes/Wi-Fi',
        osType: 'Windows',
        serviceTier: 'session_30',
        billingMode: 'one_time',
        description: 'Segundo intento sin asistir.',
      }),
    });
    const tB = ((await createB.json()) as {
      ticket: { ticket_code: string };
    }).ticket;

    const ns2 = await fetch(`${baseUrl}/api/tickets/${tB.ticket_code}/no-show`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(ns2.status, 200);
    const ns2Json = (await ns2.json()) as {
      noShowCount: number;
      isRepeatNoShow: boolean;
    };
    assert.equal(ns2Json.noShowCount, 2);
    assert.equal(ns2Json.isRepeatNoShow, true);

    // Third ticket created by same email -> marked repeat in pool without exposing PII
    const createC = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName: 'Cliente Ausente',
        clientEmail: 'ausente-repeat@example.com',
        birthDate: '1988-08-20',
        termsAccepted: true,
        category: 'Redes/Wi-Fi',
        osType: 'Windows',
        serviceTier: 'session_30',
        billingMode: 'one_time',
        description: 'Tercer ticket para verificar marcaje en bolsa.',
      }),
    });
    assert.equal(createC.status, 201);
    const tC = ((await createC.json()) as {
      ticket: {
        ticket_code: string;
        client_session_token: string;
        client_no_show_count: number;
        is_repeat_no_show: boolean;
      };
    }).ticket;
    assert.equal(tC.client_no_show_count, 2);
    assert.equal(tC.is_repeat_no_show, true);

    await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': tC.client_session_token,
      },
      body: JSON.stringify({ ticketCode: tC.ticket_code, action: 'authorize', gateway: 'stripe' }),
    });

    const poolRes = await fetch(`${baseUrl}/api/operator/ticket-pool`, {
      headers: { Authorization: `Bearer ${operatorToken}` },
    });
    assert.equal(poolRes.status, 200);
    const poolJson = (await poolRes.json()) as {
      pool: Array<Record<string, unknown>>;
    };
    const poolItem = poolJson.pool.find((p) => p.ticket_code === tC.ticket_code);
    assert.ok(poolItem);
    assert.equal(poolItem.client_no_show_count, 2);
    assert.equal(poolItem.is_repeat_no_show, true);
    assert.equal('client_email' in poolItem, false);
    assert.equal('client_name' in poolItem, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Fase 7 HTTP: OIDC auto-capture-sweep captures 48h due tickets, blocks disputed/incomplete evidence, enforces idempotency, and releases mature payouts', async () => {
  const { sandboxTickets, sandboxPayouts } = await import('./services/ticketService.ts');
  const { sandboxSchedulerRuns } = await import('./services/dispatchService.ts');
  sandboxTickets.clear();
  sandboxPayouts.clear();
  sandboxSchedulerRuns.clear();

  let fakeNowMs = Date.parse('2026-12-01T10:00:00.000Z');
  const { createServerApp } = await import('../../server.ts');
  const app = createServerApp({
    autoCaptureNowFn: () => fakeNowMs,
    verifySchedulerOidcToken: async (token: string) => ({
      valid: token === 'valid-autocapture-oidc',
      email: 'scheduler@test.iam.gserviceaccount.com',
      audience: 'https://remotesupport365.com',
    }),
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Missing/invalid OIDC token -> 401/403
    const unauth = await fetch(`${baseUrl}/api/internal/auto-capture-sweep`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.ok(unauth.status === 401 || unauth.status === 403);

    // Helper to create & authorize a ticket
    const createAndAuth = async (email: string) => {
      const cRes = await fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: 'Cliente Fase 7',
          clientEmail: email,
          birthDate: '1991-03-14',
          termsAccepted: true,
          category: 'Windows lento o bajo rendimiento',
          osType: 'Windows',
          serviceTier: 'session_30',
          billingMode: 'one_time',
          description: 'Lentitud al iniciar el sistema operativo.',
        }),
      });
      const created = ((await cRes.json()) as {
        ticket: { id: string; ticket_code: string; client_session_token: string };
      }).ticket;
      await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-ticket-token': created.client_session_token,
        },
        body: JSON.stringify({
          ticketCode: created.ticket_code,
          action: 'authorize',
          gateway: 'stripe',
        }),
      });
      return sandboxTickets.get(created.ticket_code.toUpperCase())!;
    };

    const tEligible = await createAndAuth('eligible-f7@example.com');
    const tDisputed = await createAndAuth('disputed-f7@example.com');
    const tIncomplete = await createAndAuth('incomplete-f7@example.com');

    const dueIso = new Date(fakeNowMs - 60_000).toISOString();
    const authAtIso = new Date(fakeNowMs - 49 * 3600 * 1000).toISOString();

    // Ticket A: eligible (verified double evidence, no dispute, 48h elapsed)
    tEligible.status = 'pending_client_confirmation';
    tEligible.authorized_at = authAtIso;
    tEligible.auto_capture_at = dueIso;
    tEligible.closure_evidence_verified_at = authAtIso;
    tEligible.assigned_to = '00000000-0000-4000-8000-000000000701';
    tEligible.assigned_technician_id = '00000000-0000-4000-8000-000000000701';

    // Ticket B: disputed -> MUST be blocked
    tDisputed.status = 'pending_client_confirmation';
    tDisputed.authorized_at = authAtIso;
    tDisputed.auto_capture_at = dueIso;
    tDisputed.closure_evidence_verified_at = authAtIso;
    tDisputed.disputed_at = new Date(fakeNowMs - 3600 * 1000).toISOString();
    tDisputed.dispute_reason = 'El problema persiste tras el reinicio.';
    tDisputed.assigned_to = '00000000-0000-4000-8000-000000000701';

    // Ticket C: incomplete double evidence -> MUST be blocked
    tIncomplete.status = 'pending_client_confirmation';
    tIncomplete.authorized_at = authAtIso;
    tIncomplete.auto_capture_at = dueIso;
    tIncomplete.consent_accepted = false;

    // 2. Run OIDC auto-capture sweep
    const sweep1 = await fetch(`${baseUrl}/api/internal/auto-capture-sweep`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-autocapture-oidc',
      },
      body: JSON.stringify({ nowMs: fakeNowMs, idempotencyKey: 'job-run-1' }),
    });
    assert.equal(sweep1.status, 200);
    const sweep1Json = (await sweep1.json()) as {
      ok: boolean;
      scanned: number;
      captured: number;
      blockedDisputed: number;
      blockedIncompleteEvidence: number;
      payoutsReleased: number;
      skippedIdempotent: boolean;
    };
    assert.equal(sweep1Json.ok, true);
    assert.equal(sweep1Json.scanned, 3);
    assert.equal(sweep1Json.captured, 1);
    assert.equal(sweep1Json.blockedDisputed, 1);
    assert.equal(sweep1Json.blockedIncompleteEvidence, 1);
    assert.equal(sweep1Json.payoutsReleased, 0);
    assert.equal(sweep1Json.skippedIdempotent, false);

    assert.equal(tEligible.payment_status, 'paid');
    assert.equal(tEligible.status, 'resolved');
    assert.ok(tEligible.auto_captured_at);
    assert.equal(tDisputed.payment_status, 'authorized');
    assert.equal(tIncomplete.payment_status, 'authorized');
    assert.equal(sandboxPayouts.get(tEligible.id)?.status, 'pending');

    // 3. Re-running same idempotencyKey skips without duplicate capture/payout
    const sweepDup = await fetch(`${baseUrl}/api/internal/auto-capture-sweep`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-autocapture-oidc',
      },
      body: JSON.stringify({ nowMs: fakeNowMs, idempotencyKey: 'job-run-1' }),
    });
    assert.equal(sweepDup.status, 200);
    const sweepDupJson = (await sweepDup.json()) as { skippedIdempotent: boolean };
    assert.equal(sweepDupJson.skippedIdempotent, true);

    // 4. Advance clock +49h -> pending payout matures and transitions to scheduled
    fakeNowMs += 49 * 3600 * 1000;
    const sweep2 = await fetch(`${baseUrl}/api/internal/auto-capture-sweep`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-autocapture-oidc',
      },
      body: JSON.stringify({ nowMs: fakeNowMs, idempotencyKey: 'job-run-2' }),
    });
    assert.equal(sweep2.status, 200);
    const sweep2Json = (await sweep2.json()) as {
      captured: number;
      payoutsReleased: number;
    };
    assert.equal(sweep2Json.captured, 0);
    assert.equal(sweep2Json.payoutsReleased, 1);
    assert.equal(sandboxPayouts.get(tEligible.id)?.status, 'scheduled');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Fase 2 HTTP: technician onboarding AI evaluation auto-sends single-use invite token on approval and rejection notice on fail', async () => {
  const { TECH_ASSESSMENT_ANSWER_KEY } = await import('./techAssessmentKey.ts');
  const sentOnboardingEmails: Array<{
    decision: 'approved' | 'rejected';
    to: string;
    fullName: string;
    registerUrl?: string;
  }> = [];

  const { createServerApp } = await import('../../server.ts');
  const app = createServerApp({
    evaluateTechnicianApplicationWithAi: async (input) => ({
      summary: `Evaluación IA completada (${input.totalScore}/100) para modalidad ${input.modality}.`,
    }),
    onTechnicianOnboardingEmailSent: (event) => {
      sentOnboardingEmails.push(event);
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Passing applicant (part_time + optional certification + passing answers) -> auto-approved + single-use token email
    const passRes = await fetch(`${baseUrl}/api/technicians/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Valeria Ortega',
        email: 'valeria.tech@example.com',
        country: 'EC',
        birth_date: '1993-07-19',
        modality: 'half_time',
        specialties: ['Windows & BSOD', 'Redes & VPN'],
        certifications: 'CompTIA A+',
        nda_accepted: true,
        nda_signed_name: 'Valeria Ortega',
        answers: TECH_ASSESSMENT_ANSWER_KEY,
      }),
    });
    assert.equal(passRes.status, 201);
    const passJson = (await passRes.json()) as {
      application: {
        status: string;
        recommendation: string;
        total_score: number;
        email_delivery_status: string;
      };
    };
    assert.equal(passJson.application.recommendation, 'recommended_approve');
    assert.equal(passJson.application.status, 'approved');
    assert.equal(passJson.application.total_score, 100);

    const approvedEmail = sentOnboardingEmails.find(
      (e) => e.to === 'valeria.tech@example.com' && e.decision === 'approved'
    );
    assert.ok(approvedEmail?.registerUrl);
    const inviteToken = new URL(approvedEmail.registerUrl!).searchParams.get('token');
    assert.ok(inviteToken && inviteToken.length >= 48);

    // 2. Single-use token validates -> registers -> second use rejected
    const checkInvite = await fetch(`${baseUrl}/api/technicians/invite/${inviteToken}`);
    assert.equal(checkInvite.status, 200);

    const regRes = await fetch(`${baseUrl}/api/technicians/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: inviteToken,
        password: 'TechPass2026!',
        confirmNda: true,
      }),
    });
    assert.ok(regRes.status === 200 || regRes.status === 201);

    const reuseInvite = await fetch(`${baseUrl}/api/technicians/invite/${inviteToken}`);
    assert.ok(reuseInvite.status === 409 || reuseInvite.status === 410);

    // 3. Failing applicant -> auto-rejected + rejection email
    const failRes = await fetch(`${baseUrl}/api/technicians/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Aspirante Sin Base',
        email: 'fail.tech@example.com',
        country: 'EC',
        birth_date: '1994-02-10',
        modality: 'full_time',
        specialties: ['Windows & BSOD'],
        nda_accepted: true,
        nda_signed_name: 'Aspirante Sin Base',
        answers: {},
      }),
    });
    assert.equal(failRes.status, 201);
    const failJson = (await failRes.json()) as {
      application: { status: string; recommendation: string };
    };
    assert.equal(failJson.application.recommendation, 'recommended_reject');
    assert.equal(failJson.application.status, 'rejected');
    assert.ok(
      sentOnboardingEmails.some(
        (e) => e.to === 'fail.tech@example.com' && e.decision === 'rejected'
      )
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Fase 3 HTTP: atomic ticket claim prevents concurrent technician collisions (200 vs 409) and exposes technician profile/specialty', async () => {
  const { sandboxTickets } = await import('./services/ticketService.ts');
  sandboxTickets.clear();

  const { createServerApp } = await import('../../server.ts');
  const app = createServerApp({
    verifyOperatorToken: async (token: string) => {
      if (token === 'tech-alpha') {
        return { userId: '00000000-0000-4000-8000-000000000801', role: 'technician' };
      }
      if (token === 'tech-beta') {
        return { userId: '00000000-0000-4000-8000-000000000802', role: 'technician' };
      }
      return null;
    },
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const createRes = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientName: 'Cliente Fase 3',
        clientEmail: 'fase3@example.com',
        birthDate: '1989-11-02',
        termsAccepted: true,
        category: 'VPN y acceso remoto',
        osType: 'Windows',
        serviceTier: 'session_30',
        billingMode: 'one_time',
        description: 'VPN corporativa desconectada tras actualización.',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = ((await createRes.json()) as {
      ticket: { ticket_code: string; client_session_token: string };
    }).ticket;

    await fetch(`${baseUrl}/api/payments/sandbox/dispatch-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ticket-token': created.client_session_token,
      },
      body: JSON.stringify({
        ticketCode: created.ticket_code,
        action: 'authorize',
        gateway: 'stripe',
      }),
    });

    const [claimA, claimB] = await Promise.all([
      fetch(`${baseUrl}/api/tickets/${created.ticket_code}/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tech-alpha',
        },
        body: JSON.stringify({
          technicianName: 'Carlos Mendoza',
          technicianSpecialty: 'VPN y acceso remoto',
        }),
      }),
      fetch(`${baseUrl}/api/tickets/${created.ticket_code}/claim`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer tech-beta',
        },
        body: JSON.stringify({
          technicianName: 'Lucía Vega',
          technicianSpecialty: 'VPN y acceso remoto',
        }),
      }),
    ]);

    const statuses = [claimA.status, claimB.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const winnerRes = claimA.status === 200 ? claimA : claimB;
    const winnerJson = (await winnerRes.json()) as {
      success: boolean;
      ticket: Record<string, unknown>;
    };
    assert.equal(winnerJson.success, true);
    assert.equal('client_session_token' in winnerJson.ticket, false);
    assert.equal(winnerJson.ticket.client_session_token, undefined);

    const clientView = await fetch(`${baseUrl}/api/tickets/${created.ticket_code}`, {
      headers: { 'x-ticket-token': created.client_session_token },
    });
    assert.equal(clientView.status, 200);
    const clientJson = (await clientView.json()) as {
      ticket: {
        status: string;
        assigned_technician_name: string | null;
        assigned_technician_specialty: string | null;
        assigned_technician_verified?: boolean;
      };
    };
    assert.equal(clientJson.ticket.status, 'in_progress');
    assert.ok(clientJson.ticket.assigned_technician_name);
    assert.equal(clientJson.ticket.assigned_technician_specialty, 'VPN y acceso remoto');
    assert.equal(clientJson.ticket.assigned_technician_verified, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Server GET /api/admin/net-analytics enforces owner/admin RBAC, tracks inbound/outbound traffic, masks IPs, and guarantees 0 DB queries', async () => {
  const { createServerApp } = await import('../../server.ts');

  const app = createServerApp({
    verifyOperatorToken: async (token) => {
      if (token === 'dev_owner') return { userId: 'owner-dev-1', role: 'owner' };
      if (token === 'dev_tech') return { userId: 'tech-dev-1', role: 'technician' };
      return null;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Anonymous -> 401
    const unauth = await fetch(`${baseUrl}/api/admin/net-analytics`);
    assert.equal(unauth.status, 401);

    // 2. Technician -> 403
    const techDenied = await fetch(`${baseUrl}/api/admin/net-analytics`, {
      headers: { Authorization: 'Bearer dev_tech' },
    });
    assert.equal(techDenied.status, 403);

    // 3. Generate a sample request with a dynamic ticket code to verify route normalization
    await fetch(`${baseUrl}/api/tickets/RS-9999`);

    // 4. Owner -> 200 with bounded in-memory snapshot
    const ownerRes = await fetch(`${baseUrl}/api/admin/net-analytics`, {
      headers: { Authorization: 'Bearer dev_owner' },
    });
    assert.equal(ownerRes.status, 200);
    const data = (await ownerRes.json()) as {
      success: boolean;
      zeroDbQueriesGuaranteed: boolean;
      healthStatus: string;
      healthScore: number;
      traffic: {
        totalRequests: number;
        requestsLast5m: number;
        egressBytesTotal: number;
        authDeniedLast5m: number;
      };
      activeUsers: {
        activeClients5m: number;
        activeOperators5m: number;
      };
      dbTraffic: {
        totalCalls: number;
      };
      topEndpoints: Array<{ method: string; route: string; requests: number }>;
      topTalkers: Array<{ maskedIp: string; requestsLast5m: number }>;
      alerts: Array<{ id: string; severity: string; recommendedAction: string }>;
    };

    assert.equal(data.success, true);
    assert.equal(data.zeroDbQueriesGuaranteed, true);
    assert.ok(['healthy', 'warning', 'critical'].includes(data.healthStatus));
    assert.ok(data.healthScore >= 0 && data.healthScore <= 100);
    assert.ok(data.traffic.totalRequests >= 3);
    assert.ok(data.traffic.requestsLast5m >= 3);
    assert.ok(data.traffic.egressBytesTotal > 0);
    assert.ok(data.traffic.authDeniedLast5m >= 2);
    assert.ok(data.activeUsers.activeOperators5m >= 1);

    // 4b. Trigger a prefix-mounted /api/payments/* request and verify it is captured (delta >= 2: /api/admin/net-analytics + /api/payments/check)
    await fetch(`${baseUrl}/api/payments/check`);

    // 5. Second call must NOT increment dbTraffic.totalCalls (0 DB queries in handler)
    const secondOwnerRes = await fetch(`${baseUrl}/api/admin/net-analytics`, {
      headers: { Authorization: 'Bearer dev_owner' },
    });
    assert.equal(secondOwnerRes.status, 200);
    const secondData = (await secondOwnerRes.json()) as {
      traffic: { totalRequests: number };
      dbTraffic: { totalCalls: number };
    };
    assert.equal(secondData.dbTraffic.totalCalls, data.dbTraffic.totalCalls);
    assert.ok(
      secondData.traffic.totalRequests >= data.traffic.totalRequests + 2,
      'Expected prefix-mounted /api/payments/* request to be captured via req.originalUrl'
    );

    // Normalized route must redact RS-9999 -> :code
    assert.ok(
      data.topEndpoints.some((ep) => ep.route === '/api/tickets/:code'),
      'Expected /api/tickets/:code in topEndpoints'
    );
    assert.ok(
      !data.topEndpoints.some((ep) => ep.route.includes('RS-9999')),
      'Raw ticket code RS-9999 must not appear in topEndpoints'
    );

    // Top talkers must mask IPs (never raw 127.0.0.1)
    assert.ok(data.topTalkers.length >= 1);
    for (const talker of data.topTalkers) {
      assert.ok(
        !talker.maskedIp.includes('127.0.0.1'),
        `Unmasked IP leaked: ${talker.maskedIp}`
      );
      assert.ok(
        talker.maskedIp.endsWith('.xxx') ||
          talker.maskedIp.endsWith('::xxxx') ||
          talker.maskedIp === 'unknown',
        `Unexpected IP mask format: ${talker.maskedIp}`
      );
    }

    assert.ok(Array.isArray(data.alerts) && data.alerts.length >= 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});






