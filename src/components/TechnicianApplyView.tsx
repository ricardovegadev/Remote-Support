import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Briefcase,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  FileBadge2,
  FileSignature,
  IdCard,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { uploadKycDocumentToStorage } from '../services/supportAdapter';
import { submitTechnicianApplicationToServer } from '../services/technicianApplicationService';
import type {
  IdentityDocumentType,
  KycFileReference,
  SpecialistLanguage,
  TechnicianApplication,
  TechnicianSpecialty,
  WorkModality,
} from '../types/support';
import {
  ASSESSMENT_DURATION_SECONDS,
  TECHNICIAN_ASSESSMENT_QUESTIONS,
} from '../utils/techEvaluation';
import { useBusinessConfig } from '../hooks/useBusinessConfig';
import {
  findSpecialistCountry,
  formatKycFileSize,
  IDENTITY_DOCUMENT_OPTIONS,
  KYC_MAX_CERTIFICATIONS,
  MAIN_IANA_TIMEZONES,
  SPECIALIST_COUNTRIES,
  SPECIALIST_LANGUAGE_OPTIONS,
} from '../utils/kycValidation';
import {
  ADULT_RESTRICTION_ERROR,
  calculateAgeFromBirthDate,
  generateUuid,
  isValidEmail,
  NDA_TECH_VERSION,
} from '../utils/ticketLogic';
import type { LegalDocTab } from './LegalDocsModal';
import { TechnicianEarningsCalculator } from './TechnicianEarningsCalculator';

interface TechnicianApplyViewProps {
  onReturnHome: () => void;
  onOpenLegalDoc: (tab: LegalDocTab) => void;
}

type ApplyStep = 1 | 2 | 3 | 4;

const SPECIALTY_OPTIONS: TechnicianSpecialty[] = [
  'Windows & BSOD',
  'Microsoft 365 & Outlook',
  'Impresoras',
  'Redes & VPN',
  'Seguridad & Malware',
  'Recuperación de Datos',
];

const STEPS: Array<{ step: ApplyStep; label: string; shortLabel: string }> = [
  { step: 1, label: 'Beneficios y Comisiones', shortLabel: 'Beneficios' },
  { step: 2, label: 'Perfil del Especialista (+18)', shortLabel: 'Perfil' },
  { step: 3, label: 'Firma NDA Interno', shortLabel: 'NDA Interno' },
  { step: 4, label: 'Evaluación (15 min)', shortLabel: 'Evaluación' },
];

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function getAdultMaxBirthDate(): string {
  const today = new Date();
  return new Date(
    Date.UTC(
      today.getUTCFullYear() - 18,
      today.getUTCMonth(),
      today.getUTCDate()
    )
  )
    .toISOString()
    .slice(0, 10);
}

