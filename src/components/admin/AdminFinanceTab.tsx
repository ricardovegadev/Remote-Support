import React, { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  CreditCard,
  DollarSign,
  Download,
  Filter,
  Landmark,
  Radio,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AuditLogEntry,
  OrganizationMember,
  PaymentGateway,
  PaymentStatus,
  RemoteSessionRecord,
  SupportTicket,
  TechnicianPayoutRecord,
  TicketMessage,
} from '../../types/support';
import {
  buildChargebackEvidencePackage,
  computeAdminFinancialSummary,
  computeWorkforceUtilization,
} from '../../utils/adminLogic';
import {
  formatElapsedSessionDuration,
  getPaymentStatusLabel,
  getServiceTierPriceUsd,
} from '../../utils/ticketLogic';

interface AdminFinanceTabProps {
  tickets: SupportTicket[];
  payouts: TechnicianPayoutRecord[];
  members: OrganizationMember[];
  messages?: TicketMessage[];
  sessions?: RemoteSessionRecord[];
  auditLogs?: AuditLogEntry[];
  onSettleTechnicianBatch: (technicianId: string, technicianName: string, batchRef: string) => void;
}

const GATEWAY_LABELS: Record<PaymentGateway | 'all', string> = {
  all: 'Todas las pasarelas',
  stripe: 'Stripe',
  google_pay: 'Google Pay',
  paypal: 'PayPal',
  sandbox: 'Sandbox / Pruebas',
};

const STATUS_BADGE: Record<PaymentStatus, string> = {
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  authorized: 'bg-blue-50 text-blue-800 border-blue-200',
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  voided: 'bg-slate-100 text-slate-700 border-slate-300',
  refunded: 'bg-rose-50 text-rose-800 border-rose-200',
};

