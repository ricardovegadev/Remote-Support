import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Copy,
  PauseCircle,
  Percent,
  Plus,
  Shield,
  ShieldAlert,
  Sliders,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AuditLogEntry,
  CommissionRuleRecord,
  MemberTierType,
  OrganizationMember,
  PaymentGateway,
  PolicyInfractionRecord,
  SanctionActionType,
  SupportTicket,
  UserAccountProfile,
} from '../../types/support';
import {
  canExecutePlatformReset,
  clearPlatformClientStorage,
  DEFAULT_ADMIN_ORG_ID,
  evaluateTechnicianSanctionAlerts,
  isValidPlatformResetPhrase,
  PLATFORM_RESET_CONFIRMATION_PHRASE,
  resolveRoleCommissionOnNet,
} from '../../utils/adminLogic';
import { getSupabaseClient } from '../../lib/supabaseClient';
import { getInfractionTypeLabel } from '../../utils/chatGuard';
import {
  canChangeTeamMemberRole,
  canToggleTeamMemberStatus,
  getRoleLabel,
} from '../../utils/rbac';
import { generateUuid, getMemberTypeLabel } from '../../utils/ticketLogic';
import {
  createDirectTeamInvite,
  updateTeamMemberAccess,
} from '../../services/technicianApplicationService';
import { InternalSpecialistRankingCard } from '../dashboard/InternalSpecialistRankingCard';

interface AdminCommissionsAccessTabProps {
  commissionRules: CommissionRuleRecord[];
  members: OrganizationMember[];
  tickets?: SupportTicket[];
  policyInfractions?: PolicyInfractionRecord[];
  currentUser: UserAccountProfile;
  onSaveCommissionRule: (rule: CommissionRuleRecord, isNew: boolean) => void;
  onToggleRuleActive: (ruleId: string) => void;
  onMembersChange: (members: OrganizationMember[]) => void;
  onApplySanction?: (
    memberId: string,
    action: SanctionActionType,
    reason: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onAuditLog: (action: string, targetRef: string) => void;
  onPlatformResetComplete?: (payload: {
    auditEntry?: AuditLogEntry;
    clearedTables?: string[];
  }) => void;
}

export const AdminCommissionsAccessTab: React.FC<AdminCommissionsAccessTabProps> = ({
  commissionRules,
  members,
  tickets = [],
  policyInfractions = [],
  currentUser,
  onSaveCommissionRule,
  onToggleRuleActive,
  onMembersChange,
  onApplySanction,
  onAuditLog,
  onPlatformResetComplete,
}) => {
  const [memberTypeFilter, setMemberTypeFilter] = useState<'all' | MemberTierType>('all');
  const [sanctionTargetId, setSanctionTargetId] = useState<string | null>(null);
  const [sanctionAction, setSanctionAction] = useState<SanctionActionType>('warn');
  const [sanctionReason, setSanctionReason] = useState('');
  const [sanctionSubmitting, setSanctionSubmitting] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editPercent, setEditPercent] = useState('65');
  const [editMinRating, setEditMinRating] = useState('4.0');
  const [editWarrantyHours, setEditWarrantyHours] = useState('48');

  // New rule quick form
  const [showNewRule, setShowNewRule] = useState(false);
  const [newRuleType, setNewRuleType] = useState<MemberTierType>('freelancer');
  const [newRuleLabel, setNewRuleLabel] = useState('');
  const [newRuleMin, setNewRuleMin] = useState('0');
  const [newRuleMax, setNewRuleMax] = useState('');
  const [newRulePercent, setNewRulePercent] = useState('70');

  // Live Net Split Simulator
  const [simGross, setSimGross] = useState<number>(29);
  const [simGateway, setSimGateway] = useState<PaymentGateway>('stripe');
  const [simMemberType, setSimMemberType] = useState<MemberTierType>('freelancer');
  const [simMonthlyTickets, setSimMonthlyTickets] = useState<number>(40);

  // Team Invite & RBAC state
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'supervisor' | 'technician'>('supervisor');
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  // Danger Zone · Platform Full Reset state
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');
  const [clearStorageKyc, setClearStorageKyc] = useState(false);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const matchedSelfMember = useMemo(
    () =>
      members.find(
        (m) =>
          (m.user_id && m.user_id === currentUser.id) ||
          m.email.trim().toLowerCase() === currentUser.email.trim().toLowerCase()
      ),
    [members, currentUser.email, currentUser.id]
  );

  const effectiveRole = matchedSelfMember ? matchedSelfMember.role : currentUser.role;
  const effectiveStatus = matchedSelfMember ? matchedSelfMember.status : 'active';
  const canUseDangerZone = canExecutePlatformReset(effectiveRole, effectiveStatus);

