import React, { useMemo, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Copy,
  Edit3,
  Plus,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  PaymentGateway,
  ServicePlanGroup,
  ServicePlanRecord,
} from '../../types/support';
import {
  DEFAULT_ADMIN_ORG_ID,
  simulatePlanTierEconomics,
} from '../../utils/adminLogic';
import { generateUuid } from '../../utils/ticketLogic';

interface AdminPlansTabProps {
  plans: ServicePlanRecord[];
  onSavePlan: (plan: ServicePlanRecord, isNew: boolean) => void;
  onDeletePlan: (planId: string) => void;
  onToggleActive: (planId: string) => void;
}

const PLAN_GROUP_LABELS: Record<ServicePlanGroup, string> = {
  one_time: 'Pago único (Soporte remoto)',
  pyme_monthly: 'Suscripción Pyme mensual',
  saas_monthly: 'Licencia SaaS Helpdesk',
  addon: 'Add-on / Complemento',
};

interface PlanFormState {
  id: string | null;
  name: string;
  slug: string;
  plan_group: ServicePlanGroup;
  regular_price_usd: string;
  promo_price_usd: string;
  sla_minutes: string;
  tier_min_volume: string;
  tier_max_volume: string;
  featuresText: string;
  is_featured: boolean;
  is_active: boolean;
}

const EMPTY_FORM: PlanFormState = {
  id: null,
  name: '',
  slug: '',
  plan_group: 'one_time',
  regular_price_usd: '39',
  promo_price_usd: '29',
  sla_minutes: '30',
  tier_min_volume: '1',
  tier_max_volume: '',
  featuresText: 'Conexión cifrada TLS 1.3\nGarantía de 48 horas',
  is_featured: false,
  is_active: true,
};

