import React from 'react';
import type { GameData } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
import { tierSummary, type TierFilters } from '../utils/seatTiers';

export function SeatTierCards({ games, filters, loading, upcoming }: {
  games: GameData[]; filters: TierFilters; loading: boolean; upcoming: boolean;
}) {
  const { language } = useLanguage();
  const it = language === 'it';
  if (!games.length || !games.every(g => /^26[-/]27$/.test(g.season))) return null;
  const result = tierSummary(games, filters);
  if (!result) return <p className="my-4 text-sm text-gray-500 dark:text-gray-400" role="status">
    {loading ? (it ? 'Caricamento fasce…' : 'Loading seat tiers…') : (it ? 'Fasce non disponibili' : 'Seat tiers unavailable')}
  </p>;
  const {cards, missing, noRecords} = result;
  const locale = it ? 'it-IT' : 'en-GB';
  const euro = new Intl.NumberFormat(locale, {style:'currency', currency:'EUR'});
  const percent = new Intl.NumberFormat(locale, {style:'percent', minimumFractionDigits:1, maximumFractionDigits:1});
  return <section className="my-6 text-left" aria-label={it ? 'Fasce' : 'Seat tiers'}>
    {upcoming && <h3 className="mb-3 font-semibold text-gray-800 dark:text-white">{it ? 'Fasce · Prevendita' : 'Seat tiers · Advance sales'}</h3>}
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(card => {
        const inactive = !card.seats;
        const pct = (v: number | null) => inactive || v == null ? '—' : percent.format(v);
        const money = (v: number | null) => inactive || v == null ? '—' : euro.format(v);
        const metrics = [
          [it ? 'Occupazione' : 'Occupancy', pct(card.occupancy)],
          [it ? '€ per biglietto pagante' : '€ per paid ticket', money(card.perPaid)],
          ['RevPAS', money(card.revpas)],
          [it ? 'Ricavi totali' : 'Total revenue', money(card.revenue)],
          [it ? '% omaggi' : '% comps', pct(card.compShare)],
        ];
        return <article key={card.name} className={`rounded-xl border-l-4 border-slate-400 bg-white p-5 shadow-sm dark:bg-gray-900 ${inactive ? 'opacity-50' : ''}`}>
          <h3 className="text-base font-bold text-gray-900 dark:text-white">{card.name}</h3>
          <dl className="my-3 grid grid-cols-2 border-b border-gray-100 pb-3 dark:border-gray-800">
            {[[it ? '% posti' : '% of seats', pct(card.seatShare)], [it ? '% ricavi' : '% of revenue', pct(card.revenueShare)]].map(([label,value]) =>
              <div key={label}><dt className="text-[10px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</dt>
                <dd className="text-xl font-bold tabular-nums text-gray-900 dark:text-white">{value}</dd></div>)}
          </dl>
          <dl className="space-y-2 tabular-nums">{metrics.map(([label,value],i) =>
            <div key={label} className={`flex justify-between gap-2 ${i===4 ? 'text-xs text-gray-500 dark:text-gray-400' : 'text-sm text-gray-700 dark:text-gray-200'}`}>
              <dt>{label}</dt><dd className="whitespace-nowrap font-semibold">{value}</dd>
            </div>)}</dl>
        </article>;
      })}
    </div>
    {(missing.tickets > 0 || noRecords.games > 0) && <div className="mt-2 text-xs text-gray-500 dark:text-gray-400">
      {missing.tickets > 0 && <p>{it ? 'Biglietti senza fascia' : 'Tickets without a tier'}: {missing.tickets} · {euro.format(missing.revenue)}</p>}
      {noRecords.games > 0 && <p>{it ? 'Partite senza dati per posto, escluse dalle fasce' : 'Games without seat records, excluded from tiers'}: {noRecords.games} · {noRecords.tickets.toLocaleString(locale)} {it ? 'biglietti' : 'tickets'} · {euro.format(noRecords.revenue)}</p>}
    </div>}
  </section>;
}
