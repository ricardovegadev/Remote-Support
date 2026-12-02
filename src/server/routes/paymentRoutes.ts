import express from 'express';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import { evaluateCaptureEligibility } from '../../utils/ticketLogic.ts';
import {
  extractRoomToken,
  getPayoutReleaseHoldHours,
  getSupabaseAdmin,
  hasConfiguredSupabaseServer,
  HOST,
  isLocalSandboxOnly,
  isProduction,
  isSandboxPaymentsEnabled,
  isValidTicketCode,
  isValidUuid,
  PORT,
  safeTokenEquals,
  SANDBOX_PAYPAL_WEBHOOK_SECRET,
  SANDBOX_STRIPE_WEBHOOK_SECRET,
  type OperatorAuthedRequest,
  type ServerAppDeps,
} from '../core/config.ts';
import {
  resolveOperatorFromRequest,
  verifyOperatorBelongsToTicketOrg,
} from '../core/auth.ts';
import { createRateLimiter } from '../core/rateLimit.ts';
import { buildRequireSchedulerOidc } from '../core/schedulerAuth.ts';
import { trackDbOperation, trackExternalCall } from '../core/telemetry.ts';
import { runAutoCaptureSweep } from '../services/autoCaptureService.ts';
import {
  createStripeClient,
  fetchPayPalAccessToken,
  getPayPalBaseUrl,
  getPublicBaseUrl,
  normalizeSecret,
} from '../services/paymentService.ts';
import { notifyCompatibleTechnicians } from '../services/dispatchService.ts';
import { recordClientNoShow } from '../services/closureNoShowService.ts';
import {
  calculateServerNetPayout,
  estimateServerGatewayFeeUsd,
  getAuthoritativePrice,
  loadPayableTicket,
  markTicketAuthorized,
  markTicketPaid,
  roundServerUsd,
  sandboxAuditLogs,
  sandboxPayments,
  sandboxTickets,
} from '../services/ticketService.ts';

export interface PaymentRouterDeps {
  deps: ServerAppDeps;
  requireOperatorAuth: express.RequestHandler;
  requireAdminOrOwnerRole: express.RequestHandler;
}

