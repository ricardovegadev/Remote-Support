import React, { useMemo, useState } from 'react';
import { Award, Clock, ShieldCheck, Star, Trophy } from 'lucide-react';
import type {
  OrganizationMember,
  SpecialistRankingBadge,
  SupportTicket,
} from '../../types/support';
import { computeInternalSpecialistRanking } from '../../utils/adminLogic';
import { getMemberTypeLabel } from '../../utils/ticketLogic';

interface InternalSpecialistRankingCardProps {
  members: OrganizationMember[];
  tickets: SupportTicket[];
  defaultLimit?: 5 | 10;
  contextLabel?: string;
}

const BADGE_STYLES: Record<SpecialistRankingBadge, string> = {
  Élite: 'border-amber-200 bg-amber-50 text-amber-900',
  'Top SLA': 'border-blue-200 bg-blue-50 text-blue-800',
  '0 Disputas': 'border-emerald-200 bg-emerald-50 text-emerald-800',
};

export const InternalSpecialistRankingCard: React.FC<
  InternalSpecialistRankingCardProps
> = ({
  members,
  tickets,
  defaultLimit = 5,
  contextLabel = 'Ranking interno operativo · No visible al público',
}) => {
  const [limit, setLimit] = useState<5 | 10>(defaultLimit);

  const ranking = useMemo(
    () => computeInternalSpecialistRanking(members, tickets, limit),
    [members, tickets, limit]
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B1528] text-amber-400">
            <Trophy className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#0B1528]">
              Ranking Interno de Especialistas (Top {limit})
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              {contextLabel} · Puntaje compuesto por CSAT (40%), FCR (25%), SLA (20%) y volumen resuelto (15%).
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 self-start sm:self-auto">
          {([5, 10] as const).map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setLimit(val)}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                limit === val
                  ? 'bg-[#0B1528] text-white'
                  : 'text-slate-700 hover:text-[#0B1528]'
              }`}
            >
              Top {val}
            </button>
          ))}
        </div>
      </div>

      {ranking.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
          Aún no hay especialistas activos con historial suficiente para calcular el ranking interno.
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="py-2.5 pr-3">#</th>
                <th className="py-2.5 px-3">Especialista</th>
                <th className="py-2.5 px-3">Puntaje</th>
                <th className="py-2.5 px-3">CSAT</th>
                <th className="py-2.5 px-3">FCR</th>
                <th className="py-2.5 px-3">SLA Resp.</th>
                <th className="py-2.5 px-3">Resueltos</th>
                <th className="py-2.5 pl-3">Insignias</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ranking.map((entry, idx) => (
                <tr key={entry.memberId} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold ${
                        idx === 0
                          ? 'bg-amber-100 text-amber-900'
                          : idx === 1
                            ? 'bg-slate-200 text-slate-800'
                            : idx === 2
                              ? 'bg-orange-100 text-orange-900'
                              : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {idx + 1}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <p className="font-semibold text-[#0B1528]">{entry.fullName}</p>
                    <p className="text-[11px] text-slate-500">
                      {getMemberTypeLabel(entry.memberType)}
                      {entry.specialties.length > 0
                        ? ` · ${entry.specialties.slice(0, 2).join(', ')}`
                        : ''}
                    </p>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#0B1528]">
                        {entry.compositeScore.toFixed(1)}
                      </span>
                      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-[#2563EB]"
                          style={{ width: `${Math.min(100, entry.compositeScore)}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0B1528]">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {entry.avgCsat.toFixed(1)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-xs font-semibold text-emerald-800">
                    {entry.fcrRatePercent}%
                  </td>
                  <td className="py-2.5 px-3 text-xs text-slate-700">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-slate-500" />
                      {entry.avgSlaMinutes !== null ? `${entry.avgSlaMinutes} min` : '—'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-slate-800">
                    {entry.resolvedCount}
                  </td>
                  <td className="py-2.5 pl-3">
                    <div className="flex flex-wrap gap-1">
                      {entry.badges.length === 0 ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : (
                        entry.badges.map((badge) => (
                          <span
                            key={badge}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${BADGE_STYLES[badge]}`}
                          >
                            {badge === 'Élite' ? (
                              <Award className="h-3 w-3" />
                            ) : badge === '0 Disputas' ? (
                              <ShieldCheck className="h-3 w-3" />
                            ) : (
                              <Clock className="h-3 w-3" />
                            )}
                            {badge}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
