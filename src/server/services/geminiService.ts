import type { GoogleGenAI } from '@google/genai';

export type GeminiHealthStatus = 'ready' | 'unconfigured' | 'invalid_key';
let geminiKeyStatus: GeminiHealthStatus = 'unconfigured';

export function getGeminiKeyStatus(): GeminiHealthStatus {
  return geminiKeyStatus;
}

export function normalizeGeminiApiKey(raw: string | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();

  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }

  if (/^[A-Z0-9_]+=/i.test(value)) {
    value = value.slice(value.indexOf('=') + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).trim();
    }
  }

  if (
    !value ||
    value === 'MY_GEMINI_API_KEY' ||
    value.startsWith('YOUR_') ||
    value.length < 10
  ) {
    return null;
  }

  return value;
}

let genAiSdkPromise: Promise<typeof import('@google/genai')> | null = null;
export function loadGenAiSdk(): Promise<typeof import('@google/genai')> {
  if (!genAiSdkPromise) {
    genAiSdkPromise = import('@google/genai');
  }
  return genAiSdkPromise;
}

export async function getGeminiClient(): Promise<{
  ai: GoogleGenAI;
  Type: typeof import('@google/genai').Type;
} | null> {
  const apiKey = normalizeGeminiApiKey(
    process.env.GEMINI_API_KEY ?? process.env.API_KEY
  );
  if (!apiKey) {
    geminiKeyStatus = 'unconfigured';
    return null;
  }
  if (geminiKeyStatus === 'unconfigured') {
    geminiKeyStatus = 'ready';
  }
  const { GoogleGenAI: GoogleGenAICtor, Type } = await loadGenAiSdk();
  return {
    ai: new GoogleGenAICtor({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }),
    Type,
  };
}

export function classifyGeminiError(error: unknown): {
  code: string;
  retryable: boolean;
} {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (msg.includes('API_KEY_INVALID') || msg.includes('API key not valid')) {
    return { code: 'API_KEY_INVALID', retryable: false };
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('"code":403')) {
    return { code: 'PERMISSION_DENIED', retryable: false };
  }
  if (msg.includes('NOT_FOUND') || msg.includes('"code":404')) {
    return { code: 'MODEL_NOT_FOUND', retryable: false };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('"code":429')) {
    return { code: 'RESOURCE_EXHAUSTED', retryable: true };
  }
  if (msg.includes('"code":400') || msg.includes('INVALID_ARGUMENT')) {
    return { code: 'INVALID_ARGUMENT', retryable: false };
  }
  return { code: 'TRANSIENT_OR_NETWORK', retryable: true };
}

