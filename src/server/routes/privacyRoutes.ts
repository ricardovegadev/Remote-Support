import express from 'express';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { isGmailConfigured, sendPrivacyOtpEmail } from '../gmailService.ts';
import {
  extractRoomToken,
  getSupabaseAdmin,
  isProduction,
  isValidTicketCode,
  PUBLIC_ORGANIZATION_ID,
  safeTokenEquals,
} from '../core/config.ts';
import { createRateLimiter } from '../core/rateLimit.ts';
import {
  loadPayableTicket,
  sandboxAuditLogs,
  sandboxMessages,
  sandboxTickets,
  type PayableTicket,
} from '../services/ticketService.ts';

type PrivacyOtpAction = 'export' | 'erase';

interface PrivacyOtpChallenge {
  challengeId: string;
  action: PrivacyOtpAction;
  targetKey: string;
  email: string;
  salt: string;
  otpHash: string;
  expiresAt: number;
  attemptsLeft: number;
  used: boolean;
}

const PRIVACY_OTP_TTL_MS = 10 * 60_000;

function hashOtpCode(salt: string, code: string): string {
  return createHash('sha256').update(`${salt}:${code.trim()}`, 'utf8').digest('hex');
}

function maskEmailAddress(email: string): string {
  const [localPart = '', domain = ''] = email.split('@');
  if (!localPart || !domain) return '***';
  const visible = localPart.slice(0, Math.min(2, localPart.length));
  return `${visible}***@${domain}`;
}

