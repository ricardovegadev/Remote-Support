import {
  getRoomScopedSupabaseClient,
  getSupabaseClient,
  isSupabaseConfigured,
} from '../lib/supabaseClient';
import type {
  AdapterResult,
  AiAgentConfig,
  AuditLogEntry,
  BehavioralEventRecord,
  ClientDevice,
  CommissionRuleRecord,
  DispatchMode,
  EnterpriseLead,
  KycFileReference,
  MemberTierType,
  MessageSenderRole,
  Organization,
  OrganizationMember,
  PaymentGateway,
  RemoteSessionRecord,
  ServicePlanRecord,
  SupportTicket,
  TechnicianApplication,
  TechnicianAvailability,
  TechnicianPayoutRecord,
  TechnicianSpecialty,
  TicketMessage,
  TicketStatus,
  UnassignedPoolTicket,
  UserAccountProfile,
  UserRole,
} from '../types/support';
import {
  DEFAULT_COMMISSION_RULES,
  DEFAULT_SERVICE_PLANS,
} from '../utils/adminLogic';
import {
  loadBehavioralEvents,
  registerBehavioralEventRemoteSink,
} from '../utils/analyticsTracker';
import {
  buildKycFileReference,
  KYC_STORAGE_BUCKET,
  validateKycFile,
  type KycDocumentKind,
} from '../utils/kycValidation';
import {
  calculateNetTechnicianPayout,
  canClaimTicket,
  computeUpdatedTechnicianRating,
  generateUuid,
  getServiceTierPriceUsd,
  hydrateRedactedPoolTicket,
  isValidUuid,
  LEGAL_TERMS_VERSION,
  matchTechnicianForTicket,
} from '../utils/ticketLogic';

const TICKETS_STORAGE_KEY = 'rs365_v1_tickets_v5';
const MESSAGES_STORAGE_KEY = 'rs365_v1_messages_v5';
const ORGS_STORAGE_KEY = 'rs365_v1_orgs_v5';
const MEMBERS_STORAGE_KEY = 'rs365_v1_members_v5';
const DEVICES_STORAGE_KEY = 'rs365_v1_devices_v5';
const SESSIONS_STORAGE_KEY = 'rs365_v1_sessions_v5';
const AI_AGENTS_STORAGE_KEY = 'rs365_v1_ai_agents_v5';
const AUDIT_STORAGE_KEY = 'rs365_v1_audit_v5';
const PAYOUTS_STORAGE_KEY = 'rs365_technician_payouts_v1';
const ROOM_TOKENS_STORAGE_KEY = 'rs365_room_tokens_v1';
const LOCAL_FALLBACK_TICKET_IDS_KEY = 'rs365_local_fallback_ticket_ids_v1';
const ENTERPRISE_STORAGE_KEY = 'rs365_enterprise_leads_v1';
const USER_PROFILE_STORAGE_KEY = 'rs365_user_profile_v1';
const SERVICE_PLANS_STORAGE_KEY = 'rs365_service_plans_v1';
const COMMISSION_RULES_STORAGE_KEY = 'rs365_commission_rules_v1';
export const TECHNICIAN_APPLICATIONS_STORAGE_KEY = 'rs365_technician_applications_v1';
const BROADCAST_CHANNEL_NAME = 'rs365_realtime_sync_v5';
const isProdEnv = typeof import.meta !== 'undefined' && Boolean(import.meta.env?.PROD);

const TODAY_ISO = new Date().toISOString().slice(0, 10);

export const SEED_ORGANIZATIONS: Organization[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Remote Support 365',
    slug: 'remote-support-365',
    plan_tier: 'internal_hq',
    dispatch_mode: 'smart',
    rustdesk_relay_domain: 'relay.remotesupport365.com',
    payment_gateway: 'stripe_paypal',
    ai_credits_monthly: 5000,
    ai_credits_used: 0,
    subscription_auto_renew: true,
    subscription_canceled_at: null,
    created_at: `${TODAY_ISO}T06:00:00.000Z`,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'Andes IT Managed Services',
    slug: 'andes-it-msp',
    plan_tier: 'growth_49',
    dispatch_mode: 'round_robin',
    rustdesk_relay_domain: 'rs.andesit.ec',
    payment_gateway: 'stripe',
    ai_credits_monthly: 5000,
    ai_credits_used: 920,
    subscription_auto_renew: true,
    subscription_canceled_at: null,
    created_at: `${TODAY_ISO}T06:00:00.000Z`,
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Red Global Partners',
    slug: 'global-overflow',
    plan_tier: 'scale_79',
    dispatch_mode: 'smart',
    rustdesk_relay_domain: 'edge.remotesupport365.net',
    payment_gateway: 'stripe_paypal',
    ai_credits_monthly: 15000,
    ai_credits_used: 3410,
    subscription_auto_renew: true,
    subscription_canceled_at: null,
    created_at: `${TODAY_ISO}T06:00:00.000Z`,
  },
];

