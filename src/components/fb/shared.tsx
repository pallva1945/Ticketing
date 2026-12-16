import React from 'react';
import { useLanguage } from '../../contexts/LanguageContext';
import type { Value } from '../../utils/fb';

export const card = 'min-w-0 rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800';
export const muted = 'text-xs text-gray-500 dark:text-gray-400';
export const input = 'rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm font-medium';
export const count = (n: Value) => n == null ? '—' : n.toLocaleString('it-IT', { maximumFractionDigits: 0 });
const euros = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n: Value) => n == null ? '—' : `€ ${euros.format(n)}`;
export const percent = (n: Value) => n == null ? '—' : `${(100 * n).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%`;
export function useCopy() {
  const { language } = useLanguage();
  return (en: string, it: string) => language === 'it' ? it : en;
}
export function Panel({ title, note, action, children }: { title: string; note?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return <section className={card}>
    <div className="p-5 flex flex-wrap justify-between items-center gap-3">
      <div><h3 className="font-bold">{title}</h3>{note && <div className={`${muted} mt-1`}>{note}</div>}</div>{action}
    </div>{children}
  </section>;
}
export function Table({ heads, rows }: { heads: string[]; rows: React.ReactNode[][] }) {
  const l = useCopy();
  return <div className="overflow-auto max-h-[460px] rounded-b-xl">
    <table className="w-full text-sm tabular-nums text-right whitespace-nowrap">
      <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-gray-900 text-gray-500 dark:text-gray-400 text-xs"><tr>
        {heads.map(h => <th key={h} className="px-4 py-3 first:text-left font-semibold">{h}</th>)}
      </tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i} className="border-t border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/40">
        {row.map((value, j) => <td key={j} className="px-4 py-3 first:text-left first:font-medium">{value}</td>)}
      </tr>)}{!rows.length && <tr><td colSpan={heads.length} className={`text-center py-6 ${muted}`}>{l('No data', 'Dati non disponibili')}</td></tr>}</tbody>
    </table>
  </div>;
}