export const AdminPlansTab: React.FC<AdminPlansTabProps> = ({
  plans,
  onSavePlan,
  onDeletePlan,
  onToggleActive,
}) => {
  const [groupFilter, setGroupFilter] = useState<'all' | ServicePlanGroup>('all');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<PlanFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Live Tier & Gateway Simulator state
  const [simPlanId, setSimPlanId] = useState<string>(plans[0]?.id ?? '');
  const [simVolume, setSimVolume] = useState<number>(10);
  const [simGateway, setSimGateway] = useState<PaymentGateway>('stripe');

  const filteredPlans = useMemo(
    () =>
      plans.filter((p) =>
        groupFilter === 'all' ? true : p.plan_group === groupFilter
      ),
    [plans, groupFilter]
  );

  const selectedSimPlan = useMemo(
    () => plans.find((p) => p.id === simPlanId) ?? plans[0] ?? null,
    [plans, simPlanId]
  );

  const simulation = useMemo(
    () =>
      simulatePlanTierEconomics(
        selectedSimPlan?.promo_price_usd ?? 29,
        simGateway,
        simVolume
      ),
    [selectedSimPlan, simGateway, simVolume]
  );

  const openCreateForm = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    setShowForm(true);
  };

  const openEditForm = (plan: ServicePlanRecord) => {
    setForm({
      id: plan.id,
      name: plan.name,
      slug: plan.slug,
      plan_group: plan.plan_group,
      regular_price_usd: String(plan.regular_price_usd),
      promo_price_usd: String(plan.promo_price_usd),
      sla_minutes: String(plan.sla_minutes),
      tier_min_volume: String(plan.tier_min_volume),
      tier_max_volume:
        plan.tier_max_volume === null ? '' : String(plan.tier_max_volume),
      featuresText: plan.features.join('\n'),
      is_featured: plan.is_featured,
      is_active: plan.is_active,
    });
    setFormError(null);
    setShowForm(true);
  };

  const handleDuplicate = (plan: ServicePlanRecord) => {
    const copy: ServicePlanRecord = {
      ...plan,
      id: generateUuid(),
      slug: `${plan.slug}-copia-${Date.now().toString().slice(-4)}`,
      name: `${plan.name} (Copia)`,
      is_featured: false,
      updated_at: new Date().toISOString(),
    };
    onSavePlan(copy, true);
    setFeedback(`Plan "${plan.name}" duplicado correctamente.`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = form.name.trim();
    const regularPrice = Number(form.regular_price_usd);
    const promoPrice = Number(form.promo_price_usd);
    const slaMinutes = Number(form.sla_minutes);
    const minVol = Number(form.tier_min_volume);
    const maxVol =
      form.tier_max_volume.trim() === '' ? null : Number(form.tier_max_volume);

    if (cleanName.length < 3) {
      setFormError('Ingresa un nombre de plan de al menos 3 caracteres.');
      return;
    }
    if (!Number.isFinite(promoPrice) || promoPrice < 0 || !Number.isFinite(regularPrice) || regularPrice < 0) {
      setFormError('Los precios regular y promocional deben ser números válidos mayores o iguales a 0.');
      return;
    }
    if (!Number.isFinite(slaMinutes) || slaMinutes <= 0) {
      setFormError('El SLA objetivo en minutos debe ser mayor a 0.');
      return;
    }
    if (maxVol !== null && (!Number.isFinite(maxVol) || maxVol < minVol)) {
      setFormError('El volumen máximo del tramo debe ser mayor o igual al volumen mínimo.');
      return;
    }

    const features = form.featuresText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const cleanSlug =
      form.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-') ||
      cleanName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

    const isNew = form.id === null;
    const record: ServicePlanRecord = {
      id: form.id ?? generateUuid(),
      organization_id: DEFAULT_ADMIN_ORG_ID,
      slug: cleanSlug,
      name: cleanName,
      plan_group: form.plan_group,
      regular_price_usd: regularPrice,
      promo_price_usd: promoPrice,
      sla_minutes: Math.round(slaMinutes),
      tier_min_volume: Math.max(0, Math.round(minVol || 0)),
      tier_max_volume: maxVol === null ? null : Math.round(maxVol),
      features,
      is_featured: form.is_featured,
      is_active: form.is_active,
      updated_at: new Date().toISOString(),
    };

    onSavePlan(record, isNew);
    setShowForm(false);
    setFeedback(
      isNew
        ? `Plan "${record.name}" creado y sincronizado.`
        : `Plan "${record.name}" actualizado correctamente.`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-[#0B1528] tracking-tight">
            Planes, Tarifas y Tramos por Volumen
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Gestiona el catálogo oficial (<code>service_plans</code>): Express $15, Optimización $29, Avanzado $39, Pyme, SaaS y add-ons.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          Nuevo Plan / Tarifa
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
            {feedback}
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

      {/* Formulario CRUD inline */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-blue-200 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-[#0B1528]">
              {form.id ? 'Editar Plan del Catálogo' : 'Crear Nuevo Plan de Servicio'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              aria-label="Cerrar formulario de plan"
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label
                htmlFor="plan-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Nombre del plan
              </label>
              <input
                id="plan-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej. Soporte Express"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="plan-group"
                className="block text-xs font-semibold text-slate-700"
              >
                Grupo comercial
              </label>
              <select
                id="plan-group"
                value={form.plan_group}
                onChange={(e) =>
                  setForm({ ...form, plan_group: e.target.value as ServicePlanGroup })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
              >
                {Object.entries(PLAN_GROUP_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="plan-sla"
                className="block text-xs font-semibold text-slate-700"
              >
                SLA objetivo (minutos)
              </label>
              <input
                id="plan-sla"
                type="number"
                min={5}
                required
                value={form.sla_minutes}
                onChange={(e) => setForm({ ...form, sla_minutes: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="plan-regular-price"
                className="block text-xs font-semibold text-slate-700"
              >
                Precio regular tachado (USD)
              </label>
              <input
                id="plan-regular-price"
                type="number"
                min={0}
                step="0.01"
                required
                value={form.regular_price_usd}
                onChange={(e) =>
                  setForm({ ...form, regular_price_usd: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="plan-promo-price"
                className="block text-xs font-semibold text-slate-700"
              >
                Precio promocional vigente (USD)
              </label>
              <input
                id="plan-promo-price"
                type="number"
                min={0}
                step="0.01"
                required
                value={form.promo_price_usd}
                onChange={(e) =>
                  setForm({ ...form, promo_price_usd: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="plan-min-vol"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Volumen mín.
                </label>
                <input
                  id="plan-min-vol"
                  type="number"
                  min={0}
                  value={form.tier_min_volume}
                  onChange={(e) =>
                    setForm({ ...form, tier_min_volume: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="plan-max-vol"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Volumen máx.
                </label>
                <input
                  id="plan-max-vol"
                  type="number"
                  min={1}
                  placeholder="Sin límite"
                  value={form.tier_max_volume}
                  onChange={(e) =>
                    setForm({ ...form, tier_max_volume: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="plan-features"
              className="block text-xs font-semibold text-slate-700"
            >
              Características incluidas (una por línea)
            </label>
            <textarea
              id="plan-features"
              rows={3}
              value={form.featuresText}
              onChange={(e) => setForm({ ...form, featuresText: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div className="flex items-center gap-5">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_featured}
                  onChange={(e) =>
                    setForm({ ...form, is_featured: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                Plan destacado
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) =>
                    setForm({ ...form, is_active: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#10B981]"
                />
                Activo en catálogo
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0B1528] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Guardar Plan
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filtros de grupo */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          ['all', 'one_time', 'pyme_monthly', 'saas_monthly', 'addon'] as const
        ).map((group) => (
          <button
            key={group}
            type="button"
            onClick={() => setGroupFilter(group)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              groupFilter === group
                ? 'bg-[#0B1528] text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {group === 'all' ? `Todos (${plans.length})` : PLAN_GROUP_LABELS[group]}
          </button>
        ))}
      </div>

      {/* Tabla CRUD de Planes */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 pr-4">Plan</th>
                <th className="py-2.5 px-3">Grupo</th>
                <th className="py-2.5 px-3">Precio</th>
                <th className="py-2.5 px-3">Tramo Volumen</th>
                <th className="py-2.5 px-3">SLA</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 pl-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPlans.map((plan) => (
                <tr key={plan.id} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-4">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-[#0B1528]">
                        {plan.name}
                      </span>
                      {plan.is_featured && (
                        <Star
                          className="h-3.5 w-3.5 fill-amber-400 text-amber-500"
                          aria-label="Destacado"
                        />
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {plan.features.length} beneficios · <code>{plan.slug}</code>
                    </p>
                  </td>
                  <td className="py-3 px-3 text-xs font-medium text-slate-700">
                    {PLAN_GROUP_LABELS[plan.plan_group]}
                  </td>
                  <td className="py-3 px-3">
                    <span className="font-bold text-[#0B1528]">
                      ${plan.promo_price_usd.toFixed(2)}
                    </span>{' '}
                    {plan.regular_price_usd > plan.promo_price_usd && (
                      <span className="text-xs text-slate-400 line-through">
                        ${plan.regular_price_usd.toFixed(2)}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-xs text-slate-700">
                    {plan.tier_min_volume} –{' '}
                    {plan.tier_max_volume === null ? '∞' : plan.tier_max_volume} uds
                  </td>
                  <td className="py-3 px-3 text-xs text-slate-700">
                    {plan.sla_minutes} min
                  </td>
                  <td className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => onToggleActive(plan.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                        plan.is_active
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-300 bg-slate-100 text-slate-600'
                      }`}
                    >
                      {plan.is_active ? 'Activo' : 'Inactivo'}
                    </button>
                  </td>
                  <td className="py-3 pl-3 text-right">
                    {confirmDeleteId === plan.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeletePlan(plan.id);
                            setConfirmDeleteId(null);
                            setFeedback(`Plan "${plan.name}" eliminado.`);
                          }}
                          className="rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-700"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditForm(plan)}
                          aria-label={`Editar ${plan.name}`}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-blue-50 hover:text-[#2563EB]"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(plan)}
                          aria-label={`Duplicar ${plan.name}`}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(plan.id)}
                          aria-label={`Eliminar ${plan.name}`}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Simulador de Precio y Pasarela por Volumen */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2">
          <Calculator className="h-5 w-5 text-[#2563EB]" />
          <h3 className="text-base font-bold text-[#0B1528]">
            Simulador de Ingreso Neto y Pasarela por Volumen
          </h3>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Estima facturación bruta, comisión de pasarela y neto disponible antes de repartir comisiones técnicas.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label
              htmlFor="sim-plan-select"
              className="block text-xs font-semibold text-slate-700"
            >
              Plan a simular
            </label>
            <select
              id="sim-plan-select"
              value={selectedSimPlan?.id ?? ''}
              onChange={(e) => setSimPlanId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (${p.promo_price_usd})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sim-plan-volume"
              className="block text-xs font-semibold text-slate-700"
            >
              Volumen de transacciones / licencias
            </label>
            <input
              id="sim-plan-volume"
              type="number"
              min={1}
              max={10000}
              value={simVolume}
              onChange={(e) => setSimVolume(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="sim-plan-gateway"
              className="block text-xs font-semibold text-slate-700"
            >
              Pasarela de cobro
            </label>
            <select
              id="sim-plan-gateway"
              value={simGateway}
              onChange={(e) => setSimGateway(e.target.value as PaymentGateway)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none"
            >
              <option value="stripe">Stripe (2.9% + $0.30)</option>
              <option value="google_pay">Google Pay (2.9% + $0.30)</option>
              <option value="paypal">PayPal (5.4% + $0.30)</option>
            </select>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-600 flex items-center gap-1">
              <Tag className="h-3.5 w-3.5" /> Bruto Total
            </p>
            <p className="mt-1 text-lg font-bold text-[#0B1528]">
              ${simulation.totalGrossUsd.toFixed(2)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-600">Comisión Pasarela</p>
            <p className="mt-1 text-lg font-bold text-rose-700">
              -${simulation.totalGatewayFeesUsd.toFixed(2)}
            </p>
            <p className="text-[11px] text-slate-500">
              {simulation.effectiveGatewayRatePercent}% efectivo
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-xs text-emerald-800">Ingreso Neto Base</p>
            <p className="mt-1 text-lg font-bold text-emerald-950">
              ${simulation.estimatedNetUsd.toFixed(2)}
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
            <p className="text-xs text-blue-800">Fee por Ticket</p>
            <p className="mt-1 text-lg font-bold text-blue-950">
              ${simulation.unitGatewayFeeUsd.toFixed(2)}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