export const SEED_MEMBERS: OrganizationMember[] = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000001',
    full_name: 'Carlos Mendoza',
    email: 'cmendoza@remotesupport365.com',
    member_type: 'internal',
    role: 'owner',
    agreed_ticket_rate_usd: 0,
    status: 'active',
    specialties: ['Windows & BSOD', 'Microsoft 365 & Outlook', 'Redes & VPN'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.96,
    resolved_count: 148,
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000002',
    full_name: 'Valeria Salazar',
    email: 'vsalazar@remotesupport365.com',
    member_type: 'internal',
    role: 'technician',
    agreed_ticket_rate_usd: 0,
    status: 'active',
    specialties: ['Windows & BSOD', 'Impresoras', 'Seguridad & Malware'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.91,
    resolved_count: 112,
  },
  {
    id: '20000000-0000-4000-8000-000000000003',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000003',
    full_name: 'Gabriel Torres',
    email: 'gtorres@remotesupport365.com',
    member_type: 'internal',
    role: 'technician',
    agreed_ticket_rate_usd: 0,
    status: 'active',
    specialties: ['Redes & VPN', 'Windows & BSOD', 'Recuperación de Datos', 'Soporte Linux & Servidores'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.9,
    resolved_count: 95,
  },
  {
    id: '20000000-0000-4000-8000-000000000004',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000004',
    full_name: 'Sofía Paredes',
    email: 'sparedes@remotesupport365.com',
    member_type: 'internal',
    role: 'technician',
    agreed_ticket_rate_usd: 0,
    status: 'active',
    specialties: ['Soporte macOS', 'Microsoft 365 & Outlook', 'Impresoras'],
    availability_status: 'busy',
    accepting_requests: true,
    rating: 4.89,
    resolved_count: 84,
  },
  {
    id: '20000000-0000-4000-8000-000000000005',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000005',
    full_name: 'Andrés Cevallos',
    email: 'acevallos.freelance@gmail.com',
    member_type: 'freelancer',
    role: 'technician',
    agreed_ticket_rate_usd: 14,
    status: 'active',
    specialties: ['Microsoft 365 & Outlook', 'Redes & VPN'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.88,
    resolved_count: 64,
  },
  {
    id: '20000000-0000-4000-8000-000000000006',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000006',
    full_name: 'Lucía Herrera',
    email: 'lherrera.it@outlook.com',
    member_type: 'freelancer',
    role: 'technician',
    agreed_ticket_rate_usd: 15,
    status: 'active',
    specialties: ['Soporte macOS', 'Impresoras', 'Seguridad & Malware', 'Windows & BSOD'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.94,
    resolved_count: 49,
  },
  {
    id: '20000000-0000-4000-8000-000000000007',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000007',
    full_name: 'Mateo Rojas (Red Global)',
    email: 'mrojas@network.remotesupport365.com',
    member_type: 'network',
    role: 'technician',
    agreed_ticket_rate_usd: 17,
    status: 'active',
    specialties: ['Redes & VPN', 'Windows & BSOD', 'Recuperación de Datos'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.92,
    resolved_count: 310,
  },
  {
    id: '20000000-0000-4000-8000-000000000008',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000008',
    full_name: 'Daniela Cruz (Red Global)',
    email: 'dcruz@network.remotesupport365.com',
    member_type: 'network',
    role: 'technician',
    agreed_ticket_rate_usd: 18,
    status: 'active',
    specialties: ['Microsoft 365 & Outlook', 'Seguridad & Malware'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.95,
    resolved_count: 274,
  },
  {
    id: '20000000-0000-4000-8000-000000000009',
    organization_id: '00000000-0000-4000-8000-000000000001',
    user_id: '30000000-0000-4000-8000-000000000009',
    full_name: 'Nicolás Vega (Red Global)',
    email: 'nvega@network.remotesupport365.com',
    member_type: 'network',
    role: 'technician',
    agreed_ticket_rate_usd: 16,
    status: 'active',
    specialties: ['Impresoras', 'Redes & VPN'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.87,
    resolved_count: 198,
  },
  {
    id: '20000000-0000-4000-8000-000000000010',
    organization_id: '00000000-0000-4000-8000-000000000002',
    user_id: '30000000-0000-4000-8000-000000000010',
    full_name: 'Sebastián Quito',
    email: 'squito@andesit.ec',
    member_type: 'internal',
    role: 'admin',
    agreed_ticket_rate_usd: 0,
    status: 'active',
    specialties: ['Windows & BSOD', 'Redes & VPN', 'Impresoras'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.89,
    resolved_count: 87,
  },
  {
    id: '20000000-0000-4000-8000-000000000011',
    organization_id: '00000000-0000-4000-8000-000000000003',
    user_id: '30000000-0000-4000-8000-000000000011',
    full_name: 'Elena Navarro',
    email: 'enavarro@globalpartners.net',
    member_type: 'network',
    role: 'admin',
    agreed_ticket_rate_usd: 18,
    status: 'active',
    specialties: ['Redes & VPN', 'Microsoft 365 & Outlook', 'Recuperación de Datos'],
    availability_status: 'available',
    accepting_requests: true,
    rating: 4.93,
    resolved_count: 215,
  },
];

export const SEED_TICKETS: SupportTicket[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    ticket_code: 'RS-1024',
    organization_id: '00000000-0000-4000-8000-000000000001',
    organization_name: 'Mi organización',
    category: 'VPN y acceso remoto',
    os_type: 'Windows',
    service_tier: 'Avanzado $39',
    priority: 'high',
    problem_description:
      'Problema de conectividad: VPN corporativa cae al conectar desde red de sucursal.',
    ai_diagnosis_summary:
      'AI Receptionist (Windows): Revisar adaptador TAP/WireGuard, ajustar MTU a 1380 y validar resolución DNS interna.',
    client_name: 'Empresa demostrativa A',
    client_email: 'soporte@empresaa.com',
    rustdesk_id: '482915307',
    agent_type: 'temporary',
    agent_downloaded: true,
    consent_accepted: true,
    consent_accepted_at: `${TODAY_ISO}T09:16:00.000Z`,
    payment_status: 'paid',
    status: 'in_progress',
    assigned_to: '30000000-0000-4000-8000-000000000001',
    assigned_technician_id: '30000000-0000-4000-8000-000000000001',
    assigned_technician_name: 'Carlos Mendoza',
    assigned_technician_specialty: 'Redes & VPN · Windows & BSOD',
    assigned_technician_verified: true,
    assigned_technician_sessions_count: 148,
    assigned_technician_rating: 4.96,
    resolution_notes: null,
    client_session_token:
      'a1b2c3d4e5f60718293a4b5c6d7e8f901024a1b2c3d4e5f60718293a4b5c6d7e',
    claimed_at: `${TODAY_ISO}T09:17:00.000Z`,
    created_at: `${TODAY_ISO}T09:15:00.000Z`,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    ticket_code: 'RS-1025',
    organization_id: '00000000-0000-4000-8000-000000000001',
    organization_name: 'Mi organización',
    category: 'Errores de Microsoft 365 y Outlook',
    os_type: 'Windows',
    service_tier: 'Optimización $29',
    priority: 'medium',
    problem_description:
      'Configuración de estación: Outlook 365 pide contraseña en bucle tras cambio MFA.',
    ai_diagnosis_summary:
      'AI Receptionist (Windows): Depurar Credential Manager, token Modern Auth WAM y reconstruir perfil OST.',
    client_name: 'Empresa demostrativa B',
    client_email: 'ti@empresab.com',
    rustdesk_id: '719402835',
    agent_type: 'installed',
    agent_downloaded: true,
    consent_accepted: true,
    consent_accepted_at: `${TODAY_ISO}T08:41:00.000Z`,
    payment_status: 'paid',
    status: 'ready_to_connect',
    assigned_to: null,
    assigned_technician_id: null,
    assigned_technician_name: null,
    assigned_technician_specialty: null,
    resolution_notes: null,
    client_session_token:
      'b2c3d4e5f60718293a4b5c6d7e8f90a11025b2c3d4e5f60718293a4b5c6d7e8f',
    created_at: `${TODAY_ISO}T08:40:00.000Z`,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    ticket_code: 'RS-1026',
    organization_id: '00000000-0000-4000-8000-000000000001',
    organization_name: 'Mi organización',
    category: 'Sistema Operativo/Lentitud',
    os_type: 'Mac',
    service_tier: 'Optimización $29',
    priority: 'low',
    problem_description:
      'Rendimiento degradado: Estación presenta uso alto de CPU por sincronización en segundo plano.',
    ai_diagnosis_summary:
      'AI Receptionist (Mac): Inspección de LaunchAgents, Monitor de Actividad y reindexación Spotlight.',
    client_name: 'Cliente demostrativo C',
    client_email: 'carlos@clientec.ec',
    rustdesk_id: '309481726',
    agent_type: 'temporary',
    agent_downloaded: true,
    consent_accepted: true,
    consent_accepted_at: `${TODAY_ISO}T09:51:00.000Z`,
    payment_status: 'pending',
    status: 'waiting_payment',
    assigned_to: null,
    assigned_technician_id: null,
    assigned_technician_name: null,
    assigned_technician_specialty: null,
    resolution_notes: null,
    client_session_token:
      'c3d4e5f60718293a4b5c6d7e8f90a1b21026c3d4e5f60718293a4b5c6d7e8f90',
    created_at: `${TODAY_ISO}T09:50:00.000Z`,
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    ticket_code: 'RS-1027',
    organization_id: '00000000-0000-4000-8000-000000000001',
    organization_name: 'Mi organización',
    category: 'Configuración de impresoras',
    os_type: 'Windows',
    service_tier: 'Express $15',
    priority: 'medium',
    problem_description:
      'Impresora HP LaserJet en red local no procesa cola de impresión en recepción.',
    ai_diagnosis_summary:
      'AI Receptionist (Windows): Reiniciar spooler, validar IP fija DHCP y actualizar driver TCP/IP estándar.',
    client_name: 'Clínica Norte',
    client_email: 'recepcion@clinicanorte.ec',
    rustdesk_id: '538291046',
    agent_type: 'temporary',
    agent_downloaded: true,
    consent_accepted: true,
    consent_accepted_at: `${TODAY_ISO}T09:30:00.000Z`,
    payment_status: 'paid',
    status: 'ready_to_connect',
    assigned_to: null,
    assigned_technician_id: null,
    assigned_technician_name: null,
    assigned_technician_specialty: null,
    resolution_notes: null,
    client_session_token:
      'd4e5f60718293a4b5c6d7e8f90a1b2c31027d4e5f60718293a4b5c6d7e8f90a1',
    created_at: `${TODAY_ISO}T09:28:00.000Z`,
  },
  {
    id: '11111111-1111-4111-8111-111111111105',
    ticket_code: 'RS-1023',
    organization_id: '00000000-0000-4000-8000-000000000001',
    organization_name: 'Mi organización',
    category: 'Impresoras',
    os_type: 'Mac',
    service_tier: 'Express $15',
    priority: 'low',
    problem_description:
      'Impresora multifunción aparecía sin conexión en macOS tras cambio de router.',
    ai_diagnosis_summary:
      'AI Receptionist (Mac): Asignación de IP fija DHCP y reconfiguración AirPrint / IPP.',
    client_name: 'Diego Villacís',
    client_email: 'dvillacis@arquitecturaviva.ec',
    rustdesk_id: '928374651',
    agent_type: 'installed',
    agent_downloaded: true,
    consent_accepted: true,
    consent_accepted_at: `${TODAY_ISO}T07:22:00.000Z`,
    payment_status: 'paid',
    status: 'resolved',
    assigned_to: '30000000-0000-4000-8000-000000000004',
    assigned_technician_id: '30000000-0000-4000-8000-000000000004',
    assigned_technician_name: 'Sofía Paredes',
    assigned_technician_specialty: 'Soporte macOS · Impresoras',
    assigned_technician_verified: true,
    assigned_technician_sessions_count: 84,
    assigned_technician_rating: 4.89,
    human_reviewed_at: `${TODAY_ISO}T07:42:00.000Z`,
    human_reviewed_by: 'Sofía Paredes',
    resolution_notes:
      'INFORME TÉCNICO DE CIERRE · RS-1023\nSe asignó reserva DHCP al equipo multifunción y se reinstaló la cola IPP en macOS. Prueba de impresión verificada.',
    client_session_token:
      'e5f60718293a4b5c6d7e8f90a1b2c3d41023e5f60718293a4b5c6d7e8f90a1b2',
    claimed_at: `${TODAY_ISO}T07:23:00.000Z`,
    resolved_at: `${TODAY_ISO}T07:42:00.000Z`,
    created_at: `${TODAY_ISO}T07:20:00.000Z`,
  },
  {
    id: '11111111-1111-4111-8111-111111111106',
    ticket_code: 'RS-4418',
    organization_id: '00000000-0000-4000-8000-000000000002',
    organization_name: 'Andes IT Managed Services',
    category: 'Configuración de impresoras',
    os_type: 'Windows',
    service_tier: 'Express $15',
    priority: 'high',
    problem_description:
      'Impresora fiscal Epson en caja no recibe comprobantes desde ERP contable.',
    ai_diagnosis_summary:
      'AI Receptionist (Windows): Revisar puerto COM virtual, spooler y permisos de driver.',
    client_name: 'Farmacia Santa Lucía',
    client_email: 'caja@farmaciasantalucia.ec',
    rustdesk_id: '620194857',
    agent_type: 'installed',
    agent_downloaded: true,
    consent_accepted: true,
    consent_accepted_at: `${TODAY_ISO}T09:02:00.000Z`,
    payment_status: 'paid',
    status: 'ready_to_connect',
    assigned_to: null,
    assigned_technician_id: null,
    assigned_technician_name: null,
    assigned_technician_specialty: null,
    resolution_notes: null,
    client_session_token:
      'f60718293a4b5c6d7e8f90a1b2c3d4e54418f60718293a4b5c6d7e8f90a1b2c3',
    created_at: `${TODAY_ISO}T09:00:00.000Z`,
  },
  {
    id: '11111111-1111-4111-8111-111111111107',
    ticket_code: 'RS-5509',
    organization_id: '00000000-0000-4000-8000-000000000003',
    organization_name: 'Red Global Partners',
    category: 'VPN y acceso remoto',
    os_type: 'Windows',
    service_tier: 'Avanzado $39',
    priority: 'high',
    problem_description:
      'Enlace VPN entre sede principal y sucursal logística presenta pérdida de paquetes.',
    ai_diagnosis_summary:
      'AI Receptionist (Windows): Auditar túnel IPsec/WireGuard, rutas estáticas y DNS de sucursal.',
    client_name: 'Logística Pacífico',
    client_email: 'ti@logisticapacifico.net',
    rustdesk_id: '845201937',
    agent_type: 'installed',
    agent_downloaded: true,
    consent_accepted: true,
    consent_accepted_at: `${TODAY_ISO}T09:11:00.000Z`,
    payment_status: 'paid',
    status: 'ready_to_connect',
    assigned_to: null,
    assigned_technician_id: null,
    assigned_technician_name: null,
    assigned_technician_specialty: null,
    resolution_notes: null,
    client_session_token:
      '0718293a4b5c6d7e8f90a1b2c3d4e5f655090718293a4b5c6d7e8f90a1b2c3d4',
    created_at: `${TODAY_ISO}T09:10:00.000Z`,
  },
];

export const SEED_MESSAGES: TicketMessage[] = [
  {
    id: '40000000-0000-4000-8000-000000000001',
    ticket_id: '11111111-1111-4111-8111-111111111101',
    sender_role: 'client',
    message:
      'Hola, ya descargué el agente RustDesk y vinculé mi ID 482 915 307.',
    created_at: `${TODAY_ISO}T09:17:00.000Z`,
  },
  {
    id: '40000000-0000-4000-8000-000000000002',
    ticket_id: '11111111-1111-4111-8111-111111111101',
    sender_role: 'technician',
    message:
      'Perfecto, ya estoy conectado revisando los parámetros MTU del túnel WireGuard.',
    created_at: `${TODAY_ISO}T09:18:00.000Z`,
  },
  {
    id: '40000000-0000-4000-8000-000000000003',
    ticket_id: '11111111-1111-4111-8111-111111111102',
    sender_role: 'client',
    message: 'Listo, el agente instalado muestra ID 719 402 835 en línea.',
    created_at: `${TODAY_ISO}T08:43:00.000Z`,
  },
];

export const SEED_DEVICES: ClientDevice[] = [
  {
    id: '50000000-0000-4000-8000-000000000001',
    organization_id: '00000000-0000-4000-8000-000000000001',
    client_name: 'Empresa demostrativa A',
    client_email: 'soporte@empresaa.com',
    device_name: 'PC-GERENCIA-01',
    os_type: 'Windows',
    rustdesk_id: '482915307',
    agent_type: 'temporary',
    plan_name: 'Avanzado $39',
    is_online: true,
    last_seen_at: `${TODAY_ISO}T10:12:00.000Z`,
  },
  {
    id: '50000000-0000-4000-8000-000000000002',
    organization_id: '00000000-0000-4000-8000-000000000001',
    client_name: 'Empresa demostrativa B',
    client_email: 'ti@empresab.com',
    device_name: 'SRV-CONTABILIDAD-02',
    os_type: 'Windows',
    rustdesk_id: '719402835',
    agent_type: 'installed',
    plan_name: 'Pyme Corporativo $79/mes',
    is_online: true,
    last_seen_at: `${TODAY_ISO}T10:08:00.000Z`,
  },
  {
    id: '50000000-0000-4000-8000-000000000003',
    organization_id: '00000000-0000-4000-8000-000000000001',
    client_name: 'Arquitectura Viva',
    client_email: 'dvillacis@arquitecturaviva.ec',
    device_name: 'MBP-DIEGO-STUDIO',
    os_type: 'Mac',
    rustdesk_id: '928374651',
    agent_type: 'installed',
    plan_name: 'Pyme Esencial $39/mes',
    is_online: true,
    last_seen_at: `${TODAY_ISO}T10:14:00.000Z`,
  },
  {
    id: '50000000-0000-4000-8000-000000000004',
    organization_id: '00000000-0000-4000-8000-000000000002',
    client_name: 'Farmacia Santa Lucía',
    client_email: 'caja@farmaciasantalucia.ec',
    device_name: 'POS-CAJA-PRINCIPAL',
    os_type: 'Windows',
    rustdesk_id: '620194857',
    agent_type: 'installed',
    plan_name: 'Pyme Esencial $39/mes',
    is_online: false,
    last_seen_at: `${TODAY_ISO}T08:55:00.000Z`,
  },
];

export const SEED_SESSIONS: RemoteSessionRecord[] = [
  {
    id: '60000000-0000-4000-8000-000000000001',
    organization_id: '00000000-0000-4000-8000-000000000001',
    ticket_code: 'RS-1024',
    client_name: 'Empresa demostrativa A',
    technician_name: 'Carlos Mendoza',
    rustdesk_id: '482915307',
    agent_type: 'temporary',
    status: 'active',
    started_at: `${TODAY_ISO}T09:17:00.000Z`,
    ended_at: null,
    duration_minutes: 14,
  },
  {
    id: '60000000-0000-4000-8000-000000000002',
    organization_id: '00000000-0000-4000-8000-000000000001',
    ticket_code: 'RS-1025',
    client_name: 'Empresa demostrativa B',
    technician_name: 'Valeria Salazar',
    rustdesk_id: '719402835',
    agent_type: 'installed',
    status: 'ended',
    started_at: `${TODAY_ISO}T08:42:00.000Z`,
    ended_at: `${TODAY_ISO}T08:51:00.000Z`,
    duration_minutes: 9,
  },
  {
    id: '60000000-0000-4000-8000-000000000003',
    organization_id: '00000000-0000-4000-8000-000000000001',
    ticket_code: 'RS-1023',
    client_name: 'Diego Villacís',
    technician_name: 'Carlos Mendoza',
    rustdesk_id: '928374651',
    agent_type: 'installed',
    status: 'ended',
    started_at: `${TODAY_ISO}T07:23:00.000Z`,
    ended_at: `${TODAY_ISO}T07:42:00.000Z`,
    duration_minutes: 19,
  },
];

export const SEED_AI_AGENTS: AiAgentConfig[] = [
  {
    id: '70000000-0000-4000-8000-000000000001',
    organization_id: '00000000-0000-4000-8000-000000000001',
    agent_key: 'ai_receptionist',
    agent_name: 'AI Receptionist',
    role_description:
      'Ejecuta triaje conversacional en el wizard público, formula 3 preguntas clave y genera pre-diagnóstico y tarifa recomendada.',
    is_enabled: true,
    governance_rules: [
      { id: 'r-rec-1', label: 'Solicitar descripción mínima antes de cotizar', enabled: true },
      { id: 'r-rec-2', label: 'Escalar casos críticos de servidor a humano', enabled: true },
    ],
    credits_used: 540,
  },
  {
    id: '70000000-0000-4000-8000-000000000002',
    organization_id: '00000000-0000-4000-8000-000000000001',
    agent_key: 'ai_dispatcher',
    agent_name: 'AI Dispatcher',
    role_description:
      'Asigna solicitudes entrantes según especialidad, carga activa y prioridad de nivel laboral.',
    is_enabled: true,
    governance_rules: [
      { id: 'r-disp-1', label: 'Priorizar técnicos internos antes que freelancers', enabled: true },
      { id: 'r-disp-2', label: 'Activar Red Global de Desborde tras 4 min sin toma', enabled: false },
    ],
    credits_used: 310,
  },
  {
    id: '70000000-0000-4000-8000-000000000003',
    organization_id: '00000000-0000-4000-8000-000000000001',
    agent_key: 'ai_technician_assistant',
    agent_name: 'AI Technician Assistant',
    role_description:
      'Asiste al técnico dentro de la ficha del ticket con comandos exactos para Windows y macOS.',
    is_enabled: true,
    governance_rules: [
      { id: 'r-tech-1', label: 'Bloquear comandos destructivos sin confirmación', enabled: true },
    ],
    credits_used: 420,
  },
  {
    id: '70000000-0000-4000-8000-000000000004',
    organization_id: '00000000-0000-4000-8000-000000000001',
    agent_key: 'ai_follow_up',
    agent_name: 'AI Follow-up',
    role_description:
      'Envía recordatorios amables si el cliente no ha registrado su ID de 9 dígitos o pago.',
    is_enabled: true,
    governance_rules: [
      { id: 'r-fol-1', label: 'Enviar recordatorio único a los 10 minutos', enabled: true },
    ],
    credits_used: 180,
  },
  {
    id: '70000000-0000-4000-8000-000000000005',
    organization_id: '00000000-0000-4000-8000-000000000001',
    agent_key: 'ai_report_generator',
    agent_name: 'AI Report Generator',
    role_description:
      'Redacta automáticamente el informe técnico formal de cierre para el cliente y auditoría.',
    is_enabled: true,
    governance_rules: [
      { id: 'r-rep-1', label: 'Incluir recomendaciones preventivas al cerrar', enabled: true },
    ],
    credits_used: 260,
  },
  {
    id: '70000000-0000-4000-8000-000000000006',
    organization_id: '00000000-0000-4000-8000-000000000001',
    agent_key: 'ai_operations_manager',
    agent_name: 'AI Operations Manager',
    role_description:
      'Supervisa SLA, detecta cuellos de botella por categoría y sugiere apertura de turnos.',
    is_enabled: false,
    governance_rules: [
      { id: 'r-ops-1', label: 'Alertar si el tiempo de respuesta supera 5 min', enabled: true },
    ],
    credits_used: 130,
  },
];

export const SEED_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: '80000000-0000-4000-8000-000000000001',
    organization_id: '00000000-0000-4000-8000-000000000001',
    actor_type: 'technician',
    actor_label: 'Carlos Mendoza',
    action: 'Aceptó el ticket e inició sesión remota RustDesk',
    target_ref: 'RS-1024',
    created_at: `${TODAY_ISO}T09:17:00.000Z`,
  },
  {
    id: '80000000-0000-4000-8000-000000000002',
    organization_id: '00000000-0000-4000-8000-000000000001',
    actor_type: 'client',
    actor_label: 'Empresa demostrativa B',
    action: 'Aceptó consentimiento explícito de acceso remoto supervisado',
    target_ref: 'RS-1025',
    created_at: `${TODAY_ISO}T08:41:00.000Z`,
  },
  {
    id: '80000000-0000-4000-8000-000000000003',
    organization_id: '00000000-0000-4000-8000-000000000001',
    actor_type: 'ai_agent',
    actor_label: 'AI Report Generator',
    action: 'Generó informe técnico de cierre verificado',
    target_ref: 'RS-1023',
    created_at: `${TODAY_ISO}T07:42:00.000Z`,
  },
];

function broadcastSync(): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    channel.postMessage({ type: 'sync', ts: Date.now() });
    channel.close();
  } catch {
    // Ignore BroadcastChannel unavailability
  }
}

function loadSanitizedCollection<T>(
  key: string,
  seed: T[],
  validate: (item: unknown) => item is T,
  normalize?: (item: T) => T,
  allowEmpty: boolean = false
): T[] {
  if (typeof window === 'undefined') return seed;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      writeLocalSilentIfChanged(key, seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      writeLocalSilentIfChanged(key, seed);
      return seed;
    }
    const filtered = parsed.filter(validate);
    const sanitized = normalize ? filtered.map(normalize) : filtered;
    const hadInvalidItems = sanitized.length !== parsed.length;
    if (sanitized.length === 0 && (!allowEmpty || parsed.length > 0)) {
      writeLocalSilentIfChanged(key, seed);
      return seed;
    }
    if (hadInvalidItems) {
      writeLocalSilentIfChanged(key, sanitized);
    }
    return sanitized;
  } catch {
    writeLocalSilentIfChanged(key, seed);
    return seed;
  }
}

function isNonEmptyStr(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function shouldSkipDemoSeeds(): boolean {
  return isProdEnv || isSupabaseConfigured();
}

function excludeSeedRecords<T extends { id: string }>(records: T[], seeds: T[]): T[] {
  if (!shouldSkipDemoSeeds()) return records;
  const seedIds = new Set(seeds.map((record) => record.id));
  return records.filter((record) => !seedIds.has(record.id));
}

function writeLocal<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    broadcastSync();
  } catch {
    // Ignore storage restriction errors
  }
}

function writeLocalSilentIfChanged<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(value);
    if (window.localStorage.getItem(key) !== serialized) {
      window.localStorage.setItem(key, serialized);
    }
  } catch {
    // Ignore storage errors
  }
}

function saveRoomToken(ticketCode: string, token: string): void {
  if (typeof window === 'undefined' || !ticketCode || !token) return;
  try {
    // Limpieza defensiva de tokens legados que pudieran existir en localStorage
    if (window.localStorage.getItem(ROOM_TOKENS_STORAGE_KEY) !== null) {
      window.localStorage.removeItem(ROOM_TOKENS_STORAGE_KEY);
    }
    const raw = window.sessionStorage.getItem(ROOM_TOKENS_STORAGE_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    map[ticketCode.toUpperCase()] = token;
    window.sessionStorage.setItem(ROOM_TOKENS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function removeRoomToken(ticketCode: string): void {
  if (typeof window === 'undefined' || !ticketCode) return;
  try {
    if (window.localStorage.getItem(ROOM_TOKENS_STORAGE_KEY) !== null) {
      window.localStorage.removeItem(ROOM_TOKENS_STORAGE_KEY);
    }
    const raw = window.sessionStorage.getItem(ROOM_TOKENS_STORAGE_KEY);
    if (!raw) return;
    const map: Record<string, string> = JSON.parse(raw);
    delete map[ticketCode.toUpperCase()];
    window.sessionStorage.setItem(ROOM_TOKENS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage restriction errors
  }
}

function getRoomToken(ticketCode: string): string | null {
  if (typeof window === 'undefined' || !ticketCode) return null;
  try {
    if (window.localStorage.getItem(ROOM_TOKENS_STORAGE_KEY) !== null) {
      window.localStorage.removeItem(ROOM_TOKENS_STORAGE_KEY);
    }
    const raw = window.sessionStorage.getItem(ROOM_TOKENS_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[ticketCode.toUpperCase()] ?? null;
  } catch {
    return null;
  }
}

function stripTokensWithoutPersisting(tickets: SupportTicket[]): SupportTicket[] {
  return tickets.map((ticket) => ({
    ...ticket,
    client_session_token: '',
  }));
}

function stripSessionTokensForLocalStorage(tickets: SupportTicket[]): SupportTicket[] {
  return tickets.map((ticket) => {
    if (ticket.client_session_token) {
      saveRoomToken(ticket.ticket_code, ticket.client_session_token);
    }
    return {
      ...ticket,
      client_session_token: '',
    };
  });
}

function rehydrateTicketSessionTokens(tickets: SupportTicket[]): SupportTicket[] {
  return tickets.map((ticket) => {
    if (ticket.client_session_token) {
      saveRoomToken(ticket.ticket_code, ticket.client_session_token);
      return ticket;
    }
    const sessionToken = getRoomToken(ticket.ticket_code);
    return sessionToken ? { ...ticket, client_session_token: sessionToken } : ticket;
  });
}

export function createDefaultAiAgentsForOrganization(orgId: string): AiAgentConfig[] {
  return SEED_AI_AGENTS.map((template) => ({
    ...template,
    id: generateUuid(),
    organization_id: orgId,
    governance_rules: template.governance_rules.map((rule) => ({ ...rule })),
    credits_used: 0,
  }));
}

function getLocalFallbackTicketIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(LOCAL_FALLBACK_TICKET_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

function markLocalFallbackTicket(ticketId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const ids = getLocalFallbackTicketIds();
    ids.add(ticketId);
    window.localStorage.setItem(
      LOCAL_FALLBACK_TICKET_IDS_KEY,
      JSON.stringify(Array.from(ids))
    );
  } catch {
    // Ignore storage errors
  }
}

function formatSupabaseError(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return 'No se pudo sincronizar con Supabase. Verifica tu red o permisos RLS.';
}

function extractMissingSchemaColumn(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  const message =
    'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  if (code !== 'PGRST204' && code !== '42703' && !/schema cache/i.test(message)) {
    return null;
  }
  const pgrstMatch = message.match(/Could not find the '([^']+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  const pgMatch = message.match(/column\s+"([^"]+)"\s+of\s+relation/i);
  if (pgMatch?.[1]) return pgMatch[1];
  return null;
}

function getTicketTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function sortTicketsDeterministically(
  list: SupportTicket[]
): SupportTicket[] {
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => {
    const diff =
      getTicketTimestampMs(b?.created_at) - getTicketTimestampMs(a?.created_at);
    if (diff !== 0) return diff;
    return String(b?.ticket_code ?? '').localeCompare(
      String(a?.ticket_code ?? '')
    );
  });
}

export function haveTicketsChanged(
  prev: SupportTicket[],
  next: SupportTicket[]
): boolean {
  if (prev === next) return false;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.ticket_code !== b.ticket_code ||
      a.status !== b.status ||
      a.payment_status !== b.payment_status ||
      a.rustdesk_id !== b.rustdesk_id ||
      a.assigned_to !== b.assigned_to ||
      a.claimed_at !== b.claimed_at ||
      a.resolved_at !== b.resolved_at ||
      a.consent_accepted_at !== b.consent_accepted_at ||
      a.subscription_status !== b.subscription_status ||
      a.anonymized_at !== b.anonymized_at
    ) {
      return true;
    }
  }
  try {
    return JSON.stringify(prev) !== JSON.stringify(next);
  } catch {
    return true;
  }
}

export function haveRecordsChanged<T>(prev: T[], next: T[]): boolean {
  if (prev === next) return false;
  if (prev.length !== next.length) return true;
  try {
    return JSON.stringify(prev) !== JSON.stringify(next);
  } catch {
    return true;
  }
}

export type RealtimeSyncScope =
  | 'full'
  | 'tickets'
  | 'messages'
  | 'profiles'
  | 'ai_agents';

const STATIC_CACHE_TTL_MS = 5 * 60_000;
let cachedHumanReviewCols: boolean | null = null;
let unassignedPoolRpcAvailable: boolean | null = null;
const staticTableLastFetchMs = {
  organizations: 0,
  profiles: 0,
  ai_agents: 0,
};

const TICKET_MESSAGE_COLS = 'id,ticket_id,sender_role,message,created_at';
const ORGANIZATION_COLS =
  'id,name,slug,plan_tier,dispatch_mode,rustdesk_relay_domain,payment_gateway,ai_credits_monthly,ai_credits_used,subscription_auto_renew,subscription_canceled_at,created_at';
const ORG_MEMBER_COLS =
  'id,organization_id,user_id,full_name,email,member_type,role,agreed_ticket_rate_usd,status,created_at';
const TECH_PROFILE_COLS =
  'user_id,organization_id,full_name,email,availability_status,specialties,accepting_requests,rating,is_verified,active_sessions_count,updated_at';
const CLIENT_DEVICE_COLS =
  'id,organization_id,client_name,client_email,device_name,os_type,rustdesk_id,agent_type,plan_name,is_online,last_seen_at';
const REMOTE_SESSION_COLS =
  'id,organization_id,ticket_code,client_name,technician_name,rustdesk_id,agent_type,status,started_at,ended_at,duration_minutes';
const AI_AGENT_COLS =
  'id,organization_id,agent_key,agent_name,role_description,is_enabled,governance_rules,credits_used';
const AUDIT_LOG_COLS =
  'id,organization_id,actor_type,actor_label,action,target_ref,created_at';
const SERVICE_PLAN_COLS =
  'id,slug,name,plan_group,regular_price_usd,promo_price_usd,sla_minutes,tier_min_volume,tier_max_volume,features,is_active';
const COMMISSION_RULE_COLS =
  'id,member_type,min_monthly_tickets,max_monthly_tickets,commission_percent,is_active';
const BEHAVIORAL_EVENT_COLS =
  'id,event_type,route,element_id,element_label,metadata,created_at';

function isMissingRpcError(err: { code?: string; message?: string; status?: number } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code ?? '').toUpperCase();
  const msg = String(err.message ?? '').toLowerCase();
  return (
    err.status === 404 ||
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('not found')
  );
}

