import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { bkFetch } from './api';
import { useBk } from './useBk';
import { formatEuro } from '../../utils/currency';

export interface RuleBookRow {
  measuredOn: string; testMonths: string; version: string; invoices: number | null; amount: number | null;
  rightPct: number | null; askPct: number | null; wrongPct: number | null; rightWhenDecidesPct: number | null;
  inSample: boolean; note: string | null;
}

/** v2 > v1, v10 > v9. */
const versionCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Rows sorted oldest → newest: measured_on, then version. The last one is the headline. */
export function orderRuleBookRows(rows: RuleBookRow[]): RuleBookRow[] {
  return [...rows].sort((a, b) => a.measuredOn.localeCompare(b.measuredOn) || versionCompare(a.version, b.version));
}

/** "Automatic classification": how much of the supplier invoices the rule book classifies on its own. Read-only. */
export const RuleBookScore: React.FC = () => {
  const { t, lang, month } = useBk();
  const [rows, setRows] = useState<RuleBookRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    bkFetch<{ rows: RuleBookRow[] }>('/rule-book-score', { cache: 'no-store' })
      .then(d => { if (!cancelled) setRows(orderRuleBookRows(d.rows ?? [])); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  // Errors (and an empty table) hide the widget quietly.
  if (failed || (rows && !rows.length)) return null;

  const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—'
    : `${v.toLocaleString(lang === 'it' ? 'it-IT' : 'en-GB', { maximumFractionDigits: 1 })}%`);
  const points = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toLocaleString(lang === 'it' ? 'it-IT' : 'en-GB', { maximumFractionDigits: 1 })}`;
  const dateLabel = (d: string) => {
    const [y, m, day] = d.split('-');
    return y && m && day ? `${Number(day)} ${month(`${y}-${m}`).split(' ')[0]} ${y}` : d;
  };

  const card = 'mb-4 rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900';
  if (!rows) {
    return (
      <div className={card} aria-busy="true">
        <div className="h-3 w-40 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
        <div className="mt-2 h-6 w-64 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
        <div className="mt-2 h-2 w-full animate-pulse rounded-full bg-gray-100 dark:bg-gray-800" />
      </div>
    );
  }

  const latest = rows[rows.length - 1];
  const previous = rows.length > 1 ? rows[rows.length - 2] : null;
  const change = previous && latest.rightPct !== null && previous.rightPct !== null ? latest.rightPct - previous.rightPct : null;
  const segments = [
    { key: 'right', value: latest.rightPct, label: t('Right'), bar: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400' },
    { key: 'ask', value: latest.askPct, label: t('Has to ask'), bar: 'bg-amber-300 dark:bg-amber-500/70', text: 'text-amber-700 dark:text-amber-400' },
    { key: 'wrong', value: latest.wrongPct, label: t('Wrong'), bar: 'bg-red-500', text: 'text-red-700 dark:text-red-400' },
  ];
  const total = segments.reduce((s, x) => s + Math.max(0, x.value ?? 0), 0);

  return (
    <section className={card} aria-label={t('Automatic classification')}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500"><Sparkles size={13} />{t('Automatic classification')}</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
          {latest.inSample && (
            <span title={latest.note ?? undefined} tabIndex={latest.note ? 0 : undefined}
              className="cursor-help rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
              {t('partly tested on the same invoices used to write the rules')}
            </span>
          )}
          <span className="tabular-nums">{t('Measured on {date}', { date: dateLabel(latest.measuredOn) })}</span>
        </div>
      </div>

      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="text-2xl font-semibold tracking-tight tabular-nums">{t('{pct} classified automatically', { pct: pct(latest.rightPct) })}</p>
        {previous && (
          <span className="text-xs tabular-nums text-gray-500">
            {t('previous: {pct}', { pct: pct(previous.rightPct) })}
            {change !== null && (
              <span className={`ml-1.5 font-medium ${change > 0 ? 'text-emerald-700 dark:text-emerald-400' : change < 0 ? 'text-red-700 dark:text-red-400' : ''}`}>
                {t('{n} pts', { n: points(change) })}
              </span>
            )}
          </span>
        )}
      </div>

      {total > 0 && (
        <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800" role="img"
          aria-label={segments.map(s => `${s.label} ${pct(s.value)}`).join(', ')}>
          {segments.map(s => <div key={s.key} className={s.bar} style={{ width: `${(Math.max(0, s.value ?? 0) / Math.max(100, total)) * 100}%` }} />)}
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs tabular-nums">
        {segments.map(s => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-gray-600 dark:text-gray-400">
            <span className={`h-2 w-2 rounded-full ${s.bar}`} />{s.label} <span className={`font-medium ${s.text}`}>{pct(s.value)}</span>
          </span>
        ))}
      </div>

      <p className="mt-1.5 text-xs text-gray-500">
        {t('On {months}, {amount} of invoices · right when it decides: {pct}', {
          months: latest.testMonths, amount: latest.amount === null ? '—' : formatEuro(Math.round(latest.amount)), pct: pct(latest.rightWhenDecidesPct),
        })}
      </p>
    </section>
  );
};
