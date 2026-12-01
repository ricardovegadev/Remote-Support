import type {
  IssueCategory,
  OperatingSystem,
  ServiceTier,
  SupportedLanguage,
} from '../types/support';
import { getOsCompatibleCategory, getServiceTierPriceUsd } from './ticketLogic';

export type QuickStarterId =
  | 'outlook'
  | 'm365'
  | 'onedrive'
  | 'slow-pc'
  | 'wifi-printer'
  | 'malware';

export type QuickReplyAction = 'follow_up' | 'self_solved' | 'escalate';

export interface StructuredQuickReply {
  id: string;
  label: string;
  action: QuickReplyAction;
  inlineResponse: string;
}

export interface QuickAutoResponse {
  starterId: QuickStarterId;
  category: IssueCategory;
  suggestedTier: ServiceTier;
  isSafetyEscalation: boolean;
  headline: string;
  summary: string;
  quickChecks: string[];
  quickReplies: StructuredQuickReply[];
}

interface QuickAutoResponseTemplate {
  category: IssueCategory;
  suggestedTier: ServiceTier;
  isSafetyEscalation: boolean;
  es: Omit<QuickAutoResponse, 'starterId' | 'category' | 'suggestedTier' | 'isSafetyEscalation'>;
  en: Omit<QuickAutoResponse, 'starterId' | 'category' | 'suggestedTier' | 'isSafetyEscalation'>;
}

