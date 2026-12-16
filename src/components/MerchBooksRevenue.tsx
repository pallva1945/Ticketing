import React from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { compareWithBooks, formatBooksEuro as money, formatCutoffMonth } from '../utils/corpVerticals';
import type { MerchBookLine } from '../utils/merchBooks';

interface Props {
  language: 'it' | 'en'; through: string;
  lines?: MerchBookLine[] | null;
  store: number | null; other: number | null; total: number | null;
  earned: number; goal: number;
}

export function MerchBooksRevenue({language, through, lines, store, other, total, earned, goal}: Props) {
  const l = (en: string, it: string) => language === 'it' ? it : en;
  const comparison = compareWithBooks(earned, total);
  const row = 'flex items-baseline justify-between gap-3';
  const muted = 'text-xs text-gray-500 dark:text-gray-400';
  const amount = (n: number | null) => n === null ? '—' : money(n);
  return <section data-testid="merch-books-revenue" className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-5 shadow-sm tabular-nums text-sm text-gray-800 dark:text-gray-100">
    <div className={`${row} flex-wrap`}>
      <h3 className="font-bold text-base">{l('Merchandising revenue','Ricavi merchandising')}</h3>
      <span className={muted}>{l('Through','Fino a')} {formatCutoffMonth(through, language)}</span>
    </div>
    <div className={`${row} py-3`}><span>{l('Store sales outside games','Vendite del negozio fuori partita')}</span><strong>{amount(store)}</strong></div>
    <div className="bg-gray-50 dark:bg-gray-800/60 rounded-lg px-4 py-3">
      <div className={`${row} font-semibold`}><span>{l('Other merchandising revenue in the books','Altri ricavi merchandising nei libri gestionali')}</span><span>{amount(other)}</span></div>
      <p className={`${muted} mt-1`}>{l('Not store sales: booked directly in the management books.', 'Non sono vendite del negozio: registrate direttamente nei libri gestionali.')}</p>
      {lines == null ? <p role="alert" className="mt-2 rounded bg-amber-100 text-amber-900 p-2">{l('Other merchandising revenue unavailable','Altri ricavi merchandising non disponibili')}</p> : lines.map((line, i) =>
        <div className={`${row} mt-3 text-xs`} key={`${line.period}-${i}`}>
          <div className="min-w-0 break-words"><span className={muted}>{formatCutoffMonth(line.period, language)} · </span>
            <span title={line.detail}>{line.estimate ? line.detail.replace(/\s*\(pro-forma invoice, placeholder[^)]*\)$/i, '') : line.detail}</span>
            {line.estimate && <span className="ml-2 rounded bg-orange-100 text-orange-900 px-1.5 py-0.5 font-medium">{l('placeholder','provvisorio')}</span>}
          </div><span className="whitespace-nowrap">{money(line.amount)}</span>
        </div>)}
    </div>
    <div className={`${row} flex-wrap mt-4`}>
      <div><strong>{l('Merchandising revenue (books)','Ricavi merchandising (libri gestionali)')}</strong>
        {store !== null && other !== null && <p className={muted}>{money(store)} + {money(other)} = {amount(total)}</p>}
      </div>
      <div className="text-right"><strong className="text-lg">{amount(total)}</strong> <span className={muted}>/ {money(goal)} {l('season goal','obiettivo stagionale')}</span>
        <p className={muted}>{l('Earned (books)','Maturato (libri gestionali)')}: {money(earned)}{' '}
          {comparison.matches ? <CheckCircle2 data-testid="merch-books-tick" className="inline text-emerald-600" size={16} aria-label={l('Matches the books','Corrisponde ai libri gestionali')}/> :
            comparison.difference !== null && <span className="text-amber-700 dark:text-amber-400"><AlertTriangle className="inline" size={14}/> {l('Difference','Differenza')}: {money(comparison.difference)}</span>}
        </p>
      </div>
    </div>
  </section>;
}
