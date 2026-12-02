import express from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import {
  ACTIVE_STANDBY_SECONDS,
  ENABLE_AUTO_RECOVERY_EMAIL,
  RECOVERY_WINDOW_HOURS,
} from '../../config/features.ts';
import {
  isGmailConfigured,
  sendClientTicketCreatedEmail,
} from '../gmailService.ts';
import {
  buildSessionRecoveryEmailPayload,
  isResendConfigured,
  sendTransactionalEmail,
} from '../transactionalEmailService.ts';
import {
  applyClientPriceAdjustmentDecision,
  buildConnectionPausePatch,
  buildHardwareFaultClosure,
  canOperatorReadTicketPii,
  canReassignOrEscalateTicket,
  createPriceAdjustmentProposal,
  evaluateClosureEvidence,
  normalizeCsatSubmission,
  projectUnassignedPoolTicket,
  validateHandoverNotes,
} from '../../utils/ticketLogic.ts';
import {
  buildDiagnosticSnapshot,
  buildPartialClosurePatch,
  buildRecoveryRoomUrl,
  buildStandbyTransitionPatch,
  CLIENT_HEARTBEAT_STALE_MS,
  evaluateHeartbeatRecovery,
  evaluateRecoveryEmailTransition,
  evaluateRecoveryResume,
  isClosedTicketStatus,
  isRecoveryWindowExpired,
  isStandbyExpired,
  PRIORITY_RETURN_WINDOW_SECONDS,
} from '../../utils/reconnectionLogic.ts';
import type {
  DiagnosticSnapshot,
  OperatingSystem,
  PriceAdjustmentProposal,
  ServiceTier,
} from '../../types/support.ts';
import {
  createPublicTicketCode,
  extractRoomToken,
  getClosureMinPresenceMinutes,
  getSupabaseAdmin,
  hasConfiguredSupabaseServer,
  HOST,
  isAdultBirthDate,
  isProduction,
  isSandboxPaymentsEnabled,
  isValidTicketCode,
  isValidUuid,
  PORT,
  PUBLIC_CATEGORIES,
  PUBLIC_OPERATING_SYSTEMS,
  PUBLIC_ORGANIZATION_ID,
  PUBLIC_SERVICE_TIERS,
  safeTokenEquals,
  type OperatorAuthedRequest,
  type ServerAppDeps,
  type ServerOperatorRole,
} from '../core/config.ts';
import {
  resolveOperatorFromRequest,
  verifyOperatorBelongsToTicketOrg,
} from '../core/auth.ts';
import { createRateLimiter } from '../core/rateLimit.ts';
import { normalizeCategoryForOs } from '../services/geminiService.ts';
import {
  clientHeartbeatRegistry,
  findSandboxTicketById,
  loadPayableTicket,
  sandboxAuditLogs,
  sandboxMessages,
  sandboxTickets,
  type PayableTicket,
} from '../services/ticketService.ts';
import { buildRequireSchedulerOidc } from '../core/schedulerAuth.ts';
import {
  getClientNoShowSummary,
  recordClientNoShow,
  recordTicketHeartbeatTimestamps,
} from '../services/closureNoShowService.ts';
import { runDispatchSweep } from '../services/dispatchService.ts';

export interface TicketRouterDeps {
  deps: ServerAppDeps;
  requireOperatorAuth: express.RequestHandler;
  requireAdminOrOwnerRole: express.RequestHandler;
  normalizeSecret: (raw: string | undefined) => string | null;
  createStripeClient: (apiKey: string) => Promise<Stripe>;
  getPayPalBaseUrl: () => string;
  fetchPayPalAccessToken: (clientId: string, clientSecret: string) => Promise<string>;
  getPublicBaseUrl: () => string | null;
}