export async function withGeminiRetry<T>(
  operation: () => Promise<T>,
  maxRetries = 2
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      const result = await operation();
      geminiKeyStatus = 'ready';
      return result;
    } catch (error) {
      const { code, retryable } = classifyGeminiError(error);
      if (code === 'API_KEY_INVALID' || code === 'PERMISSION_DENIED') {
        geminiKeyStatus = 'invalid_key';
      }
      if (!retryable || attempt >= maxRetries) {
        throw Object.assign(new Error(code), { geminiCode: code });
      }
      attempt += 1;
      const delayMs = 300 * 2 ** (attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export type ServiceTierValue = 'Express $15' | 'Optimización $29' | 'Avanzado $39';

export function normalizeCategoryForOs(category: string, osType: string): string {
  if (
    osType !== 'Windows' &&
    (category === 'Windows lento o bajo rendimiento' ||
      category === 'Actualizaciones de Windows')
  ) {
    return 'Sistema Operativo/Lentitud';
  }
  return category;
}

export function classifyLaunchScenario(
  category: string,
  description: string,
  osType: string = 'Windows'
): { suggestedCategory: string; suggestedTier: ServiceTierValue } {
  const lower = description.toLowerCase();

  if (/pantalla azul|bsod|volcado|minidump|stop code|kernel panic|reinicio inesperado/i.test(lower)) {
    return { suggestedCategory: 'Pantallazos azules (BSOD)', suggestedTier: 'Avanzado $39' };
  }
  if (/vpn|wireguard|fortinet|openvpn|cisco|rdp|escritorio remoto|acceso remoto|teletrabajo/i.test(lower)) {
    return { suggestedCategory: 'VPN y acceso remoto', suggestedTier: 'Avanzado $39' };
  }
  if (/recupera|archivo.*borr|borrad|eliminad|papelera|partici[oó]n|usb da[nñ]|disco.*no reconoce|rescate de datos/i.test(lower)) {
    return { suggestedCategory: 'Recuperación de archivos', suggestedTier: 'Avanzado $39' };
  }
  if (/virus|malware|adware|troyano|secuestr|ransom|pop-?ups?|publicidad invasiva|extensi[oó]n maliciosa/i.test(lower)) {
    return { suggestedCategory: 'Eliminación de malware y virus', suggestedTier: 'Optimización $29' };
  }
  if (/windows update|actualizaci[oó]n.*(windows|macos|sistema)|parche|kb\d+|error 0x800/i.test(lower)) {
    return {
      suggestedCategory: normalizeCategoryForOs('Actualizaciones de Windows', osType),
      suggestedTier: 'Optimización $29',
    };
  }
  if (/lento|lentitud|rendimiento|cpu.*100|disco.*100|arranque|demora en encender/i.test(lower)) {
    return {
      suggestedCategory: normalizeCategoryForOs('Windows lento o bajo rendimiento', osType),
      suggestedTier: 'Optimización $29',
    };
  }
  if (/outlook|microsoft 365|office|pst|ost|mfa|correo|exchange|teams/i.test(lower)) {
    return { suggestedCategory: 'Errores de Microsoft 365 y Outlook', suggestedTier: 'Express $15' };
  }
  if (/impresora|spooler|esc[aá]ner|cola de impresi|driver.*(hp|epson|canon|brother)/i.test(lower)) {
    return { suggestedCategory: 'Configuración de impresoras', suggestedTier: 'Express $15' };
  }
  if (/no abre|no arranca|se cierra|crash|dll|runtime|error al iniciar/i.test(lower)) {
    return { suggestedCategory: 'Aplicaciones que no arrancan', suggestedTier: 'Express $15' };
  }
  if (/wi-?fi|red\b|dns|dhcp|internet|sin conexi[oó]n|ethernet|servidor|dominio|respaldo|migra/i.test(lower)) {
    if (/servidor|dominio|respaldo|migra/i.test(lower)) {
      return {
        suggestedCategory: category === 'Otro' ? 'VPN y acceso remoto' : normalizeCategoryForOs(category, osType),
        suggestedTier: 'Avanzado $39',
      };
    }
    return { suggestedCategory: 'Problemas de Wi-Fi o red', suggestedTier: 'Express $15' };
  }

  const categoryTierMap: Record<string, { cat: string; tier: ServiceTierValue }> = {
    'Windows lento o bajo rendimiento': {
      cat: normalizeCategoryForOs('Windows lento o bajo rendimiento', osType),
      tier: 'Optimización $29',
    },
    'Aplicaciones que no arrancan': { cat: 'Aplicaciones que no arrancan', tier: 'Express $15' },
    'Pantallazos azules (BSOD)': { cat: 'Pantallazos azules (BSOD)', tier: 'Avanzado $39' },
    'Problemas de Wi-Fi o red': { cat: 'Problemas de Wi-Fi o red', tier: 'Express $15' },
    'Errores de Microsoft 365 y Outlook': { cat: 'Errores de Microsoft 365 y Outlook', tier: 'Express $15' },
    'Configuración de impresoras': { cat: 'Configuración de impresoras', tier: 'Express $15' },
    'Eliminación de malware y virus': { cat: 'Eliminación de malware y virus', tier: 'Optimización $29' },
    'Recuperación de archivos': { cat: 'Recuperación de archivos', tier: 'Avanzado $39' },
    'Actualizaciones de Windows': {
      cat: normalizeCategoryForOs('Actualizaciones de Windows', osType),
      tier: 'Optimización $29',
    },
    'VPN y acceso remoto': { cat: 'VPN y acceso remoto', tier: 'Avanzado $39' },
    Impresoras: { cat: 'Configuración de impresoras', tier: 'Express $15' },
    'Correo/Office': { cat: 'Errores de Microsoft 365 y Outlook', tier: 'Express $15' },
    'Sistema Operativo/Lentitud': {
      cat: normalizeCategoryForOs('Windows lento o bajo rendimiento', osType),
      tier: 'Optimización $29',
    },
    'Redes/Wi-Fi': { cat: 'Problemas de Wi-Fi o red', tier: 'Express $15' },
  };

  const matched = categoryTierMap[category];
  if (matched) {
    return { suggestedCategory: matched.cat, suggestedTier: matched.tier };
  }
  return {
    suggestedCategory: normalizeCategoryForOs('Windows lento o bajo rendimiento', osType),
    suggestedTier: 'Express $15',
  };
}

export function buildFallbackReceptionist(input: {
  category: string;
  osType: string;
  description: string;
}) {
  const { category, osType, description } = input;
  const { suggestedCategory, suggestedTier } = classifyLaunchScenario(category, description, osType);
  const isMac = osType === 'Mac';
  const isLinux = osType === 'Linux';
  const isMobile = osType === 'Mobile';

  const slowQuestions = isMac
    ? [
        '¿La lentitud ocurre desde el encendido del Mac o al abrir varias aplicaciones?',
        '¿Has notado alto consumo de CPU o memoria en Monitor de Actividad o ventilador acelerado?',
        '¿Cuánto espacio libre queda aproximadamente en Macintosh HD?',
      ]
    : isLinux
    ? [
        '¿La lentitud ocurre al iniciar sesión o durante tareas pesadas?',
        '¿Observas procesos saturando CPU, RAM o I/O de disco?',
        '¿Cuánto espacio libre queda en la partición raíz o /home?',
      ]
    : [
        '¿La lentitud ocurre desde el encendido del equipo o al abrir varias aplicaciones?',
        '¿Has notado el disco o CPU al 100% en el Administrador de Tareas o ventilador alto?',
        '¿Cuánto espacio libre queda aproximadamente en tu disco principal?',
      ];

  const questionsByCategory: Record<string, string[]> = {
    'Windows lento o bajo rendimiento': slowQuestions,
    'Sistema Operativo/Lentitud': slowQuestions,
    'Aplicaciones que no arrancan': [
      '¿Qué aplicación exacta falla y qué código o mensaje de error aparece al abrirla?',
      '¿El programa dejó de funcionar después de una actualización o instalación reciente?',
      isMac
        ? '¿macOS muestra un aviso de permisos en Privacidad y Seguridad o se cierra al instante?'
        : '¿Ocurre en tu usuario actual o también con permisos elevados?',
    ],
    'Pantallazos azules (BSOD)': isMac
      ? [
          '¿Muestra el mensaje "Tu Mac se ha reiniciado debido a un problema" (Kernel Panic)?',
          '¿El reinicio ocurre al conectar un adaptador externo, abrir una app o aleatoriamente?',
          '¿El Mac logra iniciar sesión normalmente o se reinicia en bucle?',
        ]
      : [
          '¿Qué código de detención muestra la pantalla azul (ej. CRITICAL_PROCESS_DIED, DRIVER_IRQL)?',
          '¿El pantallazo ocurre al conectar un dispositivo USB, abrir un programa o de forma aleatoria?',
          '¿El equipo logra iniciar normalmente o entra en bucle de recuperación?',
        ],
    'Problemas de Wi-Fi o red': [
      '¿La desconexión afecta únicamente a este equipo o a otros teléfonos/computadoras en la misma red?',
      '¿Aparece el icono de Wi-Fi sin acceso a Internet o no detecta ninguna red?',
      '¿Ocurre por Wi-Fi o también conectando un cable Ethernet directo al router?',
    ],
    'Errores de Microsoft 365 y Outlook': [
      '¿El problema ocurre en Outlook de escritorio o también al ingresar por navegador (webmail)?',
      '¿Solicita contraseña en bucle, falla la verificación MFA o muestra error de sincronización?',
      '¿La cuenta pertenece a Microsoft 365 empresarial/educativo o es cuenta personal?',
    ],
    'Configuración de impresoras': [
      '¿La impresora está conectada por cable USB directo o mediante Wi-Fi/red compartida?',
      '¿Los trabajos quedan atascados en la cola de impresión o aparece como "Sin conexión"?',
      '¿Se cambió recientemente el router, la clave Wi-Fi o se actualizó el sistema operativo?',
    ],
    'Eliminación de malware y virus': [
      '¿Ves ventanas emergentes (pop-ups), redirecciones en el navegador o consumo extraño de recursos?',
      '¿Instalaste recientemente algún programa gratuito, extensión de navegador o archivo adjunto?',
      '¿Necesitas conservar tus navegadores con marcadores y contraseñas guardadas tras la limpieza?',
    ],
    'Recuperación de archivos': [
      '¿Los archivos estaban en el disco interno del equipo, memoria USB o disco externo?',
      '¿Se eliminaron de la Papelera o la unidad dejó de reconocerse o pidió formateo?',
      '¿Has seguido guardando archivos nuevos en esa misma unidad después de notar la pérdida?',
    ],
    'Actualizaciones de Windows': [
      '¿La actualización queda congelada en un porcentaje o revierte los cambios al reiniciar?',
      '¿Qué código de error muestra Windows Update (ej. 0x80070002, 0x800f0922)?',
      '¿El equipo presenta fallas desde la instalación de un parche reciente que requiera desinstalarse?',
    ],
    'VPN y acceso remoto': [
      '¿Qué cliente VPN o protocolo utilizas (WireGuard, Fortinet, OpenVPN, Cisco, VPN nativa)?',
      '¿El túnel logra autenticar pero no abre recursos internos, o falla antes de conectar?',
      '¿Utilizas Escritorio Remoto hacia un equipo de oficina o servidor interno?',
    ],
    Otro: [
      '¿El incidente bloquea por completo tu trabajo actual o es intermitente?',
      '¿Necesitas respaldo previo de archivos antes de aplicar cambios en el sistema?',
      '¿Tienes permisos de administrador local en el equipo?',
    ],
  };

  const preDiagnosisMap: Record<string, string> = {
    'Windows lento o bajo rendimiento': `Pre-diagnóstico AI Receptionist (${osType}): Saturación de procesos en segundo plano, aplicaciones de inicio o almacenamiento que requieren optimización controlada.`,
    'Sistema Operativo/Lentitud': `Pre-diagnóstico AI Receptionist (${osType}): Saturación de procesos en segundo plano, elementos de arranque o almacenamiento que requieren revisión en ${osType}.`,
    'Aplicaciones que no arrancan': `Pre-diagnóstico AI Receptionist (${osType}): Probable conflicto de dependencias, corrupción de caché de usuario o permisos locales en ${osType}.`,
    'Pantallazos azules (BSOD)': isMac
      ? `Pre-diagnóstico AI Receptionist (${osType}): Posible conflicto de extensión del sistema, memoria o Kernel Panic en macOS.`
      : `Pre-diagnóstico AI Receptionist (${osType}): Posible fallo de controlador de kernel, corrupción de archivos críticos del sistema o conflicto tras actualización reciente.`,
    'Problemas de Wi-Fi o red': `Pre-diagnóstico AI Receptionist (${osType}): Inestabilidad en adaptador inalámbrico, configuración TCP/IP o resolución DNS incorrecta.`,
    'Errores de Microsoft 365 y Outlook': `Pre-diagnóstico AI Receptionist (${osType}): Probable caché corrupta de Modern Auth, perfil de correo dañado o conflicto de licenciamiento.`,
    'Configuración de impresoras': `Pre-diagnóstico AI Receptionist (${osType}): Posible bloqueo en cola de impresión, desajuste de puerto IPP/AirPrint/TCP o controlador incompatible.`,
    'Eliminación de malware y virus': `Pre-diagnóstico AI Receptionist (${osType}): Posible presencia de adware, procesos persistentes o secuestro de configuración de navegadores.`,
    'Recuperación de archivos': `Pre-diagnóstico AI Receptionist (${osType}): Pérdida lógica de archivos o tabla de particiones; se priorizará escaneo de solo lectura para evitar sobrescritura.`,
    'Actualizaciones de Windows': `Pre-diagnóstico AI Receptionist (${osType}): Corrupción en caché de actualizaciones o conflicto de controlador durante actualización del sistema.`,
    'VPN y acceso remoto': `Pre-diagnóstico AI Receptionist (${osType}): Desajuste en adaptador virtual VPN, rutas divididas, MTU o bloqueo de puertos de acceso remoto.`,
    Otro: `Pre-diagnóstico AI Receptionist (${osType}): Incidencia de software o configuración apta para resolución remota supervisada.`,
  };

  const slowSelfService = isMac
    ? [
        'Abre Monitor de Actividad (Aplicaciones → Utilidades) y revisa qué app consume más CPU o memoria.',
        'Revisa Ajustes del Sistema → General → Ítems de inicio de sesión y desactiva apps innecesarias al encender.',
      ]
    : isLinux
    ? [
        'Verifica procesos con mayor consumo en el monitor del sistema o terminal (`top` / `htop`) y espacio en disco (`df -h`).',
        'Reinicia el equipo para liberar sesiones o procesos bloqueados en segundo plano.',
      ]
    : isMobile
    ? [
        'Comprueba el espacio libre en Almacenamiento (procura dejar al menos 15% disponible).',
        'Cierra apps en segundo plano y reinicia el dispositivo para liberar memoria.',
      ]
    : [
        'Abre el Administrador de Tareas (Ctrl + Shift + Esc) y verifica qué proceso consume más disco o CPU.',
        'Desactiva aplicaciones innecesarias en la pestaña "Aplicaciones de arranque" y reinicia el equipo.',
      ];

  const selfServiceByCategory: Record<string, string[]> = {
    'Windows lento o bajo rendimiento': slowSelfService,
    'Sistema Operativo/Lentitud': slowSelfService,
    'Aplicaciones que no arrancan': isMac
      ? [
          'Cierra por completo la app (Cmd + Q) y verifica en Ajustes del Sistema → Privacidad y Seguridad si requiere autorización.',
          'Reinicia tu Mac e intenta abrir la aplicación nuevamente comprobando si hay actualización pendiente.',
        ]
      : [
          'Reinicia el equipo e intenta abrir la aplicación verificando permisos de ejecución.',
          'Comprueba si la aplicación tiene actualizaciones pendientes o si fue bloqueada por la protección del sistema.',
        ],
    'Pantallazos azules (BSOD)': [
      'Desconecta periféricos USB o adaptadores no esenciales y reinicia para probar estabilidad.',
      isMac
        ? 'Anota si aparece el reporte "Tu Mac se ha reiniciado debido a un problema" para revisar el registro de Kernel Panic.'
        : 'Anota el código de detención para que el especialista analice el volcado de memoria.',
    ],
    'Problemas de Wi-Fi o red': [
      'Desactiva y vuelve a activar el Wi-Fi durante 10 segundos o reinicia tu router durante 30 segundos.',
      'Comprueba si otros dispositivos en la misma red sí tienen internet para descartar fallo del proveedor.',
    ],
    'Errores de Microsoft 365 y Outlook': isMac
      ? [
          'Verifica si puedes abrir tu correo desde el navegador web (outlook.office.com) para confirmar que la cuenta está activa.',
          'Cierra Outlook por completo (Cmd + Q) y vuelve a abrirlo comprobando si solicita reautenticación.',
        ]
      : [
          'Verifica si puedes abrir tu correo desde el navegador web (outlook.office.com) para confirmar que la cuenta está activa.',
          'Cierra completamente Outlook y vuelve a iniciarlo verificando tu sesión de Microsoft 365.',
        ],
    'Configuración de impresoras': [
      'Confirma que la impresora esté encendida, sin luces de alerta y conectada a la misma red Wi-Fi que tu equipo.',
      isMac
        ? 'Abre Ajustes del Sistema → Impresoras y escáneres y verifica que no aparezca pausada o sin conexión.'
        : 'Abre "Impresoras y escáneres" y verifica que no esté marcada la opción "Usar impresora sin conexión".',
    ],
    'Eliminación de malware y virus': [
      'Cierra las pestañas sospechosas sin hacer clic en botones de descarga ni ingresar contraseñas.',
      'Revisa las extensiones instaladas en tu navegador y desactiva las que no reconozcas.',
    ],
    'Recuperación de archivos': [
      'Detén inmediatamente el guardado de archivos nuevos en esa unidad para evitar sobrescribir los datos.',
      'Revisa primero la Papelera del sistema y el historial en la nube si sincronizas documentos.',
    ],
    'Actualizaciones de Windows': [
      'Comprueba que tengas al menos 15 GB libres en el disco principal antes de reintentar la actualización.',
      'Reinicia el equipo y ejecuta la comprobación de actualizaciones desde Configuración / Ajustes del Sistema.',
    ],
    'VPN y acceso remoto': [
      'Confirma que tu conexión a internet base funciona antes de iniciar el cliente VPN.',
      'Cierra y vuelve a abrir el cliente VPN verificando si requiere aprobación MFA en tu teléfono.',
    ],
    Otro: [
      'Reinicia el equipo para liberar bloqueos temporales de memoria o servicios.',
      'Anota cualquier mensaje o código exacto de error para acelerar el diagnóstico.',
    ],
  };

  const normalizedPrimary = normalizeCategoryForOs(
    description.trim().length >= 8 ? suggestedCategory : category === 'Otro' ? suggestedCategory : category,
    osType
  );
  const resolvedQuestions =
    questionsByCategory[normalizedPrimary] ??
    questionsByCategory[suggestedCategory] ??
    questionsByCategory.Otro;
  const resolvedPreDiag =
    preDiagnosisMap[normalizedPrimary] ??
    preDiagnosisMap[suggestedCategory] ??
    preDiagnosisMap.Otro;
  const resolvedSelfService =
    selfServiceByCategory[normalizedPrimary] ??
    selfServiceByCategory[suggestedCategory] ??
    selfServiceByCategory.Otro;

  const needsRemoteSpecialist =
    suggestedTier !== 'Express $15' ||
    /bsod|pantalla azul|kernel panic|virus|malware|recupera|vpn|rdp|outlook|pst|ost|spooler/i.test(
      description.toLowerCase()
    );

  return {
    followUpQuestions: resolvedQuestions,
    selfServiceSteps: resolvedSelfService,
    needsRemoteSpecialist,
    preDiagnosis: `${resolvedPreDiag} Síntoma reportado: "${description.trim().slice(0, 140)}".`,
    suggestedCategory: normalizeCategoryForOs(suggestedCategory, osType),
    suggestedTier,
    estimatedMinutes: suggestedTier === 'Express $15' ? 20 : suggestedTier === 'Optimización $29' ? 35 : 45,
    confidenceNote: 'Evaluación inicial generada por IA para acelerar el enlace con el técnico.',
    source: 'fallback' as const,
  };
}

export function buildFallbackReport(input: {
  ticketCode: string;
  clientName: string;
  category: string;
  osType: string;
  serviceTier: string;
  problemDescription: string;
  rawNotes: string;
  includePreventive?: boolean;
}) {
  const cleanNotes =
    input.rawNotes.trim() ||
    'Se ejecutó diagnóstico integral, corrección de configuración y verificación de estabilidad.';
  const lines = [
    `INFORME TÉCNICO DE CIERRE · ${input.ticketCode}`,
    `Cliente: ${input.clientName} | Plataforma: ${input.osType} | Categoría: ${input.category} | Plan: ${input.serviceTier}`,
    `1. Incidencia Reportada: ${input.problemDescription}`,
    `2. Intervención Realizada: ${cleanNotes}`,
    `3. Validación y Seguridad: Se realizaron pruebas funcionales con el usuario en vivo y se cerró el túnel remoto cifrado sin accesos residuales.`,
  ];
  if (input.includePreventive !== false) {
    lines.push(
      `4. Recomendación Preventiva: Mantener respaldos periódicos y actualizaciones críticas del sistema al día.`
    );
  }
  const report = lines.join('\n');

  return { report, source: 'fallback' as const };
}

export function buildFallbackAssistant(input: {
  category: string;
  osType: string;
  problemDescription: string;
}) {
  const isMac = input.osType === 'Mac';
  const isLinux = input.osType === 'Linux';
  const isMobile = input.osType === 'Mobile';
  const stepsByCategory: Record<string, string[]> = {
    'Windows lento o bajo rendimiento': isMac
      ? [
          'Revisar Monitor de Actividad (CPU/Memoria/Disco) y LaunchAgents de terceros.',
          'Verificar espacio libre APFS y reconstruir índice Spotlight si consume >60% CPU.',
          'Ejecutar Primeros Auxilios en Utilidad de Discos si hay bloqueos de lectura.',
        ]
      : isLinux
      ? [
          'Inspeccionar `htop` / `iotop` y servicios systemd con alto consumo de CPU o I/O.',
          'Verificar espacio en particiones (`df -h`), logs `journalctl -p 3 -xb` y swap.',
          'Limpiar caché de paquetes y validar controladores gráficos o kernel activo.',
        ]
      : isMobile
      ? [
          'Verificar espacio de almacenamiento libre y aplicaciones consumiendo batería o CPU en segundo plano.',
          'Limpiar caché de aplicaciones pesadas y validar actualizaciones del sistema operativo.',
          'Reiniciar en modo seguro para descartar conflictos con apps recién instaladas.',
        ]
      : [
          'Auditar Administrador de Tareas y deshabilitar programas de inicio innecesarios.',
          'Ejecutar `sfc /scannow`, `DISM /Online /Cleanup-Image /RestoreHealth` y revisar salud SMART.',
          'Limpiar archivos temporales, ajustar memoria virtual y verificar procesos en segundo plano.',
        ],
    'Aplicaciones que no arrancan': isMac
      ? [
          'Revisar registros de fallos en Consola (Crash Reports) y permisos en Privacidad y Seguridad.',
          'Validar caché de preferencias en `~/Library/Preferences` y firma Gatekeeper.',
          'Reparar dependencias o reinstalar versión limpia manteniendo datos del usuario.',
        ]
      : [
          'Inspeccionar Visor de Eventos (Registros de Aplicación) para identificar módulo/DLL con error.',
          'Reparar librerías Microsoft Visual C++ Redistributable y .NET Framework.',
          'Restablecer caché de aplicación en `%AppData%` / `%LocalAppData%` y probar ejecución.',
        ],
    'Pantallazos azules (BSOD)': isMac
      ? [
          'Inspeccionar reportes de Kernel Panic en `/Library/Logs/DiagnosticReports`.',
          'Desconectar periféricos USB-C/Thunderbolt de terceros y validar temperaturas/ventilación.',
          'Ejecutar Diagnóstico Apple y Primeros Auxilios en Utilidad de Discos.',
        ]
      : isLinux
      ? [
          'Revisar logs de kernel (`dmesg -T` / `journalctl -k -b -1`) para aislar fallos de módulo o RAM.',
          'Validar temperatura de CPU/GPU, salud SMART del disco y parámetros del kernel.',
          'Probar arranque con el kernel anterior estable desde GRUB.',
        ]
      : isMobile
      ? [
          'Comprobar registros de reinicio reciente, temperatura del equipo y espacio libre.',
          'Actualizar el sistema y desinstalar aplicaciones conflictivas en modo seguro.',
          'Verificar estado de batería y respaldo preventivo de archivos.',
        ]
      : [
          'Analizar archivos de volcado en `C:\\Windows\\Minidump` para aislar el controlador causante.',
          'Ejecutar `DISM` y `sfc /scannow` y verificar actualizaciones/reversión de drivers críticos.',
          'Comprobar temperatura, salud SMART de almacenamiento y eventos Kernel-Power.',
        ],
    'Problemas de Wi-Fi o red': isMac
      ? [
          'Renovar concesión DHCP y verificar servidores DNS (1.1.1.1 / 8.8.8.8).',
          'Revisar prioridad de orden de servicios de red y perfil Wi-Fi guardado.',
          'Ejecutar prueba de latencia, pérdida de paquetes y trazado de ruta.',
        ]
      : [
          'Ejecutar `ipconfig /flushdns`, `netsh winsock reset` y `netsh int ip reset`.',
          'Validar controlador del adaptador Wi-Fi y deshabilitar ahorro agresivo de energía.',
          'Comprobar puerta de enlace, DNS alternativos y estabilidad de ping.',
        ],
    'Errores de Microsoft 365 y Outlook': isMac
      ? [
          'Limpiar entradas de Microsoft Identity en Acceso a Llaveros (Keychain Access).',
          'Verificar versión de Outlook for Mac y estado de activación Microsoft 365.',
          'Probar perfil limpio y confirmar sincronización Exchange / IMAP.',
        ]
      : [
          'Limpiar credenciales cacheadas en Windows Credential Manager y tokens WAM.',
          'Ejecutar `outlook.exe /safe`, usar ScanPST si aplica o recrear perfil OST.',
          'Validar conectividad TLS 1.2+, registro DNS Autodiscover y licenciamiento 365.',
        ],
    'Configuración de impresoras': isMac
      ? [
          'Verificar estado de CUPS en http://localhost:631 y reiniciar cola de impresión.',
          'Validar conectividad IPP/AirPrint con ping e ipconfig getifaddr en0.',
          'Restablecer sistema de impresión si el controlador presenta errores de filtro.',
        ]
      : [
          'Reiniciar servicio Print Spooler (`net stop spooler && net start spooler`) y limpiar `C:\\Windows\\System32\\spool\\PRINTERS`.',
          'Verificar puerto TCP/IP estándar o WSD en Propiedades de impresora.',
          'Probar página de diagnóstico tras instalar controlador oficial del fabricante.',
        ],
    'Eliminación de malware y virus': isMac
      ? [
          'Auditar `LaunchAgents`, `LaunchDaemons` y perfiles de configuración sospechosos.',
          'Limpiar extensiones maliciosas y políticas forzadas en Safari/Chrome/Edge.',
          'Ejecutar escaneo antimalware y verificar reglas de firewall/DNS.',
        ]
      : [
          'Revisar procesos activos, tareas programadas y entradas Run/RunOnce en el registro.',
          'Ejecutar análisis completo con Microsoft Defender / herramienta de desinfección y limpiar adware.',
          'Restablecer políticas de navegadores, DNS del adaptador y verificar integridad del sistema.',
        ],
    'Recuperación de archivos': [
      'Detener escrituras en la unidad afectada y trabajar en modo solo lectura o hacia unidad destino distinta.',
      'Verificar estado de tabla de particiones, permisos NTFS/APFS o carpetas ocultas.',
      'Ejecutar recuperación controlada de archivos eliminados y validar apertura íntegra de documentos.',
    ],
    'Actualizaciones de Windows': isMac
      ? [
          'Verificar espacio libre disponible para la actualización de macOS y estado de descarga en `softwareupdate`.',
          'Validar integridad del instalador y reiniciar en modo seguro si el paquete queda detenido.',
          'Confirmar respaldo Time Machine antes de aplicar la actualización del sistema.',
        ]
      : isLinux
      ? [
          'Inspeccionar bloqueos de gestor de paquetes (`apt`/`dnf`) y paquetes parcialmente configurados.',
          'Limpiar caché de repositorios, resolver dependencias y validar espacio en `/boot`.',
          'Confirmar kernel activo y arrancar con versión estable de respaldo si es necesario.',
        ]
      : [
          'Detener servicios `wuauserv` y `bits`, limpiar caché `SoftwareDistribution` y `catroot2`.',
          'Ejecutar `DISM /Online /Cleanup-Image /RestoreHealth` y `sfc /scannow`.',
          'Verificar espacio en disco y aplicar o revertir de forma segura el parche conflictivo.',
        ],
    'VPN y acceso remoto': isMac
      ? [
          'Revisar perfiles VPN, certificados y orden de interfaces de red.',
          'Validar resolución DNS dividida (Split DNS) y puertos de salida en firewall.',
          'Probar conexión hacia host interno o cliente RDP tras ajustar MTU.',
        ]
      : [
          'Inspeccionar adaptador virtual TAP/WireGuard/Fortinet y ajustar MTU si el túnel cae.',
          'Verificar reglas de Firewall, servicios de Escritorio Remoto (RDP) y NLA.',
          'Validar rutas estáticas, DNS interno de oficina y prueba de acceso extremo a extremo.',
        ],
    Otro: [
      'Confirmar alcance exacto de la falla y respaldo preventivo de archivos críticos.',
      'Inspeccionar registros de eventos recientes y permisos de usuario local.',
      'Validar funcionamiento completo junto al cliente antes del cierre.',
    ],
  };

  const aliasMap: Record<string, string> = {
    Impresoras: 'Configuración de impresoras',
    'Correo/Office': 'Errores de Microsoft 365 y Outlook',
    'Sistema Operativo/Lentitud': 'Windows lento o bajo rendimiento',
    'Redes/Wi-Fi': 'Problemas de Wi-Fi o red',
  };
  const resolvedKey = aliasMap[input.category] ?? input.category;
  const displayCategory = normalizeCategoryForOs(input.category, input.osType);

  return {
    checklist: stepsByCategory[resolvedKey] ?? stepsByCategory.Otro,
    diagnosticSummary: `Guía rápida para ${input.osType} (${displayCategory}): priorizar verificación de causa raíz sobre "${input.problemDescription.slice(0, 90)}".`,
    source: 'fallback' as const,
  };
}
