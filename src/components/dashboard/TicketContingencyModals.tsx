import { useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  DollarSign,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ServiceTier, SupportTicket } from '../../types/support';
import {
  ALLOWED_ADJUSTMENT_TIERS,
  getServiceTierPriceUsd,
  HARDWARE_DIAGNOSIS_MIN_LENGTH,
  PRICE_ADJUSTMENT_JUSTIFICATION_MIN_LENGTH,
} from '../../utils/ticketLogic';

export interface PriceAdjustmentPayload {
  ticketId: string;
  proposedTier: ServiceTier;
  justification: string;
}

export interface HardwareFaultPayload {
  ticketId: string;
  component: string;
  diagnosis: string;
  workshopRecommendation: string;
}

export interface ContingencyActionResult {
  ok: boolean;
  error?: string;
  summary?: string;
}

interface PriceAdjustmentProposalModalProps {
  ticket: SupportTicket;
  onClose: () => void;
  onConfirm: (payload: PriceAdjustmentPayload) => Promise<ContingencyActionResult>;
}

export function PriceAdjustmentProposalModal({
  ticket,
  onClose,
  onConfirm,
}: PriceAdjustmentProposalModalProps) {
  const currentPrice = getServiceTierPriceUsd(ticket.service_tier);
  const eligibleTiers = ALLOWED_ADJUSTMENT_TIERS.filter(
    (tier) => getServiceTierPriceUsd(tier) > currentPrice
  );
  const [proposedTier, setProposedTier] = useState<ServiceTier>(
    eligibleTiers[0] ?? 'Avanzado $39'
  );
  const [justification, setJustification] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const proposedPrice = getServiceTierPriceUsd(proposedTier);
  const diffUsd = Math.max(0, proposedPrice - currentPrice);
  const trimmedLength = justification.trim().length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (eligibleTiers.length === 0) {
      setError('Este ticket ya está en la tarifa individual máxima disponible.');
      return;
    }
    if (trimmedLength < PRICE_ADJUSTMENT_JUSTIFICATION_MIN_LENGTH) {
      setError(
        `Describe la justificación técnica del ajuste (mínimo ${PRICE_ADJUSTMENT_JUSTIFICATION_MIN_LENGTH} caracteres).`
      );
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await onConfirm({
        ticketId: ticket.id,
        proposedTier,
        justification: justification.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? 'No se pudo enviar la propuesta de ajuste.');
        return;
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="price-adjustment-modal-title"
      data-testid="price-adjustment-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1528]/60 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-[#F8FAFC]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-[#2563EB] flex items-center justify-center shrink-0">
              <DollarSign className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="price-adjustment-modal-title"
                className="text-sm font-bold text-[#0B1528]"
              >
                Proponer ajuste de tarifa · {ticket.ticket_code}
              </h2>
              <p className="text-xs text-slate-600">
                Plan actual: <strong>{ticket.service_tier}</strong> (${currentPrice} USD)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de ajuste de tarifa"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl bg-blue-50/80 border border-blue-200 p-3 flex items-start gap-2.5 text-xs text-[#0B1528]">
            <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>Sin cobros unilaterales:</strong> esta acción solo envía una solicitud
              transparente al cliente en su sala <span className="font-mono">/sesion/{ticket.ticket_code}</span>.
              La tarifa únicamente cambia si el cliente hace clic en «Autorizar nueva tarifa».
            </p>
          </div>

          {eligibleTiers.length === 0 ? (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
              El ticket ya cuenta con el plan individual máximo ($39 USD) o suscripción Pyme.
            </p>
          ) : (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="proposed-tier-select"
                  className="block text-xs font-semibold text-[#0B1528]"
                >
                  Nueva tarifa propuesta
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {eligibleTiers.map((tier) => {
                    const tierUsd = getServiceTierPriceUsd(tier);
                    const selected = proposedTier === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setProposedTier(tier)}
                        className={`text-left rounded-xl border p-3 transition-colors ${
                          selected
                            ? 'border-[#2563EB] bg-blue-50/70 ring-2 ring-[#2563EB]/15'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <p className="text-xs font-bold text-[#0B1528]">{tier}</p>
                        <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                          Diferencia: +${Math.max(0, tierUsd - currentPrice)} USD
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="price-adjustment-justification"
                    className="text-xs font-semibold text-[#0B1528]"
                  >
                    Justificación técnica obligatoria
                  </label>
                  <span
                    className={`text-[11px] tabular-nums ${
                      trimmedLength >= PRICE_ADJUSTMENT_JUSTIFICATION_MIN_LENGTH
                        ? 'text-emerald-700 font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    {trimmedLength}/{PRICE_ADJUSTMENT_JUSTIFICATION_MIN_LENGTH} mín.
                  </span>
                </div>
                <textarea
                  id="price-adjustment-justification"
                  rows={4}
                  value={justification}
                  onChange={(e) => {
                    setJustification(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Ej.: Durante el diagnóstico se detectó infección activa de malware en el registro y corrupción de servicios críticos que requieren limpieza profunda del plan Optimización ($29)."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#0B1528] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </>
          )}

          {error && (
            <p
              role="alert"
              className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
            <span className="text-[11px] text-slate-600 tabular-nums">
              {eligibleTiers.length > 0
                ? `${ticket.service_tier} → ${proposedTier} (+$${diffUsd} USD)`
                : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || eligibleTiers.length === 0}
                data-testid="confirm-price-adjustment-proposal-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-400 rounded-xl shadow-xs"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                <span>Enviar propuesta al cliente</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

interface HardwareFaultCloseModalProps {
  ticket: SupportTicket;
  onClose: () => void;
  onConfirm: (payload: HardwareFaultPayload) => Promise<ContingencyActionResult>;
}

export function HardwareFaultCloseModal({
  ticket,
  onClose,
  onConfirm,
}: HardwareFaultCloseModalProps) {
  const [component, setComponent] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [workshopRecommendation, setWorkshopRecommendation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const diagLength = diagnosis.trim().length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (component.trim().length < 3) {
      setError('Indica el componente físico dañado (ej.: SSD NVMe, RAM, placa base, batería).');
      return;
    }
    if (diagLength < HARDWARE_DIAGNOSIS_MIN_LENGTH) {
      setError(
        `Describe el diagnóstico físico verificado (mínimo ${HARDWARE_DIAGNOSIS_MIN_LENGTH} caracteres).`
      );
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await onConfirm({
        ticketId: ticket.id,
        component: component.trim(),
        diagnosis: diagnosis.trim(),
        workshopRecommendation: workshopRecommendation.trim(),
      });
      if (!res.ok) {
        setError(res.error ?? 'No se pudo cerrar el ticket por fallo de hardware.');
        return;
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hardware-fault-modal-title"
      data-testid="hardware-fault-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1528]/60 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-rose-50/70">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-rose-100 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
              <Cpu className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="hardware-fault-modal-title"
                className="text-sm font-bold text-[#0B1528]"
              >
                Protocolo de Fallo Físico de Hardware · {ticket.ticket_code}
              </h2>
              <p className="text-xs text-slate-600">
                {ticket.client_name} · {ticket.os_type}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de fallo de hardware"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-100 hover:text-slate-900"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2.5 text-xs text-amber-950">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>Auto-void $0 automático:</strong> al confirmar, el ticket pasa a{' '}
              <span className="font-mono font-semibold">closed_hardware_fault</span>, la
              pre-autorización se anula sin costo ($0.00 USD / $0 comisión) y el cliente
              recibe un <strong>Informe Oficial de Diagnóstico</strong> descargable para
              taller físico local.
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="hw-component-input"
              className="block text-xs font-semibold text-[#0B1528]"
            >
              Componente físico dañado
            </label>
            <input
              id="hw-component-input"
              type="text"
              value={component}
              onChange={(e) => {
                setComponent(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Ej.: Unidad SSD NVMe M.2 / Módulo RAM / Tarjeta Wi-Fi PCIe"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#0B1528] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="hw-diagnosis-input"
                className="text-xs font-semibold text-[#0B1528]"
              >
                Diagnóstico técnico verificado
              </label>
              <span
                className={`text-[11px] tabular-nums ${
                  diagLength >= HARDWARE_DIAGNOSIS_MIN_LENGTH
                    ? 'text-emerald-700 font-semibold'
                    : 'text-slate-500'
                }`}
              >
                {diagLength}/{HARDWARE_DIAGNOSIS_MIN_LENGTH} mín.
              </span>
            </div>
            <textarea
              id="hw-diagnosis-input"
              rows={3}
              value={diagnosis}
              onChange={(e) => {
                setDiagnosis(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Detalla las pruebas SMART, códigos de error de BIOS/kernel o fallos eléctricos comprobados..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#0B1528] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="hw-workshop-input"
              className="block text-xs font-semibold text-[#0B1528]"
            >
              Recomendación para taller local (opcional)
            </label>
            <input
              id="hw-workshop-input"
              type="text"
              value={workshopRecommendation}
              onChange={(e) => setWorkshopRecommendation(e.target.value)}
              placeholder="Ej.: Reemplazar SSD M.2 y respaldar partición en banco técnico."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-[#0B1528] placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="confirm-hardware-fault-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:bg-slate-400 rounded-xl shadow-xs"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>Confirmar cierre ($0) y emitir informe</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