export const AdminFinanceTab: React.FC<AdminFinanceTabProps> = ({
  tickets,
  payouts,
  members,
  messages = [],
  sessions = [],
  auditLogs = [],
  onSettleTechnicianBatch,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [gatewayFilter, setGatewayFilter] = useState<'all' | PaymentGateway>('all');
  const [settlingTechId, setSettlingTechId] = useState<string | null>(null);
  const [batchReferenceInput, setBatchReferenceInput] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const summary = useMemo(
    () => computeAdminFinancialSummary(tickets, payouts),
    [tickets, payouts]
  );

  const workforce = useMemo(
    () => computeWorkforceUtilization(members),
    [members]
  );

  const activeRemoteSessions = useMemo(
    () =>
      tickets
        .filter((t) => t.status === 'ready_to_connect' || t.status === 'in_progress')
        .slice(0, 8),
    [tickets]
  );

  const filteredPayments = useMemo(
    () =>
      tickets
        .filter((t) =>
          statusFilter === 'all' ? true : t.payment_status === statusFilter
        )
        .filter((t) =>
          gatewayFilter === 'all'
            ? true
            : (t.payment_gateway ?? 'stripe') === gatewayFilter
        )
        .slice(0, 30),
    [tickets, statusFilter, gatewayFilter]
  );

  const handleConfirmSettlement = (techId: string, techName: string) => {
    const cleanRef =
      batchReferenceInput.trim() ||
      `TRANSF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
    onSettleTechnicianBatch(techId, techName, cleanRef);
    setSettlingTechId(null);
    setBatchReferenceInput('');
    setFeedbackMessage(
      `Lote liquidado (paid_out) para ${techName} con referencia ${cleanRef}. Registrado en auditoría.`
    );
  };

  const handleDownloadEvidence = (ticket: SupportTicket) => {
    const pkg = buildChargebackEvidencePackage(ticket, messages, sessions, auditLogs);
    const blob = new Blob([JSON.stringify(pkg, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `evidencia-disputa-${ticket.ticket_code}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFeedbackMessage(
      `Evidencia anti-contracargo descargada para ${ticket.ticket_code} (JSON).`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-[#0B1528] tracking-tight">
            Finanzas Ejecutivas y Operación en Vivo
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Consolidado real de cobros capturados, pre-autorizaciones, comisiones de pasarela, utilidad neta y tesorería semanal.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
          <ShieldCheck className="h-4 w-4 text-[#10B981]" />
          <span>Base ADR-06: Comisiones sobre Neto · Custodia 48 h</span>
        </div>
      </div>

      {feedbackMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#10B981]" />
            <span>{feedbackMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="text-xs font-semibold text-emerald-800 hover:underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* KPI Financieros */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Ingresos Pagados</span>
            <DollarSign className="h-4 w-4 text-[#10B981]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B1528]">
            ${summary.grossPaidUsd.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {summary.paidTicketsCount} tickets capturados (<code>paid</code>)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Pre-autorizados</span>
            <CreditCard className="h-4 w-4 text-[#2563EB]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B1528]">
            ${summary.authorizedHoldUsd.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {summary.authorizedTicketsCount} retenciones activas (<code>authorized</code>)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Comisiones Pasarela</span>
            <Landmark className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B1528]">
            ${summary.gatewayFeesUsd.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Stripe / Google Pay / PayPal
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-emerald-800">
            <span>Utilidad Neta Plataforma</span>
            <Activity className="h-4 w-4 text-[#10B981]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-950">
            ${summary.platformNetProfitUsd.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-emerald-800">
            Margen neto tras pasarela y pagos
          </p>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-blue-900">
            <span>Cuentas por Pagar</span>
            <Wallet className="h-4 w-4 text-[#2563EB]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[#0B1528]">
            ${summary.totalAccountsPayableUsd.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-700">
            <span className="font-semibold text-emerald-800">
              ${summary.availablePayableUsd.toFixed(2)} listo
            </span>{' '}
            · ${summary.pendingValidationPayableUsd.toFixed(2)} en 48 h
          </p>
        </div>
      </div>

      {/* Operación en tiempo real: Disponibilidad + Sesiones activas */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#2563EB]" />
              <h3 className="text-base font-bold text-[#0B1528]">
                Disponibilidad de Fuerza Técnica
              </h3>
            </div>
            <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
              Ocupación: {workforce.occupancyPercent}%
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-xs font-medium text-emerald-800">Disponible</p>
              <p className="mt-1 text-xl font-bold text-emerald-950">
                {workforce.available}
              </p>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
              <p className="text-xs font-medium text-blue-800">Ocupado</p>
              <p className="mt-1 text-xl font-bold text-blue-950">
                {workforce.busy}
              </p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-medium text-amber-800">Pausado</p>
              <p className="mt-1 text-xl font-bold text-amber-950">
                {workforce.paused}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-600">Desconectado</p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {workforce.offline}
              </p>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Capacidad en línea ({workforce.available + workforce.busy} especialistas)</span>
              <span>{workforce.activeMembers} activos de {workforce.totalMembers}</span>
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#2563EB] transition-all"
                style={{ width: `${workforce.occupancyPercent}%` }}
              />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className="h-5 w-5 text-[#10B981]" />
              <h3 className="text-base font-bold text-[#0B1528]">
                Sesiones Remotas Activas
              </h3>
            </div>
            <span className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
              {activeRemoteSessions.length} en curso
            </span>
          </div>

          {activeRemoteSessions.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
              No hay sesiones remotas en estado <code>ready_to_connect</code> o{' '}
              <code>in_progress</code> en este momento.
            </div>
          ) : (
            <div className="mt-4 space-y-2.5 max-h-56 overflow-y-auto pr-1">
              {activeRemoteSessions.map((session) => (
                <div
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0B1528] truncate">
                      {session.ticket_code} · {session.client_name}
                    </p>
                    <p className="text-xs text-slate-600 truncate">
                      Especialista: {session.assigned_technician_name || 'Sin asignar'} · {session.os_type}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">
                      <Clock className="h-3 w-3" />
                      {formatElapsedSessionDuration(session.claimed_at ?? session.created_at)}
                    </span>
                    <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-xs font-medium text-slate-800">
                      {session.status === 'in_progress' ? 'En sesión' : 'Listo'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Cuentas por Pagar por Técnico */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-bold text-[#0B1528]">
              Cuentas por Pagar por Especialista (Tesorería Semanal)
            </h3>
            <p className="text-xs text-slate-600">
              Separa saldo en custodia de garantía 48 h frente a saldo disponible para liquidar en lote (<code>paid_out</code>).
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-700">
            Liquidado histórico: ${summary.paidOutTotalUsd.toFixed(2)} USD
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 pr-4">Especialista</th>
                <th className="py-2.5 px-3">En validación 48 h</th>
                <th className="py-2.5 px-3">Listo para liquidar</th>
                <th className="py-2.5 px-3">Liquidado (paid_out)</th>
                <th className="py-2.5 pl-3 text-right">Acción de Tesorería</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summary.byTechnician.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                    Aún no existen liquidaciones de técnicos registradas.
                  </td>
                </tr>
              ) : (
                summary.byTechnician.map((group) => (
                  <tr key={group.technicianId} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-4 font-semibold text-[#0B1528]">
                      {group.technicianName}
                    </td>
                    <td className="py-3 px-3 text-amber-800 font-medium">
                      ${group.pendingValidationUsd.toFixed(2)}{' '}
                      <span className="text-xs text-slate-500">
                        ({group.pendingValidationCount})
                      </span>
                    </td>
                    <td className="py-3 px-3 text-emerald-800 font-bold">
                      ${group.availableUsd.toFixed(2)}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        ({group.availableCount})
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-700">
                      ${group.paidOutUsd.toFixed(2)}{' '}
                      <span className="text-xs text-slate-500">
                        ({group.paidOutCount})
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-right">
                      {settlingTechId === group.technicianId ? (
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <label className="sr-only" htmlFor={`ref-${group.technicianId}`}>
                            Referencia de transferencia
                          </label>
                          <input
                            id={`ref-${group.technicianId}`}
                            type="text"
                            value={batchReferenceInput}
                            onChange={(e) => setBatchReferenceInput(e.target.value)}
                            placeholder="Ref. transferencia (ej. ACH-8821)"
                            className="w-48 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#2563EB] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleConfirmSettlement(
                                group.technicianId,
                                group.technicianName
                              )
                            }
                            className="rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
                          >
                            Confirmar pago
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSettlingTechId(null);
                              setBatchReferenceInput('');
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={group.availableUsd <= 0}
                          onClick={() => {
                            setSettlingTechId(group.technicianId);
                            setBatchReferenceInput(
                              `LOTE-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`
                            );
                          }}
                          className="rounded-lg bg-[#0B1528] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Liquidar lote (paid_out)
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Historial de Pagos */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-bold text-[#0B1528]">
              Historial de Pagos y Pre-Autorizaciones
            </h3>
            <p className="text-xs text-slate-600">
              Filtra transacciones reales por estado financiero y pasarela de pago.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <Filter className="h-3.5 w-3.5" />
              <label htmlFor="admin-payment-status-filter" className="sr-only">
                Filtrar por estado de pago
              </label>
              <select
                id="admin-payment-status-filter"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | PaymentStatus)
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#2563EB] focus:outline-none"
              >
                <option value="all">Todos los estados</option>
                <option value="paid">Pagado (paid)</option>
                <option value="authorized">Pre-autorizado (authorized)</option>
                <option value="voided">Anulado (voided)</option>
                <option value="refunded">Reembolsado (refunded)</option>
                <option value="pending">Pendiente (pending)</option>
              </select>
            </div>

            <label htmlFor="admin-payment-gateway-filter" className="sr-only">
              Filtrar por pasarela
            </label>
            <select
              id="admin-payment-gateway-filter"
              value={gatewayFilter}
              onChange={(e) =>
                setGatewayFilter(e.target.value as 'all' | PaymentGateway)
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#2563EB] focus:outline-none"
            >
              {Object.entries(GATEWAY_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 pr-3">Ticket</th>
                <th className="py-2.5 px-3">Cliente</th>
                <th className="py-2.5 px-3">Plan / Tarifa</th>
                <th className="py-2.5 px-3">Pasarela</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3 text-right">Monto USD</th>
                <th className="py-2.5 pl-3 text-right">Disputas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPayments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-sm text-slate-500">
                    No se encontraron transacciones con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredPayments.map((ticket) => {
                  const amount = getServiceTierPriceUsd(ticket.service_tier);
                  const gw = ticket.payment_gateway ?? 'stripe';
                  return (
                    <tr key={ticket.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-[#0B1528]">
                        {ticket.ticket_code}
                      </td>
                      <td className="py-2.5 px-3 text-slate-800">
                        {ticket.client_name}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {ticket.service_tier}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-medium text-slate-700">
                        {GATEWAY_LABELS[gw]}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[ticket.payment_status]}`}
                        >
                          {getPaymentStatusLabel(ticket.payment_status)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-[#0B1528]">
                        ${amount.toFixed(2)}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDownloadEvidence(ticket)}
                          title="Exportar evidencia de disputa (JSON)"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#0B1528] hover:bg-slate-50"
                        >
                          <Download className="h-3 w-3 text-[#2563EB]" />
                          Evidencia JSON
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
