import type {
  IdentityDocumentType,
  KycFileReference,
  SpecialistLanguage,
} from '../types/support';

export const KYC_MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB
export const KYC_MAX_CERTIFICATIONS = 2;
export const KYC_STORAGE_BUCKET = 'kyc-documents';

export type KycDocumentKind = 'id_document' | 'kyc_selfie' | 'certification';

export const KYC_ALLOWED_MIME_BY_KIND: Record<KycDocumentKind, readonly string[]> = {
  id_document: ['application/pdf', 'image/jpeg', 'image/png'],
  kyc_selfie: ['image/jpeg', 'image/png'],
  certification: ['application/pdf', 'image/jpeg', 'image/png'],
};

export interface SpecialistCountryOption {
  code: string;
  name: string;
  dialCode: string;
  defaultTimezone: string;
}

export const SPECIALIST_COUNTRIES: readonly SpecialistCountryOption[] = [
  { code: 'EC', name: 'Ecuador', dialCode: '+593', defaultTimezone: 'America/Guayaquil' },
  { code: 'MX', name: 'México', dialCode: '+52', defaultTimezone: 'America/Mexico_City' },
  { code: 'CO', name: 'Colombia', dialCode: '+57', defaultTimezone: 'America/Bogota' },
  { code: 'PE', name: 'Perú', dialCode: '+51', defaultTimezone: 'America/Lima' },
  { code: 'CL', name: 'Chile', dialCode: '+56', defaultTimezone: 'America/Santiago' },
  { code: 'AR', name: 'Argentina', dialCode: '+54', defaultTimezone: 'America/Argentina/Buenos_Aires' },
  { code: 'US', name: 'Estados Unidos', dialCode: '+1', defaultTimezone: 'America/New_York' },
  { code: 'ES', name: 'España', dialCode: '+34', defaultTimezone: 'Europe/Madrid' },
  { code: 'PA', name: 'Panamá', dialCode: '+507', defaultTimezone: 'America/Panama' },
  { code: 'CR', name: 'Costa Rica', dialCode: '+506', defaultTimezone: 'America/Costa_Rica' },
  { code: 'DO', name: 'República Dominicana', dialCode: '+1', defaultTimezone: 'America/Santo_Domingo' },
  { code: 'GT', name: 'Guatemala', dialCode: '+502', defaultTimezone: 'America/Guatemala' },
  { code: 'SV', name: 'El Salvador', dialCode: '+503', defaultTimezone: 'America/El_Salvador' },
  { code: 'HN', name: 'Honduras', dialCode: '+504', defaultTimezone: 'America/Tegucigalpa' },
  { code: 'NI', name: 'Nicaragua', dialCode: '+505', defaultTimezone: 'America/Managua' },
  { code: 'BO', name: 'Bolivia', dialCode: '+591', defaultTimezone: 'America/La_Paz' },
  { code: 'PY', name: 'Paraguay', dialCode: '+595', defaultTimezone: 'America/Asuncion' },
  { code: 'UY', name: 'Uruguay', dialCode: '+598', defaultTimezone: 'America/Montevideo' },
  { code: 'VE', name: 'Venezuela', dialCode: '+58', defaultTimezone: 'America/Caracas' },
  { code: 'PR', name: 'Puerto Rico', dialCode: '+1', defaultTimezone: 'America/Puerto_Rico' },
];

