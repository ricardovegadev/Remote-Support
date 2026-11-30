/**
 * Feature flags centrales de Remote Support 365.
 * Permiten mantener en standby los módulos B2B Multitenant SaaS sin eliminar
 * componentes, props ni tablas de base de datos.
 */
export const FEATURE_FLAGS = {
  /** Standby no destructivo de la UI B2B Multitenant SaaS */
  ENABLE_SAAS_MULTITENANT: false,
  /** Standby no destructivo de planes mensuales Pyme (se muestra lista de espera en Fase 1) */
  ENABLE_PYME_PLANS: false,
  /** Habilita el portal de incorporación técnica y evaluación cronometrada (/red-especialistas) */
  ENABLE_TECHNICIAN_RECRUITMENT: true,
  /** Habilita el correo automático de recuperación ante desconexión involuntaria del cliente */
  ENABLE_AUTO_RECOVERY_EMAIL: true,
  /** Tiempo de Espera Activa antes de enviar correo de recuperación (segundos; 300 = 5 min) */
  ACTIVE_STANDBY_SECONDS: 300,
  /** Ventana total de recuperación del ticket tras desconexión (horas) */
  RECOVERY_WINDOW_HOURS: 24,
} as const;

export const ENABLE_PYME_PLANS = FEATURE_FLAGS.ENABLE_PYME_PLANS;
export const ENABLE_AUTO_RECOVERY_EMAIL = FEATURE_FLAGS.ENABLE_AUTO_RECOVERY_EMAIL;
export const ACTIVE_STANDBY_SECONDS = FEATURE_FLAGS.ACTIVE_STANDBY_SECONDS;
export const RECOVERY_WINDOW_HOURS = FEATURE_FLAGS.RECOVERY_WINDOW_HOURS;
