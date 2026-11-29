import { useEffect, useState } from 'react';
import {
  Award,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  FileBadge2,
  FileSignature,
  Globe2,
  HardDrive,
  IdCard,
  Laptop,
  Loader2,
  Mail,
  Monitor,
  Phone,
  Printer,
  Server,
  Shield,
  ShieldCheck,
  Wifi,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabaseClient';
import { fetchApplicationKycSignedUrl } from '../../services/governanceService';
import { decideTechnicianApplication } from '../../services/technicianApplicationService';
import type {
  TechnicianApplication,
  TechnicianSpecialty,
} from '../../types/support';
import {
  formatIdentityDocumentTypeLabel,
  formatKycFileSize,
} from '../../utils/kycValidation';
import { TECHNICIAN_ASSESSMENT_QUESTIONS } from '../../utils/techEvaluation';

interface TechnicianApplicationDrawerProps {
  application: TechnicianApplication;
  onClose: () => void;
  onUpdated: (updated: TechnicianApplication, noticeText: string) => void;
}

const ALL_SPECIALTIES: TechnicianSpecialty[] = [
  'Windows & BSOD',
  'Soporte macOS',
  'Soporte Linux & Servidores',
  'Microsoft 365 & Outlook',
  'Impresoras',
  'Redes & VPN',
  'Seguridad & Malware',
  'Recuperación de Datos',
];

function getSpecialtyIcon(spec: TechnicianSpecialty) {
  switch (spec) {
    case 'Windows & BSOD':
      return Monitor;
    case 'Soporte macOS':
      return Laptop;
    case 'Soporte Linux & Servidores':
      return Server;
    case 'Microsoft 365 & Outlook':
      return Mail;
    case 'Impresoras':
      return Printer;
    case 'Redes & VPN':
      return Wifi;
    case 'Seguridad & Malware':
      return Shield;
    case 'Recuperación de Datos':
      return HardDrive;
    default:
      return Wrench;
  }
}

function computeAgeYears(birthDate?: string | null): number | null {
  if (!birthDate) return null;
  const parsed = new Date(`${birthDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const monthDiff = today.getMonth() - parsed.getMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && today.getDate() < parsed.getDate())
  ) {
    age -= 1;
  }
  return age;
}

function getRecommendationMeta(
  rec: TechnicianApplication['recommendation']
): { label: string; className: string } {
  if (rec === 'recommended_approve') {
    return {
      label: 'Recomendado para aprobación',
      className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    };
  }
  if (rec === 'manual_review') {
    return {
      label: 'Revisión manual sugerida',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    label: 'Puntaje bajo · Riesgo',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  };
}

export function TechnicianApplicationDrawer({
  application,
  onClose,
  onUpdated,
}: TechnicianApplicationDrawerProps) {
  const [approvedSpecialties, setApprovedSpecialties] = useState<
    TechnicianSpecialty[]
  >(() =>
    application.approved_specialties && application.approved_specialties.length > 0
      ? application.approved_specialties
      : application.specialties.length > 0
      ? application.specialties
      : ['Windows & BSOD']
  );
  const [kycHumanVerified, setKycHumanVerified] = useState<boolean>(
    Boolean(application.kyc_human_verified)
  );
  const [reviewNotes, setReviewNotes] = useState<string>(
    application.reviewer_notes || ''
  );
  const [decisionBusy, setDecisionBusy] = useState<'approved' | 'rejected' | null>(
    null
  );
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [kycLoadingKind, setKycLoadingKind] = useState<'id' | 'selfie' | null>(
    null
  );
  const [kycSignedUrls, setKycSignedUrls] = useState<{
    id?: { url: string; isLocalSandbox: boolean };
    selfie?: { url: string; isLocalSandbox: boolean };
  }>({});
  const [kycError, setKycError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const age = computeAgeYears(application.birth_date);
  const isAdult = age !== null ? age >= 18 : true;
  const recMeta = getRecommendationMeta(application.recommendation);
  const certFiles = Array.isArray(application.certification_files)
    ? application.certification_files
    : [];
  const languages =
    Array.isArray(application.languages) && application.languages.length > 0
      ? application.languages
      : ['ES'];
  const answerMap = application.answers ?? {};
  const hasAnswerDetails = Object.keys(answerMap).length > 0;

  const toggleApprovedSpecialty = (spec: TechnicianSpecialty) => {
    setApprovedSpecialties((prev) =>
      prev.includes(spec) ? prev.filter((item) => item !== spec) : [...prev, spec]
    );
  };

  const handleLoadKycDocument = async (kind: 'id' | 'selfie') => {
    setKycLoadingKind(kind);
    setKycError(null);
    try {
      const supabase = getSupabaseClient();
      const session = supabase
        ? (await supabase.auth.getSession()).data.session
        : null;
      const accessToken = session?.access_token ?? null;
      const refObj =
        kind === 'id' ? application.id_document_ref : application.kyc_selfie_ref;

      if (!refObj) {
        setKycError(
          kind === 'id'
            ? 'Este expediente no tiene documento de identidad adjunto.'
            : 'Este expediente no tiene selfie KYC adjunta.'
        );
        return;
      }

      if (!accessToken) {
        setKycSignedUrls((prev) => ({
          ...prev,
          [kind]: {
            url: `local://${refObj.storage_bucket}/${refObj.storage_path}`,
            isLocalSandbox: true,
          },
        }));
        return;
      }

      const res = await fetchApplicationKycSignedUrl({
        applicationId: application.id,
        kind,
        accessToken,
      });
      if (!res.ok || !res.url) {
        setKycError(res.error || 'No se pudo generar la URL firmada del bucket KYC.');
        return;
      }
      setKycSignedUrls((prev) => ({
        ...prev,
        [kind]: {
          url: res.url!,
          isLocalSandbox: Boolean(res.isLocalSandbox),
        },
      }));
    } finally {
      setKycLoadingKind(null);
    }
  };

  const handleSubmitDecision = async (decision: 'approved' | 'rejected') => {
    setDecisionError(null);
    if (decision === 'approved') {
      if (approvedSpecialties.length === 0) {
        setDecisionError(
          'Selecciona al menos 1 especialidad aprobada antes de emitir el enlace de registro.'
        );
        return;
      }
      if (!kycHumanVerified) {
        setDecisionError(
          'Confirma la casilla de validación humana KYC antes de aprobar al especialista.'
        );
        return;
      }
    }
    if (decision === 'rejected' && reviewNotes.trim().length < 5) {
      setDecisionError(
        'Indica brevemente el motivo del rechazo (mínimo 5 caracteres) para trazabilidad.'
      );
      return;
    }

    setDecisionBusy(decision);
    try {
      const res = await decideTechnicianApplication(
        application,
        decision,
        reviewNotes.trim() || undefined,
        {
          approvedSpecialties,
          kycHumanVerified,
        }
      );
      if (!res.ok) {
        setDecisionError(
          res.error || 'No se pudo registrar la decisión en este momento.'
        );
        return;
      }
      const deliveryLabel =
        res.emailDeliveryStatus === 'sent'
          ? 'Correo enviado por Gmail SMTP.'
          : res.emailDeliveryStatus === 'simulated'
          ? import.meta.env.PROD
            ? 'Enlace único (72 h) generado; envío SMTP pendiente de configuración.'
            : 'Modo simulado: enlace único (72 h) listo para copiar.'
          : 'Decisión guardada (revisa estado SMTP).';
      onUpdated(
        res.application,
        decision === 'approved'
          ? `${application.full_name} aprobado con ${approvedSpecialties.length} especialidad(es). ${deliveryLabel}`
          : `${application.full_name} marcado como no aceptado. ${deliveryLabel}`
      );
    } finally {
      setDecisionBusy(null);
    }
  };

  const handleCopyRegisterUrl = async () => {
    if (!application.debug_register_url) return;
    try {
      await navigator.clipboard.writeText(application.debug_register_url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const isPreviewableImage = (mime?: string) =>
    Boolean(mime && mime.startsWith('image/'));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kyc-drawer-title"
      data-testid="technician-application-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#0B1528]/60 backdrop-blur-[1px] flex justify-end"
    >
      <div className="bg-white w-full max-w-2xl h-full overflow-y-auto shadow-2xl border-l border-[#E5E9F2] flex flex-col">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm border-b border-[#E5E9F2] px-5 sm:px-6 py-4 flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="kyc-drawer-title"
                className="text-base sm:text-lg font-bold text-[#0B1528] truncate"
              >
                Expediente KYC · {application.full_name}
              </h2>
              <span
                className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${recMeta.className}`}
              >
                {recMeta.label}
              </span>
            </div>
            <p className="text-xs text-[#64748B] font-mono">
              ID {application.id.slice(0, 8)} · Enviado el{' '}
              {new Date(application.created_at).toLocaleDateString('es-ES', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar expediente KYC"
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-[#0B1528] hover:bg-slate-50 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="p-5 sm:p-6 space-y-6 flex-1">
          {/* 1. Datos personales y contacto */}
          <section className="rounded-2xl border border-[#E5E9F2] bg-[#FAFBFD] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1528]">
                1. Datos personales y contacto
              </h3>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${
                  isAdult
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {age !== null
                    ? isAdult
                      ? `+18 verificado (${age} años)`
                      : `Menor de 18 años (${age})`
                    : '+18 declarado'}
                </span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-1">
                <span className="text-[11px] text-slate-500">Correo electrónico</span>
                <p className="font-mono font-semibold text-[#0B1528] flex items-center gap-1.5 break-all">
                  <Mail className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>{application.email}</span>
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-1">
                <span className="text-[11px] text-slate-500">Teléfono / WhatsApp</span>
                <p className="font-mono font-semibold text-[#0B1528] flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>{application.phone || 'No registrado'}</span>
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-1">
                <span className="text-[11px] text-slate-500">País y zona horaria</span>
                <p className="font-semibold text-[#0B1528] flex items-center gap-1.5">
                  <Globe2 className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                  <span>
                    {application.country} ·{' '}
                    <span className="font-mono text-[11px]">{application.timezone}</span>
                  </span>
                </p>
              </div>
              <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-1">
                <span className="text-[11px] text-slate-500">
                  Fecha de nacimiento · Idiomas · Modalidad
                </span>
                <p className="font-semibold text-[#0B1528] flex flex-wrap items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                  <span className="font-mono">
                    {application.birth_date || 'No registrada'}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono">{languages.join('/')}</span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {application.modality === 'full_time'
                      ? 'Disponibilidad amplia'
                      : 'Disponibilidad parcial'}
                  </span>
                </p>
              </div>
            </div>
          </section>

          {/* 2. Verificación KYC */}
          <section className="rounded-2xl border border-[#E5E9F2] bg-[#FAFBFD] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1528]">
                2. Verificación KYC (Identidad + Selfie)
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-600">
                <IdCard className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                <span>
                  {formatIdentityDocumentTypeLabel(application.document_type)}:{' '}
                  <strong className="text-[#0B1528]">
                    {application.document_number || 'Sin número'}
                  </strong>
                </span>
              </span>
            </div>

            {kycError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800"
              >
                {kycError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Documento de identidad */}
              <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0B1528] flex items-center gap-1.5">
                    <FileBadge2 className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                    <span>Documento de Identidad</span>
                  </span>
                  {application.id_document_ref && (
                    <span className="text-[10px] font-mono text-slate-500">
                      {formatKycFileSize(application.id_document_ref.size_bytes)}
                    </span>
                  )}
                </div>
                {application.id_document_ref ? (
                  <>
                    <p
                      className="text-[11px] text-slate-600 truncate"
                      title={application.id_document_ref.file_name}
                    >
                      {application.id_document_ref.file_name}
                    </p>
                    <button
                      type="button"
                      disabled={kycLoadingKind === 'id'}
                      onClick={() => void handleLoadKycDocument('id')}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-[#2563EB] hover:text-white text-[#1D4ED8] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {kycLoadingKind === 'id' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Visualizar documento (URL segura 120 s)</span>
                    </button>
                    {kycSignedUrls.id && (
                      <div className="pt-1">
                        {kycSignedUrls.id.isLocalSandbox ? (
                          <p className="text-[11px] rounded-lg bg-slate-50 border border-slate-200 p-2 text-slate-600 break-all">
                            Entorno local: archivo registrado en{' '}
                            <code className="font-mono text-[10px]">
                              {application.id_document_ref.storage_bucket}/
                              {application.id_document_ref.storage_path}
                            </code>
                          </p>
                        ) : isPreviewableImage(application.id_document_ref.mime_type) ? (
                          <img
                            src={kycSignedUrls.id.url}
                            alt="Documento de identidad KYC"
                            className="w-full max-h-48 object-contain rounded-lg border border-slate-200 bg-slate-50"
                          />
                        ) : (
                          <a
                            href={kycSignedUrls.id.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Abrir PDF firmado en nueva pestaña</span>
                          </a>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-amber-800">Sin archivo adjunto</p>
                )}
              </div>

              {/* Selfie KYC */}
              <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0B1528] flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                    <span>Selfie KYC</span>
                  </span>
                  {application.kyc_selfie_ref && (
                    <span className="text-[10px] font-mono text-slate-500">
                      {formatKycFileSize(application.kyc_selfie_ref.size_bytes)}
                    </span>
                  )}
                </div>
                {application.kyc_selfie_ref ? (
                  <>
                    <p
                      className="text-[11px] text-slate-600 truncate"
                      title={application.kyc_selfie_ref.file_name}
                    >
                      {application.kyc_selfie_ref.file_name}
                    </p>
                    <button
                      type="button"
                      disabled={kycLoadingKind === 'selfie'}
                      onClick={() => void handleLoadKycDocument('selfie')}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-600 hover:text-white text-emerald-800 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {kycLoadingKind === 'selfie' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Visualizar selfie KYC (URL segura 120 s)</span>
                    </button>
                    {kycSignedUrls.selfie && (
                      <div className="pt-1">
                        {kycSignedUrls.selfie.isLocalSandbox ? (
                          <p className="text-[11px] rounded-lg bg-slate-50 border border-slate-200 p-2 text-slate-600 break-all">
                            Entorno local: selfie registrada en{' '}
                            <code className="font-mono text-[10px]">
                              {application.kyc_selfie_ref.storage_bucket}/
                              {application.kyc_selfie_ref.storage_path}
                            </code>
                          </p>
                        ) : (
                          <img
                            src={kycSignedUrls.selfie.url}
                            alt="Selfie de verificación KYC"
                            className="w-full max-h-48 object-contain rounded-lg border border-slate-200 bg-slate-50"
                          />
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-amber-800">Sin selfie adjunta</p>
                )}
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 cursor-pointer">
              <input
                type="checkbox"
                data-testid="kyc-human-verified-checkbox"
                checked={kycHumanVerified}
                onChange={(e) => setKycHumanVerified(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                <strong className="text-[#0B1528]">Validación humana KYC completada:</strong>{' '}
                confirmo que el rostro de la selfie coincide con el documento oficial, la
                identidad es legible y el aspirante es mayor de 18 años.
              </span>
            </label>
          </section>

          {/* 3. Certificaciones y especialidades solicitadas */}
          <section className="rounded-2xl border border-[#E5E9F2] bg-[#FAFBFD] p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1528]">
              3. Certificaciones y especialidades solicitadas
            </h3>
            <div className="flex flex-wrap gap-2">
              {application.specialties.map((spec) => {
                const Icon = getSpecialtyIcon(spec);
                return (
                  <span
                    key={spec}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-[#0B1528]"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                    <span>{spec}</span>
                  </span>
                );
              })}
            </div>
            <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1528]">
                <Award className="w-4 h-4 text-amber-600" aria-hidden="true" />
                <span>Certificaciones y experiencia declarada</span>
              </span>
              {certFiles.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {certFiles.map((file) => (
                    <span
                      key={file.storage_path}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700"
                    >
                      <span>{file.file_name}</span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {formatKycFileSize(file.size_bytes)}
                      </span>
                    </span>
                  ))}
                </div>
              )}
              {application.certifications ? (
                <p className="text-slate-600 leading-relaxed">
                  {application.certifications}
                </p>
              ) : (
                certFiles.length === 0 && (
                  <p className="text-slate-500">
                    No adjuntó certificaciones adicionales.
                  </p>
                )
              )}
            </div>
          </section>

          {/* 4. Desglose de Evaluación y NDA */}
          <section className="rounded-2xl border border-[#E5E9F2] bg-[#FAFBFD] p-4 space-y-3.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1528]">
              4. Desglose de Evaluación Técnica, Actitud y NDA
            </h3>

            <div className="grid grid-cols-3 gap-2.5 text-center font-mono tabular-nums">
              <div className="rounded-xl bg-white border border-slate-200 p-3">
                <span className="block text-[10px] font-sans uppercase text-slate-500">
                  Técnico
                </span>
                <strong className="text-lg text-[#0B1528]">
                  {application.technical_score}%
                </strong>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-3">
                <span className="block text-[10px] font-sans uppercase text-slate-500">
                  Actitud / NDA
                </span>
                <strong className="text-lg text-[#0B1528]">
                  {application.attitude_score}%
                </strong>
              </div>
              <div className="rounded-xl bg-[#0B1528] text-white p-3">
                <span className="block text-[10px] font-sans uppercase text-slate-300">
                  Puntaje Total
                </span>
                <strong className="text-lg">{application.total_score}%</strong>
              </div>
            </div>

            {/* Accordion 10 preguntas */}
            <details className="rounded-xl border border-slate-200 bg-white group">
              <summary className="cursor-pointer list-none px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#0B1528]">
                <span>
                  Ver respuestas del cuestionario ({TECHNICIAN_ASSESSMENT_QUESTIONS.length}{' '}
                  preguntas)
                </span>
                <ChevronDown
                  className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-100 space-y-2.5">
                {!hasAnswerDetails && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Esta solicitud fue registrada antes del desglose pregunta por pregunta; se
                    conservan los puntajes auditados ({application.technical_score}% /{' '}
                    {application.attitude_score}%).
                  </p>
                )}
                {TECHNICIAN_ASSESSMENT_QUESTIONS.map((q, idx) => {
                  const chosenId = answerMap[q.id];
                  const chosenOpt = q.options.find((opt) => opt.id === chosenId);
                  return (
                    <div
                      key={q.id}
                      className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0B1528]">
                          {idx + 1}. {q.topic}
                        </span>
                        <span className="text-[10px] uppercase font-mono text-slate-500">
                          {q.dimension === 'technical' ? 'Técnico' : 'Actitud'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600">{q.prompt}</p>
                      <p className="text-[11px] font-medium text-[#1D4ED8]">
                        Respuesta elegida:{' '}
                        {chosenOpt
                          ? `${chosenOpt.id.toUpperCase()}) ${chosenOpt.label}`
                          : 'No registrada individualmente'}
                      </p>
                    </div>
                  );
                })}
              </div>
            </details>

            {/* Sello NDA */}
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
              <span className="inline-flex items-center gap-2 font-semibold">
                <FileSignature className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>
                  Sello {application.nda_version || 'NDA-TECH-v1.0-2026'} firmado por{' '}
                  {application.nda_signed_name}
                </span>
              </span>
              <span className="font-mono text-[11px] text-emerald-800">
                {new Date(application.nda_accepted_at).toLocaleString('es-ES', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          </section>

          {/* 5. Panel de Decisión */}
          <section className="rounded-2xl border border-blue-200/80 bg-white p-4 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0B1528]">
              5. Panel de Decisión y Especialidades Aprobadas
            </h3>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                Especialidades habilitadas para este especialista ({approvedSpecialties.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {ALL_SPECIALTIES.map((spec) => {
                  const selected = approvedSpecialties.includes(spec);
                  const Icon = getSpecialtyIcon(spec);
                  return (
                    <button
                      key={spec}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleApprovedSpecialty(spec)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#2563EB]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{spec}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="kyc-drawer-review-notes"
                className="text-xs font-semibold text-slate-700 block"
              >
                Notas de auditoría / motivo de rechazo (requerido al rechazar)
              </label>
              <textarea
                id="kyc-drawer-review-notes"
                rows={2}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Ej: KYC validado correctamente; habilitado en Windows y Microsoft 365."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#0B1528] focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            {decisionError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-800"
              >
                {decisionError}
              </div>
            )}

            {application.debug_register_url && application.status === 'approved' && (
              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <span className="text-[#1D4ED8] break-all font-mono text-[11px]">
                  {application.debug_register_url}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyRegisterUrl()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1528] text-white font-semibold shrink-0 cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copiar enlace</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {application.status !== 'registered' ? (
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={decisionBusy !== null}
                  onClick={() => void handleSubmitDecision('rejected')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-600 hover:text-white text-rose-800 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {decisionBusy === 'rejected' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Rechazar</span>
                </button>
                <button
                  type="button"
                  data-testid="drawer-approve-application-btn"
                  disabled={decisionBusy !== null}
                  onClick={() => void handleSubmitDecision('approved')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {decisionBusy === 'approved' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Aprobar y generar enlace (72 h)</span>
                </button>
              </div>
            ) : (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Este especialista ya completó su incorporación y cuenta activa.</span>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