export function createTicketRouter({
  deps,
  requireOperatorAuth,
  requireAdminOrOwnerRole,
  normalizeSecret,
  createStripeClient,
  getPayPalBaseUrl,
  fetchPayPalAccessToken,
  getPublicBaseUrl,
}: TicketRouterDeps): {
  router: express.Router;
  runReconnectionSweep: (nowIsoInput?: string) => Promise<{
    standbyTriggered: number;
    recoveryEmailsSent: number;
    partialClosures: number;
  }>;
} {
  const router = express.Router();
  // P0: Unified Client resolution confirmation (Sí / No), 1-5★ CSAT & guarantee dispute
  router.post(
    '/api/tickets/:id/csat',
    createRateLimiter(20, 60_000),
    async (req, res) => {
      try {
        const ticketId = String(req.params.id ?? '').trim();
        if (!isValidUuid(ticketId)) {
          res.status(400).json({ success: false, error: 'ID de ticket inválido.' });
          return;
        }
        const roomToken = extractRoomToken(req);
        const normalized = normalizeCsatSubmission(
          (req.body ?? {}) as Record<string, unknown>
        );
        if (!normalized.ok) {
          res.status(400).json({
            success: false,
            error: normalized.error,
          });
          return;
        }

        const {
          resolved: isResolved,
          client_rating: rating,
          client_feedback: feedback,
          dispute_reason: disputeReason,
        } = normalized.value;
        const nowIso = new Date().toISOString();

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          if (isProduction) {
            res.status(503).json({ success: false, error: 'Persistencia CSAT no configurada.' });
            return;
          }
          const sandboxRow = findSandboxTicketById(ticketId);
          if (!sandboxRow) {
            res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
            return;
          }
          if (
            !roomToken ||
            !sandboxRow.client_session_token ||
            !safeTokenEquals(roomToken, sandboxRow.client_session_token)
          ) {
            res.status(403).json({ success: false, error: 'Token de sala inválido.' });
            return;
          }
          sandboxRow.client_rating = rating;
          sandboxRow.client_feedback = isResolved ? feedback : null;
          sandboxRow.client_confirmed_at = isResolved ? nowIso : null;
          sandboxRow.dispute_reason = isResolved ? null : disputeReason;
          sandboxRow.disputed_at = isResolved ? null : nowIso;
          res.json({
            success: true,
            mode: 'sandbox',
            resolved: isResolved,
            rating,
            client_rating: rating,
            client_feedback: isResolved ? feedback : null,
            disputed: !isResolved,
            dispute_reason: isResolved ? null : disputeReason,
          });
          return;
        }

        const { data: ticketRow, error: fetchErr } = await supabase
          .from('tickets')
          .select('id, organization_id, ticket_code, status, client_session_token')
          .eq('id', ticketId)
          .maybeSingle();

        if (fetchErr || !ticketRow) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }
        if (
          !roomToken ||
          !ticketRow.client_session_token ||
          !safeTokenEquals(roomToken, String(ticketRow.client_session_token))
        ) {
          res.status(403).json({ success: false, error: 'Token de sala inválido.' });
          return;
        }

        const { error: updateErr } = await supabase
          .from('tickets')
          .update({
            client_rating: rating,
            client_feedback: isResolved ? feedback : null,
            client_confirmed_at: isResolved ? nowIso : null,
            dispute_reason: isResolved ? null : disputeReason,
            disputed_at: isResolved ? null : nowIso,
          })
          .eq('id', ticketId);

        if (updateErr) {
          res.status(500).json({ success: false, error: 'No se pudo guardar la evaluación.' });
          return;
        }

        const { error: auditErr } = await supabase.from('audit_logs').insert({
          organization_id: ticketRow.organization_id,
          actor_type: 'client',
          actor_label: 'Cliente',
          action: isResolved
            ? `Confirmó resolución de ${ticketRow.ticket_code} con calificación ${rating}/5★`
            : `Reportó incidente no resuelto / garantía en ${ticketRow.ticket_code}`,
          target_ref: String(ticketRow.ticket_code),
        });
        if (auditErr) {
          console.error('[csat] audit_logs insert error:', auditErr.message);
        }

        res.json({
          success: true,
          resolved: isResolved,
          rating,
          client_rating: rating,
          client_feedback: isResolved ? feedback : null,
          disputed: !isResolved,
          dispute_reason: isResolved ? null : disputeReason,
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error procesando evaluación de cierre.' });
      }
    }
  );

  // P1: Ticket reassignment & escalation with mandatory handover notes (owner/admin/supervisor/assigned tech)
  // Regla de caja: nunca modifica payment_status ni genera cobros o payouts duplicados.
  router.post(
    '/api/admin/tickets/:id/reassign',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const ticketId = String(req.params.id ?? '').trim();
        if (!isValidUuid(ticketId)) {
          res.status(400).json({ success: false, error: 'ID de ticket inválido.' });
          return;
        }

        const notesCheck = validateHandoverNotes(req.body?.handoverNotes);
        if (!notesCheck.ok) {
          res.status(400).json({ success: false, error: notesCheck.error });
          return;
        }
        const handoverNotes = notesCheck.value;

        const nextTechRaw = req.body?.nextTechId;
        const nextTechId =
          typeof nextTechRaw === 'string' && nextTechRaw.trim()
            ? nextTechRaw.trim()
            : null;
        if (nextTechId && !isValidUuid(nextTechId)) {
          res.status(400).json({
            success: false,
            error: 'El especialista destino seleccionado no es válido.',
          });
          return;
        }

        const operator = (req as OperatorAuthedRequest).operator;
        const operatorRole = operator?.role ?? 'technician';
        const operatorUserId = operator?.userId ?? null;
        const nowIso = new Date().toISOString();

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          if (isProduction) {
            res.status(503).json({ success: false, error: 'Base de datos no configurada.' });
            return;
          }
          const sandboxRow = findSandboxTicketById(ticketId);
          if (!sandboxRow) {
            res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
            return;
          }
          if (sandboxRow.status === 'resolved' || sandboxRow.status === 'refunded') {
            res.status(409).json({
              success: false,
              error: 'No se puede reasignar un ticket cerrado o reembolsado.',
            });
            return;
          }
          const sandboxEffectiveStatus =
            sandboxRow.status === 'waiting_payment' ? 'ready_to_connect' : sandboxRow.status;
          if (
            !canReassignOrEscalateTicket(
              {
                status: sandboxEffectiveStatus,
                assigned_technician_id: sandboxRow.assigned_technician_id,
                assigned_to: sandboxRow.assigned_to,
              },
              operatorRole,
              operatorUserId
            )
          ) {
            res.status(403).json({
              success: false,
              error: 'Solo owner, admin, supervisor o el especialista asignado pueden reasignar este ticket.',
            });
            return;
          }
          if (
            nextTechId &&
            (nextTechId === sandboxRow.assigned_technician_id ||
              nextTechId === sandboxRow.assigned_to)
          ) {
            res.status(400).json({
              success: false,
              error: 'Selecciona un especialista distinto al asignado actualmente.',
            });
            return;
          }

          const previousAssignee = sandboxRow.assigned_technician_name || 'Cola prioritaria';
          const nextTechName =
            nextTechId
              ? (typeof req.body?.nextTechName === 'string' && req.body.nextTechName.trim()
                  ? req.body.nextTechName.trim().slice(0, 120)
                  : 'Especialista Asignado')
              : null;
          const nextTechSpecialty =
            nextTechId
              ? (typeof req.body?.nextTechSpecialty === 'string' && req.body.nextTechSpecialty.trim()
                  ? req.body.nextTechSpecialty.trim().slice(0, 160)
                  : 'Especialista Verificado')
              : null;
          const nextStatus: PayableTicket['status'] = nextTechId
            ? 'in_progress'
            : 'ready_to_connect';

          sandboxRow.assigned_to = nextTechId;
          sandboxRow.assigned_technician_id = nextTechId;
          sandboxRow.assigned_technician_name = nextTechName;
          sandboxRow.assigned_technician_specialty = nextTechSpecialty;
          sandboxRow.status = nextStatus;

          const handoverMessage = {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system' as const,
            message: nextTechId
              ? `Relevo / Escalamiento técnico (${previousAssignee} → ${nextTechName}): ${handoverNotes}`
              : `Devuelto a cola prioritaria (desde ${previousAssignee}): ${handoverNotes}`,
            created_at: nowIso,
          };
          const existingMsgs = sandboxMessages.get(ticketId) ?? [];
          existingMsgs.push(handoverMessage);
          sandboxMessages.set(ticketId, existingMsgs);

          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: sandboxRow.organization_id,
            actor_type: 'technician',
            actor_label: operatorRole,
            action: nextTechId
              ? `Reasignó ${sandboxRow.ticket_code} a ${nextTechName} (sin doble cobro)`
              : `Devolvió ${sandboxRow.ticket_code} a cola prioritaria (sin doble cobro)`,
            target_ref: sandboxRow.ticket_code,
            created_at: nowIso,
          });

          res.json({
            success: true,
            mode: 'sandbox',
            ticketId,
            nextTechId,
            nextTechName,
            nextTechSpecialty,
            status: nextStatus,
            handoverMessage,
          });
          return;
        }

        const { data: ticketRow, error: ticketErr } = await supabase
          .from('tickets')
          .select(
            'id, organization_id, ticket_code, status, payment_status, assigned_to, assigned_technician_id, assigned_technician_name'
          )
          .eq('id', ticketId)
          .maybeSingle();

        if (ticketErr || !ticketRow) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }

        if (ticketRow.status === 'resolved' || ticketRow.status === 'refunded') {
          res.status(409).json({
            success: false,
            error: 'No se puede reasignar un ticket cerrado o reembolsado.',
          });
          return;
        }

        if (
          !canReassignOrEscalateTicket(
            {
              status: String(ticketRow.status),
              assigned_technician_id: ticketRow.assigned_technician_id
                ? String(ticketRow.assigned_technician_id)
                : null,
              assigned_to: ticketRow.assigned_to ? String(ticketRow.assigned_to) : null,
            },
            operatorRole,
            operatorUserId
          )
        ) {
          res.status(403).json({
            success: false,
            error:
              'Solo owner, admin, supervisor o el especialista asignado pueden reasignar o escalar este ticket.',
          });
          return;
        }

        // Verify caller belongs to the ticket's organization (or global admin profile)
        if (operatorUserId) {
          const { data: callerMembership } = await supabase
            .from('organization_members')
            .select('id, role, status')
            .eq('organization_id', ticketRow.organization_id)
            .eq('user_id', operatorUserId)
            .eq('status', 'active')
            .maybeSingle();

          if (!callerMembership && operatorRole !== 'owner') {
            res.status(403).json({
              success: false,
              error: 'No tienes membresía activa en la organización de este ticket.',
            });
            return;
          }
        }

        if (
          nextTechId &&
          (nextTechId === ticketRow.assigned_technician_id ||
            nextTechId === ticketRow.assigned_to)
        ) {
          res.status(400).json({
            success: false,
            error: 'Selecciona un especialista distinto al asignado actualmente.',
          });
          return;
        }

        let nextTechName: string | null = null;
        let nextTechSpecialty: string | null = null;
        if (nextTechId) {
          const { data: targetMember, error: targetMemberErr } = await supabase
            .from('organization_members')
            .select('id, user_id, full_name, role, status')
            .eq('organization_id', ticketRow.organization_id)
            .eq('user_id', nextTechId)
            .eq('status', 'active')
            .in('role', ['owner', 'admin', 'supervisor', 'technician'])
            .maybeSingle();

          if (targetMemberErr || !targetMember) {
            res.status(409).json({
              success: false,
              error: 'El especialista destino no está activo en esta organización.',
            });
            return;
          }

          const { data: techProfile } = await supabase
            .from('technician_profiles')
            .select('full_name, specialties')
            .eq('user_id', nextTechId)
            .maybeSingle();

          nextTechName =
            (typeof techProfile?.full_name === 'string' && techProfile.full_name.trim()) ||
            (typeof targetMember.full_name === 'string' && targetMember.full_name.trim()) ||
            'Especialista Asignado';
          const specialtiesArr = Array.isArray(techProfile?.specialties)
            ? techProfile.specialties.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            : [];
          nextTechSpecialty =
            specialtiesArr.length > 0 ? specialtiesArr.join(' · ') : 'Especialista Verificado';
        }

        const nextStatus = nextTechId
          ? 'in_progress'
          : ticketRow.payment_status === 'authorized' || ticketRow.payment_status === 'paid'
            ? 'ready_to_connect'
            : 'waiting_payment';

        const { error: updateErr } = await supabase
          .from('tickets')
          .update({
            assigned_to: nextTechId,
            assigned_technician_id: nextTechId,
            assigned_technician_name: nextTechName,
            assigned_technician_specialty: nextTechSpecialty,
            status: nextStatus,
            claimed_at: nextTechId ? nowIso : null,
          })
          .eq('id', ticketId)
          .not('status', 'in', '("resolved","refunded")');

        if (updateErr) {
          res.status(500).json({
            success: false,
            error: 'No se pudo actualizar la asignación del ticket.',
          });
          return;
        }

        const previousAssignee =
          (typeof ticketRow.assigned_technician_name === 'string' &&
            ticketRow.assigned_technician_name.trim()) ||
          'Cola prioritaria';
        const handoverText = nextTechId
          ? `Relevo / Escalamiento técnico (${previousAssignee} → ${nextTechName}): ${handoverNotes}`
          : `Devuelto a cola prioritaria (desde ${previousAssignee}): ${handoverNotes}`;

        const { data: insertedMsg } = await supabase
          .from('ticket_messages')
          .insert({
            ticket_id: ticketId,
            sender_role: 'system',
            message: handoverText,
          })
          .select('id, ticket_id, sender_role, message, created_at')
          .maybeSingle();

        const handoverMessage = insertedMsg ?? {
          id: randomUUID(),
          ticket_id: ticketId,
          sender_role: 'system' as const,
          message: handoverText,
          created_at: nowIso,
        };

        const { error: auditErr } = await supabase.from('audit_logs').insert({
          organization_id: ticketRow.organization_id,
          actor_type: 'technician',
          actor_label: operatorRole,
          action: nextTechId
            ? `Reasignó ${ticketRow.ticket_code} (${previousAssignee} → ${nextTechName}) con notas de traspaso (sin doble cobro)`
            : `Devolvió ${ticketRow.ticket_code} a cola prioritaria con notas de traspaso (sin doble cobro)`,
          target_ref: String(ticketRow.ticket_code),
        });
        if (auditErr) {
          console.error('[reassign] audit_logs insert error:', auditErr.message);
        }

        res.json({
          success: true,
          ticketId,
          nextTechId,
          nextTechName,
          nextTechSpecialty,
          status: nextStatus,
          handoverMessage,
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error reasignando ticket.' });
      }
    }
  );

  // Bloque A · Escenario 1: Propuesta de ajuste de tarifa (NUNCA muta service_tier unilateralmente)
  router.post(
    '/api/tickets/:id/price-adjustment/propose',
    createRateLimiter(20, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const ticketId = String(req.params.id ?? '').trim();
        if (!isValidUuid(ticketId)) {
          res.status(400).json({ success: false, error: 'ID de ticket inválido.' });
          return;
        }
        const proposedTier = String(req.body?.proposedTier ?? '').trim() as ServiceTier;
        const justification = String(req.body?.justification ?? '').trim();
        const operator = (req as OperatorAuthedRequest).operator;
        const operatorRole = operator?.role ?? 'technician';
        const operatorUserId = operator?.userId ?? null;
        const operatorLabel =
          typeof req.body?.proposedBy === 'string' && req.body.proposedBy.trim()
            ? req.body.proposedBy.trim().slice(0, 120)
            : operatorRole === 'admin' || operatorRole === 'owner'
              ? 'Coordinación Técnica'
              : 'Especialista asignado';
        const nowIso = new Date().toISOString();

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          if (isProduction) {
            res.status(503).json({ success: false, error: 'Base de datos no configurada.' });
            return;
          }
          const sandboxRow = findSandboxTicketById(ticketId);
          if (!sandboxRow) {
            res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
            return;
          }
          if (
            sandboxRow.status === 'resolved' ||
            sandboxRow.status === 'refunded' ||
            sandboxRow.status === 'closed_hardware_fault'
          ) {
            res.status(409).json({
              success: false,
              error: 'No se puede proponer ajuste sobre un ticket ya cerrado.',
            });
            return;
          }
          const isAllowedOperator =
            operatorRole === 'owner' ||
            operatorRole === 'admin' ||
            operatorRole === 'supervisor' ||
            (operatorUserId &&
              (sandboxRow.assigned_technician_id === operatorUserId ||
                sandboxRow.assigned_to === operatorUserId));
          if (!isAllowedOperator) {
            res.status(403).json({
              success: false,
              error: 'Solo el especialista asignado o administración puede proponer un ajuste de tarifa.',
            });
            return;
          }
          const proposalCheck = createPriceAdjustmentProposal({
            currentTier: sandboxRow.service_tier as ServiceTier,
            proposedTier,
            justification,
            proposedBy: sandboxRow.assigned_technician_name || operatorLabel,
            nowIso,
          });
          if (!proposalCheck.ok) {
            res.status(400).json({ success: false, error: proposalCheck.error });
            return;
          }
          // NUNCA modifica sandboxRow.service_tier: espera autorización explícita del cliente
          sandboxRow.price_adjustment_proposal = proposalCheck.proposal;
          const systemMessage = {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system' as const,
            message: `Propuesta de ajuste de tarifa (${proposalCheck.proposal.current_tier} → ${proposalCheck.proposal.proposed_tier}): ${proposalCheck.proposal.justification}. Requiere tu autorización explícita en esta sala.`,
            created_at: nowIso,
          };
          const existingMsgs = sandboxMessages.get(ticketId) ?? [];
          existingMsgs.push(systemMessage);
          sandboxMessages.set(ticketId, existingMsgs);

          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: sandboxRow.organization_id,
            actor_type: 'technician',
            actor_label: operatorLabel,
            action: `Propuso ajuste de tarifa en ${sandboxRow.ticket_code} (${proposalCheck.proposal.current_tier} → ${proposalCheck.proposal.proposed_tier}, pendiente de aprobación del cliente)`,
            target_ref: sandboxRow.ticket_code,
            created_at: nowIso,
          });

          res.json({
            success: true,
            mode: 'sandbox',
            proposal: proposalCheck.proposal,
            service_tier: sandboxRow.service_tier,
            systemMessage,
          });
          return;
        }

        const { data: ticketRow, error: ticketErr } = await supabase
          .from('tickets')
          .select(
            'id, organization_id, ticket_code, status, service_tier, assigned_to, assigned_technician_id, assigned_technician_name'
          )
          .eq('id', ticketId)
          .maybeSingle();

        if (ticketErr || !ticketRow) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }
        if (
          ticketRow.status === 'resolved' ||
          ticketRow.status === 'refunded' ||
          ticketRow.status === 'closed_hardware_fault'
        ) {
          res.status(409).json({
            success: false,
            error: 'No se puede proponer ajuste sobre un ticket cerrado.',
          });
          return;
        }
        const isOrgMember = await verifyOperatorBelongsToTicketOrg(
          supabase,
          (req as OperatorAuthedRequest).operator!,
          ticketRow.organization_id
        );
        const isAllowedOperator =
          isOrgMember &&
          (operatorRole === 'owner' ||
            operatorRole === 'admin' ||
            operatorRole === 'supervisor' ||
            (operatorUserId &&
              (ticketRow.assigned_technician_id === operatorUserId ||
                ticketRow.assigned_to === operatorUserId)));
        if (!isAllowedOperator) {
          res.status(403).json({
            success: false,
            error: 'Solo el especialista asignado o administración puede proponer un ajuste de tarifa.',
          });
          return;
        }
        if (operatorUserId) {
          const { data: callerMembership } = await supabase
            .from('organization_members')
            .select('id, status')
            .eq('organization_id', ticketRow.organization_id)
            .eq('user_id', operatorUserId)
            .eq('status', 'active')
            .maybeSingle();
          if (!callerMembership && operatorRole !== 'admin' && operatorRole !== 'owner') {
            res.status(403).json({
              success: false,
              error: 'No perteneces a la organización de este ticket.',
            });
            return;
          }
        }

        const proposalCheck = createPriceAdjustmentProposal({
          currentTier: String(ticketRow.service_tier) as ServiceTier,
          proposedTier,
          justification,
          proposedBy:
            (typeof ticketRow.assigned_technician_name === 'string' &&
              ticketRow.assigned_technician_name.trim()) ||
            operatorLabel,
          nowIso,
        });
        if (!proposalCheck.ok) {
          res.status(400).json({ success: false, error: proposalCheck.error });
          return;
        }

        const { error: updateErr } = await supabase
          .from('tickets')
          .update({ price_adjustment_proposal: proposalCheck.proposal })
          .eq('id', ticketId);
        if (updateErr) {
          res.status(500).json({
            success: false,
            error: 'No se pudo registrar la propuesta de ajuste de tarifa.',
          });
          return;
        }

        const msgText = `Propuesta de ajuste de tarifa (${proposalCheck.proposal.current_tier} → ${proposalCheck.proposal.proposed_tier}): ${proposalCheck.proposal.justification}. Requiere tu autorización explícita en esta sala.`;
        const { data: insertedMsg } = await supabase
          .from('ticket_messages')
          .insert({ ticket_id: ticketId, sender_role: 'system', message: msgText })
          .select('id, ticket_id, sender_role, message, created_at')
          .maybeSingle();

        await supabase.from('audit_logs').insert({
          organization_id: ticketRow.organization_id,
          actor_type: 'technician',
          actor_label: operatorRole,
          action: `Propuso ajuste de tarifa en ${ticketRow.ticket_code} (${proposalCheck.proposal.current_tier} → ${proposalCheck.proposal.proposed_tier}, pendiente de aprobación del cliente)`,
          target_ref: String(ticketRow.ticket_code),
        });

        res.json({
          success: true,
          proposal: proposalCheck.proposal,
          service_tier: ticketRow.service_tier,
          systemMessage: insertedMsg ?? {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system',
            message: msgText,
            created_at: nowIso,
          },
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error proponiendo ajuste de tarifa.' });
      }
    }
  );

  // Bloque A · Escenario 1: Decisión explícita del cliente (requiere x-ticket-token válido)
  router.post(
    '/api/tickets/:id/price-adjustment/respond',
    createRateLimiter(20, 60_000),
    async (req, res) => {
      try {
        const ticketId = String(req.params.id ?? '').trim();
        if (!isValidUuid(ticketId)) {
          res.status(400).json({ success: false, error: 'ID de ticket inválido.' });
          return;
        }
        const rawDecision = String(req.body?.decision ?? '').trim().toLowerCase();
        if (rawDecision !== 'approve' && rawDecision !== 'reject') {
          res.status(400).json({
            success: false,
            error: 'Decisión inválida. Debe ser "approve" o "reject".',
          });
          return;
        }
        const decision: 'approve' | 'reject' = rawDecision;
        const roomToken = extractRoomToken(req);
        const nowIso = new Date().toISOString();

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          if (isProduction) {
            res.status(503).json({ success: false, error: 'Base de datos no configurada.' });
            return;
          }
          const sandboxRow = findSandboxTicketById(ticketId);
          if (!sandboxRow) {
            res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
            return;
          }
          if (
            !roomToken ||
            !sandboxRow.client_session_token ||
            !safeTokenEquals(roomToken, sandboxRow.client_session_token)
          ) {
            res.status(403).json({
              success: false,
              error: 'Acceso denegado: solo el cliente con token privado de sala puede autorizar o rechazar un cambio de tarifa.',
            });
            return;
          }
          const applied = applyClientPriceAdjustmentDecision(
            {
              service_tier: sandboxRow.service_tier as ServiceTier,
              price_adjustment_proposal: sandboxRow.price_adjustment_proposal,
            },
            decision,
            true,
            nowIso
          );
          if (!applied.ok) {
            res.status(400).json({ success: false, error: applied.error });
            return;
          }
          sandboxRow.service_tier = applied.service_tier;
          sandboxRow.price_adjustment_proposal = applied.price_adjustment_proposal;

          const msgText =
            decision === 'approve'
              ? `El cliente autorizó explícitamente el ajuste de tarifa a ${applied.service_tier}.`
              : `El cliente rechazó el ajuste de tarifa y mantiene su plan actual (${applied.service_tier}).`;
          const systemMessage = {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system' as const,
            message: msgText,
            created_at: nowIso,
          };
          const existingMsgs = sandboxMessages.get(ticketId) ?? [];
          existingMsgs.push(systemMessage);
          sandboxMessages.set(ticketId, existingMsgs);

          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: sandboxRow.organization_id,
            actor_type: 'client',
            actor_label: sandboxRow.client_name,
            action:
              decision === 'approve'
                ? `Autorizó ajuste de tarifa en ${sandboxRow.ticket_code} a ${applied.service_tier}`
                : `Rechazó ajuste de tarifa en ${sandboxRow.ticket_code} (mantiene ${applied.service_tier})`,
            target_ref: sandboxRow.ticket_code,
            created_at: nowIso,
          });

          res.json({
            success: true,
            mode: 'sandbox',
            service_tier: applied.service_tier,
            proposal: applied.price_adjustment_proposal,
            systemMessage,
          });
          return;
        }

        const { data: ticketRow, error: ticketErr } = await supabase
          .from('tickets')
          .select(
            'id, organization_id, ticket_code, client_name, client_session_token, service_tier, price_adjustment_proposal'
          )
          .eq('id', ticketId)
          .maybeSingle();

        if (ticketErr || !ticketRow) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }
        if (
          !roomToken ||
          !ticketRow.client_session_token ||
          !safeTokenEquals(roomToken, String(ticketRow.client_session_token))
        ) {
          res.status(403).json({
            success: false,
            error: 'Acceso denegado: solo el cliente con token privado de sala puede autorizar o rechazar un cambio de tarifa.',
          });
          return;
        }

        const applied = applyClientPriceAdjustmentDecision(
          {
            service_tier: String(ticketRow.service_tier) as ServiceTier,
            price_adjustment_proposal:
              (ticketRow.price_adjustment_proposal as PriceAdjustmentProposal | null) ?? null,
          },
          decision,
          true,
          nowIso
        );
        if (!applied.ok) {
          res.status(400).json({ success: false, error: applied.error });
          return;
        }

        const { error: updateErr } = await supabase
          .from('tickets')
          .update({
            service_tier: applied.service_tier,
            price_adjustment_proposal: applied.price_adjustment_proposal,
          })
          .eq('id', ticketId);
        if (updateErr) {
          res.status(500).json({
            success: false,
            error: 'No se pudo registrar la decisión de ajuste de tarifa.',
          });
          return;
        }

        const msgText =
          decision === 'approve'
            ? `El cliente autorizó explícitamente el ajuste de tarifa a ${applied.service_tier}.`
            : `El cliente rechazó el ajuste de tarifa y mantiene su plan actual (${applied.service_tier}).`;
        const { data: insertedMsg } = await supabase
          .from('ticket_messages')
          .insert({ ticket_id: ticketId, sender_role: 'system', message: msgText })
          .select('id, ticket_id, sender_role, message, created_at')
          .maybeSingle();

        await supabase.from('audit_logs').insert({
          organization_id: ticketRow.organization_id,
          actor_type: 'client',
          actor_label: String(ticketRow.client_name || 'Cliente'),
          action:
            decision === 'approve'
              ? `Autorizó ajuste de tarifa en ${ticketRow.ticket_code} a ${applied.service_tier}`
              : `Rechazó ajuste de tarifa en ${ticketRow.ticket_code} (mantiene ${applied.service_tier})`,
          target_ref: String(ticketRow.ticket_code),
        });

        res.json({
          success: true,
          service_tier: applied.service_tier,
          proposal: applied.price_adjustment_proposal,
          systemMessage: insertedMsg ?? {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system',
            message: msgText,
            created_at: nowIso,
          },
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error procesando decisión de tarifa.' });
      }
    }
  );

  // Bloque A · Escenario 5: Protocolo de Fallo Físico de Hardware ($0 auto-void + Informe oficial)
  router.post(
    '/api/tickets/:id/hardware-fault',
    createRateLimiter(20, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const ticketId = String(req.params.id ?? '').trim();
        if (!isValidUuid(ticketId)) {
          res.status(400).json({ success: false, error: 'ID de ticket inválido.' });
          return;
        }
        const component = String(req.body?.component ?? '').trim();
        const diagnosis = String(req.body?.diagnosis ?? '').trim();
        const workshopRecommendation = String(req.body?.workshopRecommendation ?? '').trim();
        const operator = (req as OperatorAuthedRequest).operator;
        const operatorRole = operator?.role ?? 'technician';
        const operatorUserId = operator?.userId ?? null;
        const nowIso = new Date().toISOString();

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          if (isProduction) {
            res.status(503).json({ success: false, error: 'Base de datos no configurada.' });
            return;
          }
          const sandboxRow = findSandboxTicketById(ticketId);
          if (!sandboxRow) {
            res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
            return;
          }
          const isAllowedOperator =
            operatorRole === 'owner' ||
            operatorRole === 'admin' ||
            operatorRole === 'supervisor' ||
            (operatorUserId &&
              (sandboxRow.assigned_technician_id === operatorUserId ||
                sandboxRow.assigned_to === operatorUserId));
          if (!isAllowedOperator) {
            res.status(403).json({
              success: false,
              error: 'Solo el especialista asignado o administración puede cerrar por fallo de hardware.',
            });
            return;
          }
          const closure = buildHardwareFaultClosure(
            {
              ticket_code: sandboxRow.ticket_code,
              client_name: sandboxRow.client_name,
              os_type: (sandboxRow.os_type || 'Windows') as OperatingSystem,
              service_tier: sandboxRow.service_tier as ServiceTier,
            },
            {
              component,
              diagnosis,
              workshopRecommendation,
              technicianName:
                sandboxRow.assigned_technician_name ||
                (typeof req.body?.technicianName === 'string' && req.body.technicianName.trim()) ||
                'Especialista Remote Support 365',
              nowIso,
            }
          );
          if (!closure.ok) {
            res.status(400).json({ success: false, error: closure.error });
            return;
          }

          sandboxRow.status = closure.status;
          sandboxRow.payment_status = closure.payment_status;
          sandboxRow.resolution_outcome = closure.resolution_outcome;
          sandboxRow.auto_capture_at = null;
          sandboxRow.resolution_notes = closure.report.report_text;
          sandboxRow.hardware_diagnosis_report = closure.report;

          const systemMessage = {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system' as const,
            message: `Cierre por fallo físico de hardware (${closure.report.component}). Se generó tu Informe Oficial de Diagnóstico y se anuló el cobro ($0.00 USD).`,
            created_at: nowIso,
          };
          const existingMsgs = sandboxMessages.get(ticketId) ?? [];
          existingMsgs.push(systemMessage);
          sandboxMessages.set(ticketId, existingMsgs);

          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: sandboxRow.organization_id,
            actor_type: 'technician',
            actor_label: closure.report.technician_name,
            action: `Cerró ${sandboxRow.ticket_code} por fallo físico de hardware (${closure.report.component}) · Auto-void $0`,
            target_ref: sandboxRow.ticket_code,
            created_at: nowIso,
          });

          res.json({
            success: true,
            mode: 'sandbox',
            status: closure.status,
            payment_status: closure.payment_status,
            resolution_outcome: closure.resolution_outcome,
            report: closure.report,
            systemMessage,
          });
          return;
        }

        const { data: ticketRow, error: ticketErr } = await supabase
          .from('tickets')
          .select(
            'id, organization_id, ticket_code, client_name, os_type, service_tier, status, payment_status, payment_gateway, payment_authorization_id, assigned_to, assigned_technician_id, assigned_technician_name'
          )
          .eq('id', ticketId)
          .maybeSingle();

        if (ticketErr || !ticketRow) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }
        const isOrgMember = await verifyOperatorBelongsToTicketOrg(
          supabase,
          (req as OperatorAuthedRequest).operator!,
          ticketRow.organization_id
        );
        const isAllowedOperator =
          isOrgMember &&
          (operatorRole === 'owner' ||
            operatorRole === 'admin' ||
            operatorRole === 'supervisor' ||
            (operatorUserId &&
              (ticketRow.assigned_technician_id === operatorUserId ||
                ticketRow.assigned_to === operatorUserId)));
        if (!isAllowedOperator) {
          res.status(403).json({
            success: false,
            error: 'Solo el especialista asignado o administración puede cerrar por fallo de hardware.',
          });
          return;
        }

        const closure = buildHardwareFaultClosure(
          {
            ticket_code: String(ticketRow.ticket_code),
            client_name: String(ticketRow.client_name || 'Cliente'),
            os_type: (String(ticketRow.os_type || 'Windows') as OperatingSystem),
            service_tier: String(ticketRow.service_tier) as ServiceTier,
          },
          {
            component,
            diagnosis,
            workshopRecommendation,
            technicianName:
              (typeof ticketRow.assigned_technician_name === 'string' &&
                ticketRow.assigned_technician_name.trim()) ||
              (typeof req.body?.technicianName === 'string' && req.body.technicianName.trim()) ||
              'Especialista Remote Support 365',
            nowIso,
          }
        );
        if (!closure.ok) {
          res.status(400).json({ success: false, error: closure.error });
          return;
        }

        // Anulación automática de pre-autorización Stripe / PayPal ($0)
        const rawGateway = String(ticketRow.payment_gateway ?? '').toLowerCase();
        const authorizationId = String(ticketRow.payment_authorization_id ?? '').trim() || null;
        const stripeKey = normalizeSecret(process.env.STRIPE_SECRET_KEY);
        const paypalClientId = normalizeSecret(process.env.PAYPAL_CLIENT_ID);
        const paypalClientSecret = normalizeSecret(process.env.PAYPAL_CLIENT_SECRET);

        if (ticketRow.payment_status === 'authorized' && authorizationId && !isSandboxPaymentsEnabled()) {
          if ((rawGateway === 'stripe' || rawGateway === 'google_pay') && stripeKey && authorizationId.startsWith('pi_')) {
            try {
              const stripe = await createStripeClient(stripeKey);
              await stripe.paymentIntents.cancel(authorizationId);
            } catch (voidErr) {
              console.error('[hardware-fault] Stripe void warning:', voidErr);
            }
          } else if (
            rawGateway === 'paypal' &&
            paypalClientId &&
            paypalClientSecret &&
            !authorizationId.startsWith('PAYPAL_SANDBOX_') &&
            !authorizationId.startsWith('auth_demo_')
          ) {
            try {
              const accessToken = await fetchPayPalAccessToken(paypalClientId, paypalClientSecret);
              await fetch(
                `${getPayPalBaseUrl()}/v2/payments/authorizations/${encodeURIComponent(authorizationId)}/void`,
                {
                  method: 'POST',
                  headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                  },
                }
              );
            } catch (voidErr) {
              console.error('[hardware-fault] PayPal void warning:', voidErr);
            }
          }
        }

        const { error: updateErr } = await supabase
          .from('tickets')
          .update({
            status: closure.status,
            payment_status: closure.payment_status,
            resolution_outcome: closure.resolution_outcome,
            auto_capture_at: null,
            resolved_at: closure.resolved_at,
            resolution_notes: closure.report.report_text,
            hardware_diagnosis_report: closure.report,
          })
          .eq('id', ticketId);

        if (updateErr) {
          res.status(500).json({
            success: false,
            error: 'No se pudo cerrar el ticket por fallo de hardware.',
          });
          return;
        }

        // Asegura $0 payout al especialista (cancela cualquier payout previo pendiente)
        await supabase
          .from('technician_payouts')
          .update({ status: 'cancelled', payout_amount_usd: 0 })
          .eq('ticket_id', ticketId)
          .in('status', ['pending', 'scheduled']);

        const msgText = `Cierre por fallo físico de hardware (${closure.report.component}). Se generó tu Informe Oficial de Diagnóstico y se anuló el cobro ($0.00 USD).`;
        const { data: insertedMsg } = await supabase
          .from('ticket_messages')
          .insert({ ticket_id: ticketId, sender_role: 'system', message: msgText })
          .select('id, ticket_id, sender_role, message, created_at')
          .maybeSingle();

        await supabase.from('audit_logs').insert({
          organization_id: ticketRow.organization_id,
          actor_type: 'technician',
          actor_label: closure.report.technician_name,
          action: `Cerró ${ticketRow.ticket_code} por fallo físico de hardware (${closure.report.component}) · Auto-void $0`,
          target_ref: String(ticketRow.ticket_code),
        });

        res.json({
          success: true,
          status: closure.status,
          payment_status: closure.payment_status,
          resolution_outcome: closure.resolution_outcome,
          report: closure.report,
          systemMessage: insertedMsg ?? {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system',
            message: msgText,
            created_at: nowIso,
          },
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error ejecutando protocolo de fallo de hardware.' });
      }
    }
  );

  // Bloque A · Escenario 9: Pausar / Reanudar por interrupción eléctrica o de red (ventana 24h sin doble cobro)
  router.post(
    '/api/tickets/:id/pause',
    createRateLimiter(25, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const ticketId = String(req.params.id ?? '').trim();
        if (!isValidUuid(ticketId)) {
          res.status(400).json({ success: false, error: 'ID de ticket inválido.' });
          return;
        }
        const rawAction = String(req.body?.action ?? 'pause').trim().toLowerCase();
        if (rawAction !== 'pause' && rawAction !== 'resume') {
          res.status(400).json({ success: false, error: 'Acción inválida ("pause" o "resume").' });
          return;
        }
        const action: 'pause' | 'resume' = rawAction;
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined;
        const operator = (req as OperatorAuthedRequest).operator;
        const operatorRole = operator?.role ?? 'technician';
        const operatorUserId = operator?.userId ?? null;
        const nowIso = new Date().toISOString();

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          if (isProduction) {
            res.status(503).json({ success: false, error: 'Base de datos no configurada.' });
            return;
          }
          const sandboxRow = findSandboxTicketById(ticketId);
          if (!sandboxRow) {
            res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
            return;
          }
          if (
            sandboxRow.status === 'resolved' ||
            sandboxRow.status === 'refunded' ||
            sandboxRow.status === 'closed_hardware_fault'
          ) {
            res.status(409).json({
              success: false,
              error: 'No se puede pausar ni reanudar un ticket ya cerrado.',
            });
            return;
          }
          const isAllowedOperator =
            operatorRole === 'owner' ||
            operatorRole === 'admin' ||
            operatorRole === 'supervisor' ||
            (operatorUserId &&
              (sandboxRow.assigned_technician_id === operatorUserId ||
                sandboxRow.assigned_to === operatorUserId));
          if (!isAllowedOperator) {
            res.status(403).json({
              success: false,
              error: 'Solo el especialista asignado o administración puede pausar o reanudar esta sesión.',
            });
            return;
          }

          if (action === 'pause') {
            const patch = buildConnectionPausePatch({ reason, nowIso });
            sandboxRow.status = patch.status;
            sandboxRow.paused_at = patch.paused_at;
            sandboxRow.reconnect_expires_at = patch.reconnect_expires_at;
            sandboxRow.pause_reason = patch.pause_reason;
            sandboxRow.auto_capture_at = null;

            const systemMessage = {
              id: randomUUID(),
              ticket_id: ticketId,
              sender_role: 'system' as const,
              message: `Sesión pausada por interrupción de red/energía. Reloj SLA y pre-autorización congelados por 24 h sin doble cobro. Reconecta desde /sesion/${sandboxRow.ticket_code}.`,
              created_at: nowIso,
            };
            const existingMsgs = sandboxMessages.get(ticketId) ?? [];
            existingMsgs.push(systemMessage);
            sandboxMessages.set(ticketId, existingMsgs);

            res.json({
              success: true,
              mode: 'sandbox',
              ...patch,
              systemMessage,
            });
            return;
          }

          sandboxRow.status = 'in_progress';
          sandboxRow.paused_at = null;
          sandboxRow.reconnect_expires_at = null;
          sandboxRow.pause_reason = null;

          const systemMessage = {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system' as const,
            message: `Sesión reanudada correctamente sobre el mismo ticket ${sandboxRow.ticket_code} (sin cargos adicionales).`,
            created_at: nowIso,
          };
          const existingMsgs = sandboxMessages.get(ticketId) ?? [];
          existingMsgs.push(systemMessage);
          sandboxMessages.set(ticketId, existingMsgs);

          res.json({
            success: true,
            mode: 'sandbox',
            status: 'in_progress',
            paused_at: null,
            reconnect_expires_at: null,
            pause_reason: null,
            systemMessage,
          });
          return;
        }

        const { data: ticketRow, error: ticketErr } = await supabase
          .from('tickets')
          .select(
            'id, organization_id, ticket_code, status, assigned_to, assigned_technician_id'
          )
          .eq('id', ticketId)
          .maybeSingle();

        if (ticketErr || !ticketRow) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }
        if (
          ticketRow.status === 'resolved' ||
          ticketRow.status === 'refunded' ||
          ticketRow.status === 'closed_hardware_fault'
        ) {
          res.status(409).json({
            success: false,
            error: 'No se puede pausar ni reanudar un ticket ya cerrado.',
          });
          return;
        }
        const isOrgMember = await verifyOperatorBelongsToTicketOrg(
          supabase,
          (req as OperatorAuthedRequest).operator!,
          ticketRow.organization_id
        );
        const isAllowedOperator =
          isOrgMember &&
          (operatorRole === 'owner' ||
            operatorRole === 'admin' ||
            operatorRole === 'supervisor' ||
            (operatorUserId &&
              (ticketRow.assigned_technician_id === operatorUserId ||
                ticketRow.assigned_to === operatorUserId)));
        if (!isAllowedOperator) {
          res.status(403).json({
            success: false,
            error: 'Solo el especialista asignado o administración puede pausar o reanudar esta sesión.',
          });
          return;
        }

        if (action === 'pause') {
          const patch = buildConnectionPausePatch({ reason, nowIso });
          const { error: updateErr } = await supabase
            .from('tickets')
            .update({
              status: patch.status,
              paused_at: patch.paused_at,
              reconnect_expires_at: patch.reconnect_expires_at,
              pause_reason: patch.pause_reason,
              auto_capture_at: null,
            })
            .eq('id', ticketId);
          if (updateErr) {
            res.status(500).json({
              success: false,
              error: 'No se pudo pausar la sesión en base de datos.',
            });
            return;
          }

          const msgText = `Sesión pausada por interrupción de red/energía. Reloj SLA y pre-autorización congelados por 24 h sin doble cobro. Reconecta desde /sesion/${ticketRow.ticket_code}.`;
          const { data: insertedMsg } = await supabase
            .from('ticket_messages')
            .insert({ ticket_id: ticketId, sender_role: 'system', message: msgText })
            .select('id, ticket_id, sender_role, message, created_at')
            .maybeSingle();

          await supabase.from('audit_logs').insert({
            organization_id: ticketRow.organization_id,
            actor_type: 'technician',
            actor_label: operatorRole,
            action: `Pausó ${ticketRow.ticket_code} por interrupción de red/energía (ventana de reconexión 24 h)`,
            target_ref: String(ticketRow.ticket_code),
          });

          res.json({
            success: true,
            ...patch,
            systemMessage: insertedMsg ?? {
              id: randomUUID(),
              ticket_id: ticketId,
              sender_role: 'system',
              message: msgText,
              created_at: nowIso,
            },
          });
          return;
        }

        const { error: resumeErr } = await supabase
          .from('tickets')
          .update({
            status: 'in_progress',
            paused_at: null,
            reconnect_expires_at: null,
            pause_reason: null,
          })
          .eq('id', ticketId);
        if (resumeErr) {
          res.status(500).json({
            success: false,
            error: 'No se pudo reanudar la sesión en base de datos.',
          });
          return;
        }

        const resumeText = `Sesión reanudada correctamente sobre el mismo ticket ${ticketRow.ticket_code} (sin cargos adicionales).`;
        const { data: insertedMsg } = await supabase
          .from('ticket_messages')
          .insert({ ticket_id: ticketId, sender_role: 'system', message: resumeText })
          .select('id, ticket_id, sender_role, message, created_at')
          .maybeSingle();

        await supabase.from('audit_logs').insert({
          organization_id: ticketRow.organization_id,
          actor_type: 'technician',
          actor_label: operatorRole,
          action: `Reanudó ${ticketRow.ticket_code} tras interrupción de red/energía`,
          target_ref: String(ticketRow.ticket_code),
        });

        res.json({
          success: true,
          status: 'in_progress',
          paused_at: null,
          reconnect_expires_at: null,
          pause_reason: null,
          systemMessage: insertedMsg ?? {
            id: randomUUID(),
            ticket_id: ticketId,
            sender_role: 'system',
            message: resumeText,
            created_at: nowIso,
          },
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error actualizando pausa de sesión.' });
      }
    }
  );

  // ============================================================================
  // Protocolo de Reconexión y Recuperación Automática por Correo
  // ============================================================================
  async function loadTicketByCodeOrId(rawParam: string): Promise<PayableTicket | null> {
    const clean = rawParam.trim();
    if (!clean) return null;
    if (isValidTicketCode(clean)) {
      return loadPayableTicket(clean.toUpperCase());
    }
    if (!isValidUuid(clean)) return null;
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      if (isProduction) return null;
      return findSandboxTicketById(clean);
    }
    const { data } = await supabase
      .from('tickets')
      .select('ticket_code')
      .eq('id', clean)
      .maybeSingle();
    if (data && typeof (data as { ticket_code?: unknown }).ticket_code === 'string') {
      return loadPayableTicket(String((data as { ticket_code: string }).ticket_code));
    }
    return null;
  }

  async function applyResilientTicketUpdate(
    ticketId: string,
    patch: Record<string, unknown>,
    extraCondition?: { recoveryEmailSentAtNull?: boolean }
  ): Promise<{ updated: boolean; error: string | null }> {
    const supabase = getSupabaseAdmin();
    if (!supabase) return { updated: true, error: null };
    const working: Record<string, unknown> = { ...patch };
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (Object.keys(working).length === 0) return { updated: true, error: null };
      let query = supabase.from('tickets').update(working).eq('id', ticketId);
      if (extraCondition?.recoveryEmailSentAtNull) {
        query = query.is('recovery_email_sent_at', null);
      }
      const { data, error } = await query.select('id');
      if (!error) {
        return {
          updated: Array.isArray(data) ? data.length > 0 : true,
          error: null,
        };
      }
      const msg = String(error.message ?? '');
      const match =
        msg.match(/Could not find the '([^']+)' column/i) ??
        msg.match(/column "([^"]+)" of relation/i);
      const missingCol = match?.[1];
      if (missingCol && missingCol in working) {
        delete working[missingCol];
        continue;
      }
      return { updated: false, error: msg };
    }
    return { updated: false, error: 'No se pudo actualizar el ticket.' };
  }

  async function dispatchIdempotentRecoveryEmail(
    ticket: PayableTicket,
    options?: { nowIso?: string; actorLabel?: string }
  ): Promise<{
    ok: true;
    alreadySent: boolean;
    emailSent: boolean;
    emailProvider: 'resend' | 'manual_link';
    recoveryUrl: string;
    recovery_email_sent_at: string;
    status: string;
  }> {
    const nowIso = options?.nowIso ?? new Date().toISOString();
    const supabase = getSupabaseAdmin();
    const recoveryToken =
      ticket.recovery_token && isValidUuid(String(ticket.recovery_token))
        ? String(ticket.recovery_token)
        : randomUUID();
    const baseUrl = getPublicBaseUrl() || `http://localhost:${PORT}`;
    const recoveryUrl = buildRecoveryRoomUrl(baseUrl, ticket.ticket_code, recoveryToken);

    const decision = evaluateRecoveryEmailTransition(ticket, {
      nowIso,
      recoveryWindowHours: RECOVERY_WINDOW_HOURS,
    });

    if (decision.alreadySent) {
      return {
        ok: true,
        alreadySent: true,
        emailSent: false,
        emailProvider: isResendConfigured() ? 'resend' : 'manual_link',
        recoveryUrl,
        recovery_email_sent_at: decision.recoveryEmailSentAt,
        status: ticket.status,
      };
    }

    const dbPatch: Record<string, unknown> = {
      ...decision.patch,
      recovery_token: recoveryToken,
    };

    if (supabase) {
      const updateRes = await applyResilientTicketUpdate(ticket.id, dbPatch, {
        recoveryEmailSentAtNull: true,
      });
      if (!updateRes.updated && !updateRes.error) {
        return {
          ok: true,
          alreadySent: true,
          emailSent: false,
          emailProvider: isResendConfigured() ? 'resend' : 'manual_link',
          recoveryUrl,
          recovery_email_sent_at: ticket.recovery_email_sent_at ?? nowIso,
          status: 'paused_disconnected',
        };
      }
    } else {
      ticket.status = 'paused_disconnected';
      ticket.recovery_email_sent_at = decision.patch.recovery_email_sent_at;
      ticket.paused_at = decision.patch.paused_at;
      ticket.reconnect_expires_at = decision.patch.reconnect_expires_at;
      ticket.auto_capture_at = null;
      ticket.pause_reason = decision.patch.pause_reason;
      ticket.recovery_token = recoveryToken;
    }

    let delivery: { emailSent: boolean; emailProvider: 'resend' | 'manual_link' } = {
      emailSent: false,
      emailProvider: 'manual_link',
    };

    if (ENABLE_AUTO_RECOVERY_EMAIL && ticket.client_email) {
      const emailPayload = buildSessionRecoveryEmailPayload({
        to: ticket.client_email,
        clientName: ticket.client_name,
        ticketCode: ticket.ticket_code,
        recoveryUrl,
        category: ticket.category,
        diagnosticSummary:
          ticket.diagnostic_snapshot?.ai_diagnosis_summary ??
          ticket.ai_diagnosis_summary ??
          null,
        recoveryWindowHours: RECOVERY_WINDOW_HOURS,
      });
      const resEmail = await sendTransactionalEmail(emailPayload);
      delivery = {
        emailSent: resEmail.emailSent,
        emailProvider: resEmail.emailProvider,
      };
    }

    const noticeText = delivery.emailSent
      ? `Tiempo de espera activa agotado (5 min). Se envió correo automático de recuperación al cliente para el ticket #${ticket.ticket_code}. SLA y autocobro congelados por ${RECOVERY_WINDOW_HOURS} h.`
      : `Tiempo de espera activa agotado (5 min). Ticket #${ticket.ticket_code} en pausa con enlace de recuperación listo (modo enlace manual). SLA y autocobro congelados por ${RECOVERY_WINDOW_HOURS} h.`;

    if (supabase) {
      await supabase.from('ticket_messages').insert({
        ticket_id: ticket.id,
        sender_role: 'system',
        message: noticeText,
      });
      await supabase.from('audit_logs').insert({
        organization_id: ticket.organization_id,
        actor_type: 'system',
        actor_label: options?.actorLabel ?? 'ReconnectionEngine',
        action: `Envió recuperación automática (${delivery.emailProvider}) para ${ticket.ticket_code} tras agotar espera activa`,
        target_ref: ticket.ticket_code,
      });
    } else {
      const existingMsgs = sandboxMessages.get(ticket.id) ?? [];
      existingMsgs.push({
        id: randomUUID(),
        ticket_id: ticket.id,
        sender_role: 'system',
        message: noticeText,
        created_at: nowIso,
      });
      sandboxMessages.set(ticket.id, existingMsgs);
      sandboxAuditLogs.unshift({
        id: randomUUID(),
        organization_id: ticket.organization_id,
        actor_type: 'system',
        actor_label: options?.actorLabel ?? 'ReconnectionEngine',
        action: `Envió recuperación automática (${delivery.emailProvider}) para ${ticket.ticket_code} tras agotar espera activa`,
        target_ref: ticket.ticket_code,
        created_at: nowIso,
      });
    }

    return {
      ok: true,
      alreadySent: false,
      emailSent: delivery.emailSent,
      emailProvider: delivery.emailProvider,
      recoveryUrl,
      recovery_email_sent_at: decision.patch.recovery_email_sent_at,
      status: 'paused_disconnected',
    };
  }

  async function runReconnectionSweep(nowIsoInput?: string): Promise<{
    standbyTriggered: number;
    recoveryEmailsSent: number;
    partialClosures: number;
  }> {
    const nowIso = nowIsoInput ?? new Date().toISOString();
    const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
    let standbyTriggered = 0;
    let recoveryEmailsSent = 0;
    let partialClosures = 0;
    const supabase = getSupabaseAdmin();

    // 1. Detectar latidos obsoletos de clientes en sesiones activas in_progress
    for (const [code, entry] of clientHeartbeatRegistry.entries()) {
      if (nowMs - entry.lastClientHeartbeatMs < CLIENT_HEARTBEAT_STALE_MS) continue;
      const ticket = await loadPayableTicket(code).catch(() => null);
      if (!ticket || ticket.status !== 'in_progress') {
        if (!ticket || isClosedTicketStatus(ticket.status)) {
          clientHeartbeatRegistry.delete(code);
        }
        continue;
      }
      const patch = buildStandbyTransitionPatch(ticket, {
        nowIso,
        standbySeconds: ACTIVE_STANDBY_SECONDS,
        recoveryWindowHours: RECOVERY_WINDOW_HOURS,
      });
      const recoveryToken =
        ticket.recovery_token && isValidUuid(String(ticket.recovery_token))
          ? String(ticket.recovery_token)
          : randomUUID();
      if (supabase) {
        await applyResilientTicketUpdate(ticket.id, {
          ...patch,
          recovery_token: recoveryToken,
        });
        await supabase.from('ticket_messages').insert({
          ticket_id: ticket.id,
          sender_role: 'system',
          message: `Se detectó pérdida de conexión del cliente. Espera activa iniciada (${Math.round(
            ACTIVE_STANDBY_SECONDS / 60
          )} min) conservando chat y diagnóstico.`,
        });
      } else {
        Object.assign(ticket, patch, { recovery_token: recoveryToken });
        const msgs = sandboxMessages.get(ticket.id) ?? [];
        msgs.push({
          id: randomUUID(),
          ticket_id: ticket.id,
          sender_role: 'system',
          message: `Se detectó pérdida de conexión del cliente. Espera activa iniciada (${Math.round(
            ACTIVE_STANDBY_SECONDS / 60
          )} min) conservando chat y diagnóstico.`,
          created_at: nowIso,
        });
        sandboxMessages.set(ticket.id, msgs);
      }
      standbyTriggered += 1;
    }

    // 2. Disparar correo de recuperación una sola vez cuando venza espera activa (> 5 min)
    // 3. Cerrar parcialmente (closed_partial + $0 void) si supera ventana 24 h
    if (supabase) {
      const { data: standbyRows } = await supabase
        .from('tickets')
        .select('ticket_code')
        .eq('status', 'reconnecting_standby')
        .is('recovery_email_sent_at', null)
        .lte('reconnection_deadline_at', nowIso)
        .limit(25);

      for (const row of standbyRows ?? []) {
        const code = String((row as { ticket_code?: unknown }).ticket_code ?? '');
        if (!code) continue;
        const ticket = await loadPayableTicket(code).catch(() => null);
        if (!ticket || !isStandbyExpired(ticket, nowMs)) continue;
        const sent = await dispatchIdempotentRecoveryEmail(ticket, {
          nowIso,
          actorLabel: 'ReconnectionSweep',
        });
        if (!sent.alreadySent) recoveryEmailsSent += 1;
      }

      const { data: expiredPausedRows } = await supabase
        .from('tickets')
        .select('ticket_code')
        .in('status', ['paused_disconnected', 'paused_connection_lost'])
        .lte('reconnect_expires_at', nowIso)
        .limit(25);

      for (const row of expiredPausedRows ?? []) {
        const code = String((row as { ticket_code?: unknown }).ticket_code ?? '');
        if (!code) continue;
        const ticket = await loadPayableTicket(code).catch(() => null);
        if (!ticket || !isRecoveryWindowExpired(ticket, nowMs)) continue;
        const closure = buildPartialClosurePatch(ticket, { nowIso });
        await applyResilientTicketUpdate(ticket.id, closure);
        await supabase
          .from('technician_payouts')
          .update({ status: 'cancelled' })
          .eq('ticket_id', ticket.id)
          .in('status', ['pending', 'scheduled']);
        await supabase.from('ticket_messages').insert({
          ticket_id: ticket.id,
          sender_role: 'system',
          message: `Ventana de recuperación de ${RECOVERY_WINDOW_HOURS} h vencida. Sala cerrada con informe parcial y pre-autorización anulada a $0 USD.`,
        });
        await supabase.from('audit_logs').insert({
          organization_id: ticket.organization_id,
          actor_type: 'system',
          actor_label: 'ReconnectionSweep',
          action: `Cerró parcialmente ${ticket.ticket_code} (closed_partial, $0) tras superar 24 h sin reconexión`,
          target_ref: ticket.ticket_code,
        });
        clientHeartbeatRegistry.delete(ticket.ticket_code.toUpperCase());
        partialClosures += 1;
      }
    } else {
      for (const ticket of sandboxTickets.values()) {
        if (isStandbyExpired(ticket, nowMs) && !ticket.recovery_email_sent_at) {
          const sent = await dispatchIdempotentRecoveryEmail(ticket, {
            nowIso,
            actorLabel: 'ReconnectionSweep',
          });
          if (!sent.alreadySent) recoveryEmailsSent += 1;
        } else if (isRecoveryWindowExpired(ticket, nowMs)) {
          const closure = buildPartialClosurePatch(ticket, { nowIso });
          Object.assign(ticket, closure);
          const msgs = sandboxMessages.get(ticket.id) ?? [];
          msgs.push({
            id: randomUUID(),
            ticket_id: ticket.id,
            sender_role: 'system',
            message: `Ventana de recuperación de ${RECOVERY_WINDOW_HOURS} h vencida. Sala cerrada con informe parcial y pre-autorización anulada a $0 USD.`,
            created_at: nowIso,
          });
          sandboxMessages.set(ticket.id, msgs);
          clientHeartbeatRegistry.delete(ticket.ticket_code.toUpperCase());
          partialClosures += 1;
        }
      }
    }

    return { standbyTriggered, recoveryEmailsSent, partialClosures };
  }

  // 1. POST /api/tickets/:code/heartbeat
  router.post(
    '/api/tickets/:code/heartbeat',
    createRateLimiter(120, 60_000),
    async (req, res) => {
      try {
        const rawCode = String(req.params.code ?? '').trim();
        const ticket = await loadTicketByCodeOrId(rawCode);
        if (!ticket) {
          res.status(404).json({ ok: false, error: 'Ticket no encontrado.' });
          return;
        }
        const roleRaw = String(req.body?.role ?? 'client').trim().toLowerCase();
        const role: 'client' | 'technician' = roleRaw === 'technician' ? 'technician' : 'client';
        const nowIso = new Date().toISOString();
        const nowMs = Date.now();

        if (role === 'client') {
          const suppliedToken =
            (typeof req.body?.clientSessionToken === 'string'
              ? req.body.clientSessionToken.trim()
              : '') || extractRoomToken(req);
          if (
            !suppliedToken ||
            !ticket.client_session_token ||
            !safeTokenEquals(suppliedToken, ticket.client_session_token)
          ) {
            res.status(403).json({
              ok: false,
              error: 'Token de sala inválido para registrar latido del cliente.',
            });
            return;
          }
        } else {
          const opAuth = await resolveOperatorFromRequest(req, deps);
          if (!opAuth.ok) {
            res.status(401).json({ ok: false, error: 'Se requiere sesión de especialista.' });
            return;
          }
        }

        const key = ticket.ticket_code.toUpperCase();
        const prev = clientHeartbeatRegistry.get(key);
        if (role === 'client') {
          clientHeartbeatRegistry.set(key, {
            ticketCode: key,
            ticketId: ticket.id,
            lastClientHeartbeatMs: nowMs,
            lastTechnicianHeartbeatMs: prev?.lastTechnicianHeartbeatMs,
          });
        } else {
          clientHeartbeatRegistry.set(key, {
            ticketCode: key,
            ticketId: ticket.id,
            lastClientHeartbeatMs: prev?.lastClientHeartbeatMs ?? nowMs,
            lastTechnicianHeartbeatMs: nowMs,
          });
        }

        await recordTicketHeartbeatTimestamps(ticket, role, nowIso);

        const supabase = getSupabaseAdmin();

        // Si el cliente vuelve dentro del plazo de 5 min en reconnecting_standby, reanuda automáticamente
        if (role === 'client' && ticket.status === 'reconnecting_standby') {
          const evaluation = evaluateHeartbeatRecovery(ticket, {
            nowIso,
            diagnosticSnapshot: req.body?.diagnosticSnapshot,
          });

          if (evaluation.resumed) {
            if (supabase) {
              await applyResilientTicketUpdate(ticket.id, evaluation.patch);
              await supabase.from('ticket_messages').insert({
                ticket_id: ticket.id,
                sender_role: 'system',
                message: `El cliente recuperó conexión dentro de la espera activa. Sesión #${ticket.ticket_code} reanudada automáticamente (reconexión #${evaluation.patch.reconnection_attempts}).`,
              });
            } else {
              Object.assign(ticket, evaluation.patch);
              const msgs = sandboxMessages.get(ticket.id) ?? [];
              msgs.push({
                id: randomUUID(),
                ticket_id: ticket.id,
                sender_role: 'system',
                message: `El cliente recuperó conexión dentro de la espera activa. Sesión #${ticket.ticket_code} reanudada automáticamente (reconexión #${evaluation.patch.reconnection_attempts}).`,
                created_at: nowIso,
              });
              sandboxMessages.set(ticket.id, msgs);
            }

            res.json({
              ok: true,
              resumed: true,
              status: 'in_progress',
              reconnection_attempts: evaluation.patch.reconnection_attempts,
              disconnected_at: null,
              reconnection_deadline_at: null,
              diagnostic_snapshot: evaluation.patch.diagnostic_snapshot,
              serverTime: nowIso,
            });
            return;
          }

          if (evaluation.expired && !ticket.recovery_email_sent_at) {
            const sent = await dispatchIdempotentRecoveryEmail(ticket, {
              nowIso,
              actorLabel: 'HeartbeatTimeout',
            });
            res.json({
              ok: true,
              resumed: false,
              standbyExpired: true,
              status: 'paused_disconnected',
              recoveryEmailSent: !sent.alreadySent && sent.emailSent,
              serverTime: nowIso,
            });
            return;
          }
        }

        // Persistir snapshot ligero si el cliente o técnico envía contexto actualizado
        if (req.body?.diagnosticSnapshot && typeof req.body.diagnosticSnapshot === 'object') {
          const snapshot = buildDiagnosticSnapshot(ticket, {
            nowIso,
            extra: req.body.diagnosticSnapshot,
          });
          if (supabase) {
            await applyResilientTicketUpdate(ticket.id, { diagnostic_snapshot: snapshot });
          } else {
            ticket.diagnostic_snapshot = snapshot;
          }
        }

        res.json({
          ok: true,
          resumed: false,
          status: ticket.status,
          reconnection_attempts: Number(ticket.reconnection_attempts ?? 0),
          reconnection_deadline_at: ticket.reconnection_deadline_at ?? null,
          serverTime: nowIso,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Error procesando heartbeat de sesión.' });
      }
    }
  );

  // 2. POST /api/tickets/:code/trigger-standby
  router.post(
    '/api/tickets/:code/trigger-standby',
    createRateLimiter(30, 60_000),
    async (req, res) => {
      try {
        const rawCode = String(req.params.code ?? '').trim();
        const ticket = await loadTicketByCodeOrId(rawCode);
        if (!ticket) {
          res.status(404).json({ ok: false, error: 'Ticket no encontrado.' });
          return;
        }

        const roomToken =
          (typeof req.body?.clientSessionToken === 'string'
            ? req.body.clientSessionToken.trim()
            : '') || extractRoomToken(req);
        const isClientAuthed = Boolean(
          roomToken &&
            ticket.client_session_token &&
            safeTokenEquals(roomToken, ticket.client_session_token)
        );
        let isOperatorAuthed = false;
        if (!isClientAuthed && req.headers.authorization) {
          const opAuth = await resolveOperatorFromRequest(req, deps);
          if (opAuth.ok) {
            const role = opAuth.operator.role;
            isOperatorAuthed =
              role === 'owner' ||
              role === 'admin' ||
              role === 'supervisor' ||
              ticket.assigned_technician_id === opAuth.operator.userId ||
              ticket.assigned_to === opAuth.operator.userId;
          }
        }
        if (!isClientAuthed && !isOperatorAuthed) {
          res.status(403).json({
            ok: false,
            error: 'No autorizado para activar espera activa en este ticket.',
          });
          return;
        }

        if (isClosedTicketStatus(ticket.status)) {
          res.status(409).json({
            ok: false,
            error: 'No se puede activar espera activa en un ticket cerrado.',
          });
          return;
        }

        if (ticket.status === 'reconnecting_standby') {
          res.json({
            ok: true,
            alreadyInStandby: true,
            status: 'reconnecting_standby',
            disconnected_at: ticket.disconnected_at ?? ticket.paused_at,
            reconnection_deadline_at: ticket.reconnection_deadline_at,
            reconnect_expires_at: ticket.reconnect_expires_at,
            diagnostic_snapshot: ticket.diagnostic_snapshot ?? {},
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const supabase = getSupabaseAdmin();
        let messageCount: number | undefined;
        let lastMessagePreview: string | null | undefined;
        if (supabase) {
          const { data: recentMsgs } = await supabase
            .from('ticket_messages')
            .select('message')
            .eq('ticket_id', ticket.id)
            .order('created_at', { ascending: false })
            .limit(10);
          if (Array.isArray(recentMsgs)) {
            messageCount = recentMsgs.length;
            const latest = recentMsgs[0] as { message?: string } | undefined;
            lastMessagePreview = latest?.message ? latest.message.slice(0, 240) : null;
          }
        } else {
          const msgs = sandboxMessages.get(ticket.id) ?? [];
          messageCount = msgs.length;
          lastMessagePreview =
            msgs.length > 0 ? msgs[msgs.length - 1].message.slice(0, 240) : null;
        }

        const patch = buildStandbyTransitionPatch(ticket, {
          nowIso,
          standbySeconds: ACTIVE_STANDBY_SECONDS,
          recoveryWindowHours: RECOVERY_WINDOW_HOURS,
          reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
          diagnosticSnapshot: req.body?.diagnosticSnapshot,
          messageCount,
          lastMessagePreview,
        });
        const recoveryToken =
          ticket.recovery_token && isValidUuid(String(ticket.recovery_token))
            ? String(ticket.recovery_token)
            : randomUUID();

        const noticeText = `Cliente desconectado involuntariamente. Sesión #${ticket.ticket_code} en Espera Activa (${Math.round(
          ACTIVE_STANDBY_SECONDS / 60
        )} min) con historial y diagnóstico respaldados.`;

        if (supabase) {
          await applyResilientTicketUpdate(ticket.id, {
            ...patch,
            recovery_token: recoveryToken,
            recovery_email_sent_at: null,
          });
          await supabase.from('ticket_messages').insert({
            ticket_id: ticket.id,
            sender_role: 'system',
            message: noticeText,
          });
        } else {
          Object.assign(ticket, patch, {
            recovery_token: recoveryToken,
            recovery_email_sent_at: null,
          });
          const msgs = sandboxMessages.get(ticket.id) ?? [];
          msgs.push({
            id: randomUUID(),
            ticket_id: ticket.id,
            sender_role: 'system',
            message: noticeText,
            created_at: nowIso,
          });
          sandboxMessages.set(ticket.id, msgs);
        }

        res.json({
          ok: true,
          ...patch,
          recovery_token: isOperatorAuthed ? recoveryToken : undefined,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Error activando estado de espera activa.' });
      }
    }
  );

  // 3. POST /api/tickets/:code/send-recovery-email (Estrictamente Idempotente)
  router.post(
    '/api/tickets/:code/send-recovery-email',
    createRateLimiter(20, 60_000),
    async (req, res) => {
      try {
        const rawCode = String(req.params.code ?? '').trim();
        const ticket = await loadTicketByCodeOrId(rawCode);
        if (!ticket) {
          res.status(404).json({ ok: false, error: 'Ticket no encontrado.' });
          return;
        }

        const roomToken =
          (typeof req.body?.clientSessionToken === 'string'
            ? req.body.clientSessionToken.trim()
            : '') || extractRoomToken(req);
        const isClientAuthed = Boolean(
          roomToken &&
            ticket.client_session_token &&
            safeTokenEquals(roomToken, ticket.client_session_token)
        );
        let actorLabel = 'ClientRoom';
        let isOperatorAuthed = false;
        if (req.headers.authorization) {
          const opAuth = await resolveOperatorFromRequest(req, deps);
          if (opAuth.ok) {
            const role = opAuth.operator.role;
            isOperatorAuthed =
              role === 'owner' ||
              role === 'admin' ||
              role === 'supervisor' ||
              ticket.assigned_technician_id === opAuth.operator.userId ||
              ticket.assigned_to === opAuth.operator.userId;
            if (isOperatorAuthed) actorLabel = `${opAuth.operator.role}`;
          }
        }
        if (!isClientAuthed && !isOperatorAuthed) {
          res.status(403).json({
            ok: false,
            error: 'No autorizado para enviar correo de recuperación de este ticket.',
          });
          return;
        }

        if (isClosedTicketStatus(ticket.status)) {
          res.status(409).json({
            ok: false,
            error: 'No se puede enviar recuperación a un ticket cerrado.',
          });
          return;
        }

        const result = await dispatchIdempotentRecoveryEmail(ticket, { actorLabel });
        res.json(result);
      } catch {
        res.status(500).json({ ok: false, error: 'Error enviando correo de recuperación.' });
      }
    }
  );

  // 4. POST /api/tickets/:code/resume (Valida recovery_token y notifica especialista 3 min)
  router.post(
    '/api/tickets/:code/resume',
    createRateLimiter(25, 60_000),
    async (req, res) => {
      try {
        const rawCode = String(req.params.code ?? '').trim();
        const ticket = await loadTicketByCodeOrId(rawCode);
        if (!ticket) {
          res.status(404).json({ ok: false, error: 'Ticket no encontrado.' });
          return;
        }

        const providedToken = String(
          req.body?.recovery_token ??
            req.body?.recoveryToken ??
            (typeof req.query?.recovery_token === 'string' ? req.query.recovery_token : '') ??
            ''
        ).trim();

        const storedToken = ticket.recovery_token ? String(ticket.recovery_token).trim() : '';
        const tokenMatches = Boolean(
          providedToken &&
            storedToken &&
            isValidUuid(providedToken) &&
            safeTokenEquals(providedToken, storedToken)
        );

        const nowIso = new Date().toISOString();
        const decision = evaluateRecoveryResume(ticket, {
          tokenMatches,
          nowIso,
          priorityWindowSeconds: PRIORITY_RETURN_WINDOW_SECONDS,
        });

        if (!decision.ok) {
          const statusCode =
            decision.reason === 'invalid_token'
              ? 403
              : decision.reason === 'expired'
                ? 410
                : 409;
          res.status(statusCode).json({ ok: false, error: decision.error, reason: decision.reason });
          return;
        }

        const supabase = getSupabaseAdmin();
        let specialistBusy = false;
        let messagesList: Array<{
          id: string;
          ticket_id: string;
          sender_role: string;
          message: string;
          created_at: string;
        }> = [];

        const assignedId = ticket.assigned_technician_id || ticket.assigned_to;
        if (supabase) {
          if (assignedId) {
            const { count } = await supabase
              .from('tickets')
              .select('id', { count: 'exact', head: true })
              .eq('status', 'in_progress')
              .neq('id', ticket.id)
              .or(`assigned_technician_id.eq.${assignedId},assigned_to.eq.${assignedId}`);
            specialistBusy = (count ?? 0) > 0;
          }

          await applyResilientTicketUpdate(ticket.id, decision.patch);
          const resumeMsg = `El cliente regresó usando su enlace seguro de recuperación. Sesión #${ticket.ticket_code} reanudada (intento #${decision.patch.reconnection_attempts}) · Ventana prioritaria de 3 minutos activa para el especialista.`;
          await supabase.from('ticket_messages').insert({
            ticket_id: ticket.id,
            sender_role: 'system',
            message: resumeMsg,
          });
          await supabase.from('audit_logs').insert({
            organization_id: ticket.organization_id,
            actor_type: 'client',
            actor_label: ticket.client_name,
            action: `Reanudó sesión ${ticket.ticket_code} mediante enlace de recuperación (intento #${decision.patch.reconnection_attempts})`,
            target_ref: ticket.ticket_code,
          });
          const { data: msgRows } = await supabase
            .from('ticket_messages')
            .select('id,ticket_id,sender_role,message,created_at')
            .eq('ticket_id', ticket.id)
            .order('created_at', { ascending: true });
          messagesList = (msgRows ?? []) as typeof messagesList;
        } else {
          if (assignedId) {
            for (const other of sandboxTickets.values()) {
              if (
                other.id !== ticket.id &&
                other.status === 'in_progress' &&
                (other.assigned_technician_id === assignedId || other.assigned_to === assignedId)
              ) {
                specialistBusy = true;
                break;
              }
            }
          }
          Object.assign(ticket, decision.patch);
          const msgs = sandboxMessages.get(ticket.id) ?? [];
          msgs.push({
            id: randomUUID(),
            ticket_id: ticket.id,
            sender_role: 'system',
            message: `El cliente regresó usando su enlace seguro de recuperación. Sesión #${ticket.ticket_code} reanudada (intento #${decision.patch.reconnection_attempts}) · Ventana prioritaria de 3 minutos activa para el especialista.`,
            created_at: nowIso,
          });
          sandboxMessages.set(ticket.id, msgs);
          messagesList = msgs;
        }

        // Registrar heartbeat fresco del cliente tras reanudar
        clientHeartbeatRegistry.set(ticket.ticket_code.toUpperCase(), {
          ticketCode: ticket.ticket_code.toUpperCase(),
          ticketId: ticket.id,
          lastClientHeartbeatMs: Date.now(),
        });

        const { recovery_token: _hiddenRecovery, ...safeTicket } = ticket;
        res.json({
          ok: true,
          status: 'in_progress',
          reconnection_attempts: decision.patch.reconnection_attempts,
          diagnostic_snapshot: decision.diagnosticSnapshot,
          priorityReturnUntil: decision.priorityReturnUntil,
          specialistBusy,
          clientSessionToken: ticket.client_session_token,
          ticket: {
            ...safeTicket,
            ...decision.patch,
            client_session_token: ticket.client_session_token,
          },
          messages: messagesList,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'Error reanudando la sesión desde el enlace de recuperación.' });
      }
    }
  );

  // Barrido manual protegido (útil para Cloud Scheduler / Supabase Cron / pruebas administrativas)
  router.post(
    '/api/internal/reconnection-sweep',
    createRateLimiter(12, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const nowIso =
          typeof req.body?.nowIso === 'string' && Number.isFinite(Date.parse(req.body.nowIso))
            ? req.body.nowIso
            : undefined;
        const summary = await runReconnectionSweep(nowIso);
        res.json({ ok: true, ...summary });
      } catch {
        res.status(500).json({ ok: false, error: 'Error ejecutando barrido de reconexión.' });
      }
    }
  );

  router.post('/api/tickets', createRateLimiter(15, 60_000), async (req, res) => {
    if (isProduction && !hasConfiguredSupabaseServer()) {
      res.status(503).json({ success: false, error: 'El registro seguro de tickets no está configurado.' });
      return;
    }

    const body = req.body ?? {};
    const clientName = String(body.clientName ?? '').trim().slice(0, 120);
    const clientEmail = String(body.clientEmail ?? '').trim().toLowerCase().slice(0, 254);
    const birthDate = String(body.birthDate ?? '').trim();
    const termsAccepted = body.termsAccepted === true;
    const rawCategory = String(body.category ?? '');
    const osType = String(body.osType ?? '');
    const category = normalizeCategoryForOs(rawCategory, osType);
    const serviceTier = String(body.serviceTier ?? '');
    const billingMode = body.billingMode === 'pyme_monthly' ? 'pyme_monthly' : 'one_time';
    const description = String(body.description ?? '').trim().slice(0, 4000);
    const aiDiagnosis = body.aiDiagnosis && typeof body.aiDiagnosis === 'object' ? body.aiDiagnosis : {};
    const aiSummary = String(body.aiSummary ?? '').trim().slice(0, 2000) || null;
    const marketingOptIn = body.marketingOptIn === true;
    const tierIsMonthly = serviceTier.startsWith('Pyme ');

    if (
      clientName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail) ||
      !isAdultBirthDate(birthDate) || !termsAccepted || description.length < 8 ||
      !PUBLIC_CATEGORIES.has(category) || !PUBLIC_OPERATING_SYSTEMS.has(osType) ||
      !PUBLIC_SERVICE_TIERS.has(serviceTier) || tierIsMonthly !== (billingMode === 'pyme_monthly')
    ) {
      res.status(400).json({ success: false, error: 'Revisa los datos obligatorios, la mayoría de edad y las condiciones del servicio.' });
      return;
    }

    const priority = serviceTier === 'Avanzado $39' || serviceTier === 'Pyme Corporativo $79/mes'
      ? 'high' : serviceTier === 'Optimización $29' || serviceTier === 'Pyme Esencial $39/mes' ? 'medium' : 'low';
    const nowIso = new Date().toISOString();
    const supabase = getSupabaseAdmin();
    const noShowSummary = await getClientNoShowSummary(clientEmail);
    const ticket: PayableTicket = {
      id: randomUUID(),
      ticket_code: createPublicTicketCode(),
      organization_id: PUBLIC_ORGANIZATION_ID,
      organization_name: 'Remote Support 365',
      category,
      client_name: clientName,
      client_email: clientEmail,
      client_birth_date: birthDate,
      is_adult_verified: true,
      terms_accepted_at: nowIso,
      terms_version: 'v1.0-2026',
      marketing_opt_in: marketingOptIn,
      billing_mode: billingMode,
      subscription_status: 'none',
      os_type: osType,
      service_tier: serviceTier,
      priority,
      problem_description: description,
      ai_diagnosis: aiDiagnosis,
      ai_diagnosis_summary: aiSummary,
      client_session_token: randomBytes(32).toString('hex'),
      payment_status: 'pending',
      payment_reference: null,
      paid_at: null,
      stripe_subscription_id: null,
      status: 'waiting_payment',
      assigned_to: null,
      assigned_technician_id: null,
      assigned_technician_name: null,
      assigned_technician_specialty: null,
      rustdesk_id: null,
      agent_type: billingMode === 'pyme_monthly' ? 'installed' : 'temporary',
      agent_downloaded: false,
      consent_accepted: false,
      consent_accepted_at: null,
      anonymized_at: null,
      recovery_token: randomUUID(),
      reconnection_attempts: 0,
      diagnostic_snapshot: null,
      client_no_show_count: noShowSummary.noShowCount,
      is_repeat_no_show: noShowSummary.isRepeatNoShow,
      created_at: nowIso,
    };

    let createdTicket: PayableTicket;
    if (supabase) {
      const { data, error } = await supabase.from('tickets').insert(ticket).select().single();
      if (error || !data) {
        res.status(500).json({ success: false, error: 'No fue posible crear el ticket de forma segura.' });
        return;
      }
      createdTicket = data as PayableTicket;
    } else {
      sandboxTickets.set(ticket.ticket_code.toUpperCase(), ticket);
      sandboxMessages.set(ticket.id, []);
      createdTicket = ticket;
    }

    const publicBaseUrl = getPublicBaseUrl();
    if (isGmailConfigured() && publicBaseUrl) {
      void sendClientTicketCreatedEmail({
        to: clientEmail,
        clientName,
        ticketCode: createdTicket.ticket_code,
        serviceTier,
        category,
        roomUrl: `${publicBaseUrl}/sesion/${encodeURIComponent(createdTicket.ticket_code)}?token=${encodeURIComponent(createdTicket.client_session_token)}`,
      }).catch((err: unknown) => {
        console.error('[tickets] Failed to send client confirmation email:', err);
      });
    }

    res.status(201).json({ success: true, ticket: createdTicket });
  });

  // Fase 1: Bolsa de tickets sin asignar (SOLO payment_status = 'authorized', CERO PII)
  router.get('/api/operator/ticket-pool', createRateLimiter(30, 60_000), async (req, res) => {
    const opAuth = await resolveOperatorFromRequest(req, deps);
    if (!opAuth.ok) {
      res.status(opAuth.status).json({ success: false, error: opAuth.error });
      return;
    }

    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        let allowedOrgIds: string[] | null = null;
        if (opAuth.operator.role !== 'owner') {
          const { data: memberships, error: memErr } = await supabase
            .from('organization_members')
            .select('organization_id')
            .eq('user_id', opAuth.operator.userId)
            .eq('status', 'active');
          if (memErr) {
            res.status(500).json({
              success: false,
              error: 'No se pudo validar la membresía de organización para la bolsa de tickets.',
            });
            return;
          }
          allowedOrgIds = (memberships ?? [])
            .map((m) => (typeof m.organization_id === 'string' ? m.organization_id : ''))
            .filter(Boolean);
          if (allowedOrgIds.length === 0) {
            res.json({ success: true, pool: [] });
            return;
          }
        }

        let query = supabase
          .from('tickets')
          .select(
            'id,organization_id,organization_name,ticket_code,category,os_type,service_tier,priority,status,payment_status,assigned_to,assigned_technician_id,anonymized_at,client_no_show_count,is_repeat_no_show,created_at'
          )
          .is('assigned_to', null)
          .is('assigned_technician_id', null)
          .is('anonymized_at', null)
          .eq('status', 'ready_to_connect')
          .eq('payment_status', 'authorized');

        if (allowedOrgIds) {
          query = query.in('organization_id', allowedOrgIds);
        }

        const { data, error } = await query.order('created_at', { ascending: true });

        if (error) {
          res.status(500).json({
            success: false,
            error: 'No se pudo consultar la bolsa de tickets disponibles.',
          });
          return;
        }

        const pool = (data ?? [])
          .map((row) =>
            projectUnassignedPoolTicket(row as Parameters<typeof projectUnassignedPoolTicket>[0])
          )
          .filter((item): item is NonNullable<typeof item> => item !== null);

        res.json({ success: true, pool });
        return;
      }

      const pool = Array.from(sandboxTickets.values())
        .map((row) =>
          projectUnassignedPoolTicket({
            id: row.id,
            organization_id: row.organization_id,
            organization_name: row.organization_name,
            ticket_code: row.ticket_code,
            category: row.category as Parameters<typeof projectUnassignedPoolTicket>[0]['category'],
            os_type: row.os_type as Parameters<typeof projectUnassignedPoolTicket>[0]['os_type'],
            service_tier: row.service_tier as ServiceTier,
            priority: (row.priority || 'medium') as Parameters<typeof projectUnassignedPoolTicket>[0]['priority'],
            status: row.status as Parameters<typeof projectUnassignedPoolTicket>[0]['status'],
            payment_status: row.payment_status as Parameters<typeof projectUnassignedPoolTicket>[0]['payment_status'],
            assigned_to: row.assigned_to,
            assigned_technician_id: row.assigned_technician_id,
            anonymized_at: row.anonymized_at,
            client_no_show_count: row.client_no_show_count,
            is_repeat_no_show: row.is_repeat_no_show,
            created_at: row.created_at,
          })
        )
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

      res.json({ success: true, pool });
    } catch {
      res.status(500).json({
        success: false,
        error: 'No se pudo cargar la bolsa de tickets preautorizados.',
      });
    }
  });

  router.get('/api/tickets/:code', createRateLimiter(30, 60_000), async (req, res) => {
    const rawCode = String(req.params.code ?? '').trim();
    if (!isValidTicketCode(rawCode)) {
      res.status(403).json({
        success: false,
        error: 'Acceso denegado: código o token de sala inválido.',
      });
      return;
    }
    const cleanCode = rawCode.toUpperCase();
    if (isProduction && !hasConfiguredSupabaseServer()) {
      res.status(503).json({
        success: false,
        error: 'El acceso seguro a salas no está configurado en producción.',
      });
      return;
    }

    try {
      const ticket = await loadPayableTicket(cleanCode);
      const roomToken = extractRoomToken(req);
      const roomTokenValid = Boolean(
        ticket &&
          roomToken &&
          ticket.client_session_token &&
          safeTokenEquals(roomToken, ticket.client_session_token)
      );

      let operatorAuthorized = false;
      if (ticket && !roomTokenValid && req.headers.authorization) {
        const opAuth = await resolveOperatorFromRequest(req, deps);
        if (opAuth.ok) {
          operatorAuthorized = canOperatorReadTicketPii(opAuth.operator, ticket);
        }
      }

      if (!ticket || (!roomTokenValid && !operatorAuthorized)) {
        res.status(403).json({
          success: false,
          error: 'Acceso denegado: se requiere el token privado válido de esta sala o estar asignado al ticket.',
        });
        return;
      }

      const supabase = getSupabaseAdmin();
      let messagesList: Array<{ id: string; ticket_id: string; sender_role: string; message: string; created_at: string }> = [];
      let assignedTechTrust: {
        assigned_technician_verified?: boolean;
        assigned_technician_sessions_count?: number | null;
        assigned_technician_rating?: number | null;
      } = {};
      if (supabase) {
        const { data: msgRows } = await supabase
          .from('ticket_messages')
          .select('id,ticket_id,sender_role,message,created_at')
          .eq('ticket_id', ticket.id)
          .order('created_at', { ascending: true });
        messagesList = (msgRows ?? []) as typeof messagesList;

        const memberLookupId = ticket.assigned_technician_id || ticket.assigned_to;
        if (memberLookupId && isValidUuid(String(memberLookupId))) {
          const { data: memberRow } = await supabase
            .from('organization_members')
            .select('status,user_id')
            .or(`id.eq.${memberLookupId},user_id.eq.${memberLookupId}`)
            .limit(1)
            .maybeSingle();

          const techUserId =
            memberRow && typeof memberRow.user_id === 'string' && isValidUuid(memberRow.user_id)
              ? memberRow.user_id
              : String(memberLookupId);

          const [profileRes, resolvedCountRes] = await Promise.all([
            supabase
              .from('technician_profiles')
              .select('is_verified,rating')
              .eq('user_id', techUserId)
              .maybeSingle(),
            supabase
              .from('tickets')
              .select('id', { count: 'exact', head: true })
              .eq('status', 'resolved')
              .or(`assigned_to.eq.${techUserId},assigned_technician_id.eq.${techUserId}`),
          ]);

          const profileRow = profileRes.data as { is_verified?: boolean; rating?: number } | null;
          const resolvedCount =
            typeof resolvedCountRes.count === 'number' ? resolvedCountRes.count : null;

          if (memberRow || profileRow) {
            assignedTechTrust = {
              assigned_technician_verified:
                profileRow?.is_verified ?? (memberRow ? memberRow.status === 'active' : true),
              assigned_technician_sessions_count: resolvedCount,
              assigned_technician_rating:
                typeof profileRow?.rating === 'number' ? Number(profileRow.rating) : null,
            };
          }
        }
      } else {
        messagesList = sandboxMessages.get(ticket.id) ?? [];
        if (ticket.assigned_technician_name) {
          assignedTechTrust = {
            assigned_technician_verified: true,
          };
        }
      }

      const noShowSummary = operatorAuthorized
        ? await getClientNoShowSummary(ticket.client_email)
        : null;
      const { client_session_token: _secret, recovery_token: _recToken, ...safeTicket } = ticket;
      res.json({
        success: true,
        ticket: {
          ...safeTicket,
          ...assignedTechTrust,
          ...(noShowSummary
            ? {
                client_no_show_count: noShowSummary.noShowCount,
                is_repeat_no_show: noShowSummary.isRepeatNoShow,
              }
            : {}),
          client_session_token: roomTokenValid ? roomToken : '',
          ...(operatorAuthorized && ticket.recovery_token
            ? { recovery_token: ticket.recovery_token }
            : {}),
        },
        messages: messagesList,
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'No se pudo validar la autorización de la sala.',
      });
    }
  });

  router.post('/api/operator/tickets', createRateLimiter(20, 60_000), requireOperatorAuth, async (req, res) => {
    if (!hasConfiguredSupabaseServer()) {
      res.status(503).json({ success: false, error: 'El registro seguro de tickets no está configurado.' });
      return;
    }

    const body = req.body ?? {};
    const clientName = String(body.clientName ?? '').trim().slice(0, 120);
    const clientEmail = String(body.clientEmail ?? '').trim().toLowerCase().slice(0, 254);
    const rawCategory = String(body.category ?? 'Otro').trim();
    const osType = String(body.osType ?? 'Windows').trim();
    const category = normalizeCategoryForOs(rawCategory, osType);
    const serviceTier = String(body.serviceTier ?? '').trim();
    const billingMode = serviceTier.startsWith('Pyme ') ? 'pyme_monthly' : 'one_time';
    const description = String(body.description ?? '').trim().slice(0, 4_000);
    const aiDiagnosis = String(body.aiDiagnosis ?? '').trim().slice(0, 2_000) || null;
    const aiSummary = String(body.aiSummary ?? '').trim().slice(0, 1_000) || null;
    const requestedOrgId = isValidUuid(body.organizationId) ? body.organizationId.trim() : PUBLIC_ORGANIZATION_ID;

    if (
      clientName.length < 2 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail) ||
      description.length < 10 ||
      !PUBLIC_CATEGORIES.has(category) ||
      !PUBLIC_OPERATING_SYSTEMS.has(osType) ||
      !PUBLIC_SERVICE_TIERS.has(serviceTier)
    ) {
      res.status(400).json({ success: false, error: 'Datos de solicitud inválidos o incompletos.' });
      return;
    }

    const supabase = getSupabaseAdmin()!;
    const { data: orgRow } = await supabase
      .from('organizations')
      .select('id, name')
      .eq('id', requestedOrgId)
      .maybeSingle();

    const organizationId = orgRow?.id ?? PUBLIC_ORGANIZATION_ID;
    const organizationName = orgRow?.name ?? 'Remote Support 365';
    const priority =
      serviceTier === 'Avanzado $39' || serviceTier === 'Pyme Corporativo $79/mes'
        ? 'high'
        : serviceTier === 'Optimización $29' || serviceTier === 'Pyme Esencial $39/mes'
          ? 'medium'
          : 'low';

    const ticket = {
      id: randomUUID(),
      ticket_code: createPublicTicketCode(),
      organization_id: organizationId,
      organization_name: organizationName,
      category,
      client_name: clientName,
      client_email: clientEmail,
      client_birth_date: null,
      is_adult_verified: false,
      terms_accepted_at: null,
      terms_version: null,
      marketing_opt_in: false,
      billing_mode: billingMode,
      subscription_status: 'none',
      os_type: osType,
      service_tier: serviceTier,
      priority,
      problem_description: description,
      ai_diagnosis: aiDiagnosis ? { preDiagnosis: aiDiagnosis } : {},
      ai_diagnosis_summary: aiSummary,
      client_session_token: randomBytes(32).toString('hex'),
      payment_status: 'pending',
      status: 'waiting_payment',
      agent_type: billingMode === 'pyme_monthly' ? 'installed' : 'temporary',
      agent_downloaded: false,
      consent_accepted: false,
    };

    const { data, error } = await supabase.from('tickets').insert(ticket).select().single();
    if (error || !data) {
      res.status(500).json({ success: false, error: 'No fue posible crear la solicitud en Supabase.' });
      return;
    }
    res.status(201).json({ success: true, ticket: data });
  });

  // ADR-08 + ADR-12: Barrido periódico de despacho (OIDC Cloud Scheduler + idempotencia)
  const requireSchedulerOidc = buildRequireSchedulerOidc(deps);
  router.post(
    '/api/internal/dispatch-sweep',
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

        const summary = await runDispatchSweep({
          deps,
          nowMs,
          idempotencyKey,
        });
        res.json({ ok: true, ...summary });
      } catch {
        res.status(500).json({ ok: false, error: 'Error ejecutando barrido de despacho.' });
      }
    }
  );

  // ADR-08: Reintentar solicitud tras expiración $0 creando nuevo ticket pre-llenado
  router.post(
    '/api/tickets/:code/retry',
    createRateLimiter(12, 60_000),
    async (req, res) => {
      try {
        const rawCode = String(req.params.code ?? '').trim();
        if (!isValidTicketCode(rawCode)) {
          res.status(400).json({ success: false, error: 'Código de ticket inválido.' });
          return;
        }
        const roomToken = extractRoomToken(req);
        const original = await loadPayableTicket(rawCode);
        if (!original || !roomToken || !safeTokenEquals(roomToken, original.client_session_token)) {
          res.status(403).json({
            success: false,
            error: 'Acceso denegado: token de sala inválido.',
          });
          return;
        }
        if (original.payment_status !== 'voided') {
          res.status(409).json({
            success: false,
            error: 'Solo se puede reintentar una solicitud expirada o anulada.',
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const newTicket: PayableTicket = {
          id: randomUUID(),
          organization_id: original.organization_id,
          organization_name: original.organization_name,
          ticket_code: createPublicTicketCode(),
          category: original.category,
          os_type: original.os_type,
          client_name: original.client_name,
          client_email: original.client_email,
          client_birth_date: original.client_birth_date,
          is_adult_verified: original.is_adult_verified,
          terms_accepted_at: original.terms_accepted_at,
          terms_version: original.terms_version,
          marketing_opt_in: original.marketing_opt_in,
          client_session_token: randomBytes(32).toString('hex'),
          service_tier: original.service_tier,
          billing_mode: original.billing_mode,
          subscription_status: 'none',
          priority: original.priority,
          problem_description: original.problem_description,
          ai_diagnosis: original.ai_diagnosis,
          ai_diagnosis_summary: original.ai_diagnosis_summary,
          payment_status: 'pending',
          status: 'waiting_payment',
          payment_reference: null,
          paid_at: null,
          stripe_subscription_id: null,
          assigned_to: null,
          assigned_technician_id: null,
          assigned_technician_name: null,
          assigned_technician_specialty: null,
          rustdesk_id: null,
          agent_type: original.agent_type,
          agent_downloaded: false,
          consent_accepted: original.consent_accepted,
          consent_accepted_at: original.consent_accepted_at,
          anonymized_at: null,
          retried_from_ticket_id: original.id,
          created_at: nowIso,
        };

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          if (isProduction) {
            res.status(503).json({ success: false, error: 'Persistencia no configurada.' });
            return;
          }
          sandboxTickets.set(newTicket.ticket_code.toUpperCase(), newTicket);
          sandboxMessages.set(newTicket.id, []);
          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: original.organization_id,
            actor_type: 'client',
            actor_label: 'Cliente',
            action: `Reintentó solicitud desde ${original.ticket_code} → ${newTicket.ticket_code}`,
            target_ref: newTicket.ticket_code,
            created_at: nowIso,
          });
          res.status(201).json({ success: true, mode: 'sandbox', ticket: newTicket });
          return;
        }

        const { data, error } = await supabase
          .from('tickets')
          .insert({
            id: newTicket.id,
            organization_id: newTicket.organization_id,
            organization_name: newTicket.organization_name,
            ticket_code: newTicket.ticket_code,
            category: newTicket.category,
            os_type: newTicket.os_type,
            client_name: newTicket.client_name,
            client_email: newTicket.client_email,
            client_birth_date: newTicket.client_birth_date,
            is_adult_verified: newTicket.is_adult_verified,
            terms_accepted_at: newTicket.terms_accepted_at,
            terms_version: newTicket.terms_version,
            marketing_opt_in: newTicket.marketing_opt_in,
            client_session_token: newTicket.client_session_token,
            service_tier: newTicket.service_tier,
            billing_mode: newTicket.billing_mode,
            subscription_status: newTicket.subscription_status,
            priority: newTicket.priority,
            problem_description: newTicket.problem_description,
            ai_diagnosis: newTicket.ai_diagnosis,
            ai_diagnosis_summary: newTicket.ai_diagnosis_summary,
            payment_status: newTicket.payment_status,
            status: newTicket.status,
            agent_type: newTicket.agent_type,
            agent_downloaded: false,
            consent_accepted: newTicket.consent_accepted,
            consent_accepted_at: newTicket.consent_accepted_at,
            retried_from_ticket_id: newTicket.retried_from_ticket_id,
          })
          .select('*')
          .single();

        if (error || !data) {
          res.status(500).json({ success: false, error: 'No fue posible crear el reintento de solicitud.' });
          return;
        }
        await supabase.from('audit_logs').insert({
          organization_id: original.organization_id,
          actor_type: 'client',
          actor_label: 'Cliente',
          action: `Reintentó solicitud desde ${original.ticket_code} → ${newTicket.ticket_code}`,
          target_ref: newTicket.ticket_code,
        });
        res.status(201).json({ success: true, ticket: data });
      } catch {
        res.status(500).json({ success: false, error: 'Error creando el reintento de solicitud.' });
      }
    }
  );

  // Fase 5: Cierre como resuelto exigiendo evidencia doble (consentimiento + inicio técnico + heartbeat mutuo)
  router.post(
    '/api/tickets/:code/close-resolved',
    createRateLimiter(20, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const rawCode = String(req.params.code ?? '').trim();
        const ticket = await loadTicketByCodeOrId(rawCode);
        if (!ticket) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }
        const operator = (req as OperatorAuthedRequest).operator;
        const operatorRole = operator?.role ?? 'technician';
        const operatorUserId = operator?.userId ?? null;
        const supabaseForOrg = getSupabaseAdmin();
        if (supabaseForOrg) {
          const isOrgMember = await verifyOperatorBelongsToTicketOrg(
            supabaseForOrg,
            operator!,
            ticket.organization_id
          );
          if (!isOrgMember) {
            res.status(403).json({
              success: false,
              error: 'No tienes membresía activa en la organización de este ticket.',
            });
            return;
          }
        }
        const isAllowedOperator =
          operatorRole === 'owner' ||
          operatorRole === 'admin' ||
          operatorRole === 'supervisor' ||
          (operatorUserId &&
            (ticket.assigned_technician_id === operatorUserId ||
              ticket.assigned_to === operatorUserId));
        if (!isAllowedOperator) {
          res.status(403).json({
            success: false,
            error: 'Solo el especialista asignado o administración puede solicitar el cierre del ticket.',
          });
          return;
        }
        if (
          ticket.status === 'resolved' ||
          ticket.status === 'refunded' ||
          ticket.status === 'closed_hardware_fault'
        ) {
          res.status(409).json({
            success: false,
            error: 'El ticket ya se encuentra cerrado.',
          });
          return;
        }

        const minPresenceMinutes = getClosureMinPresenceMinutes();
        const evidence = evaluateClosureEvidence(ticket, { minPresenceMinutes });
        if (!evidence.ok) {
          res.status(409).json({
            success: false,
            code: 'CLOSURE_EVIDENCE_INCOMPLETE',
            error: evidence.error,
            missingEvidence: evidence.missing,
            presenceMinutes: evidence.presenceMinutes,
            requiredMinutes: evidence.requiredMinutes,
          });
          return;
        }

        const resolutionNotes =
          typeof req.body?.resolutionNotes === 'string' && req.body.resolutionNotes.trim()
            ? req.body.resolutionNotes.trim().slice(0, 2000)
            : ticket.resolution_notes ?? 'Incidencia resuelta con evidencia doble verificada.';
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const autoCaptureAt = new Date(nowMs + 48 * 3600 * 1000).toISOString();
        const reviewerName =
          ticket.human_reviewed_by ??
          ticket.assigned_technician_name ??
          'Especialista de soporte';

        const patch: Record<string, unknown> = {
          status: 'pending_client_confirmation',
          resolution_notes: resolutionNotes,
          auto_capture_at: ticket.auto_capture_at ?? autoCaptureAt,
          closure_evidence_verified_at: nowIso,
          human_reviewed_at: ticket.human_reviewed_at ?? nowIso,
          human_reviewed_by: reviewerName,
        };

        const supabase = getSupabaseAdmin();
        if (supabase) {
          await applyResilientTicketUpdate(ticket.id, patch);
          await supabase.from('audit_logs').insert({
            organization_id: ticket.organization_id,
            actor_type: 'technician',
            actor_label: reviewerName,
            action: `Cierre con evidencia doble verificada (${evidence.presenceMinutes.toFixed(1)} min >= ${evidence.requiredMinutes} min)`,
            target_ref: ticket.ticket_code,
          });
        } else {
          Object.assign(ticket, patch);
          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: ticket.organization_id,
            actor_type: 'technician',
            actor_label: reviewerName,
            action: `Cierre con evidencia doble verificada (${evidence.presenceMinutes.toFixed(1)} min >= ${evidence.requiredMinutes} min)`,
            target_ref: ticket.ticket_code,
            created_at: nowIso,
          });
        }

        res.json({
          success: true,
          ticket,
          presenceMinutes: evidence.presenceMinutes,
          requiredMinutes: evidence.requiredMinutes,
        });
      } catch {
        res.status(500).json({
          success: false,
          error: 'Error verificando la evidencia doble de cierre.',
        });
      }
    }
  );

  // Fase 5: Registro y marcaje de cliente "no se presentó" (no_show) + anulación $0
  router.post(
    '/api/tickets/:code/no-show',
    createRateLimiter(20, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const rawCode = String(req.params.code ?? '').trim();
        const ticket = await loadTicketByCodeOrId(rawCode);
        if (!ticket) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }
        const operator = (req as OperatorAuthedRequest).operator;
        const operatorRole = operator?.role ?? 'technician';
        const operatorUserId = operator?.userId ?? null;
        const supabaseForOrg = getSupabaseAdmin();
        if (supabaseForOrg) {
          const isOrgMember = await verifyOperatorBelongsToTicketOrg(
            supabaseForOrg,
            operator!,
            ticket.organization_id
          );
          if (!isOrgMember) {
            res.status(403).json({
              success: false,
              error: 'No tienes membresía activa en la organización de este ticket.',
            });
            return;
          }
        }
        const isAllowedOperator =
          operatorRole === 'owner' ||
          operatorRole === 'admin' ||
          operatorRole === 'supervisor' ||
          (operatorUserId &&
            (ticket.assigned_technician_id === operatorUserId ||
              ticket.assigned_to === operatorUserId));
        if (!isAllowedOperator) {
          res.status(403).json({
            success: false,
            error: 'Solo el especialista asignado o administración puede registrar no-show.',
          });
          return;
        }
        if (ticket.status === 'resolved' || ticket.payment_status === 'paid') {
          res.status(409).json({
            success: false,
            error: 'No se puede marcar no-show sobre un ticket ya resuelto o cobrado.',
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const result = await recordClientNoShow({
          ticket,
          actorUserId: operatorUserId,
          reason: typeof req.body?.reason === 'string' ? req.body.reason : null,
          nowIso,
        });

        const actorLabel =
          ticket.assigned_technician_name || operatorRole.toUpperCase();
        const supabase = getSupabaseAdmin();
        if (supabase) {
          await supabase.from('audit_logs').insert({
            organization_id: ticket.organization_id,
            actor_type: operatorRole === 'technician' ? 'technician' : 'admin',
            actor_label: actorLabel,
            action: `Marcó no-show del cliente (total acumulado: ${result.noShowCount}${result.isRepeatNoShow ? ' · REINCIDENTE' : ''})`,
            target_ref: ticket.ticket_code,
          });
        } else {
          sandboxAuditLogs.unshift({
            id: randomUUID(),
            organization_id: ticket.organization_id,
            actor_type: operatorRole === 'technician' ? 'technician' : 'admin',
            actor_label: actorLabel,
            action: `Marcó no-show del cliente (total acumulado: ${result.noShowCount}${result.isRepeatNoShow ? ' · REINCIDENTE' : ''})`,
            target_ref: ticket.ticket_code,
            created_at: nowIso,
          });
        }

        res.json({
          success: true,
          ticketCode: ticket.ticket_code,
          ...result,
          ticket,
        });
      } catch {
        res.status(500).json({
          success: false,
          error: 'Error registrando el no-show del cliente.',
        });
      }
    }
  );

  // Fase 3: Asignación atómica de ticket por especialista (anti-colisión)
  router.post(
    '/api/tickets/:code/claim',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const rawCode = String(req.params.code ?? '').trim();
        const ticket = await loadTicketByCodeOrId(rawCode);
        if (!ticket) {
          res.status(404).json({ success: false, error: 'Ticket no encontrado.' });
          return;
        }
        const operator = (req as OperatorAuthedRequest).operator;
        const techUserId = operator?.userId ?? null;
        if (!techUserId) {
          res.status(401).json({ success: false, error: 'Se requiere sesión de técnico.' });
          return;
        }
        if (ticket.payment_status !== 'authorized') {
          res.status(409).json({
            success: false,
            error: 'Solo se pueden aceptar tickets con pre-autorización vigente.',
          });
          return;
        }

        const techName =
          typeof req.body?.technicianName === 'string' && req.body.technicianName.trim()
            ? req.body.technicianName.trim().slice(0, 120)
            : 'Especialista verificado';
        const techSpecialty =
          typeof req.body?.technicianSpecialty === 'string' && req.body.technicianSpecialty.trim()
            ? req.body.technicianSpecialty.trim().slice(0, 120)
            : ticket.category;
        const nowIso = new Date().toISOString();

        const supabase = getSupabaseAdmin();
        if (supabase) {
          const isOrgMember = await verifyOperatorBelongsToTicketOrg(
            supabase,
            operator!,
            ticket.organization_id
          );
          if (!isOrgMember) {
            res.status(403).json({
              success: false,
              error: 'No tienes membresía activa en la organización de este ticket.',
            });
            return;
          }
          const { data: claimedRow, error: claimErr } = await supabase
            .from('tickets')
            .update({
              assigned_to: techUserId,
              assigned_technician_id: techUserId,
              assigned_technician_name: techName,
              assigned_technician_specialty: techSpecialty,
              claimed_at: nowIso,
              status: 'in_progress',
            })
            .eq('id', ticket.id)
            .is('assigned_to', null)
            .is('assigned_technician_id', null)
            .eq('status', 'ready_to_connect')
            .eq('payment_status', 'authorized')
            .select('*')
            .maybeSingle();
          if (claimErr || !claimedRow) {
            res.status(409).json({
              success: false,
              error: 'Otro especialista ya aceptó esta solicitud.',
            });
            return;
          }
          const updated = await loadTicketByCodeOrId(ticket.ticket_code);
          const rawClaimed = (updated ?? claimedRow) as Record<string, unknown>;
          const { client_session_token: _omitToken, ...safeClaimedTicket } = rawClaimed;
          res.json({ success: true, ticket: safeClaimedTicket });
          return;
        }

        if (ticket.assigned_to || ticket.assigned_technician_id || ticket.status !== 'ready_to_connect') {
          res.status(409).json({
            success: false,
            error: 'Otro especialista ya aceptó esta solicitud.',
          });
          return;
        }

        ticket.assigned_to = techUserId;
        ticket.assigned_technician_id = techUserId;
        ticket.assigned_technician_name = techName;
        ticket.assigned_technician_specialty = techSpecialty;
        ticket.claimed_at = nowIso;
        ticket.status = 'in_progress';

        sandboxAuditLogs.unshift({
          id: randomUUID(),
          organization_id: ticket.organization_id,
          actor_type: 'technician',
          actor_label: techName,
          action: `Reclamó atómicamente el ticket ${ticket.ticket_code}`,
          target_ref: ticket.ticket_code,
          created_at: nowIso,
        });

        const { client_session_token: _omitSandboxToken, ...safeSandboxTicket } = ticket;
        res.json({ success: true, ticket: safeSandboxTicket });
      } catch {
        res.status(500).json({
          success: false,
          error: 'Error procesando la asignación atómica del ticket.',
        });
      }
    }
  );

  return { router, runReconnectionSweep };
}
