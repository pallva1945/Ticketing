import React, { useEffect, useState } from 'react';
import { ChevronDown, Timer } from 'lucide-react';
import { bkFetch, type WorkloadMonth, type WorkloadResponse } from './api';
import { useBk } from './useBk';

const h1 = (n: number) => n.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const units = (n: number) => n.toLocaleString('it-IT', { maximumFractionDigits: 2 });
const toMonth = (period: string) => period.slice(0, 7);

/** Month shown in the strip: the Review working month if it has a row, else the latest period. */
export function pickWorkloadMonth(months: WorkloadMonth[], working: string | undefined): WorkloadMonth | undefined {
  if (!months.length) return undefined;
  return (working && months.find(m => toMonth(m.period) === working)) || months[months.length - 1];
}

const Bar: React.FC<{ m: WorkloadMonth; className?: string }> = ({ m, className = 'h-1.5' }) => {
  const complete = m.hoursLeft === 0;
  const pct = m.hoursNeeded > 0 ? Math.min(100, Math.max(0, (m.hoursDone / m.hoursNeeded) * 100)) : complete ? 100 : 0;
  return (
    <div className={`${className} overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800`}>
      <div className={`h-full rounded-full ${complete ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
    </div>
  );
};

/** Workload state shared by the compact card (in the Bookkeeping status row) and its full-width detail. */
export function useWorkload(workingMonth: string | undefined) {
  const [data, setData] = useState<WorkloadResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    bkFetch<WorkloadResponse>('/workload')
      .then(d => { if (!cancelled) { setData(d); setFailed(false); } })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  const current = data ? pickWorkloadMonth(data.months, workingMonth) : undefined;
  const detail = data?.months.find(m => m.period === selected) ?? current;
  return { data, failed, open, setOpen, setSelected, current, detail };
}
type Workload = ReturnType<typeof useWorkload>;

const tone = (left: number) => (left === 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400');

/** Compact card: calculated hours (needed / done / left) for the working month. Click opens the detail below the row. */
export const WorkloadCard: React.FC<{ w: Workload }> = ({ w }) => {
  const { t, month } = useBk();
  const { data, failed, open, setOpen, current } = w;
  const title = (suffix?: string) => (
    <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500"><Timer size={13} />{t('Workload')}{suffix ? ` · ${suffix}` : ''}</span>
  );
  const stat = (label: string, value: number, className = 'text-gray-900 dark:text-gray-100') => (
    <div className="min-w-0">
      <div className="truncate text-[11px] text-gray-500">{label}</div>
      <div className={`text-lg font-semibold tabular-nums leading-tight ${className}`}>{h1(value)}</div>
    </div>
  );
  const card = 'flex h-full flex-col rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900';

  if (failed || !data || !current) {
    return (
      <div className={card} aria-busy={!failed && !data}>
        {title()}
        {failed ? <p className="mt-2 text-sm text-gray-500">{t('Workload not available')}</p>
          : !data ? <div className="mt-2 h-10 w-full animate-pulse rounded bg-gray-100 dark:bg-gray-800" />
          : <p className="mt-2 text-sm text-gray-500">{t('No workload data yet.')}</p>}
      </div>
    );
  }
  return (
    <button
      onClick={() => setOpen(o => !o)} aria-expanded={open} title={t('Calculated hours, not measured')}
      className={`${card} text-left transition-colors duration-150 hover:border-gray-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 dark:hover:border-gray-700`}
    >
      <div className="flex w-full items-center justify-between gap-2">
        {title(`${month(toMonth(current.period), true)} ${current.period.slice(0, 4)}`)}
        <ChevronDown size={16} className={`shrink-0 text-gray-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} aria-label={t(open ? 'Hide workload detail' : 'Show workload detail')} />
      </div>
      <div className="mt-2 grid w-full grid-cols-3 gap-3">
        {stat(t('Hours needed'), current.hoursNeeded)}
        {stat(t('Hours done'), current.hoursDone)}
        {stat(t('Hours left'), current.hoursLeft, tone(current.hoursLeft))}
      </div>
      <div className="mt-auto w-full pt-2"><Bar m={current} /></div>
      <p className="mt-1 text-[11px] text-gray-500">{t('Calculated hours, not measured')}</p>
    </button>
  );
};

/** Full-width table of all months + tasks of the selected month, shown under the status row when the card is open. */
export const WorkloadDetail: React.FC<{ w: Workload }> = ({ w }) => {
  const { t, month } = useBk();
  const { data, open, setSelected, detail } = w;
  if (!open || !data || !detail) return null;
  return (
    <div className="mt-3 rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
          <div className="grid gap-6 px-4 py-4 dark:border-gray-800 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="pb-2 font-medium">{t('Month')}</th>
                  <th className="pb-2 text-right font-medium">{t('Hours needed')}</th>
                  <th className="pb-2 text-right font-medium">{t('Hours done')}</th>
                  <th className="pb-2 text-right font-medium">{t('Hours left')}</th>
                </tr>
              </thead>
              <tbody>
                {data.months.map(m => {
                  const active = m.period === detail.period;
                  return (
                    <tr key={m.period} onClick={() => setSelected(m.period)} aria-selected={active}
                      className={`cursor-pointer border-t border-gray-100 tabular-nums dark:border-gray-800 ${active ? 'bg-gray-100 dark:bg-gray-800' : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'}`}>
                      <td className="py-1.5 pl-1">
                        <button onClick={() => setSelected(m.period)} className="font-medium text-gray-900 dark:text-gray-100">{month(toMonth(m.period))}</button>
                      </td>
                      <td className="py-1.5 text-right">{h1(m.hoursNeeded)}</td>
                      <td className="py-1.5 text-right">{h1(m.hoursDone)}</td>
                      <td className={`py-1.5 pr-1 text-right font-medium ${tone(m.hoursLeft)}`}>{h1(m.hoursLeft)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="min-w-0">
              <div className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">{t('Tasks in {month}', { month: `${month(toMonth(detail.period), true)} ${detail.period.slice(0, 4)}` })}</div>
              {detail.tasks.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-gray-500">
                        <th className="pb-2 font-medium">{t('Task')}</th>
                        <th className="pb-2 text-right font-medium">{t('Units done / needed')}</th>
                        <th className="pb-2 text-right font-medium">{t('Minutes per unit')}</th>
                        <th className="pb-2 text-right font-medium">{t('Hours needed')}</th>
                        <th className="pb-2 text-right font-medium">{t('Hours done')}</th>
                        <th className="pb-2 text-right font-medium">{t('Hours left')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.tasks.map(task => (
                        <tr key={task.taskType} className="border-t border-gray-100 tabular-nums dark:border-gray-800">
                          <td className="py-1.5 pr-3 text-gray-900 dark:text-gray-100">{task.taskName}</td>
                          <td className="whitespace-nowrap py-1.5 text-right">{units(task.unitsDone)} / {units(task.unitsNeeded)} <span className="text-gray-500">{task.unit}</span></td>
                          <td className="py-1.5 text-right">{units(task.minutesPerUnit)}</td>
                          <td className="py-1.5 text-right">{h1(task.hoursNeeded)}</td>
                          <td className="py-1.5 text-right">{h1(task.hoursDone)}</td>
                          <td className={`py-1.5 text-right font-medium ${tone(task.hoursLeft)}`}>{h1(task.hoursLeft)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-gray-500">{t('No task detail for this month.')}</p>}
            </div>
          </div>
    </div>
  );
};
