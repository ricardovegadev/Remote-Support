import type {
  LaunchIssueCategory,
  OperatingSystem,
  ServiceTier,
  SupportedLanguage,
} from '../types/support';

export interface SafeGuideStep {
  stepNumber: number;
  title: string;
  instruction: string;
  /**
   * Advertencia explícita obligatoria antes de cualquier paso que pueda cortar
   * temporalmente la conexión a internet (p. ej. reiniciar Wi-Fi, renovar IP/DNS o reconectar VPN).
   */
  disconnectWarning?: string;
  quickReplies: string[];
}

export interface LocalizedSafeGuideContent {
  title: string;
  keywords: string[];
  followUpQuestions: string[];
  steps: SafeGuideStep[];
}

export interface SafeTroubleshootingGuide {
  id: string;
  category: LaunchIssueCategory;
  osTypes: OperatingSystem[];
  suggestedTier: ServiceTier;
  /**
   * REGLA ESTRICTA (Fase 2 + Fase 3):
   * Toda guía inicia en `{ es: false, en: false }` hasta revisión humana explícita por idioma.
   * El asistente IA solo puede servir una guía si `guide.reviewed[lang] === true`.
   */
  reviewed: Record<SupportedLanguage, boolean>;
  content: Record<SupportedLanguage, LocalizedSafeGuideContent>;
}

export function isGuideReviewedForLanguage(
  guide: SafeTroubleshootingGuide,
  lang: SupportedLanguage
): boolean {
  return guide.reviewed[lang] === true;
}

export function getLocalizedGuideContent(
  guide: SafeTroubleshootingGuide,
  lang: SupportedLanguage
): LocalizedSafeGuideContent {
  return guide.content[lang] ?? guide.content.es;
}

/**
 * Catálogo oficial bilingüe (ES / EN) de guías seguras y reversibles de autoayuda (Windows).
 *
 * IMPORTANTE:
 * - Ninguna guía incluye pasos destructivos ni irreversibles (sin regedit, sin diskpart,
 *   sin formateo, sin borrado de archivos de usuario ni desactivación de seguridad).
 * - Los casos de alto riesgo (malware/virus, pérdida de archivos, BSOD repetidos,
 *   fallo de disco, cuenta hackeada, datos bancarios) NO tienen guía aquí: escalan
 *   directamente a especialista desde el pre-clasificador determinista del servidor.
 * - Todas las guías se inicializan con `reviewed: { es: false, en: false }` por defecto
 *   hasta aprobación expresa por idioma del propietario.
 */