export function createPaymentRouter({
  deps,
  requireOperatorAuth,
  requireAdminOrOwnerRole,
}: PaymentRouterDeps): express.Router {
  const router = express.Router();
  router.get(
    '/api/admin/payments',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const supabase = getSupabaseAdmin();
        const orgFilter =
          typeof req.query.organization_id === 'string' && isValidUuid(req.query.organization_id)
            ? req.query.organization_id
            : null;
        if (!supabase) {
          const all = Array.from(sandboxPayments.values());
          const filtered = orgFilter
            ? all.filter((item) => item.organization_id === orgFilter)
            : all;
          res.json({ success: true, payments: filtered });
          return;
        }
        let query = supabase
          .from('payments')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200);
        if (orgFilter) {
          query = query.eq('organization_id', orgFilter);
        }
        const { data, error } = await query;
        if (error) {
          res.status(500).json({ success: false, error: 'No se pudo consultar el libro de pagos.' });
          return;
        }
        res.json({ success: true, payments: data ?? [] });
      } catch {
        res.status(500).json({ success: false, error: 'No se pudo consultar el libro de pagos.' });
      }
    }
  );

  // P1: Stripe Billing Portal for real Pyme 1-click subscription cancellation
  router.post(
    '/api/payments/stripe/billing-portal',
    createRateLimiter(15, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
        const customerId =
          typeof req.body?.stripeCustomerId === 'string'
            ? req.body.stripeCustomerId.trim()
            : '';
        const baseUrl = getPublicBaseUrl();

        if (!stripeKey || !customerId) {
          if (isProduction) {
            res.status(503).json({
              success: false,
              error: 'Stripe Billing Portal no está configurado para esta suscripción.',
            });
            return;
          }
          res.json({
            success: true,
            mode: 'sandbox',
            url: `${baseUrl ?? `http://localhost:${PORT}`}/dashboard`,
          });
          return;
        }

        const stripe = await createStripeClient(stripeKey);
        const session = await stripe.billingPortal.sessions.create({
          customer: customerId,
          return_url: `${baseUrl ?? `http://localhost:${PORT}`}/dashboard`,
        });
        res.json({ success: true, url: session.url });
      } catch {
        res.status(500).json({
          success: false,
          error: 'No se pudo generar el portal de facturación Stripe.',
        });
      }
    }
  );

  router.post('/api/payments/stripe/webhook', async (req, res) => {
    const rawStripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
    const rawWebhookSecret = normalizeSecret(process.env.STRIPE_WEBHOOK_SECRET);
    const useSandboxSecret = !isProduction && isLocalSandboxOnly() && (!rawStripeKey || !rawWebhookSecret);
    const stripeKey = rawStripeKey ?? (useSandboxSecret ? 'sk_test_sandbox_local' : null);
    const webhookSecret = rawWebhookSecret ?? (useSandboxSecret ? SANDBOX_STRIPE_WEBHOOK_SECRET : null);
    if (!stripeKey || !webhookSecret) {
      res.status(503).json({ success: false, error: 'El webhook de Stripe no está configurado correctamente.' });
      return;
    }

    const signature = req.headers['stripe-signature'];
    if (typeof signature !== 'string' || !Buffer.isBuffer(req.body)) {
      res.status(400).json({ success: false, error: 'Firma o cuerpo de webhook de Stripe inválido.' });
      return;
    }

    let event: Stripe.Event;
    let stripe: Stripe;
    try {
      stripe = await createStripeClient(stripeKey);
      event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
    } catch {
      res.status(400).json({ success: false, error: 'Firma de webhook de Stripe inválida.' });
      return;
    }

    try {
      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.status !== 'complete' || session.payment_status !== 'paid') {
          res.json({ received: true, pending: true });
          return;
        }
        const metadata = session.metadata ?? {};
        const ticketCode = String(metadata.ticketCode ?? '').trim().toUpperCase();
        if (!isValidTicketCode(ticketCode) || (isProduction && !hasConfiguredSupabaseServer())) {
          res.status(isValidTicketCode(ticketCode) ? 503 : 400).json({
            received: false,
            error: 'No se pudo validar el ticket o el almacenamiento de pagos.',
          });
          return;
        }
        const ticket = await loadPayableTicket(ticketCode);
        const expectedAmount = ticket
          ? getAuthoritativePrice(ticket)
          : null;
        const expectedMode = ticket?.billing_mode === 'pyme_monthly' ? 'subscription' : 'payment';
        const subscriptionId = typeof session.subscription === 'string'
          ? session.subscription
          : session.subscription?.id ?? null;
        const validSession = Boolean(
          ticket && expectedAmount !== null &&
          metadata.ticketCode === ticketCode &&
          metadata.serviceTier === ticket.service_tier &&
          metadata.billingMode === ticket.billing_mode &&
          session.currency === 'usd' &&
          session.amount_total === Math.round(expectedAmount * 100) &&
          session.mode === expectedMode &&
          (expectedMode !== 'subscription' || subscriptionId)
        );
        if (!validSession || !ticket || expectedAmount === null) {
          res.status(400).json({ received: false, error: 'Los datos de pago no coinciden con el ticket esperado.' });
          return;
        }
        const updated = await markTicketPaid(ticket, session.id, subscriptionId, {
          provider: useSandboxSecret ? 'sandbox' : 'stripe',
          amountUsd: expectedAmount,
        });
        if (!updated) {
          res.status(409).json({ received: false, error: 'No se pudo guardar el pago verificado.' });
          return;
        }
      } else if (
        event.type === 'customer.subscription.updated' ||
        event.type === 'customer.subscription.deleted' ||
        event.type === 'invoice.payment_failed'
      ) {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ received: false, error: 'No está configurada la escritura segura de suscripciones.' });
          return;
        }
        const subscription = event.data.object as Stripe.Subscription;
        const invoice = event.data.object as Stripe.Invoice & {
          subscription?: string | { id?: string } | null;
        };
        const invoiceSubscription =
          invoice.parent?.subscription_details?.subscription ?? invoice.subscription;
        const subscriptionId = event.type === 'invoice.payment_failed'
          ? typeof invoiceSubscription === 'string'
            ? invoiceSubscription
            : invoiceSubscription?.id ?? null
          : subscription.id;
        const latestSubscription = subscriptionId
          ? await stripe.subscriptions.retrieve(subscriptionId)
          : null;
        const status = latestSubscription?.status === 'canceled'
          ? 'canceled'
          : ['past_due', 'unpaid'].includes(latestSubscription?.status ?? '')
            ? 'past_due'
            : ['active', 'trialing'].includes(latestSubscription?.status ?? '')
              ? 'active'
              : null;
        if (subscriptionId && status) {
          const { error } = await supabase
            .from('tickets')
            .update({ subscription_status: status })
            .eq('stripe_subscription_id', subscriptionId);
          if (error) {
            res.status(503).json({ received: false, error: 'No se pudo sincronizar el estado de suscripción.' });
            return;
          }
        }
      } else if (event.type === 'charge.refunded') {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ received: false, error: 'No está configurada la escritura segura de reembolsos.' });
          return;
        }
        const charge = event.data.object as Stripe.Charge;
        if (charge.refunded) {
          const paymentIntentId =
            typeof charge.payment_intent === 'string'
              ? charge.payment_intent
              : charge.payment_intent?.id ?? null;
          let sessionId: string | null = null;
          let ticketCode = String(charge.metadata?.ticketCode ?? '').trim().toUpperCase();
          if (paymentIntentId) {
            const sessions = await stripe.checkout.sessions.list({
              payment_intent: paymentIntentId,
              limit: 1,
            });
            const matchedSession = sessions.data[0];
            if (matchedSession) {
              sessionId = matchedSession.id;
              if (!isValidTicketCode(ticketCode)) {
                ticketCode = String(matchedSession.metadata?.ticketCode ?? '').trim().toUpperCase();
              }
            }
          }
          if (sessionId) {
            const { error } = await supabase
              .from('tickets')
              .update({ payment_status: 'refunded' })
              .eq('payment_reference', sessionId);
            if (error) {
              res.status(503).json({ received: false, error: 'No se pudo sincronizar el reembolso del ticket.' });
              return;
            }
          } else if (isValidTicketCode(ticketCode)) {
            const { error } = await supabase
              .from('tickets')
              .update({ payment_status: 'refunded' })
              .eq('ticket_code', ticketCode);
            if (error) {
              res.status(503).json({ received: false, error: 'No se pudo sincronizar el reembolso del ticket.' });
              return;
            }
          }
        }
      }
      res.json({ received: true });
    } catch {
      res.status(500).json({ received: false, error: 'No se pudo procesar el evento de Stripe.' });
    }
  });

  router.post('/api/payments/stripe/create-session', async (req, res) => {
    const rawTicketCode = req.body?.ticketCode;
    const cleanTicketCode = isValidTicketCode(rawTicketCode)
      ? rawTicketCode.trim().toUpperCase()
      : '';
    if (!cleanTicketCode) {
      res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
      return;
    }

    const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
    if (!stripeKey || isSandboxPaymentsEnabled()) {
      if (!isLocalSandboxOnly()) {
        res.status(503).json({ success: false, error: 'Stripe no está configurado para cobros reales.' });
        return;
      }
      const ticket = await loadPayableTicket(cleanTicketCode);
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, error: 'No se pudo autorizar el pago para este ticket.' });
        return;
      }
      if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') {
        res.status(409).json({ success: false, error: 'Este ticket ya fue pagado o cerrado.' });
        return;
      }
      const amountUsd = getAuthoritativePrice(ticket);
      if (amountUsd === null) {
        res.status(400).json({ success: false, error: 'La configuración del servicio no es válida.' });
        return;
      }
      const suffix = randomBytes(6).toString('hex');
      res.json({
        success: true,
        mode: 'sandbox',
        verified: false,
        simulated: true,
        message: 'Sesión sandbox creada; pendiente de confirmación vía webhook firmado.',
        sessionId: `cs_sandbox_${suffix}`,
        chargeId: `ch_sandbox_${suffix}`,
        amountUsd,
      });
      return;
    }

    try {
      if (!hasConfiguredSupabaseServer()) {
        res.status(503).json({ success: false, error: 'No se pudo validar el ticket o configurar el registro de pagos.' });
        return;
      }
      const ticket = await loadPayableTicket(cleanTicketCode);
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, error: 'No se pudo autorizar el pago para este ticket.' });
        return;
      }
      if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') {
        res.status(409).json({ success: false, error: 'Este ticket ya fue pagado o cerrado.' });
        return;
      }
      const amountUsd = getAuthoritativePrice(ticket);
      if (amountUsd === null) {
        res.status(400).json({ success: false, error: 'La configuración del servicio no es válida.' });
        return;
      }
      const baseUrl = getPublicBaseUrl();
      if (!baseUrl) {
        res.status(503).json({ success: false, error: 'Falta configurar la URL pública segura de la aplicación.' });
        return;
      }
      const stripe = await createStripeClient(stripeKey);
      const encodedCode = encodeURIComponent(cleanTicketCode);
      const isMonthly = ticket.billing_mode === 'pyme_monthly';
      const amountCents = Math.round(amountUsd * 100);
      const metadata = {
        ticketCode: cleanTicketCode,
        serviceTier: ticket.service_tier,
        billingMode: ticket.billing_mode,
        amountUsd: amountUsd.toFixed(2),
      };
      const idempotencyBucket = Math.floor(Date.now() / (5 * 60 * 1000));
      const idempotencyKey = `rs365_checkout_${cleanTicketCode}_${amountCents}_${isMonthly ? 'sub' : 'pay'}_${idempotencyBucket}`;
      const stripeStart = Date.now();
      let session: Stripe.Checkout.Session;
      try {
        session = await stripe.checkout.sessions.create(
          {
            mode: isMonthly ? 'subscription' : 'payment',
            customer_email: ticket.client_email,
            line_items: [
              {
                price_data: {
                  currency: 'usd',
                  product_data: {
                    name: `Remote Support 365 · Ticket ${cleanTicketCode}`,
                    description: ticket.service_tier,
                  },
                  unit_amount: amountCents,
                  ...(isMonthly ? { recurring: { interval: 'month' as const } } : {}),
                },
                quantity: 1,
              },
            ],
            metadata,
            ...(isMonthly
              ? { subscription_data: { metadata } }
              : { payment_intent_data: { capture_method: 'manual' as const, metadata } }),
            success_url: `${baseUrl}/sesion/${encodedCode}?payment=success&gateway=stripe&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${baseUrl}/sesion/${encodedCode}?payment=canceled&gateway=stripe`,
          },
          { idempotencyKey }
        );
        trackExternalCall({ provider: 'stripe', ok: true, latencyMs: Date.now() - stripeStart });
      } catch (stripeErr) {
        trackExternalCall({ provider: 'stripe', ok: false, latencyMs: Date.now() - stripeStart });
        throw stripeErr;
      }

      res.json({
        success: true,
        mode: 'live',
        verified: false,
        captureMethod: isMonthly ? 'automatic' : 'manual',
        sessionId: session.id,
        url: session.url,
        amountUsd,
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'No se pudo crear la sesión segura de Stripe.',
      });
    }
  });

  router.get('/api/payments/stripe/verify-session', async (req, res) => {
    const sessionId = String(req.query.session_id ?? '').trim();
    const ticketCode = String(req.query.ticket_code ?? '').trim().toUpperCase();
    if (!sessionId || !isValidTicketCode(ticketCode)) {
      res.status(400).json({
        success: false,
        verified: false,
        error: 'Falta el identificador de pago o ticket válido.',
      });
      return;
    }

    const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
    if (!stripeKey || isSandboxPaymentsEnabled()) {
      if (!isLocalSandboxOnly() || !sessionId.startsWith('cs_sandbox_')) {
        res.status(503).json({ success: false, verified: false, error: 'Stripe no está configurado para producción.' });
        return;
      }
      const ticket = await loadPayableTicket(ticketCode);
      if (!ticket) {
        res.status(404).json({ success: false, verified: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, verified: false, error: 'No se pudo autorizar la verificación de pago para este ticket.' });
        return;
      }
      const isPaidInDb = ticket.payment_status === 'paid';
      res.json({
        success: true,
        verified: isPaidInDb,
        webhookConfirmed: isPaidInDb,
        payment_status: ticket.payment_status,
        simulated: true,
        ticketCode,
      });
      return;
    }

    try {
      if (!hasConfiguredSupabaseServer()) {
        res.status(503).json({ success: false, verified: false, error: 'No está configurado el registro seguro de pagos.' });
        return;
      }
      const ticket = await loadPayableTicket(ticketCode);
      if (!ticket) {
        res.status(404).json({ success: false, verified: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, verified: false, error: 'No se pudo autorizar la verificación de pago para este ticket.' });
        return;
      }
      const stripe = await createStripeClient(stripeKey);
      const session = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ['payment_intent'],
      });
      const metadata = session.metadata ?? {};
      const expectedAmount = getAuthoritativePrice(ticket);
      const subscriptionId = typeof session.subscription === 'string'
        ? session.subscription
        : session.subscription?.id ?? null;
      const expandedIntent =
        typeof session.payment_intent === 'object' && session.payment_intent !== null
          ? session.payment_intent
          : null;
      const paymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : expandedIntent?.id ?? null;
      const paymentIntentStatus = expandedIntent?.status ?? null;
      const isManualAuthorized = Boolean(
        ticket.billing_mode === 'one_time' &&
        paymentIntentId &&
        (paymentIntentStatus === 'requires_capture' ||
          (session.status === 'complete' && session.payment_status === 'unpaid' && paymentIntentStatus !== 'canceled'))
      );
      const amountMatches = expectedAmount !== null &&
        session.currency === 'usd' &&
        session.amount_total === Math.round(expectedAmount * 100) &&
        session.mode === (ticket.billing_mode === 'pyme_monthly' ? 'subscription' : 'payment') &&
        Number(metadata.amountUsd) === expectedAmount &&
        metadata.serviceTier === ticket.service_tier &&
        metadata.billingMode === ticket.billing_mode &&
        (ticket.billing_mode !== 'pyme_monthly' || Boolean(subscriptionId));
      const stripeVerified = Boolean(
        metadata.ticketCode === ticketCode &&
        amountMatches &&
        session.status === 'complete' &&
        (session.payment_status === 'paid' || isManualAuthorized)
      );
      if (!stripeVerified) {
        res.status(402).json({ success: false, verified: false, error: 'El pago no coincide con el ticket o el importe esperado.' });
        return;
      }

      if (isManualAuthorized && paymentIntentId) {
        await markTicketAuthorized(ticket, paymentIntentId, 'stripe', session.id);
        await notifyCompatibleTechnicians(ticket, 'initial', deps).catch((err) =>
          console.error('[dispatch] initial notify warning:', err)
        );
        res.json({
          success: true,
          verified: true,
          authorized: true,
          webhookConfirmed: true,
          stripeCheckoutPaid: false,
          paymentStatus: 'authorized',
          payment_status: 'authorized',
          paymentAuthorizationId: paymentIntentId,
          sessionId: session.id,
          ticketCode,
          amountUsd: expectedAmount,
        });
        return;
      }

      // Estado "paid" cambia exclusivamente mediante webhook firmado.
      const isPaidInDb = ticket.payment_status === 'paid';
      res.json({
        success: true,
        verified: isPaidInDb,
        webhookConfirmed: isPaidInDb,
        stripeCheckoutPaid: true,
        paymentStatus: ticket.payment_status,
        payment_status: ticket.payment_status,
        paymentAuthorizationId: paymentIntentId,
        sessionId: session.id,
        ticketCode,
        amountUsd: expectedAmount,
      });
    } catch {
      res.status(500).json({
        success: false,
        verified: false,
        error: 'No se pudo consultar el estado del pago en Stripe.',
      });
    }
  });

  router.post('/api/payments/paypal/create-order', async (req, res) => {
    const rawTicketCode = req.body?.ticketCode;
    const cleanTicketCode = isValidTicketCode(rawTicketCode)
      ? rawTicketCode.trim().toUpperCase()
      : '';
    if (!cleanTicketCode) {
      res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
      return;
    }

    const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
    const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);
    if (!paypalClientId || !paypalClientSecret || isSandboxPaymentsEnabled()) {
      if (!isLocalSandboxOnly()) {
        res.status(503).json({ success: false, error: 'PayPal no está configurado para cobros reales.' });
        return;
      }
      const ticket = await loadPayableTicket(cleanTicketCode);
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, error: 'No se pudo autorizar el pago para este ticket.' });
        return;
      }
      if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') {
        res.status(409).json({ success: false, error: 'Este ticket ya fue pagado o cerrado.' });
        return;
      }
      if (ticket.billing_mode === 'pyme_monthly') {
        res.status(400).json({ success: false, error: 'Este plan o importe no está disponible en PayPal.' });
        return;
      }
      const amountUsd = getAuthoritativePrice(ticket);
      if (amountUsd === null) {
        res.status(400).json({ success: false, error: 'Este plan o importe no está disponible en PayPal.' });
        return;
      }
      res.json({
        success: true,
        mode: 'sandbox',
        verified: false,
        orderId: `PAYPAL_SANDBOX_${cleanTicketCode}_${randomBytes(4).toString('hex').toUpperCase()}`,
        amountUsd,
      });
      return;
    }

    try {
      if (!hasConfiguredSupabaseServer()) {
        res.status(503).json({ success: false, error: 'No se pudo validar el ticket o configurar el registro de pagos.' });
        return;
      }
      const ticket = await loadPayableTicket(cleanTicketCode);
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, error: 'No se pudo autorizar el pago para este ticket.' });
        return;
      }
      if (ticket.payment_status !== 'pending' || ticket.status === 'resolved') {
        res.status(409).json({ success: false, error: 'Este ticket ya fue pagado o cerrado.' });
        return;
      }
      if (ticket.billing_mode === 'pyme_monthly') {
        res.status(400).json({ success: false, error: 'Los planes mensuales requieren Stripe; PayPal recurrente aún no está habilitado.' });
        return;
      }
      const amountUsd = getAuthoritativePrice(ticket);
      if (amountUsd === null) {
        res.status(400).json({ success: false, error: 'La configuración del servicio no es válida.' });
        return;
      }
      const baseUrl = getPublicBaseUrl();
      if (!baseUrl) {
        res.status(503).json({ success: false, error: 'Falta configurar la URL pública segura de la aplicación.' });
        return;
      }
      const paypalStart = Date.now();
      const accessToken = await fetchPayPalAccessToken(
        paypalClientId,
        paypalClientSecret
      );
      const encodedCode = encodeURIComponent(cleanTicketCode);
      const orderRes = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          intent: 'AUTHORIZE',
          purchase_units: [
            {
              reference_id: cleanTicketCode,
              custom_id: `${cleanTicketCode}|${ticket.service_tier}`,
              description: `Remote Support 365 · ${ticket.service_tier}`,
              amount: {
                currency_code: 'USD',
                value: amountUsd.toFixed(2),
              },
            },
          ],
          application_context: {
            brand_name: 'Remote Support 365',
            landing_page: 'LOGIN',
            user_action: 'PAY_NOW',
            return_url: `${baseUrl}/sesion/${encodedCode}?payment=success&gateway=paypal`,
            cancel_url: `${baseUrl}/sesion/${encodedCode}?payment=canceled&gateway=paypal`,
          },
        }),
      });

      const orderData = (await orderRes.json()) as {
        id?: string;
        links?: Array<{ rel?: string; href?: string }>;
        message?: string;
      };
      trackExternalCall({
        provider: 'paypal',
        ok: orderRes.ok && Boolean(orderData.id),
        latencyMs: Date.now() - paypalStart,
      });
      if (!orderRes.ok || !orderData.id) {
        res.status(502).json({
          success: false,
          error: orderData.message ?? 'PayPal rechazó la creación de la orden.',
        });
        return;
      }

      const approvalUrl =
        orderData.links?.find((link) => link.rel === 'approve')?.href ?? null;
      res.json({
        success: true,
        mode: 'live',
        verified: false,
        orderId: orderData.id,
        approvalUrl,
        amountUsd,
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'No se pudo crear la orden segura de PayPal.',
      });
    }
  });

  router.post('/api/payments/paypal/capture-order', async (req, res) => {
    const orderId = String(req.body?.orderId ?? '').trim();
    const rawTicketCode = req.body?.ticketCode;
    const ticketCode = isValidTicketCode(rawTicketCode)
      ? rawTicketCode.trim().toUpperCase()
      : '';
    if (!orderId || !ticketCode) {
      res.status(400).json({
        success: false,
        verified: false,
        error: 'Falta una orden o un código de ticket válido.',
      });
      return;
    }

    const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
    const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

    if (!paypalClientId || !paypalClientSecret || isSandboxPaymentsEnabled()) {
      if (!isLocalSandboxOnly() || !orderId.startsWith(`PAYPAL_SANDBOX_${ticketCode}_`)) {
        res.status(400).json({
          success: false,
          verified: false,
          error: 'Credenciales de PayPal no configuradas en el servidor.',
        });
        return;
      }
      const ticket = await loadPayableTicket(ticketCode);
      if (!ticket) {
        res.status(404).json({ success: false, verified: false, error: 'Ticket no encontrado.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, verified: false, error: 'No se pudo autorizar la captura de pago para este ticket.' });
        return;
      }
      const isPaidInDb = ticket.payment_status === 'paid';
      res.json({
        success: true,
        mode: 'sandbox',
        captured: true,
        verified: isPaidInDb,
        webhookConfirmed: isPaidInDb,
        payment_status: ticket.payment_status,
        simulated: true,
        status: 'COMPLETED',
        captureId: `cap_sandbox_${randomBytes(4).toString('hex')}`,
        orderId,
      });
      return;
    }

    try {
      if (!hasConfiguredSupabaseServer()) {
        res.status(503).json({ success: false, verified: false, error: 'No está configurado el registro seguro de pagos.' });
        return;
      }
      const ticket = await loadPayableTicket(ticketCode);
      if (!ticket || ticket.billing_mode !== 'one_time') {
        res.status(404).json({ success: false, verified: false, error: 'Ticket no encontrado o plan incompatible.' });
        return;
      }
      if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
        res.status(403).json({ success: false, verified: false, error: 'No se pudo autorizar la captura de pago para este ticket.' });
        return;
      }
      const accessToken = await fetchPayPalAccessToken(
        paypalClientId,
        paypalClientSecret
      );
      const orderUrl = `${getPayPalBaseUrl()}/v2/checkout/orders/${encodeURIComponent(orderId)}`;
      const orderRes = await fetch(orderUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const orderData = (await orderRes.json()) as {
        id?: string;
        intent?: string;
        status?: string;
        message?: string;
        purchase_units?: Array<{
          reference_id?: string;
          custom_id?: string;
          amount?: { currency_code?: string; value?: string };
          payments?: {
            authorizations?: Array<{ id?: string; status?: string; amount?: { currency_code?: string; value?: string } }>;
            captures?: Array<{ id?: string; status?: string; amount?: { currency_code?: string; value?: string } }>;
          };
        }>;
      };
      const unit = orderData.purchase_units?.[0];
      const custom = String(unit?.custom_id ?? '').split('|');
      let expectedAmount: number | null = null;
      if (custom.length >= 2 && custom[0] === ticketCode && ticket.service_tier === custom[1]) {
        expectedAmount = getAuthoritativePrice(ticket);
      }
      const amountMatches = expectedAmount !== null && unit?.amount?.currency_code === 'USD' &&
        Math.round(Number(unit.amount.value) * 100) === Math.round(expectedAmount * 100);
      if (!orderRes.ok || orderData.id !== orderId || unit?.reference_id !== ticketCode || !amountMatches) {
        res.status(402).json({ success: false, verified: false, error: 'La orden no coincide con el ticket, plan o importe esperado.' });
        return;
      }

      if (orderData.intent === 'AUTHORIZE' || !orderData.purchase_units?.[0]?.payments?.captures?.length) {
        let authData = orderData;
        if (orderData.status !== 'COMPLETED') {
          if (orderData.status !== 'APPROVED') {
            res.status(402).json({ success: false, verified: false, error: 'La orden de PayPal todavía no está aprobada.' });
            return;
          }
          const authRes = await fetch(`${orderUrl}/authorize`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
          });
          authData = (await authRes.json()) as typeof orderData;
          if (!authRes.ok || authData.status !== 'COMPLETED') {
            res.status(402).json({ success: false, verified: false, error: 'PayPal no completó la pre-autorización.' });
            return;
          }
        }
        const authorization = authData.purchase_units?.[0]?.payments?.authorizations?.[0];
        if (!authorization?.id) {
          res.status(402).json({ success: false, verified: false, error: 'PayPal no devolvió el identificador de autorización.' });
          return;
        }
        await markTicketAuthorized(ticket, authorization.id, 'paypal', authData.id ?? orderId);
        await notifyCompatibleTechnicians(ticket, 'initial', deps).catch((err) =>
          console.error('[dispatch] initial notify warning:', err)
        );
        res.json({
          success: true,
          mode: 'live',
          authorized: true,
          verified: true,
          paymentStatus: 'authorized',
          payment_status: 'authorized',
          authorizationId: authorization.id,
          orderId: authData.id ?? orderId,
          ticketCode,
          amountUsd: expectedAmount,
        });
        return;
      }

      const capture = orderData.purchase_units?.[0]?.payments?.captures?.[0];
      if (
        !capture ||
        capture.status !== 'COMPLETED' ||
        capture.amount?.currency_code !== 'USD' ||
        expectedAmount === null ||
        Math.round(Number(capture.amount.value) * 100) !== Math.round(expectedAmount * 100)
      ) {
        res.status(402).json({ success: false, verified: false, error: 'La captura no coincide con el importe esperado.' });
        return;
      }

      // Estado "paid" cambia exclusivamente mediante webhook firmado de PayPal.
      const freshTicket = await loadPayableTicket(ticketCode);
      const isPaidInDb = (freshTicket ?? ticket).payment_status === 'paid';
      res.json({
        success: true,
        mode: 'live',
        captured: true,
        verified: isPaidInDb,
        webhookConfirmed: isPaidInDb,
        paymentStatus: (freshTicket ?? ticket).payment_status,
        payment_status: (freshTicket ?? ticket).payment_status,
        status: 'COMPLETED',
        captureId: capture.id ?? null,
        orderId: orderData.id ?? orderId,
        ticketCode,
        amountUsd: expectedAmount,
      });
    } catch {
      res.status(500).json({
        success: false,
        verified: false,
        error: 'No se pudo verificar o autorizar la orden de PayPal.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // ADR-06: Captura real de retención pre-autorizada (Cliente 1–5★ o Auto-captura 48 h Admin)
  // --------------------------------------------------------------------------
  router.post('/api/payments/capture', async (req, res) => {
    const rawTicketCode = req.body?.ticketCode;
    const ticketCode = isValidTicketCode(rawTicketCode)
      ? rawTicketCode.trim().toUpperCase()
      : '';
    if (!ticketCode) {
      res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
      return;
    }

    const rawRating = req.body?.rating;
    const parsedRating =
      rawRating !== undefined && rawRating !== null && rawRating !== ''
        ? Math.round(Number(rawRating))
        : null;
    if (
      parsedRating !== null &&
      (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5)
    ) {
      res.status(400).json({
        success: false,
        error: 'La calificación debe ser un número entero entre 1 y 5 estrellas.',
      });
      return;
    }

    const clientFeedback =
      typeof req.body?.feedback === 'string'
        ? req.body.feedback.trim().slice(0, 300) || null
        : null;

    const ticket = await loadPayableTicket(ticketCode);
    const providedRoomToken =
      (typeof req.body?.sessionToken === 'string' && req.body.sessionToken.trim()) ||
      extractRoomToken(req);

    let authorizedActor: 'client' | 'admin' | null = null;
    if (ticket && providedRoomToken && safeTokenEquals(providedRoomToken, ticket.client_session_token)) {
      authorizedActor = 'client';
    } else {
      const opAuth = await resolveOperatorFromRequest(req, deps);
      if (opAuth.ok && (opAuth.operator.role === 'owner' || opAuth.operator.role === 'admin')) {
        if (!ticket) {
          res.status(404).json({
            success: false,
            error: 'Ticket no encontrado en el servidor.',
          });
          return;
        }
        const supabaseForOrg = getSupabaseAdmin();
        if (supabaseForOrg) {
          const sameOrg = await verifyOperatorBelongsToTicketOrg(
            supabaseForOrg,
            opAuth.operator,
            ticket.organization_id
          );
          if (!sameOrg) {
            res.status(403).json({
              success: false,
              error: 'No tienes membresía activa en la organización de este ticket.',
            });
            return;
          }
        }
        authorizedActor = 'admin';
      }
    }

    if (!ticket || !authorizedActor) {
      res.status(403).json({
        success: false,
        error: 'No autorizado: el ticket no existe o el token de sesión es inválido.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const rawGateway = String(
      ticket.payment_gateway ?? req.body?.gateway ?? 'stripe'
    ).toLowerCase();
    const gateway: 'stripe' | 'google_pay' | 'paypal' | 'sandbox' =
      rawGateway === 'paypal'
        ? 'paypal'
        : rawGateway === 'google_pay'
        ? 'google_pay'
        : rawGateway === 'sandbox'
        ? 'sandbox'
        : 'stripe';
    const authorizationId =
      String(ticket.payment_authorization_id ?? '').trim() || null;

    // Authoritative price strictly server-side (never trust req.body.amountUsd)
    const serverPriceUsd = getAuthoritativePrice(ticket);
    const eligibility = evaluateCaptureEligibility({
      ticket,
      actor: authorizedActor,
      parsedRating,
      authoritativeAmountUsd: serverPriceUsd,
      nowMs: Date.now(),
    });
    if (!eligibility.eligible) {
      res.status(eligibility.statusCode).json({
        success: false,
        error: eligibility.error,
      });
      return;
    }
    const amountUsd = eligibility.amountUsd;

    // Compute technician monthly resolved count strictly server-side (never trust req.body.monthlyResolvedCount)
    let monthlyResolvedCount = 0;
    const assignedTechId = ticket.assigned_technician_id ?? ticket.assigned_to ?? null;
    if (assignedTechId) {
      const monthStart = new Date();
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      const monthStartIso = monthStart.toISOString();
      const supabaseForCount = getSupabaseAdmin();
      if (supabaseForCount) {
        const { count } = await supabaseForCount
          .from('tickets')
          .select('id', { count: 'exact', head: true })
          .eq('assigned_to', assignedTechId)
          .eq('status', 'resolved')
          .gte('resolved_at', monthStartIso);
        monthlyResolvedCount = Math.max(0, Number(count ?? 0));
      } else if (!isProduction) {
        let sandboxCount = 0;
        for (const t of sandboxTickets.values()) {
          if (
            (t.assigned_technician_id === assignedTechId || t.assigned_to === assignedTechId) &&
            t.status === 'resolved' &&
            t.id !== ticket.id
          ) {
            sandboxCount += 1;
          }
        }
        monthlyResolvedCount = sandboxCount;
      }
    }
    const breakdown = calculateServerNetPayout(amountUsd, monthlyResolvedCount, gateway);

    if (eligibility.alreadyCaptured) {
      res.json({
        success: true,
        alreadyCaptured: true,
        mode: isSandboxPaymentsEnabled() ? 'sandbox' : 'live',
        actor: authorizedActor,
        ticketCode,
        paymentStatus: 'paid',
        status: ticket.status,
        capturedAt: ticket.paid_at ?? nowIso,
        clientRating: ticket.client_rating ?? parsedRating,
        clientFeedback: ticket.client_feedback ?? clientFeedback,
        breakdown,
      });
      return;
    }

    let captureMode: 'live' | 'sandbox' = 'sandbox';
    const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
    const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
    const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

    try {
      if (!isSandboxPaymentsEnabled() && !authorizationId) {
        res.status(409).json({
          success: false,
          error: 'El ticket no cuenta con un identificador de pre-autorización vigente en la pasarela.',
        });
        return;
      }

      if (
        (gateway === 'stripe' || gateway === 'google_pay') &&
        stripeKey &&
        !isSandboxPaymentsEnabled() &&
        authorizationId &&
        authorizationId.startsWith('pi_')
      ) {
        const stripe = await createStripeClient(stripeKey);
        const currentIntent = await stripe.paymentIntents.retrieve(authorizationId, {
          expand: ['latest_charge'],
        });
        const latestCharge =
          typeof currentIntent.latest_charge === 'object' && currentIntent.latest_charge !== null
            ? (currentIntent.latest_charge as Stripe.Charge & { capture_before?: number })
            : null;
        if (
          typeof latestCharge?.capture_before === 'number' &&
          latestCharge.capture_before * 1000 < Date.now()
        ) {
          res.status(409).json({
            success: false,
            error: 'La ventana de captura manual en Stripe expiró.',
          });
          return;
        }
        const stripeCapStart = Date.now();
        const intent = await stripe.paymentIntents.capture(authorizationId).catch((err) => {
          trackExternalCall({ provider: 'stripe', ok: false, latencyMs: Date.now() - stripeCapStart });
          throw err;
        });
        trackExternalCall({
          provider: 'stripe',
          ok: intent.status === 'succeeded',
          latencyMs: Date.now() - stripeCapStart,
        });
        if (intent.status !== 'succeeded') {
          res.status(402).json({
            success: false,
            error: 'Stripe no confirmó la captura del pago pre-autorizado.',
          });
          return;
        }
        captureMode = 'live';
      } else if (
        gateway === 'paypal' &&
        paypalClientId &&
        paypalClientSecret &&
        !isSandboxPaymentsEnabled() &&
        authorizationId &&
        !authorizationId.startsWith('PAYPAL_SANDBOX_') &&
        !authorizationId.startsWith('auth_demo_')
      ) {
        const accessToken = await fetchPayPalAccessToken(paypalClientId, paypalClientSecret);
        const authCheckRes = await fetch(
          `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (authCheckRes.ok) {
          const authCheck = (await authCheckRes.json().catch(() => null)) as {
            status?: string;
            expiration_time?: string;
          } | null;
          const expMs = authCheck?.expiration_time ? Date.parse(authCheck.expiration_time) : Number.NaN;
          if (
            authCheck?.status === 'EXPIRED' ||
            authCheck?.status === 'VOIDED' ||
            (Number.isFinite(expMs) && expMs < Date.now())
          ) {
            res.status(409).json({
              success: false,
              error: 'La autorización de PayPal expiró o fue anulada.',
            });
            return;
          }
        }
        const paypalCapStart = Date.now();
        const capRes = await fetch(
          `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/capture`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              final_capture: true,
              amount: { currency_code: 'USD', value: amountUsd.toFixed(2) },
            }),
          }
        );
        const capData = (await capRes.json().catch(() => null)) as { status?: string } | null;
        trackExternalCall({
          provider: 'paypal',
          ok: capRes.ok && capData?.status === 'COMPLETED',
          latencyMs: Date.now() - paypalCapStart,
        });
        if (!capRes.ok || capData?.status !== 'COMPLETED') {
          res.status(402).json({
            success: false,
            error: 'PayPal no completó la captura de la autorización.',
          });
          return;
        }
        captureMode = 'live';
      }

      const supabase = getSupabaseAdmin();
      if (ticket && supabase) {
        const updatePayload: Record<string, unknown> = {
          status: 'resolved',
          payment_status: 'paid',
          payment_gateway: gateway,
          paid_at: nowIso,
          resolved_at: nowIso,
          auto_capture_at: null,
          client_confirmed_at: nowIso,
          resolution_outcome: 'resolved',
        };
        if (parsedRating !== null) updatePayload.client_rating = parsedRating;
        if (clientFeedback !== null) updatePayload.client_feedback = clientFeedback;

        const dbCapStart = Date.now();
        const { error: updateErr } = await supabase
          .from('tickets')
          .update(updatePayload)
          .eq('id', ticket.id);
        trackDbOperation({
          kind: 'write',
          target: 'tickets.payment_capture',
          ok: !updateErr,
          latencyMs: Date.now() - dbCapStart,
        });
        if (updateErr) {
          await supabase
            .from('tickets')
            .update({
              status: 'resolved',
              payment_status: 'paid',
              paid_at: nowIso,
              resolved_at: nowIso,
            })
            .eq('id', ticket.id);
        }

        const techId = ticket.assigned_technician_id ?? ticket.assigned_to;
        if (techId) {
          const payoutAvailableAtIso = new Date(
            Date.now() + getPayoutReleaseHoldHours() * 3600 * 1000
          ).toISOString();
          await supabase.from('technician_payouts').upsert(
            {
              organization_id: ticket.organization_id,
              ticket_id: ticket.id,
              technician_id: techId,
              payment_gateway: gateway,
              gross_amount_usd: breakdown.grossUsd,
              gateway_fee_usd: breakdown.gatewayFeeUsd,
              net_amount_usd: breakdown.netAmountUsd,
              commission_percent: breakdown.commissionPercent,
              payout_amount_usd: breakdown.technicianNetUsd,
              platform_net_usd: breakdown.platformNetUsd,
              status: 'pending',
              available_at: payoutAvailableAtIso,
            },
            { onConflict: 'ticket_id', ignoreDuplicates: true }
          );
        }
      } else if (ticket && !isProduction) {
        const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
        if (stored) {
          stored.status = 'resolved';
          stored.payment_status = 'paid';
          stored.payment_gateway = gateway;
          stored.paid_at = nowIso;
          stored.auto_capture_at = null;
          stored.client_confirmed_at = nowIso;
          stored.client_rating = parsedRating;
          stored.client_feedback = clientFeedback;
          stored.resolution_outcome = 'resolved';
        }
      }

      res.json({
        success: true,
        mode: captureMode,
        actor: authorizedActor,
        ticketCode,
        paymentStatus: 'paid',
        status: 'resolved',
        capturedAt: nowIso,
        clientRating: parsedRating,
        clientFeedback,
        breakdown,
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'No se pudo completar la captura del pago en la pasarela.',
      });
    }
  });

  // --------------------------------------------------------------------------
  // ADR-06: Anulación (Void) sin comisión de pasarela si no se resolvió
  // --------------------------------------------------------------------------
  router.post(
    '/api/payments/void',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      const rawTicketCode = req.body?.ticketCode;
      const ticketCode = isValidTicketCode(rawTicketCode)
        ? rawTicketCode.trim().toUpperCase()
        : '';
      if (!ticketCode) {
        res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
        return;
      }

      const validOutcomes = ['software_unresolved', 'hardware_fault', 'client_absent'] as const;
      const rawOutcome = String(req.body?.resolutionOutcome ?? 'software_unresolved').trim();
      if (!validOutcomes.includes(rawOutcome as (typeof validOutcomes)[number])) {
        res.status(400).json({
          success: false,
          error: 'Motivo de anulación inválido (software_unresolved, hardware_fault o client_absent).',
        });
        return;
      }
      const resolutionOutcome = rawOutcome as (typeof validOutcomes)[number];

      const ticket = await loadPayableTicket(ticketCode);
      const supabaseForVoidOrg = getSupabaseAdmin();
      if (ticket && supabaseForVoidOrg) {
        const operator = (req as OperatorAuthedRequest).operator!;
        const sameOrg = await verifyOperatorBelongsToTicketOrg(
          supabaseForVoidOrg,
          operator,
          ticket.organization_id
        );
        if (!sameOrg) {
          res.status(403).json({
            success: false,
            error: 'No tienes membresía activa en la organización de este ticket.',
          });
          return;
        }
      }
      const nowIso = new Date().toISOString();
      if (ticket?.payment_status === 'paid') {
        res.status(409).json({
          success: false,
          error: 'El pago ya fue capturado; usa el flujo de reembolso controlado en lugar de void.',
        });
        return;
      }
      if (ticket?.payment_status === 'voided') {
        res.json({
          success: true,
          alreadyVoided: true,
          mode: isSandboxPaymentsEnabled() ? 'sandbox' : 'live',
          ticketCode,
          paymentStatus: 'voided',
          status: ticket.status,
          resolutionOutcome: ticket.resolution_outcome ?? resolutionOutcome,
          gatewayFeeUsd: 0,
          voidedAt: nowIso,
        });
        return;
      }

      const rawGateway = String(
        ticket?.payment_gateway ?? req.body?.gateway ?? 'stripe'
      ).toLowerCase();
      const authorizationId =
        String(ticket?.payment_authorization_id ?? req.body?.authorizationId ?? '').trim() ||
        null;

      let voidMode: 'live' | 'sandbox' = 'sandbox';
      const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
      const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
      const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

      try {
        if (
          (rawGateway === 'stripe' || rawGateway === 'google_pay') &&
          stripeKey &&
          !isSandboxPaymentsEnabled() &&
          authorizationId &&
          authorizationId.startsWith('pi_')
        ) {
          const stripe = await createStripeClient(stripeKey);
          const stripeVoidStart = Date.now();
          try {
            await stripe.paymentIntents.cancel(authorizationId);
            trackExternalCall({ provider: 'stripe', ok: true, latencyMs: Date.now() - stripeVoidStart });
          } catch (voidStripeErr) {
            trackExternalCall({ provider: 'stripe', ok: false, latencyMs: Date.now() - stripeVoidStart });
            throw voidStripeErr;
          }
          voidMode = 'live';
        } else if (
          rawGateway === 'paypal' &&
          paypalClientId &&
          paypalClientSecret &&
          !isSandboxPaymentsEnabled() &&
          authorizationId &&
          !authorizationId.startsWith('PAYPAL_SANDBOX_') &&
          !authorizationId.startsWith('auth_demo_')
        ) {
          const paypalVoidStart = Date.now();
          const accessToken = await fetchPayPalAccessToken(paypalClientId, paypalClientSecret);
          const voidRes = await fetch(
            `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/void`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
            }
          );
          trackExternalCall({
            provider: 'paypal',
            ok: voidRes.ok || voidRes.status === 204,
            latencyMs: Date.now() - paypalVoidStart,
          });
          if (!voidRes.ok && voidRes.status !== 204) {
            res.status(402).json({
              success: false,
              error: 'PayPal no confirmó la anulación de la autorización.',
            });
            return;
          }
          voidMode = 'live';
        }

        const supabase = getSupabaseAdmin();
        if (ticket && supabase) {
          const dbVoidStart = Date.now();
          const { error: voidErr } = await supabase
            .from('tickets')
            .update({
              payment_status: 'voided',
              status: 'refunded',
              resolution_outcome: resolutionOutcome,
              auto_capture_at: null,
              resolved_at: nowIso,
            })
            .eq('id', ticket.id);
          trackDbOperation({
            kind: 'write',
            target: 'tickets.payment_void',
            ok: !voidErr,
            latencyMs: Date.now() - dbVoidStart,
          });
          if (voidErr) {
            await supabase
              .from('tickets')
              .update({
                payment_status: 'refunded',
                status: 'resolved',
                resolved_at: nowIso,
              })
              .eq('id', ticket.id);
          }

          await supabase
            .from('technician_payouts')
            .update({ status: 'cancelled' })
            .eq('ticket_id', ticket.id);
        } else if (ticket && !isProduction) {
          const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
          if (stored) {
            stored.payment_status = 'voided';
            stored.status = 'refunded';
            stored.resolution_outcome = resolutionOutcome;
            stored.auto_capture_at = null;
          }
        }

        if (ticket && resolutionOutcome === 'client_absent') {
          await recordClientNoShow({
            ticket,
            actorUserId: null,
            reason:
              typeof req.body?.reason === 'string'
                ? req.body.reason
                : 'Anulación por inasistencia del cliente (client_absent).',
            nowIso,
          });
        }

        res.json({
          success: true,
          mode: voidMode,
          ticketCode,
          paymentStatus: 'voided',
          status: 'refunded',
          resolutionOutcome,
          gatewayFeeUsd: 0,
          voidedAt: nowIso,
        });
      } catch {
        res.status(500).json({
          success: false,
          error: 'No se pudo anular la retención en la pasarela.',
        });
      }
    }
  );

  function signSandboxPayPalWebhook(params: {
    transmissionId: string;
    transmissionTime: string;
    webhookId: string;
    rawBody: Buffer;
  }): string {
    const bodyHash = createHash('sha256').update(params.rawBody).digest('hex');
    const signedPayload = `${params.transmissionId}|${params.transmissionTime}|${params.webhookId}|${bodyHash}`;
    return createHmac('sha256', SANDBOX_PAYPAL_WEBHOOK_SECRET)
      .update(signedPayload, 'utf8')
      .digest('hex');
  }

  router.post('/api/payments/paypal/webhook', async (req, res) => {
    const transmissionId = String(req.headers['paypal-transmission-id'] ?? '').trim();
    const transmissionTime = String(req.headers['paypal-transmission-time'] ?? '').trim();
    const transmissionSig = String(req.headers['paypal-transmission-sig'] ?? '').trim();
    const certUrl = String(req.headers['paypal-cert-url'] ?? '').trim();
    const authAlgo = String(req.headers['paypal-auth-algo'] ?? '').trim();

    if (
      !Buffer.isBuffer(req.body) ||
      !transmissionId ||
      !transmissionTime ||
      !transmissionSig ||
      !certUrl ||
      !authAlgo
    ) {
      res.status(400).json({ received: false, error: 'Cabeceras o cuerpo de webhook de PayPal incompletos.' });
      return;
    }

    const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
    const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);
    const paypalWebhookId = normalizeSecret(process.env.PAYPAL_WEBHOOK_ID);

    let eventJson: Record<string, unknown>;
    try {
      eventJson = JSON.parse(req.body.toString('utf8')) as Record<string, unknown>;
    } catch {
      res.status(400).json({ received: false, error: 'Cuerpo JSON de PayPal inválido.' });
      return;
    }

    const useSandboxVerifier =
      !isProduction &&
      isLocalSandboxOnly() &&
      (!paypalClientId || !paypalClientSecret || !paypalWebhookId);

    if (useSandboxVerifier) {
      if (authAlgo !== 'SHA256-SANDBOX-HMAC') {
        res.status(403).json({ received: false, error: 'Algoritmo de firma PayPal sandbox inválido.' });
        return;
      }
      const expectedSig = signSandboxPayPalWebhook({
        transmissionId,
        transmissionTime,
        webhookId: 'SANDBOX_PAYPAL_WEBHOOK',
        rawBody: req.body,
      });
      if (!safeTokenEquals(transmissionSig, expectedSig)) {
        res.status(403).json({ received: false, error: 'Firma de webhook de PayPal inválida.' });
        return;
      }
    } else {
      if (!paypalClientId || !paypalClientSecret || !paypalWebhookId) {
        res.status(503).json({ received: false, error: 'El webhook de PayPal no está configurado en el servidor.' });
        return;
      }
      try {
        const accessToken = await fetchPayPalAccessToken(paypalClientId, paypalClientSecret);
        const verifyRes = await fetch(
          `${getPayPalBaseUrl()}/v1/notifications/verify-webhook-signature`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              auth_algo: authAlgo,
              cert_url: certUrl,
              transmission_id: transmissionId,
              transmission_sig: transmissionSig,
              transmission_time: transmissionTime,
              webhook_id: paypalWebhookId,
              webhook_event: eventJson,
            }),
          }
        );
        const verifyData = (await verifyRes.json().catch(() => null)) as {
          verification_status?: string;
        } | null;
        if (!verifyRes.ok || verifyData?.verification_status !== 'SUCCESS') {
          res.status(403).json({ received: false, error: 'PayPal rechazó la firma del webhook.' });
          return;
        }
      } catch {
        res.status(502).json({ received: false, error: 'No se pudo verificar la firma del webhook en PayPal.' });
        return;
      }
    }

    try {
      const eventType = String(eventJson.event_type ?? '');
      if (eventType === 'PAYMENT.CAPTURE.COMPLETED') {
        if (isProduction && !hasConfiguredSupabaseServer()) {
          res.status(503).json({ received: false, error: 'No está configurada la persistencia segura de pagos.' });
          return;
        }
        const resource = (eventJson.resource ?? {}) as {
          id?: string;
          status?: string;
          custom_id?: string;
          amount?: { currency_code?: string; value?: string };
          supplementary_data?: { related_ids?: { order_id?: string } };
        };
        if (resource.status !== 'COMPLETED') {
          res.json({ received: true, pending: true });
          return;
        }
        const customParts = String(resource.custom_id ?? '').split('|');
        const ticketCode = customParts[0]?.trim().toUpperCase() ?? '';
        const customTier = customParts[1]?.trim() ?? '';
        if (!isValidTicketCode(ticketCode)) {
          res.status(400).json({ received: false, error: 'El webhook no contiene un ticketCode válido.' });
          return;
        }
        const ticket = await loadPayableTicket(ticketCode);
        if (!ticket || ticket.billing_mode !== 'one_time' || (customTier && customTier !== ticket.service_tier)) {
          res.status(400).json({ received: false, error: 'Ticket inválido o incompatible en webhook PayPal.' });
          return;
        }
        const expectedAmount = getAuthoritativePrice(ticket);
        const currency = resource.amount?.currency_code;
        const paidCents = Math.round(Number(resource.amount?.value ?? 0) * 100);
        if (
          expectedAmount === null ||
          currency !== 'USD' ||
          paidCents !== Math.round(expectedAmount * 100)
        ) {
          res.status(400).json({ received: false, error: 'El importe de PayPal no coincide con el ticket esperado.' });
          return;
        }
        const paymentRef =
          resource.supplementary_data?.related_ids?.order_id?.trim() ||
          resource.id?.trim() ||
          `paypal_cap_${randomBytes(6).toString('hex')}`;
        const updated = await markTicketPaid(ticket, paymentRef, null, {
          provider: useSandboxVerifier ? 'sandbox' : 'paypal',
          amountUsd: expectedAmount,
        });
        if (!updated) {
          res.status(409).json({ received: false, error: 'No se pudo registrar el pago verificado de PayPal.' });
          return;
        }
      }
      res.json({ received: true });
    } catch {
      res.status(500).json({ received: false, error: 'Error interno procesando el webhook de PayPal.' });
    }
  });

  router.post('/api/payments/sandbox/dispatch-webhook', async (req, res) => {
    if (isProduction || !isLocalSandboxOnly()) {
      res.status(403).json({ success: false, error: 'El simulador de webhooks solo está habilitado en sandbox local.' });
      return;
    }
    const rawTicketCode = req.body?.ticketCode;
    const ticketCode = isValidTicketCode(rawTicketCode) ? rawTicketCode.trim().toUpperCase() : '';
    const gateway = req.body?.gateway === 'paypal' ? 'paypal' : 'stripe';
    if (!ticketCode) {
      res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
      return;
    }
    const ticket = await loadPayableTicket(ticketCode);
    if (!ticket) {
      res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
      return;
    }
    if (!safeTokenEquals(extractRoomToken(req), ticket.client_session_token)) {
      res.status(403).json({ success: false, error: 'Token de sala inválido para simular webhook.' });
      return;
    }
    const expectedAmount = getAuthoritativePrice(ticket);
    if (expectedAmount === null) {
      res.status(400).json({ success: false, error: 'Plan o importe inválido para simular webhook.' });
      return;
    }

    if (req.body?.action === 'authorize') {
      const authGateway =
        req.body?.gateway === 'paypal'
          ? 'paypal'
          : req.body?.gateway === 'google_pay'
          ? 'google_pay'
          : 'stripe';
      const authId = `${authGateway}_auth_sandbox_${randomBytes(4).toString('hex')}`;
      const authorizedAt =
        typeof req.body?.authorizedAt === 'string' && req.body.authorizedAt.trim()
          ? req.body.authorizedAt.trim()
          : new Date().toISOString();
      const authorizationExpiresAt =
        typeof req.body?.authorizationExpiresAt === 'string' && req.body.authorizationExpiresAt.trim()
          ? req.body.authorizationExpiresAt.trim()
          : null;
      await markTicketAuthorized(ticket, authId, authGateway, `ref_${authId}`, {
        authorizedAt,
        authorizationExpiresAt,
      });
      if (req.body?.markPendingConfirmation !== true) {
        await notifyCompatibleTechnicians(ticket, 'initial', deps).catch((err) =>
          console.error('[dispatch] initial notify warning:', err)
        );
      }
      if (req.body?.markPendingConfirmation === true) {
        const stored = sandboxTickets.get(ticket.ticket_code.toUpperCase());
        if (stored) {
          stored.status = 'pending_client_confirmation';
          stored.auto_capture_at =
            typeof req.body?.autoCaptureAt === 'string' && req.body.autoCaptureAt.trim()
              ? req.body.autoCaptureAt.trim()
              : new Date(Date.now() + 48 * 3600 * 1000).toISOString();
        }
      }
      res.json({
        success: true,
        gateway: authGateway,
        paymentStatus: 'authorized',
        authorizationId: authId,
      });
      return;
    }

    const activePort = req.socket.localPort || PORT;
    if (gateway === 'paypal') {
      const orderId =
        typeof req.body?.orderId === 'string' && req.body.orderId.trim()
          ? req.body.orderId.trim()
          : `PAYPAL_SANDBOX_${ticketCode}_${randomBytes(4).toString('hex').toUpperCase()}`;
      const payloadBuffer = Buffer.from(
        JSON.stringify({
          id: `WH-${randomUUID()}`,
          event_type: 'PAYMENT.CAPTURE.COMPLETED',
          resource: {
            id: `CAP-${randomBytes(6).toString('hex').toUpperCase()}`,
            status: 'COMPLETED',
            custom_id: `${ticketCode}|${ticket.service_tier}`,
            amount: { currency_code: 'USD', value: expectedAmount.toFixed(2) },
            supplementary_data: { related_ids: { order_id: orderId } },
          },
        }),
        'utf8'
      );
      const transmissionId = randomUUID();
      const transmissionTime = new Date().toISOString();
      const sig = signSandboxPayPalWebhook({
        transmissionId,
        transmissionTime,
        webhookId: 'SANDBOX_PAYPAL_WEBHOOK',
        rawBody: payloadBuffer,
      });
      const whRes = await fetch(`http://127.0.0.1:${activePort}/api/payments/paypal/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'paypal-transmission-id': transmissionId,
          'paypal-transmission-time': transmissionTime,
          'paypal-transmission-sig': sig,
          'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/sandbox',
          'paypal-auth-algo': 'SHA256-SANDBOX-HMAC',
        },
        body: payloadBuffer,
      });
      if (!whRes.ok) {
        res.status(whRes.status).json({ success: false, error: 'El webhook sandbox de PayPal rechazó la carga.' });
        return;
      }
      res.json({ success: true, gateway: 'paypal', verifiedViaWebhook: true });
      return;
    }

    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim()
        : `cs_sandbox_${randomBytes(6).toString('hex')}`;
    const isMonthly = ticket.billing_mode === 'pyme_monthly';
    const eventPayload = JSON.stringify({
      id: `evt_sandbox_${randomBytes(6).toString('hex')}`,
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: sessionId,
          object: 'checkout.session',
          status: 'complete',
          payment_status: 'paid',
          currency: 'usd',
          amount_total: Math.round(expectedAmount * 100),
          mode: isMonthly ? 'subscription' : 'payment',
          subscription: isMonthly ? `sub_sandbox_${randomBytes(5).toString('hex')}` : null,
          metadata: {
            ticketCode,
            serviceTier: ticket.service_tier,
            billingMode: ticket.billing_mode,
          },
        },
      },
    });
    const stripe = await createStripeClient(
      normalizeSecret(process.env.STRIPE_SECRET_KEY) ?? 'sk_test_sandbox_local'
    );
    const webhookSecret =
      normalizeSecret(process.env.STRIPE_WEBHOOK_SECRET) ?? SANDBOX_STRIPE_WEBHOOK_SECRET;
    const stripeSignature = stripe.webhooks.generateTestHeaderString({
      payload: eventPayload,
      secret: webhookSecret,
    });
    const whRes = await fetch(`http://127.0.0.1:${activePort}/api/payments/stripe/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': stripeSignature,
      },
      body: eventPayload,
    });
    if (!whRes.ok) {
      res.status(whRes.status).json({ success: false, error: 'El webhook sandbox de Stripe rechazó la carga.' });
      return;
    }
    res.json({ success: true, gateway: 'stripe', verifiedViaWebhook: true });
  });

  // Fase 7 + ADR-12: Barrido automático de autocaptura 48h y liberación de payouts (Cloud Scheduler OIDC)
  const requireSchedulerOidc = buildRequireSchedulerOidc(deps);
  router.post(
    '/api/internal/auto-capture-sweep',
    createRateLimiter(20, 60_000),
    requireSchedulerOidc,
    async (req, res) => {
      try {
        const nowMs =
          !isProduction &&
          typeof req.body?.nowMs === 'number' &&
          Number.isFinite(req.body.nowMs)
            ? req.body.nowMs
            : undefined;
        const headerJob = req.headers['x-cloudscheduler-jobname'];
        const headerTime = req.headers['x-cloudscheduler-scheduletime'];
        const idempotencyKey =
          typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
            ? req.body.idempotencyKey.trim()
            : typeof headerJob === 'string' && typeof headerTime === 'string'
              ? `${headerJob}:${headerTime}`
              : undefined;

        const summary = await runAutoCaptureSweep({
          deps,
          nowMs,
          idempotencyKey,
        });
        res.json({ ok: true, ...summary });
      } catch {
        res.status(500).json({
          ok: false,
          error: 'Error ejecutando barrido de autocaptura 48h.',
        });
      }
    }
  );

  return router;
}