export const supportAdapter = {
  isUsingDemoData(): boolean {
    return !isSupabaseConfigured() && !isProdEnv;
  },

  getRoomToken(ticketCode: string): string | null {
    return getRoomToken(ticketCode);
  },

  saveRoomToken(ticketCode: string, token: string): void {
    saveRoomToken(ticketCode, token);
  },

  loadTickets(): SupportTicket[] {
    const disableDemoSeeds = shouldSkipDemoSeeds();
    const sanitizedSeedTickets = disableDemoSeeds
      ? []
      : stripTokensWithoutPersisting(SEED_TICKETS);
    const valid = loadSanitizedCollection<SupportTicket>(
      TICKETS_STORAGE_KEY,
      sanitizedSeedTickets,
      (item): item is SupportTicket => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const t = item as Partial<SupportTicket>;
        return (
          isNonEmptyStr(t.id) &&
          isNonEmptyStr(t.ticket_code) &&
          isNonEmptyStr(t.organization_id) &&
          isNonEmptyStr(t.client_name) &&
          isNonEmptyStr(t.status) &&
          isNonEmptyStr(t.payment_status) &&
          isNonEmptyStr(t.created_at)
        );
      },
      undefined,
      disableDemoSeeds
    );
    const hadPlaintextTokenInStorage = valid.some(
      (ticket) => Boolean(ticket.client_session_token)
    );
    const rehydrated = rehydrateTicketSessionTokens(valid);
    const cleaned = excludeSeedRecords(rehydrated, SEED_TICKETS);
    if (hadPlaintextTokenInStorage || cleaned.length !== rehydrated.length) {
      writeLocalSilentIfChanged(
        TICKETS_STORAGE_KEY,
        stripSessionTokensForLocalStorage(cleaned)
      );
    }
    return sortTicketsDeterministically(cleaned);
  },

  saveTickets(tickets: SupportTicket[]): SupportTicket[] {
    const sorted = sortTicketsDeterministically(tickets);
    writeLocal(TICKETS_STORAGE_KEY, stripSessionTokensForLocalStorage(sorted));
    return sorted;
  },

  saveMessages(messages: TicketMessage[]): TicketMessage[] {
    writeLocal(MESSAGES_STORAGE_KEY, messages);
    return messages;
  },

  loadMessages(): TicketMessage[] {
    const disableDemoSeeds = shouldSkipDemoSeeds();
    const valid = loadSanitizedCollection<TicketMessage>(
      MESSAGES_STORAGE_KEY,
      disableDemoSeeds ? [] : SEED_MESSAGES,
      (item): item is TicketMessage => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const m = item as Partial<TicketMessage>;
        return (
          isNonEmptyStr(m.id) &&
          isNonEmptyStr(m.ticket_id) &&
          isNonEmptyStr(m.sender_role) &&
          typeof m.message === 'string' &&
          isNonEmptyStr(m.created_at)
        );
      },
      undefined,
      true
    );
    const cleaned = excludeSeedRecords(valid, SEED_MESSAGES);
    if (cleaned.length !== valid.length) {
      writeLocalSilentIfChanged(MESSAGES_STORAGE_KEY, cleaned);
    }
    return cleaned;
  },

  loadOrganizations(): Organization[] {
    const disableDemoSeeds = shouldSkipDemoSeeds();
    const orgSeeds = disableDemoSeeds
      ? SEED_ORGANIZATIONS.filter((o) => o.id === '00000000-0000-4000-8000-000000000001')
      : SEED_ORGANIZATIONS;
    return excludeSeedRecords(loadSanitizedCollection<Organization>(
      ORGS_STORAGE_KEY,
      orgSeeds,
      (item): item is Organization => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const o = item as Partial<Organization>;
        return (
          isNonEmptyStr(o.id) &&
          isNonEmptyStr(o.name) &&
          isNonEmptyStr(o.slug) &&
          isNonEmptyStr(o.created_at)
        );
      },
      (item) => ({
        ...item,
        rustdesk_relay_domain:
          item.rustdesk_relay_domain ?? 'relay.remotesupport365.com',
      })
    ), SEED_ORGANIZATIONS.filter(
      (organization) => organization.id !== '00000000-0000-4000-8000-000000000001'
    ));
  },

  loadMembers(): OrganizationMember[] {
    const disableDemoSeeds = shouldSkipDemoSeeds();
    const normalizeSpecialties = (raw: unknown): TechnicianSpecialty[] => {
      if (!Array.isArray(raw)) return ['Windows & BSOD'];
      const mapLegacy: Record<string, TechnicianSpecialty> = {
        Windows: 'Windows & BSOD',
        Mac: 'Soporte macOS',
        macOS: 'Soporte macOS',
        Linux: 'Soporte Linux & Servidores',
        'Microsoft 365': 'Microsoft 365 & Outlook',
        Redes: 'Redes & VPN',
        'Windows & BSOD': 'Windows & BSOD',
        'Soporte macOS': 'Soporte macOS',
        'Soporte Linux & Servidores': 'Soporte Linux & Servidores',
        'Microsoft 365 & Outlook': 'Microsoft 365 & Outlook',
        Impresoras: 'Impresoras',
        'Redes & VPN': 'Redes & VPN',
        'Seguridad & Malware': 'Seguridad & Malware',
        'Recuperación de Datos': 'Recuperación de Datos',
      };
      const mapped = Array.from(
        new Set(
          raw
            .map((item) => (typeof item === 'string' ? mapLegacy[item] : undefined))
            .filter((item): item is TechnicianSpecialty => Boolean(item))
        )
      );
      return mapped.length > 0 ? mapped : ['Windows & BSOD'];
    };

    const valid = loadSanitizedCollection<OrganizationMember>(
      MEMBERS_STORAGE_KEY,
      disableDemoSeeds ? [] : SEED_MEMBERS,
      (item): item is OrganizationMember => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const m = item as Partial<OrganizationMember>;
        return (
          isNonEmptyStr(m.id) &&
          isNonEmptyStr(m.organization_id) &&
          isNonEmptyStr(m.full_name) &&
          isNonEmptyStr(m.email)
        );
      },
      (item) => ({
        ...item,
        specialties: normalizeSpecialties(item.specialties),
      }),
      disableDemoSeeds
    );
    const cleaned = excludeSeedRecords(valid, SEED_MEMBERS);
    if (cleaned.length !== valid.length) {
      writeLocalSilentIfChanged(MEMBERS_STORAGE_KEY, cleaned);
    }
    return cleaned;
  },

  loadDevices(): ClientDevice[] {
    const disableDemoSeeds = shouldSkipDemoSeeds();
    const valid = loadSanitizedCollection<ClientDevice>(
      DEVICES_STORAGE_KEY,
      disableDemoSeeds ? [] : SEED_DEVICES,
      (item): item is ClientDevice => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const d = item as Partial<ClientDevice>;
        return (
          isNonEmptyStr(d.id) &&
          isNonEmptyStr(d.organization_id) &&
          isNonEmptyStr(d.device_name) &&
          isNonEmptyStr(d.rustdesk_id)
        );
      },
      undefined,
      true
    );
    const cleaned = excludeSeedRecords(valid, SEED_DEVICES);
    if (cleaned.length !== valid.length) {
      writeLocalSilentIfChanged(DEVICES_STORAGE_KEY, cleaned);
    }
    return cleaned;
  },

  loadSessions(): RemoteSessionRecord[] {
    const disableDemoSeeds = shouldSkipDemoSeeds();
    const valid = loadSanitizedCollection<RemoteSessionRecord>(
      SESSIONS_STORAGE_KEY,
      disableDemoSeeds ? [] : SEED_SESSIONS,
      (item): item is RemoteSessionRecord => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const s = item as Partial<RemoteSessionRecord>;
        return (
          isNonEmptyStr(s.id) &&
          isNonEmptyStr(s.organization_id) &&
          isNonEmptyStr(s.ticket_code) &&
          isNonEmptyStr(s.rustdesk_id) &&
          isNonEmptyStr(s.started_at)
        );
      },
      undefined,
      true
    );
    const cleaned = excludeSeedRecords(valid, SEED_SESSIONS);
    if (cleaned.length !== valid.length) {
      writeLocalSilentIfChanged(SESSIONS_STORAGE_KEY, cleaned);
    }
    return cleaned;
  },

  loadAiAgents(): AiAgentConfig[] {
    const disableDemoSeeds = shouldSkipDemoSeeds();
    return excludeSeedRecords(loadSanitizedCollection<AiAgentConfig>(
      AI_AGENTS_STORAGE_KEY,
      disableDemoSeeds ? [] : SEED_AI_AGENTS,
      (item): item is AiAgentConfig => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const a = item as Partial<AiAgentConfig>;
        return (
          isNonEmptyStr(a.id) &&
          isNonEmptyStr(a.organization_id) &&
          isNonEmptyStr(a.agent_key) &&
          isNonEmptyStr(a.agent_name) &&
          Array.isArray(a.governance_rules)
        );
      },
      undefined,
      disableDemoSeeds
    ), SEED_AI_AGENTS);
  },

  loadAuditLogs(): AuditLogEntry[] {
    const disableDemoSeeds = shouldSkipDemoSeeds();
    const valid = loadSanitizedCollection<AuditLogEntry>(
      AUDIT_STORAGE_KEY,
      disableDemoSeeds ? [] : SEED_AUDIT_LOGS,
      (item): item is AuditLogEntry => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const log = item as Partial<AuditLogEntry>;
        return (
          isNonEmptyStr(log.id) &&
          isNonEmptyStr(log.organization_id) &&
          isNonEmptyStr(log.actor_label) &&
          isNonEmptyStr(log.action) &&
          isNonEmptyStr(log.created_at)
        );
      },
      undefined,
      true
    );
    const cleaned = excludeSeedRecords(valid, SEED_AUDIT_LOGS);
    if (cleaned.length !== valid.length) {
      writeLocalSilentIfChanged(AUDIT_STORAGE_KEY, cleaned);
    }
    return cleaned;
  },

  saveOrganizations(orgs: Organization[]): void {
    writeLocal(ORGS_STORAGE_KEY, orgs);
  },

  saveMembers(members: OrganizationMember[]): void {
    writeLocal(MEMBERS_STORAGE_KEY, members);
  },

  saveDevices(devices: ClientDevice[]): void {
    writeLocal(DEVICES_STORAGE_KEY, devices);
  },

  saveSessions(sessions: RemoteSessionRecord[]): void {
    writeLocal(SESSIONS_STORAGE_KEY, sessions);
  },

  syncDeviceForTicket(
    ticket: SupportTicket,
    devices: ClientDevice[]
  ): ClientDevice[] {
    if (!ticket.rustdesk_id) return devices;
    const nowIso = new Date().toISOString();
    const existingIndex = devices.findIndex(
      (d) =>
        d.rustdesk_id === ticket.rustdesk_id &&
        d.organization_id === ticket.organization_id
    );
    const planLabel =
      ticket.agent_type === 'installed'
        ? 'Plan Pyme (Agente Instalado)'
        : `Asistencia Puntual (${ticket.service_tier})`;

    if (existingIndex >= 0) {
      const updatedDevice: ClientDevice = {
        ...devices[existingIndex],
        client_name: ticket.client_name,
        client_email: ticket.client_email,
        os_type: ticket.os_type,
        agent_type: ticket.agent_type,
        plan_name: planLabel,
        is_online: true,
        last_seen_at: nowIso,
      };
      const next = devices.map((dev, idx) =>
        idx === existingIndex ? updatedDevice : dev
      );
      this.saveDevices(next);
      if (isSupabaseConfigured()) {
        const supabase = getSupabaseClient();
        if (supabase) {
          void supabase.auth.getSession().then(({ data }) => {
            if (!data.session) return;
            void supabase
              .from('client_devices')
              .upsert(
                {
                  id: updatedDevice.id,
                  organization_id: updatedDevice.organization_id,
                  client_name: updatedDevice.client_name,
                  client_email: updatedDevice.client_email,
                  device_name: updatedDevice.device_name,
                  os_type: updatedDevice.os_type,
                  rustdesk_id: updatedDevice.rustdesk_id,
                  agent_type: updatedDevice.agent_type,
                  service_tier: ticket.service_tier,
                  plan_name: updatedDevice.plan_name,
                  is_online: updatedDevice.is_online,
                  last_seen_at: updatedDevice.last_seen_at,
                },
                { onConflict: 'id' }
              )
              .then(() => undefined, () => undefined);
          });
        }
      }
      return next;
    }

    const devicePrefix =
      ticket.os_type === 'Mac'
        ? 'MAC'
        : ticket.os_type === 'Linux'
        ? 'LNX'
        : ticket.os_type === 'Mobile'
        ? 'MOB'
        : 'PC';
    const shortName = ticket.client_name
      .trim()
      .split(/\s+/)[0]
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
    const created: ClientDevice = {
      id: generateUuid(),
      organization_id: ticket.organization_id,
      client_name: ticket.client_name,
      client_email: ticket.client_email,
      device_name: `${devicePrefix}-${shortName || 'CLIENTE'}-${ticket.ticket_code.replace('RS-', '')}`,
      os_type: ticket.os_type,
      rustdesk_id: ticket.rustdesk_id,
      agent_type: ticket.agent_type,
      plan_name: planLabel,
      is_online: true,
      last_seen_at: nowIso,
    };
    const next = [created, ...devices];
    this.saveDevices(next);
    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      if (supabase) {
        void supabase.auth.getSession().then(({ data }) => {
          if (!data.session) return;
          void supabase
            .from('client_devices')
            .upsert(
              {
                id: created.id,
                organization_id: created.organization_id,
                client_name: created.client_name,
                client_email: created.client_email,
                device_name: created.device_name,
                os_type: created.os_type,
                rustdesk_id: created.rustdesk_id,
                agent_type: created.agent_type,
                service_tier: ticket.service_tier,
                plan_name: created.plan_name,
                is_online: created.is_online,
                last_seen_at: created.last_seen_at,
              },
              { onConflict: 'id' }
            )
            .then(() => undefined, () => undefined);
        });
      }
    }
    return next;
  },

  syncSessionForTicket(
    ticket: SupportTicket,
    sessions: RemoteSessionRecord[]
  ): RemoteSessionRecord[] {
    const nowIso = new Date().toISOString();
    const existingIndex = sessions.findIndex(
      (s) => s.ticket_code === ticket.ticket_code
    );

    const persistSessionRemote = (record: RemoteSessionRecord) => {
      if (!isSupabaseConfigured()) return;
      const supabase = getSupabaseClient();
      if (!supabase) return;
      void supabase.auth.getSession().then(({ data }) => {
        if (!data.session) return;
        const payload: Record<string, unknown> = {
          id: record.id,
          organization_id: record.organization_id,
          ticket_id: isValidUuid(ticket.id) ? ticket.id : null,
          ticket_code: record.ticket_code,
          client_name: record.client_name,
          technician_id: isValidUuid(ticket.assigned_to ?? '') ? ticket.assigned_to : null,
          technician_name: record.technician_name,
          rustdesk_id: record.rustdesk_id,
          agent_type: record.agent_type,
          status: record.status,
          started_at: record.started_at,
          ended_at: record.ended_at,
          duration_minutes: record.duration_minutes,
        };
        void (async () => {
          for (let attempt = 0; attempt < 6; attempt += 1) {
            const { error } = await supabase
              .from('remote_sessions')
              .upsert(payload, { onConflict: 'id' });
            if (!error) break;
            const missingCol = extractMissingSchemaColumn(error);
            if (missingCol && missingCol in payload) {
              delete payload[missingCol];
              continue;
            }
            break;
          }
        })();
      });
    };

    if (ticket.status === 'resolved') {
      if (existingIndex < 0) return sessions;
      let resolvedRecord: RemoteSessionRecord | null = null;
      const next = sessions.map((ses, idx) => {
        if (idx !== existingIndex) return ses;
        const startMs = Date.parse(ses.started_at);
        const endMs = Date.parse(nowIso);
        const computedMin =
          !Number.isNaN(startMs) && endMs >= startMs
            ? Math.max(1, Math.round((endMs - startMs) / 60000))
            : ses.duration_minutes;
        resolvedRecord = {
          ...ses,
          status: 'ended' as const,
          ended_at: nowIso,
          duration_minutes: computedMin,
        };
        return resolvedRecord;
      });
      this.saveSessions(next);
      if (resolvedRecord) persistSessionRemote(resolvedRecord);
      return next;
    }

    if (ticket.status === 'in_progress') {
      const techName = ticket.assigned_technician_name ?? 'Carlos Mendoza';
      const rustdeskId = ticket.rustdesk_id ?? '000000000';
      if (existingIndex >= 0) {
        let updatedRecord: RemoteSessionRecord | null = null;
        const next = sessions.map((ses, idx) => {
          if (idx !== existingIndex) return ses;
          updatedRecord = {
            ...ses,
            technician_name: techName,
            rustdesk_id: rustdeskId,
            agent_type: ticket.agent_type,
            status: 'active' as const,
            ended_at: null,
          };
          return updatedRecord;
        });
        this.saveSessions(next);
        if (updatedRecord) persistSessionRemote(updatedRecord);
        return next;
      }

      const created: RemoteSessionRecord = {
        id: generateUuid(),
        organization_id: ticket.organization_id,
        ticket_code: ticket.ticket_code,
        client_name: ticket.client_name,
        technician_name: techName,
        rustdesk_id: rustdeskId,
        agent_type: ticket.agent_type,
        status: 'active',
        started_at: ticket.claimed_at ?? nowIso,
        ended_at: null,
        duration_minutes: 1,
      };
      const next = [created, ...sessions];
      this.saveSessions(next);
      persistSessionRemote(created);
      return next;
    }

    return sessions;
  },

  saveAiAgents(agents: AiAgentConfig[]): void {
    writeLocal(AI_AGENTS_STORAGE_KEY, agents);
    if (!isSupabaseConfigured() || agents.length === 0) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return;
      const nowIso = new Date().toISOString();
      const rows = agents.map((agent) => ({
        id: isValidUuid(agent.id) ? agent.id : generateUuid(),
        organization_id: agent.organization_id,
        agent_key: agent.agent_key,
        agent_name: agent.agent_name,
        role_description: agent.role_description,
        is_enabled: agent.is_enabled,
        governance_rules: agent.governance_rules,
        credits_used: agent.credits_used,
        updated_at: nowIso,
      }));
      void supabase
        .from('ai_agents_config')
        .upsert(rows, { onConflict: 'organization_id,agent_key' })
        .then(() => undefined, () => undefined);
    });
  },

  incrementAiAgentCredits(
    orgId: string | null | undefined,
    agentKey: AiAgentConfig['agent_key'],
    delta = 1
  ): void {
    if (delta <= 0) return;
    const resolvedOrgId =
      orgId && isValidUuid(orgId)
        ? orgId
        : '00000000-0000-4000-8000-000000000001';

    const currentAgents = this.ensureOrganizationAiAgents(
      resolvedOrgId,
      this.loadAiAgents()
    );
    const updatedAgents = currentAgents.map((agent) =>
      agent.organization_id === resolvedOrgId && agent.agent_key === agentKey
        ? { ...agent, credits_used: agent.credits_used + delta }
        : agent
    );
    writeLocal(AI_AGENTS_STORAGE_KEY, updatedAgents);

    const currentOrgs = this.loadOrganizations();
    const updatedOrgs = currentOrgs.map((org) =>
      org.id === resolvedOrgId
        ? { ...org, ai_credits_used: org.ai_credits_used + delta }
        : org
    );
    writeLocal(ORGS_STORAGE_KEY, updatedOrgs);
  },

  ensureOrganizationAiAgents(
    orgId: string,
    existing: AiAgentConfig[]
  ): AiAgentConfig[] {
    if (existing.some((agent) => agent.organization_id === orgId)) {
      return existing;
    }
    const created = createDefaultAiAgentsForOrganization(orgId);
    const next = [...existing, ...created];
    writeLocalSilentIfChanged(AI_AGENTS_STORAGE_KEY, next);
    return next;
  },

  appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'created_at'>): AuditLogEntry[] {
    const current = this.loadAuditLogs();
    const created: AuditLogEntry = {
      ...entry,
      id: generateUuid(),
      created_at: new Date().toISOString(),
    };
    const next: AuditLogEntry[] = [created, ...current];
    writeLocal(AUDIT_STORAGE_KEY, next);
    if (
      isSupabaseConfigured() &&
      created.actor_type !== 'client' &&
      isValidUuid(created.organization_id)
    ) {
      const supabase = getSupabaseClient();
      if (supabase) {
        void supabase.auth.getSession().then(({ data }) => {
          if (!data.session) return;
          void supabase
            .from('audit_logs')
            .insert({
              id: created.id,
              organization_id: created.organization_id,
              actor_type: created.actor_type,
              actor_label: created.actor_label,
              action: created.action,
              target_ref: created.target_ref,
              created_at: created.created_at,
            })
            .then(() => undefined, () => undefined);
        });
      }
    }
    return next;
  },

  async syncFromSupabaseIfConfigured(options?: {
    ticketCode?: string;
    ticketId?: string;
    scope?: RealtimeSyncScope;
    includeAdminTables?: boolean;
    pagination?: {
      ticketsLimit?: number;
      ticketsOffset?: number;
      messagesLimit?: number;
      auditLogsLimit?: number;
      sessionsLimit?: number;
      devicesLimit?: number;
    };
  }): Promise<
    AdapterResult<{
      tickets?: SupportTicket[];
      messages?: TicketMessage[];
      organizations?: Organization[];
      members?: OrganizationMember[];
      devices?: ClientDevice[];
      sessions?: RemoteSessionRecord[];
      aiAgents?: AiAgentConfig[];
      auditLogs?: AuditLogEntry[];
    }>
  > {
    if (!isSupabaseConfigured()) {
      return { ok: true, data: {} };
    }

    try {
      const staffClient = getSupabaseClient();
      const sessionRes = staffClient ? await staffClient.auth.getSession() : null;
      const hasTechSession = Boolean(sessionRes?.data?.session);

      let client = staffClient;
      let hasOperatorSession = hasTechSession;
      if (options?.ticketCode) {
        const token = getRoomToken(options.ticketCode);
        if (token) {
          client = getRoomScopedSupabaseClient(options.ticketCode, token);
          hasOperatorSession = false;
        }
      }

      if (!client || (!hasOperatorSession && !options?.ticketCode)) {
        return { ok: true, data: {} };
      }

      let useHumanReviewCols = cachedHumanReviewCols === true;
      if (hasOperatorSession && cachedHumanReviewCols === null && typeof fetch === 'function') {
        try {
          const schemaRes = await fetch('/api/schema-status');
          if (schemaRes.ok) {
            const schemaJson = (await schemaRes.json()) as { humanReviewColumns?: boolean };
            useHumanReviewCols = schemaJson.humanReviewColumns === true;
            cachedHumanReviewCols = useHumanReviewCols;
          }
        } catch {
          useHumanReviewCols = false;
        }
      }

      const baseTicketCols =
        'id,ticket_code,organization_id,organization_name,category,os_type,service_tier,billing_mode,priority,problem_description,ai_diagnosis_summary,ai_diagnosis,client_name,client_email,client_birth_date,is_adult_verified,terms_accepted_at,terms_version,marketing_opt_in,subscription_status,anonymized_at,rustdesk_id,agent_type,agent_downloaded,consent_accepted,consent_accepted_at,client_nda_version,client_nda_accepted_at,payment_status,payment_reference,paid_at,status,assigned_to,assigned_technician_id,assigned_technician_name,assigned_technician_specialty,resolution_notes,claimed_at,resolved_at,created_at,stripe_subscription_id,client_rating,client_feedback,client_confirmed_at,dispute_reason,disputed_at';
      const extendedContingencyCols =
        'price_adjustment_proposal,hardware_diagnosis_report,paused_at,reconnect_expires_at,pause_reason,disconnected_at,reconnection_deadline_at,recovery_email_sent_at,recovery_token,reconnection_attempts,diagnostic_snapshot';
      const selectedTicketCols: string = useHumanReviewCols
        ? `${baseTicketCols},human_reviewed_at,human_reviewed_by,${extendedContingencyCols}`
        : `${baseTicketCols},${extendedContingencyCols}`;

      const syncScope: RealtimeSyncScope = options?.scope ?? 'full';
      const nowMs = Date.now();
      const allowAdminTables =
        hasOperatorSession && options?.includeAdminTables !== false;
      const fetchTickets = syncScope === 'full' || syncScope === 'tickets';
      const fetchMessages = syncScope === 'full' || syncScope === 'messages';
      const forceProfiles = syncScope === 'profiles';
      const forceAiAgents = syncScope === 'ai_agents';
      const fetchOrgs =
        allowAdminTables &&
        syncScope === 'full' &&
        nowMs - staticTableLastFetchMs.organizations >= STATIC_CACHE_TTL_MS;
      const fetchProfiles =
        allowAdminTables &&
        (forceProfiles ||
          (syncScope === 'full' &&
            nowMs - staticTableLastFetchMs.profiles >= STATIC_CACHE_TTL_MS));
      const fetchAiAgents =
        allowAdminTables &&
        (forceAiAgents ||
          (syncScope === 'full' &&
            nowMs - staticTableLastFetchMs.ai_agents >= STATIC_CACHE_TTL_MS));
      const fetchHeavyOpsTables = allowAdminTables && syncScope === 'full';

      const ticketsLimit = Math.max(1, Math.min(100, options?.pagination?.ticketsLimit ?? 50));
      const ticketsOffset = Math.max(0, options?.pagination?.ticketsOffset ?? 0);
      const messagesLimit = Math.max(1, Math.min(200, options?.pagination?.messagesLimit ?? 100));
      const auditLogsLimit = Math.max(1, Math.min(100, options?.pagination?.auditLogsLimit ?? 50));
      const sessionsLimit = Math.max(1, Math.min(100, options?.pagination?.sessionsLimit ?? 50));
      const devicesLimit = Math.max(1, Math.min(100, options?.pagination?.devicesLimit ?? 50));

      const cleanScopedTicketCode =
        !hasOperatorSession && options?.ticketCode
          ? options.ticketCode.trim().toUpperCase()
          : null;

      const ticketsSelectQuery = !fetchTickets
        ? Promise.resolve({ data: null, error: null })
        : cleanScopedTicketCode
          ? client
              .from('tickets')
              .select(selectedTicketCols)
              .eq('ticket_code', cleanScopedTicketCode)
              .limit(1)
          : client
              .from('tickets')
              .select(selectedTicketCols)
              .order('created_at', { ascending: false })
              .order('ticket_code', { ascending: false })
              .range(ticketsOffset, ticketsOffset + ticketsLimit - 1);

      const messagesSelectQuery = !fetchMessages
        ? Promise.resolve({ data: null, error: null })
        : !hasOperatorSession && options?.ticketId && isValidUuid(options.ticketId)
          ? client
              .from('ticket_messages')
              .select(TICKET_MESSAGE_COLS)
              .eq('ticket_id', options.ticketId)
              .order('created_at', { ascending: true })
              .limit(messagesLimit)
          : client
              .from('ticket_messages')
              .select(TICKET_MESSAGE_COLS)
              .order('created_at', { ascending: true })
              .limit(messagesLimit);

      const shouldCallUnassignedPoolRpc =
        hasOperatorSession &&
        fetchTickets &&
        unassignedPoolRpcAvailable !== false;

      const [
        initialTicketsQuery,
        unassignedPoolQuery,
        messagesQuery,
        orgsQuery,
        membersQuery,
        techProfilesQuery,
        devicesQuery,
        sessionsQuery,
        aiAgentsQuery,
        auditLogsQuery,
      ] = await Promise.all([
        ticketsSelectQuery,
        shouldCallUnassignedPoolRpc
          ? client.rpc('get_unassigned_ticket_pool')
          : Promise.resolve({ data: null, error: null }),
        messagesSelectQuery,
        fetchOrgs
          ? client
              .from('organizations')
              .select(ORGANIZATION_COLS)
              .order('created_at', { ascending: true })
              .limit(50)
          : Promise.resolve({ data: null, error: null }),
        fetchProfiles
          ? client
              .from('organization_members')
              .select(ORG_MEMBER_COLS)
              .order('created_at', { ascending: true })
              .limit(100)
          : Promise.resolve({ data: null, error: null }),
        fetchProfiles
          ? client
              .from('technician_profiles')
              .select(TECH_PROFILE_COLS)
              .limit(100)
          : Promise.resolve({ data: null, error: null }),
        fetchHeavyOpsTables
          ? client
              .from('client_devices')
              .select(CLIENT_DEVICE_COLS)
              .order('last_seen_at', { ascending: false })
              .limit(devicesLimit)
          : Promise.resolve({ data: null, error: null }),
        fetchHeavyOpsTables
          ? client
              .from('remote_sessions')
              .select(REMOTE_SESSION_COLS)
              .order('started_at', { ascending: false })
              .limit(sessionsLimit)
          : Promise.resolve({ data: null, error: null }),
        fetchAiAgents
          ? client
              .from('ai_agents_config')
              .select(AI_AGENT_COLS)
              .order('agent_key', { ascending: true })
              .limit(20)
          : Promise.resolve({ data: null, error: null }),
        fetchHeavyOpsTables
          ? client
              .from('audit_logs')
              .select(AUDIT_LOG_COLS)
              .order('created_at', { ascending: false })
              .limit(auditLogsLimit)
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (shouldCallUnassignedPoolRpc) {
        if (isMissingRpcError(unassignedPoolQuery.error as { code?: string; message?: string; status?: number } | null)) {
          unassignedPoolRpcAvailable = false;
        } else if (!unassignedPoolQuery.error) {
          unassignedPoolRpcAvailable = true;
        }
      }
      if (fetchOrgs && !orgsQuery.error) staticTableLastFetchMs.organizations = nowMs;
      if (fetchProfiles && !membersQuery.error && !techProfilesQuery.error) {
        staticTableLastFetchMs.profiles = nowMs;
      }
      if (fetchAiAgents && !aiAgentsQuery.error) {
        staticTableLastFetchMs.ai_agents = nowMs;
      }

      type TicketQueryResult = {
        data: Record<string, unknown>[] | null;
        error: { message?: string; code?: string } | null;
      };
      let ticketsQuery = initialTicketsQuery as unknown as TicketQueryResult;
      const missingTicketCol = ticketsQuery.error
        ? extractMissingSchemaColumn(ticketsQuery.error)
        : null;
      if (
        ticketsQuery.error &&
        (missingTicketCol?.startsWith('human_reviewed_') ||
          missingTicketCol === 'price_adjustment_proposal' ||
          missingTicketCol === 'hardware_diagnosis_report' ||
          missingTicketCol === 'paused_at' ||
          missingTicketCol === 'reconnect_expires_at' ||
          missingTicketCol === 'pause_reason' ||
          missingTicketCol === 'disconnected_at' ||
          missingTicketCol === 'reconnection_deadline_at' ||
          missingTicketCol === 'recovery_email_sent_at' ||
          missingTicketCol === 'recovery_token' ||
          missingTicketCol === 'reconnection_attempts' ||
          missingTicketCol === 'diagnostic_snapshot')
      ) {
        const retryTicketsQuery = await client
          .from('tickets')
          .select(baseTicketCols)
          .order('created_at', { ascending: false })
          .order('ticket_code', { ascending: false });
        ticketsQuery = retryTicketsQuery as unknown as TicketQueryResult;
      }

      if (ticketsQuery.error) {
        return {
          ok: false,
          data: {},
          error: `Error al leer tickets desde Supabase: ${ticketsQuery.error.message}`,
        };
      }
      if (messagesQuery.error) {
        return {
          ok: false,
          data: {},
          error: `Error al leer mensajes desde Supabase: ${messagesQuery.error.message}`,
        };
      }

      const remoteOrgs =
        !orgsQuery.error && Array.isArray(orgsQuery.data) && orgsQuery.data.length > 0
          ? (orgsQuery.data as Organization[])
          : undefined;

      const orgLookup = new Map<string, string>();
      for (const org of this.loadOrganizations()) {
        orgLookup.set(org.id, org.name);
      }
      if (remoteOrgs) {
        for (const org of remoteOrgs) {
          orgLookup.set(org.id, org.name);
        }
        writeLocalSilentIfChanged(ORGS_STORAGE_KEY, remoteOrgs);
      }

      const techProfilesByUserId = new Map<
        string,
        {
          specialties?: TechnicianSpecialty[];
          availability_status?: TechnicianAvailability;
          accepting_requests?: boolean;
          rating?: number;
        }
      >();
      if (!techProfilesQuery.error && Array.isArray(techProfilesQuery.data)) {
        for (const tp of techProfilesQuery.data as Array<{
          user_id: string;
          specialties?: TechnicianSpecialty[];
          availability_status?: TechnicianAvailability;
          accepting_requests?: boolean;
          rating?: number;
        }>) {
          techProfilesByUserId.set(tp.user_id, tp);
        }
      }

      let remoteMembers: OrganizationMember[] | undefined;
      if (
        !membersQuery.error &&
        Array.isArray(membersQuery.data) &&
        membersQuery.data.length > 0
      ) {
        const localMemberMap = new Map(
          this.loadMembers().map((m) => [m.email.toLowerCase(), m])
        );
        remoteMembers = (
          membersQuery.data as Array<{
            id: string;
            organization_id: string;
            user_id: string | null;
            full_name: string;
            email: string;
            member_type: MemberTierType;
            role: 'owner' | 'admin' | 'technician';
            agreed_ticket_rate_usd: number;
            status: 'active' | 'invited' | 'suspended';
          }>
        ).map((row) => {
          const tp = row.user_id ? techProfilesByUserId.get(row.user_id) : undefined;
          const localMatch = localMemberMap.get(row.email.toLowerCase());
          return {
            id: row.id,
            organization_id: row.organization_id,
            user_id: row.user_id,
            full_name: row.full_name,
            email: row.email,
            member_type: row.member_type,
            role: row.role,
            agreed_ticket_rate_usd: Number(row.agreed_ticket_rate_usd ?? 0),
            status: row.status,
            specialties: tp?.specialties ?? localMatch?.specialties ?? ['Windows & BSOD', 'Redes & VPN'],
            availability_status:
              tp?.availability_status ?? localMatch?.availability_status ?? 'available',
            accepting_requests:
              tp?.accepting_requests ?? localMatch?.accepting_requests ?? true,
            rating: Number(tp?.rating ?? localMatch?.rating ?? 5.0),
            resolved_count: localMatch?.resolved_count ?? 0,
          };
        });
        writeLocalSilentIfChanged(MEMBERS_STORAGE_KEY, remoteMembers);
      }

      const rawTickets = ticketsQuery.data ?? undefined;
      const memberTrustByUserId = new Map<
        string,
        { verified: boolean; sessionsCount: number | null; rating: number | null }
      >();
      const resolvedByTechId = new Map<string, number>();
      for (const row of rawTickets ?? []) {
        if (row.status === 'resolved') {
          const techKey =
            (typeof row.assigned_technician_id === 'string' && row.assigned_technician_id) ||
            (typeof row.assigned_to === 'string' && row.assigned_to) ||
            '';
          if (techKey) {
            resolvedByTechId.set(techKey, (resolvedByTechId.get(techKey) ?? 0) + 1);
          }
        }
      }
      for (const member of remoteMembers ?? this.loadMembers()) {
        const lookupKey = member.user_id || member.id;
        const sessionsCount =
          typeof member.resolved_count === 'number' && member.resolved_count > 0
            ? member.resolved_count
            : resolvedByTechId.get(lookupKey) ?? null;
        const rating =
          typeof member.rating === 'number' && member.rating > 0 ? member.rating : null;
        memberTrustByUserId.set(lookupKey, {
          verified: member.status === 'active',
          sessionsCount,
          rating,
        });
      }

      const hydratedRemoteTickets: SupportTicket[] =
        rawTickets?.map((t) => {
          const techKey =
            (typeof t.assigned_technician_id === 'string' && t.assigned_technician_id) ||
            (typeof t.assigned_to === 'string' && t.assigned_to) ||
            '';
          const trust = techKey ? memberTrustByUserId.get(techKey) : undefined;
          return {
            ...(t as unknown as Omit<SupportTicket, 'client_session_token'>),
            client_session_token: '',
            organization_name:
              (typeof t.organization_name === 'string' && t.organization_name.trim()) ||
              (typeof t.organization_id === 'string' ? orgLookup.get(t.organization_id) : undefined) ||
              'Mi organización',
            ...(trust
              ? {
                  assigned_technician_verified: trust.verified,
                  assigned_technician_sessions_count: trust.sessionsCount,
                  assigned_technician_rating: trust.rating,
                }
              : {}),
          };
        }) ?? [];

      const fallbackIds = getLocalFallbackTicketIds();
      const localTickets = this.loadTickets();
      const remotePoolRows: UnassignedPoolTicket[] =
        !unassignedPoolQuery.error && Array.isArray(unassignedPoolQuery.data)
          ? (unassignedPoolQuery.data as UnassignedPoolTicket[])
          : [];
      const hydratedPoolTickets = remotePoolRows.map((poolRow) =>
        hydrateRedactedPoolTicket({
          ...poolRow,
          organization_name:
            poolRow.organization_name ||
            orgLookup.get(poolRow.organization_id) ||
            'Remote Support 365 HQ',
        })
      );

      const remoteIds = new Set<string>([
        ...hydratedRemoteTickets.map((t) => t.id),
        ...hydratedPoolTickets.map((t) => t.id),
      ]);
      const preservedFallbackTickets = localTickets.filter(
        (t) =>
          !remoteIds.has(t.id) &&
          (fallbackIds.has(t.id) ||
            (options?.ticketCode &&
              t.ticket_code.toUpperCase() === options.ticketCode.toUpperCase()))
      );
      const mergedById = new Map<string, SupportTicket>();
      for (const fallbackTicket of preservedFallbackTickets) {
        mergedById.set(fallbackTicket.id, fallbackTicket);
      }
      for (const poolTicket of hydratedPoolTickets) {
        mergedById.set(poolTicket.id, poolTicket);
      }
      for (const remoteTicket of hydratedRemoteTickets) {
        mergedById.set(remoteTicket.id, remoteTicket);
      }
      const hydratedTickets: SupportTicket[] | undefined = !fetchTickets
        ? undefined
        : Array.isArray(rawTickets)
          ? sortTicketsDeterministically(Array.from(mergedById.values()))
          : mergedById.size > 0
            ? sortTicketsDeterministically(Array.from(mergedById.values()))
            : undefined;

      if (hydratedTickets !== undefined) {
        writeLocalSilentIfChanged(
          TICKETS_STORAGE_KEY,
          stripSessionTokensForLocalStorage(hydratedTickets)
        );
      }

      const remoteDevices =
        !devicesQuery.error && Array.isArray(devicesQuery.data)
          ? (devicesQuery.data as ClientDevice[])
          : undefined;
      if (remoteDevices !== undefined) {
        writeLocalSilentIfChanged(DEVICES_STORAGE_KEY, remoteDevices);
      }

      const ticketById = new Map<string, SupportTicket>(
        (hydratedTickets ?? []).map((t) => [t.id, t])
      );
      const remoteSessions =
        !sessionsQuery.error && Array.isArray(sessionsQuery.data)
          ? (
              sessionsQuery.data as Array<
                Partial<RemoteSessionRecord> & {
                  id: string;
                  organization_id?: string | null;
                  ticket_id?: string | null;
                  rustdesk_id: string;
                  agent_type?: 'temporary' | 'installed';
                  status?: 'active' | 'ended';
                  started_at: string;
                  ended_at?: string | null;
                  duration_minutes?: number | null;
                }
              >
            ).map((row) => {
              const linkedTicket = row.ticket_id ? ticketById.get(row.ticket_id) : undefined;
              return {
                id: row.id,
                organization_id:
                  row.organization_id ??
                  linkedTicket?.organization_id ??
                  '00000000-0000-4000-8000-000000000001',
                ticket_code: row.ticket_code ?? linkedTicket?.ticket_code ?? 'RS-SESION',
                client_name: row.client_name ?? linkedTicket?.client_name ?? 'Cliente',
                technician_name:
                  row.technician_name ??
                  linkedTicket?.assigned_technician_name ??
                  'Técnico asignado',
                rustdesk_id: row.rustdesk_id,
                agent_type: row.agent_type ?? 'temporary',
                status: row.status ?? 'ended',
                started_at: row.started_at,
                ended_at: row.ended_at ?? null,
                duration_minutes: Number(row.duration_minutes ?? 1),
              } satisfies RemoteSessionRecord;
            })
          : undefined;
      if (remoteSessions) {
        writeLocalSilentIfChanged(SESSIONS_STORAGE_KEY, remoteSessions);
      }

      const remoteAiAgents =
        !aiAgentsQuery.error &&
        Array.isArray(aiAgentsQuery.data) &&
        aiAgentsQuery.data.length > 0
          ? (aiAgentsQuery.data as AiAgentConfig[]).map((agent) => ({
              ...agent,
              governance_rules: Array.isArray(agent.governance_rules)
                ? agent.governance_rules
                : [],
              credits_used: Number(agent.credits_used ?? 0),
            }))
          : undefined;
      if (remoteAiAgents) {
        writeLocalSilentIfChanged(AI_AGENTS_STORAGE_KEY, remoteAiAgents);
      }

      const remoteAuditLogs =
        !auditLogsQuery.error && Array.isArray(auditLogsQuery.data)
          ? (auditLogsQuery.data as AuditLogEntry[])
          : undefined;
      if (remoteAuditLogs) {
        writeLocalSilentIfChanged(AUDIT_STORAGE_KEY, remoteAuditLogs);
      }

      return {
        ok: true,
        data: {
          tickets: hydratedTickets,
          messages: (messagesQuery.data as TicketMessage[] | null) ?? undefined,
          organizations: remoteOrgs,
          members: remoteMembers,
          devices: remoteDevices,
          sessions: remoteSessions,
          aiAgents: remoteAiAgents,
          auditLogs: remoteAuditLogs,
        },
      };
    } catch (error) {
      return {
        ok: false,
        data: {},
        error: formatSupabaseError(error),
      };
    }
  },

  async persistTicket(
    ticket: SupportTicket,
    existing: SupportTicket[],
    options?: { operatorCreated?: boolean }
  ): Promise<AdapterResult<SupportTicket[]>> {
    const provisionalTicketId = ticket.id;
    const provisionalTicketCode = ticket.ticket_code;
    saveRoomToken(ticket.ticket_code, ticket.client_session_token);
    let next = sortTicketsDeterministically([
      ticket,
      ...existing.filter((item) => item.id !== ticket.id),
    ]);
    let fallbackWarning: string | undefined;

    if (
      typeof window !== 'undefined' &&
      typeof fetch === 'function' &&
      (isSupabaseConfigured() || !options?.operatorCreated)
    ) {
      try {
        const isOperatorCreated = Boolean(options?.operatorCreated);
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (isOperatorCreated) {
          const supabase = getSupabaseClient();
          const sessionRes = supabase ? await supabase.auth.getSession() : null;
          const accessToken = sessionRes?.data.session?.access_token;
          if (accessToken) {
            headers.Authorization = `Bearer ${accessToken}`;
          }
        }
        const endpoint = isOperatorCreated ? '/api/operator/tickets' : '/api/tickets';
        const response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            organizationId: ticket.organization_id,
            clientName: ticket.client_name,
            clientEmail: ticket.client_email,
            birthDate: ticket.client_birth_date,
            termsAccepted: Boolean(ticket.terms_accepted_at),
            marketingOptIn: ticket.marketing_opt_in,
            category: ticket.category,
            osType: ticket.os_type,
            serviceTier: ticket.service_tier,
            billingMode: ticket.billing_mode,
            description: ticket.problem_description,
            aiDiagnosis: ticket.ai_diagnosis,
            aiSummary: ticket.ai_diagnosis_summary,
          }),
        });
        const payload = (await response.json().catch(() => null)) as {
          success?: boolean;
          error?: string;
          ticket?: SupportTicket;
        } | null;
        if (!response.ok || !payload?.success || !payload.ticket) {
          removeRoomToken(provisionalTicketCode);
          return {
            ok: false,
            data: existing,
            error: payload?.error ?? 'No se pudo emitir el ticket de forma segura.',
          };
        }
        Object.assign(ticket, payload.ticket);
        removeRoomToken(provisionalTicketCode);
        next = sortTicketsDeterministically([
          ticket,
          ...existing.filter(
            (item) => item.id !== provisionalTicketId && item.id !== ticket.id
          ),
        ]);
        saveRoomToken(ticket.ticket_code, ticket.client_session_token);
      } catch {
        removeRoomToken(provisionalTicketCode);
        return {
          ok: false,
          data: existing,
          error: 'No se pudo conectar con el registro seguro. Intenta nuevamente.',
        };
      }
    }

    try {
      const saved = this.saveTickets(next);
      if (ticket.terms_accepted_at) {
        this.appendAuditLog({
          organization_id: ticket.organization_id,
          actor_type: 'client',
          actor_label: ticket.client_name,
          action: `Verificó +18 años y aceptó Términos ${ticket.terms_version ?? 'v1.0-2026'} (marketing=${ticket.marketing_opt_in ? 'sí' : 'no'})`,
          target_ref: ticket.ticket_code,
        });
      }
      this.appendAuditLog({
        organization_id: ticket.organization_id,
        actor_type: 'ai_agent',
        actor_label: 'AI Receptionist',
        action: `Emitió ticket con pre-diagnóstico (${ticket.os_type} · ${ticket.service_tier})`,
        target_ref: ticket.ticket_code,
      });
      return {
        ok: true,
        data: saved,
        ...(fallbackWarning ? { warning: fallbackWarning } : {}),
      };
    } catch (error) {
      console.warn(
        '[supportAdapter persistTicket] No se pudo escribir en localStorage; devolviendo estado en memoria:',
        error
      );
      return {
        ok: true,
        data: next,
        warning:
          fallbackWarning ??
          'El ticket se generó en sesión actual (almacenamiento local restringido).',
      };
    }
  },

  async claimTicketAtomically(
    ticketId: string,
    techId: string,
    techName: string,
    techSpecialty: string,
    existing: SupportTicket[]
  ): Promise<AdapterResult<SupportTicket[]>> {
    const currentLocal = isSupabaseConfigured() ? existing : this.loadTickets();
    const target = currentLocal.find((t) => t.id === ticketId);

    if (!target) {
      return { ok: false, data: currentLocal, error: 'Ticket no encontrado.' };
    }

    if (!canClaimTicket(target)) {
      return {
        ok: false,
        data: currentLocal,
        error: `El ticket ${target.ticket_code} ya fue asignado a ${
          target.assigned_technician_name ?? 'otro especialista'
        } y está reservado en curso.`,
      };
    }

    const techMember = this.loadMembers().find(
      (m) => m.user_id === techId || m.id === techId
    );
    if (techMember) {
      const compatibility = matchTechnicianForTicket(target, techMember);
      if (!compatibility.compatible) {
        return {
          ok: false,
          data: currentLocal,
          error: `Especialidad incompatible con ${target.os_type}: ${compatibility.reason}`,
        };
      }
    }

    if (!isValidUuid(ticketId) || !isValidUuid(techId)) {
      return {
        ok: false,
        data: currentLocal,
        error: 'Identificador UUID inválido para el ticket o el técnico.',
      };
    }

    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      if (!supabase) {
        return { ok: false, data: existing, error: 'Cliente Supabase no inicializado.' };
      }
      try {
        const { data, error } = await supabase.rpc('claim_ticket_atomically', {
          p_ticket_id: ticketId,
          p_tech_id: techId,
        });
        if (error) {
          return {
            ok: false,
            data: existing,
            error: `Fallo al asignar el ticket: ${error.message}`,
          };
        }
        const payload = data as { claimed?: boolean; reason?: string; ticket?: SupportTicket } | null;
        if (!payload?.claimed) {
          return {
            ok: false,
            data: existing,
            error: payload?.reason ?? 'Ticket ya asignado a otro especialista.',
          };
        }
      } catch (err) {
        return { ok: false, data: existing, error: formatSupabaseError(err) };
      }
    }

    const nowIso = new Date().toISOString();
    const next = sortTicketsDeterministically(
      currentLocal.map((ticket) => {
        if (ticket.id !== ticketId) return ticket;
        const nextStatus: TicketStatus =
          ticket.status === 'resolved' ? 'resolved' : 'in_progress';
        return {
          ...ticket,
          assigned_to: techId,
          assigned_technician_id: techId,
          assigned_technician_name: techName,
          assigned_technician_specialty: techSpecialty,
          assigned_technician_verified: techMember ? techMember.status === 'active' : true,
          assigned_technician_sessions_count:
            typeof techMember?.resolved_count === 'number' ? techMember.resolved_count : null,
          assigned_technician_rating:
            typeof techMember?.rating === 'number' ? techMember.rating : null,
          status: nextStatus,
          claimed_at: nowIso,
        };
      })
    );

    const saved = this.saveTickets(next);
    this.appendAuditLog({
      organization_id: target.organization_id,
      actor_type: 'technician',
      actor_label: techName,
      action: 'Aceptó y reservó la solicitud en la cola',
      target_ref: target.ticket_code,
    });

    return { ok: true, data: saved };
  },

  async updateTicket(
    ticketId: string,
    patch: Partial<
      Pick<
        SupportTicket,
        | 'rustdesk_id'
        | 'agent_type'
        | 'consent_accepted'
        | 'consent_accepted_at'
        | 'payment_status'
        | 'payment_gateway'
        | 'payment_authorization_id'
        | 'payment_reference'
        | 'paid_at'
        | 'auto_capture_at'
        | 'client_confirmed_at'
        | 'client_rating'
        | 'client_feedback'
        | 'resolution_outcome'
        | 'status'
        | 'assigned_to'
        | 'assigned_technician_id'
        | 'assigned_technician_name'
        | 'assigned_technician_specialty'
        | 'resolution_notes'
        | 'human_reviewed_at'
        | 'human_reviewed_by'
        | 'agent_downloaded'
        | 'claimed_at'
        | 'resolved_at'
        | 'client_name'
        | 'client_email'
        | 'client_birth_date'
        | 'marketing_opt_in'
        | 'subscription_status'
        | 'anonymized_at'
        | 'service_tier'
        | 'price_adjustment_proposal'
        | 'hardware_diagnosis_report'
        | 'paused_at'
        | 'reconnect_expires_at'
        | 'pause_reason'
        | 'disconnected_at'
        | 'reconnection_deadline_at'
        | 'recovery_email_sent_at'
        | 'recovery_token'
        | 'reconnection_attempts'
        | 'diagnostic_snapshot'
      >
    >,
    existing: SupportTicket[],
    scope?: { ticketCode?: string; sessionToken?: string }
  ): Promise<AdapterResult<SupportTicket[]>> {
    const isLocalFallback = getLocalFallbackTicketIds().has(ticketId);
    const safePatch = isSupabaseConfigured() && !isLocalFallback
      ? Object.fromEntries(Object.entries(patch).filter(([key]) => key !== 'payment_status')) as typeof patch
      : patch;
    const next = sortTicketsDeterministically(
      existing.map((ticket) =>
        ticket.id === ticketId ? { ...ticket, ...safePatch } : ticket
      )
    );

    if (isSupabaseConfigured() && !isLocalFallback) {
      try {
        const staffClient = getSupabaseClient();
        const sessionRes = staffClient ? await staffClient.auth.getSession() : null;
        const hasTechSession = Boolean(sessionRes?.data?.session);

        const targetTicket = existing.find((t) => t.id === ticketId);
        const ticketCode = scope?.ticketCode ?? targetTicket?.ticket_code;
        const token =
          scope?.sessionToken ??
          (ticketCode ? getRoomToken(ticketCode) : null) ??
          targetTicket?.client_session_token;

        let isStaffForTicket = false;
        const operatorId = sessionRes?.data.session?.user.id;
        if (hasTechSession && operatorId && targetTicket?.organization_id && staffClient) {
          const [memberResult, profileResult] = await Promise.all([
            staffClient
              .from('organization_members')
              .select('id')
              .eq('organization_id', targetTicket.organization_id)
              .eq('user_id', operatorId)
              .eq('status', 'active')
              .limit(1),
            staffClient.from('profiles').select('role').eq('id', operatorId).maybeSingle(),
          ]);
          isStaffForTicket = Boolean(
            (!memberResult.error && memberResult.data?.length) ||
            (!profileResult.error && profileResult.data?.role === 'admin')
          );
        }

        const client = ticketCode && token
          ? getRoomScopedSupabaseClient(ticketCode, token)
          : staffClient;

        if (!client) {
          return {
            ok: false,
            data: existing,
            error: 'No hay cliente autorizado de Supabase para actualizar el ticket.',
          };
        }

        const dbPatch: Record<string, unknown> = {};
        if ('rustdesk_id' in patch) dbPatch.rustdesk_id = patch.rustdesk_id;
        if ('agent_type' in patch) dbPatch.agent_type = patch.agent_type;
        if ('consent_accepted' in patch) dbPatch.consent_accepted = patch.consent_accepted;
        if ('consent_accepted_at' in patch)
          dbPatch.consent_accepted_at = patch.consent_accepted_at;
        // payment_status is server-owned and never accepted from a browser update.
        if ('status' in patch) dbPatch.status = patch.status;
        if ('assigned_to' in patch) dbPatch.assigned_to = patch.assigned_to;
        if ('assigned_technician_id' in patch)
          dbPatch.assigned_technician_id = patch.assigned_technician_id;
        if ('assigned_technician_name' in patch)
          dbPatch.assigned_technician_name = patch.assigned_technician_name;
        if ('assigned_technician_specialty' in patch)
          dbPatch.assigned_technician_specialty = patch.assigned_technician_specialty;
        if ('resolution_notes' in patch) dbPatch.resolution_notes = patch.resolution_notes;
        if ('human_reviewed_at' in patch) dbPatch.human_reviewed_at = patch.human_reviewed_at;
        if ('human_reviewed_by' in patch) dbPatch.human_reviewed_by = patch.human_reviewed_by;
        if ('agent_downloaded' in patch) dbPatch.agent_downloaded = patch.agent_downloaded;
        if ('claimed_at' in patch) dbPatch.claimed_at = patch.claimed_at;
        if ('resolved_at' in patch) dbPatch.resolved_at = patch.resolved_at;
        if ('client_name' in patch) dbPatch.client_name = patch.client_name;
        if ('client_email' in patch) dbPatch.client_email = patch.client_email;
        if ('client_birth_date' in patch) dbPatch.client_birth_date = patch.client_birth_date;
        if ('marketing_opt_in' in patch) dbPatch.marketing_opt_in = patch.marketing_opt_in;
        if ('subscription_status' in patch)
          dbPatch.subscription_status = patch.subscription_status;
        if ('anonymized_at' in patch) dbPatch.anonymized_at = patch.anonymized_at;
        if ('auto_capture_at' in patch) dbPatch.auto_capture_at = patch.auto_capture_at;
        if ('client_confirmed_at' in patch)
          dbPatch.client_confirmed_at = patch.client_confirmed_at;
        if ('client_rating' in patch) dbPatch.client_rating = patch.client_rating;
        if ('client_feedback' in patch) dbPatch.client_feedback = patch.client_feedback;
        if ('resolution_outcome' in patch)
          dbPatch.resolution_outcome = patch.resolution_outcome;
        if ('service_tier' in patch) dbPatch.service_tier = patch.service_tier;
        if ('price_adjustment_proposal' in patch)
          dbPatch.price_adjustment_proposal = patch.price_adjustment_proposal;
        if ('hardware_diagnosis_report' in patch)
          dbPatch.hardware_diagnosis_report = patch.hardware_diagnosis_report;
        if ('paused_at' in patch) dbPatch.paused_at = patch.paused_at;
        if ('reconnect_expires_at' in patch)
          dbPatch.reconnect_expires_at = patch.reconnect_expires_at;
        if ('pause_reason' in patch) dbPatch.pause_reason = patch.pause_reason;
        if ('disconnected_at' in patch) dbPatch.disconnected_at = patch.disconnected_at;
        if ('reconnection_deadline_at' in patch)
          dbPatch.reconnection_deadline_at = patch.reconnection_deadline_at;
        if ('recovery_email_sent_at' in patch)
          dbPatch.recovery_email_sent_at = patch.recovery_email_sent_at;
        if ('recovery_token' in patch) dbPatch.recovery_token = patch.recovery_token;
        if ('reconnection_attempts' in patch)
          dbPatch.reconnection_attempts = patch.reconnection_attempts;
        if ('diagnostic_snapshot' in patch)
          dbPatch.diagnostic_snapshot = patch.diagnostic_snapshot;

        let updateError: unknown = null;
        if ('human_reviewed_at' in dbPatch && isStaffForTicket && staffClient) {
          await staffClient.rpc('mark_ticket_human_reviewed', {
            p_ticket_id: ticketId,
          }).then(() => undefined, () => undefined);
          delete dbPatch.human_reviewed_at;
          delete dbPatch.human_reviewed_by;
        }

        if ('status' in dbPatch) {
          if (!isStaffForTicket || !staffClient) {
            return {
              ok: false,
              data: existing,
              error: 'Solo un técnico asignado o administrador puede cambiar el estado del ticket.',
            };
          }
          const { data, error } = await staffClient.rpc('update_ticket_as_staff', {
            p_ticket_id: ticketId,
            p_status: dbPatch.status,
            p_resolution_notes: typeof dbPatch.resolution_notes === 'string'
              ? dbPatch.resolution_notes
              : null,
            p_resolved_at: typeof dbPatch.resolved_at === 'string'
              ? dbPatch.resolved_at
              : null,
          });
          if (error || data !== true) {
            return {
              ok: false,
              data: existing,
              error: error
                ? `Fallo al guardar el estado del ticket: ${formatSupabaseError(error)}`
                : 'El servidor rechazó el cambio de estado por permisos, pago o transición inválida.',
            };
          }
          delete dbPatch.status;
          delete dbPatch.resolution_notes;
          delete dbPatch.resolved_at;
          delete dbPatch.human_reviewed_at;
          delete dbPatch.human_reviewed_by;
        }

        const isAuthenticatedDirectClient =
          hasTechSession && (!ticketCode || !token || client === staffClient);

        if (isAuthenticatedDirectClient && staffClient && Object.keys(dbPatch).length > 0) {
          const isAnonymizeOp =
            'anonymized_at' in dbPatch && Boolean(dbPatch.anonymized_at);
          const { data: rpcOk, error: rpcError } = await staffClient.rpc(
            'update_own_ticket_as_authenticated',
            {
              p_ticket_id: ticketId,
              p_rustdesk_id:
                typeof dbPatch.rustdesk_id === 'string' ? dbPatch.rustdesk_id : null,
              p_agent_type:
                typeof dbPatch.agent_type === 'string' ? dbPatch.agent_type : null,
              p_consent_accepted:
                typeof dbPatch.consent_accepted === 'boolean'
                  ? dbPatch.consent_accepted
                  : null,
              p_consent_accepted_at:
                typeof dbPatch.consent_accepted_at === 'string'
                  ? dbPatch.consent_accepted_at
                  : null,
              p_agent_downloaded:
                typeof dbPatch.agent_downloaded === 'boolean'
                  ? dbPatch.agent_downloaded
                  : null,
              p_anonymize: isAnonymizeOp,
            }
          );
          if (rpcError || rpcOk !== true) {
            updateError =
              rpcError ??
              new Error(
                'No tienes permiso para actualizar este ticket desde esta cuenta autenticada.'
              );
          } else {
            updateError = null;
          }
        } else {
          for (let attempt = 0; attempt < 20; attempt += 1) {
            if (Object.keys(dbPatch).length === 0) {
              updateError = null;
              break;
            }
            const { data, error } = await client
              .from('tickets')
              .update(dbPatch)
              .eq('id', ticketId)
              .select('id')
              .maybeSingle();

            if (!error) {
              updateError = data
                ? null
                : new Error('Supabase no actualizó el ticket; revisa la sesión, la política RLS y la versión del esquema.');
              break;
            }
            const missingCol = extractMissingSchemaColumn(error);
            if (missingCol && missingCol in dbPatch) {
              delete dbPatch[missingCol];
              continue;
            }
            updateError = error;
            break;
          }
        }

        if (updateError) {
          return {
            ok: false,
            data: existing,
            error: `Fallo al guardar actualización en Supabase: ${formatSupabaseError(updateError)}`,
          };
        }
      } catch (error) {
        return {
          ok: false,
          data: existing,
          error: formatSupabaseError(error),
        };
      }
    }

    try {
      const saved = this.saveTickets(next);
      return { ok: true, data: saved };
    } catch (error) {
      return {
        ok: false,
        data: existing,
        error: formatSupabaseError(error),
      };
    }
  },

  async appendMessage(
    ticketId: string,
    senderRole: MessageSenderRole,
    messageText: string,
    existing: TicketMessage[],
    scope?: { ticketCode?: string; sessionToken?: string }
  ): Promise<AdapterResult<TicketMessage[]>> {
    const trimmed = messageText.trim();
    if (!trimmed) {
      return { ok: false, data: existing, error: 'El mensaje no puede estar vacío.' };
    }

    const newMessage: TicketMessage = {
      id: generateUuid(),
      ticket_id: ticketId,
      sender_role: senderRole,
      message: trimmed,
      created_at: new Date().toISOString(),
    };
    const next = [...existing, newMessage];
    const isLocalFallback = getLocalFallbackTicketIds().has(ticketId);

    if (isSupabaseConfigured() && !isLocalFallback) {
      try {
        const staffClient = getSupabaseClient();

        const token =
          scope?.sessionToken ??
          (scope?.ticketCode ? getRoomToken(scope.ticketCode) : null);

        const client =
          senderRole === 'client' && scope?.ticketCode && token
            ? getRoomScopedSupabaseClient(scope.ticketCode, token)
            : staffClient;

        if (!client) {
          return {
            ok: false,
            data: existing,
            error: 'Sesión no autorizada para enviar mensajes a Supabase.',
          };
        }

        const messagePayload: Record<string, unknown> = {
          id: newMessage.id,
          ticket_id: newMessage.ticket_id,
          sender_role: newMessage.sender_role,
          message: newMessage.message,
        };
        if (senderRole !== 'client') messagePayload.created_at = newMessage.created_at;
        const { error } = await client.from('ticket_messages').insert(messagePayload);

        if (error) {
          return {
            ok: false,
            data: existing,
            error: `No se pudo enviar el mensaje a Supabase: ${error.message}`,
          };
        }
      } catch (error) {
        return {
          ok: false,
          data: existing,
          error: formatSupabaseError(error),
        };
      }
    }

    try {
      writeLocal(MESSAGES_STORAGE_KEY, next);
      return { ok: true, data: next };
    } catch (error) {
      return {
        ok: false,
        data: existing,
        error: formatSupabaseError(error),
      };
    }
  },

  async fetchAuthorizedRoomTicket(
    ticketCode: string,
    roomToken?: string | null,
    operatorAccessToken?: string | null
  ): Promise<{
    ok: boolean;
    status: number;
    ticket?: SupportTicket;
    messages?: TicketMessage[];
    error?: string;
  }> {
    if (typeof fetch !== 'function') {
      return { ok: false, status: 0, error: 'NETWORK_ERROR' };
    }
    try {
      const headers: Record<string, string> = {};
      if (roomToken) headers['x-ticket-token'] = roomToken;
      if (operatorAccessToken) headers.Authorization = `Bearer ${operatorAccessToken}`;
      const response = await fetch(`/api/tickets/${encodeURIComponent(ticketCode.toUpperCase())}`, {
        headers,
      });
      const payload = (await response.json().catch(() => null)) as {
        success?: boolean;
        ticket?: SupportTicket;
        messages?: TicketMessage[];
        error?: string;
      } | null;
      if (!response.ok || !payload?.success || !payload.ticket) {
        return {
          ok: false,
          status: response.status,
          error: payload?.error ?? 'Acceso denegado: token de sala inválido o faltante.',
        };
      }
      if (payload.ticket.client_session_token) {
        saveRoomToken(payload.ticket.ticket_code, payload.ticket.client_session_token);
      }
      return {
        ok: true,
        status: response.status,
        ticket: payload.ticket,
        messages: payload.messages ?? [],
      };
    } catch {
      return { ok: false, status: 0, error: 'NETWORK_ERROR' };
    }
  },

  async requestPrivacyOtp(params: {
    action: 'export' | 'erase';
    ticketCode?: string;
    sessionToken?: string | null;
    email?: string;
    fullName?: string;
    accessToken?: string | null;
  }): Promise<{
    ok: boolean;
    challengeId?: string;
    maskedEmail?: string;
    expiresAt?: string;
    emailDeliveryStatus?: string;
    devOtpPreview?: string;
    error?: string;
  }> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token =
        params.sessionToken ??
        (params.ticketCode ? getRoomToken(params.ticketCode) : null);
      if (token) headers['x-ticket-token'] = token;
      if (params.accessToken) headers.Authorization = `Bearer ${params.accessToken}`;
      const res = await fetch('/api/privacy/otp/request', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: params.action,
          ...(params.ticketCode ? { ticketCode: params.ticketCode } : {}),
          ...(params.email ? { email: params.email } : {}),
          ...(params.fullName ? { fullName: params.fullName } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        challengeId?: string;
        maskedEmail?: string;
        expiresAt?: string;
        emailDeliveryStatus?: string;
        devOtpPreview?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.success || !data.challengeId) {
        return {
          ok: false,
          error: data?.error ?? 'No se pudo enviar el código de verificación al correo.',
        };
      }
      return {
        ok: true,
        challengeId: data.challengeId,
        maskedEmail: data.maskedEmail,
        expiresAt: data.expiresAt,
        emailDeliveryStatus: data.emailDeliveryStatus,
        devOtpPreview: data.devOtpPreview,
      };
    } catch {
      return { ok: false, error: 'Error de red solicitando código de verificación.' };
    }
  },

  async exportPrivacyDataWithOtp(params: {
    challengeId: string;
    otpCode: string;
    ticketCode?: string;
    sessionToken?: string | null;
    email?: string;
    accessToken?: string | null;
  }): Promise<{ ok: boolean; exportPayload?: unknown; error?: string }> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token =
        params.sessionToken ??
        (params.ticketCode ? getRoomToken(params.ticketCode) : null);
      if (token) headers['x-ticket-token'] = token;
      if (params.accessToken) headers.Authorization = `Bearer ${params.accessToken}`;
      const res = await fetch('/api/privacy/export', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          challengeId: params.challengeId,
          otpCode: params.otpCode,
          ...(params.ticketCode ? { ticketCode: params.ticketCode } : {}),
          ...(params.email ? { email: params.email } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        exportPayload?: unknown;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        return { ok: false, error: data?.error ?? 'Código OTP inválido o expirado.' };
      }
      return { ok: true, exportPayload: data.exportPayload };
    } catch {
      return { ok: false, error: 'Error de red al verificar OTP para exportación.' };
    }
  },

  async erasePrivacyDataWithOtp(params: {
    challengeId: string;
    otpCode: string;
    ticketCode?: string;
    sessionToken?: string | null;
    email?: string;
    accessToken?: string | null;
  }): Promise<{ ok: boolean; anonymizedAt?: string; error?: string }> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token =
        params.sessionToken ??
        (params.ticketCode ? getRoomToken(params.ticketCode) : null);
      if (token) headers['x-ticket-token'] = token;
      if (params.accessToken) headers.Authorization = `Bearer ${params.accessToken}`;
      const res = await fetch('/api/privacy/erase', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          challengeId: params.challengeId,
          otpCode: params.otpCode,
          ...(params.ticketCode ? { ticketCode: params.ticketCode } : {}),
          ...(params.email ? { email: params.email } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        anonymizedAt?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.success) {
        return { ok: false, error: data?.error ?? 'Código OTP inválido o expirado.' };
      }
      return { ok: true, anonymizedAt: data.anonymizedAt };
    } catch {
      return { ok: false, error: 'Error de red al verificar OTP para eliminación.' };
    }
  },

  async confirmPaymentAndReady(
    ticketId: string,
    existing: SupportTicket[],
    scope?: { ticketCode?: string; sessionToken?: string }
  ): Promise<AdapterResult<SupportTicket[]>> {
    const target = existing.find((t) => t.id === ticketId);
    const ticketCode = scope?.ticketCode ?? target?.ticket_code;
    const token =
      scope?.sessionToken ??
      (ticketCode ? getRoomToken(ticketCode) : null) ??
      target?.client_session_token ??
      null;
    if (!ticketCode) {
      return { ok: false, data: existing, error: 'No se encontró el ticket para verificar el pago.' };
    }
    const authRes = await this.fetchAuthorizedRoomTicket(ticketCode, token);
    if (!authRes.ok || !authRes.ticket) {
      return {
        ok: false,
        data: existing,
        error: authRes.error ?? 'No se pudo verificar el estado de pago en el servidor.',
      };
    }
    if (authRes.ticket.payment_status !== 'paid') {
      return {
        ok: false,
        data: existing,
        error: 'El pago aún figura pendiente en el servidor. Debe confirmarse mediante webhook firmado.',
      };
    }
    const next = sortTicketsDeterministically([
      authRes.ticket,
      ...existing.filter(
        (t) => t.id !== ticketId && t.ticket_code !== authRes.ticket!.ticket_code
      ),
    ]);
    const saved = this.saveTickets(next);
    return { ok: true, data: saved };
  },

  updateMemberAvailability(
    memberId: string,
    patch: Partial<{
      availability_status: TechnicianAvailability;
      specialties: TechnicianSpecialty[];
      accepting_requests: boolean;
    }>,
    members: OrganizationMember[]
  ): OrganizationMember[] {
    const target = members.find((m) => m.id === memberId);
    const next = members.map((m) => (m.id === memberId ? { ...m, ...patch } : m));
    this.saveMembers(next);
    if (isSupabaseConfigured() && target?.user_id && isValidUuid(target.user_id)) {
      const supabase = getSupabaseClient();
      if (supabase) {
        void supabase
          .from('technician_profiles')
          .update({
            ...patch,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', target.user_id)
          .then(() => undefined, () => undefined);
      }
    }
    return next;
  },

  inviteMember(
    input: {
      organization_id: string;
      full_name: string;
      email: string;
      member_type: MemberTierType;
      agreed_ticket_rate_usd: number;
      specialties: TechnicianSpecialty[];
    },
    members: OrganizationMember[]
  ): OrganizationMember[] {
    const created: OrganizationMember = {
      id: generateUuid(),
      organization_id: input.organization_id,
      user_id: null,
      full_name: input.full_name.trim(),
      email: input.email.trim().toLowerCase(),
      member_type: input.member_type,
      role: 'technician',
      agreed_ticket_rate_usd: input.agreed_ticket_rate_usd,
      status: isSupabaseConfigured() ? 'invited' : 'active',
      specialties:
        input.specialties.length > 0 ? input.specialties : ['Windows & BSOD'],
      availability_status: 'available',
      accepting_requests: true,
      rating: 5.0,
      resolved_count: 0,
    };
    const next = [created, ...members];
    this.saveMembers(next);
    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      if (supabase) {
        void supabase
          .from('organization_members')
          .insert({
            id: created.id,
            organization_id: created.organization_id,
            full_name: created.full_name,
            email: created.email,
            member_type: created.member_type,
            role: created.role,
            agreed_ticket_rate_usd: created.agreed_ticket_rate_usd,
            status: 'invited',
          })
          .then(() => undefined, () => undefined);
      }
    }
    this.appendAuditLog({
      organization_id: input.organization_id,
      actor_type: 'technician',
      actor_label: 'Administrador Org',
      action: `Invitó colaborador (${input.member_type}) con tarifa $${input.agreed_ticket_rate_usd} USD/ticket`,
      target_ref: created.email,
    });
    return next;
  },

  updateMemberAccess(
    memberId: string,
    patch: Partial<{
      role: OrganizationMember['role'];
      status: OrganizationMember['status'];
    }>,
    members: OrganizationMember[],
    actorLabel = 'Owner'
  ): OrganizationMember[] {
    const target = members.find((m) => m.id === memberId);
    if (!target || target.role === 'owner' || patch.role === 'owner') {
      return members;
    }
    const next = members.map((m) => (m.id === memberId ? { ...m, ...patch } : m));
    this.saveMembers(next);
    const changes: string[] = [];
    if (patch.role && patch.role !== target.role) {
      changes.push(`rol cambiado de ${target.role} a ${patch.role}`);
    }
    if (patch.status && patch.status !== target.status) {
      changes.push(
        patch.status === 'suspended' ? 'acceso suspendido' : 'acceso reactivado'
      );
    }
    if (changes.length > 0) {
      this.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'system',
        actor_label: actorLabel,
        action: `Actualizó miembro ${target.full_name} (${target.email}): ${changes.join(' · ')}`,
        target_ref: `MEM-${target.id.slice(0, 8).toUpperCase()}`,
      });
    }
    return next;
  },

  updateOrganizationSettings(
    orgId: string,
    patch: Partial<
      Pick<
        Organization,
        'name' | 'dispatch_mode' | 'rustdesk_relay_domain' | 'payment_gateway'
      >
    >,
    orgs: Organization[]
  ): Organization[] {
    const next = orgs.map((o) => (o.id === orgId ? { ...o, ...patch } : o));
    this.saveOrganizations(next);
    if (isSupabaseConfigured() && isValidUuid(orgId)) {
      const supabase = getSupabaseClient();
      if (supabase) {
        void supabase
          .from('organizations')
          .update(patch)
          .eq('id', orgId)
          .then(() => undefined, () => undefined);
      }
    }
    return next;
  },

  subscribeRealtime(
    onRefresh: (scope?: RealtimeSyncScope) => void,
    options?: {
      enabled?: boolean;
      ticketCode?: string | null;
      isOperator?: boolean;
      debounceMs?: number;
    }
  ): () => void {
    const cleanups: Array<() => void> = [];

    if (typeof window !== 'undefined') {
      const onStorage = (event: StorageEvent) => {
        if (
          event.key === TICKETS_STORAGE_KEY ||
          event.key === MESSAGES_STORAGE_KEY ||
          event.key === MEMBERS_STORAGE_KEY ||
          event.key === DEVICES_STORAGE_KEY ||
          event.key === SESSIONS_STORAGE_KEY ||
          event.key === ORGS_STORAGE_KEY ||
          event.key === AI_AGENTS_STORAGE_KEY ||
          event.key === AUDIT_STORAGE_KEY ||
          event.key === TECHNICIAN_APPLICATIONS_STORAGE_KEY
        ) {
          onRefresh('full');
        }
      };
      window.addEventListener('storage', onStorage);
      cleanups.push(() => window.removeEventListener('storage', onStorage));

      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        channel.onmessage = () => onRefresh('full');
        cleanups.push(() => channel.close());
      }
    }

    const supabase = options?.enabled === false ? null : getSupabaseClient();
    if (supabase) {
      const debounceMs = Math.max(250, options?.debounceMs ?? 2000);
      let debounceTimer: ReturnType<typeof setTimeout> | null = null;
      let pendingScope: RealtimeSyncScope | null = null;
      let missedWhileHidden = false;
      const scheduleDebouncedRefresh = (scope: RealtimeSyncScope) => {
        pendingScope =
          pendingScope === null || pendingScope === scope ? scope : 'full';
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          missedWhileHidden = true;
          return;
        }
        if (debounceTimer !== null) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const nextScope = pendingScope ?? 'full';
          pendingScope = null;
          debounceTimer = null;
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            missedWhileHidden = true;
            pendingScope = nextScope;
            return;
          }
          onRefresh(nextScope);
        }, debounceMs);
      };

      if (typeof document !== 'undefined') {
        const onVisibilityChange = () => {
          if (document.visibilityState === 'visible' && missedWhileHidden) {
            missedWhileHidden = false;
            const scopeToFlush = pendingScope ?? 'full';
            pendingScope = null;
            onRefresh(scopeToFlush);
          }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        cleanups.push(() =>
          document.removeEventListener('visibilitychange', onVisibilityChange)
        );
      }

      const cleanCode = options?.ticketCode?.trim().toUpperCase() || null;
      const channelName = cleanCode
        ? `rs365-room-${cleanCode}`
        : 'rs365-operator-realtime';

      let channelBuilder = supabase.channel(channelName);
      channelBuilder = channelBuilder.on(
        'postgres_changes',
        cleanCode && !options?.isOperator
          ? {
              event: '*',
              schema: 'public',
              table: 'tickets',
              filter: `ticket_code=eq.${cleanCode}`,
            }
          : { event: '*', schema: 'public', table: 'tickets' },
        () => scheduleDebouncedRefresh('tickets')
      );
      channelBuilder = channelBuilder.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ticket_messages' },
        () => scheduleDebouncedRefresh('messages')
      );

      if (options?.isOperator || !cleanCode) {
        channelBuilder = channelBuilder
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'technician_profiles' },
            () => scheduleDebouncedRefresh('profiles')
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'ai_agents_config' },
            () => scheduleDebouncedRefresh('ai_agents')
          );
      }

      const channel = channelBuilder.subscribe();

      cleanups.push(() => {
        if (debounceTimer !== null) clearTimeout(debounceTimer);
        void supabase.removeChannel(channel);
      });
    }

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  },

  persistEnterpriseLead(lead: EnterpriseLead): void {
    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      if (supabase) {
        void supabase
          .from('enterprise_leads')
          .insert({
            company_name: lead.companyName.trim(),
            contact_email: lead.contactEmail.trim().toLowerCase(),
            team_size: lead.teamSize.trim(),
            plan_interest: lead.planInterest?.trim() || null,
          })
          .then(() => undefined, () => undefined);
      }
    }
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(ENTERPRISE_STORAGE_KEY);
      const current: EnterpriseLead[] = raw ? JSON.parse(raw) : [];
      window.localStorage.setItem(
        ENTERPRISE_STORAGE_KEY,
        JSON.stringify([lead, ...current])
      );
    } catch {
      // Ignore storage errors
    }
  },

  loadUserProfile(): UserAccountProfile | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(USER_PROFILE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as unknown;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        typeof (parsed as UserAccountProfile).email !== 'string' ||
        typeof (parsed as UserAccountProfile).full_name !== 'string'
      ) {
        window.localStorage.removeItem(USER_PROFILE_STORAGE_KEY);
        return null;
      }
      return parsed as UserAccountProfile;
    } catch {
      try {
        window.localStorage.removeItem(USER_PROFILE_STORAGE_KEY);
      } catch {
        // Ignore removal error
      }
      return null;
    }
  },

  saveUserProfile(profile: UserAccountProfile): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
      broadcastSync();
    } catch {
      // Ignore storage errors
    }
  },

  clearUserProfile(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(USER_PROFILE_STORAGE_KEY);
      broadcastSync();
    } catch {
      // Ignore storage errors
    }
  },

  async hydrateAuthenticatedUserProfile(
    supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
    authUser: {
      id: string;
      email?: string | null;
      created_at?: string;
      user_metadata?: Record<string, unknown> | null;
    }
  ): Promise<UserAccountProfile> {
    const cleanEmail = String(authUser.email ?? '').trim().toLowerCase();
    const meta = authUser.user_metadata ?? {};

    const [orgMembersRes, profileRes] = await Promise.all([
      supabase
        .from('organization_members')
        .select('role, organization_id, full_name')
        .eq('user_id', authUser.id),
      supabase
        .from('profiles')
        .select(
          'full_name,email,role,birth_date,is_adult_verified,terms_accepted_at,terms_version,marketing_opt_in,created_at'
        )
        .eq('id', authUser.id)
        .maybeSingle(),
    ]);

    const OPERATOR_PRIORITY: Record<string, number> = {
      owner: 4,
      admin: 3,
      supervisor: 2,
      technician: 1,
    };

    const memberRows =
      !orgMembersRes.error && Array.isArray(orgMembersRes.data)
        ? (orgMembersRes.data as Array<{
            role?: unknown;
            organization_id?: unknown;
            full_name?: unknown;
          }>)
        : [];

    let bestMemberRow: {
      role: Exclude<UserRole, 'client'>;
      organization_id: string | null;
      full_name: string | null;
    } | null = null;
    let bestPriority = 0;

    for (const row of memberRows) {
      const normalizedRole =
        typeof row.role === 'string' ? row.role.trim().toLowerCase() : '';
      const priority = OPERATOR_PRIORITY[normalizedRole] ?? 0;
      if (priority > bestPriority) {
        bestPriority = priority;
        bestMemberRow = {
          role: normalizedRole as Exclude<UserRole, 'client'>,
          organization_id:
            typeof row.organization_id === 'string' && row.organization_id.trim()
              ? row.organization_id.trim()
              : null,
          full_name:
            typeof row.full_name === 'string' && row.full_name.trim()
              ? row.full_name.trim()
              : null,
        };
      }
    }

    const dbProfile = !profileRes.error ? profileRes.data : null;
    const rawProfileRole =
      typeof dbProfile?.role === 'string' ? dbProfile.role.trim().toLowerCase() : '';
    const validProfileRole: UserRole | null =
      rawProfileRole === 'owner' ||
      rawProfileRole === 'admin' ||
      rawProfileRole === 'supervisor' ||
      rawProfileRole === 'technician' ||
      rawProfileRole === 'client'
        ? rawProfileRole
        : null;

    const resolvedRole: UserRole =
      bestMemberRow?.role ?? validProfileRole ?? 'client';

    return {
      id: authUser.id,
      full_name:
        (typeof dbProfile?.full_name === 'string' && dbProfile.full_name.trim()) ||
        bestMemberRow?.full_name ||
        (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
        cleanEmail.split('@')[0] ||
        'Usuario',
      email:
        (typeof dbProfile?.email === 'string' && dbProfile.email.trim()) ||
        cleanEmail,
      role: resolvedRole,
      organization_id: bestMemberRow?.organization_id ?? null,
      birth_date:
        (typeof dbProfile?.birth_date === 'string' && dbProfile.birth_date) ||
        (typeof meta.birth_date === 'string' ? meta.birth_date : ''),
      is_adult_verified:
        typeof dbProfile?.is_adult_verified === 'boolean'
          ? dbProfile.is_adult_verified
          : Boolean(meta.is_adult_verified) || resolvedRole !== 'client',
      terms_accepted_at:
        (typeof dbProfile?.terms_accepted_at === 'string' &&
          dbProfile.terms_accepted_at) ||
        (typeof meta.terms_accepted_at === 'string' ? meta.terms_accepted_at : ''),
      terms_version:
        (typeof dbProfile?.terms_version === 'string' && dbProfile.terms_version) ||
        (typeof meta.terms_version === 'string'
          ? meta.terms_version
          : LEGAL_TERMS_VERSION),
      marketing_opt_in:
        typeof dbProfile?.marketing_opt_in === 'boolean'
          ? dbProfile.marketing_opt_in
          : Boolean(meta.marketing_opt_in),
      subscription_plan: null,
      subscription_status: 'none',
      created_at:
        (typeof dbProfile?.created_at === 'string' && dbProfile.created_at) ||
        authUser.created_at ||
        new Date().toISOString(),
    };
  },

  buildClientDataExportPayload(input: {
    ticket?: SupportTicket | null;
    messages?: TicketMessage[];
    auditLogs?: AuditLogEntry[];
    userProfile?: UserAccountProfile | null;
    organization?: Organization | null;
  }): string {
    const sanitizeTicket = (ticket?: SupportTicket | null) => {
      if (!ticket) return null;
      const { client_session_token: _sessionToken, payment_reference: _paymentReference, ...safeTicket } = ticket;
      return safeTicket;
    };
    const sanitizeMessages = (messages: TicketMessage[] = []) => messages.map((message) => {
      const { client_session_token: _sessionToken, payment_reference: _paymentReference, ...safeMessage } = message as TicketMessage & Record<string, unknown>;
      return safeMessage;
    });
    const payload = {
      exported_at: new Date().toISOString(),
      controller: 'Remote Support 365',
      contact_privacy: 'privacidad@remotesupport365.com',
      user_profile: input.userProfile ?? null,
      organization: input.organization ?? null,
      ticket: sanitizeTicket(input.ticket),
      messages: sanitizeMessages(input.messages),
      audit_logs: input.auditLogs ?? [],
    };
    return JSON.stringify(payload, null, 2);
  },

  async anonymizeTicketClientData(
    ticketId: string,
    existing: SupportTicket[],
    scope?: { ticketCode?: string; sessionToken?: string }
  ): Promise<AdapterResult<SupportTicket[]>> {
    const target = existing.find((t) => t.id === ticketId);
    const nowIso = new Date().toISOString();
    const res = await this.updateTicket(
      ticketId,
      {
        client_name: 'Usuario Anonimizado',
        client_email: 'eliminado@anonimizado.invalid',
        client_birth_date: null,
        rustdesk_id: null,
        marketing_opt_in: false,
        anonymized_at: nowIso,
      },
      existing,
      scope
    );
    if (res.ok && target) {
      this.appendAuditLog({
        organization_id: target.organization_id,
        actor_type: 'client',
        actor_label: 'Titular de Datos (GDPR/LOPDP)',
        action: 'Solicitó eliminación y anonimización de datos personales',
        target_ref: target.ticket_code,
      });
    }
    return res;
  },

  loadTechnicianApplications(): TechnicianApplication[] {
    return loadTechnicianApplications();
  },

  saveTechnicianApplication(
    application: TechnicianApplication
  ): TechnicianApplication[] {
    return saveTechnicianApplication(application);
  },

  loadTechnicianPayouts(): TechnicianPayoutRecord[] {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(PAYOUTS_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed as TechnicianPayoutRecord[];
        }
      } catch {
        // Ignore corrupted local payout cache and re-derive deterministically
      }
    }
    // Deriva liquidaciones semilla deterministas desde tickets ya resueltos en demo
    const tickets = this.loadTickets();
    const members = this.loadMembers();
    const seeded: TechnicianPayoutRecord[] = [];
    for (const t of tickets) {
      if (t.status === 'resolved' && t.payment_status === 'paid') {
        const techId = t.assigned_technician_id ?? t.assigned_to;
        if (!techId) continue;
        const member = members.find((m) => m.user_id === techId || m.id === techId);
        const gateway: PaymentGateway = t.payment_gateway ?? 'stripe';
        const gross = getServiceTierPriceUsd(t.service_tier);
        const breakdown = calculateNetTechnicianPayout(
          gross,
          member?.resolved_count ?? 12,
          gateway
        );
        const baseTime = Date.parse(t.resolved_at ?? t.created_at) || Date.now() - 72 * 3600 * 1000;
        const releaseIso = new Date(baseTime + 48 * 3600 * 1000).toISOString();
        seeded.push({
          id: generateUuid(),
          organization_id: t.organization_id,
          ticket_id: t.id,
          ticket_code: t.ticket_code,
          service_tier: t.service_tier,
          technician_id: techId,
          technician_name: t.assigned_technician_name ?? member?.full_name ?? 'Especialista',
          payment_gateway: gateway,
          gross_amount_usd: breakdown.grossUsd,
          gateway_fee_usd: breakdown.gatewayFeeUsd,
          net_amount_usd: breakdown.netAmountUsd,
          commission_percent: breakdown.commissionPercent,
          payout_amount_usd: breakdown.technicianNetUsd,
          platform_net_usd: breakdown.platformNetUsd,
          status: 'scheduled',
          warranty_releases_at: releaseIso,
          payout_batch_reference: null,
          paid_out_at: null,
          created_at: new Date(baseTime).toISOString(),
        });
      }
    }
    writeLocal(PAYOUTS_STORAGE_KEY, seeded);
    return seeded;
  },

  saveTechnicianPayouts(payouts: TechnicianPayoutRecord[]): TechnicianPayoutRecord[] {
    writeLocal(PAYOUTS_STORAGE_KEY, payouts);
    return payouts;
  },

  recordTechnicianPayoutForTicket(
    ticket: SupportTicket,
    members: OrganizationMember[],
    existing: TechnicianPayoutRecord[]
  ): TechnicianPayoutRecord[] {
    const techId = ticket.assigned_technician_id ?? ticket.assigned_to;
    if (!techId) return existing;
    const alreadyExists = existing.some(
      (p) => p.ticket_id === ticket.id && p.status !== 'cancelled'
    );
    if (alreadyExists) return existing;

    const member = members.find((m) => m.user_id === techId || m.id === techId);
    const gateway: PaymentGateway = ticket.payment_gateway ?? 'stripe';
    const gross = getServiceTierPriceUsd(ticket.service_tier);
    const breakdown = calculateNetTechnicianPayout(
      gross,
      member?.resolved_count ?? 0,
      gateway
    );
    const nowMs = Date.now();
    const record: TechnicianPayoutRecord = {
      id: generateUuid(),
      organization_id: ticket.organization_id,
      ticket_id: ticket.id,
      ticket_code: ticket.ticket_code,
      service_tier: ticket.service_tier,
      technician_id: techId,
      technician_name: ticket.assigned_technician_name ?? member?.full_name ?? 'Especialista',
      payment_gateway: gateway,
      gross_amount_usd: breakdown.grossUsd,
      gateway_fee_usd: breakdown.gatewayFeeUsd,
      net_amount_usd: breakdown.netAmountUsd,
      commission_percent: breakdown.commissionPercent,
      payout_amount_usd: breakdown.technicianNetUsd,
      platform_net_usd: breakdown.platformNetUsd,
      status: 'pending',
      warranty_releases_at: new Date(nowMs + 48 * 3600 * 1000).toISOString(),
      payout_batch_reference: null,
      paid_out_at: null,
      created_at: new Date(nowMs).toISOString(),
    };
    const next = [record, ...existing];
    return this.saveTechnicianPayouts(next);
  },

  cancelTechnicianPayoutForTicket(
    ticketId: string,
    existing: TechnicianPayoutRecord[]
  ): TechnicianPayoutRecord[] {
    const next = existing.map((p) =>
      p.ticket_id === ticketId ? { ...p, status: 'cancelled' as const } : p
    );
    return this.saveTechnicianPayouts(next);
  },

  settleTechnicianPayoutsBatch(
    technicianId: string,
    batchReference: string,
    existing: TechnicianPayoutRecord[],
    nowMs: number = Date.now()
  ): TechnicianPayoutRecord[] {
    const cleanRef = batchReference.trim() || `LOTE-${new Date(nowMs).toISOString().slice(0, 10)}`;
    const paidOutAt = new Date(nowMs).toISOString();
    const next = existing.map((p) => {
      if (p.technician_id !== technicianId) return p;
      if (p.status === 'paid_out' || p.status === 'cancelled' || p.status === 'reversed') {
        return p;
      }
      const releasesMs = Date.parse(p.warranty_releases_at) || 0;
      const isAvailable = p.status === 'scheduled' || releasesMs <= nowMs;
      if (!isAvailable) return p;
      return {
        ...p,
        status: 'paid_out' as const,
        payout_batch_reference: cleanRef,
        paid_out_at: paidOutAt,
      };
    });
    return this.saveTechnicianPayouts(next);
  },

  updateMemberRating(
    technicianId: string,
    newRating: number,
    existing: OrganizationMember[]
  ): OrganizationMember[] {
    const next = existing.map((m) => {
      if (m.user_id !== technicianId && m.id !== technicianId) return m;
      const updatedRating = computeUpdatedTechnicianRating(
        m.rating,
        m.resolved_count,
        newRating
      );
      return {
        ...m,
        rating: updatedRating,
        resolved_count: m.resolved_count + 1,
      };
    });
    this.saveMembers(next);
    return next;
  },

  loadServicePlans(): ServicePlanRecord[] {
    if (typeof window === 'undefined') return DEFAULT_SERVICE_PLANS;
    try {
      const raw = window.localStorage.getItem(SERVICE_PLANS_STORAGE_KEY);
      if (!raw) return DEFAULT_SERVICE_PLANS;
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return DEFAULT_SERVICE_PLANS;
      }
      return parsed as ServicePlanRecord[];
    } catch {
      return DEFAULT_SERVICE_PLANS;
    }
  },

  saveServicePlans(plans: ServicePlanRecord[]): ServicePlanRecord[] {
    writeLocal(SERVICE_PLANS_STORAGE_KEY, plans);
    return plans;
  },

  async upsertServicePlanRemote(plan: ServicePlanRecord): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase || !isSupabaseConfigured()) return;
    try {
      await supabase.from('service_plans').upsert({
        id: plan.id,
        organization_id: plan.organization_id,
        slug: plan.slug,
        name: plan.name,
        plan_group: plan.plan_group,
        regular_price_usd: plan.regular_price_usd,
        promo_price_usd: plan.promo_price_usd,
        sla_minutes: plan.sla_minutes,
        tier_min_volume: plan.tier_min_volume,
        tier_max_volume: plan.tier_max_volume,
        features: plan.features,
        is_featured: plan.is_featured,
        is_active: plan.is_active,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Fallback local gracefully preserved
    }
  },

  async deleteServicePlanRemote(planId: string): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase || !isSupabaseConfigured() || !isValidUuid(planId)) return;
    try {
      await supabase.from('service_plans').delete().eq('id', planId);
    } catch {
      // Fallback local gracefully preserved
    }
  },

  loadCommissionRules(): CommissionRuleRecord[] {
    if (typeof window === 'undefined') return DEFAULT_COMMISSION_RULES;
    try {
      const raw = window.localStorage.getItem(COMMISSION_RULES_STORAGE_KEY);
      if (!raw) return DEFAULT_COMMISSION_RULES;
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return DEFAULT_COMMISSION_RULES;
      }
      return parsed as CommissionRuleRecord[];
    } catch {
      return DEFAULT_COMMISSION_RULES;
    }
  },

  saveCommissionRules(rules: CommissionRuleRecord[]): CommissionRuleRecord[] {
    writeLocal(COMMISSION_RULES_STORAGE_KEY, rules);
    return rules;
  },

  async upsertCommissionRuleRemote(rule: CommissionRuleRecord): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase || !isSupabaseConfigured()) return;
    try {
      await supabase.from('commission_rules').upsert({
        id: rule.id,
        organization_id: rule.organization_id,
        member_type: rule.member_type,
        tier_label: rule.tier_label,
        min_monthly_tickets: rule.min_monthly_tickets,
        max_monthly_tickets: rule.max_monthly_tickets,
        commission_percent: rule.commission_percent,
        min_rating_required: rule.min_rating_required,
        warranty_hold_hours: rule.warranty_hold_hours,
        is_active: rule.is_active,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Fallback local gracefully preserved
    }
  },

  async deleteCommissionRuleRemote(ruleId: string): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase || !isSupabaseConfigured() || !isValidUuid(ruleId)) return;
    try {
      await supabase.from('commission_rules').delete().eq('id', ruleId);
    } catch {
      // Fallback local gracefully preserved
    }
  },

  async syncAdminCatalogFromSupabase(): Promise<{
    plans: ServicePlanRecord[];
    commissionRules: CommissionRuleRecord[];
    behavioralEvents: BehavioralEventRecord[];
  }> {
    const localPlans = this.loadServicePlans();
    const localRules = this.loadCommissionRules();
    const localEvents = loadBehavioralEvents();

    const supabase = getSupabaseClient();
    if (!supabase || !isSupabaseConfigured()) {
      return {
        plans: localPlans,
        commissionRules: localRules,
        behavioralEvents: localEvents,
      };
    }

    let plans = localPlans;
    let commissionRules = localRules;
    let behavioralEvents = localEvents;

    try {
      const [plansRes, rulesRes, eventsRes] = await Promise.all([
        supabase
          .from('service_plans')
          .select(SERVICE_PLAN_COLS)
          .order('plan_group', { ascending: true })
          .limit(30),
        supabase
          .from('commission_rules')
          .select(COMMISSION_RULE_COLS)
          .order('min_monthly_tickets', { ascending: true })
          .limit(30),
        supabase
          .from('behavioral_events')
          .select(BEHAVIORAL_EVENT_COLS)
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      if (!plansRes.error && Array.isArray(plansRes.data) && plansRes.data.length > 0) {
        plans = (plansRes.data as ServicePlanRecord[]).map((row) => ({
          ...row,
          regular_price_usd: Number(row.regular_price_usd) || 0,
          promo_price_usd: Number(row.promo_price_usd) || 0,
          sla_minutes: Number(row.sla_minutes) || 30,
          tier_min_volume: Number(row.tier_min_volume) || 1,
          tier_max_volume:
            row.tier_max_volume === null || row.tier_max_volume === undefined
              ? null
              : Number(row.tier_max_volume),
          features: Array.isArray(row.features) ? row.features : [],
        }));
        this.saveServicePlans(plans);
      }

      if (!rulesRes.error && Array.isArray(rulesRes.data) && rulesRes.data.length > 0) {
        commissionRules = (rulesRes.data as CommissionRuleRecord[]).map((row) => ({
          ...row,
          min_monthly_tickets: Number(row.min_monthly_tickets) || 0,
          max_monthly_tickets:
            row.max_monthly_tickets === null || row.max_monthly_tickets === undefined
              ? null
              : Number(row.max_monthly_tickets),
          commission_percent: Number(row.commission_percent) || 65,
          min_rating_required: Number(row.min_rating_required) || 4.0,
          warranty_hold_hours: Number(row.warranty_hold_hours) || 48,
        }));
        this.saveCommissionRules(commissionRules);
      }

      if (!eventsRes.error && Array.isArray(eventsRes.data) && eventsRes.data.length > 0) {
        const remoteEvents = eventsRes.data as BehavioralEventRecord[];
        const seen = new Set(remoteEvents.map((e) => e.id));
        behavioralEvents = [
          ...remoteEvents,
          ...localEvents.filter((e) => !seen.has(e.id)),
        ].slice(0, 500);
      }
    } catch {
      // Fallback gracefully to local cache
    }

    return { plans, commissionRules, behavioralEvents };
  },
};

registerBehavioralEventRemoteSink(async (event) => {
  const supabase = getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) return;
  try {
    await supabase.from('behavioral_events').insert({
      id: event.id,
      organization_id: event.organization_id,
      session_id: event.session_id,
      route: event.route,
      event_type: event.event_type,
      element_id: event.element_id,
      element_label: event.element_label,
      device_type: event.device_type,
      metadata: event.metadata ?? {},
    });
  } catch {
    // Non-blocking remote analytics sink
  }
});