export const MAIN_IANA_TIMEZONES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'America/Guayaquil', label: 'America/Guayaquil (UTC-5)' },
  { value: 'America/Bogota', label: 'America/Bogota (UTC-5)' },
  { value: 'America/Lima', label: 'America/Lima (UTC-5)' },
  { value: 'America/Panama', label: 'America/Panama (UTC-5)' },
  { value: 'America/Mexico_City', label: 'America/Mexico_City (UTC-6)' },
  { value: 'America/Costa_Rica', label: 'America/Costa_Rica (UTC-6)' },
  { value: 'America/Guatemala', label: 'America/Guatemala (UTC-6)' },
  { value: 'America/El_Salvador', label: 'America/El_Salvador (UTC-6)' },
  { value: 'America/Tegucigalpa', label: 'America/Tegucigalpa (UTC-6)' },
  { value: 'America/Managua', label: 'America/Managua (UTC-6)' },
  { value: 'America/New_York', label: 'America/New_York (EST/EDT)' },
  { value: 'America/Chicago', label: 'America/Chicago (CST/CDT)' },
  { value: 'America/Denver', label: 'America/Denver (MST/MDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PST/PDT)' },
  { value: 'America/Santo_Domingo', label: 'America/Santo_Domingo (UTC-4)' },
  { value: 'America/Puerto_Rico', label: 'America/Puerto_Rico (UTC-4)' },
  { value: 'America/La_Paz', label: 'America/La_Paz (UTC-4)' },
  { value: 'America/Caracas', label: 'America/Caracas (UTC-4)' },
  { value: 'America/Santiago', label: 'America/Santiago (UTC-4/-3)' },
  { value: 'America/Asuncion', label: 'America/Asuncion (UTC-4/-3)' },
  { value: 'America/Argentina/Buenos_Aires', label: 'America/Argentina/Buenos_Aires (UTC-3)' },
  { value: 'America/Montevideo', label: 'America/Montevideo (UTC-3)' },
  { value: 'Europe/Madrid', label: 'Europe/Madrid (CET/CEST)' },
];

export const IDENTITY_DOCUMENT_OPTIONS: ReadonlyArray<{
  value: IdentityDocumentType;
  label: string;
}> = [
  { value: 'cedula_dni', label: 'Cédula / DNI' },
  { value: 'passport', label: 'Pasaporte' },
];

export const SPECIALIST_LANGUAGE_OPTIONS: ReadonlyArray<{
  code: SpecialistLanguage;
  label: string;
}> = [
  { code: 'ES', label: 'ES' },
  { code: 'EN', label: 'EN' },
];

export function findSpecialistCountry(countryNameOrCode: string): SpecialistCountryOption | null {
  const normalized = countryNameOrCode.trim().toLowerCase();
  if (!normalized) return null;
  return (
    SPECIALIST_COUNTRIES.find(
      (c) =>
        c.name.toLowerCase() === normalized ||
        c.code.toLowerCase() === normalized
    ) ?? null
  );
}

export function sanitizeStorageFilename(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? 'documento';
  const cleaned = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
  return cleaned || 'documento';
}

export function validateKycFile(
  file: { name: string; type: string; size: number },
  kind: KycDocumentKind
): { valid: boolean; error?: string } {
  const mime = (file.type || '').toLowerCase().trim();
  const allowed = KYC_ALLOWED_MIME_BY_KIND[kind];
  if (!allowed.includes(mime)) {
    const expectedLabel =
      kind === 'kyc_selfie' ? 'JPG o PNG' : 'PDF, JPG o PNG';
    return {
      valid: false,
      error: `Formato no permitido. Sube un archivo ${expectedLabel}.`,
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      error: 'El archivo seleccionado está vacío.',
    };
  }
  if (file.size > KYC_MAX_FILE_BYTES) {
    return {
      valid: false,
      error: 'El archivo supera el límite máximo de 4 MB.',
    };
  }
  return { valid: true };
}

export function formatKycFileSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '0 KB';
  if (sizeBytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  }
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildKycFileReference(
  file: { name: string; type: string; size: number },
  kind: KycDocumentKind,
  applicationId: string,
  status: 'uploaded' | 'pending_upload' = 'pending_upload'
): KycFileReference {
  const safeName = sanitizeStorageFilename(file.name);
  const safeAppId = applicationId.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 48) || 'draft';
  const timestamp = Date.now();
  return {
    file_name: safeName,
    mime_type: file.type.toLowerCase().trim(),
    size_bytes: Math.round(file.size),
    storage_bucket: KYC_STORAGE_BUCKET,
    storage_path: `${safeAppId}/${kind}-${timestamp}-${safeName}`,
    uploaded_at: new Date(timestamp).toISOString(),
    status,
  };
}

export function formatIdentityDocumentTypeLabel(
  docType?: IdentityDocumentType | string | null
): string {
  if (docType === 'passport') return 'Pasaporte';
  if (docType === 'cedula_dni') return 'Cédula / DNI';
  return 'Sin especificar';
}
