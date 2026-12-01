import express from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  isGmailConfigured,
  sendTechnicianApprovedEmail,
  sendTechnicianRejectedEmail,
} from '../gmailService.ts';
import { evaluateTechnicianAssessment } from '../techAssessmentKey.ts';
import {
  getSupabaseAdmin,
  HOST,
  isProduction,
  isValidUuid,
  PORT,
  safeTokenEquals,
  type OperatorAuthedRequest,
  type ServerAppDeps,
  type ServerOperatorRole,
} from '../core/config.ts';
import { resolveOperatorFromRequest } from '../core/auth.ts';
import { createRateLimiter } from '../core/rateLimit.ts';
import { serverTelemetryMetrics } from '../core/telemetry.ts';
import { getPublicBaseUrl, normalizeSecret } from '../services/paymentService.ts';

export interface TechnicianRouterDeps {
  deps: ServerAppDeps;
  requireOperatorAuth: express.RequestHandler;
  requireAdminOrOwnerRole: express.RequestHandler;
}

export function createTechnicianRouter({
  deps,
  requireOperatorAuth,
  requireAdminOrOwnerRole,
}: TechnicianRouterDeps): {
  router: express.Router;
  clearSandboxApplications: () => void;
} {
  const router = express.Router();
  interface StoredKycFileRef {
    file_name: string;
    mime_type: string;
    size_bytes: number;
    storage_bucket: string;
    storage_path: string;
    uploaded_at: string;
    status: 'uploaded' | 'pending_upload';
  }

  interface StoredTechnicianApplication {
    id: string;
    organization_id: string;
    full_name: string;
    email: string;
    phone: string;
    country: string;
    timezone: string;
    birth_date: string;
    is_adult_verified: boolean;
    document_type: 'cedula_dni' | 'passport';
    document_number: string;
    id_document_ref: StoredKycFileRef | null;
    kyc_selfie_ref: StoredKycFileRef | null;
    certification_files: StoredKycFileRef[];
    languages: ('ES' | 'EN')[];
    modality: 'half_time' | 'full_time';
    specialties: string[];
    certifications: string;
    nda_accepted: boolean;
    nda_version: string;
    nda_signature_name: string;
    nda_accepted_at: string;
    technical_score: number;
    attitude_score: number;
    total_score: number;
    recommendation: 'recommended_approve' | 'manual_review' | 'recommended_reject';
    timed_out: boolean;
    status: 'pending_review' | 'approved' | 'rejected' | 'registered';
    reviewer_notes: string | null;
    reviewed_by: string | null;
    reviewed_at: string | null;
    invite_token_hash: string | null;
    invite_expires_at: string | null;
    invite_used_at: string | null;
    email_delivery_status: 'not_sent' | 'sent' | 'simulated' | 'failed';
    email_sent_at: string | null;
    assigned_role?: 'technician' | 'admin' | 'supervisor';
    answers?: Record<string, string>;
    approved_specialties?: string[];
    kyc_human_verified?: boolean;
    created_at: string;
    updated_at: string;
  }

  const sanitizeServerKycRef = (
    raw: unknown,
    allowedMimes: readonly string[]
  ): StoredKycFileRef | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    const fileName = typeof obj.file_name === 'string' ? obj.file_name.trim().slice(0, 100) : '';
    const mimeType = typeof obj.mime_type === 'string' ? obj.mime_type.trim().toLowerCase() : '';
    const sizeBytes = typeof obj.size_bytes === 'number' && Number.isFinite(obj.size_bytes) ? Math.round(obj.size_bytes) : 0;
    const storagePath = typeof obj.storage_path === 'string' ? obj.storage_path.trim().replace(/\.\./g, '').slice(0, 220) : '';
    if (!fileName || !storagePath || !allowedMimes.includes(mimeType) || sizeBytes <= 0 || sizeBytes > 4 * 1024 * 1024) {
      return null;
    }
    return {
      file_name: fileName,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      storage_bucket: 'kyc-documents',
      storage_path: storagePath,
      uploaded_at: typeof obj.uploaded_at === 'string' ? obj.uploaded_at.slice(0, 40) : new Date().toISOString(),
      status: obj.status === 'uploaded' ? 'uploaded' : 'pending_upload',
    };
  };

  const resolveInviteAssignedRole = (
    row: StoredTechnicianApplication
  ): 'technician' | 'admin' | 'supervisor' => {
    if (
      row.assigned_role === 'admin' ||
      row.assigned_role === 'supervisor' ||
      row.assigned_role === 'technician'
    ) {
      return row.assigned_role;
    }
    const notes = row.reviewer_notes ?? '';
    const match = notes.match(/\[ROLE:(admin|supervisor|technician)\]/);
    if (match?.[1] === 'admin' || match?.[1] === 'supervisor') {
      return match[1];
    }
    return 'technician';
  };

  const DEFAULT_ORG_ID = '00000000-0000-4000-8000-000000000001';
  const INVITE_TTL_HOURS = 72;
  const sandboxTechApplications = new Map<string, StoredTechnicianApplication>();

  const hashInviteToken = (rawToken: string): string =>
    createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex');

  const isAdultBirthDateIso = (birthDate: string): boolean => {
    const match = birthDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const birth = new Date(Date.UTC(year, month - 1, day));
    if (
      birth.getUTCFullYear() !== year ||
      birth.getUTCMonth() !== month - 1 ||
      birth.getUTCDate() !== day
    ) {
      return false;
    }
    const now = new Date();
    let age = now.getUTCFullYear() - year;
    const mDiff = now.getUTCMonth() - (month - 1);
    if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) {
      age -= 1;
    }
    return age >= 18;
  };

  const sanitizeAppForAdmin = (row: StoredTechnicianApplication) => {
    const { invite_token_hash: _hidden, ...safe } = row;
    return safe;
  };

  router.post(
    '/api/technicians/apply',
    createRateLimiter(8, 15 * 60_000),
    async (req, res) => {
      try {
        const body = req.body ?? {};
        const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : '';
        const country = typeof body.country === 'string' ? body.country.trim() : '';
        const timezone =
          typeof body.timezone === 'string' && body.timezone.trim()
            ? body.timezone.trim().slice(0, 64)
            : 'America/Guayaquil';
        const birthDate = typeof body.birth_date === 'string' ? body.birth_date.trim() : '';
        const documentType: 'cedula_dni' | 'passport' =
          body.document_type === 'passport' ? 'passport' : 'cedula_dni';
        const documentNumber =
          typeof body.document_number === 'string'
            ? body.document_number.trim().slice(0, 48)
            : '';
        const idDocumentRef = sanitizeServerKycRef(body.id_document_ref, [
          'application/pdf',
          'image/jpeg',
          'image/png',
        ]);
        const kycSelfieRef = sanitizeServerKycRef(body.kyc_selfie_ref, [
          'image/jpeg',
          'image/png',
        ]);
        const certificationFiles = Array.isArray(body.certification_files)
          ? body.certification_files
              .map((item: unknown) =>
                sanitizeServerKycRef(item, [
                  'application/pdf',
                  'image/jpeg',
                  'image/png',
                ])
              )
              .filter((item: StoredKycFileRef | null): item is StoredKycFileRef => item !== null)
              .slice(0, 2)
          : [];
        const rawLanguages = Array.isArray(body.languages)
          ? body.languages.filter(
              (lang: unknown): lang is 'ES' | 'EN' => lang === 'ES' || lang === 'EN'
            )
          : [];
        const languages: ('ES' | 'EN')[] =
          rawLanguages.length > 0 ? Array.from(new Set(rawLanguages)) : ['ES'];
        const modality = body.modality === 'full_time' ? 'full_time' : body.modality === 'half_time' ? 'half_time' : null;
        const specialties = Array.isArray(body.specialties)
          ? body.specialties.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 8)
          : [];
        const certifications = typeof body.certifications === 'string' ? body.certifications.trim().slice(0, 500) : '';
        const ndaAccepted = body.nda_accepted === true;
        const ndaVersion = typeof body.nda_version === 'string' && body.nda_version.trim()
          ? body.nda_version.trim().slice(0, 64)
          : 'NDA-TECH-v1.0-2026';
        const ndaSignatureName =
          typeof body.nda_signature_name === 'string' && body.nda_signature_name.trim()
            ? body.nda_signature_name.trim()
            : typeof body.nda_signed_name === 'string'
            ? body.nda_signed_name.trim()
            : '';

        // Calificación estricta en servidor (nunca confiar en puntajes enviados por el cliente)
        const rawAnswers =
          body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
            ? (body.answers as Record<string, unknown>)
            : null;
        const sanitizedAnswers: Record<string, string> = {};
        if (rawAnswers) {
          for (const [qId, optId] of Object.entries(rawAnswers)) {
            if (typeof optId === 'string' && qId.length <= 32 && optId.length <= 32) {
              sanitizedAnswers[qId] = optId;
            }
          }
        }
        const serverEval = evaluateTechnicianAssessment(sanitizedAnswers);
        const technicalScore = serverEval.technicalScore;
        const attitudeScore = serverEval.attitudeScore;
        const totalScore = serverEval.totalScore;
        let recommendation = serverEval.recommendation;
        const timedOut = Boolean(body.timed_out);
        let aiSummaryNote: string | null = null;

        if (modality && deps?.evaluateTechnicianApplicationWithAi) {
          try {
            const aiEval = await deps.evaluateTechnicianApplicationWithAi({
              fullName,
              modality,
              specialties,
              certifications:
                certifications ||
                certificationFiles.map((f: StoredKycFileRef) => f.file_name).join(', '),
              technicalScore,
              attitudeScore,
              totalScore,
              recommendation,
            });
            if (aiEval?.summary) {
              aiSummaryNote = aiEval.summary.trim().slice(0, 500);
            }
            if (aiEval?.adjustedRecommendation) {
              recommendation = aiEval.adjustedRecommendation;
            }
          } catch (aiErr) {
            console.warn('[apply] AI evaluation fallback to deterministic:', aiErr);
          }
        }

        if (fullName.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || country.length < 2) {
          res.status(400).json({ success: false, error: 'Nombre, correo o país inválidos.' });
          return;
        }
        if (!isAdultBirthDateIso(birthDate)) {
          res.status(400).json({ success: false, error: 'Debes ser mayor de 18 años para completar tu incorporación técnica.' });
          return;
        }
        if (!modality || specialties.length === 0) {
          res.status(400).json({ success: false, error: 'Selecciona modalidad y al menos una especialidad.' });
          return;
        }
        if (!ndaAccepted || ndaSignatureName.length < 3) {
          res.status(400).json({ success: false, error: 'Debes aceptar y firmar el Acuerdo de Confidencialidad Interno (NDA).' });
          return;
        }

        const nowIso = new Date().toISOString();
        let initialStatus: StoredTechnicianApplication['status'] = 'pending_review';
        let reviewerNotes: string | null = aiSummaryNote;
        let reviewedBy: string | null = null;
        let reviewedAt: string | null = null;
        let inviteTokenHash: string | null = null;
        let inviteExpiresAt: string | null = null;
        let emailDeliveryStatus: StoredTechnicianApplication['email_delivery_status'] = 'not_sent';
        let emailSentAt: string | null = null;
        let approvedSpecialties: string[] = [];

        if (recommendation === 'recommended_approve' && !timedOut) {
          const publicBaseUrl = getPublicBaseUrl();
          if (publicBaseUrl && (!isProduction || isGmailConfigured())) {
            const rawToken = randomBytes(32).toString('hex');
            inviteTokenHash = hashInviteToken(rawToken);
            inviteExpiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3600_000).toISOString();
            const registerUrl = `${publicBaseUrl}/registro-tecnico?token=${rawToken}`;
            const emailRes = await sendTechnicianApprovedEmail({
              to: email,
              fullName,
              modality,
              specialties,
              registerUrl,
              expiresHours: INVITE_TTL_HOURS,
            });
            deps?.onTechnicianOnboardingEmailSent?.({
              decision: 'approved',
              to: email,
              fullName,
              registerUrl,
            });
            initialStatus = 'approved';
            reviewedBy = 'Evaluador IA · Remote Support 365';
            reviewedAt = nowIso;
            reviewerNotes =
              aiSummaryNote ??
              `Aprobación automática (${totalScore}/100: técnico ${technicalScore}%, actitud ${attitudeScore}%).`;
            emailDeliveryStatus = emailRes.status;
            emailSentAt = emailRes.status === 'sent' || emailRes.status === 'simulated' ? nowIso : null;
            approvedSpecialties = specialties;
          }
        } else if (recommendation === 'recommended_reject') {
          if (!isProduction || isGmailConfigured()) {
            const emailRes = await sendTechnicianRejectedEmail({
              to: email,
              fullName,
            });
            deps?.onTechnicianOnboardingEmailSent?.({
              decision: 'rejected',
              to: email,
              fullName,
            });
            initialStatus = 'rejected';
            reviewedBy = 'Evaluador IA · Remote Support 365';
            reviewedAt = nowIso;
            reviewerNotes =
              aiSummaryNote ??
              `No aprobado en evaluación inicial (${totalScore}/100: técnico ${technicalScore}%, actitud ${attitudeScore}%).`;
            emailDeliveryStatus = emailRes.status;
            emailSentAt = emailRes.status === 'sent' || emailRes.status === 'simulated' ? nowIso : null;
          }
        }

        const record: StoredTechnicianApplication = {
          id: isValidUuid(body.id) ? body.id : randomUUID(),
          organization_id: DEFAULT_ORG_ID,
          full_name: fullName,
          email,
          phone,
          country,
          timezone,
          birth_date: birthDate,
          is_adult_verified: true,
          document_type: documentType,
          document_number: documentNumber,
          id_document_ref: idDocumentRef,
          kyc_selfie_ref: kycSelfieRef,
          certification_files: certificationFiles,
          languages,
          modality,
          specialties,
          certifications:
            certifications ||
            certificationFiles.map((f: StoredKycFileRef) => f.file_name).join(', '),
          nda_accepted: true,
          nda_version: ndaVersion,
          nda_signature_name: ndaSignatureName,
          nda_accepted_at: typeof body.nda_accepted_at === 'string' ? body.nda_accepted_at : nowIso,
          technical_score: technicalScore,
          attitude_score: attitudeScore,
          total_score: totalScore,
          recommendation,
          timed_out: timedOut,
          status: initialStatus,
          reviewer_notes: reviewerNotes,
          reviewed_by: reviewedBy,
          reviewed_at: reviewedAt,
          invite_token_hash: inviteTokenHash,
          invite_expires_at: inviteExpiresAt,
          invite_used_at: null,
          email_delivery_status: emailDeliveryStatus,
          email_sent_at: emailSentAt,
          answers: sanitizedAnswers,
          approved_specialties: approvedSpecialties,
          kyc_human_verified: false,
          created_at: nowIso,
          updated_at: nowIso,
        };

        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data, error } = await supabase
            .from('technician_applications')
            .insert(record)
            .select('*')
            .single();
          if (error || !data) {
            console.error('[apply] Supabase insert error:', error?.message);
            res.status(500).json({ success: false, error: 'No se pudo registrar la solicitud de ingreso en base de datos.' });
            return;
          }
          res.status(201).json({
            success: true,
            application: sanitizeAppForAdmin(data as StoredTechnicianApplication),
          });
          return;
        }

        if (isProduction) {
          res.status(503).json({
            success: false,
            error: 'El almacenamiento seguro de solicitudes de ingreso no está configurado en producción.',
          });
          return;
        }

        sandboxTechApplications.set(record.id, record);
        res.status(201).json({
          success: true,
          mode: 'sandbox',
          application: sanitizeAppForAdmin(record),
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error interno al registrar la solicitud de ingreso.' });
      }
    }
  );

  router.get(
    '/api/admin/technician-applications',
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (_req, res) => {
      try {
        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data, error } = await supabase
            .from('technician_applications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100);
          if (error) {
            res.status(500).json({ success: false, error: 'No se pudieron consultar las solicitudes de ingreso.' });
            return;
          }
          res.json({
            success: true,
            gmailConfigured: isGmailConfigured(),
            applications: ((data ?? []) as StoredTechnicianApplication[]).map(sanitizeAppForAdmin),
          });
          return;
        }

        const list = Array.from(sandboxTechApplications.values())
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map(sanitizeAppForAdmin);
        res.json({
          success: true,
          mode: 'sandbox',
          gmailConfigured: isGmailConfigured(),
          applications: list,
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error al consultar solicitudes de ingreso.' });
      }
    }
  );

  router.post(
    '/api/admin/technician-applications/:id/decision',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const appId = String(req.params.id ?? '').trim();
        if (!isValidUuid(appId)) {
          res.status(400).json({ success: false, error: 'ID de solicitud de ingreso inválido.' });
          return;
        }
        const decision = req.body?.decision;
        if (decision !== 'approved' && decision !== 'rejected') {
          res.status(400).json({ success: false, error: 'La decisión debe ser "approved" o "rejected".' });
          return;
        }
        const reviewerNotes =
          typeof req.body?.reviewerNotes === 'string'
            ? req.body.reviewerNotes.trim().slice(0, 500)
            : null;
        const operator = (req as express.Request & { operator?: { userId?: string } }).operator;
        const reviewedBy = operator?.userId && isValidUuid(operator.userId) ? operator.userId : null;

        const supabase = getSupabaseAdmin();
        let existing: StoredTechnicianApplication | null = null;

        if (supabase) {
          const { data, error } = await supabase
            .from('technician_applications')
            .select('*')
            .eq('id', appId)
            .maybeSingle();
          if (error || !data) {
            res.status(404).json({ success: false, error: 'Solicitud de ingreso no encontrada.' });
            return;
          }
          existing = data as StoredTechnicianApplication;
        } else {
          existing = sandboxTechApplications.get(appId) ?? null;
          if (!existing) {
            res.status(404).json({ success: false, error: 'Solicitud de ingreso no encontrada en sandbox.' });
            return;
          }
        }

        if (existing.status === 'registered') {
          res.status(409).json({ success: false, error: 'Este técnico ya completó su registro.' });
          return;
        }

        const nowIso = new Date().toISOString();
        let rawToken: string | null = null;
        let registerUrl: string | null = null;
        let inviteTokenHash: string | null = null;
        let inviteExpiresAt: string | null = null;
        let deliveryStatus: 'sent' | 'simulated' | 'failed' = 'simulated';

        if (isProduction && !supabase) {
          res.status(503).json({
            success: false,
            error: 'La base de datos de solicitudes de ingreso no está configurada en producción.',
          });
          return;
        }

        if (isProduction && !isGmailConfigured()) {
          res.status(503).json({
            success: false,
            error: 'El servicio de correo SMTP no está configurado en producción.',
          });
          return;
        }

        const approvedSpecialtiesRaw = Array.isArray(req.body?.approvedSpecialties)
          ? req.body.approvedSpecialties
              .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
              .slice(0, 8)
          : null;
        const resolvedApprovedSpecialties =
          approvedSpecialtiesRaw && approvedSpecialtiesRaw.length > 0
            ? approvedSpecialtiesRaw
            : existing.specialties;
        const kycHumanVerified =
          typeof req.body?.kycHumanVerified === 'boolean'
            ? req.body.kycHumanVerified
            : existing.kyc_human_verified ?? false;

        if (decision === 'approved') {
          const publicBaseUrl = getPublicBaseUrl();
          if (!publicBaseUrl) {
            res.status(503).json({
              success: false,
              error: 'APP_URL HTTPS es obligatoria en producción para generar enlaces de invitación seguros.',
            });
            return;
          }
          rawToken = randomBytes(32).toString('hex');
          inviteTokenHash = hashInviteToken(rawToken);
          inviteExpiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3600_000).toISOString();
          registerUrl = `${publicBaseUrl}/registro-tecnico?token=${rawToken}`;

          const emailRes = await sendTechnicianApprovedEmail({
            to: existing.email,
            fullName: existing.full_name,
            modality: existing.modality,
            specialties: resolvedApprovedSpecialties,
            registerUrl,
            expiresHours: INVITE_TTL_HOURS,
          });
          deliveryStatus = emailRes.status;
          if (isProduction && deliveryStatus !== 'sent') {
            res.status(502).json({
              success: false,
              error: 'No se pudo entregar el correo de invitación al técnico.',
            });
            return;
          }
        } else {
          const emailRes = await sendTechnicianRejectedEmail({
            to: existing.email,
            fullName: existing.full_name,
          });
          deliveryStatus = emailRes.status;
        }

        const patch: Partial<StoredTechnicianApplication> = {
          status: decision,
          reviewer_notes: reviewerNotes,
          reviewed_by: reviewedBy,
          reviewed_at: nowIso,
          invite_token_hash: inviteTokenHash,
          invite_expires_at: inviteExpiresAt,
          invite_used_at: null,
          approved_specialties:
            decision === 'approved' ? resolvedApprovedSpecialties : existing.approved_specialties ?? [],
          kyc_human_verified: kycHumanVerified,
          email_delivery_status: deliveryStatus,
          email_sent_at: deliveryStatus === 'sent' ? nowIso : null,
          updated_at: nowIso,
        };

        let updatedRecord: StoredTechnicianApplication = { ...existing, ...patch };
        if (supabase) {
          const { data, error } = await supabase
            .from('technician_applications')
            .update(patch)
            .eq('id', appId)
            .select('*')
            .single();
          if (error || !data) {
            res.status(500).json({ success: false, error: 'No se pudo actualizar la decisión en base de datos.' });
            return;
          }
          updatedRecord = data as StoredTechnicianApplication;

          const { error: auditError } = await supabase.from('audit_logs').insert({
            organization_id: updatedRecord.organization_id,
            actor_type: 'system',
            actor_label: reviewedBy ? `Admin (${reviewedBy.slice(0, 8)})` : 'Admin Operaciones',
            action:
              decision === 'approved'
                ? `Aprobó solicitud de ingreso de ${updatedRecord.full_name} (${updatedRecord.email}) · Correo: ${deliveryStatus}`
                : `Rechazó solicitud de ingreso de ${updatedRecord.full_name} (${updatedRecord.email}) · Correo: ${deliveryStatus}`,
            target_ref: `APP-${updatedRecord.id.slice(0, 8).toUpperCase()}`,
          });
          if (auditError) {
            console.error('[decision] audit_logs insert error:', auditError.message);
          }
        } else {
          sandboxTechApplications.set(appId, updatedRecord);
        }

        res.json({
          success: true,
          application: sanitizeAppForAdmin(updatedRecord),
          emailDeliveryStatus: deliveryStatus,
          // Solo devolvemos el enlace de registro en modo local no productivo (sin Gmail configurado)
          ...(!isProduction && deliveryStatus === 'simulated' && registerUrl
            ? { debugRegisterUrl: registerUrl }
            : {}),
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error procesando la decisión de incorporación técnica.' });
      }
    }
  );

  router.post(
    '/api/team/invite',
    createRateLimiter(20, 60_000),
    async (req, res) => {
      try {
        const supabase = getSupabaseAdmin();
        let operator: { userId: string; role: ServerOperatorRole };

        if (supabase || deps?.verifyOperatorToken || isProduction) {
          const authResult = await resolveOperatorFromRequest(req, deps);
          if (!authResult.ok) {
            res.status(authResult.status).json({
              success: false,
              error: authResult.error,
            });
            return;
          }
          operator = authResult.operator;
        } else {
          const requestedActorRole = req.body?.actorRole;
          const devRole: ServerOperatorRole =
            requestedActorRole === 'owner' ||
            requestedActorRole === 'admin' ||
            requestedActorRole === 'supervisor' ||
            requestedActorRole === 'technician'
              ? requestedActorRole
              : 'owner';
          operator = {
            userId: '00000000-0000-4000-8000-000000000099',
            role: devRole,
          };
        }

        const body = req.body ?? {};
        const fullName =
          typeof body.fullName === 'string'
            ? body.fullName.trim().slice(0, 120)
            : typeof body.full_name === 'string'
            ? body.full_name.trim().slice(0, 120)
            : '';
        const email =
          typeof body.email === 'string'
            ? body.email.trim().toLowerCase().slice(0, 180)
            : '';
        const targetRoleRaw = typeof body.role === 'string' ? body.role.trim() : '';
        const orgId = isValidUuid(body.organizationId)
          ? body.organizationId.trim()
          : DEFAULT_ORG_ID;

        if (fullName.length < 2) {
          res.status(400).json({
            success: false,
            error: 'Ingresa el nombre completo (mínimo 2 caracteres).',
          });
          return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          res.status(400).json({
            success: false,
            error: 'Ingresa un correo electrónico válido.',
          });
          return;
        }
        if (
          targetRoleRaw !== 'admin' &&
          targetRoleRaw !== 'supervisor' &&
          targetRoleRaw !== 'technician'
        ) {
          res.status(400).json({
            success: false,
            error: 'El rol de invitación debe ser admin, supervisor o technician.',
          });
          return;
        }
        const targetRole: 'admin' | 'supervisor' | 'technician' = targetRoleRaw;

        if (targetRole === 'admin' || targetRole === 'supervisor') {
          if (operator.role !== 'owner') {
            serverTelemetryMetrics.rbacDeniedCount += 1;
            res.status(403).json({
              success: false,
              error: 'Solo el propietario (Owner) puede invitar administradores o supervisores.',
            });
            return;
          }
        } else if (
          operator.role !== 'owner' &&
          operator.role !== 'admin' &&
          operator.role !== 'supervisor'
        ) {
          serverTelemetryMetrics.rbacDeniedCount += 1;
          res.status(403).json({
            success: false,
            error: 'No tienes permisos para emitir invitaciones directas de especialistas.',
          });
          return;
        }

        const rawSpecialties = Array.isArray(body.approved_specialties)
          ? body.approved_specialties
          : Array.isArray(body.specialties)
          ? body.specialties
          : [];
        const approvedSpecialties = rawSpecialties
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s: string) => s.trim().slice(0, 80))
          .slice(0, 8);

        if (targetRole === 'technician' && approvedSpecialties.length === 0) {
          res.status(400).json({
            success: false,
            error: 'Selecciona al menos una especialidad aprobada para el especialista.',
          });
          return;
        }

        const publicBaseUrl =
          getPublicBaseUrl() ||
          (!isProduction && typeof req.headers.origin === 'string'
            ? req.headers.origin.replace(/\/$/, '')
            : !isProduction
            ? 'http://localhost:3000'
            : '');
        if (!publicBaseUrl) {
          res.status(503).json({
            success: false,
            error: 'APP_URL HTTPS es obligatoria en producción para generar enlaces de invitación seguros.',
          });
          return;
        }

        const nowIso = new Date().toISOString();
        const rawToken = randomBytes(32).toString('hex');
        const inviteTokenHash = hashInviteToken(rawToken);
        const inviteExpiresAt = new Date(
          Date.now() + INVITE_TTL_HOURS * 3600_000
        ).toISOString();
        const inviteUrl = `${publicBaseUrl}/registro-tecnico?token=${rawToken}`;
        const reviewedBy = isValidUuid(operator.userId) ? operator.userId : null;
        const specialtiesFinal = targetRole === 'technician' ? approvedSpecialties : [];

        const record: StoredTechnicianApplication = {
          id: randomUUID(),
          organization_id: orgId,
          full_name: fullName,
          email,
          phone: '',
          country: 'Internacional',
          timezone: 'America/Guayaquil',
          birth_date: '1990-01-01',
          is_adult_verified: true,
          document_type: 'cedula_dni',
          document_number: '',
          id_document_ref: null,
          kyc_selfie_ref: null,
          certification_files: [],
          languages: ['ES'],
          modality: 'full_time',
          specialties: specialtiesFinal,
          certifications:
            targetRole === 'technician'
              ? 'Invitación directa aprobada por coordinación'
              : `Invitación directa de equipo (${targetRole})`,
          nda_accepted: true,
          nda_version: 'NDA-TECH-v1.0-2026',
          nda_signature_name: fullName,
          nda_accepted_at: nowIso,
          technical_score: 100,
          attitude_score: 100,
          total_score: 100,
          recommendation: 'recommended_approve',
          timed_out: false,
          status: 'approved',
          reviewer_notes: `[DIRECT_INVITE][ROLE:${targetRole}] Invitación directa emitida por ${operator.role}`,
          reviewed_by: reviewedBy,
          reviewed_at: nowIso,
          invite_token_hash: inviteTokenHash,
          invite_expires_at: inviteExpiresAt,
          invite_used_at: null,
          email_delivery_status: 'not_sent',
          email_sent_at: null,
          assigned_role: targetRole,
          created_at: nowIso,
          updated_at: nowIso,
        };

        if (supabase) {
          const { error: insertErr } = await supabase
            .from('technician_applications')
            .insert(record);
          if (insertErr) {
            // Compatibilidad cero-downtime si la columna assigned_role aún no se migró
            const { assigned_role: _omitRole, ...compatRecord } = record;
            const { error: fallbackErr } = await supabase
              .from('technician_applications')
              .insert(compatRecord);
            if (fallbackErr) {
              console.error('[team-invite] insert error:', fallbackErr.message);
              res.status(500).json({
                success: false,
                error: 'No se pudo registrar la invitación en la base de datos.',
              });
              return;
            }
          }

          const { error: auditErr } = await supabase.from('audit_logs').insert({
            organization_id: orgId,
            actor_type: 'system',
            actor_label: reviewedBy ? `Operador (${reviewedBy.slice(0, 8)})` : `Operador (${operator.role})`,
            action: `Generó invitación directa de un solo uso (72 h) con rol ${targetRole} para ${fullName} (${email}).`,
            target_ref: `INV-${record.id.slice(0, 8).toUpperCase()}`,
          });
          if (auditErr) {
            console.error('[team-invite] audit_logs insert error:', auditErr.message);
          }
        } else {
          sandboxTechApplications.set(record.id, record);
        }

        res.status(201).json({
          success: true,
          inviteUrl,
          expiresAt: inviteExpiresAt,
          assignedRole: targetRole,
          fullName,
          email,
          specialties: specialtiesFinal,
        });
      } catch {
        res.status(500).json({
          success: false,
          error: 'Error generando el enlace de invitación.',
        });
      }
    }
  );

  router.patch(
    '/api/team/members/:memberId',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    async (req, res) => {
      try {
        const operator = (req as OperatorAuthedRequest).operator;
        if (!operator || operator.role !== 'owner') {
          serverTelemetryMetrics.rbacDeniedCount += 1;
          res.status(403).json({
            success: false,
            error: 'Solo el propietario (Owner) puede cambiar roles o suspender accesos.',
          });
          return;
        }

        const memberId = String(req.params.memberId ?? '').trim();
        if (!isValidUuid(memberId)) {
          res.status(400).json({ success: false, error: 'ID de miembro inválido.' });
          return;
        }

        const nextRoleRaw = req.body?.role;
        const nextStatusRaw = req.body?.status;
        const orgId = isValidUuid(req.body?.organizationId)
          ? String(req.body.organizationId).trim()
          : null;

        const patch: { role?: 'admin' | 'supervisor' | 'technician'; status?: 'active' | 'suspended' } = {};

        if (nextRoleRaw !== undefined) {
          if (
            nextRoleRaw !== 'admin' &&
            nextRoleRaw !== 'supervisor' &&
            nextRoleRaw !== 'technician'
          ) {
            res.status(400).json({
              success: false,
              error: 'Rol inválido. Solo se permite asignar admin, supervisor o technician.',
            });
            return;
          }
          patch.role = nextRoleRaw;
        }

        if (nextStatusRaw !== undefined) {
          if (nextStatusRaw !== 'active' && nextStatusRaw !== 'suspended') {
            res.status(400).json({
              success: false,
              error: 'Estado inválido. Solo se permite active o suspended.',
            });
            return;
          }
          patch.status = nextStatusRaw;
        }

        if (!patch.role && !patch.status) {
          res.status(400).json({
            success: false,
            error: 'Indica al menos un cambio de rol o estado.',
          });
          return;
        }

        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.json({ success: true, mode: 'local', memberId, patch });
          return;
        }

        let selectQuery = supabase
          .from('organization_members')
          .select('id, organization_id, user_id, full_name, email, role, status')
          .eq('id', memberId);
        if (orgId) {
          selectQuery = selectQuery.eq('organization_id', orgId);
        }
        const { data: target, error: fetchErr } = await selectQuery.maybeSingle();
        if (fetchErr || !target) {
          res.status(404).json({ success: false, error: 'Miembro no encontrado en la organización.' });
          return;
        }

        if (target.role === 'owner' || (target.user_id && target.user_id === operator.userId)) {
          res.status(403).json({
            success: false,
            error: 'Bloqueo de seguridad: no está permitido suspender ni degradar al propietario (Owner).',
          });
          return;
        }

        const { data: updated, error: updateErr } = await supabase
          .from('organization_members')
          .update(patch)
          .eq('id', target.id)
          .eq('organization_id', target.organization_id)
          .select('id, organization_id, user_id, full_name, email, role, status')
          .single();

        if (updateErr || !updated) {
          res.status(500).json({
            success: false,
            error: 'No se pudo actualizar el acceso del miembro.',
          });
          return;
        }

        const actionParts: string[] = [];
        if (patch.role) actionParts.push(`rol cambiado a ${patch.role}`);
        if (patch.status) {
          actionParts.push(
            patch.status === 'suspended' ? 'acceso suspendido' : 'acceso reactivado'
          );
        }

        const { error: auditErr } = await supabase.from('audit_logs').insert({
          organization_id: target.organization_id,
          actor_type: 'system',
          actor_label: `Owner (${operator.userId.slice(0, 8)})`,
          action: `Actualizó miembro ${target.full_name} (${target.email}): ${actionParts.join(' · ')}.`,
          target_ref: `MEM-${target.id.slice(0, 8).toUpperCase()}`,
        });
        if (auditErr) {
          console.error('[team-member-update] audit_logs insert error:', auditErr.message);
        }

        res.json({ success: true, member: updated });
      } catch {
        res.status(500).json({
          success: false,
          error: 'Error actualizando permisos del equipo.',
        });
      }
    }
  );

  router.get(
    '/api/technicians/invite/:token',
    createRateLimiter(20, 15 * 60_000),
    async (req, res) => {
      try {
        const rawToken = String(req.params.token ?? '').trim();
        if (!/^[a-f0-9]{48,64}$/i.test(rawToken)) {
          res.status(400).json({ success: false, code: 'invalid', error: 'Enlace de invitación inválido.' });
          return;
        }
        const tokenHash = hashInviteToken(rawToken);
        const supabase = getSupabaseAdmin();
        let record: StoredTechnicianApplication | null = null;

        if (supabase) {
          const { data } = await supabase
            .from('technician_applications')
            .select('*')
            .eq('invite_token_hash', tokenHash)
            .maybeSingle();
          record = (data as StoredTechnicianApplication) ?? null;
        } else if (isProduction) {
          res.status(503).json({
            success: false,
            code: 'invalid',
            error: 'La verificación de invitaciones no está configurada en producción.',
          });
          return;
        } else {
          record =
            Array.from(sandboxTechApplications.values()).find(
              (a) => a.invite_token_hash && safeTokenEquals(tokenHash, a.invite_token_hash)
            ) ?? null;
        }

        if (!record) {
          res.status(404).json({ success: false, code: 'not_found', error: 'Enlace de registro no encontrado.' });
          return;
        }
        if (record.invite_used_at || record.status === 'registered') {
          res.status(410).json({ success: false, code: 'used', error: 'Este enlace de registro ya fue utilizado.' });
          return;
        }
        if (record.status !== 'approved') {
          res.status(403).json({ success: false, code: 'not_approved', error: 'Esta solicitud de ingreso no está aprobada.' });
          return;
        }
        if (record.invite_expires_at && new Date(record.invite_expires_at).getTime() < Date.now()) {
          res.status(410).json({ success: false, code: 'expired', error: 'Este enlace de registro ha expirado (72 h).' });
          return;
        }

        const assignedRole = resolveInviteAssignedRole(record);

        res.json({
          success: true,
          invite: {
            full_name: record.full_name,
            email: record.email,
            country: record.country,
            modality: record.modality,
            specialties: record.specialties,
            nda_version: record.nda_version,
            invite_expires_at: record.invite_expires_at,
            assigned_role: assignedRole,
          },
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error verificando la invitación.' });
      }
    }
  );

  router.post(
    '/api/technicians/register',
    createRateLimiter(10, 15 * 60_000),
    async (req, res) => {
      try {
        const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const confirmNda = req.body?.confirmNda === true;

        if (!/^[a-f0-9]{48,64}$/i.test(rawToken)) {
          res.status(400).json({ success: false, error: 'Token de invitación inválido.' });
          return;
        }
        if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
          res.status(400).json({
            success: false,
            error: 'La contraseña debe tener al menos 8 caracteres e incluir letras y números.',
          });
          return;
        }
        if (!confirmNda) {
          res.status(400).json({ success: false, error: 'Debes confirmar la vigencia del Acuerdo de Confidencialidad Interno.' });
          return;
        }

        const tokenHash = hashInviteToken(rawToken);
        const supabase = getSupabaseAdmin();
        let record: StoredTechnicianApplication | null = null;

        if (supabase) {
          const { data } = await supabase
            .from('technician_applications')
            .select('*')
            .eq('invite_token_hash', tokenHash)
            .maybeSingle();
          record = (data as StoredTechnicianApplication) ?? null;
        } else {
          record =
            Array.from(sandboxTechApplications.values()).find(
              (a) => a.invite_token_hash && safeTokenEquals(tokenHash, a.invite_token_hash)
            ) ?? null;
        }

        if (!record) {
          res.status(404).json({ success: false, error: 'Invitación no encontrada.' });
          return;
        }
        if (record.invite_used_at || record.status === 'registered') {
          res.status(410).json({ success: false, error: 'Este enlace ya fue utilizado.' });
          return;
        }
        if (record.status !== 'approved') {
          res.status(403).json({ success: false, error: 'Solicitud de ingreso no autorizada para registro.' });
          return;
        }
        if (record.invite_expires_at && new Date(record.invite_expires_at).getTime() < Date.now()) {
          res.status(410).json({ success: false, error: 'El enlace de registro expiró.' });
          return;
        }

        const assignedRole = resolveInviteAssignedRole(record);
        const nowIso = new Date().toISOString();
        let createdUserId: string = randomUUID();

        if (isProduction && !supabase) {
          res.status(503).json({
            success: false,
            error: 'El registro técnico seguro no está configurado en producción.',
          });
          return;
        }

        if (supabase) {
          // Consumo atómico del token de invitación (evita condición de carrera TOCTOU)
          const { data: claimedInvite, error: claimErr } = await supabase
            .from('technician_applications')
            .update({
              status: 'registered',
              invite_used_at: nowIso,
              updated_at: nowIso,
            })
            .eq('id', record.id)
            .eq('status', 'approved')
            .is('invite_used_at', null)
            .select('id')
            .maybeSingle();

          if (claimErr || !claimedInvite) {
            res.status(410).json({
              success: false,
              error: 'Este enlace de invitación ya fue utilizado o no está disponible.',
            });
            return;
          }

          const { data: authData, error: authError } = await supabase.auth.admin.createUser({
            email: record.email,
            password,
            email_confirm: true,
            user_metadata: {
              full_name: record.full_name,
              role: assignedRole,
              birth_date: record.birth_date,
              is_adult_verified: true,
              nda_version: record.nda_version,
            },
          });

          if (authError || !authData.user) {
            // Revertir consumo del token si falla la creación de usuario
            await supabase
              .from('technician_applications')
              .update({
                status: 'approved',
                invite_used_at: null,
                updated_at: new Date().toISOString(),
              })
              .eq('id', record.id);
            res.status(409).json({
              success: false,
              error: authError?.message || 'No se pudo crear la cuenta (¿el correo ya existe?).',
            });
            return;
          }
          createdUserId = authData.user.id;

          const { error: profileErr } = await supabase.from('profiles').upsert({
            id: createdUserId,
            full_name: record.full_name,
            email: record.email,
            role: 'technician',
            birth_date: record.birth_date,
            is_adult_verified: true,
            is_verified: true,
            terms_accepted_at: record.nda_accepted_at,
            terms_version: record.nda_version,
          });
          if (profileErr) {
            console.error('[complete-registration] profiles upsert error:', profileErr.message);
            res.status(500).json({ success: false, error: 'Error al persistir el perfil de operador.' });
            return;
          }

          const { error: memberErr } = await supabase.from('organization_members').upsert(
            {
              organization_id: record.organization_id,
              user_id: createdUserId,
              full_name: record.full_name,
              email: record.email,
              member_type: assignedRole === 'technician' ? 'network' : 'internal',
              role: assignedRole,
              agreed_ticket_rate_usd: assignedRole === 'technician' ? 15 : 0,
              status: 'active',
            },
            { onConflict: 'organization_id,email' }
          );
          if (memberErr) {
            console.error('[complete-registration] organization_members upsert error:', memberErr.message);
            res.status(500).json({ success: false, error: 'Error al vincular la cuenta a la organización.' });
            return;
          }

          if (assignedRole === 'technician') {
            const { error: techProfileErr } = await supabase.from('technician_profiles').upsert({
              user_id: createdUserId,
              organization_id: record.organization_id,
              full_name: record.full_name,
              email: record.email,
              specialties: record.specialties,
              availability_status: 'offline',
              accepting_requests: false,
              rating: 5.0,
              is_verified: true,
              active_sessions_count: 0,
              updated_at: nowIso,
            });
            if (techProfileErr) {
              console.error('[complete-registration] technician_profiles upsert error:', techProfileErr.message);
              res.status(500).json({ success: false, error: 'Error al crear perfil operativo del técnico.' });
              return;
            }
          }

          const { error: auditErr } = await supabase.from('audit_logs').insert({
            organization_id: record.organization_id,
            actor_type: 'technician',
            actor_label: record.full_name,
            action: `Activó cuenta de equipo (${assignedRole}) para ${record.email} mediante invitación de un solo uso.`,
            target_ref: `${assignedRole.toUpperCase().slice(0, 4)}-${createdUserId.slice(0, 8).toUpperCase()}`,
          });
          if (auditErr) {
            console.error('[complete-registration] audit_logs insert error:', auditErr.message);
          }
        } else {
          sandboxTechApplications.set(record.id, {
            ...record,
            status: 'registered',
            invite_used_at: nowIso,
            updated_at: nowIso,
          });
        }

        res.json({
          success: true,
          assignedRole,
          profile: {
            id: createdUserId,
            full_name: record.full_name,
            email: record.email,
            role: assignedRole,
            birth_date: record.birth_date,
            is_adult_verified: true,
            terms_accepted_at: record.nda_accepted_at,
            terms_version: record.nda_version,
            marketing_opt_in: false,
            subscription_status: 'none',
            created_at: nowIso,
          },
          specialties: record.specialties,
          modality: record.modality,
        });
      } catch {
        res.status(500).json({ success: false, error: 'Error completando el registro de cuenta.' });
      }
    }
  );

  router.get(
    '/api/admin/technician-applications/:id/kyc-url',
    createRateLimiter(30, 60_000),
    requireOperatorAuth,
    requireAdminOrOwnerRole,
    async (req, res) => {
      try {
        const appId = String(req.params.id ?? '').trim();
        const kind = req.query.kind === 'selfie' ? 'selfie' : 'id';
        if (!isValidUuid(appId)) {
          res.status(400).json({ ok: false, error: 'ID de solicitud inválido.' });
          return;
        }

        const supabase = getSupabaseAdmin();
        let existing: StoredTechnicianApplication | null = null;
        if (supabase) {
          const { data } = await supabase
            .from('technician_applications')
            .select('id, id_document_ref, kyc_selfie_ref')
            .eq('id', appId)
            .maybeSingle();
          existing = (data as StoredTechnicianApplication | null) ?? null;
        } else {
          existing = sandboxTechApplications.get(appId) ?? null;
        }

        if (!existing) {
          res.status(404).json({ ok: false, error: 'Solicitud no encontrada.' });
          return;
        }

        const docRef = kind === 'selfie' ? existing.kyc_selfie_ref : existing.id_document_ref;
        if (!docRef?.storage_path || docRef.storage_path.includes('..')) {
          res.status(404).json({ ok: false, error: 'Documento KYC no adjuntado en esta solicitud.' });
          return;
        }

        if (supabase) {
          const { data: signed, error: signErr } = await supabase.storage
            .from('kyc-documents')
            .createSignedUrl(docRef.storage_path, 120);
          if (signErr || !signed?.signedUrl) {
            res.status(404).json({
              ok: false,
              error: 'El archivo aún no está disponible en el bucket privado kyc-documents.',
            });
            return;
          }
          res.json({ ok: true, url: signed.signedUrl, expiresInSeconds: 120 });
          return;
        }

        res.json({
          ok: true,
          isLocalSandbox: true,
          url: `sandbox://kyc-documents/${encodeURIComponent(docRef.storage_path)}`,
        });
      } catch {
        res.status(500).json({ ok: false, error: 'No se pudo generar la URL firmada KYC.' });
      }
    }
  );
  return {
    router,
    clearSandboxApplications: () => {
      sandboxTechApplications.clear();
    },
  };
}