export function TechnicianApplyView({
  onReturnHome,
  onOpenLegalDoc,
}: TechnicianApplyViewProps) {
  const businessConfig = useBusinessConfig();
  const [step, setStep] = useState<ApplyStep>(1);
  const [draftApplicationId] = useState<string>(() => generateUuid());

  // Step 2: Compact Identity & KYC Profile fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('Ecuador');
  const [phoneLocal, setPhoneLocal] = useState('');
  const [timezone, setTimezone] = useState(() => {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected && MAIN_IANA_TIMEZONES.some((z) => z.value === detected)) {
        return detected;
      }
      return 'America/Guayaquil';
    } catch {
      return 'America/Guayaquil';
    }
  });
  const [birthDate, setBirthDate] = useState('');
  const [documentType, setDocumentType] =
    useState<IdentityDocumentType>('cedula_dni');
  const [documentNumber, setDocumentNumber] = useState('');
  const [modality, setModality] = useState<WorkModality>('half_time');
  const [languages, setLanguages] = useState<SpecialistLanguage[]>(['ES']);
  const [specialties, setSpecialties] = useState<TechnicianSpecialty[]>([
    'Windows & BSOD',
  ]);
  const [idDocumentRef, setIdDocumentRef] = useState<KycFileReference | null>(null);
  const [kycSelfieRef, setKycSelfieRef] = useState<KycFileReference | null>(null);
  const [certificationFiles, setCertificationFiles] = useState<KycFileReference[]>([]);
  const [uploadingKind, setUploadingKind] = useState<
    'id_document' | 'kyc_selfie' | 'certification' | null
  >(null);
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});

  const idInputRef = useRef<HTMLInputElement | null>(null);
  const selfieInputRef = useRef<HTMLInputElement | null>(null);
  const certInputRef = useRef<HTMLInputElement | null>(null);

  // Step 3: Internal NDA
  const [ndaAccepted, setNdaAccepted] = useState(false);
  const [ndaSignedName, setNdaSignedName] = useState('');
  const [ndaAcceptedAt, setNdaAcceptedAt] = useState<string | null>(null);
  const [ndaError, setNdaError] = useState<string | null>(null);

  // Step 4: Timed assessment
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [secondsLeft, setSecondsLeft] = useState(ASSESSMENT_DURATION_SECONDS);
  const [autoSubmitted, setAutoSubmitted] = useState(false);
  const [submittedApplication, setSubmittedApplication] =
    useState<TechnicianApplication | null>(null);
  const [assessmentNotice, setAssessmentNotice] = useState<string | null>(null);

  const hasSubmittedRef = useRef(false);
  const answersRef = useRef(answers);
  const secondsLeftRef = useRef(secondsLeft);

  answersRef.current = answers;
  secondsLeftRef.current = secondsLeft;

  const maxBirthDate = useMemo(() => getAdultMaxBirthDate(), []);
  const selectedCountryOption = useMemo(
    () => findSpecialistCountry(country) ?? SPECIALIST_COUNTRIES[0],
    [country]
  );

  const answeredCount = useMemo(
    () =>
      TECHNICIAN_ASSESSMENT_QUESTIONS.filter(
        (q) => typeof answers[q.id] === 'string' && answers[q.id].length > 0
      ).length,
    [answers]
  );

  const clearFieldError = (field: string) => {
    setProfileErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleCountryChange = (nextCountryName: string) => {
    setCountry(nextCountryName);
    clearFieldError('country');
    const matched = findSpecialistCountry(nextCountryName);
    if (matched) {
      setTimezone(matched.defaultTimezone);
      clearFieldError('timezone');
    }
  };

  const handleBirthDateChange = (nextDate: string) => {
    setBirthDate(nextDate);
    if (!nextDate) {
      clearFieldError('birthDate');
      return;
    }
    const age = calculateAgeFromBirthDate(nextDate);
    if (age !== null && age < 18) {
      setProfileErrors((prev) => ({
        ...prev,
        birthDate: ADULT_RESTRICTION_ERROR,
      }));
    } else {
      clearFieldError('birthDate');
    }
  };

  const toggleLanguage = (lang: SpecialistLanguage) => {
    setLanguages((prev) => {
      if (prev.includes(lang)) {
        return prev.length > 1 ? prev.filter((item) => item !== lang) : prev;
      }
      return [...prev, lang];
    });
  };

  const toggleSpecialty = (item: TechnicianSpecialty) => {
    setSpecialties((prev) =>
      prev.includes(item) ? prev.filter((s) => s !== item) : [...prev, item]
    );
    clearFieldError('specialties');
  };

  const handleKycFileSelect = async (
    kind: 'id_document' | 'kyc_selfie' | 'certification',
    fileList: FileList | null
  ) => {
    const file = fileList?.[0];
    if (!file) return;
    if (
      kind === 'certification' &&
      certificationFiles.length >= KYC_MAX_CERTIFICATIONS
    ) {
      setProfileErrors((prev) => ({
        ...prev,
        certification: `Máximo ${KYC_MAX_CERTIFICATIONS} certificaciones permitidas.`,
      }));
      return;
    }

    setUploadingKind(kind);
    clearFieldError(kind);
    try {
      const result = await uploadKycDocumentToStorage(
        file,
        kind,
        draftApplicationId
      );
      if (!result.ok || !result.reference) {
        setProfileErrors((prev) => ({
          ...prev,
          [kind]: result.error || 'Archivo no válido.',
        }));
        return;
      }
      if (kind === 'id_document') {
        setIdDocumentRef(result.reference);
      } else if (kind === 'kyc_selfie') {
        setKycSelfieRef(result.reference);
      } else {
        setCertificationFiles((prev) =>
          [...prev, result.reference!].slice(0, KYC_MAX_CERTIFICATIONS)
        );
      }
    } finally {
      setUploadingKind(null);
    }
  };

  const handleContinueToNda = () => {
    const errors: Record<string, string> = {};
    if (fullName.trim().length < 3) {
      errors.fullName = 'Ingresa tu nombre y apellido completos.';
    }
    if (!isValidEmail(email)) {
      errors.email = 'Ingresa un correo electrónico válido.';
    }
    const cleanPhoneDigits = phoneLocal.replace(/[^\d]/g, '');
    if (cleanPhoneDigits.length < 7) {
      errors.phone = 'Ingresa un teléfono / WhatsApp válido.';
    }
    if (country.trim().length < 2) {
      errors.country = 'Selecciona tu país.';
    }
    if (timezone.trim().length < 2) {
      errors.timezone = 'Selecciona tu zona horaria.';
    }
    const age = calculateAgeFromBirthDate(birthDate);
    if (age === null) {
      errors.birthDate = 'Ingresa tu fecha de nacimiento (+18).';
    } else if (age < 18) {
      errors.birthDate = ADULT_RESTRICTION_ERROR;
    }
    if (documentNumber.trim().length < 5) {
      errors.documentNumber = 'Ingresa tu número de documento oficial.';
    }
    if (specialties.length === 0) {
      errors.specialties = 'Selecciona al menos una especialidad técnica.';
    }
    if (!idDocumentRef) {
      errors.id_document = 'Adjunta tu documento de identidad (máx. 4 MB).';
    }
    if (!kycSelfieRef) {
      errors.kyc_selfie = 'Adjunta tu selfie sosteniendo el documento.';
    }

    setProfileErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartAssessment = () => {
    if (!ndaAccepted) {
      setNdaError(
        `Debes leer y aceptar el Acuerdo de Confidencialidad Interno (${NDA_TECH_VERSION}) antes de iniciar la evaluación.`
      );
      return;
    }
    const cleanSigned = ndaSignedName.trim();
    if (cleanSigned.length < 3) {
      setNdaError(
        'Escribe tu nombre completo como firma nominal obligatoria del NDA interno.'
      );
      return;
    }
    const normalizedApplicant = fullName.trim().toLowerCase().replace(/\s+/g, ' ');
    const normalizedSigned = cleanSigned.toLowerCase().replace(/\s+/g, ' ');
    if (normalizedApplicant.length >= 3 && normalizedSigned !== normalizedApplicant) {
      setNdaError(
        `La firma nominal debe coincidir con tu nombre registrado (${fullName.trim()}).`
      );
      return;
    }

    setNdaError(null);
    setNdaAcceptedAt(new Date().toISOString());
    hasSubmittedRef.current = false;
    setSecondsLeft(ASSESSMENT_DURATION_SECONDS);
    setAutoSubmitted(false);
    setStep(4);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const finalizeAssessment = useCallback(
    async (triggeredByTimeout: boolean) => {
      if (hasSubmittedRef.current) return;
      hasSubmittedRef.current = true;
      setAssessmentNotice(null);

      const elapsedSeconds = Math.min(
        ASSESSMENT_DURATION_SECONDS,
        Math.max(1, ASSESSMENT_DURATION_SECONDS - secondsLeftRef.current)
      );
      const nowIso = new Date().toISOString();
      const formattedPhone = phoneLocal.trim()
        ? `${selectedCountryOption.dialCode} ${phoneLocal.trim()}`
        : '';

      const application: TechnicianApplication = {
        id: draftApplicationId,
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: formattedPhone,
        country: country.trim(),
        timezone: timezone.trim(),
        birth_date: birthDate,
        is_adult_verified: true,
        document_type: documentType,
        document_number: documentNumber.trim(),
        id_document_ref: idDocumentRef,
        kyc_selfie_ref: kycSelfieRef,
        certification_files: certificationFiles,
        languages,
        modality,
        specialties,
        certifications: certificationFiles.map((f) => f.file_name).join(', '),
        nda_accepted: true,
        nda_version: NDA_TECH_VERSION,
        nda_signed_name: ndaSignedName.trim(),
        nda_accepted_at: ndaAcceptedAt ?? nowIso,
        technical_score: 0,
        attitude_score: 0,
        total_score: 0,
        recommendation: 'manual_review',
        elapsed_seconds: elapsedSeconds,
        status: 'pending_review',
        created_at: nowIso,
      };

      const result = await submitTechnicianApplicationToServer(
        application,
        answersRef.current
      );
      if (!result.ok) {
        hasSubmittedRef.current = false;
        setAssessmentNotice(
          result.error ||
            'No se pudo enviar tu solicitud de ingreso al servidor. Intenta nuevamente.'
        );
        return;
      }

      setAutoSubmitted(triggeredByTimeout);
      setSubmittedApplication(result.application);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [
      birthDate,
      certificationFiles,
      country,
      documentNumber,
      documentType,
      draftApplicationId,
      email,
      fullName,
      idDocumentRef,
      kycSelfieRef,
      languages,
      modality,
      ndaAcceptedAt,
      ndaSignedName,
      phoneLocal,
      selectedCountryOption.dialCode,
      specialties,
      timezone,
    ]
  );

  // Countdown timer active only during Step 4 before submission
  useEffect(() => {
    if (step !== 4 || submittedApplication !== null) return;

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 0 ? 0 : prev - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [step, submittedApplication]);

  // React to countdown milestones (2-minute warning and auto-submit at 00:00)
  useEffect(() => {
    if (step !== 4 || submittedApplication !== null) return;

    if (secondsLeft === 120) {
      setAssessmentNotice(
        'Quedan 2 minutos para finalizar la evaluación. Tus respuestas marcadas se enviarán automáticamente al llegar a 00:00.'
      );
    } else if (secondsLeft === 0) {
      finalizeAssessment(true);
    }
  }, [step, submittedApplication, secondsLeft, finalizeAssessment]);

  const timerTone =
    secondsLeft <= 60
      ? 'bg-red-50 border-red-200 text-red-700'
      : secondsLeft <= 180
      ? 'bg-amber-50 border-amber-200 text-amber-900'
      : 'bg-blue-50 border-blue-200 text-[#1D4ED8]';

  const isCompactProfileStep = step === 2 && !submittedApplication;

  return (
    <section
      data-testid="technician-apply-view"
      className={`${
        isCompactProfileStep ? 'py-3 sm:py-4' : 'py-8 sm:py-12'
      } bg-[#F8FAFC] min-h-[calc(100vh-12rem)]`}
    >
      <div
        className={`max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 ${
          isCompactProfileStep ? 'space-y-3' : 'space-y-6'
        }`}
      >
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onReturnHome}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-700 hover:text-[#0B1528] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-lg px-2 py-1"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Volver al inicio</span>
          </button>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-slate-200 text-xs text-slate-600 shadow-xs">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            <span>
              <span className="font-mono">/red-especialistas</span> · Incorporación Técnica
            </span>
          </span>
        </div>

        {/* 4-Step Progress Stepper */}
        {!submittedApplication && (
          <nav aria-label="Progreso de incorporación técnica">
            <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {STEPS.map((item) => {
                const isActive = step === item.step;
                const isDone = step > item.step;
                return (
                  <li
                    key={item.step}
                    aria-current={isActive ? 'step' : undefined}
                    className={`rounded-xl px-3 ${
                      isCompactProfileStep ? 'py-1.5' : 'py-2.5'
                    } border text-xs flex items-center gap-2 transition-colors ${
                      isActive
                        ? 'bg-[#0B192C] text-white border-[#0B192C] shadow-sm'
                        : isDone
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] tabular-nums font-bold shrink-0 ${
                        isActive
                          ? 'bg-[#2563EB] text-white'
                          : isDone
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        item.step
                      )}
                    </span>
                    <span className="font-semibold truncate">
                      <span className="hidden sm:inline">{item.label}</span>
                      <span className="sm:hidden">{item.shortLabel}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </nav>
        )}

        {/* STEP 1: Independent Specialist Value Proposition, Onboarding Policies, Commission Tiers & Calculator */}
        {step === 1 && !submittedApplication && (
          <div className="space-y-6 animate-fade-up">
            <div className="bg-[#0B192C] text-white rounded-3xl p-6 sm:p-8 lg:p-10 border border-slate-800 shadow-xl space-y-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-semibold">
                <Sparkles className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
                <span>Red de Especialistas Independientes · Colaboración Bajo Demanda</span>
              </div>

              <div className="space-y-2.5 max-w-3xl">
                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white">
                  Colabora como Especialista Independiente en Remote Support 365
                </h1>
                <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                  Opera como <strong className="text-white">profesional independiente</strong>{' '}
                  sin horarios obligatorios, atiende incidencias reales en Windows, macOS,
                  Linux, Microsoft 365 o redes según tu especialidad y escala tu participación
                  mensual del{' '}
                  <strong className="text-emerald-300">
                    {businessConfig.commissionTiers[0]?.commissionPercent ?? 65}% al{' '}
                    {businessConfig.commissionTiers[
                      businessConfig.commissionTiers.length - 1
                    ]?.commissionPercent ?? 85}
                    %
                  </strong>{' '}
                  sobre el neto de cada ticket resuelto.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="rounded-xl bg-[#0F172A] border border-slate-800 p-4 space-y-1">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <Briefcase className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                    <span>Autonomía Profesional</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Elige tu nivel de disponibilidad independiente (parcial o amplia) sin
                    jornadas laborales impuestas y con enrutamiento por especialidad y SO.
                  </p>
                </div>
                <div className="rounded-xl bg-[#0F172A] border border-slate-800 p-4 space-y-1">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-300">
                    <Award className="w-4 h-4 text-[#60A5FA]" aria-hidden="true" />
                    <span>Comisión Progresiva sobre Neto</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Liquidación clara sobre el monto neto tras comisión de pasarela y costo
                    operativo por ticket. Simula tu ganancia abajo.
                  </p>
                </div>
                <div className="rounded-xl bg-[#0F172A] border border-slate-800 p-4 space-y-1">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <Lock className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                    <span>Cumplimiento, KYC y Auditoría</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Verificación de identidad (+18), período de prueba supervisado, firma del{' '}
                    <span className="font-mono">{NDA_TECH_VERSION}</span> y política de
                    auditoría de sesión.
                  </p>
                </div>
              </div>
            </div>

            {/* Onboarding, KYC, Supervised Trial & Session Recording/Audit Policy */}
            <div
              data-testid="tech-onboarding-requirements"
              className="bg-white rounded-3xl shadow-sm border border-slate-200/80 p-6 sm:p-8 space-y-5"
            >
              <div>
                <p className="text-xs font-semibold text-[#2563EB] tracking-wide">
                  Proceso de verificación y estándar operativo
                </p>
                <h2 className="text-xl font-bold text-[#0B192C] mt-0.5">
                  Requisitos de ingreso y políticas de sesión para especialistas independientes
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0B192C]">
                    <span className="w-6 h-6 rounded-lg bg-blue-50 text-[#1D4ED8] tabular-nums flex items-center justify-center">
                      1
                    </span>
                    <span>Verificación de identidad (KYC)</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Antes de recibir acceso remoto real, validamos mayoría de edad (+18),
                    documento oficial de identidad y titularidad de cuenta para cobros.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0B192C]">
                    <span className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-800 tabular-nums flex items-center justify-center">
                      2
                    </span>
                    <span>Período de prueba supervisado</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Tus primeras sesiones operan bajo acompañamiento y revisión técnica de
                    coordinación para validar tiempos de respuesta, trato y resolución efectiva.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0B192C]">
                    <span className="w-6 h-6 rounded-lg bg-slate-200 text-[#0B192C] tabular-nums flex items-center justify-center">
                      3
                    </span>
                    <span>Grabación y auditoría de sesión</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Las sesiones de soporte pueden quedar sujetas a registro de eventos y
                    auditoría técnica para control de calidad, prevención de fraude y
                    respaldo de garantías; está prohibido al técnico grabar o retener copias
                    locales.
                  </p>
                </div>
              </div>
            </div>

            {/* Commission Tiers Table / Grid + Interactive Calculator */}
            <div
              data-testid="commission-tiers-grid"
              className="bg-white rounded-3xl shadow-xl shadow-slate-200/60 border border-slate-200/80 p-6 sm:p-8 space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-emerald-700 tracking-wide">
                    Esquema transparente de compensación sobre neto
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-[#0B192C] mt-0.5">
                    Tramos de comisión por volumen resuelto (
                    {businessConfig.commissionTiers[0]?.commissionPercent ?? 65}% –{' '}
                    {businessConfig.commissionTiers[
                      businessConfig.commissionTiers.length - 1
                    ]?.commissionPercent ?? 85}
                    %)
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs tabular-nums font-semibold text-[#1D4ED8] bg-blue-50 border border-blue-200 px-3 py-1 rounded-lg self-start sm:self-auto">
                  {businessConfig.commissionTiers.length} niveles mensuales
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {businessConfig.commissionTiers.map((tier) => {
                  const isElite = tier.id === 'elite';
                  return (
                    <div
                      key={tier.id}
                      data-testid={`commission-tier-${tier.id}`}
                      className={`rounded-2xl p-5 border flex flex-col justify-between gap-3 ${
                        isElite
                          ? 'bg-[#0B192C] text-white border-[#2563EB] shadow-md'
                          : 'bg-[#F8FAFC] text-[#0B192C] border-slate-200'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-bold uppercase tracking-wider ${
                              isElite ? 'text-emerald-300' : 'text-slate-600'
                            }`}
                          >
                            {tier.label}
                          </span>
                          {isElite && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/30 text-[10px] font-semibold text-emerald-300">
                              Máximo nivel
                            </span>
                          )}
                        </div>
                        <p className="text-3xl font-extrabold font-display tabular-nums">
                          {tier.commissionPercent}%
                        </p>
                        <p
                          className={`text-xs tabular-nums font-semibold ${
                            isElite ? 'text-blue-200' : 'text-[#1D4ED8]'
                          }`}
                        >
                          {tier.rangeLabel}
                        </p>
                      </div>
                      <p
                        className={`text-xs leading-relaxed ${
                          isElite ? 'text-slate-300' : 'text-slate-600'
                        }`}
                      >
                        {tier.description}
                      </p>
                    </div>
                  );
                })}
              </div>

              <TechnicianEarningsCalculator />

              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3.5 leading-relaxed">
                <strong>Nota de transparencia y condiciones de pago:</strong> La colaboración se
                realiza bajo modalidad de <strong>contratista independiente</strong>. El porcentaje
                de comisión ({businessConfig.commissionTiers.map((t) => `${t.commissionPercent}%`).join(' / ')}) se aplica estrictamente sobre el{' '}
                <strong>ingreso neto de cada incidencia confirmada</strong> tras descontar la
                comisión de la pasarela de pago (referencia:{' '}
                <span className="tabular-nums font-medium">
                  Stripe/Google Pay 2.9% + $0.30 USD · PayPal 5.4% + $0.30 USD
                </span>
                ; si la retención se anula por no resolución, no genera comisión). Tras la{' '}
                <strong>confirmación del cliente</strong> (o auto-captura a las 48 h), cada ingreso
                pasa por una <strong>custodia de garantía de 48 horas</strong> y se paga en{' '}
                <strong>lotes semanales</strong>. Requisitos obligatorios: mayor de 18 años (+18),
                verificación de identidad (KYC), período supervisado, firma del NDA interno (
                <span className="font-mono">{NDA_TECH_VERSION}</span>) y evaluación cronometrada de
                15 minutos.
              </p>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onOpenLegalDoc('nda')}
                  className="text-xs font-semibold text-[#2563EB] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded"
                >
                  Revisar Acuerdo de Confidencialidad ({NDA_TECH_VERSION})
                </button>

                <button
                  type="button"
                  data-testid="tech-apply-start-btn"
                  onClick={() => {
                    setStep(2);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold shadow-md shadow-blue-600/20 active:scale-[0.99] transition-all"
                >
                  <span>Unirte a la red</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Compact 1-Screen Specialist Identity & KYC Form */}
        {step === 2 && !submittedApplication && (
          <div
            data-testid="specialist-profile-kyc-card"
            className="bg-white rounded-2xl shadow-lg shadow-slate-200/60 border border-slate-200/80 p-4 sm:p-5 space-y-3 animate-fade-up"
          >
            {/* Compact Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div>
                <p className="text-[11px] font-semibold text-emerald-700 tracking-wide">
                  Paso 2 de 4 · Perfil del Especialista & Verificación KYC (+18)
                </p>
                <h2 className="text-lg sm:text-xl font-bold text-[#0B192C] leading-tight">
                  Identidad, disponibilidad y documentación oficial
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200/80 text-[11px] font-medium text-[#1D4ED8]">
                <IdCard className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Validación KYC requerida</span>
              </span>
            </div>

            {/* Compact 3-Column Grid (Rows 1–3) */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
              {/* Row 1, Col 1: Nombre completo */}
              <div>
                <label
                  htmlFor="tech-full-name"
                  className="block text-[11px] font-semibold text-[#0B192C] mb-1"
                >
                  Nombre completo *
                </label>
                <input
                  id="tech-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    clearFieldError('fullName');
                  }}
                  placeholder="Ej. Carlos Mendoza Herrera"
                  className="w-full h-9 sm:h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B192C] focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                />
                {profileErrors.fullName && (
                  <p role="alert" className="text-[11px] text-red-700 mt-0.5 leading-tight">
                    {profileErrors.fullName}
                  </p>
                )}
              </div>

              {/* Row 1, Col 2: Correo electrónico */}
              <div>
                <label
                  htmlFor="tech-email"
                  className="block text-[11px] font-semibold text-[#0B192C] mb-1"
                >
                  Correo electrónico *
                </label>
                <input
                  id="tech-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearFieldError('email');
                  }}
                  placeholder="tu.nombre@dominio.com"
                  className="w-full h-9 sm:h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B192C] focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                />
                {profileErrors.email && (
                  <p role="alert" className="text-[11px] text-red-700 mt-0.5 leading-tight">
                    {profileErrors.email}
                  </p>
                )}
              </div>

              {/* Row 1, Col 3: Teléfono / WhatsApp con prefijo automático */}
              <div>
                <label
                  htmlFor="tech-phone"
                  className="block text-[11px] font-semibold text-[#0B192C] mb-1"
                >
                  Número de contacto / WhatsApp *
                </label>
                <div className="flex items-center h-9 sm:h-10 rounded-xl border border-slate-200 bg-white overflow-hidden focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-500/20">
                  <span
                    data-testid="tech-phone-prefix"
                    className="h-full inline-flex items-center px-2.5 bg-slate-50 border-r border-slate-200 text-xs font-mono font-semibold text-slate-700 shrink-0"
                  >
                    {selectedCountryOption.dialCode}
                  </span>
                  <input
                    id="tech-phone"
                    type="tel"
                    inputMode="tel"
                    value={phoneLocal}
                    onChange={(e) => {
                      setPhoneLocal(e.target.value);
                      clearFieldError('phone');
                    }}
                    placeholder="99 123 4567"
                    className="w-full h-full px-2.5 text-sm font-mono text-[#0B192C] bg-transparent border-0 focus:outline-none"
                  />
                </div>
                {profileErrors.phone && (
                  <p role="alert" className="text-[11px] text-red-700 mt-0.5 leading-tight">
                    {profileErrors.phone}
                  </p>
                )}
              </div>

              {/* Row 2, Col 1: Selector de País */}
              <div>
                <label
                  htmlFor="tech-country"
                  className="block text-[11px] font-semibold text-[#0B192C] mb-1"
                >
                  País de residencia *
                </label>
                <select
                  id="tech-country"
                  value={country}
                  onChange={(e) => handleCountryChange(e.target.value)}
                  className="w-full h-9 sm:h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B192C] focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                >
                  {SPECIALIST_COUNTRIES.map((item) => (
                    <option key={item.code} value={item.name}>
                      {item.name} ({item.dialCode})
                    </option>
                  ))}
                </select>
                {profileErrors.country && (
                  <p role="alert" className="text-[11px] text-red-700 mt-0.5 leading-tight">
                    {profileErrors.country}
                  </p>
                )}
              </div>

              {/* Row 2, Col 2: Selector de Zona Horaria */}
              <div>
                <label
                  htmlFor="tech-timezone"
                  className="block text-[11px] font-semibold text-[#0B192C] mb-1"
                >
                  Zona horaria *
                </label>
                <select
                  id="tech-timezone"
                  value={timezone}
                  onChange={(e) => {
                    setTimezone(e.target.value);
                    clearFieldError('timezone');
                  }}
                  className="w-full h-9 sm:h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B192C] focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                >
                  {MAIN_IANA_TIMEZONES.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
                {profileErrors.timezone && (
                  <p role="alert" className="text-[11px] text-red-700 mt-0.5 leading-tight">
                    {profileErrors.timezone}
                  </p>
                )}
              </div>

              {/* Row 2, Col 3: Fecha de Nacimiento (+18 obligatorio) */}
              <div>
                <label
                  htmlFor="tech-birth-date"
                  className="block text-[11px] font-semibold text-[#0B192C] mb-1"
                >
                  Fecha de nacimiento (+18 obligatorio) *
                </label>
                <input
                  id="tech-birth-date"
                  type="date"
                  max={maxBirthDate}
                  value={birthDate}
                  onChange={(e) => handleBirthDateChange(e.target.value)}
                  className="w-full h-9 sm:h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B192C] focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                />
                {profileErrors.birthDate && (
                  <p role="alert" className="text-[11px] text-red-700 mt-0.5 leading-tight">
                    {profileErrors.birthDate}
                  </p>
                )}
              </div>

              {/* Row 3, Col 1: Tipo de Documento */}
              <div>
                <label
                  htmlFor="tech-doc-type"
                  className="block text-[11px] font-semibold text-[#0B192C] mb-1"
                >
                  Tipo de documento *
                </label>
                <select
                  id="tech-doc-type"
                  value={documentType}
                  onChange={(e) =>
                    setDocumentType(e.target.value as IdentityDocumentType)
                  }
                  className="w-full h-9 sm:h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#0B192C] focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                >
                  {IDENTITY_DOCUMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Row 3, Col 2: Número de Documento */}
              <div>
                <label
                  htmlFor="tech-doc-number"
                  className="block text-[11px] font-semibold text-[#0B192C] mb-1"
                >
                  Número de documento *
                </label>
                <input
                  id="tech-doc-number"
                  type="text"
                  maxLength={40}
                  value={documentNumber}
                  onChange={(e) => {
                    setDocumentNumber(e.target.value);
                    clearFieldError('documentNumber');
                  }}
                  placeholder={
                    documentType === 'passport'
                      ? 'Ej. A12345678'
                      : 'Ej. 0912345678'
                  }
                  className="w-full h-9 sm:h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-mono text-[#0B192C] focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                />
                {profileErrors.documentNumber && (
                  <p role="alert" className="text-[11px] text-red-700 mt-0.5 leading-tight">
                    {profileErrors.documentNumber}
                  </p>
                )}
              </div>

              {/* Row 3, Col 3: Disponibilidad bajo demanda + Idiomas */}
              <div className="md:col-span-2 lg:col-span-1">
                <span className="block text-[11px] font-semibold text-[#0B192C] mb-1">
                  Disponibilidad bajo demanda * · Idiomas
                </span>
                <div className="flex items-center gap-1.5 h-9 sm:h-10">
                  <div
                    role="radiogroup"
                    aria-label="Disponibilidad bajo demanda"
                    className="flex-1 grid grid-cols-2 gap-1 h-full p-0.5 rounded-xl border border-slate-200 bg-slate-50"
                  >
                    {(
                      [
                        { id: 'half_time', label: 'Parcial' },
                        { id: 'full_time', label: 'Amplia' },
                      ] as const
                    ).map((opt) => {
                      const selected = modality === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setModality(opt.id)}
                          className={`rounded-lg text-xs font-semibold transition-all ${
                            selected
                              ? 'bg-[#2563EB] text-white shadow-xs'
                              : 'text-slate-600 hover:text-[#0B192C]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    role="group"
                    aria-label="Idiomas de atención"
                    className="inline-flex items-center gap-1 h-full shrink-0"
                  >
                    {SPECIALIST_LANGUAGE_OPTIONS.map((lang) => {
                      const active = languages.includes(lang.code);
                      return (
                        <button
                          key={lang.code}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleLanguage(lang.code)}
                          className={`h-full px-2.5 rounded-xl border text-xs font-mono font-bold transition-colors ${
                            active
                              ? 'bg-[#0B1528] text-white border-[#0B1528]'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {lang.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Row 4: Compact Specialties Strip */}
            <div className="space-y-1.5 pt-0.5">
              <span className="block text-[11px] font-semibold text-[#0B192C]">
                Especialidades técnicas *
              </span>
              <div className="flex flex-wrap gap-1.5">
                {SPECIALTY_OPTIONS.map((item) => {
                  const active = specialties.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleSpecialty(item)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-[#0B1528] text-white border-[#0B1528]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Wrench className="w-3 h-3" aria-hidden="true" />
                      <span>{item}</span>
                    </button>
                  );
                })}
              </div>
              {profileErrors.specialties && (
                <p role="alert" className="text-[11px] text-red-700">
                  {profileErrors.specialties}
                </p>
              )}
            </div>

            {/* Row 5: Compact KYC Validation & Certifications (3 inline cards) */}
            <div className="space-y-1.5 pt-0.5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {/* KYC Card 1: Documento de identidad */}
                <div
                  className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition-colors ${
                    idDocumentRef
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : profileErrors.id_document
                      ? 'border-red-300 bg-red-50/30'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0B192C] flex items-center gap-1.5">
                        <FileBadge2 className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                        <span className="truncate">Documento de identidad *</span>
                      </p>
                      <p className="text-[10px] text-slate-600 mt-0.5">
                        Anverso · PDF, JPG o PNG (máx. 4 MB)
                      </p>
                    </div>
                  </div>

                  <input
                    ref={idInputRef}
                    data-testid="kyc-id-input"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    className="sr-only"
                    onChange={(e) => {
                      void handleKycFileSelect('id_document', e.target.files);
                      e.target.value = '';
                    }}
                  />

                  {idDocumentRef ? (
                    <div
                      data-testid="kyc-id-pill"
                      className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 text-[11px]"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0 text-emerald-800 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
                        <span className="truncate">{idDocumentRef.file_name}</span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          ({formatKycFileSize(idDocumentRef.size_bytes)})
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-label="Quitar documento de identidad"
                        onClick={() => setIdDocumentRef(null)}
                        className="p-0.5 text-slate-400 hover:text-red-600 rounded shrink-0"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={uploadingKind === 'id_document'}
                      onClick={() => idInputRef.current?.click()}
                      className="w-full h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-semibold text-[#0B192C] transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                      <span>
                        {uploadingKind === 'id_document'
                          ? 'Validando...'
                          : 'Subir documento'}
                      </span>
                    </button>
                  )}
                  {profileErrors.id_document && (
                    <p role="alert" className="text-[10px] text-red-700 leading-tight">
                      {profileErrors.id_document}
                    </p>
                  )}
                </div>

                {/* KYC Card 2: Selfie sosteniendo documento */}
                <div
                  className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 transition-colors ${
                    kycSelfieRef
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : profileErrors.kyc_selfie
                      ? 'border-red-300 bg-red-50/30'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0B192C] flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                      <span className="truncate">Selfie con documento *</span>
                    </p>
                    <p className="text-[10px] text-slate-600 mt-0.5">
                      Rostro y documento legibles · JPG/PNG (máx. 4 MB)
                    </p>
                  </div>

                  <input
                    ref={selfieInputRef}
                    data-testid="kyc-selfie-input"
                    type="file"
                    accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                    className="sr-only"
                    onChange={(e) => {
                      void handleKycFileSelect('kyc_selfie', e.target.files);
                      e.target.value = '';
                    }}
                  />

                  {kycSelfieRef ? (
                    <div
                      data-testid="kyc-selfie-pill"
                      className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 text-[11px]"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0 text-emerald-800 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
                        <span className="truncate">{kycSelfieRef.file_name}</span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          ({formatKycFileSize(kycSelfieRef.size_bytes)})
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-label="Quitar selfie KYC"
                        onClick={() => setKycSelfieRef(null)}
                        className="p-0.5 text-slate-400 hover:text-red-600 rounded shrink-0"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={uploadingKind === 'kyc_selfie'}
                      onClick={() => selfieInputRef.current?.click()}
                      className="w-full h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-semibold text-[#0B192C] transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                      <span>
                        {uploadingKind === 'kyc_selfie'
                          ? 'Validando...'
                          : 'Adjuntar selfie KYC'}
                      </span>
                    </button>
                  )}
                  {profileErrors.kyc_selfie && (
                    <p role="alert" className="text-[10px] text-red-700 leading-tight">
                      {profileErrors.kyc_selfie}
                    </p>
                  )}
                </div>

                {/* KYC Card 3: Certificaciones (Opcional · Máx. 2) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 flex flex-col justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0B192C] flex items-center gap-1.5">
                      <Award className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                      <span className="truncate">Certificaciones (Opcional)</span>
                    </p>
                    <p className="text-[10px] text-slate-600 mt-0.5">
                      Máx. 2 archivos · PDF, JPG o PNG (máx. 4 MB c/u)
                    </p>
                  </div>

                  <input
                    ref={certInputRef}
                    data-testid="kyc-cert-input"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    className="sr-only"
                    onChange={(e) => {
                      void handleKycFileSelect('certification', e.target.files);
                      e.target.value = '';
                    }}
                  />

                  <div className="space-y-1">
                    {certificationFiles.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {certificationFiles.map((cert) => (
                          <span
                            key={cert.storage_path}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10px] font-semibold text-emerald-800 max-w-full"
                          >
                            <Check className="w-3 h-3 text-[#10B981] shrink-0" aria-hidden="true" />
                            <span className="truncate max-w-[110px]">{cert.file_name}</span>
                            <button
                              type="button"
                              aria-label={`Quitar certificado ${cert.file_name}`}
                              onClick={() =>
                                setCertificationFiles((prev) =>
                                  prev.filter((item) => item.storage_path !== cert.storage_path)
                                )
                              }
                              className="text-slate-400 hover:text-red-600"
                            >
                              <X className="w-3 h-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    {certificationFiles.length < KYC_MAX_CERTIFICATIONS && (
                      <button
                        type="button"
                        disabled={uploadingKind === 'certification'}
                        onClick={() => certInputRef.current?.click()}
                        className="w-full h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-semibold text-[#0B192C] transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                        <span>
                          {certificationFiles.length === 0
                            ? 'Subir certificado (0/2)'
                            : 'Añadir otro (1/2)'}
                        </span>
                      </button>
                    )}
                  </div>
                  {profileErrors.certification && (
                    <p role="alert" className="text-[10px] text-red-700 leading-tight">
                      {profileErrors.certification}
                    </p>
                  )}
                </div>
              </div>

              {/* Privacy micro-note */}
              <p className="text-[11px] text-slate-600 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>
                  Documentación KYC cifrada en almacenamiento privado · Uso exclusivo para validación de identidad (LOPDP/GDPR).
                </span>
              </p>
            </div>

            {/* Footer Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B192C] bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Volver a beneficios</span>
              </button>

              <button
                type="button"
                data-testid="tech-apply-to-nda-btn"
                onClick={handleContinueToNda}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold shadow-md shadow-blue-600/20 transition-all"
              >
                <span>Continuar a firma NDA</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Internal Technician NDA (NDA-TECH-v1.0-2026) */}
        {step === 3 && !submittedApplication && (
          <div className="bg-white rounded-3xl shadow-xl shadow-slate-200/60 border border-slate-200/80 p-6 sm:p-8 space-y-6 animate-fade-up">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-700 tracking-wide">
                  Paso 3 de 4 · Obligatorio antes de la evaluación
                </p>
                <h2 className="text-xl sm:text-2xl font-bold text-[#0B192C] mt-0.5">
                  Acuerdo de Confidencialidad Interno para Técnicos
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-mono font-semibold text-emerald-800">
                <FileSignature className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{NDA_TECH_VERSION}</span>
              </span>
            </div>

            <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-5 space-y-3">
              <p className="text-xs font-bold text-emerald-950">
                Resumen vinculante de tus obligaciones de confidencialidad y condiciones de pago:
              </p>
              <ul className="space-y-2 text-xs text-slate-700 leading-relaxed list-disc pl-5">
                <li>
                  <strong>Confidencialidad absoluta:</strong> reserva estricta sobre datos
                  de clientes, tickets, pantallas visibles y procesos internos de Remote
                  Support 365.
                </li>
                <li>
                  <strong>Cero solicitud de credenciales:</strong> prohibido solicitar
                  contraseñas personales, códigos 2FA, PINs o datos bancarios.
                </li>
                <li>
                  <strong>Auditoría de sesión y cero retención local:</strong> las sesiones
                  técnicas están sujetas a registro de auditoría y verificación de calidad;
                  queda prohibido al técnico grabar pantallas por cuenta propia o retener
                  archivos del cliente.
                </li>
                <li>
                  <strong>Verificación KYC y período supervisado:</strong> el especialista
                  acepta la verificación de identidad (+18) y completar sus primeras sesiones
                  bajo supervisión de coordinación técnica.
                </li>
                <li>
                  <strong>Cláusula de no elusión (Non-Circumvention):</strong> prohibido
                  contactar o cobrar por fuera de la plataforma a clientes conocidos vía
                  Remote Support 365.
                </li>
                <li>
                  <strong>Contratista independiente, cálculo neto y liquidación semanal:</strong>{' '}
                  el especialista actúa como prestador independiente; su comisión se calcula sobre
                  el <strong>ingreso neto tras comisiones de pasarela</strong>, tras la{' '}
                  <strong>confirmación del cliente</strong> y una{' '}
                  <strong>custodia de garantía de 48 horas</strong>, con liquidación mediante{' '}
                  <strong>lotes semanales</strong>.
                </li>
              </ul>

              <div className="pt-1">
                <button
                  type="button"
                  data-testid="tech-apply-read-nda-btn"
                  onClick={() => onOpenLegalDoc('nda')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-300 text-xs font-semibold text-emerald-900 transition-colors"
                >
                  <FileSignature className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Leer texto completo del NDA Interno ({NDA_TECH_VERSION})</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-4">
              <div className="flex items-start gap-3">
                <input
                  id="tech-nda-accepted"
                  type="checkbox"
                  checked={ndaAccepted}
                  onChange={(e) => {
                    setNdaAccepted(e.target.checked);
                    if (ndaError) setNdaError(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB] cursor-pointer"
                />
                <label
                  htmlFor="tech-nda-accepted"
                  className="text-xs text-slate-700 leading-relaxed cursor-pointer"
                >
                  Declaro haber leído y aceptado íntegramente el{' '}
                  <strong>
                    Acuerdo de Confidencialidad Interno para Técnicos ({NDA_TECH_VERSION})
                  </strong>
                  , comprendiendo que su incumplimiento conlleva la desvinculación inmediata
                  de Remote Support 365. *
                </label>
              </div>

              <div>
                <label
                  htmlFor="tech-nda-signature"
                  className="block text-xs font-semibold text-[#0B192C] mb-1.5"
                >
                  Firma nominal obligatoria (escribe tu nombre completo: {fullName.trim()}) *
                </label>
                <input
                  id="tech-nda-signature"
                  type="text"
                  value={ndaSignedName}
                  onChange={(e) => {
                    setNdaSignedName(e.target.value);
                    if (ndaError) setNdaError(null);
                  }}
                  placeholder={fullName.trim() || 'Escribe tu nombre completo'}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base sm:text-sm text-[#0B192C] bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-[#2563EB]"
                />
                <p className="text-[11px] text-slate-500 mt-1.5 font-mono">
                  Sello electrónico al firmar: {NDA_TECH_VERSION} ·{' '}
                  {new Date().toISOString().slice(0, 10)}
                </p>
              </div>

              {ndaError && (
                <p
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{ndaError}</span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#0B192C] bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition-colors"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Editar perfil</span>
              </button>

              <button
                type="button"
                data-testid="tech-apply-start-exam-btn"
                onClick={handleStartAssessment}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold shadow-md shadow-blue-600/20 transition-all"
              >
                <span>Firmar NDA e iniciar evaluación (15:00)</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: Timed Assessment (15 minutes) */}
        {step === 4 && !submittedApplication && (
          <div className="space-y-5 animate-fade-up">
            {/* Sticky Countdown & Progress Bar */}
            <div className="sticky top-20 z-20 bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200 shadow-md p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-bold text-[#0B192C]">
                  Evaluación Técnica y de Confidencialidad (10 preguntas)
                </p>
                <p className="text-xs text-slate-600">
                  Respondidas:{' '}
                  <strong className="font-mono text-[#0B192C]">
                    {answeredCount}/{TECHNICIAN_ASSESSMENT_QUESTIONS.length}
                  </strong>
                </p>
              </div>

              <div
                data-testid="assessment-countdown"
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border font-mono tabular-nums text-sm font-bold ${timerTone}`}
              >
                <Clock className="w-4 h-4" aria-hidden="true" />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
            </div>

            {assessmentNotice && (
              <div
                role="status"
                aria-live="polite"
                className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{assessmentNotice}</span>
              </div>
            )}

            <div className="space-y-4">
              {TECHNICIAN_ASSESSMENT_QUESTIONS.map((question, index) => {
                const selectedOptionId = answers[question.id];
                return (
                  <div
                    key={question.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#0B192C]">
                        Pregunta {index + 1} de {TECHNICIAN_ASSESSMENT_QUESTIONS.length}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          question.dimension === 'technical'
                            ? 'bg-blue-50 text-[#1D4ED8] border-blue-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        {question.topic}
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-[#0B192C] leading-relaxed">
                      {question.prompt}
                    </p>

                    <div
                      role="radiogroup"
                      aria-label={`Opciones para pregunta ${index + 1}`}
                      className="space-y-2"
                    >
                      {question.options.map((option) => {
                        const checked = selectedOptionId === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            onClick={() =>
                              setAnswers((prev) => ({
                                ...prev,
                                [question.id]: option.id,
                              }))
                            }
                            className={`w-full text-left rounded-xl border px-4 py-3 text-xs sm:text-sm leading-relaxed flex items-start gap-3 transition-all ${
                              checked
                                ? 'border-[#2563EB] bg-blue-50/70 text-[#0B192C] font-medium ring-1 ring-[#2563EB]'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span
                              className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center text-[11px] font-mono font-bold shrink-0 ${
                                checked
                                  ? 'bg-[#2563EB] border-[#2563EB] text-white'
                                  : 'border-slate-300 text-slate-500'
                              }`}
                            >
                              {option.id.toUpperCase()}
                            </span>
                            <span>{option.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-slate-600">
                Al enviar tu evaluación se calculará tu pre-calificación técnica y de
                actitud/NDA para revisión del equipo de Remote Support 365.
              </p>
              <button
                type="button"
                data-testid="tech-apply-submit-exam-btn"
                onClick={() => finalizeAssessment(false)}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold shadow-md shadow-blue-600/20 transition-all"
              >
                <UserCheck className="w-4 h-4" aria-hidden="true" />
                <span>Enviar evaluación y completar registro</span>
              </button>
            </div>
          </div>
        )}

        {/* CONFIRMATION SCREEN */}
        {submittedApplication && (
          <div
            data-testid="tech-apply-confirmation"
            className="bg-white rounded-3xl shadow-xl shadow-slate-200/60 border border-slate-200/80 p-6 sm:p-8 space-y-6 animate-fade-up"
          >
            <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-4">
              <CheckCircle2
                className="w-7 h-7 text-emerald-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <h2 className="text-lg sm:text-xl font-bold text-emerald-950">
                  ¡Registro de especialistas y evaluación completados!
                </h2>
                <p className="text-xs sm:text-sm text-emerald-900 leading-relaxed">
                  {autoSubmitted
                    ? 'El tiempo de 15 minutos finalizó y enviamos automáticamente las respuestas completadas. '
                    : ''}
                  Nuestro equipo revisará tu perfil y te enviará la respuesta oficial a{' '}
                  <strong className="font-mono">{submittedApplication.email}</strong>.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-1">
                <p className="text-xs text-slate-600">Puntaje Técnico</p>
                <p className="text-2xl font-extrabold font-display tabular-nums text-[#0B192C]">
                  {submittedApplication.technical_score}%
                </p>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-1">
                <p className="text-xs text-slate-600">Actitud y Confidencialidad</p>
                <p className="text-2xl font-extrabold font-display tabular-nums text-emerald-800">
                  {submittedApplication.attitude_score}%
                </p>
              </div>
              <div className="rounded-2xl bg-[#0B192C] text-white border border-slate-800 p-4 space-y-1">
                <p className="text-xs text-slate-300">Puntaje Global</p>
                <p className="text-2xl font-extrabold font-display tabular-nums text-white">
                  {submittedApplication.total_score}%
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-700 space-y-1.5">
              <p>
                <strong>Referencia de registro:</strong>{' '}
                <span className="font-mono text-[#0B192C]">
                  {submittedApplication.id.slice(0, 8).toUpperCase()}
                </span>
              </p>
              <p>
                <strong>Especialista:</strong> {submittedApplication.full_name} ·{' '}
                {submittedApplication.modality === 'full_time'
                  ? 'Disponibilidad amplia independiente'
                  : 'Disponibilidad parcial independiente'}
              </p>
              <p>
                <strong>NDA firmado:</strong>{' '}
                <span className="font-mono">{submittedApplication.nda_version}</span> por{' '}
                <em>{submittedApplication.nda_signed_name}</em> (
                {submittedApplication.nda_accepted_at.slice(0, 19).replace('T', ' ')} UTC)
              </p>
              <p className="inline-flex items-center gap-1.5 text-slate-600 pt-1">
                <Mail className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
                <span>
                  {submittedApplication.status === 'approved' ? (
                    <>
                      Estado actual: <strong className="text-emerald-700">Aprobado</strong>.
                      Enviamos a tu correo un enlace único de un solo uso para completar tu
                      registro.
                    </>
                  ) : submittedApplication.status === 'rejected' ? (
                    <>
                      Estado actual: <strong className="text-slate-800">No aprobado</strong>.
                      Enviamos el detalle de tu evaluación a tu correo electrónico.
                    </>
                  ) : (
                    <>
                      Estado actual: <strong>Pendiente de revisión</strong>. Recibirás tu enlace
                      de alta por correo si resultas aprobado.
                    </>
                  )}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => onOpenLegalDoc('nda')}
                className="text-xs font-semibold text-[#2563EB] hover:underline"
              >
                Consultar copia del NDA ({NDA_TECH_VERSION})
              </button>
              <button
                type="button"
                onClick={onReturnHome}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B192C] hover:bg-[#0F172A] text-white text-xs sm:text-sm font-semibold transition-colors"
              >
                <span>Volver al portal principal</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
