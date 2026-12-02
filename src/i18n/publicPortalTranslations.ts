import type {
  CategoryOption,
  IssueCategory,
  OperatingSystem,
  PymePlanConfig,
  SaasPlanConfig,
  ServiceTier,
  ServiceTierConfig,
  SupportedLanguage,
  TechnicianCommissionTier,
} from '../types/support';
import { PRICING_CONFIG } from '../config/pricing';
import { deriveInitialDiagnosisSummary, formatCategoryForOs } from '../utils/ticketLogic';

export function getLocalizedTierDisplayName(tier: ServiceTier | string, lang: SupportedLanguage): string {
  if (tier === 'session_30' || tier === 'session_50' || tier === 'session_60') {
    return PRICING_CONFIG.plans[tier].label[lang];
  }
  const base = String(tier).split(' $')[0];
  if (lang === 'es') return base;
  if (base === 'Express') return 'Express';
  if (base === 'Optimización') return 'Optimization';
  if (base === 'Avanzado') return 'Advanced';
  if (base === 'Pyme Esencial') return 'SMB Essential';
  if (base === 'Pyme Corporativo') return 'SMB Business';
  return base;
}

export function getLocalizedTierFullLabel(tier: ServiceTier | string, lang: SupportedLanguage): string {
  if (tier === 'session_30' || tier === 'session_50' || tier === 'session_60') {
    return PRICING_CONFIG.plans[tier].label[lang];
  }
  if (lang === 'es') return String(tier);
  return String(tier)
    .replace('Optimización', 'Optimization')
    .replace('Avanzado', 'Advanced')
    .replace('Pyme Esencial', 'SMB Essential')
    .replace('Pyme Corporativo', 'SMB Business')
    .replace('/mes', '/mo');
}

const EN_CATEGORY_COPY: Partial<
  Record<
    IssueCategory,
    {
      label: string;
      summary: string;
      examples: string[];
    }
  >
> = {
  'Windows lento o bajo rendimiento': {
    label: 'Slow Windows or poor performance',
    summary:
      'We make your PC start faster and run smoothly without freezes or background apps slowing down your work.',
    examples: ['Slow startup', 'Freezes opening apps', 'Loud fan noise'],
  },
  'Aplicaciones que no arrancan': {
    label: 'Apps that won’t open or keep crashing',
    summary:
      'We get your programs opening normally again without unexpected crashes or startup errors.',
    examples: ['App won’t launch', 'Closes unexpectedly', 'Install error'],
  },
  'Pantallazos azules (BSOD)': {
    label: 'Blue screens (BSOD) or random restarts',
    summary:
      'We pinpoint what causes sudden restarts or blue screens and restore stability to your computer.',
    examples: ['Sudden blue screen', 'Restarts on its own', 'Shuts down mid-work'],
  },
  'Problemas de Wi-Fi o red': {
    label: 'Wi-Fi or network connection issues',
    summary:
      'We restore a stable internet and local network connection with no drops during calls or work.',
    examples: ['No internet access', 'Wi-Fi keeps dropping', 'Slow network on PC'],
  },
  'Errores de Microsoft 365 y Outlook': {
    label: 'Microsoft 365 & Outlook errors',
    summary:
      'We get Outlook, Word, Excel, and OneDrive running smoothly without losing your emails or files.',
    examples: ['Outlook won’t open', 'Endless password prompt', 'Activate Microsoft 365'],
  },
  'Configuración de impresoras': {
    label: 'Printer setup & troubleshooting',
    summary:
      'We connect your printer over Wi-Fi or USB cable and get your documents printing right away.',
    examples: ['Shows offline', 'Stuck print jobs', 'Set up on a new PC'],
  },
  'Eliminación de malware y virus': {
    label: 'Malware & virus removal',
    summary:
      'We clean up intrusive ads, suspicious pop-ups, and malware while protecting your personal files.',
    examples: ['Pop-up alerts', 'Browser adware', 'Suspected virus'],
  },
  'Recuperación de archivos': {
    label: 'File recovery assistance',
    summary:
      'We help you recover accidentally deleted documents, photos, or folders and back them up safely.',
    examples: ['Deleted files', 'USB or drive won’t open', 'Safe backup'],
  },
  'Actualizaciones de Windows': {
    label: 'Windows Update issues',
    summary:
      'We unblock stuck updates or restart failures so your PC runs normally again.',
    examples: ['Stuck updating', 'Fails on restart', 'Error after update'],
  },
  'VPN y acceso remoto': {
    label: 'VPN & remote access setup',
    summary:
      'We configure secure access to your office or remote workplace so you can connect without blocks.',
    examples: ['VPN won’t connect', 'Work access', 'Remote desktop'],
  },
  Impresoras: {
    label: 'Printers',
    summary: 'Printer setup, queue troubleshooting, and wireless connectivity.',
    examples: ['Offline printer', 'Stuck queue'],
  },
  'Correo/Office': {
    label: 'Email / Office',
    summary: 'Outlook, Microsoft 365, and desktop productivity apps.',
    examples: ['Outlook sync', 'Activation'],
  },
  'Sistema Operativo/Lentitud': {
    label: 'Operating System / Slowness',
    summary: 'Performance tuning, startup cleanup, and system stability.',
    examples: ['Slow boot', 'High CPU'],
  },
  'Redes/Wi-Fi': {
    label: 'Network / Wi-Fi',
    summary: 'Internet drops, DNS resolution, and local network setup.',
    examples: ['Wi-Fi drops', 'No internet'],
  },
  Otro: {
    label: 'Other technical issue',
    summary: 'General remote IT troubleshooting for your device.',
    examples: ['Custom issue'],
  },
};

export function getLocalizedCategoryOption(
  option: CategoryOption,
  lang: SupportedLanguage
): CategoryOption {
  if (lang === 'es') return option;
  const en = EN_CATEGORY_COPY[option.id];
  if (!en) return option;
  return {
    ...option,
    label: en.label,
    summary: en.summary,
    examples: en.examples,
  };
}

export function getLocalizedCategoryForOs(
  category: IssueCategory | string,
  osType: OperatingSystem | null | undefined,
  lang: SupportedLanguage
): string {
  if (lang === 'es') {
    return formatCategoryForOs(category, osType);
  }

  if (osType === 'Mac') {
    if (
      category === 'Windows lento o bajo rendimiento' ||
      category === 'Sistema Operativo/Lentitud'
    ) {
      return 'Slow macOS or poor performance';
    }
    if (category === 'Actualizaciones de Windows') return 'macOS updates';
    if (category === 'Pantallazos azules (BSOD)') return 'Unexpected restarts / Kernel Panic';
  }
  if (osType === 'Linux') {
    if (
      category === 'Windows lento o bajo rendimiento' ||
      category === 'Sistema Operativo/Lentitud'
    ) {
      return 'Slow Linux or high resource usage';
    }
    if (category === 'Actualizaciones de Windows') return 'System & package updates';
    if (category === 'Pantallazos azules (BSOD)') return 'Boot failure or Kernel Panic';
  }
  if (osType === 'Mobile') {
    if (
      category === 'Windows lento o bajo rendimiento' ||
      category === 'Sistema Operativo/Lentitud'
    ) {
      return 'Slow mobile device or low storage';
    }
    if (category === 'Actualizaciones de Windows') return 'Mobile OS updates';
    if (category === 'Pantallazos azules (BSOD)') return 'Device restarts or freezes';
  }

  return EN_CATEGORY_COPY[category as IssueCategory]?.label ?? String(category);
}

export function getLocalizedServiceTier(
  tier: ServiceTierConfig,
  lang: SupportedLanguage
): ServiceTierConfig & { displayName: string } {
  const displayName = getLocalizedTierDisplayName(tier.id, lang);
  if (lang === 'es') {
    return { ...tier, displayName };
  }

  if (tier.id === 'session_30' || tier.id === 'Express $15') {
    return {
      ...tier,
      displayName,
      eyebrow: 'Base Session · Up to 30 min',
      summary: PRICING_CONFIG.plans.session_30.description.en,
      features: [
        'Printers & scanners',
        'Outlook / Microsoft 365 email',
        'Wi-Fi, network & quick setup',
      ],
    };
  }
  if (tier.id === 'session_50' || tier.id === 'Optimización $29') {
    return {
      ...tier,
      displayName,
      eyebrow: 'Full Performance · Up to 50 min',
      summary: PRICING_CONFIG.plans.session_50.description.en,
      features: [
        'Deep Windows cleanup',
        'Malware & slow background process removal',
        'Startup & Windows Update optimization',
      ],
    };
  }
  if (tier.id === 'session_60' || tier.id === 'Avanzado $39') {
    return {
      ...tier,
      displayName,
      eyebrow: 'Complex Support · Up to 60 min',
      summary: PRICING_CONFIG.plans.session_60.description.en,
      features: [
        'Blue screens (BSOD) & critical errors',
        'Corporate VPN setup',
        'File recovery & backups',
      ],
    };
  }
  return { ...tier, displayName };
}

export function getLocalizedPymePlan(
  plan: PymePlanConfig,
  lang: SupportedLanguage
): PymePlanConfig {
  if (lang === 'es') return plan;
  if (plan.id === 'pyme-39') {
    return {
      ...plan,
      name: 'SMB Essential',
      devicesLimit: 'Up to 5 devices',
      summary: 'Unattended installed agent and priority monthly help desk.',
      features: [
        'Up to 5 networked devices covered',
        'Unattended RustDesk agent setup',
        'Access to available technical reports on the platform',
      ],
    };
  }
  if (plan.id === 'pyme-79') {
    return {
      ...plan,
      name: 'SMB Business',
      devicesLimit: 'Up to 15 devices',
      summary: 'Monthly plan for small business teams; scope subject to configuration.',
      features: [
        'Request handling according to plan terms',
        'Tools available based on contracted configuration',
        'Access to available platform service records',
      ],
    };
  }
  return plan;
}