const QUICK_AUTO_RESPONSE_CATALOG: Record<QuickStarterId, QuickAutoResponseTemplate> = {
  outlook: {
    category: 'Errores de Microsoft 365 y Outlook',
    suggestedTier: 'Express $15',
    isSafetyEscalation: false,
    es: {
      headline: 'Respuesta rápida · Outlook no abre',
      summary:
        'Suele deberse a un complemento bloqueado o perfil de correo detenido tras una actualización.',
      quickChecks: [
        'Verifica si tu correo abre en el navegador (outlook.office.com) para descartar fallo de cuenta.',
        'Mantén Ctrl presionado al abrir Outlook para probar en Modo Seguro sin complementos.',
      ],
      quickReplies: [
        {
          id: 'outlook-web-ok',
          label: 'En web sí abre',
          action: 'follow_up',
          inlineResponse:
            'Confirmado: tu cuenta está activa. Es un bloqueo local del perfil de Outlook; un especialista lo repara en minutos sin perder correos.',
        },
        {
          id: 'outlook-fixed',
          label: 'Ya me funcionó',
          action: 'self_solved',
          inlineResponse:
            '¡Excelente! Tu caso quedó resuelto sin costo desde la guía rápida.',
        },
        {
          id: 'outlook-escalate',
          label: 'Conectar especialista',
          action: 'escalate',
          inlineResponse:
            'Preparamos tu pase prioritario con especialista para reparar tu perfil de Outlook.',
        },
      ],
    },
    en: {
      headline: 'Quick response · Outlook won’t open',
      summary:
        'This usually comes from a stalled add-in or local mail profile after a recent update.',
      quickChecks: [
        'Check if your email opens in a web browser (outlook.office.com) to verify your account.',
        'Hold Ctrl while clicking Outlook to test launching in Safe Mode without add-ins.',
      ],
      quickReplies: [
        {
          id: 'outlook-web-ok',
          label: 'Webmail works',
          action: 'follow_up',
          inlineResponse:
            'Confirmed: your account is healthy. It is a local Outlook profile block—a specialist can fix it remotely without losing emails.',
        },
        {
          id: 'outlook-fixed',
          label: 'It worked!',
          action: 'self_solved',
          inlineResponse:
            'Great! Your issue is resolved at no cost via the quick guide.',
        },
        {
          id: 'outlook-escalate',
          label: 'Connect specialist',
          action: 'escalate',
          inlineResponse:
            'Preparing your priority ticket so a verified specialist can repair your Outlook profile.',
        },
      ],
    },
  },
  m365: {
    category: 'Errores de Microsoft 365 y Outlook',
    suggestedTier: 'Express $15',
    isSafetyEscalation: false,
    es: {
      headline: 'Respuesta rápida · Microsoft 365',
      summary:
        'Los avisos de activación o cierres en Word/Excel suelen venir de una sesión caducada de Microsoft.',
      quickChecks: [
        'Revisa en Word → Archivo → Cuenta si aparece un botón de "Reparar" o "Volver a iniciar sesión".',
        'Asegúrate de tener fecha y hora automáticas activadas en Windows.',
      ],
      quickReplies: [
        {
          id: 'm365-activation',
          label: 'Pide activación',
          action: 'follow_up',
          inlineResponse:
            `Entendido: requiere resincronizar la licencia y caché de credenciales de Office. Tarifa base ($${getServiceTierPriceUsd('session_30')} USD) lista.`,
        },
        {
          id: 'm365-fixed',
          label: 'Ya quedó activo',
          action: 'self_solved',
          inlineResponse:
            '¡Perfecto! Qué bueno que quedó resuelto sin necesidad de sesión remota.',
        },
        {
          id: 'm365-escalate',
          label: 'Conectar especialista',
          action: 'escalate',
          inlineResponse:
            'Listo, pasamos tu caso al especialista para reactivar Microsoft 365 en vivo.',
        },
      ],
    },
    en: {
      headline: 'Quick response · Microsoft 365',
      summary:
        'Activation prompts or crashes in Word/Excel usually point to an expired Microsoft credential token.',
      quickChecks: [
        'In Word → File → Account, check if an "Update License" or "Sign in again" prompt appears.',
        'Confirm automatic date & time is enabled in Windows Settings.',
      ],
      quickReplies: [
        {
          id: 'm365-activation',
          label: 'Asks to activate',
          action: 'follow_up',
          inlineResponse:
            `Understood: your Office credential cache needs resyncing. Base session ($${getServiceTierPriceUsd('session_30')} USD) covers this cleanly.`,
        },
        {
          id: 'm365-fixed',
          label: 'Solved now',
          action: 'self_solved',
          inlineResponse:
            'Awesome! Glad Microsoft 365 is working again without a remote session.',
        },
        {
          id: 'm365-escalate',
          label: 'Connect specialist',
          action: 'escalate',
          inlineResponse:
            'Ready—passing your Microsoft 365 details directly to a specialist.',
        },
      ],
    },
  },
  onedrive: {
    category: 'Errores de Microsoft 365 y Outlook',
    suggestedTier: 'Express $15',
    isSafetyEscalation: false,
    es: {
      headline: 'Respuesta rápida · OneDrive detenido',
      summary:
        'La sincronización pausada suele ocurrir por un archivo bloqueado, espacio lleno o sesión expirada.',
      quickChecks: [
        'Haz clic en el icono de la nube de OneDrive en la barra inferior y verifica si indica "Pausado" o "Error".',
        'Confirma que tu almacenamiento en la nube y disco local tengan espacio libre.',
      ],
      quickReplies: [
        {
          id: 'onedrive-paused',
          label: 'Sigue en error',
          action: 'follow_up',
          inlineResponse:
            'Es un bloqueo de sincronización local. Un especialista reconecta OneDrive protegiendo tus carpetas locales.',
        },
        {
          id: 'onedrive-fixed',
          label: 'Ya sincronizó',
          action: 'self_solved',
          inlineResponse:
            '¡Excelente! Tus archivos ya están sincronizando con normalidad.',
        },
        {
          id: 'onedrive-escalate',
          label: 'Conectar especialista',
          action: 'escalate',
          inlineResponse:
            'Listo, escalamos tu caso de OneDrive con respaldo seguro de tus documentos.',
        },
      ],
    },
    en: {
      headline: 'Quick response · OneDrive sync stalled',
      summary:
        'Sync pauses typically happen due to a locked filename, full cloud quota, or expired token.',
      quickChecks: [
        'Click the OneDrive cloud icon on the taskbar to see if it reports "Paused" or a file error.',
        'Confirm both cloud quota and local drive have available free space.',
      ],
      quickReplies: [
        {
          id: 'onedrive-paused',
          label: 'Still showing error',
          action: 'follow_up',
          inlineResponse:
            'This is a local sync lock. A specialist can relink OneDrive safely without overwriting local folders.',
        },
        {
          id: 'onedrive-fixed',
          label: 'Syncing again',
          action: 'self_solved',
          inlineResponse:
            'Great news! OneDrive is syncing normally with zero cost.',
        },
        {
          id: 'onedrive-escalate',
          label: 'Connect specialist',
          action: 'escalate',
          inlineResponse:
            'Passing your OneDrive issue to a verified specialist now.',
        },
      ],
    },
  },
  'slow-pc': {
    category: 'Windows lento o bajo rendimiento',
    suggestedTier: 'Optimización $29',
    isSafetyEscalation: false,
    es: {
      headline: 'Respuesta rápida · Equipo lento',
      summary:
        'El cuello de botella suele estar en programas de inicio, disco al 100% o actualizaciones pendientes.',
      quickChecks: [
        'Abre el Administrador de tareas (Ctrl + Shift + Esc) y revisa si Disco o CPU están cerca del 100%.',
        'Usa Inicio → Reiniciar (en lugar de Suspender) para limpiar procesos acumulados.',
      ],
      quickReplies: [
        {
          id: 'slow-disk-100',
          label: 'Disco/CPU al 100%',
          action: 'follow_up',
          inlineResponse:
            `Caso típico de sesión media ($${getServiceTierPriceUsd('session_50')} USD): limpiamos procesos en segundo plano, inicio y actualizaciones en 1 sesión.`,
        },
        {
          id: 'slow-fixed',
          label: 'Mejoró al reiniciar',
          action: 'self_solved',
          inlineResponse:
            '¡Genial! Si la lentitud regresa, puedes solicitar una optimización completa cuando quieras.',
        },
        {
          id: 'slow-escalate',
          label: 'Optimizar con experto',
          action: 'escalate',
          inlineResponse:
            'Preparamos tu sesión de Optimización con especialista verificado.',
        },
      ],
    },
    en: {
      headline: 'Quick response · Slow or freezing PC',
      summary:
        'Slowdowns usually come from heavy startup apps, 100% disk/CPU load, or stalled updates.',
      quickChecks: [
        'Open Task Manager (Ctrl + Shift + Esc) and check if Disk or CPU stays near 100%.',
        'Choose Start → Restart (instead of Sleep) to clear stuck background processes.',
      ],
      quickReplies: [
        {
          id: 'slow-disk-100',
          label: 'Disk/CPU near 100%',
          action: 'follow_up',
          inlineResponse:
            `Ideal for our standard optimization session ($${getServiceTierPriceUsd('session_50')} USD): full cleanup of startup bloat, services, and updates in one session.`,
        },
        {
          id: 'slow-fixed',
          label: 'Faster after restart',
          action: 'self_solved',
          inlineResponse:
            'Glad that helped! We are here whenever you want a full tune-up.',
        },
        {
          id: 'slow-escalate',
          label: 'Optimize with expert',
          action: 'escalate',
          inlineResponse:
            'Setting up your Optimization session with a verified specialist.',
        },
      ],
    },
  },
  'wifi-printer': {
    category: 'Problemas de Wi-Fi o red',
    suggestedTier: 'Express $15',
    isSafetyEscalation: false,
    es: {
      headline: 'Respuesta rápida · Wi-Fi o impresora',
      summary:
        'Las impresoras "sin conexión" o cortes de red suelen deberse a cambio de IP o cola de impresión atascada.',
      quickChecks: [
        'Comprueba que tu PC y la impresora estén conectados a la misma red Wi-Fi (no a red de invitados).',
        'Si vas a reiniciar el router, ten en cuenta que la conexión se cortará unos 2 minutos.',
      ],
      quickReplies: [
        {
          id: 'wifi-same-net',
          label: 'Misma red, sigue igual',
          action: 'follow_up',
          inlineResponse:
            'Listo: toca reconfigurar el puerto TCP/IP o controlador en Windows. Un especialista lo resuelve en minutos.',
        },
        {
          id: 'wifi-fixed',
          label: 'Ya imprimió / conectó',
          action: 'self_solved',
          inlineResponse:
            '¡Excelente! Nos alegra haberlo solucionado rápido y sin costo.',
        },
        {
          id: 'wifi-escalate',
          label: 'Conectar especialista',
          action: 'escalate',
          inlineResponse:
            'Enviamos los detalles de red/impresora a tu especialista.',
        },
      ],
    },
    en: {
      headline: 'Quick response · Wi-Fi or printer offline',
      summary:
        'Offline printers and Wi-Fi drops typically stem from a changed local IP or stalled print spooler.',
      quickChecks: [
        'Confirm your PC and printer are on the exact same Wi-Fi network (not a guest SSID).',
        'Note: restarting your router will cause a temporary ~2 minute internet disconnect.',
      ],
      quickReplies: [
        {
          id: 'wifi-same-net',
          label: 'Same Wi-Fi, still fails',
          action: 'follow_up',
          inlineResponse:
            'Got it: the Windows printer port or network adapter needs reconfiguration. Ready for fast specialist fix.',
        },
        {
          id: 'wifi-fixed',
          label: 'It printed / connected',
          action: 'self_solved',
          inlineResponse:
            'Awesome! Glad your connection or printer is working again at no charge.',
        },
        {
          id: 'wifi-escalate',
          label: 'Connect specialist',
          action: 'escalate',
          inlineResponse:
            'Passing your network/printer details directly to a specialist.',
        },
      ],
    },
  },
  malware: {
    category: 'Eliminación de malware y virus',
    suggestedTier: 'Optimización $29',
    isSafetyEscalation: true,
    es: {
      headline: 'Escalamiento seguro · Posible malware',
      summary:
        'Por seguridad no damos pasos automáticos ante virus o ventanas emergentes: evita hacer clic en avisos sospechosos y atiende directo con un especialista.',
      quickChecks: [],
      quickReplies: [
        {
          id: 'malware-work-pc',
          label: 'Es equipo de trabajo',
          action: 'follow_up',
          inlineResponse:
            'Prioridad alta registrada: no ingreses contraseñas ni datos bancarios hasta que el especialista revise el equipo.',
        },
        {
          id: 'malware-escalate',
          label: 'Atención segura ahora',
          action: 'escalate',
          inlineResponse:
            'Pasando tu caso directo a revisión segura con especialista verificado.',
        },
      ],
    },
    en: {
      headline: 'Safety escalation · Suspected malware',
      summary:
        'For your protection, we skip automated self-help for suspected viruses or pop-ups. Avoid clicking alerts and connect directly with a verified specialist.',
      quickChecks: [],
      quickReplies: [
        {
          id: 'malware-work-pc',
          label: 'This is a work PC',
          action: 'follow_up',
          inlineResponse:
            'High priority noted: avoid entering passwords or banking details until a verified specialist inspects the device.',
        },
        {
          id: 'malware-escalate',
          label: 'Safe specialist help',
          action: 'escalate',
          inlineResponse:
            'Escalating directly to a verified specialist for safe cleanup.',
        },
      ],
    },
  },
};