export const SAFE_TROUBLESHOOTING_GUIDES: readonly SafeTroubleshootingGuide[] = [
  {
    id: 'win-outlook-safe-mode',
    category: 'Errores de Microsoft 365 y Outlook',
    osTypes: ['Windows'],
    suggestedTier: 'Express $15',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'Outlook no abre o se queda cargando en Windows',
        keywords: ['outlook', 'correo', 'perfil de correo', 'bandeja', 'pst', 'ost'],
        followUpQuestions: [
          '¿El fallo ocurre en Outlook clásico o en el nuevo Outlook?',
          '¿Puedes ver tus correos entrando desde el navegador web (outlook.office.com)?',
          '¿Empezó después de una actualización reciente de Windows u Office?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Comprobar acceso desde correo web',
            instruction:
              'Abre tu navegador (Edge o Chrome) e intenta ingresar a tu correo web (por ejemplo outlook.office.com o outlook.com) para confirmar que tu cuenta está activa sin tocar la configuración local.',
            quickReplies: [
              'En web sí funciona · Siguiente paso',
              'En web tampoco puedo entrar',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Abrir Outlook en Modo Seguro (sin complementos)',
            instruction:
              'Cierra Outlook por completo. Luego mantén presionada la tecla Ctrl en tu teclado mientras haces doble clic en el icono de Outlook hasta que aparezca un aviso preguntando si deseas iniciar en Modo Seguro, y selecciona "Sí".',
            quickReplies: [
              '¡Abrió y ya se resolvió!',
              'En Modo Seguro sí abre · Siguiente paso',
              'Sigue sin abrir · Hablar con especialista',
            ],
          },
          {
            stepNumber: 3,
            title: 'Reiniciar Windows limpiamente',
            instruction:
              'Guarda cualquier documento abierto, haz clic en Inicio → Inicio/Apagado → Reiniciar (evita usar "Suspender") y vuelve a abrir Outlook normalmente.',
            quickReplies: [
              '¡Ya se resolvió!',
              'Sigue igual · Hablar con especialista',
            ],
          },
        ],
      },
      en: {
        title: 'Outlook will not open or stays stuck loading on Windows',
        keywords: ['outlook', 'email', 'mail profile', 'inbox', 'pst', 'ost', 'wont open'],
        followUpQuestions: [
          'Does this happen in Classic Outlook or the new Outlook?',
          'Can you view your emails from a web browser at outlook.office.com?',
          'Did it start right after a recent Windows or Office update?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Check access via webmail',
            instruction:
              'Open your browser (Edge or Chrome) and sign in directly to your webmail (such as outlook.office.com or outlook.com) to confirm your account is active without changing local settings.',
            quickReplies: [
              'Webmail works · Next step',
              'Cannot sign in on web either',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Open Outlook in Safe Mode (without add-ins)',
            instruction:
              'Close Outlook completely. Then hold down the Ctrl key on your keyboard while double-clicking the Outlook icon until a prompt asks if you want to start in Safe Mode, and choose "Yes".',
            quickReplies: [
              'It opened and issue is resolved!',
              'Opens in Safe Mode · Next step',
              'Still will not open · Talk to a specialist',
            ],
          },
          {
            stepNumber: 3,
            title: 'Perform a clean Windows restart',
            instruction:
              'Save any open work, select Start → Power → Restart (avoid using "Sleep"), and open Outlook normally once Windows reloads.',
            quickReplies: [
              'Issue resolved!',
              'Still stuck · Talk to a specialist',
            ],
          },
        ],
      },
    },
  },
  {
    id: 'win-m365-account-reauth',
    category: 'Errores de Microsoft 365 y Outlook',
    osTypes: ['Windows'],
    suggestedTier: 'Express $15',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'Microsoft 365 (Word / Excel) pide activación o sesión',
        keywords: ['microsoft 365', 'office', 'word', 'excel', 'powerpoint', 'licencia', 'activacion'],
        followUpQuestions: [
          '¿Te aparece un banner amarillo de producto sin licencia o de error de cuenta?',
          '¿Tu cuenta es personal o de empresa / universidad?',
          '¿El problema ocurre en una sola aplicación o en todo Microsoft 365?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Verificar estado de licencia en tu navegador',
            instruction:
              'Entra desde tu navegador a account.microsoft.com/services (ingresando tú mismo tus datos, nunca por este chat) y comprueba que tu suscripción figure como activa.',
            quickReplies: [
              'Licencia activa · Siguiente paso',
              'Aparece vencida o no la veo',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Cerrar y volver a iniciar sesión en la app de Office',
            instruction:
              'Abre Word o Excel, ve a Archivo → Cuenta, selecciona "Cerrar sesión" en la cuenta con error, cierra todas las apps de Office, vuelve a abrir Word e inicia sesión nuevamente.',
            quickReplies: [
              '¡Ya se resolvió!',
              'Sigue pidiendo activación · Hablar con especialista',
            ],
          },
        ],
      },
      en: {
        title: 'Microsoft 365 (Word / Excel) asks for activation or sign-in',
        keywords: ['microsoft 365', 'office', 'word', 'excel', 'powerpoint', 'license', 'activation', 'unlicensed'],
        followUpQuestions: [
          'Do you see a yellow unlicensed product or account error banner?',
          'Is this a personal account or a work / school account?',
          'Does it affect one app or all Microsoft 365 apps?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Verify subscription status in your browser',
            instruction:
              'Open your browser and go to account.microsoft.com/services (sign in yourself directly, never share credentials in this chat) to confirm your Microsoft 365 subscription is active.',
            quickReplies: [
              'Subscription is active · Next step',
              'Shows expired or missing',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Sign out and sign back in inside Office',
            instruction:
              'Open Word or Excel, go to File → Account, choose "Sign out" on the affected account, close all Office apps, reopen Word, and sign back in.',
            quickReplies: [
              'Issue resolved!',
              'Still asking for activation · Talk to a specialist',
            ],
          },
        ],
      },
    },
  },
  {
    id: 'win-onedrive-sync-check',
    category: 'Errores de Microsoft 365 y Outlook',
    osTypes: ['Windows'],
    suggestedTier: 'Express $15',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'OneDrive pausado o detenido sin sincronizar',
        keywords: ['onedrive', 'sincroniza', 'sincronizacion', 'nube', 'archivos en la nube'],
        followUpQuestions: [
          '¿El icono de la nube de OneDrive muestra una pausa, una cruz roja o no aparece?',
          '¿El aviso menciona falta de espacio en el disco o en tu cuenta en la nube?',
          '¿Es una cuenta personal o OneDrive empresarial (SharePoint)?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Revisar estado de pausa en la barra de tareas',
            instruction:
              'Haz clic en el icono de la nube de OneDrive junto al reloj de Windows (esquina inferior derecha). Si ves el mensaje "La sincronización está en pausa", haz clic en "Reanudar sincronización".',
            quickReplies: [
              '¡Reanudó y ya se resolvió!',
              'No está en pausa · Siguiente paso',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Comprobar espacio libre en disco local',
            instruction:
              'Abre el Explorador de archivos → "Este equipo" y verifica que el disco principal (C:) tenga espacio libre disponible (idealmente más del 10 %) sin borrar archivos personales.',
            quickReplies: [
              'Tengo espacio libre · Siguiente paso',
              'El disco aparece casi lleno',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 3,
            title: 'Reiniciar la aplicación de OneDrive',
            instruction:
              'Haz clic en la nube de OneDrive → icono de engranaje (Ayuda y configuración) → "Pausar sincronización" o "Cerrar OneDrive". Espera 10 segundos y vuelve a abrir "OneDrive" desde el menú Inicio.',
            quickReplies: [
              '¡Ya se resolvió!',
              'Sigue detenido · Hablar con especialista',
            ],
          },
        ],
      },
      en: {
        title: 'OneDrive paused or stuck not syncing',
        keywords: ['onedrive', 'sync', 'syncing', 'cloud files', 'paused'],
        followUpQuestions: [
          'Does the OneDrive cloud icon show a pause symbol, a red cross, or is it missing?',
          'Does the alert mention low local disk space or cloud storage quota?',
          'Is it personal OneDrive or OneDrive for Business (SharePoint)?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Check if syncing is paused in the taskbar',
            instruction:
              'Click the OneDrive cloud icon next to the Windows clock (bottom-right corner). If you see "Syncing is paused", click "Resume syncing".',
            quickReplies: [
              'Resumed and issue resolved!',
              'Not paused · Next step',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Check free space on your local drive',
            instruction:
              'Open File Explorer → "This PC" and verify that your main drive (C:) has free space available (ideally more than 10%) without deleting personal files.',
            quickReplies: [
              'Plenty of free space · Next step',
              'Drive is almost full',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 3,
            title: 'Restart the OneDrive app',
            instruction:
              'Click the OneDrive cloud icon → gear icon (Help & Settings) → "Quit OneDrive". Wait 10 seconds, then open "OneDrive" again from the Start menu.',
            quickReplies: [
              'Issue resolved!',
              'Still stuck · Talk to a specialist',
            ],
          },
        ],
      },
    },
  },
  {
    id: 'win-slow-startup-check',
    category: 'Windows lento o bajo rendimiento',
    osTypes: ['Windows'],
    suggestedTier: 'Optimización $29',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'Windows lento o con bajo rendimiento general',
        keywords: ['lento', 'lenta', 'tarda en encender', 'congela', 'traba', 'ventilador', 'rendimiento'],
        followUpQuestions: [
          '¿La lentitud ocurre desde que enciendes el equipo o solo al abrir varios programas?',
          '¿Cuándo fue la última vez que reiniciaste el equipo por completo (sin suspender)?',
          '¿Notas que el ventilador suena muy fuerte o el disco aparece cerca del 100 %?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Realizar un reinicio completo (no suspensión)',
            instruction:
              'Guarda tus documentos abiertos, cierra pestañas del navegador que no necesites y elige Inicio → Inicio/Apagado → Reiniciar para liberar memoria acumulada en sesiones largas.',
            quickReplies: [
              'Mejoró y ya se resolvió',
              'Sigue lento · Siguiente paso',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Revisar consumo en Administrador de Tareas (solo lectura)',
            instruction:
              'Presiona Ctrl + Shift + Esc para abrir el Administrador de Tareas. En la pestaña "Procesos", observa si CPU, Memoria o Disco están cerca del 100 % y anota qué aplicación aparece arriba.',
            quickReplies: [
              'Veo un programa al 100 % · Siguiente paso',
              'Todo está normal pero sigue lento',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 3,
            title: 'Revisar aplicaciones de arranque no esenciales',
            instruction:
              'En el mismo Administrador de Tareas, abre la pestaña "Aplicaciones de arranque". Solo deshabilita programas que reconozcas y no necesites al encender (como reproductores o apps de chat); nunca desactives componentes de Windows ni tu antivirus.',
            quickReplies: [
              '¡Ya se resolvió!',
              'Prefiero que lo optimice un especialista',
            ],
          },
        ],
      },
      en: {
        title: 'Slow Windows performance or sluggish startup',
        keywords: ['slow', 'sluggish', 'lag', 'freezes', 'freezing', 'fan loud', 'startup', 'performance'],
        followUpQuestions: [
          'Is it slow right from startup or only when multiple apps are open?',
          'When was the last time you performed a full restart (not sleep)?',
          'Is the fan running loudly or does Disk/CPU sit near 100%?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Perform a full restart (not sleep)',
            instruction:
              'Save your open documents, close unused browser tabs, and select Start → Power → Restart to clear memory accumulated across long sessions.',
            quickReplies: [
              'Much better · Issue resolved!',
              'Still slow · Next step',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Inspect usage in Task Manager (read-only)',
            instruction:
              'Press Ctrl + Shift + Esc to open Task Manager. Under the "Processes" tab, check whether CPU, Memory, or Disk is near 100% and note which app is at the top.',
            quickReplies: [
              'One app is at 100% · Next step',
              'Usage looks normal but still slow',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 3,
            title: 'Review non-essential startup apps',
            instruction:
              'In Task Manager, open the "Startup apps" tab. Only disable apps you recognize and do not need at boot (like media players or chat apps); never disable Windows components or your antivirus.',
            quickReplies: [
              'Issue resolved!',
              'Have a specialist optimize it',
            ],
          },
        ],
      },
    },
  },
  {
    id: 'win-wifi-network-reset',
    category: 'Problemas de Wi-Fi o red',
    osTypes: ['Windows'],
    suggestedTier: 'Express $15',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'Wi-Fi se desconecta o aparece sin acceso a internet',
        keywords: ['wifi', 'wi-fi', 'internet', 'red', 'desconecta', 'dns', 'ip', 'sin conexion'],
        followUpQuestions: [
          '¿Otros dispositivos (como tu teléfono) sí tienen internet en la misma red Wi-Fi?',
          '¿El icono de red muestra "Sin acceso a internet" o no detecta ninguna red?',
          '¿Ocurre solo en tu equipo Windows o también por cable Ethernet?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Comprobar si la red funciona en otro dispositivo',
            instruction:
              'Antes de cambiar ajustes en Windows, verifica si tu celular conectado al mismo Wi-Fi (con datos móviles apagados) abre páginas normalmente. Así confirmamos si el problema es de tu PC o del router/proveedor.',
            quickReplies: [
              'Mi celular sí navega · Siguiente paso',
              'Ningún dispositivo tiene internet',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Desactivar y volver a activar el Wi-Fi de Windows',
            disconnectWarning:
              'Aviso importante antes de continuar: este paso desconectará temporalmente tu internet durante 10 a 20 segundos. Si estás leyendo esta guía desde el mismo equipo, espera a que vuelva el Wi-Fi antes de pulsar el siguiente botón.',
            instruction:
              'Haz clic en el icono de Wi-Fi junto al reloj, apaga el interruptor de Wi-Fi, espera 10 segundos y vuelve a encenderlo para reconectar a tu red habitual.',
            quickReplies: [
              '¡Volvió el internet y ya se resolvió!',
              'Sigue sin internet · Siguiente paso',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 3,
            title: 'Renovar IP y limpiar caché DNS en Windows',
            disconnectWarning:
              'Aviso de desconexión temporal: renovar tu dirección IP y limpiar DNS cortará brevemente la conexión de red durante unos segundos (también pausaría videollamadas o descargas activas). Realízalo solo cuando puedas pausar tus tareas.',
            instruction:
              'Abre el menú Inicio, escribe "Símbolo del sistema", ábrelo y ejecuta estos pasos reversibles uno a uno: primero `ipconfig /flushdns`, luego `ipconfig /release` y enseguida `ipconfig /renew`.',
            quickReplies: [
              '¡Ya se resolvió!',
              'Sigue igual · Hablar con especialista',
            ],
          },
        ],
      },
      en: {
        title: 'Wi-Fi keeps disconnecting or shows no internet access',
        keywords: ['wifi', 'wi-fi', 'internet', 'network', 'disconnects', 'dns', 'ip', 'no internet'],
        followUpQuestions: [
          'Do other devices (such as your phone) have internet on the same Wi-Fi?',
          'Does the network icon say "No internet access" or detect no networks at all?',
          'Does this happen only on your Windows PC or also over Ethernet cable?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Check if the network works on another device',
            instruction:
              'Before changing Windows settings, test whether your phone connected to the same Wi-Fi (with mobile data turned off) loads web pages normally. This tells us whether the issue is your PC or the router/ISP.',
            quickReplies: [
              'My phone connects · Next step',
              'No device has internet',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Turn Windows Wi-Fi off and back on',
            disconnectWarning:
              'Important disconnect warning: this step will temporarily disconnect your internet for 10 to 20 seconds. If you are reading this guide on the same PC, wait until Wi-Fi reconnects before clicking the next button.',
            instruction:
              'Click the Wi-Fi icon next to the clock, toggle Wi-Fi off, wait 10 seconds, and turn it back on to reconnect to your usual network.',
            quickReplies: [
              'Internet is back · Issue resolved!',
              'Still no internet · Next step',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 3,
            title: 'Renew IP address and flush DNS cache on Windows',
            disconnectWarning:
              'Temporary disconnect warning: renewing your IP address and flushing DNS will briefly drop your network connection for a few seconds (and pause active video calls or downloads). Run this only when ready.',
            instruction:
              'Open Start, type "Command Prompt", open it, and run these reversible commands one by one: first `ipconfig /flushdns`, then `ipconfig /release`, and immediately `ipconfig /renew`.',
            quickReplies: [
              'Issue resolved!',
              'Still no connection · Talk to a specialist',
            ],
          },
        ],
      },
    },
  },
  {
    id: 'win-printer-offline-check',
    category: 'Configuración de impresoras',
    osTypes: ['Windows'],
    suggestedTier: 'Express $15',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'Impresora aparece sin conexión o con documentos atascados',
        keywords: ['impresora', 'imprimir', 'escaner', 'cola de impresion', 'sin conexion', 'documentos atascados'],
        followUpQuestions: [
          '¿La impresora está conectada por Wi-Fi o mediante cable USB directo?',
          '¿Tiene alguna luz parpadeando o aviso de papel/tinta en su pantalla?',
          '¿Cambió recientemente la clave del Wi-Fi o el router?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Reiniciar la impresora y comprobar conexión física o Wi-Fi',
            instruction:
              'Apaga la impresora desde su botón físico, espera 20 segundos y vuelve a encenderla. Confirma que no tenga luces de error y que esté en la misma red Wi-Fi (o con el cable USB firme).',
            quickReplies: [
              'Ya imprimió · ¡Se resolvió!',
              'Sigue sin conexión · Siguiente paso',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Revisar la cola de impresión en Windows',
            instruction:
              'Abre Configuración de Windows → Bluetooth y dispositivos → Impresoras y escáneres, selecciona tu impresora y haz clic en "Abrir cola de impresión". Si ves documentos antiguos atascados, cancélalos desde el menú de tres puntos.',
            quickReplies: [
              '¡Ya se resolvió!',
              'Sigue atascada · Hablar con especialista',
            ],
          },
        ],
      },
      en: {
        title: 'Printer appears offline or has stuck print jobs',
        keywords: ['printer', 'print', 'scanner', 'print queue', 'offline', 'stuck documents'],
        followUpQuestions: [
          'Is the printer connected over Wi-Fi or via direct USB cable?',
          'Are there blinking warning lights or a paper/ink alert on the printer screen?',
          'Did your Wi-Fi router or network password change recently?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Power-cycle the printer and check Wi-Fi or USB cable',
            instruction:
              'Turn the printer off with its physical power button, wait 20 seconds, and turn it back on. Confirm there are no error lights and that it is on the same Wi-Fi network (or the USB cable is firmly plugged in).',
            quickReplies: [
              'It printed · Issue resolved!',
              'Still offline · Next step',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Inspect and clear the Windows print queue',
            instruction:
              'Open Windows Settings → Bluetooth & devices → Printers & scanners, select your printer, and click "Open print queue". If old jobs are stuck, cancel them from the three-dot menu.',
            quickReplies: [
              'Issue resolved!',
              'Still stuck · Talk to a specialist',
            ],
          },
        ],
      },
    },
  },
  {
    id: 'win-app-not-opening-check',
    category: 'Aplicaciones que no arrancan',
    osTypes: ['Windows'],
    suggestedTier: 'Express $15',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'Aplicación de Windows no abre o se cierra al iniciar',
        keywords: ['no abre', 'no arranca', 'se cierra', 'aplicacion', 'programa', 'error al abrir'],
        followUpQuestions: [
          '¿Qué programa exacto falla y muestra algún mensaje de error en pantalla?',
          '¿El fallo comenzó después de una actualización reciente?',
          '¿Otras aplicaciones de tu PC abren con normalidad?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Cerrar instancias bloqueadas y reiniciar el equipo',
            instruction:
              'Guarda tu trabajo en otros programas y reinicia Windows desde Inicio → Inicio/Apagado → Reiniciar para cerrar cualquier instancia oculta del programa que haya quedado bloqueada.',
            quickReplies: [
              '¡Abrió y ya se resolvió!',
              'Sigue sin abrir · Siguiente paso',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Usar la opción segura "Reparar" de Windows (sin borrar datos)',
            instruction:
              'Abre Configuración → Aplicaciones → Aplicaciones instaladas, busca el programa afectado, entra en "Opciones avanzadas" (si aparece) y elige "Reparar" (evita pulsar "Restablecer" o "Desinstalar" para conservar tus datos).',
            quickReplies: [
              '¡Ya se resolvió!',
              'No aparece Reparar o sigue igual · Hablar con especialista',
            ],
          },
        ],
      },
      en: {
        title: 'Windows application will not open or crashes on launch',
        keywords: ['wont open', 'will not launch', 'crashes', 'app', 'program', 'fails to start'],
        followUpQuestions: [
          'Which exact program is failing and does it show an error message?',
          'Did the issue begin right after a recent update?',
          'Do other applications on your PC open normally?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Close frozen background instances with a restart',
            instruction:
              'Save your work in other programs and restart Windows via Start → Power → Restart to clear any stuck background instance of the app.',
            quickReplies: [
              'It opened · Issue resolved!',
              'Still will not open · Next step',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Use Windows safe "Repair" option (keeps your data)',
            instruction:
              'Open Settings → Apps → Installed apps, locate the affected program, open "Advanced options" (if available), and click "Repair" (avoid clicking "Reset" or "Uninstall" so your data stays intact).',
            quickReplies: [
              'Issue resolved!',
              'No Repair option or still failing · Talk to a specialist',
            ],
          },
        ],
      },
    },
  },
  {
    id: 'win-update-space-check',
    category: 'Actualizaciones de Windows',
    osTypes: ['Windows'],
    suggestedTier: 'Optimización $29',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'Actualización de Windows detenida o con error al instalar',
        keywords: ['actualizacion', 'windows update', 'actualizando', 'atascado actualizando', 'parche'],
        followUpQuestions: [
          '¿Muestra algún código de error (por ejemplo 0x80070002) o se queda en un porcentaje?',
          '¿Cuántos GB libres aparecen aproximadamente en tu disco principal (C:)?',
          '¿Tu equipo está conectado a la corriente eléctrica?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Verificar espacio libre y alimentación eléctrica',
            instruction:
              'Conecta tu equipo a la corriente y abre el Explorador de archivos → "Este equipo" para confirmar que cuentas con al menos 15 GB libres en el disco C: antes de reintentar.',
            quickReplies: [
              'Tengo más de 15 GB libres · Siguiente paso',
              'Tengo poco espacio libre',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Ejecutar el Solucionador oficial de Windows Update',
            instruction:
              'Ve a Configuración → Sistema → Solucionar problemas → Otros solucionadores de problemas y ejecuta "Windows Update". Luego reinicia el equipo y comprueba si la descarga avanza.',
            quickReplies: [
              '¡Ya se resolvió!',
              'Sigue fallando · Hablar con especialista',
            ],
          },
        ],
      },
      en: {
        title: 'Windows Update stuck or failing to install',
        keywords: ['windows update', 'update stuck', 'update error', 'patch', 'updating'],
        followUpQuestions: [
          'Does it display an error code (such as 0x80070002) or stay stuck at a percentage?',
          'Roughly how many GB of free space remain on your main drive (C:)?',
          'Is your computer plugged into power?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Verify free disk space and power connection',
            instruction:
              'Plug your computer into power and open File Explorer → "This PC" to confirm you have at least 15 GB of free space on drive C: before retrying.',
            quickReplies: [
              'Over 15 GB free · Next step',
              'Running low on disk space',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Run the official Windows Update Troubleshooter',
            instruction:
              'Go to Settings → System → Troubleshoot → Other troubleshooters and run "Windows Update". Then restart your PC and check if the update progresses.',
            quickReplies: [
              'Issue resolved!',
              'Still failing · Talk to a specialist',
            ],
          },
        ],
      },
    },
  },
  {
    id: 'win-vpn-base-connectivity',
    category: 'VPN y acceso remoto',
    osTypes: ['Windows'],
    suggestedTier: 'Avanzado $39',
    reviewed: { es: false, en: false },
    content: {
      es: {
        title: 'VPN de teletrabajo no conecta en Windows',
        keywords: ['vpn', 'teletrabajo', 'escritorio remoto', 'wireguard', 'openvpn', 'fortinet', 'cisco'],
        followUpQuestions: [
          '¿Qué cliente VPN utilizas (Fortinet, Cisco, OpenVPN, WireGuard o VPN integrada de Windows)?',
          '¿Te pide código de verificación en tu teléfono (MFA) que no llega o falla al conectar?',
          '¿Tu internet normal funciona sin problemas cuando la VPN está apagada?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Confirmar internet base sin VPN activa',
            disconnectWarning:
              'Aviso de desconexión temporal: desconectar y volver a conectar tu VPN puede interrumpir temporalmente el acceso a recursos de tu empresa o videollamadas internas.',
            instruction:
              'Asegúrate de que el cliente VPN esté desconectado y abre una página pública normal en tu navegador para confirmar que tu conexión base a internet está estable.',
            quickReplies: [
              'Internet base funciona · Siguiente paso',
              'Tampoco tengo internet normal',
              'Prefiero hablar con especialista',
            ],
          },
          {
            stepNumber: 2,
            title: 'Cerrar por completo el cliente VPN y reabrirlo',
            disconnectWarning:
              'Aviso de desconexión temporal: reiniciar el cliente VPN restablecerá el túnel de red durante unos segundos.',
            instruction:
              'Cierra completamente el cliente VPN (incluso desde el icono junto al reloj), espera 10 segundos, vuelve a abrirlo e intenta conectar verificando si llega una notificación de aprobación en tu celular.',
            quickReplies: [
              '¡Conectó y ya se resolvió!',
              'Sigue bloqueada · Hablar con especialista',
            ],
          },
        ],
      },
      en: {
        title: 'Work VPN will not connect on Windows',
        keywords: ['vpn', 'remote work', 'remote desktop', 'wireguard', 'openvpn', 'fortinet', 'cisco'],
        followUpQuestions: [
          'Which VPN client are you using (Fortinet, Cisco, OpenVPN, WireGuard, or built-in Windows VPN)?',
          'Does it wait for an MFA approval code on your phone that never arrives, or fail immediately?',
          'Does regular internet work fine while the VPN is disconnected?',
        ],
        steps: [
          {
            stepNumber: 1,
            title: 'Confirm base internet connectivity with VPN off',
            disconnectWarning:
              'Temporary disconnect warning: disconnecting and reconnecting your VPN may briefly interrupt access to company resources or internal video calls.',
            instruction:
              'Make sure the VPN client is disconnected and open a standard public website in your browser to confirm your base internet connection is stable.',
            quickReplies: [
              'Base internet works · Next step',
              'No regular internet either',
              'Talk to a specialist',
            ],
          },
          {
            stepNumber: 2,
            title: 'Fully quit and reopen the VPN client',
            disconnectWarning:
              'Temporary disconnect warning: restarting the VPN client will reset the network tunnel for a few seconds.',
            instruction:
              'Fully close the VPN client (including from the system tray icon next to the clock), wait 10 seconds, reopen it, and try connecting while checking your phone for any MFA approval prompt.',
            quickReplies: [
              'Connected · Issue resolved!',
              'Still blocked · Talk to a specialist',
            ],
          },
        ],
      },
    },
  },
];
