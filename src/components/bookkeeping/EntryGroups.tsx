import React, { useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { bkFetch, toQuery, type FilterState, type MovementRow, type MovementsResponse, type EntryGroup } from './api';
import { MovementTable, th, td, pin } from './MovementTable';
import { formatAmount, formatDate } from '../../utils/bookkeepingFormat';
import { useBk } from './useBk';

interface Props {
  groups: EntryGroup[];
  loading: boolean;
  filters: FilterState;
  openKey: string | null;
  onOpenKey: (key: string) => void;
  empty: React.ReactNode;
}

/**
 * Search results collapsed into one row per accountant entry (company + registration
 * no. + entry date — registration numbers are reused), expandable.
 */
export const EntryGroups: React.FC<Props> = ({ groups, loading, filters, openKey, onOpenKey, empty }) => {
  const { t } = useBk();
  const [expanded, setExpanded] = useState<Record<string, MovementRow[] | 'loading'>>({});

  const toggle = async (g: EntryGroup) => {
    // A movement with no entry (ledger-only) is its own group: open it directly.
    if (!g.entry_group_key) { onOpenKey(g.group_key.replace(/^#/, '')); return; }
    if (expanded[g.group_key]) { setExpanded(({ [g.group_key]: _, ...rest }) => rest); return; }
    setExpanded(prev => ({ ...prev, [g.group_key]: 'loading' }));
    const base: FilterState = { ...filters, page: undefined };
    const extra = `&entryGroup=${encodeURIComponent(g.entry_group_key)}`;
    try {
      const rows: MovementRow[] = [];
      // An entry holds at most a few hundred rows; read up to 4 pages.
      for (let page = 1; page <= 4; page++) {
        const res = await bkFetch<MovementsResponse>(`/movements?${toQuery({ ...base, page: String(page) })}${extra}`);
        rows.push(...res.rows);
        if (rows.length >= res.total) break;
      }
      setExpanded(prev => ({ ...prev, [g.group_key]: rows }));
    } catch {
      setExpanded(({ [g.group_key]: _, ...rest }) => rest);
    }
  };

  return (
    <div className="relative overflow-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900" style={{ maxHeight: 'calc(100vh - 200px)', minHeight: 320 }}>
      <table className="w-full min-w-[1040px] border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className={`${th} ${pin} z-20 w-[8.5rem]`}>{t('Date')}</th>
            <th className={th}>{t('Entry')}</th>
            <th className={th}>{t('Description')}</th>
            <th className={th}>{t('Counterparty')}</th>
            <th className={th}>{t('Document')}</th>
            <th className={`${th} text-right`}>{t('Debit')}</th>
            <th className={`${th} text-right`}>{t('Credit')}</th>
            <th className={`${th} text-right`}>{t('Net')}</th>
          </tr>
        </thead>
        <tbody>
          {loading && Array.from({ length: 8 }).map((_, i) => (
            <tr key={i}>{Array.from({ length: 8 }).map((__, j) => <td key={j} className={td}><div className="h-3.5 animate-pulse rounded bg-gray-100 dark:bg-gray-800" style={{ width: `${45 + ((i * 11 + j * 7) % 45)}%` }} /></td>)}</tr>
          ))}
          {!loading && groups.map(g => {
            const state = expanded[g.group_key];
            const isOpen = !!state;
            return (
              <React.Fragment key={g.group_key}>
                <tr onClick={() => toggle(g)} className="group cursor-pointer" aria-expanded={isOpen}>
                  <td className={`${td} ${pin} bg-white transition-colors duration-150 group-hover:bg-gray-50 dark:bg-gray-900 dark:group-hover:bg-gray-800/60`}>
                    <div className="flex items-center gap-2">
                      <ChevronRight size={15} className={`text-gray-400 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
                      <span className="whitespace-nowrap tabular-nums text-gray-700 dark:text-gray-300">{formatDate(g.movement_date)}</span>
                    </div>
                  </td>
                  <td className={`${td} whitespace-nowrap transition-colors duration-150 group-hover:bg-gray-50 dark:group-hover:bg-gray-800/60`}>
                    <div className="font-medium text-gray-900 dark:text-gray-100">{g.registration_no ? `${t('Reg.')} ${g.registration_no}` : '—'}</div>
                    <div className="text-xs text-gray-500">{[g.company, t(g.n === 1 ? '1 movement' : '{n} movements', { n: g.n })].filter(Boolean).join(' · ')}{g.rows_in_entry && g.rows_in_entry > g.n ? ` / ${g.rows_in_entry}` : ''}</div>
                  </td>
                  <td className={`${td} max-w-[24rem] transition-colors duration-150 group-hover:bg-gray-50 dark:group-hover:bg-gray-800/60`}><div className="truncate text-gray-800 dark:text-gray-200" title={g.description ?? undefined}>{g.description || '—'}</div></td>
                  <td className={`${td} max-w-[12rem] text-gray-700 transition-colors duration-150 group-hover:bg-gray-50 dark:text-gray-300 dark:group-hover:bg-gray-800/60`}><div className="truncate" title={g.counterparty ?? undefined}>{g.counterparty || '—'}</div></td>
                  <td className={`${td} max-w-[12rem] text-gray-600 transition-colors duration-150 group-hover:bg-gray-50 dark:text-gray-400 dark:group-hover:bg-gray-800/60`}><div className="truncate">{g.document_ref || '—'}</div></td>
                  <td className={`${td} whitespace-nowrap text-right tabular-nums transition-colors duration-150 group-hover:bg-gray-50 dark:group-hover:bg-gray-800/60`}>{formatAmount(g.debit)}</td>
                  <td className={`${td} whitespace-nowrap text-right tabular-nums transition-colors duration-150 group-hover:bg-gray-50 dark:group-hover:bg-gray-800/60`}>{formatAmount(g.credit)}</td>
                  <td className={`${td} whitespace-nowrap text-right font-semibold tabular-nums transition-colors duration-150 group-hover:bg-gray-50 dark:group-hover:bg-gray-800/60`}>{formatAmount(g.net)}</td>
                </tr>
                {isOpen && (
                  <tr>
                    <td colSpan={8} className="border-b border-gray-200 bg-gray-50/60 p-0 dark:border-gray-800 dark:bg-gray-950/40">
                      {state === 'loading' ? (
                        <div className="flex items-center gap-2 px-6 py-4 text-sm text-gray-500"><Loader2 size={15} className="animate-spin" /></div>
                      ) : (
                        <div className="pl-6">
                          <MovementTable
                            nested rows={state} loading={false} focusedIndex={-1} openKey={openKey} selectable={false}
                            selected={new Map()} onToggle={() => undefined} onTogglePage={() => undefined}
                            onOpen={i => onOpenKey(state[i].movement_key)} empty={null}
                          />
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      {!loading && groups.length === 0 && <div className="px-6 py-16 text-center">{empty}</div>}
    </div>
  );
};
