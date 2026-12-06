import React, { useEffect, useRef } from 'react';
import type { MovementRow } from './api';
import { StatusChip } from './StatusChip';
import { displayAmount, formatAmount, formatDate, formatDateTime, periodSpan } from '../../utils/bookkeepingFormat';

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
}

const th = 'sticky top-0 z-10 whitespace-nowrap border-b border-gray-200 bg-gray-50/95 px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-gray-500 backdrop-blur dark:border-gray-800 dark:bg-gray-950/95';
const td = 'px-3 py-3.5 align-top';

export const MovementTable: React.FC<Props> = ({ rows, loading, focusedIndex, openKey, selectable, selected, onToggle, onTogglePage, onOpen, empty }) => {
  const focusedRef = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => { focusedRef.current?.scrollIntoView({ block: 'nearest' }); }, [focusedIndex]);
  const allOnPage = rows.length > 0 && rows.every(r => selected.has(r.movement_key));

  return (
    <div className="relative overflow-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900" style={{ maxHeight: 'calc(100vh - 220px)', minHeight: 320 }}>
      <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className={`${th} left-0 z-20 w-[8.5rem]`}>
              <div className="flex items-center gap-3">
                {selectable && (
                  <input
                    type="checkbox" aria-label="Select all on this page" checked={allOnPage}
                    onChange={e => onTogglePage(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 dark:border-gray-600"
                  />
                )}
                Date
              </div>
            </th>
            <th className={th}>Description</th>
            <th className={th}>Document</th>
            <th className={th}>Account</th>
            <th className={`${th} text-right`}>Amount booked</th>
            <th className={th}>Report line</th>
            <th className={th}>Accrual rule</th>
            <th className={th}>Periods</th>
            <th className={th}>Status</th>
            <th className={th}>Reviewed</th>
          </tr>
        </thead>
        <tbody>
          {loading && Array.from({ length: 10 }).map((_, i) => (
            <tr key={`s${i}`}>
              {Array.from({ length: 10 }).map((__, j) => (
                <td key={j} className={`${td} border-b border-gray-100 dark:border-gray-800/70`}>
                  <div className="h-3.5 animate-pulse rounded bg-gray-100 dark:bg-gray-800" style={{ width: `${40 + ((i * 7 + j * 13) % 50)}%` }} />
                </td>
              ))}
            </tr>
          ))}
          {!loading && rows.map((row, i) => {
            const amount = displayAmount(row);
            const focused = i === focusedIndex;
            const open = row.movement_key === openKey;
            const isSelected = selected.has(row.movement_key);
            const rowBg = open || focused ? 'bg-gray-50 dark:bg-gray-800/70' : isSelected ? 'bg-gray-50/70 dark:bg-gray-800/40' : 'bg-white dark:bg-gray-900';
            return (
              <tr
                key={row.movement_key}
                ref={focused ? focusedRef : undefined}
                onClick={() => onOpen(i)}
                aria-selected={focused}
                className={`group cursor-pointer transition-colors duration-150 ${rowBg} hover:bg-gray-50 dark:hover:bg-gray-800/60`}
              >
                <td className={`${td} sticky left-0 z-[1] border-b border-gray-100 dark:border-gray-800/70 ${rowBg} group-hover:bg-gray-50 dark:group-hover:bg-gray-800/60 ${focused ? 'shadow-[inset_3px_0_0_0] shadow-gray-900 dark:shadow-gray-200' : ''}`}>
                  <div className="flex items-center gap-3">
                    {selectable && (
                      <input
                        type="checkbox" aria-label="Select movement" checked={isSelected}
                        onClick={e => e.stopPropagation()} onChange={() => onToggle(row)}
                        className="h-4 w-4 rounded border-gray-300 dark:border-gray-600"
                      />
                    )}
                    <span className="whitespace-nowrap tabular-nums text-gray-700 dark:text-gray-300">{formatDate(row.movement_date)}</span>
                  </div>
                </td>
                <td className={`${td} max-w-[22rem] border-b border-gray-100 dark:border-gray-800/70`}>
                  <div className="line-clamp-2 font-medium text-gray-900 dark:text-gray-100">{row.description || '—'}</div>
                  <div className="mt-0.5 text-xs text-gray-500">{[row.company, row.source === 'ledger_only' ? 'Ledger only' : null].filter(Boolean).join(' · ')}</div>
                </td>
                <td className={`${td} whitespace-nowrap border-b border-gray-100 text-gray-600 dark:border-gray-800/70 dark:text-gray-400`}>
                  <div>{row.document_ref || '—'}</div>
                  {row.registration_no && <div className="text-xs text-gray-400">Reg. {row.registration_no}</div>}
                </td>
                <td className={`${td} max-w-[14rem] border-b border-gray-100 dark:border-gray-800/70`}>
                  <div className="truncate text-gray-800 dark:text-gray-200" title={row.account_name ?? undefined}>{row.account_name || row.xero_account || '—'}</div>
                  <div className="truncate text-xs tabular-nums text-gray-500">{row.account_code}</div>
                </td>
                <td className={`${td} whitespace-nowrap border-b border-gray-100 text-right font-medium tabular-nums dark:border-gray-800/70 ${amount !== null && amount < 0 ? 'text-gray-600 dark:text-gray-400' : 'text-gray-900 dark:text-gray-100'}`}>
                  {formatAmount(amount)}
                </td>
                <td className={`${td} max-w-[12rem] border-b border-gray-100 text-gray-700 dark:border-gray-800/70 dark:text-gray-300`}>
                  <div className="line-clamp-2">{row.report_lines || <span className="text-gray-400">Not in ledger</span>}</div>
                </td>
                <td className={`${td} max-w-[14rem] border-b border-gray-100 text-gray-600 dark:border-gray-800/70 dark:text-gray-400`}>
                  <div className="line-clamp-2 text-xs leading-5">{row.accrual_rules || '—'}</div>
                </td>
                <td className={`${td} whitespace-nowrap border-b border-gray-100 text-xs tabular-nums text-gray-600 dark:border-gray-800/70 dark:text-gray-400`}>
                  {periodSpan(row.first_period, row.last_period)}
                </td>
                <td className={`${td} border-b border-gray-100 dark:border-gray-800/70`}>
                  <StatusChip status={row.review_status} reviewer={row.reviewer_name} compact />
                </td>
                <td className={`${td} whitespace-nowrap border-b border-gray-100 text-xs text-gray-500 dark:border-gray-800/70`}>
                  {row.reviewed_by ? (<><div className="text-gray-700 dark:text-gray-300">{row.reviewer_name}</div><div className="tabular-nums">{formatDateTime(row.reviewed_at)}</div></>) : '—'}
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