function isValidTechnicianApplication(
  item: unknown
): item is TechnicianApplication {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const candidate = item as Partial<TechnicianApplication>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.full_name === 'string' &&
    candidate.full_name.trim().length > 0 &&
    typeof candidate.email === 'string' &&
    candidate.email.trim().length > 0 &&
    candidate.nda_accepted === true &&
    typeof candidate.total_score === 'number'
  );
}

export function loadTechnicianApplications(): TechnicianApplication[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TECHNICIAN_APPLICATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidTechnicianApplication);
  } catch {
    return [];
  }
}

function sanitizeKycReference(
  ref?: KycFileReference | null
): KycFileReference | null {
  if (!ref || typeof ref !== 'object') return null;
  if (typeof ref.file_name !== 'string' || typeof ref.storage_path !== 'string') {
    return null;
  }
  return {
    file_name: ref.file_name.slice(0, 100),
    mime_type: String(ref.mime_type || '').slice(0, 64),
    size_bytes: Number.isFinite(ref.size_bytes) ? Math.max(0, Math.round(ref.size_bytes)) : 0,
    storage_bucket: KYC_STORAGE_BUCKET,
    storage_path: ref.storage_path.slice(0, 220),
    uploaded_at:
      typeof ref.uploaded_at === 'string' && ref.uploaded_at.trim()
        ? ref.uploaded_at
        : new Date().toISOString(),
    status: ref.status === 'uploaded' ? 'uploaded' : 'pending_upload',
  };
}