export function getLocalizedSaasPlan(
  plan: SaasPlanConfig,
  lang: SupportedLanguage
): SaasPlanConfig {
  if (lang === 'es') return plan;
  if (plan.id === 'starter-29') {
    return {
      ...plan,
      seats: 'Up to 3 internal technicians',
      summary: 'For IT support teams digitizing their remote help desk.',
      features: [
        'White-label connection room (/sesion/RS-XXXX)',
        'Manual dispatch & real-time queue',
        'Help desk tools available on the platform',
      ],
    };
  }
  if (plan.id === 'growth-49') {
    return {
      ...plan,
      seats: 'Up to 10 independent technicians',
      summary: 'Growth plan with support and automation features subject to availability.',
      features: [
        'Ticket assignment based on available features',
        'Organization member management',
        'Automation tools subject to availability',
      ],
    };
  }
  if (plan.id === 'scale-79') {
    return {
      ...plan,
      seats: 'Capacity & scope to be confirmed',
      summary: 'Advanced capabilities subject to configuration and service agreement.',
      features: [
        'Multi-company management features subject to product availability',
        'Remote integrations according to contracted setup',
        'Volume & response terms defined in the service agreement',
      ],
    };
  }
  return plan;
}

export function getLocalizedCommissionTier(
  tier: TechnicianCommissionTier,
  lang: SupportedLanguage
): TechnicianCommissionTier {
  if (lang === 'es') return tier;
  const labelMap: Record<string, { label: string; rangeLabel: string }> = {
    base: { label: 'Base Tier', rangeLabel: '0 – 25 incidents/mo' },
    pro: { label: 'Pro Tier', rangeLabel: '26 – 100 incidents/mo' },
    senior: { label: 'Senior Tier', rangeLabel: '101 – 250 incidents/mo' },
    elite: { label: 'Elite Tier', rangeLabel: '251 – 500+ incidents/mo' },
  };
  const localized = labelMap[tier.id];
  if (!localized) return tier;
  return {
    ...tier,
    label: localized.label,
    rangeLabel: localized.rangeLabel,
  };
}

export function getLocalizedInitialDiagnosisSummary(
  category: IssueCategory,
  osType: OperatingSystem,
  problemDescription: string,
  lang: SupportedLanguage
): string {
  if (lang === 'es') {
    return deriveInitialDiagnosisSummary(category, osType, problemDescription);
  }
  const cleanSnippet = problemDescription.trim().slice(0, 140);
  const catLabel = getLocalizedCategoryForOs(category, osType, 'en');
  return cleanSnippet
    ? `Suggested protocol (${osType} · ${catLabel}): review root cause and safe remediation steps for "${cleanSnippet}".`
    : `Suggested protocol (${osType} · ${catLabel}): verify system status, active services, and live remediation with the client.`;
}