export function createPrivacyRouter(): express.Router {
  const router = express.Router();
  const privacyOtpChallenges = new Map<string, PrivacyOtpChallenge>();

  async function resolvePrivacySubject(
    req: express.Request
  ): Promise<
    | { ok: true; ticket: PayableTicket | null; email: string; clientName: string; targetKey: string }
    | { ok: false; status: number; error: string }
  > {
    const rawTicketCode = typeof req.body?.ticketCode === 'string' ? req.body.ticketCode.trim() : '';
    const roomToken = extractRoomToken(req);
    const supabase = getSupabaseAdmin();

    if (rawTicketCode) {
      if (!isValidTicketCode(rawTicketCode)) {
        return { ok: false, status: 400, error: 'Código de ticket inválido.' };
      }
      if (isProduction && !supabase) {
        return { ok: false, status: 503, error: 'Servicio de privacidad no configurado en producción.' };
      }
      const ticket = await loadPayableTicket(rawTicketCode);
      if (!ticket || !roomToken || !safeTokenEquals(roomToken, ticket.client_session_token)) {
        return { ok: false, status: 403, error: 'Acceso denegado: token de sala inválido para operar sobre privacidad.' };
      }
      if (!ticket.client_email || ticket.client_email.endsWith('@anonimizado.invalid')) {
        return { ok: false, status: 409, error: 'Los datos de este ticket ya fueron anonimizados.' };
      }
      return {
        ok: true,
        ticket,
        email: ticket.client_email.toLowerCase(),
        clientName: ticket.client_name,
        targetKey: `ticket:${ticket.ticket_code.toUpperCase()}`,
      };
    }

    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';

    if (supabase) {
      if (!bearerToken) {
        return { ok: false, status: 401, error: 'Se requiere iniciar sesión para solicitar verificación de privacidad.' };
      }
      const { data: userData, error: userErr } = await supabase.auth.getUser(bearerToken);
      const user = userData?.user;
      if (userErr || !user?.email) {
        return { ok: false, status: 401, error: 'Sesión inválida o expirada.' };
      }
      return {
        ok: true,
        ticket: null,
        email: user.email.toLowerCase(),
        clientName: String(user.user_metadata?.full_name ?? 'Usuario'),
        targetKey: `account:${user.email.toLowerCase()}`,
      };
    }

    if (isProduction) {
      return { ok: false, status: 503, error: 'Servicio de privacidad no configurado en producción.' };
    }

    const bodyEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bodyEmail)) {
      return { ok: false, status: 400, error: 'Se requiere un ticket con token válido o un correo de cuenta válido.' };
    }
    return {
      ok: true,
      ticket: null,
      email: bodyEmail,
      clientName: typeof req.body?.fullName === 'string' && req.body.fullName.trim() ? req.body.fullName.trim() : 'Cliente',
      targetKey: `account:${bodyEmail}`,
    };
  }

  function verifyAndConsumePrivacyOtp(params: {
    challengeId: string;
    otpCode: string;
    expectedAction: PrivacyOtpAction;
    expectedTargetKey: string;
  }): { ok: true } | { ok: false; status: number; error: string } {
    const challenge = privacyOtpChallenges.get(params.challengeId.trim());
    if (!challenge || challenge.used) {
      return { ok: false, status: 403, error: 'Código OTP inválido o ya utilizado. Solicita uno nuevo.' };
    }
    if (Date.now() > challenge.expiresAt) {
      privacyOtpChallenges.delete(challenge.challengeId);
      return { ok: false, status: 403, error: 'El código OTP ha expirado. Solicita uno nuevo.' };
    }
    if (
      challenge.action !== params.expectedAction ||
      challenge.targetKey !== params.expectedTargetKey
    ) {
      return { ok: false, status: 403, error: 'El desafío OTP no corresponde a esta solicitud.' };
    }
    if (challenge.attemptsLeft <= 0) {
      privacyOtpChallenges.delete(challenge.challengeId);
      return { ok: false, status: 403, error: 'Demasiados intentos fallidos. Solicita un nuevo código OTP.' };
    }
    const cleanOtp = params.otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      challenge.attemptsLeft -= 1;
      return { ok: false, status: 403, error: 'Ingresa el código numérico de 6 dígitos.' };
    }
    const providedHash = hashOtpCode(challenge.salt, cleanOtp);
    if (!safeTokenEquals(providedHash, challenge.otpHash)) {
      challenge.attemptsLeft -= 1;
      return { ok: false, status: 403, error: 'Código OTP incorrecto.' };
    }
    challenge.used = true;
    privacyOtpChallenges.delete(challenge.challengeId);
    return { ok: true };
  }

  router.post('/api/privacy/otp/request', createRateLimiter(6, 10 * 60_000), async (req, res) => {
    try {
      const action: PrivacyOtpAction | null =
        req.body?.action === 'export'
          ? 'export'
          : req.body?.action === 'erase'
          ? 'erase'
          : null;
      if (!action) {
        res.status(400).json({ success: false, error: 'Acción de privacidad inválida.' });
        return;
      }

      const subject = await resolvePrivacySubject(req);
      if (!subject.ok) {
        res.status(subject.status).json({ success: false, error: subject.error });
        return;
      }

      const smtpReady = isGmailConfigured();
      if (isProduction && !smtpReady) {
        res.status(503).json({
          success: false,
          error: 'El envío de códigos OTP por correo no está configurado en producción.',
        });
        return;
      }

      const otpCode = String(randomInt(100_000, 1_000_000));
      const salt = randomBytes(16).toString('hex');
      const challengeId = randomUUID();
      const expiresAt = Date.now() + PRIVACY_OTP_TTL_MS;

      const emailRes = await sendPrivacyOtpEmail({
        to: subject.email,
        clientName: subject.clientName,
        ticketCode: subject.ticket?.ticket_code ?? null,
        otpCode,
        actionLabel:
          action === 'export'
            ? 'Descargar copia de tus datos personales (JSON)'
            : 'Eliminar y anonimizar tus datos personales',
        expiresMinutes: 10,
      });

      if (isProduction && emailRes.status !== 'sent') {
        res.status(502).json({
          success: false,
          error: 'No se pudo enviar el código de verificación al correo registrado.',
        });
        return;
      }

      privacyOtpChallenges.set(challengeId, {
        challengeId,
        action,
        targetKey: subject.targetKey,
        email: subject.email,
        salt,
        otpHash: hashOtpCode(salt, otpCode),
        expiresAt,
        attemptsLeft: 5,
        used: false,
      });

      if (privacyOtpChallenges.size > 2000) {
        const now = Date.now();
        for (const [id, ch] of privacyOtpChallenges) {
          if (ch.used || now > ch.expiresAt) privacyOtpChallenges.delete(id);
        }
      }

      res.json({
        success: true,
        challengeId,
        maskedEmail: maskEmailAddress(subject.email),
        expiresAt: new Date(expiresAt).toISOString(),
        emailDeliveryStatus: emailRes.status,
        ...(!isProduction && emailRes.status === 'simulated'
          ? { devOtpPreview: otpCode }
          : {}),
      });
    } catch {
      res.status(500).json({ success: false, error: 'Error generando el código de verificación.' });
    }
  });

  router.post('/api/privacy/export', createRateLimiter(10, 10 * 60_000), async (req, res) => {
    try {
      const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
      const otpCode = typeof req.body?.otpCode === 'string' ? req.body.otpCode : '';
      if (!challengeId || !otpCode) {
        res.status(400).json({ success: false, error: 'Se requiere verificación OTP vigente para exportar datos.' });
        return;
      }

      const subject = await resolvePrivacySubject(req);
      if (!subject.ok) {
        res.status(subject.status).json({ success: false, error: subject.error });
        return;
      }

      const otpCheck = verifyAndConsumePrivacyOtp({
        challengeId,
        otpCode,
        expectedAction: 'export',
        expectedTargetKey: subject.targetKey,
      });
      if (!otpCheck.ok) {
        res.status(otpCheck.status).json({ success: false, error: otpCheck.error });
        return;
      }

      const sanitizeTicketForExport = (t: PayableTicket | Record<string, unknown>) => {
        const {
          client_session_token: _secret,
          payment_reference: _payRef,
          stripe_subscription_id: _subId,
          ...safe
        } = t as PayableTicket & Record<string, unknown>;
        return safe;
      };

      const supabase = getSupabaseAdmin();
      if (subject.ticket) {
        let ticketMessages: unknown[] = [];
        let ticketAuditLogs: unknown[] = [];
        if (supabase) {
          const [msgRes, auditRes] = await Promise.all([
            supabase
              .from('ticket_messages')
              .select('id, sender_role, message, created_at')
              .eq('ticket_id', subject.ticket.id)
              .order('created_at', { ascending: true }),
            supabase
              .from('audit_logs')
              .select('id, actor_type, actor_label, action, target_ref, created_at')
              .eq('target_ref', subject.ticket.ticket_code)
              .order('created_at', { ascending: false }),
          ]);
          ticketMessages = msgRes.data ?? [];
          ticketAuditLogs = auditRes.data ?? [];
        } else {
          ticketMessages = sandboxMessages.get(subject.ticket.id) ?? [];
          ticketAuditLogs = sandboxAuditLogs.filter(
            (a) => a.target_ref === subject.ticket?.ticket_code
          );
        }

        res.json({
          success: true,
          exportPayload: {
            exported_at: new Date().toISOString(),
            controller: 'Remote Support 365',
            contact_privacy: 'privacidad@remotesupport365.com',
            verification_method: 'email_otp',
            ticket: sanitizeTicketForExport(subject.ticket),
            messages: ticketMessages,
            audit_logs: ticketAuditLogs,
          },
        });
        return;
      }

      let userTickets: unknown[] = [];
      if (supabase) {
        const { data } = await supabase
          .from('tickets')
          .select('*')
          .eq('client_email', subject.email)
          .order('created_at', { ascending: false });
        userTickets = (data ?? []).map((row) =>
          sanitizeTicketForExport(row as Record<string, unknown>)
        );
      } else {
        userTickets = Array.from(sandboxTickets.values())
          .filter((t) => t.client_email.toLowerCase() === subject.email)
          .map((t) => sanitizeTicketForExport(t));
      }

      res.json({
        success: true,
        exportPayload: {
          exported_at: new Date().toISOString(),
          controller: 'Remote Support 365',
          contact_privacy: 'privacidad@remotesupport365.com',
          verification_method: 'email_otp',
          account_email: subject.email,
          tickets: userTickets,
        },
      });
    } catch {
      res.status(500).json({ success: false, error: 'Error exportando los datos verificados.' });
    }
  });

  router.post('/api/privacy/erase', createRateLimiter(6, 10 * 60_000), async (req, res) => {
    try {
      const challengeId = typeof req.body?.challengeId === 'string' ? req.body.challengeId : '';
      const otpCode = typeof req.body?.otpCode === 'string' ? req.body.otpCode : '';
      const subject = await resolvePrivacySubject(req);
      if (!subject.ok) {
        res.status(subject.status).json({ success: false, error: subject.error });
        return;
      }

      const otpCheck = verifyAndConsumePrivacyOtp({
        challengeId,
        otpCode,
        expectedAction: 'erase',
        expectedTargetKey: subject.targetKey,
      });
      if (!otpCheck.ok) {
        res.status(otpCheck.status).json({ success: false, error: otpCheck.error });
        return;
      }

      const nowIso = new Date().toISOString();
      const anonPatch = {
        client_name: 'Usuario Anonimizado',
        client_email: 'eliminado@anonimizado.invalid',
        client_birth_date: null,
        rustdesk_id: null,
        marketing_opt_in: false,
        anonymized_at: nowIso,
      };
      const supabase = getSupabaseAdmin();

      if (subject.ticket) {
        if (supabase) {
          const { error: updateErr } = await supabase
            .from('tickets')
            .update(anonPatch)
            .eq('id', subject.ticket.id);
          if (updateErr) {
            res.status(500).json({ success: false, error: 'No se pudieron anonimizar los datos del ticket.' });
            return;
          }
          await supabase.from('audit_logs').insert({
            organization_id: subject.ticket.organization_id,
            actor_type: 'client',
            actor_label: 'Titular de Datos (OTP Verificado)',
            action: 'Eliminación y anonimización de datos personales verificada por OTP al correo',
            target_ref: subject.ticket.ticket_code,
          });
        } else {
          Object.assign(subject.ticket, anonPatch);
          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: subject.ticket.organization_id,
            actor_type: 'client',
            actor_label: 'Titular de Datos (OTP Verificado)',
            action: 'Eliminación y anonimización de datos personales verificada por OTP al correo',
            target_ref: subject.ticket.ticket_code,
            created_at: nowIso,
          });
        }
        res.json({ success: true, anonymizedAt: nowIso });
        return;
      }

      if (supabase) {
        await supabase
          .from('tickets')
          .update(anonPatch)
          .eq('client_email', subject.email);
        await supabase.from('audit_logs').insert({
          organization_id: PUBLIC_ORGANIZATION_ID,
          actor_type: 'client',
          actor_label: 'Titular de Datos (OTP Verificado)',
          action: 'Solicitó eliminación y anonimización de cuenta verificada por OTP',
          target_ref: maskEmailAddress(subject.email),
        });
      } else {
        for (const t of sandboxTickets.values()) {
          if (t.client_email.toLowerCase() === subject.email) {
            Object.assign(t, anonPatch);
          }
        }
      }
      res.json({ success: true, anonymizedAt: nowIso });
    } catch {
      res.status(500).json({ success: false, error: 'Error anonimizando los datos personales.' });
    }
  });

  return router;
}