export async function uploadKycDocumentToStorage(
  file: File,
  kind: KycDocumentKind,
  applicationId: string
): Promise<{ ok: boolean; reference?: KycFileReference; error?: string }> {
  const validation = validateKycFile(file, kind);
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }

  const baseRef = buildKycFileReference(file, kind, applicationId, 'pending_upload');
  const supabase = getSupabaseClient();
  if (!supabase) {
    return { ok: true, reference: baseRef };
  }

  try {
    const { error } = await supabase.storage
      .from(KYC_STORAGE_BUCKET)
      .upload(baseRef.storage_path, file, {
        contentType: baseRef.mime_type,
        cacheControl: '3600',
        upsert: false,
      });
    if (error) {
      // Fall back safely to metadata-only reference (never store raw binary in localStorage)
      return { ok: true, reference: baseRef };
    }
    return {
      ok: true,
      reference: {
        ...baseRef,
        status: 'uploaded',
      },
    };
  } catch {
    return { ok: true, reference: baseRef };
  }
}

export function saveTechnicianApplication(
  application: TechnicianApplication
): TechnicianApplication[] {
  const sanitizedApplication: TechnicianApplication = {
    ...application,
    id_document_ref: sanitizeKycReference(application.id_document_ref),
    kyc_selfie_ref: sanitizeKycReference(application.kyc_selfie_ref),
    certification_files: Array.isArray(application.certification_files)
      ? application.certification_files
          .map((item) => sanitizeKycReference(item))
          .filter((item): item is KycFileReference => item !== null)
          .slice(0, 2)
      : [],
  };
  const existing = loadTechnicianApplications();
  const next = [
    sanitizedApplication,
    ...existing.filter((item) => item.id !== sanitizedApplication.id),
  ];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        TECHNICIAN_APPLICATIONS_STORAGE_KEY,
        JSON.stringify(next)
      );
      broadcastSync();
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}