  const actorRole: 'owner' | 'admin' =
    effectiveRole === 'owner' ? 'owner' : 'admin';

  useEffect(() => {
    if (!resetModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !resetSubmitting) {
        setResetModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resetModalOpen, resetSubmitting]);

  const handleConfirmPlatformReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUseDangerZone || !isValidPlatformResetPhrase(resetPhrase) || resetSubmitting) {
      return;
    }

    setResetSubmitting(true);
    setResetError(null);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const supabase = getSupabaseClient();
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        const accessToken = data.session?.access_token;
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }
      }

      const response = await fetch('/api/admin/system/reset', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          confirmationPhrase: resetPhrase,
          clearStorageKyc,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        clearedTables?: string[];
        removedKycFilesCount?: number;
        auditEntry?: AuditLogEntry;
      } | null;

      if (!response.ok || !payload?.ok) {
        setResetError(
          payload?.error ||
            'No se pudo ejecutar la limpieza total. Verifica tu sesión de administrador y permisos.'
        );
        return;
      }

      clearPlatformClientStorage(
        typeof window !== 'undefined' ? window.localStorage : null,
        typeof window !== 'undefined' ? window.sessionStorage : null
      );

      setResetModalOpen(false);
      setResetPhrase('');
      setClearStorageKyc(false);

      onPlatformResetComplete?.({
        auditEntry: payload.auditEntry,
        clearedTables: payload.clearedTables,
      });

      const kycSuffix = clearStorageKyc
        ? ` · ${payload.removedKycFilesCount ?? 0} archivo(s) KYC eliminados.`
        : '.';
      setFeedback({
        type: 'ok',
        text: `Plataforma reiniciada a 00 (${payload.clearedTables?.length ?? 0} entidades limpiadas${kycSuffix} Se conservaron tu sesión Owner, la organización HQ y el catálogo de tarifas.)`,
      });
    } catch {
      setResetError('Error de red al contactar con el servidor de limpieza.');
    } finally {
      setResetSubmitting(false);
    }
  };

  const filteredRules = useMemo(
    () =>
      commissionRules
        .filter((r) =>
          memberTypeFilter === 'all' ? true : r.member_type === memberTypeFilter
        )
        .sort(
          (a, b) =>
            a.member_type.localeCompare(b.member_type) ||
            a.min_monthly_tickets - b.min_monthly_tickets
        ),
    [commissionRules, memberTypeFilter]
  );

  const netSplit = useMemo(
    () =>
      resolveRoleCommissionOnNet({
        grossUsd: simGross,
        gateway: simGateway,
        memberType: simMemberType,
        monthlyResolvedCount: simMonthlyTickets,
        rules: commissionRules,
      }),
    [simGross, simGateway, simMemberType, simMonthlyTickets, commissionRules]
  );

  const startEditingRule = (rule: CommissionRuleRecord) => {
    setEditingRuleId(rule.id);
    setEditPercent(String(rule.commission_percent));
    setEditMinRating(String(rule.min_rating_required));
    setEditWarrantyHours(String(rule.warranty_hold_hours));
  };

  const saveEditedRule = (rule: CommissionRuleRecord) => {
    const pct = Math.min(95, Math.max(0, Number(editPercent) || 0));
    const rating = Math.min(5, Math.max(1, Number(editMinRating) || 4));
    const warranty = Math.max(0, Math.round(Number(editWarrantyHours) || 48));
    onSaveCommissionRule(
      {
        ...rule,
        commission_percent: pct,
        min_rating_required: rating,
        warranty_hold_hours: warranty,
        updated_at: new Date().toISOString(),
      },
      false
    );
    setEditingRuleId(null);
    setFeedback({
      type: 'ok',
      text: `Regla "${rule.tier_label}" actualizada (${pct}% sobre neto, custodia ${warranty} h).`,
    });
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newRuleLabel.trim();
    if (label.length < 3) {
      setFeedback({ type: 'error', text: 'Define un nombre de tramo válido.' });
      return;
    }
    const minTickets = Math.max(0, Math.round(Number(newRuleMin) || 0));
    const maxTickets =
      newRuleMax.trim() === '' ? null : Math.max(minTickets, Math.round(Number(newRuleMax)));
    const pct = Math.min(95, Math.max(0, Number(newRulePercent) || 65));

    const nextRule: CommissionRuleRecord = {
      id: generateUuid(),
      organization_id: DEFAULT_ADMIN_ORG_ID,
      member_type: newRuleType,
      tier_label: label,
      min_monthly_tickets: minTickets,
      max_monthly_tickets: maxTickets,
      commission_percent: pct,
      min_rating_required: 4.2,
      warranty_hold_hours: 48,
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    onSaveCommissionRule(nextRule, true);
    setShowNewRule(false);
    setNewRuleLabel('');
    setFeedback({ type: 'ok', text: `Regla de comisión "${label}" creada.` });
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteSubmitting(true);
    setFeedback(null);
    setGeneratedInviteUrl(null);

    const res = await createDirectTeamInvite({
      fullName: inviteName.trim(),
      email: inviteEmail.trim().toLowerCase(),
      role: inviteRole,
      organizationId: DEFAULT_ADMIN_ORG_ID,
      actorRole,
    });

    setInviteSubmitting(false);
    if (!res.ok) {
      setFeedback({
        type: 'error',
        text: res.error || 'No se pudo generar la invitación de 72 h.',
      });
      return;
    }

    setGeneratedInviteUrl(res.inviteUrl ?? null);
    setInviteName('');
    setInviteEmail('');
    onAuditLog(
      `Generó invitación directa 72 h (${inviteRole}) para ${inviteEmail.trim().toLowerCase()}.`,
      `INV-${inviteRole.toUpperCase()}`
    );
    setFeedback({
      type: 'ok',
      text: `Invitación de un solo uso (72 h) lista para rol ${getRoleLabel(inviteRole)}.`,
    });
  };

  const handleRoleUpdate = async (
    member: OrganizationMember,
    nextRole: 'admin' | 'supervisor' | 'technician'
  ) => {
    if (!canChangeTeamMemberRole(actorRole, member.role, nextRole)) return;
    const updated = members.map((m) =>
      m.id === member.id ? { ...m, role: nextRole } : m
    );
    onMembersChange(updated);
    onAuditLog(
      `Cambió rol de ${member.email} a ${nextRole} desde Panel Ejecutivo /admin.`,
      member.email
    );
    await updateTeamMemberAccess({
      memberId: member.id,
      organizationId: member.organization_id,
      role: nextRole,
    });
    setFeedback({
      type: 'ok',
      text: `Rol de ${member.full_name} actualizado a ${getRoleLabel(nextRole)}.`,
    });
  };

  const handleStatusToggle = async (member: OrganizationMember) => {
    if (!canToggleTeamMemberStatus(actorRole, member.role)) return;
    const nextStatus = member.status === 'active' ? 'suspended' : 'active';
    const updated = members.map((m) =>
      m.id === member.id
        ? {
            ...m,
            status: nextStatus as OrganizationMember['status'],
            availability_status:
              nextStatus === 'suspended' ? ('offline' as const) : m.availability_status,
            accepting_requests:
              nextStatus === 'suspended' ? false : m.accepting_requests,
          }
        : m
    );
    onMembersChange(updated);
    onAuditLog(
      `${nextStatus === 'suspended' ? 'Suspendió' : 'Reactivó'} acceso de ${member.email} desde /admin.`,
      member.email
    );
    await updateTeamMemberAccess({
      memberId: member.id,
      organizationId: member.organization_id,
      status: nextStatus,
    });
    setFeedback({
      type: 'ok',
      text: `Estado de ${member.full_name}: ${
        nextStatus === 'active' ? 'Activo' : 'Suspendido'
      }.`,
    });
  };

  const sanctionAlerts = useMemo(
    () => evaluateTechnicianSanctionAlerts(members, tickets, policyInfractions),
    [members, tickets, policyInfractions]
  );

  const handleSubmitSanction = async (member: OrganizationMember) => {
    const cleanReason = sanctionReason.trim();
    if (cleanReason.length < 6) {
      setFeedback({
        type: 'error',
        text: 'Ingresa un motivo documentado de al menos 6 caracteres para registrar la sanción en auditoría.',
      });
      return;
    }
    setSanctionSubmitting(true);
    const result = await onApplySanction?.(member.id, sanctionAction, cleanReason);
    setSanctionSubmitting(false);

    if (result && !result.ok) {
      setFeedback({
        type: 'error',
        text: result.error || 'No se pudo aplicar la sanción.',
      });
      return;
    }

    const actionText =
      sanctionAction === 'warn'
        ? 'Advertencia formal'
        : sanctionAction === 'suspend_offers'
          ? 'Suspensión de ofertas de despacho'
          : 'Baneo permanente de cuenta';
    setFeedback({
      type: 'ok',
      text: `${actionText} aplicada a ${member.full_name} y registrada de forma inmutable en audit_logs.`,
    });
    setSanctionTargetId(null);
    setSanctionReason('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#0B1528] tracking-tight">
          Comisiones Diferenciadas por Rol y Gobierno de Accesos RBAC
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Configura porcentajes sobre ingreso neto según tipo de miembro (<code>internal</code>, <code>freelancer</code>, <code>network</code>) y administra permisos del equipo.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold hover:underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Simulador de Reparto Neto en Vivo */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2">
          <Sliders className="h-5 w-5 text-[#2563EB]" />
          <h3 className="text-base font-bold text-[#0B1528]">
            Simulador de Reparto Neto (Bruto → Pasarela → Neto → Técnico / Plataforma)
          </h3>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="split-gross" className="block text-xs font-semibold text-slate-700">
              Monto Bruto (USD)
            </label>
            <select
              id="split-gross"
              value={simGross}
              onChange={(e) => setSimGross(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
            >
              <option value={15}>Express ($15 USD)</option>
              <option value={29}>Optimización ($29 USD)</option>
              <option value={39}>Avanzado / Pyme Esencial ($39 USD)</option>
              <option value={79}>Pyme Corporativo ($79 USD)</option>
            </select>
          </div>

          <div>
            <label htmlFor="split-gateway" className="block text-xs font-semibold text-slate-700">
              Pasarela
            </label>
            <select
              id="split-gateway"
              value={simGateway}
              onChange={(e) => setSimGateway(e.target.value as PaymentGateway)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
            >
              <option value="stripe">Stripe (2.9% + $0.30)</option>
              <option value="google_pay">Google Pay (2.9% + $0.30)</option>
              <option value="paypal">PayPal (5.4% + $0.30)</option>
            </select>
          </div>

          <div>
            <label htmlFor="split-member-type" className="block text-xs font-semibold text-slate-700">
              Tipo de especialista
            </label>
            <select
              id="split-member-type"
              value={simMemberType}
              onChange={(e) => setSimMemberType(e.target.value as MemberTierType)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
            >
              <option value="freelancer">Freelancer Invitado (65%–85%)</option>
              <option value="internal">Técnico Interno (Bono variable)</option>
              <option value="network">Red Global Desborde</option>
            </select>
          </div>

          <div>
            <label htmlFor="split-volume" className="block text-xs font-semibold text-slate-700">
              Tickets resueltos en el mes
            </label>
            <input
              id="split-volume"
              type="number"
              min={0}
              max={1000}
              value={simMonthlyTickets}
              onChange={(e) => setSimMonthlyTickets(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-600">Bruto Cobrado</p>
            <p className="mt-1 text-lg font-bold text-[#0B1528]">
              ${netSplit.grossUsd.toFixed(2)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-600">Comisión Pasarela</p>
            <p className="mt-1 text-lg font-bold text-rose-700">
              -${netSplit.gatewayFeeUsd.toFixed(2)}
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
            <p className="text-xs text-blue-800">Base Neta</p>
            <p className="mt-1 text-lg font-bold text-blue-950">
              ${netSplit.netAmountUsd.toFixed(2)}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-xs text-emerald-800">
              Pago Técnico ({netSplit.commissionPercent}%)
            </p>
            <p className="mt-1 text-lg font-bold text-emerald-950">
              ${netSplit.technicianNetUsd.toFixed(2)}
            </p>
            <p className="text-[11px] text-emerald-800 truncate">{netSplit.tierLabel}</p>
          </div>
          <div className="rounded-lg border border-slate-300 bg-[#0B1528] p-3 text-white">
            <p className="text-xs text-slate-300">Margen Plataforma</p>
            <p className="mt-1 text-lg font-bold text-white">
              ${netSplit.platformNetUsd.toFixed(2)}
            </p>
            <p className="text-[11px] text-emerald-300">
              Custodia {netSplit.warrantyHoldHours} h
            </p>
          </div>
        </div>
      </section>

      {/* Matriz Editable de Comisiones */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Percent className="h-5 w-5 text-[#10B981]" />
            <div>
              <h3 className="text-base font-bold text-[#0B1528]">
                Matriz de Reglas de Comisión (<code>commission_rules</code>)
              </h3>
              <p className="text-xs text-slate-600">
                Edita porcentaje sobre neto, calificación mínima y horas de custodia por tipo de miembro.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'freelancer', 'internal', 'network'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setMemberTypeFilter(t)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                  memberTypeFilter === t
                    ? 'bg-[#0B1528] text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {t === 'all' ? 'Todos' : getMemberTypeLabel(t)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowNewRule((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" /> Tramo
            </button>
          </div>
        </div>

        {showNewRule && (
          <form
            onSubmit={handleCreateRule}
            className="grid grid-cols-1 gap-3 rounded-lg border border-blue-200 bg-blue-50/40 p-4 sm:grid-cols-2 lg:grid-cols-6"
          >
            <div>
              <label htmlFor="nr-type" className="block text-xs font-semibold text-slate-700">
                Tipo
              </label>
              <select
                id="nr-type"
                value={newRuleType}
                onChange={(e) => setNewRuleType(e.target.value as MemberTierType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="freelancer">Freelancer</option>
                <option value="internal">Interno</option>
                <option value="network">Red Global</option>
              </select>
            </div>
            <div className="lg:col-span-2">
              <label htmlFor="nr-label" className="block text-xs font-semibold text-slate-700">
                Nombre del tramo
              </label>
              <input
                id="nr-label"
                type="text"
                required
                value={newRuleLabel}
                onChange={(e) => setNewRuleLabel(e.target.value)}
                placeholder="Ej. Red Global · Partner Gold"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="nr-min" className="block text-xs font-semibold text-slate-700">
                Mín. – Máx.
              </label>
              <div className="mt-1 flex gap-1">
                <input
                  id="nr-min"
                  type="number"
                  min={0}
                  value={newRuleMin}
                  onChange={(e) => setNewRuleMin(e.target.value)}
                  className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                />
                <input
                  aria-label="Máximo mensual"
                  type="number"
                  min={0}
                  placeholder="∞"
                  value={newRuleMax}
                  onChange={(e) => setNewRuleMax(e.target.value)}
                  className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                />
              </div>
            </div>
            <div>
              <label htmlFor="nr-pct" className="block text-xs font-semibold text-slate-700">
                % sobre neto
              </label>
              <input
                id="nr-pct"
                type="number"
                min={0}
                max={95}
                value={newRulePercent}
                onChange={(e) => setNewRulePercent(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full rounded-lg bg-[#0B1528] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Agregar
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 pr-3">Tipo Miembro</th>
                <th className="py-2.5 px-3">Tramo</th>
                <th className="py-2.5 px-3">Volumen Mensual</th>
                <th className="py-2.5 px-3">% Neto</th>
                <th className="py-2.5 px-3">Rating mín.</th>
                <th className="py-2.5 px-3">Custodia</th>
                <th className="py-2.5 pl-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRules.map((rule) => {
                const isEditing = editingRuleId === rule.id;
                return (
                  <tr key={rule.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 text-xs font-semibold text-slate-700">
                      {getMemberTypeLabel(rule.member_type)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[#0B1528]">
                      {rule.tier_label}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-700">
                      {rule.min_monthly_tickets} –{' '}
                      {rule.max_monthly_tickets === null ? '∞' : rule.max_monthly_tickets}
                    </td>
                    <td className="py-2.5 px-3">
                      {isEditing ? (
                        <input
                          aria-label="Porcentaje sobre neto"
                          type="number"
                          min={0}
                          max={95}
                          value={editPercent}
                          onChange={(e) => setEditPercent(e.target.value)}
                          className="w-16 rounded border border-blue-400 px-2 py-1 text-xs font-bold"
                        />
                      ) : (
                        <span className="font-bold text-emerald-800">
                          {rule.commission_percent}%
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      {isEditing ? (
                        <input
                          aria-label="Rating mínimo"
                          type="number"
                          min={1}
                          max={5}
                          step="0.1"
                          value={editMinRating}
                          onChange={(e) => setEditMinRating(e.target.value)}
                          className="w-16 rounded border border-blue-400 px-2 py-1 text-xs"
                        />
                      ) : (
                        `${rule.min_rating_required.toFixed(1)} ★`
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      {isEditing ? (
                        <input
                          aria-label="Horas de custodia"
                          type="number"
                          min={0}
                          value={editWarrantyHours}
                          onChange={(e) => setEditWarrantyHours(e.target.value)}
                          className="w-16 rounded border border-blue-400 px-2 py-1 text-xs"
                        />
                      ) : (
                        `${rule.warranty_hold_hours} h`
                      )}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => saveEditedRule(rule)}
                            className="rounded-md bg-[#10B981] px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRuleId(null)}
                            className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => startEditingRule(rule)}
                            className="text-xs font-semibold text-[#2563EB] hover:underline"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleRuleActive(rule.id)}
                            className={`rounded border px-2 py-0.5 text-xs font-medium ${
                              rule.is_active
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-slate-300 bg-slate-100 text-slate-600'
                            }`}
                          >
                            {rule.is_active ? 'Activa' : 'Inactiva'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Gestión de Equipo Administrativo & RBAC */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-[#2563EB]" />
          <div>
            <h3 className="text-base font-bold text-[#0B1528]">
              Control de Accesos y Miembros de Organización (RBAC)
            </h3>
            <p className="text-xs text-slate-600">
              Invita administradores, supervisores o técnicos con enlace de 72 h. La cuenta <code>owner</code> está protegida contra degradación o suspensión.
            </p>
          </div>
        </div>

        {/* Invitación rápida 72 h */}
        <form
          onSubmit={handleInviteSubmit}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div>
            <label htmlFor="rbac-inv-name" className="block text-xs font-semibold text-slate-700">
              Nombre completo
            </label>
            <input
              id="rbac-inv-name"
              type="text"
              required
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Ej. Laura Gómez"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="rbac-inv-email" className="block text-xs font-semibold text-slate-700">
              Correo corporativo
            </label>
            <input
              id="rbac-inv-email"
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="laura@empresa.com"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="rbac-inv-role" className="block text-xs font-semibold text-slate-700">
              Rol asignado
            </label>
            <select
              id="rbac-inv-role"
              value={inviteRole}
              onChange={(e) =>
                setInviteRole(e.target.value as 'admin' | 'supervisor' | 'technician')
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="admin">Administrador (/admin + Operaciones)</option>
              <option value="supervisor">Supervisor (Operaciones / SLA)</option>
              <option value="technician">Técnico Especialista</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={inviteSubmitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B1528] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" />
              {inviteSubmitting ? 'Generando...' : 'Invitar (72 h)'}
            </button>
          </div>
        </form>

        {generatedInviteUrl && (
          <div className="flex flex-col gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-blue-900">
                Enlace único de activación (válido 72 horas):
              </p>
              <p className="truncate font-mono text-xs text-blue-800">
                {generatedInviteUrl}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(generatedInviteUrl);
                setCopiedUrl(true);
                setTimeout(() => setCopiedUrl(false), 2000);
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedUrl ? 'Copiado' : 'Copiar enlace'}
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 pr-3">Miembro</th>
                <th className="py-2.5 px-3">Modalidad</th>
                <th className="py-2.5 px-3">Rol RBAC</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 pl-3 text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {members.map((member) => {
                const isSelf =
                  member.email.toLowerCase() === currentUser.email.toLowerCase();
                const canChangeRole =
                  !isSelf &&
                  canChangeTeamMemberRole(actorRole, member.role, 'technician');
                const canToggleStatus =
                  !isSelf && canToggleTeamMemberStatus(actorRole, member.role);

                return (
                  <tr key={member.id} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-[#0B1528]">
                        {member.full_name}{' '}
                        {isSelf && (
                          <span className="ml-1 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                            Tú
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">{member.email}</p>
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-700">
                      {getMemberTypeLabel(member.member_type)}
                    </td>
                    <td className="py-3 px-3">
                      {canChangeRole ? (
                        <select
                          aria-label={`Cambiar rol de ${member.full_name}`}
                          value={member.role}
                          onChange={(e) =>
                            void handleRoleUpdate(
                              member,
                              e.target.value as 'admin' | 'supervisor' | 'technician'
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                        >
                          <option value="admin">Admin</option>
                          <option value="supervisor">Supervisor</option>
                          <option value="technician">Técnico</option>
                        </select>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">
                          <Users className="h-3 w-3" />
                          {getRoleLabel(member.role)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                          member.status === 'active'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-rose-200 bg-rose-50 text-rose-800'
                        }`}
                      >
                        {member.status === 'active' ? 'Activo' : 'Suspendido'}
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-right">
                      {canToggleStatus ? (
                        <button
                          type="button"
                          onClick={() => void handleStatusToggle(member)}
                          className={`rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                            member.status === 'active'
                              ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          {member.status === 'active' ? 'Suspender' : 'Reactivar'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Protegido</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Ranking Interno Top 5 / Top 10 */}
      <InternalSpecialistRankingCard
        members={members}
        tickets={tickets}
        defaultLimit={10}
        contextLabel="Ranking ejecutivo interno · Exclusivo para /admin y /dashboard"
      />

      {/* Motor de Sanciones, Alertas Preventivas y Registro Anti-Desintermediación */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-600" />
            <div>
              <h3 className="text-base font-bold text-[#0B1528]">
                Gobernanza Disciplinaria: Alertas Preventivas, Sanciones y Baneo
              </h3>
              <p className="text-xs text-slate-600">
                Detecta automáticamente ≥ 2 reembolsos/disputas consecutivas, rating &lt; 4.2★ o infracciones anti-desintermediación del chat.
              </p>
            </div>
          </div>
          <span className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800">
            {sanctionAlerts.length} alerta(s) preventiva(s) · {policyInfractions.length} incidente(s) chat
          </span>
        </div>

        {/* Alertas Preventivas de Desempeño / Cumplimiento */}
        {sanctionAlerts.length === 0 ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-4 py-4 text-xs text-emerald-900">
            Todos los especialistas cumplen actualmente con los umbrales de calidad (≥ 4.2★, menos de 2 disputas consecutivas y 0 infracciones abiertas).
          </div>
        ) : (
          <div className="space-y-3">
            {sanctionAlerts.map((alert) => {
              const targetMember = members.find((m) => m.id === alert.memberId);
              const isSelf =
                targetMember?.email.toLowerCase() === currentUser.email.toLowerCase();
              const isOpenForm = sanctionTargetId === alert.memberId;

              return (
                <div
                  key={alert.memberId}
                  className={`rounded-xl border p-4 ${
                    alert.severity === 'high'
                      ? 'border-rose-200 bg-rose-50/40'
                      : 'border-amber-200 bg-amber-50/40'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <AlertTriangle
                          className={`h-4 w-4 ${
                            alert.severity === 'high' ? 'text-rose-600' : 'text-amber-600'
                          }`}
                        />
                        <span className="font-bold text-[#0B1528] text-sm">
                          {alert.fullName}
                        </span>
                        <span className="text-xs text-slate-500">{alert.email}</span>
                        {alert.sanctionLevel !== 'none' && (
                          <span className="rounded bg-[#0B1528] px-2 py-0.5 text-[11px] font-semibold text-white">
                            Estado: {alert.sanctionLevel}
                          </span>
                        )}
                      </div>
                      <ul className="list-disc pl-5 text-xs text-slate-700 space-y-0.5">
                        {alert.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>

                    {targetMember && !isSelf && targetMember.role !== 'owner' && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setSanctionTargetId(alert.memberId);
                            setSanctionAction('warn');
                            setSanctionReason(alert.reasons[0] ?? '');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Advertencia
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSanctionTargetId(alert.memberId);
                            setSanctionAction('suspend_offers');
                            setSanctionReason(alert.reasons.join(' · '));
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-50"
                        >
                          <PauseCircle className="h-3.5 w-3.5" />
                          Suspender ofertas
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSanctionTargetId(alert.memberId);
                            setSanctionAction('ban');
                            setSanctionReason(alert.reasons.join(' · '));
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Banear cuenta
                        </button>
                      </div>
                    )}
                  </div>

                  {isOpenForm && targetMember && (
                    <div className="mt-3 flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        aria-label="Motivo de la sanción"
                        value={sanctionReason}
                        onChange={(e) => setSanctionReason(e.target.value)}
                        placeholder="Describe el motivo documentado (se guarda en audit_logs)"
                        className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={sanctionSubmitting}
                          onClick={() => void handleSubmitSanction(targetMember)}
                          className="rounded-lg bg-[#0B1528] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {sanctionSubmitting
                            ? 'Aplicando...'
                            : `Confirmar (${
                                sanctionAction === 'warn'
                                  ? 'Advertencia'
                                  : sanctionAction === 'suspend_offers'
                                    ? 'Suspender ofertas'
                                    : 'Banear'
                              })`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSanctionTargetId(null)}
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Registro de Alertas Anti-Desintermediación del Chat */}
        <div className="border-t border-slate-100 pt-4">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Registro de Intentos Bloqueados en Chat (<code>policy_infractions</code>)
          </h4>
          {policyInfractions.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">
              No se han detectado intentos de desintermediación ni solicitudes de contraseñas en el chat técnico.
            </p>
          ) : (
            <div className="mt-2.5 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Ticket</th>
                    <th className="py-2 px-3">Emisor</th>
                    <th className="py-2 px-3">Tipo de Bloqueo</th>
                    <th className="py-2 px-3">Extracto Redactado</th>
                    <th className="py-2 pl-3 text-right">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {policyInfractions.slice(0, 15).map((inf) => (
                    <tr key={inf.id} className="hover:bg-slate-50/70">
                      <td className="py-2 pr-3 font-mono font-semibold text-[#0B1528]">
                        {inf.ticket_code}
                      </td>
                      <td className="py-2 px-3 text-slate-800">
                        {inf.sender_label} ({inf.sender_role})
                      </td>
                      <td className="py-2 px-3">
                        <span className="rounded bg-rose-50 px-2 py-0.5 font-semibold text-rose-800 border border-rose-200">
                          {getInfractionTypeLabel(inf.infraction_type)}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-600 max-w-xs truncate">
                        {inf.redacted_excerpt}
                      </td>
                      <td className="py-2 pl-3 text-right text-slate-500">
                        {new Date(inf.created_at).toLocaleString('es-ES', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Zona de Peligro · Reinicio Total de Plataforma (exclusivo Owner / Admin activos) */}
      {canUseDangerZone && (
        <section
          data-testid="platform-danger-zone"
          className="rounded-xl border border-rose-200 bg-rose-50/35 p-5 shadow-xs"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-700">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-rose-950">
                    Zona de Peligro · Reinicio de Plataforma
                  </h3>
                  <span className="rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                    Solo Owner / Admin
                  </span>
                </div>
                <p className="mt-1 text-xs text-rose-900/85 leading-relaxed">
                  Elimina datos operativos, pruebas, tickets, chats, liquidaciones, solicitudes técnicas, analítica y organizaciones secundarias para iniciar en <span className="font-mono font-semibold">00</span> real. Tu cuenta <code className="font-mono">Owner</code>, la organización HQ y el catálogo de tarifas permanecen intactos.
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="open-platform-reset-btn"
              onClick={() => {
                setResetPhrase('');
                setClearStorageKyc(false);
                setResetError(null);
                setResetModalOpen(true);
              }}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-800 transition hover:bg-rose-600 hover:text-white hover:border-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Limpiar datos de la plataforma
            </button>
          </div>
        </section>
      )}

      {/* Modal de Confirmación Destructiva · Reinicio Total */}
      {resetModalOpen && canUseDangerZone && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="platform-reset-modal-title"
          onClick={() => {
            if (!resetSubmitting) setResetModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-rose-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-rose-100 bg-rose-50/70 px-5 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h4
                    id="platform-reset-modal-title"
                    className="text-base font-bold text-[#0B1528]"
                  >
                    Confirmar limpieza total de la plataforma
                  </h4>
                  <p className="text-xs text-rose-900">
                    Acción irreversible en base de datos · Quedará registrada en auditoría
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={resetSubmitting}
                onClick={() => setResetModalOpen(false)}
                aria-label="Cerrar confirmación de limpieza"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-900 disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleConfirmPlatformReset(e)} className="p-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-rose-900">
                    Se eliminará permanentemente
                  </p>
                  <ul className="mt-2 space-y-1 text-xs text-slate-700 list-disc pl-4">
                    <li>Tickets, chats de soporte y sesiones remotas</li>
                    <li>Pagos, liquidaciones de prueba y dispositivos</li>
                    <li>Solicitudes de incorporación técnica y leads</li>
                    <li>Infracciones de chat, analítica e interacciones IA</li>
                    <li>Organizaciones secundarias y cuentas no-Owner</li>
                  </ul>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">
                    Se conservará intacto
                  </p>
                  <ul className="mt-2 space-y-1 text-xs text-slate-700 list-disc pl-4">
                    <li>Tu credencial y sesión activa <code className="font-mono font-semibold">Owner</code></li>
                    <li>Organización principal HQ (créditos IA en 0)</li>
                    <li>Catálogo de tarifas, planes y reglas de comisión</li>
                    <li>Registro único inmutable de esta limpieza</li>
                  </ul>
                </div>
              </div>

              <label
                htmlFor="reset-clear-kyc-checkbox"
                className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 cursor-pointer"
              >
                <input
                  id="reset-clear-kyc-checkbox"
                  type="checkbox"
                  checked={clearStorageKyc}
                  onChange={(e) => setClearStorageKyc(e.target.checked)}
                  disabled={resetSubmitting}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                />
                <span>
                  Vaciar también archivos de prueba del bucket KYC (<code className="font-mono font-semibold">kyc-documents</code>)
                </span>
              </label>

              <div>
                <label
                  htmlFor="platform-reset-phrase-input"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Para habilitar el reinicio, escribe exactamente{' '}
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-rose-800">
                    {PLATFORM_RESET_CONFIRMATION_PHRASE}
                  </span>
                </label>
                <input
                  id="platform-reset-phrase-input"
                  data-testid="platform-reset-phrase-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={resetPhrase}
                  onChange={(e) => setResetPhrase(e.target.value)}
                  disabled={resetSubmitting}
                  placeholder={PLATFORM_RESET_CONFIRMATION_PHRASE}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-200"
                />
              </div>

              {resetError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
                >
                  {resetError}
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={resetSubmitting}
                  onClick={() => setResetModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="confirm-platform-reset-btn"
                  disabled={!isValidPlatformResetPhrase(resetPhrase) || resetSubmitting}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {resetSubmitting ? 'Limpiando plataforma...' : 'Confirmar limpieza total'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