export function isQuickStarterId(value: string): value is QuickStarterId {
  return value in QUICK_AUTO_RESPONSE_CATALOG;
}

export function getQuickAutoResponse(
  starterId: QuickStarterId,
  lang: SupportedLanguage,
  osType: OperatingSystem = 'Windows'
): QuickAutoResponse {
  const template = QUICK_AUTO_RESPONSE_CATALOG[starterId];
  const localized = lang === 'en' ? template.en : template.es;
  return {
    starterId,
    category: getOsCompatibleCategory(template.category, osType),
    suggestedTier: template.suggestedTier,
    isSafetyEscalation: template.isSafetyEscalation,
    headline: localized.headline,
    summary: localized.summary,
    quickChecks: [...localized.quickChecks],
    quickReplies: localized.quickReplies.map((r) => ({ ...r })),
  };
}

export function findMatchingQuickStarterId(
  symptom: string,
  category?: IssueCategory
): QuickStarterId | null {
  const text = `${category ?? ''} ${symptom}`.toLowerCase();
  if (
    category === 'Eliminación de malware y virus' ||
    /virus|malware|emergentes|pop-up|adware/.test(text)
  ) {
    return 'malware';
  }
  if (/onedrive|sincroniza|sync/.test(text)) return 'onedrive';
  if (/outlook/.test(text)) return 'outlook';
  if (/microsoft 365|office|word|excel|activaci/.test(text)) return 'm365';
  if (/wi-fi|wifi|impresora|printer|red/.test(text)) return 'wifi-printer';
  if (/lento|slow|enciend|arranc|freeze|bloquead|rendimiento/.test(text)) {
    return 'slow-pc';
  }
  return null;
}

export function resolveQuickReplyOutcome(
  response: QuickAutoResponse,
  replyId: string
): {
  reply: StructuredQuickReply;
  shouldEscalate: boolean;
  shouldMarkSelfSolved: boolean;
} | null {
  const found = response.quickReplies.find((item) => item.id === replyId);
  if (!found) return null;
  return {
    reply: found,
    shouldEscalate: found.action === 'escalate',
    shouldMarkSelfSolved: found.action === 'self_solved',
  };
}

export function getAllQuickAutoResponseTexts(): string[] {
  const texts: string[] = [];
  for (const id of Object.keys(QUICK_AUTO_RESPONSE_CATALOG) as QuickStarterId[]) {
    const entry = QUICK_AUTO_RESPONSE_CATALOG[id];
    for (const lang of ['es', 'en'] as const) {
      const content = entry[lang];
      texts.push(content.headline, content.summary, ...content.quickChecks);
      for (const reply of content.quickReplies) {
        texts.push(reply.label, reply.inlineResponse);
      }
    }
  }
  return texts;
}