export const PUBLIC_COPY = {
  es: {
    header: {
      navAria: 'Navegación principal',
      mobileNavAria: 'Navegación móvil',
      navDiagnostic: 'Diagnóstico',
      navHowItWorks: 'Cómo funciona',
      navServices: 'Servicios',
      navPlansSaas: 'Planes y SaaS',
      navPlansRates: 'Planes y Tarifas',
      navRates: 'Tarifas',
      languageSwitcherAria: 'Cambiar idioma',
      languageLabel: 'Idioma',
      switchToLight: 'Cambiar a modo claro',
      switchToDark: 'Cambiar a modo oscuro',
      appearance: 'Apariencia',
      darkMode: 'Modo oscuro',
      lightMode: 'Modo claro',
      myTicket: 'Mi ticket',
      resumeTicket: 'Retomar mi ticket (RS-XXXX)',
      operationsCenter: 'Centro de Operaciones',
      operationsCenterMobile: 'Centro de Operaciones (Especialistas)',
      executivePanel: 'Panel Ejecutivo',
      executivePanelMobile: 'Panel Ejecutivo (/admin)',
      myAccount: 'Mi Cuenta',
      signIn: 'Acceder',
      accountLabel: (name: string) => `Cuenta (${name})`,
      signInRegister: 'Acceder / Registrarse (+18)',
      startDiagnostic: 'Iniciar diagnóstico',
      startFreeDiagnostic: 'Iniciar diagnóstico gratuito',
      openMenu: 'Abrir menú de navegación',
      closeMenu: 'Cerrar menú de navegación',
    },
    stickyNav: {
      navAria: 'Navegación rápida de secciones',
      goToPrefix: 'Ir a',
      sections: {
        hero: 'Inicio',
        diagnostico: 'Diagnóstico IA',
        servicios: 'Servicios',
        faq: 'Preguntas Frecuentes',
      },
    },
    hero: {
      eyebrow: 'Soporte remoto con IA + Especialistas',
      titleLine1: 'Tu problema IT,',
      titleLine2: 'un paso más cerca',
      titleLine3: 'de resolverse.',
      subtitle:
        'Cuéntanos qué ocurre en tu equipo Windows. Nuestro asistente IA te guía gratis con pasos seguros; si necesitas conexión remota, un especialista verificado lo resuelve contigo.',
      assistantName: 'Asistente Remote 365',
      prodCardSub: 'Pre-diagnóstico guiado sin costo',
      prodBullets: [
        'Pasos seguros de autoayuda antes de abrir un ticket.',
        'Pre-autorización en garantía: solo se captura al confirmar solución o se libera a $0 USD.',
        'Conexión remota temporal supervisada sin compartir contraseñas.',
      ],
      prodCta: 'Describir mi problema ahora',
      demoBadge: 'DEMO',
      demoPreviewLabel: 'Vista previa interactiva',
      demoTabsAria: 'Escenarios de simulación de chat',
      demoSimulatePrefix: 'Simular escenario',
      demoWriteOwn: 'Escribir mi problema...',
      carouselAria: 'Escenas reales de soporte técnico remoto',
      carouselPrevAria: 'Imagen anterior del carrusel',
      carouselNextAria: 'Siguiente imagen del carrusel',
      carouselDotsAria: 'Seleccionar escena del carrusel',
      carouselPauseAria: 'Pausar carrusel',
      carouselResumeAria: 'Reanudar carrusel',
      carouselSceneAria: (idx: number, total: number) => `Ver escena ${idx} de ${total}`,
      ctaPrimary: 'Diagnosticar mi problema gratis',
      ctaSecondary: 'Conectar con un especialista',
      socialProofStrip: '★ 4.9/5, +2,500 incidencias resueltas, Especialistas verificados',
      mobileRatingScore: '4.9/5',
      mobileRatingSummary: '+2,500 incidencias resueltas',
      mobileRatingAria: 'Calificación de clientes 4.9 de 5 con más de 2,500 incidencias resueltas',
      trustIndicators: [
        { id: 'no-install', label: 'Sin instalación complicada' },
        { id: 'immediate', label: 'Asistencia inmediata' },
        { id: 'verified', label: 'Especialistas verificados' },
        { id: 'pay-if-solved', label: 'Pago solo si se resuelve' },
      ],
      guarantee1: 'Tú decides cada paso',
      guarantee2: 'Sin contraseñas por chat',
      guarantee3Prefix: 'Desde',
      dailyHelpTitle: 'Ayuda para tu día a día',
      dailyHelpAria: 'Accesos directos por aplicación',
      slides: [
        {
          id: 'warm-specialist',
          alt: 'Especialista de soporte técnico remoto sonriendo con auriculares frente a monitores de diagnóstico IT',
          statusTitle: 'IA primero · Especialista si hace falta',
          statusSub: 'Contexto listo para especialista',
        },
        {
          id: 'dual-monitor-support',
          alt: 'Especialista técnico atendiendo sesión remota auditada con consolas de soporte en doble monitor',
          statusTitle: 'Conexión cifrada TLS 1.3 · Supervisada',
          statusSub: 'Sesión remota revocable en 1 clic',
        },
        {
          id: 'windows-fix-live',
          alt: 'Ingeniera resolviendo un fallo de Windows y diagnóstico de red en estación moderna',
          statusTitle: 'Diagnóstico en vivo · Windows y Red',
          statusSub: 'Informe técnico IA al cierre',
        },
        {
          id: 'clean-workstation',
          alt: 'Estación de trabajo moderna Windows optimizada y limpia',
          statusTitle: 'Soporte Windows activo · Mac y Linux pronto',
          statusSub: 'Rendimiento, arranque y seguridad',
        },
      ],
      demoScenarios: [
        {
          id: 'outlook',
          shortLabel: 'Outlook',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
          userMessage: 'Outlook no abre desde la actualización',
          thinkingLabel: 'Revisando perfil y actualización...',
          assistantReply:
            'Vamos a revisarlo juntos. ¿Usas Outlook clásico o el nuevo Outlook?',
          replies: [
            {
              label: 'Nuevo Outlook',
              symptom: 'Outlook no abre desde la actualización. Uso el nuevo Outlook.',
              testId: 'hero-chat-reply-new-outlook',
            },
            {
              label: 'Outlook clásico',
              symptom: 'Outlook no abre desde la actualización. Uso Outlook clásico.',
              testId: 'hero-chat-reply-classic-outlook',
            },
          ],
        },
        {
          id: 'windows-slow',
          shortLabel: 'Windows',
          category: 'Windows lento o bajo rendimiento' as IssueCategory,
          userMessage: 'Mi PC con Windows tarda mucho en encender',
          thinkingLabel: 'Evaluando arranque y procesos...',
          assistantReply:
            'Podemos aligerarlo hoy mismo. ¿El disco llega al 100% al iniciar?',
          replies: [
            {
              label: 'Sí, se traba al inicio',
              symptom:
                'Mi PC con Windows tarda mucho en encender y el disco llega al 100% al iniciar.',
              testId: 'hero-chat-reply-windows-boot',
            },
            {
              label: 'Solo al abrir apps',
              symptom:
                'Mi PC con Windows se vuelve muy lento cuando abro varias aplicaciones.',
              testId: 'hero-chat-reply-windows-apps',
            },
          ],
        },
        {
          id: 'wifi-printer',
          shortLabel: 'Red / Impresora',
          category: 'Configuración de impresoras' as IssueCategory,
          userMessage: 'Mi impresora Wi-Fi aparece sin conexión',
          thinkingLabel: 'Verificando cola y conectividad...',
          assistantReply:
            'Revisemos la red en 2 pasos. ¿La impresora muestra su luz Wi-Fi fija?',
          replies: [
            {
              label: 'Luz fija encendida',
              symptom:
                'Mi impresora Wi-Fi aparece sin conexión en Windows aunque tiene la luz Wi-Fi fija.',
              testId: 'hero-chat-reply-printer-on',
            },
            {
              label: 'Parpadea / sin red',
              symptom:
                'Mi impresora Wi-Fi parpadea y no se conecta a la red inalámbrica.',
              testId: 'hero-chat-reply-printer-blink',
            },
          ],
        },
      ],
      dailyShortcuts: [
        {
          key: 'windows',
          label: 'Windows',
          category: 'Windows lento o bajo rendimiento' as IssueCategory,
          symptom: 'Mi equipo con Windows va lento o presenta errores de rendimiento.',
        },
        {
          key: 'm365',
          label: 'Microsoft 365',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
          symptom: 'Tengo problemas con aplicaciones o activación de Microsoft 365.',
        },
        {
          key: 'outlook',
          label: 'Outlook',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
          symptom: 'Outlook no abre o no sincroniza mis correos correctamente.',
        },
        {
          key: 'onedrive',
          label: 'OneDrive',
          category: 'Recuperación de archivos' as IssueCategory,
          symptom: 'OneDrive no sincroniza mis archivos o faltan documentos recientes.',
        },
        {
          key: 'teams',
          label: 'Teams',
          category: 'Aplicaciones que no arrancan' as IssueCategory,
          symptom: 'Microsoft Teams no inicia o falla al conectarse a reuniones.',
        },
        {
          key: 'wifi-printer',
          label: 'Impresoras y Wi-Fi',
          category: 'Problemas de Wi-Fi o red' as IssueCategory,
          symptom: 'Mi conexión Wi-Fi o mi impresora de red no conecta en el equipo.',
        },
      ],
    },
    landing: {
      trustEyebrow: 'Confianza desde el primer paso',
      trustTitle1: 'Tu equipo.',
      trustTitle2: 'Tus decisiones.',
      trustDesc:
        'La IA te explica qué va a comprobar antes de guiarte. No controla tu dispositivo ni ejecuta cambios por su cuenta.',
      trustBullets: [
        'No compartas contraseñas, códigos MFA ni claves de recuperación',
        'Puedes parar la guía y pedir un especialista cuando quieras',
        'Si escalas, revisas el resumen y el precio antes de aceptar',
      ],
      trustCta: 'Empezar con tranquilidad',
      howEyebrow: 'Cómo funciona',
      howTitle: 'Protocolo remoto seguro en tres pasos claros',
      howDescSaas:
        'Sin visitas presenciales ni accesos ocultos. Visualizas qué organización y qué técnico atiende tu equipo en tiempo real.',
      howDescStandard:
        'Sin visitas presenciales ni accesos ocultos. Visualizas qué técnico verificado atiende tu equipo en tiempo real.',
      processSteps: [
        {
          num: '01',
          eyebrow: '01. Triaje AI Receptionist',
          title: 'Pre-diagnóstico y Ticket único',
          description:
            'Describe la falla en tu equipo Windows (Mac, Linux y Mobile: Pronto), revisa pasos seguros de autoayuda y confirma la tarifa fija en USD antes de crear tu solicitud.',
        },
        {
          num: '02',
          eyebrow: '02. Agente Temporal RustDesk',
          title: 'Conexión remota supervisada',
          description:
            'Descarga el cliente oficial portable de RustDesk sin instalación permanente, comparte tu ID temporal de 9 dígitos y mantén control total durante la sesión.',
        },
        {
          num: '03',
          eyebrow: '03. Resolución y Garantía',
          title: 'Reparación en vivo y confirmación',
          description:
            'Sigues la reparación en vivo por chat y confirmas si el problema quedó resuelto. La pre-autorización solo se captura tras tu confirmación o se libera a $0 USD.',
        },
      ],
      operationalEyebrow: 'Información operativa',
      operationalPillars: [
        {
          title: 'Help Desk con Tickets RS-XXXX',
          description:
            'Cada incidencia genera un ticket único con historial de chat, auditoría y sala dedicada.',
        },
        {
          title: 'Atención por especialidad',
          description:
            'El caso se deriva según la categoría y la disponibilidad del equipo de soporte.',
        },
        {
          title: 'Motor Remoto Seguro RustDesk',
          description:
            'Cliente oficial portable para Windows: sin instalación permanente y revocable en 1 clic.',
        },
        {
          title: 'Solicitudes online 24/7',
          description:
            'Puedes iniciar una solicitud en cualquier momento. La asignación de técnico depende de la disponibilidad.',
        },
        {
          title: 'Seguimiento del ticket',
          description:
            'Consulta el estado disponible de tu solicitud y su información de servicio.',
        },
      ],
      servicesEyebrow: 'Soluciones remotas en vivo · Windows activo (Mac, Linux y Mobile: Pronto)',
      servicesTitle: 'Resolvemos hoy los problemas que más te frenan',
      servicesDesc:
        'Elige lo que más se parece a tu caso para iniciar tu diagnóstico gratuito. Hacer clic no genera ningún cobro.',
      servicesBadge1: 'Diagnóstico inicial gratis',
      servicesBadge2: 'Precio fijo en USD antes de empezar',
      servicesBadge3: 'Pre-autorización · $0 si no se resuelve',
      servicesFilterAria: 'Filtrar soluciones por tipo de problema',
      servicesFilters: [
        { id: 'all' as const, label: 'Todos (10)' },
        { id: 'office' as const, label: 'Microsoft 365 y Apps' },
        { id: 'performance' as const, label: 'PC lenta, Virus y Archivos' },
        { id: 'network' as const, label: 'Wi-Fi, Impresoras y VPN' },
      ],
      resolveThis: 'Resolver esto',
      undecidedTitle: '¿No encuentras tu problema o no estás seguro cuál elegir?',
      undecidedDesc:
        'Cuéntanos qué te pasa en tus propias palabras y nuestro asistente te guía gratis antes de cualquier conexión.',
      undecidedCta: 'Describir mi problema gratis',
      pricingEyebrow: 'Tarifas vigentes en USD · precios visibles antes de contratar',
      pricingTitle: 'Tarifas en USD y garantía de pre-autorización',
      pricingDescSaas:
        'Pre-autorización en garantía: solo se captura tras confirmar la solución; si no se resuelve, se libera a $0 USD. Consulta el alcance del servicio puntual y la plataforma SaaS antes de contratar.',
      pricingDescStandard:
        'Pre-autorización en garantía: solo se captura tras confirmar que tu problema quedó resuelto; si no se resuelve, se libera a $0 USD. Soporte activo en Windows (Mac, Linux y Mobile: Pronto).',
      audienceAria: 'Seleccionar audiencia de planes',
      audienceClients: 'Para Clientes Finales',
      audienceSaas: 'Para Empresas de Soporte (SaaS)',
      oneTimeHeading:
        'Asistencia puntual bajo demanda para Windows (pago único en USD por solicitud)',
      oneTimeSub:
        'Precios fijos en USD · pre-autorización en garantía ($0 si no se resuelve)',
      recommendedBadge: '★ RECOMENDADO',
      perIncident: '/ incidente',
      officialRateSuffix: '· tarifa oficial',
      requestTierPrefix: 'Solicitar',
      pymeHeading: 'Planes Pyme Mensuales (acceso desatendido)',
      perMonth: '/ mes',
      activatePlan: 'Activar Plan',
      waitlistBadge: 'Empresas y Pyme · Lista de espera',
      waitlistTitle: '¿Necesitas soporte recurrente para varios equipos de tu empresa?',
      waitlistDesc:
        'Actualmente operamos únicamente bajo modalidad de asistencia puntual en USD. Déjanos tu correo corporativo y te avisaremos cuando habilitemos los planes mensuales para equipos y Pyme.',
      waitlistSuccess: 'Te registramos en la lista de espera Pyme.',
      waitlistEmailError: 'Ingresa un correo electrónico válido.',
      waitlistCompanyAria: 'Nombre de tu empresa (opcional)',
      waitlistCompanyPlaceholder: 'Empresa (opcional)',
      waitlistEmailAria: 'Correo corporativo para lista de espera Pyme',
      waitlistEmailPlaceholder: 'tu@empresa.com',
      waitlistSubmit: 'Unirme a la lista',
      paymentTrustStrong: 'Métodos de pago seguros aceptados:',
      paymentTrustRest:
        'conexión cifrada mediante la plataforma de asistencia e informe técnico.',
      paymentMethodsAria: 'Métodos de pago aceptados',
      hookEyebrow: 'Asistencia técnica a distancia',
      hookTitle: 'Solicita soporte remoto con pre-autorización transparente en USD',
      hookDesc:
        'Describe el problema en el diagnóstico guiado. La tarifa fija en USD se muestra antes de pre-autorizar y el cobro solo se captura cuando confirmas que quedó resuelto; si no, se libera a $0 USD.',
      hookStat1Title: 'Tarifa publicada',
      hookStat1Sub: 'Consulta antes de contratar',
      hookStat2SubRef: (usdRef: string) => `Tarifa Express (${usdRef})`,
      hookStat2Sub: 'Tarifa Express publicada',
      hookStat3Title: '3 pasos',
      hookStat3Sub: 'Diagnóstico guiado',
      referralEyebrow: 'Comparte el servicio',
      referralTitle: '¿Conoces a alguien con el equipo lento o sin impresora?',
      referralDesc:
        'Comparte el enlace para que un colega o familiar conozca el servicio y las tarifas vigentes.',
      referralCopied: 'Enlace VIP copiado',
      referralShare: 'Compartir enlace',
      referralShareTitle: 'Remote Support 365 — soporte técnico remoto',
      referralShareText:
        'Inicia una solicitud de soporte remoto y revisa el precio del servicio antes de continuar.',
      saasMonthlyBilling: 'Facturación mensual recurrente según los términos del plan',
      saasChoosePrefix: 'Elegir',
      saasFormTitle: 'Crear Tenant SaaS MSP',
      saasFormDesc:
        'Habilita tu organización multiempresa con AI Workforce 365, freelancers invitados y relay RustDesk propio.',
      saasSuccessTitle: 'Solicitud SaaS registrada',
      saasSuccessDescPrefix: 'Hemos registrado tu interés para',
      saasSuccessDescSuffix: '. Nuestro equipo aprovisionará tu espacio multi-tenant.',
      saasSendAnother: 'Enviar otra solicitud',
      saasCompanyLabel: 'Empresa de soporte o MSP',
      saasCompanyPlaceholder: 'Ej. Andes IT Managed Services',
      saasEmailLabel: 'Correo del administrador',
      saasEmailPlaceholder: 'admin@tuempresa-it.com',
      saasPlanLabel: 'Plan SaaS seleccionado',
      saasTeamSizeLabel: 'Tamaño del equipo técnico',
      saasTeamOptions: [
        '1–3 técnicos internos',
        '3–10 técnicos internos',
        '10+ técnicos + Freelancers',
      ],
      saasSubmit: 'Solicitar Alta SaaS',
      saasCompanyError: 'Ingresa el nombre de tu empresa de soporte o departamento TI.',
      saasEmailError: 'Ingresa un correo corporativo válido.',
      techBadge: 'Red de Especialistas Independientes · Bajo Demanda',
      techTitle:
        '¿Eres especialista independiente en soporte TI? Colabora en nuestra red bajo demanda',
      techDescStart:
        'Únete como profesional autónomo bajo demanda: elige tu disponibilidad sin horarios fijos, atiende incidencias según tu especialidad y escala tu participación mensual del',
      techDescJoin: 'al',
      techDescEnd: 'sobre el ingreso neto de cada caso resuelto.',
      techChip1: 'Colaboración independiente por demanda',
      techChip2: 'Verificación KYC y período supervisado',
      techChip3: 'Evaluación técnica + auditoría de sesión',
      techCta: 'Ver beneficios y unirte',
      techCommissionsTitle: 'Comisiones sobre neto',
      techFootPrefix: 'Calculado sobre el neto tras comisión de pasarela y costo operativo ($',
      techFootSuffix:
        ' USD/ticket). Requiere verificación de identidad (+18), período supervisado y NDA.',
    },
    faq: {
      badge: 'Preguntas Frecuentes',
      title: 'Todo claro antes de conectar tu equipo',
      subtitle:
        'Pre-autorización sin riesgo, privacidad total, conexión rápida con RustDesk y cancelación en 1 clic.',
      ctaTitle: '¿Tienes una duda específica sobre tu equipo?',
      ctaDesc:
        'Descríbenos el síntoma en el diagnóstico guiado y te indicamos el plan exacto antes de conectar.',
      ctaButton: 'Iniciar diagnóstico',
      items: [
        {
          id: 'preautorizacion-garantia',
          question: '¿Cómo funciona la pre-autorización “si no se resuelve, no pagas”?',
          answer:
            'Antes de iniciar la sesión remota solo realizamos una pre-autorización temporal en tu método de pago (Stripe con VISA/Mastercard/Amex, PayPal o Google Pay). El cobro definitivo únicamente se captura cuando confirmas que la incidencia técnica fue resuelta. Si no logramos solucionarlo, liberamos la pre-autorización a $0 USD.',
        },
        {
          id: 'privacidad-sin-contrasenas',
          question: '¿Debo compartir contraseñas o datos bancarios por el chat?',
          answer:
            'Nunca. Por estricta política de privacidad y cumplimiento normativo (GDPR / LOPDP), ningún especialista ni el asistente de triaje te pedirá contraseñas maestras, códigos bancarios ni fotos de tu tarjeta por chat. Tú ves cada acción en pantalla en tiempo real y conservas control absoluto.',
        },
        {
          id: 'conexion-rustdesk-tiempo',
          question:
            '¿Cómo funciona la conexión con RustDesk y necesito configurarlo manualmente?',
          answer:
            'No requiere configuración manual ni cuentas externas. Desde tu Sala de Conexión descargas el cliente oficial portable de RustDesk para Windows (soporte para Mac, Linux y Mobile disponible pronto), compartes el ID temporal de 9 dígitos y apruebas el acceso remoto supervisado.',
        },
        {
          id: 'cancelacion-un-clic',
          question: '¿Puedo cortar el acceso en cualquier momento?',
          answer:
            'Sí. Durante cualquier sesión remota puedes revocar el acceso al instante cerrando el cliente portable o pulsando “Finalizar acceso”, y el especialista pierde la conexión de inmediato sin dejar acceso permanente en tu equipo.',
        },
        {
          id: 'tarifas-transparencia',
          question: '¿Las tarifas son fijas en USD y qué sistemas operativos cubren?',
          answer:
            'Sí, precios cerrados en USD y visibles antes de contratar: Express $15 USD, Optimización $29 USD y Avanzado $39 USD, sin cargos ocultos. Actualmente brindamos soporte activo para Windows 10/11 (correo, impresoras, Wi-Fi, Microsoft 365 y rendimiento); Mac, Linux y Mobile estarán disponibles pronto.',
        },
      ],
    },
    footer: {
      tagline:
        'Asistencia técnica remota bajo demanda · Solo mayores de 18 años (+18) · Conexiones cifradas supervisadas',
      navAria: 'Enlaces del pie de página',
      howItWorks: 'Cómo funciona',
      services: 'Servicios',
      enterprisePlans: 'Planes Empresas',
      plansRates: 'Planes y Tarifas',
      specialistNetwork: 'Red de Especialistas',
      legalAria: 'Documentación legal y privacidad',
      privacy: 'Política de Privacidad',
      terms: 'Términos y Condiciones',
      nda: 'Confidencialidad (NDA)',
      refunds: 'Reembolsos y Cancelación',
      contact: 'Contacto y DMCA',
      cookiePrefs: 'Preferencias de cookies',
    },
    cookies: {
      collapsedAria: 'Aviso de cookies contraído',
      regionAria: 'Aviso y preferencias de cookies',
      essentialStrong: 'Cookies esenciales activas',
      essentialRest: 'para tu sesión',
      noTracking: '. Sin rastreo sin permiso.',
      privacyLink: 'Privacidad',
      closeAria: 'Cerrar preferencias de cookies',
      collapseAria: 'Contraer aviso de cookies',
      collapseTitle: 'Contraer aviso',
      hide: 'Ocultar',
      configure: 'Configurar',
      essentialShort: 'Esenciales',
      essentialOnly: 'Solo esenciales',
      accept: 'Aceptar',
      essentialTitle: 'Cookies esenciales (siempre activas)',
      essentialDesc:
        'Seguridad de sesión, autenticación y persistencia local del ticket.',
      activeLabel: 'Activas',
      analyticsTitle: 'Analítica técnica de rendimiento',
      analyticsDesc:
        'Mide tiempos de carga y estabilidad sin identificar datos personales.',
      marketingTitle: 'Preferencias y atribución de campañas',
      marketingDesc:
        'Recuerda códigos de invitación y descuentos aplicados en el portal.',
      savePreferences: 'Guardar preferencias',
    },
    wizard: {
      eyebrow: 'Empieza por lo que te pasa',
      heading: '¿Con qué necesitas ayuda?',
      subtitle:
        'Elige un fallo común o descríbelo abajo. La IA te guiará paso a paso antes de cualquier conexión remota.',
      assistantTitle: 'Asistente Remote 365',
      statusAnalyzing: 'Analizando tu caso en tiempo real...',
      statusReady:
        'Aquí para ayudarte · Sin acceso remoto hasta que tú lo autorices',
      talkToSpecialist: 'Hablar con especialista',
      stage2Pill: 'Paso 2 de 2 · Tarifa fija y sala segura',
      resetAria: 'Reiniciar conversación',
      progressAria: 'Progreso del diagnóstico',
      step1Desktop: '1. Diagnóstico y Triage IA',
      step1Mobile: '1. Diagnóstico',
      step2Desktop: '2. Resumen y Sala Segura',
      step2Mobile: '2. Sala Segura',
      yourOs: 'Tu sistema operativo:',
      osRadioAria: 'Sistema operativo de tu equipo',
      comingSoon: 'Disponible próximamente',
      soonShort: '(Pronto)',
      preselectedPlan: 'Plan preseleccionado:',
      preselectedKeep: 'Mantendremos tu tarifa elegida intacta durante el diagnóstico.',
      optionalAiSuggestion: 'Sugerencia opcional de IA:',
      continueWithPlan: 'Continuar con este plan',
      changePlan: 'Cambiar plan',
      quickSuggestionsTitle: 'Sugerencias rápidas de fallos comunes:',
      quickResponseBadge: 'Auto-respuesta rápida',
      quickChecksTitle: 'Comprobación inmediata:',
      switchIssueBtn: 'Cambiar fallo',
      loadingBubble: 'Analizando tu caso y preparando pasos seguros de comprobación',
      goWithSpecialist: 'Ir con especialista',
      receptionistDisabledMsg:
        'Gracias por compartir el detalle. Puedes pasar directamente al siguiente paso para revisar la tarifa fija y solicitar atención especializada.',
      aiFallbackError:
        'Pre-diagnóstico básico: no fue posible completar la orientación automática en este instante. Puedes continuar con un especialista ahora mismo.',
      badgeSafetyEscalation: 'Escalamiento directo por seguridad',
      badgeReviewedGuide: (stepNum: number, total: number) =>
        `Guía revisada · Paso ${stepNum} de ${total}`,
      badgeBasicPreDiagnosis: 'Pre-diagnóstico básico',
      stepTitlePrefix: (num: number, title: string) => `Paso ${num}: ${title}`,
      stepFallbackTitle: 'Paso seguro verificado que puedes probar ahora',
      selfSolvedBtn: '¡Me funcionó! Ya quedó resuelto',
      selfSolvedBanner:
        '¡Excelente! Me alegra haberte ayudado sin costo. Si vuelve a ocurrir, aquí seguimos disponibles.',
      newInquiry: 'Nueva consulta',
      followUpsTitle: 'Ayúdanos a preparar al especialista con 1 clic (opcional):',
      refineGuideBtn: 'Afinar guía IA con estas respuestas',
      escalateQuestion: '¿Prefieres que un especialista lo resuelva ahora por ti?',
      noChargeYet: 'Sin cobro todavía',
      escalateNextStep: '· En el siguiente paso confirmas tus datos y abres tu sala segura.',
      escalateGuarantee: 'Garantía de resolución conforme a nuestra Política de Reembolsos.',
      continueWithSpecialist: 'Continuar con especialista',
      feedbackHelpfulSent: '¡Gracias! Registramos que la orientación IA fue útil.',
      feedbackSelfSolvedSent: '¡Registrado! Caso resuelto con guía gratuita de IA.',
      feedbackEscalateSent: 'Entendido, preparamos tu pase prioritario con especialista.',
      feedbackPrompt: '¿Te ayudó esta orientación inicial de la IA?',
      feedbackHelpfulBtn: 'Me ayudó',
      feedbackEscalateBtn: 'Necesito especialista',
      composerSrLabel: 'Escribe aquí qué está pasando con tu equipo',
      composerPlaceholder: 'Escribe aquí qué está pasando...',
      noPasswordsNote: 'No incluyas contraseñas ni códigos de acceso',
      sendAria: 'Enviar mensaje al asistente IA',
      aiDisclaimer:
        'La IA puede equivocarse. Tú decides cada paso. Si escalas, verás el precio antes de aceptar.',
      resumeRoomLink: '¿Ya tienes un ticket RS-XXXX? Retomar sala',
      ticketCreatedEyebrow: 'Ticket emitido correctamente',
      ticketCreatedTitlePrefix: '¡Listo! Ticket',
      ticketCreatedTitleSuffix: 'creado',
      ticketCreatedDesc:
        'Abriendo tu Sala de Conexión cifrada para iniciar la asistencia...',
      preparingRoom: 'Preparando sala segura',
      openRoomNow: 'Abrir sala ahora',
      stage2Title: 'Revisa tu resumen y tarifa fija antes de abrir tu sala',
      stage2Subtitle:
        'Sin cobros sorpresa. El especialista recibe tu caso listo para resolverlo más rápido.',
      backToAiChat: 'Volver al chat IA',
      summaryForSpecialist: 'Resumen listo para tu especialista',
      defaultSupportTitle: 'Soporte técnico remoto',
      pymeMonthlyBadge: 'Plan mensual Pyme',
      officialUsdCharge: '· cobro oficial USD',
      preauthGuaranteeLine:
        'Pre-autorización en garantía · captura tras confirmar o liberación a $0 USD',
      pymeRecurringNote: 'Facturación mensual recurrente según los términos del plan.',
      oneTimeNote:
        'Pago único en USD por solicitud. Pre-autorización segura con Stripe, PayPal o G Pay.',
      hideTiers: 'Ocultar niveles de servicio',
      changeTierWithPyme: (prices: string) =>
        `Cambiar nivel o ver planes Pyme (${prices})`,
      changeTier: 'Cambiar nivel de servicio',
      fullNameLabel: 'Nombre completo *',
      fullNamePlaceholder: 'Ej. María Fernanda Torres',
      emailLabel: 'Correo electrónico *',
      emailPlaceholder: 'tu@correo.com',
      birthDateLabel: 'Fecha de nacimiento (+18 años) *',
      termsPrefix: 'Declaro ser mayor de 18 años y acepto los',
      termsLink: 'Términos de Servicio',
      termsComma1: ', la',
      privacyLink: 'Política de Privacidad',
      termsComma2: ', el',
      ndaLink: 'Acuerdo de Confidencialidad (NDA)',
      termsAnd: 'y la',
      refundsLink: 'Política de Reembolsos y Garantía',
      marketingLabel:
        'Deseo recibir consejos preventivos de seguridad y promociones de Remote Support 365 por correo (opcional).',
      reviewErrorsTitle: 'Revisa los siguientes puntos antes de continuar:',
      rustdeskFooterNote: 'Acceso remoto RustDesk bajo demanda y revocable en 1 clic.',
      submittingBtn: 'Generando sala segura...',
      submitBtn: 'Generar Ticket y Abrir Sala Segura',
      additionalDetailPrefix: 'Detalle adicional:',
      quickAnswersPrefix: 'Respuestas rápidas:',
      quickContextPrefix: 'Contexto rápido:',
      directRequestFallback: (os: string, cat: string) =>
        `Solicitud de atención directa con especialista remoto en ${os} (${cat}).`,
      quickStarters: [
        {
          id: 'outlook',
          label: 'Outlook no abre',
          symptom: 'Outlook no abre o se queda cargando el perfil en mi equipo.',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
        },
        {
          id: 'm365',
          label: 'Problemas con Microsoft 365',
          symptom: 'Microsoft 365 muestra error de cuenta, activación o cierre inesperado.',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
        },
        {
          id: 'onedrive',
          label: 'OneDrive no sincroniza',
          symptom: 'OneDrive se quedó detenido sincronizando o muestra error de cuenta.',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
        },
        {
          id: 'slow-pc',
          label: 'Equipo lento o bloqueado',
          symptom:
            'Mi equipo va muy lento, tarda en encender o se congela al abrir programas.',
          category: 'Windows lento o bajo rendimiento' as IssueCategory,
        },
        {
          id: 'wifi-printer',
          label: 'Wi-Fi o impresora no conecta',
          symptom:
            'Mi Wi-Fi se desconecta o mi impresora aparece sin conexión en el equipo.',
          category: 'Problemas de Wi-Fi o red' as IssueCategory,
        },
        {
          id: 'malware',
          label: 'Virus o ventanas emergentes',
          symptom:
            'Aparecen anuncios sospechosos, ventanas emergentes o posible malware en mi PC.',
          category: 'Eliminación de malware y virus' as IssueCategory,
        },
      ],
      quickOptionsFrequency: ['Siempre que lo uso', 'Solo a veces', 'Empezó hoy'],
      quickOptionsChange: ['Sí, hubo un cambio', 'No, fue de repente', 'No estoy seguro'],
      quickOptionsDevice: ['Equipo personal', 'De trabajo / empresa'],
      quickOptionsDefault: ['Sí', 'No', 'No estoy seguro'],
    },
  },
  en: {
    header: {
      navAria: 'Main navigation',
      mobileNavAria: 'Mobile navigation',
      navDiagnostic: 'Diagnosis',
      navHowItWorks: 'How it works',
      navServices: 'Services',
      navPlansSaas: 'Plans & SaaS',
      navPlansRates: 'Plans & Pricing',
      navRates: 'Pricing',
      languageSwitcherAria: 'Switch language',
      languageLabel: 'Language',
      switchToLight: 'Switch to light mode',
      switchToDark: 'Switch to dark mode',
      appearance: 'Appearance',
      darkMode: 'Dark mode',
      lightMode: 'Light mode',
      myTicket: 'My ticket',
      resumeTicket: 'Resume my ticket (RS-XXXX)',
      operationsCenter: 'Operations Center',
      operationsCenterMobile: 'Operations Center (Specialists)',
      executivePanel: 'Executive Panel',
      executivePanelMobile: 'Executive Panel (/admin)',
      myAccount: 'My Account',
      signIn: 'Sign in',
      accountLabel: (name: string) => `Account (${name})`,
      signInRegister: 'Sign in / Register (18+)',
      startDiagnostic: 'Start diagnosis',
      startFreeDiagnostic: 'Start free diagnosis',
      openMenu: 'Open navigation menu',
      closeMenu: 'Close navigation menu',
    },
    stickyNav: {
      navAria: 'Quick section navigation',
      goToPrefix: 'Go to',
      sections: {
        hero: 'Home',
        diagnostico: 'AI Diagnosis',
        servicios: 'Services',
        faq: 'FAQ',
      },
    },
    hero: {
      eyebrow: 'AI Remote Support + Verified Specialists',
      titleLine1: 'Your IT issue,',
      titleLine2: 'one step closer',
      titleLine3: 'to getting solved.',
      subtitle:
        'Tell us what’s happening on your Windows PC. Our AI assistant guides you for free with safe steps; if you need remote access, a verified specialist resolves it with you.',
      assistantName: 'Remote 365 Assistant',
      prodCardSub: 'Free guided pre-diagnosis',
      prodBullets: [
        'Safe self-help steps before opening a support ticket.',
        'Protected pre-authorization: captured only after you confirm resolution, or released to $0 USD.',
        'Supervised temporary remote session without sharing passwords.',
      ],
      prodCta: 'Describe my issue now',
      demoBadge: 'DEMO',
      demoPreviewLabel: 'Interactive preview',
      demoTabsAria: 'Chat simulation scenarios',
      demoSimulatePrefix: 'Preview scenario',
      demoWriteOwn: 'Describe my issue...',
      carouselAria: 'Real remote technical support scenes',
      carouselPrevAria: 'Previous carousel image',
      carouselNextAria: 'Next carousel image',
      carouselDotsAria: 'Select carousel scene',
      carouselPauseAria: 'Pause carousel',
      carouselResumeAria: 'Resume carousel',
      carouselSceneAria: (idx: number, total: number) => `View scene ${idx} of ${total}`,
      ctaPrimary: 'Diagnose my problem for free',
      ctaSecondary: 'Connect with a specialist',
      socialProofStrip: '★ 4.9/5, +2,500 resolved incidents, Verified specialists',
      mobileRatingScore: '4.9/5',
      mobileRatingSummary: '+2,500 resolved incidents',
      mobileRatingAria: 'Customer rating 4.9 out of 5 across more than 2,500 resolved incidents',
      trustIndicators: [
        { id: 'no-install', label: 'No complex installation' },
        { id: 'immediate', label: 'Immediate assistance' },
        { id: 'verified', label: 'Verified specialists' },
        { id: 'pay-if-solved', label: 'Pay only if resolved' },
      ],
      guarantee1: 'You decide every step',
      guarantee2: 'No passwords in chat',
      guarantee3Prefix: 'From',
      dailyHelpTitle: 'Help for your everyday apps',
      dailyHelpAria: 'Quick shortcuts by application',
      slides: [
        {
          id: 'warm-specialist',
          alt: 'Remote technical support specialist smiling with headset in front of IT diagnostic monitors',
          statusTitle: 'AI first · Specialist when needed',
          statusSub: 'Context ready for your specialist',
        },
        {
          id: 'dual-monitor-support',
          alt: 'Technical specialist handling an audited remote support session across dual monitors',
          statusTitle: 'TLS 1.3 encrypted · Supervised session',
          statusSub: '1-click revocable remote access',
        },
        {
          id: 'windows-fix-live',
          alt: 'Engineer resolving a Windows and network diagnostic issue at a modern workstation',
          statusTitle: 'Live diagnosis · Windows & Network',
          statusSub: 'AI technical report on closure',
        },
        {
          id: 'clean-workstation',
          alt: 'Modern Windows workstation running cleanly and optimized',
          statusTitle: 'Windows support active · Mac & Linux soon',
          statusSub: 'Performance, startup & security',
        },
      ],
      demoScenarios: [
        {
          id: 'outlook',
          shortLabel: 'Outlook',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
          userMessage: 'Outlook won’t open since the last update',
          thinkingLabel: 'Checking profile and update...',
          assistantReply:
            'Let’s look at it together. Are you using classic Outlook or the new Outlook?',
          replies: [
            {
              label: 'New Outlook',
              symptom: 'Outlook won’t open since the update. I use the new Outlook.',
              testId: 'hero-chat-reply-new-outlook',
            },
            {
              label: 'Classic Outlook',
              symptom: 'Outlook won’t open since the update. I use classic Outlook.',
              testId: 'hero-chat-reply-classic-outlook',
            },
          ],
        },
        {
          id: 'windows-slow',
          shortLabel: 'Windows',
          category: 'Windows lento o bajo rendimiento' as IssueCategory,
          userMessage: 'My Windows PC takes forever to start up',
          thinkingLabel: 'Checking startup and processes...',
          assistantReply:
            'We can speed it up today. Does disk usage hit 100% right after boot?',
          replies: [
            {
              label: 'Yes, freezes at boot',
              symptom:
                'My Windows PC takes forever to start up and disk usage hits 100% at boot.',
              testId: 'hero-chat-reply-windows-boot',
            },
            {
              label: 'Only when opening apps',
              symptom:
                'My Windows PC slows down heavily whenever I open multiple apps.',
              testId: 'hero-chat-reply-windows-apps',
            },
          ],
        },
        {
          id: 'wifi-printer',
          shortLabel: 'Network / Printer',
          category: 'Configuración de impresoras' as IssueCategory,
          userMessage: 'My Wi-Fi printer shows as offline',
          thinkingLabel: 'Checking print queue and network...',
          assistantReply:
            'Let’s check the network in 2 quick steps. Is the printer’s Wi-Fi light solid?',
          replies: [
            {
              label: 'Solid light is on',
              symptom:
                'My Wi-Fi printer shows offline in Windows even though its Wi-Fi light is solid.',
              testId: 'hero-chat-reply-printer-on',
            },
            {
              label: 'Blinking / no network',
              symptom:
                'My Wi-Fi printer light is blinking and won’t connect to the wireless network.',
              testId: 'hero-chat-reply-printer-blink',
            },
          ],
        },
      ],
      dailyShortcuts: [
        {
          key: 'windows',
          label: 'Windows',
          category: 'Windows lento o bajo rendimiento' as IssueCategory,
          symptom: 'My Windows PC is running slow or showing performance errors.',
        },
        {
          key: 'm365',
          label: 'Microsoft 365',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
          symptom: 'I have issues with Microsoft 365 apps or activation.',
        },
        {
          key: 'outlook',
          label: 'Outlook',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
          symptom: 'Outlook won’t open or isn’t syncing my emails properly.',
        },
        {
          key: 'onedrive',
          label: 'OneDrive',
          category: 'Recuperación de archivos' as IssueCategory,
          symptom: 'OneDrive is not syncing my files or recent documents are missing.',
        },
        {
          key: 'teams',
          label: 'Teams',
          category: 'Aplicaciones que no arrancan' as IssueCategory,
          symptom: 'Microsoft Teams fails to launch or connect to meetings.',
        },
        {
          key: 'wifi-printer',
          label: 'Printers & Wi-Fi',
          category: 'Problemas de Wi-Fi o red' as IssueCategory,
          symptom: 'My Wi-Fi connection or network printer won’t connect on my PC.',
        },
      ],
    },
    landing: {
      trustEyebrow: 'Trust from the very first step',
      trustTitle1: 'Your device.',
      trustTitle2: 'Your decisions.',
      trustDesc:
        'The AI explains what it will check before guiding you. It never takes control of your device or makes changes on its own.',
      trustBullets: [
        'Never share passwords, MFA codes, or recovery keys',
        'You can pause self-help and request a specialist anytime',
        'If you escalate, you review the summary and fixed price before accepting',
      ],
      trustCta: 'Start with peace of mind',
      howEyebrow: 'How it works',
      howTitle: 'Secure remote support protocol in three clear steps',
      howDescSaas:
        'No on-site visits or hidden access. You see exactly which organization and verified technician is helping you in real time.',
      howDescStandard:
        'No on-site visits or hidden access. You see which verified technician is assisting your computer in real time.',
      processSteps: [
        {
          num: '01',
          eyebrow: '01. AI Receptionist Triage',
          title: 'Pre-diagnosis & Unique Ticket',
          description:
            'Describe the issue on your Windows PC (Mac, Linux & Mobile: Soon), review safe self-help steps, and confirm the fixed USD rate before opening your request.',
        },
        {
          num: '02',
          eyebrow: '02. Temporary RustDesk Agent',
          title: 'Supervised remote connection',
          description:
            'Download the official portable RustDesk client with no permanent installation, share your temporary 9-digit ID, and keep full control throughout the session.',
        },
        {
          num: '03',
          eyebrow: '03. Resolution & Guarantee',
          title: 'Live fix & client confirmation',
          description:
            'Watch the repair live via chat and confirm once the issue is resolved. Pre-authorization is only captured after your confirmation, or released to $0 USD.',
        },
      ],
      operationalEyebrow: 'Operational details',
      operationalPillars: [
        {
          title: 'RS-XXXX Ticket Help Desk',
          description:
            'Every incident creates a unique ticket with chat history, audit trail, and a dedicated room.',
        },
        {
          title: 'Specialty-based routing',
          description:
            'Your request is routed according to issue category and specialist availability.',
        },
        {
          title: 'Secure RustDesk Remote Engine',
          description:
            'Official portable Windows client: no permanent install and revocable in 1 click.',
        },
        {
          title: '24/7 online requests',
          description:
            'You can start a request anytime. Specialist assignment depends on live availability.',
        },
        {
          title: 'Ticket tracking',
          description:
            'Check the live status of your request and its technical service record anytime.',
        },
      ],
      servicesEyebrow: 'Live remote solutions · Windows active (Mac, Linux & Mobile: Soon)',
      servicesTitle: 'We fix the everyday issues slowing you down today',
      servicesDesc:
        'Choose what best matches your situation to start a free diagnosis. Clicking never charges you.',
      servicesBadge1: 'Free initial diagnosis',
      servicesBadge2: 'Fixed USD price upfront',
      servicesBadge3: 'Pre-authorization · $0 if unresolved',
      servicesFilterAria: 'Filter solutions by issue type',
      servicesFilters: [
        { id: 'all' as const, label: 'All (10)' },
        { id: 'office' as const, label: 'Microsoft 365 & Apps' },
        { id: 'performance' as const, label: 'Slow PC, Virus & Files' },
        { id: 'network' as const, label: 'Wi-Fi, Printers & VPN' },
      ],
      resolveThis: 'Fix this issue',
      undecidedTitle: 'Don’t see your issue or not sure which one to pick?',
      undecidedDesc:
        'Describe what’s happening in your own words and our assistant will guide you for free before any connection.',
      undecidedCta: 'Describe my issue for free',
      pricingEyebrow: 'Current USD pricing · transparent rates before booking',
      pricingTitle: 'USD rates & protected pre-authorization guarantee',
      pricingDescSaas:
        'Protected pre-authorization: captured only after you confirm resolution; released to $0 USD if unresolved. Review one-time support and SaaS scope before booking.',
      pricingDescStandard:
        'Protected pre-authorization: captured only after you confirm your issue is solved; released to $0 USD if unresolved. Active support for Windows (Mac, Linux & Mobile: Soon).',
      audienceAria: 'Select plan audience',
      audienceClients: 'For End Clients',
      audienceSaas: 'For Support Companies (SaaS)',
      oneTimeHeading:
        'On-demand one-time Windows support (single USD fee per request)',
      oneTimeSub:
        'Fixed USD prices · protected pre-authorization ($0 if unresolved)',
      recommendedBadge: '★ RECOMMENDED',
      perIncident: '/ incident',
      officialRateSuffix: '· official rate',
      requestTierPrefix: 'Request',
      pymeHeading: 'Monthly SMB Plans (unattended access)',
      perMonth: '/ mo',
      activatePlan: 'Activate Plan',
      waitlistBadge: 'Business & SMB · Waitlist',
      waitlistTitle: 'Need recurring support for multiple computers at your company?',
      waitlistDesc:
        'We currently operate strictly on a one-time USD incident basis. Leave your work email and we’ll notify you when monthly team and SMB plans launch.',
      waitlistSuccess: 'You’re on the SMB waitlist.',
      waitlistEmailError: 'Please enter a valid email address.',
      waitlistCompanyAria: 'Your company name (optional)',
      waitlistCompanyPlaceholder: 'Company (optional)',
      waitlistEmailAria: 'Work email for SMB waitlist',
      waitlistEmailPlaceholder: 'you@company.com',
      waitlistSubmit: 'Join waitlist',
      paymentTrustStrong: 'Accepted secure payment methods:',
      paymentTrustRest:
        'encrypted session through our remote support platform plus technical report.',
      paymentMethodsAria: 'Accepted payment methods',
      hookEyebrow: 'Remote technical assistance',
      hookTitle: 'Request remote support with transparent USD pre-authorization',
      hookDesc:
        'Describe your issue in the guided diagnosis. Your fixed USD fee is shown before pre-authorizing, and payment is only captured once you confirm it’s fixed—otherwise released to $0 USD.',
      hookStat1Title: 'Published rate',
      hookStat1Sub: 'Review before booking',
      hookStat2SubRef: (usdRef: string) => `Express Rate (${usdRef})`,
      hookStat2Sub: 'Published Express rate',
      hookStat3Title: '3 steps',
      hookStat3Sub: 'Guided diagnosis',
      referralEyebrow: 'Share the service',
      referralTitle: 'Know someone with a slow PC or offline printer?',
      referralDesc:
        'Share this link so a colleague or family member can check out the service and current rates.',
      referralCopied: 'VIP link copied',
      referralShare: 'Share link',
      referralShareTitle: 'Remote Support 365 — remote IT support',
      referralShareText:
        'Start a remote support request and review the fixed service price before proceeding.',
      saasMonthlyBilling: 'Recurring monthly billing subject to plan terms',
      saasChoosePrefix: 'Choose',
      saasFormTitle: 'Create SaaS MSP Tenant',
      saasFormDesc:
        'Launch your multi-company workspace with AI Workforce 365, invited freelancers, and your own RustDesk relay.',
      saasSuccessTitle: 'SaaS request submitted',
      saasSuccessDescPrefix: 'We recorded your interest in',
      saasSuccessDescSuffix: '. Our team will provision your multi-tenant workspace.',
      saasSendAnother: 'Submit another request',
      saasCompanyLabel: 'Support company or MSP',
      saasCompanyPlaceholder: 'e.g. Summit IT Managed Services',
      saasEmailLabel: 'Administrator email',
      saasEmailPlaceholder: 'admin@your-it-company.com',
      saasPlanLabel: 'Selected SaaS plan',
      saasTeamSizeLabel: 'Technical team size',
      saasTeamOptions: [
        '1–3 internal technicians',
        '3–10 internal technicians',
        '10+ technicians + Freelancers',
      ],
      saasSubmit: 'Request SaaS Onboarding',
      saasCompanyError: 'Enter your support company or IT department name.',
      saasEmailError: 'Enter a valid business email address.',
      techBadge: 'Independent Specialist Network · On Demand',
      techTitle:
        'Independent IT support specialist? Partner with our on-demand network',
      techDescStart:
        'Join as an independent on-demand contractor: choose your own availability with no fixed shifts, take incidents matching your specialty, and scale your monthly share from',
      techDescJoin: 'to',
      techDescEnd: 'of net revenue on every resolved ticket.',
      techChip1: 'Independent on-demand collaboration',
      techChip2: 'KYC verification & supervised period',
      techChip3: 'Technical assessment + session audit',
      techCta: 'See benefits & apply',
      techCommissionsTitle: 'Net payout tiers',
      techFootPrefix: 'Calculated on net after payment gateway fee and operational cost ($',
      techFootSuffix:
        ' USD/ticket). Requires identity verification (18+), supervised period, and NDA.',
    },
    faq: {
      badge: 'Frequently Asked Questions',
      title: 'Everything clear before connecting your device',
      subtitle:
        'Risk-free pre-authorization, full privacy, fast RustDesk connection, and 1-click cancellation.',
      ctaTitle: 'Have a specific question about your device?',
      ctaDesc:
        'Describe the symptom in our guided diagnosis and we’ll show the exact plan before connecting.',
      ctaButton: 'Start diagnosis',
      items: [
        {
          id: 'preautorizacion-garantia',
          question: 'How does the “no fix, no fee” pre-authorization work?',
          answer:
            'Before starting the remote session, we only place a temporary pre-authorization hold on your payment method (Stripe with VISA/Mastercard/Amex, PayPal, or Google Pay). Final payment is captured only when you confirm the technical issue is solved. If we can’t resolve it, we release the pre-authorization to $0 USD.',
        },
        {
          id: 'privacidad-sin-contrasenas',
          question: 'Do I have to share passwords or banking details in chat?',
          answer:
            'Never. Under our strict privacy policy (GDPR / LOPDP), neither specialists nor our triage assistant will ever ask for master passwords, bank codes, or card photos in chat. You watch every action live on your screen and keep full control.',
        },
        {
          id: 'conexion-rustdesk-tiempo',
          question: 'How does the RustDesk connection work, and do I need to configure it manually?',
          answer:
            'No manual configuration or external accounts required. From your Connection Room, download the official portable RustDesk client for Windows (Mac, Linux, and Mobile coming soon), share your temporary 9-digit ID, and approve supervised access.',
        },
        {
          id: 'cancelacion-un-clic',
          question: 'Can I disconnect access at any time?',
          answer:
            'Yes. During any remote session you can revoke access instantly by closing the portable client or clicking “End access”, immediately disconnecting the specialist with no permanent access left on your device.',
        },
        {
          id: 'tarifas-transparencia',
          question: 'Are prices fixed in USD, and which operating systems are supported?',
          answer:
            'Yes—transparent fixed USD rates shown upfront: Express $15 USD, Optimization $29 USD, and Advanced $39 USD, with no hidden fees. We currently provide active support for Windows 10/11 (email, printers, Wi-Fi, Microsoft 365, and performance); Mac, Linux, and Mobile are coming soon.',
        },
      ],
    },
    footer: {
      tagline:
        'On-demand remote technical support · Adults 18+ only · Encrypted supervised sessions',
      navAria: 'Footer navigation links',
      howItWorks: 'How it works',
      services: 'Services',
      enterprisePlans: 'Business Plans',
      plansRates: 'Plans & Pricing',
      specialistNetwork: 'Specialist Network',
      legalAria: 'Legal & privacy documentation',
      privacy: 'Privacy Policy',
      terms: 'Terms & Conditions',
      nda: 'Confidentiality (NDA)',
      refunds: 'Refunds & Cancellation',
      contact: 'Contact & DMCA',
      cookiePrefs: 'Cookie preferences',
    },
    cookies: {
      collapsedAria: 'Collapsed cookie notice',
      regionAria: 'Cookie notice and preferences',
      essentialStrong: 'Essential cookies active',
      essentialRest: 'for your session',
      noTracking: '. No tracking without consent.',
      privacyLink: 'Privacy',
      closeAria: 'Close cookie preferences',
      collapseAria: 'Collapse cookie notice',
      collapseTitle: 'Collapse notice',
      hide: 'Hide',
      configure: 'Configure',
      essentialShort: 'Essential',
      essentialOnly: 'Essential only',
      accept: 'Accept',
      essentialTitle: 'Essential cookies (always active)',
      essentialDesc: 'Session security, authentication, and local ticket persistence.',
      activeLabel: 'Active',
      analyticsTitle: 'Technical performance analytics',
      analyticsDesc: 'Measures load times and stability without identifying personal data.',
      marketingTitle: 'Preferences & campaign attribution',
      marketingDesc: 'Remembers referral codes and discounts applied in the portal.',
      savePreferences: 'Save preferences',
    },
    wizard: {
      eyebrow: 'Start with what’s happening',
      heading: 'What do you need help with?',
      subtitle:
        'Pick a common issue or describe it below. Our AI will guide you step by step before any remote connection.',
      assistantTitle: 'Remote 365 Assistant',
      statusAnalyzing: 'Analyzing your issue in real time...',
      statusReady: 'Here to help · No remote access until you authorize it',
      talkToSpecialist: 'Talk to a specialist',
      stage2Pill: 'Step 2 of 2 · Fixed rate & secure room',
      resetAria: 'Reset conversation',
      progressAria: 'Diagnosis progress',
      step1Desktop: '1. AI Diagnosis & Triage',
      step1Mobile: '1. Diagnosis',
      step2Desktop: '2. Summary & Secure Room',
      step2Mobile: '2. Secure Room',
      yourOs: 'Your operating system:',
      osRadioAria: 'Your device operating system',
      comingSoon: 'Coming soon',
      soonShort: '(Soon)',
      preselectedPlan: 'Preselected plan:',
      preselectedKeep: 'We will keep your chosen rate intact during diagnosis.',
      optionalAiSuggestion: 'Optional AI suggestion:',
      continueWithPlan: 'Continue with this plan',
      changePlan: 'Change plan',
      quickSuggestionsTitle: 'Quick picks for common issues:',
      quickResponseBadge: 'Instant quick answer',
      quickChecksTitle: 'Immediate check:',
      switchIssueBtn: 'Switch issue',
      loadingBubble: 'Analyzing your case and preparing safe verification steps',
      goWithSpecialist: 'Connect with specialist',
      receptionistDisabledMsg:
        'Thanks for sharing the details. You can move directly to the next step to review the fixed rate and request a verified specialist.',
      aiFallbackError:
        'Basic pre-diagnosis: we could not complete automated guidance right now. You can continue with a verified specialist immediately.',
      badgeSafetyEscalation: 'Direct safety escalation',
      badgeReviewedGuide: (stepNum: number, total: number) =>
        `Reviewed guide · Step ${stepNum} of ${total}`,
      badgeBasicPreDiagnosis: 'Basic pre-diagnosis',
      stepTitlePrefix: (num: number, title: string) => `Step ${num}: ${title}`,
      stepFallbackTitle: 'Verified safe step you can try right now',
      selfSolvedBtn: 'That worked! Issue resolved',
      selfSolvedBanner:
        'Awesome! Glad we could help at no cost. If it happens again, we’re right here.',
      newInquiry: 'New inquiry',
      followUpsTitle: 'Help prepare your specialist in 1 click (optional):',
      refineGuideBtn: 'Refine AI guidance with these answers',
      escalateQuestion: 'Prefer to have a specialist fix this for you now?',
      noChargeYet: 'No charge yet',
      escalateNextStep: '· Next you confirm your details and open your secure room.',
      escalateGuarantee: 'Resolution guarantee under our Refund Policy.',
      continueWithSpecialist: 'Continue with specialist',
      feedbackHelpfulSent: 'Thank you! We noted that the AI guidance was helpful.',
      feedbackSelfSolvedSent: 'Recorded! Case resolved with free AI self-help.',
      feedbackEscalateSent: 'Got it—preparing your priority handoff to a specialist.',
      feedbackPrompt: 'Was this initial AI guidance helpful?',
      feedbackHelpfulBtn: 'Helpful',
      feedbackEscalateBtn: 'Need a specialist',
      composerSrLabel: 'Describe what is happening with your device',
      composerPlaceholder: 'Describe what is happening...',
      noPasswordsNote: 'Never include passwords or access codes',
      sendAria: 'Send message to AI assistant',
      aiDisclaimer:
        'AI can make mistakes. You decide every step. If you escalate, you’ll see the fixed price before accepting.',
      resumeRoomLink: 'Already have an RS-XXXX ticket? Resume room',
      ticketCreatedEyebrow: 'Ticket created successfully',
      ticketCreatedTitlePrefix: 'All set! Ticket',
      ticketCreatedTitleSuffix: 'created',
      ticketCreatedDesc: 'Opening your encrypted Connection Room to start support...',
      preparingRoom: 'Preparing secure room',
      openRoomNow: 'Open room now',
      stage2Title: 'Review your summary and fixed rate before opening your room',
      stage2Subtitle:
        'No surprise charges. Your specialist receives your case ready to solve it faster.',
      backToAiChat: 'Back to AI chat',
      summaryForSpecialist: 'Summary ready for your specialist',
      defaultSupportTitle: 'Remote technical support',
      pymeMonthlyBadge: 'Monthly SMB Plan',
      officialUsdCharge: '· official USD charge',
      preauthGuaranteeLine:
        'Protected pre-authorization · captured after confirmation or released to $0 USD',
      pymeRecurringNote: 'Recurring monthly billing according to plan terms.',
      oneTimeNote:
        'One-time USD fee per request. Secure pre-authorization with Stripe, PayPal, or G Pay.',
      hideTiers: 'Hide service tiers',
      changeTierWithPyme: (prices: string) =>
        `Change tier or view SMB plans (${prices})`,
      changeTier: 'Change service tier',
      fullNameLabel: 'Full name *',
      fullNamePlaceholder: 'e.g. Jordan Taylor',
      emailLabel: 'Email address *',
      emailPlaceholder: 'you@email.com',
      birthDateLabel: 'Date of birth (18+) *',
      termsPrefix: 'I confirm I am at least 18 years old and accept the',
      termsLink: 'Terms of Service',
      termsComma1: ', the',
      privacyLink: 'Privacy Policy',
      termsComma2: ', the',
      ndaLink: 'Confidentiality Agreement (NDA)',
      termsAnd: 'and the',
      refundsLink: 'Refund & Guarantee Policy',
      marketingLabel:
        'I would like to receive preventive security tips and promotions from Remote Support 365 by email (optional).',
      reviewErrorsTitle: 'Please review the following items before continuing:',
      rustdeskFooterNote: 'On-demand RustDesk remote access, revocable in 1 click.',
      submittingBtn: 'Creating secure room...',
      submitBtn: 'Create Ticket & Open Secure Room',
      additionalDetailPrefix: 'Additional detail:',
      quickAnswersPrefix: 'Quick answers:',
      quickContextPrefix: 'Quick context:',
      directRequestFallback: (os: string, cat: string) =>
        `Direct request for a remote specialist on ${os} (${cat}).`,
      quickStarters: [
        {
          id: 'outlook',
          label: 'Outlook won’t open',
          symptom: 'Outlook won’t open or gets stuck loading my profile on my PC.',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
        },
        {
          id: 'm365',
          label: 'Microsoft 365 issues',
          symptom: 'Microsoft 365 shows an account, activation, or crash error.',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
        },
        {
          id: 'onedrive',
          label: 'OneDrive not syncing',
          symptom: 'OneDrive is stuck syncing or showing an account error.',
          category: 'Errores de Microsoft 365 y Outlook' as IssueCategory,
        },
        {
          id: 'slow-pc',
          label: 'Slow or frozen PC',
          symptom: 'My PC is very slow, takes long to boot, or freezes when opening apps.',
          category: 'Windows lento o bajo rendimiento' as IssueCategory,
        },
        {
          id: 'wifi-printer',
          label: 'Wi-Fi or printer offline',
          symptom: 'My Wi-Fi keeps disconnecting or my printer shows offline on my PC.',
          category: 'Problemas de Wi-Fi o red' as IssueCategory,
        },
        {
          id: 'malware',
          label: 'Virus or pop-up ads',
          symptom: 'Suspicious ads, pop-up windows, or possible malware are appearing on my PC.',
          category: 'Eliminación de malware y virus' as IssueCategory,
        },
      ],
      quickOptionsFrequency: ['Every time I use it', 'Only sometimes', 'Started today'],
      quickOptionsChange: ['Yes, after a change', 'No, happened suddenly', 'Not sure'],
      quickOptionsDevice: ['Personal device', 'Work / company device'],
      quickOptionsDefault: ['Yes', 'No', 'Not sure'],
    },
  },
} as const;
