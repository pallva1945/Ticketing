import React, { useEffect, useRef } from 'react';
import type { MovementRow } from './api';
import { StatusChip } from './StatusChip';
import { displayAmount, formatAmount, formatDate, formatDateTime } from '../../utils/bookkeepingFormat';
import { shortRule } from './i18n';
import { useBk, type Bk } from './useBk';

interface Props {
  rows: MovementRow[];
  loading: boolean;
  focusedIndex: number;
  openKey: string | null;
  selectable: boolean;
  selected: Map<string, number>;
  onToggle: (row: MovementRow) => void;
  onTogglePage: (checked: boolean) => void;
  onOpen: (index: number) => void;
  empty: React.ReactNode;
  /** Compact = used inside an expanded entry group. */
  nested?: boolean;
}

export const th = 'sticky top-0 z-10 whitespace-nowrap border-b border-gray-200 bg-gray-50 px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:border-gray-800 dark:bg-gray-950';
export const td = 'px-3 py-3 align-top border-b border-gray-100 dark:border-gray-800/70';
/** First column stays visible while scrolling sideways (mobile). */
export const pin = 'sticky left-0 z-[5]';

export function periodSpan(bk: Bk, first: string | null, last: string | null): string {
  if (!first) return '—';
  const months = last
    ? (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(last.slice(5, 7)) - Number(first.slice(5, 7)) + 1
    : 1;
  const a = bk.month(first.slice(0, 7));
  const b = last ? bk.month(last.slice(0, 7)) : a;
  return months <= 1 ? a : `${a} → ${b} · ${bk.t('{n} months', { n: months })}`;
}

export const EXCERPT_CHARS = 90;
const clip = (text: string) => (text.length > EXCERPT_CHARS ? `${text.slice(0, EXCERPT_CHARS).trimEnd()}…` : text);

/** One-line excerpt: the AI opinion first, then the reviewer's note, then the automatic summary. */
export function excerpt(bk: Bk, row: Pick<MovementRow, 'explanation' | 'ai_opinion' | 'auto_explanation'>): { text: string; full: string; kind: 'assistant' | 'person' | 'auto' } | null {
  const pick = row.ai_opinion?.trim() ? { full: row.ai_opinion.trim(), kind: 'assistant' as const }
    : row.explanation?.trim() ? { full: row.explanation.trim(), kind: 'person' as const }
      : row.auto_explanation ? { full: bk.summary(row.auto_explanation), kind: 'auto' as const } : null;
  return pick ? { ...pick, text: clip(pick.full) } : null;
}

/** "line X of Y" inside the accountant entry (company + registration no. + entry date). */
export function lineOf(bk: Bk, row: Pick<MovementRow, 'line_in_entry' | 'rows_in_entry'>): string | null {
  if (!row.line_in_entry || !row.rows_in_entry) return null;
  return bk.t('line {x} of {y}', { x: row.line_in_entry, y: row.rows_in_entry });
}

export const MovementTable: React.FC<Props> = ({ rows, loading, focusedIndex, openKey, selectable, selected, onToggle, onTogglePage, onOpen, empty, nested }) => {
  const bk = useBk();
  const { t, v } = bk;
  const focusedRef = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => { focusedRef.current?.scrollIntoView({ block: 'nearest' }); }, [focusedIndex]);
  const allOnPage = rows.length > 0 && rows.every(r => selected.has(r.movement_key));

  return (
    <div
      className={nested ? 'overflow-x-auto' : 'relative overflow-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900'}
      style={nested ? undefined : { maxHeight: 'calc(100vh - 200px)', minHeight: 320 }}
    >
      <table className="w-full min-w-[1320px] border-separate border-spacing-0 text-sm">
        {!nested && (
          <thead>
            <tr>
              <th className={`${th} ${pin} z-20 w-[8.5rem]`}>
                <div className="flex items-center gap-3">
                  {selectable && (
                    <input type="checkbox" aria-label={t('Select all on this page')} checked={allOnPage} onChange={e => onTogglePage(e.target.checked)} className="h-4 w-4 rounded border-gray-300 dark:border-gray-600" />
                  )}
                  {t('Date')}
                </div>
              </th>
              <th className={th}>{t('Description')}</th>
              <th className={th}>{t('Counterparty')}</th>
              <th className={th}>{t('Document')}</th>
              <th className={th}>{t('Account')}</th>
              <th className={`${th} text-right`}>{t('Amount booked')}</th>
              <th className={th}>{t('Report line')}</th>
              <th className={th}>{t('Accrual rule')}</th>
              <th className={th}>{t('Periods')}</th>
              <th className={th}>{t('Status')}</th>
            </tr>
          </thead>
        )}
        <tbody>
          {loading && Array.from({ length: 10 }).map((_, i) => (
            <tr key={`s${i}`}>
              {Array.from({ length: 10 }).map((__, j) => (
                <td key={j} className={td}><div className="h-3.5 animate-pulse rounded bg-gray-100 dark:bg-gray-800" style={{ width: `${40 + ((i * 7 + j * 13) % 50)}%` }} /></td>
              ))}
            </tr>
          ))}
          {!loading && rows.map((row, i) => {
            const amount = displayAmount(row);
            const focused = i === focusedIndex;
            const open = row.movement_key === openKey;
            const isSelected = selected.has(row.movement_key);
            const bg = open || focused ? 'bg-gray-100 dark:bg-gray-800' : isSelected ? 'bg-gray-50 dark:bg-gray-800/60' : 'bg-white group-hover:bg-gray-50 dark:bg-gray-900 dark:group-hover:bg-gray-800/60';
            const ex = excerpt(bk, row);
            const line = lineOf(bk, row);
            const rule = row.accrual_rules ? v('rule', row.accrual_rules) : '';
            return (
              <tr
                key={row.movement_key}
                ref={focused ? focusedRef : undefined}
                onClick={() => onOpen(i)}
                aria-selected={open}
                className="group cursor-pointer"
              >
                <td className={`${td} ${pin} ${bg} transition-colors duration-150 ${focused ? 'shadow-[inset_3px_0_0_0] shadow-gray-900 dark:shadow-gray-100' : ''}`}>
                  <div className="flex items-center gap-3">
                    {selectable && (
                      <input
                        type="checkbox" aria-label={row.description ?? row.movement_key} checked={isSelected}
                        onClick={e => e.stopPropagation()} onChange={() => onToggle(row)}
                        className="h-4 w-4 rounded border-gray-300 dark:border-gray-600"
                      />
                    )}
                    <span className="whitespace-nowrap tabular-nums text-gray-700 dark:text-gray-300">{formatDate(row.movement_date)}</span>
                  </div>
                </td>
                <td className={`${td} ${bg} max-w-[24rem] transition-colors duration-150`}>
                  <div className="truncate font-medium text-gray-900 dark:text-gray-100" title={row.description ?? undefined}>{row.description || '—'}</div>
                  {ex && (
                    <div className="mt-0.5 truncate text-xs text-gray-500" title={ex.full}>
                      {ex.kind === 'assistant' && <span className="mr-1 font-medium text-violet-600 dark:text-violet-300">{t('AI')}:</span>}
                      {ex.kind === 'person' && <span className="mr-1 font-medium text-gray-600 dark:text-gray-400" aria-label={t('Person')}>✎</span>}{ex.text}
                    </div>
                  )}
                </td>
                <td className={`${td} ${bg} max-w-[12rem] text-gray-700 transition-colors duration-150 dark:text-gray-300`}>
                  <div className="truncate" title={row.counterparty ?? undefined}>{row.counterparty || <span className="text-gray-400">—</span>}</div>
                </td>
                <td className={`${td} ${bg} whitespace-nowrap text-gray-600 transition-colors duration-150 dark:text-gray-400`}>
                  <div className="max-w-[11rem] truncate" title={row.document_ref ?? undefined}>{row.document_ref || '—'}</div>
                  {row.registration_no && (
                    <div className="text-xs text-gray-400">{t('Reg.')} {row.registration_no}{line && <span className="text-gray-500"> · {line}</span>}</div>
                  )}
                </td>
                <td className={`${td} ${bg} max-w-[14rem] transition-colors duration-150`}>
                  <div className="truncate text-gray-800 dark:text-gray-200" title={[row.account_name, row.subaccount_name].filter(Boolean).join(' / ') || undefined}>{row.account_name || row.xero_account || '—'}</div>
                  <div className="truncate text-xs text-gray-500">{[row.account_code, row.subaccount_name].filter(Boolean).join(' · ')}</div>
                </td>
                <td className={`${td} ${bg} whitespace-nowrap text-right font-medium tabular-nums transition-colors duration-150 ${amount !== null && amount < 0 ? 'text-gray-600 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>
                  {formatAmount(amount)}
                </td>
                <td className={`${td} ${bg} max-w-[12rem] text-gray-700 transition-colors duration-150 dark:text-gray-300`}>
                  <div className="truncate" title={row.report_lines ?? undefined}>{row.report_lines || <span className="text-gray-400">{t('Not in ledger')}</span>}</div>
                  {row.source === 'ledger_only' && <div className="text-xs text-gray-500">{t('Ledger only')}</div>}
                </td>
                <td className={`${td} ${bg} max-w-[13rem] text-xs text-gray-600 transition-colors duration-150 dark:text-gray-400`}>
                  {rule ? <span className="block truncate" title={rule}>{shortRule(rule)}</span> : '—'}
                </td>
                <td className={`${td} ${bg} whitespace-nowrap text-xs tabular-nums text-gray-600 transition-colors duration-150 dark:text-gray-400`}>
                  {periodSpan(bk, row.first_period, row.last_period)}
                </td>
                <td className={`${td} ${bg} transition-colors duration-150`}>
                  <StatusChip status={row.review_status} compact />
                  {row.reviewed_by && <div className="mt-1 whitespace-nowrap text-[11px] text-gray-500">{row.reviewer_name} · {formatDateTime(row.reviewed_at).slice(0, 10)}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!loading && rows.length === 0 && <div className="px-6 py-16 text-center">{empty}</div>}
    </div>
  );
};
