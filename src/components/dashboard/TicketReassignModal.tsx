import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { OrganizationMember, SupportTicket } from '../../types/support';
import {
  HANDOVER_NOTES_MIN_LENGTH,
  validateHandoverNotes,
} from '../../utils/ticketLogic';

export interface TicketReassignPayload {
  ticketId: string;
  nextTechId: string | null;
  nextTechName: string | null;
  nextTechSpecialty: string | null;
  handoverNotes: string;
}

export interface TicketReassignResult {
  ok: boolean;
  error?: string;
  summary?: string;
}

interface TicketReassignModalProps {
  ticket: SupportTicket;
  members: OrganizationMember[];
  onClose: () => void;
  onConfirm: (payload: TicketReassignPayload) => Promise<TicketReassignResult>;
}

const QUEUE_OPTION_VALUE = '__priority_queue__';

export function TicketReassignModal({
  ticket,
  members,
  onClose,
  onConfirm,
}: TicketReassignModalProps) {
  const currentAssigneeId =
    ticket.assigned_technician_id ?? ticket.assigned_to ?? null;

  const eligibleSpecialists = useMemo(() => {
    return members.filter((member) => {
      if (member.status !== 'active') return false;
      const candidateId = member.user_id ?? member.id;
      if (!candidateId) return false;
      if (currentAssigneeId && candidateId === currentAssigneeId) return false;
      return true;
    });
  }, [members, currentAssigneeId]);

  const [selectedTarget, setSelectedTarget] = useState<string>(() => {
    const first = eligibleSpecialists[0];
    if (first) return first.user_id ?? first.id;
    return QUEUE_OPTION_VALUE;
  });
  const [handoverNotes, setHandoverNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  const trimmedLength = handoverNotes.trim().length;
  const isReturningToQueue = selectedTarget === QUEUE_OPTION_VALUE;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const validation = validateHandoverNotes(handoverNotes);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    if (isReturningToQueue && !currentAssigneeId) {
      setError(
        'Este ticket ya se encuentra en la cola prioritaria. Selecciona un especialista destino.'
      );
      return;
    }

    const targetMember = isReturningToQueue
      ? null
      : eligibleSpecialists.find(
          (m) => (m.user_id ?? m.id) === selectedTarget
        ) ?? null;

    if (!isReturningToQueue && !targetMember) {
      setError('Selecciona un especialista destino activo válido.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onConfirm({
        ticketId: ticket.id,
        nextTechId: targetMember ? (targetMember.user_id ?? targetMember.id) : null,
        nextTechName: targetMember ? targetMember.full_name : null,
        nextTechSpecialty: targetMember
          ? targetMember.specialties.slice(0, 2).join(' · ') || 'Especialista Verificado'
          : null,
        handoverNotes: validation.value,
      });

      if (!result.ok) {
        setError(result.error ?? 'No se pudo completar la reasignación.');
        return;
      }

      onClose();
    } catch {
      setError('Error inesperado al reasignar el ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reassign-modal-title"
      data-testid="ticket-reassign-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1528]/65 backdrop-blur-[2px] p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 bg-[#0B1528] px-5 py-4 text-white">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/20 text-[#60A5FA] border border-[#2563EB]/30">
              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 id="reassign-modal-title" className="text-sm font-bold leading-snug">
                Reasignar / Escalar Ticket
              </h3>
              <p className="mt-0.5 text-xs text-slate-300">
                <span className="font-mono font-semibold text-white">
                  {ticket.ticket_code}
                </span>{' '}
                · {ticket.client_name} · Actual:{' '}
                <strong className="text-white">
                  {ticket.assigned_technician_name || 'Cola prioritaria'}
                </strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar modal de reasignación"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-950">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              <strong>Sin doble cobro ni comisiones duplicadas:</strong> la
              pre-autorización o pago del cliente se mantiene intacto y el
              relevo queda documentado en el historial del ticket.
            </p>
          </div>

          <div>
            <label
              htmlFor="reassign-target-specialist"
              className="block text-xs font-semibold text-[#0B1528] mb-1.5"
            >
              Especialista destino
            </label>
            <select
              id="reassign-target-specialist"
              data-testid="reassign-target-select"
              value={selectedTarget}
              onChange={(e) => {
                setSelectedTarget(e.target.value);
                setError(null);
              }}
              className="w-full rounded-xl border border-slate-300 bg-[#F8FAFC] px-3 py-2.5 text-xs font-medium text-[#0B1528] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            >
              {eligibleSpecialists.map((member) => {
                const value = member.user_id ?? member.id;
                const specs = member.specialties.slice(0, 2).join(' · ');
                return (
                  <option key={member.id} value={value}>
                    {member.full_name}
                    {specs ? ` (${specs})` : ''}
                  </option>
                );
              })}
              {currentAssigneeId && (
                <option value={QUEUE_OPTION_VALUE}>
                  Devolver a la cola prioritaria (sin especialista asignado)
                </option>
              )}
              {eligibleSpecialists.length === 0 && !currentAssigneeId && (
                <option value={QUEUE_OPTION_VALUE}>
                  No hay otros especialistas activos disponibles
                </option>
              )}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="reassign-handover-notes"
                className="block text-xs font-semibold text-[#0B1528]"
              >
                Notas obligatorias de traspaso (handover) *
              </label>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  trimmedLength >= HANDOVER_NOTES_MIN_LENGTH
                    ? 'text-emerald-700 font-semibold'
                    : 'text-slate-500'
                }`}
              >
                {trimmedLength}/{HANDOVER_NOTES_MIN_LENGTH} mín.
              </span>
            </div>
            <textarea
              id="reassign-handover-notes"
              data-testid="reassign-handover-textarea"
              rows={4}
              maxLength={1000}
              required
              value={handoverNotes}
              onChange={(e) => {
                setHandoverNotes(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Ej. Qué se diagnosticó, qué pasos ya se probaron y motivo exacto del escalamiento para que el siguiente especialista continúe sin repetir preguntas."
              className="w-full rounded-xl border border-slate-300 bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#0B1528] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none leading-relaxed"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="confirm-reassign-btn"
              disabled={submitting || trimmedLength < HANDOVER_NOTES_MIN_LENGTH}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Procesando relevo...</span>
                </>
              ) : (
                <>
                  <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Confirmar reasignación</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
