import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PlResponse, PlRow, PlSection } from './financeApi';
import { useFinanceReport, type FinanceReport, goodBad, money, pct, ReportFrame, SkeletonTable, stickyCol, stickyCorner, stickyHead } from './FinanceBits';
import { LoadFailed, UpdatedStamp } from '../bookkeeping/ReadOnlyBits';
import type { Bk } from '../bookkeeping/useBk';
import { plLineLabel } from '../../utils/plLabels';
import { PlDetailDrawer, type CellFigures } from './PlDetailDrawer';
import { detailHash, parseDetailHash, PL_TOKENS, type PlDetailTarget } from './plDetail';

type Mode = 'actual' | 'budget' | 'variance';
type Kind = 'line' | 'subtotal' | 'key';
/** Which ledger entries a row's cells open: one line, a section, Total revenue, EBITDA or Net result. */
type RowTarget = { line: string; section?: string };

/** Clickable figure: button semantics (Enter/Space), keeps its colour, underline on hover. */
const linkCls = 'cursor-pointer rounded-sm hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500';
const BLUE = 'text-blue-600 dark:text-blue-400';

/**
 * Traditional income statement, July–June. The toggle views are exclusive: Actual (closed
 * months + YTD Actual, each with the budget in small type underneath), Budget (12 months + YTD Budget + Full year Budget), Variance (closed
 * months + YTD Variance + YTD Variance %). Year to date covers closed months only.
 * Amounts: revenue positive, cost negative, so Variance = Actual − Budget is good when positive.
 */
export const PlTab: React.FC<{ bk: Bk; report: FinanceReport<PlResponse> }> = ({ bk, report }) => {
  const { t } = bk;
  const [preview, setPreview] = useState(!window.location.hash.includes('detail='));
  const xshop = useFinanceReport<PlResponse>('/pl-xshop',preview);
  const { data, loading, failed, retry, refresh } = preview ? xshop : report;
  const it = bk.lang === 'it';
  const fmt = new Intl.NumberFormat(it?'it-IT':'en-IE',{style:'currency',currency:'EUR'});
  const impact = data?.reconciliation?.reduce((n,r)=>n+r.delta,0) ?? 0;
  const [mode, setMode] = useState<Mode>('actual');

  // Detail drawer, deep-linked as #finance?detail=<line>&month=<YYYY-MM|ytd>[&section=…]; Back closes it.
  const [detail, setDetail] = useState<PlDetailTarget | null>(() => parseDetailHash(window.location.hash));
  const pushed = useRef(false);
  useEffect(() => {
    const onHash = () => { if (/^#finance(\?|$)/.test(window.location.hash)) setDetail(parseDetailHash(window.location.hash)); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const openDetail = (target: PlDetailTarget) => { pushed.current = true; window.location.hash = detailHash(target); };
  const closeDetail = useCallback(() => {
    if (pushed.current) { pushed.current = false; window.history.back(); return; }
    window.history.replaceState(null, '', '#finance');
    setDetail(null);
  }, []);
  const clickable = (target: RowTarget, month: string, content: React.ReactNode, tone: string, label: string) => preview ? <span className={tone}>{content}</span> : (
    <span role="button" tabIndex={0} aria-label={label} className={`${linkCls} ${tone}`}
      onClick={() => openDetail({ ...target, month })}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail({ ...target, month }); } }}>
      {content}
    </span>
  );
  // Actual / Variance: closed months only. Budget: all 12 months plus the full-year total.
  const allMonths = data?.months ?? [];
  const months = allMonths.map((m, i) => ({ ...m, i })).filter(m => mode === 'budget' || m.closed);
  const cols = 1 + (data ? months.length : 12) + (mode === 'actual' ? 1 : 2);
  const seg = (active: boolean) => `rounded-md px-3 py-1.5 font-medium transition-colors duration-150 ${active ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`;

  /** Actual view only: the budget in small muted type under the actual. */
  const withBudget = (main: React.ReactNode, budget: number | null) => (
    <>
      <span className="block">{main}</span>
      <span className="block text-[10px] font-normal leading-tight text-gray-400 dark:text-gray-500">{money(budget)}</span>
    </>
  );
  /** Each view shows one kind of figure only: actuals (budget underneath), budgets, or variances. */
  const cell = (r: PlRow, i: number, target: RowTarget, label: string) => {
    const closed = allMonths[i]?.closed;
    const month = allMonths[i]?.month ?? '';
    const a = r.actual[i]; const b = r.budget[i];
    const aria = `${label} · ${bk.month(month)}`;
    if (mode === 'budget') return <span className={closed ? '' : 'text-gray-400 dark:text-gray-500'}>{money(b)}</span>;
    if (mode === 'variance') {
      if (b === null && Math.round(a ?? 0) === 0) return <span className="text-gray-400">—</span>;
      const v = (a ?? 0) - (b ?? 0);
      return closed && a !== null ? clickable(target, month, money(v), goodBad(v), aria) : <span className={goodBad(v)}>{money(v)}</span>;
    }
    return withBudget(closed && a !== null ? clickable(target, month, money(a), BLUE, aria) : money(a), b);
  };
  const fullYearBudget = (r: PlRow) => (r.budget.some(b => b !== null) ? money(r.budget.reduce<number>((sum, b) => sum + (b ?? 0), 0)) : '—');
  const hasYtd = !!data?.closedMonths.length;
  const ytdLink = (r: RowTarget, content: React.ReactNode, tone: string, label: string) =>
    (hasYtd ? clickable(r, 'ytd', content, tone, `${label} · ${t('Year to date')}`) : content);
  const totals: { head: string; value: (r: PlRow, target: RowTarget, label: string) => React.ReactNode; tone?: (r: PlRow) => string }[] =
    mode === 'actual' ? [{ head: 'YTD Actual', value: (r, tg, l) => withBudget(ytdLink(tg, money(r.ytd.actual), BLUE, l), r.ytd.budget) }]
      : mode === 'budget' ? [{ head: 'YTD Budget', value: r => money(r.ytd.budget) }, { head: 'Full year Budget', value: fullYearBudget }]
        : [
          { head: 'YTD Variance', value: (r, tg, l) => ytdLink(tg, money(r.ytd.variance), '', l), tone: r => goodBad(r.ytd.variance) },
          { head: 'YTD Variance %', value: (r, tg, l) => ytdLink(tg, pct(r.ytd.variancePct), '', l), tone: r => goodBad(r.ytd.variance) },
        ];

  const rowEl = (label: string, r: PlRow, kind: Kind, key: string, target: RowTarget) => {
    const strong = kind !== 'line';
    const bg = kind === 'key' ? 'bg-gray-50 dark:bg-gray-900' : 'bg-white dark:bg-gray-950';
    return (
      <tr key={key} className={`${kind === 'line' ? 'border-b border-gray-100 dark:border-gray-800/60' : 'border-y border-gray-200 dark:border-gray-700'} ${bg} ${strong ? 'font-semibold' : ''}`}>
        <th scope="row" className={`${stickyCol} ${bg} whitespace-nowrap px-3 py-2 text-left ${kind === 'line' ? 'pl-6 font-normal' : ''}`}>{label}</th>
        {months.map(m => (
          <td key={m.month} className={`whitespace-nowrap px-3 py-2 text-right ${m.closed ? '' : 'bg-gray-50/60 dark:bg-gray-900/30'}`}>{cell(r, m.i, target, label)}</td>
        ))}
        {totals.map((c, i) => (
          <td key={c.head} className={`whitespace-nowrap px-3 py-2 text-right ${i === 0 ? 'border-l border-gray-200 dark:border-gray-800' : ''} ${c.tone?.(r) ?? ''}`}>{c.value(r, target, label)}</td>
        ))}
      </tr>
    );
  };
  const sectionHead = (title: string, key: string) => (
    <tr key={key} className="bg-white dark:bg-gray-950">
      <th scope="rowgroup" className={`${stickyCol} px-3 pb-1 pt-4 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500`}>{title}</th>
      <td colSpan={cols - 1} />
    </tr>
  );
  const section = (s: PlSection) => [
    sectionHead(t(s.title), `h-${s.id}`),
    ...s.lines.map(l => rowEl(plLineLabel(l.label), l, 'line', `${s.id}-${l.label}`, { line: l.label })),
    rowEl(t(s.subtotal.label), s.subtotal, 'subtotal', `t-${s.id}`, s.id === 'revenue' ? { line: PL_TOKENS.revenue } : { line: PL_TOKENS.section, section: s.title }),
  ];

  /** Header figures for the open cell, from the P&L on screen (null while it loads or if the link is stale). */
  const figures = (target: PlDetailTarget): CellFigures | null => {
    if (!data) return null;
    const all = [data.revenue, ...data.costs, data.below];
    let row: PlRow | undefined; let title = '';
    if (target.line === PL_TOKENS.revenue) { row = data.revenue.subtotal; title = t(row.label); }
    else if (target.line === PL_TOKENS.ebitda) { row = data.ebitda; title = 'EBITDA'; }
    else if (target.line === PL_TOKENS.all) { row = data.net; title = t('Net result'); }
    else if (target.line === PL_TOKENS.section) { row = all.find(s => s.title === target.section)?.subtotal; title = row ? t(row.label) : ''; }
    else { row = all.flatMap(s => s.lines).find(l => l.label === target.line); title = plLineLabel(target.line); }
    if (!row) return null;
    const i = data.months.findIndex(m => m.month === target.month);
    const actual = target.month === 'ytd' ? row.ytd.actual : i >= 0 ? row.actual[i] ?? 0 : 0;
    const budget = target.month === 'ytd' ? row.ytd.budget : i >= 0 ? row.budget[i] : null;
    return { title, actual, budget, showVariance: mode === 'variance' };
  };

  return (
    <div className="space-y-3 pb-10 pt-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button className={seg(!preview)} aria-pressed={!preview} onClick={()=>setPreview(false)}>{it?'Contabilità pubblicata':'Published books'}</button>
        <button className={seg(preview)} aria-pressed={preview} onClick={()=>{if(detail)closeDetail();setPreview(true)}}>{it?'Anteprima COGS XShop':'XShop COGS preview'}</button>
      </div>
      {preview && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        <p>{it?'Proposta non contabilizzata. Solo mesi chiusi. Dettagli contabili e PDF restano sui valori pubblicati.':'Unposted proposal for closed months. Ledger details and PDF still use published amounts.'}</p>
        {data?.reconciliation && <details className="mt-2">
          <summary className="cursor-pointer font-semibold">{it?'Variazione EBITDA e risultato netto':'Change to EBITDA and net result'}: {fmt.format(impact)}</summary>
          <p className="my-2 text-xs">{it?'Costi registrati, di catalogo e da prodotti simili. Per le vendite irrisolte resta la quota della stima precedente. Omaggi esclusi.':'Recorded, catalogue and comparable product costs. Unresolved sales retain their share of the previous provision. Gifts excluded.'}</p>
          <div className="overflow-auto"><table className="w-full text-right text-xs tabular-nums [&_td]:p-2 [&_th]:p-2"><thead><tr>
            {(it?['Mese','Area','Costo precedente','COGS proposto','Riserva residua','Effetto EBITDA']:['Month','Area','Prior cost','Proposed COGS','Retained provision','EBITDA impact']).map(h=><th key={h}>{h}</th>)}
          </tr></thead><tbody>{data.reconciliation.map(r=><tr key={r.month+r.segment}><td>{r.month}</td><td>{r.segment}</td><td>{fmt.format(r.previous)}</td><td>{fmt.format(r.cost)}</td><td>{fmt.format(r.retained)}</td><td className={goodBad(r.delta)}>{fmt.format(r.delta)}</td></tr>)}</tbody></table></div>
        </details>}
      </div>}
      {!preview && detail && <PlDetailDrawer key={detailHash(detail)} bk={bk} target={detail} cell={figures(detail)} onClose={closeDetail} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm dark:border-gray-800 dark:bg-gray-900" role="group" aria-label={t('Monthly columns')}>
          {(['actual', 'budget', 'variance'] as const).map(id => (
            <button key={id} onClick={() => setMode(id)} aria-pressed={mode === id} className={seg(mode === id)}>{t(id === 'actual' ? 'Actual' : id === 'budget' ? 'Budget' : 'Variance')}</button>
          ))}
        </div>
        <UpdatedStamp updatedAt={data?.updatedAt} loading={loading} onRefresh={refresh} />
      </div>

      {failed ? <LoadFailed message={t('Could not load the P&L.')} onRetry={retry} /> : (
        <ReportFrame stale={loading && !!data} busy={loading}>
          <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
            <thead>
              <tr className="text-xs font-medium text-gray-500">
                <th className={`${stickyCorner} min-w-[220px] border-b border-gray-200 px-3 py-2 text-left align-bottom dark:border-gray-800`}>{data ? t('Season {season}', { season: data.fiscalYear }) : ''}</th>
                {(data ? months : Array.from({ length: 12 }, (_, i) => ({ month: String(i), closed: true, i }))).map(m => (
                  <th key={m.month} className={`${stickyHead} min-w-[96px] whitespace-nowrap border-b border-gray-200 px-3 py-2 text-right align-bottom dark:border-gray-800 ${m.closed ? 'text-gray-700 dark:text-gray-300' : 'text-gray-400 dark:text-gray-600'}`}>
                    {data ? bk.month(m.month) : ''}
                    <span className="block text-[10px] font-normal">{data ? t(mode === 'actual' ? 'Actual · budget' : mode === 'budget' ? 'Budget' : 'Variance') : ''}</span>
                  </th>
                ))}
                {totals.map((c, i) => (
                  <th key={c.head} className={`${stickyHead} min-w-[110px] whitespace-nowrap border-b border-gray-200 px-3 py-2 text-right align-bottom text-gray-700 dark:border-gray-800 dark:text-gray-300 ${i === 0 ? 'border-l' : ''}`}>{t(c.head)}</th>
                ))}
              </tr>
            </thead>
            {loading && !data ? <SkeletonTable cols={cols} /> : data && (
              <tbody>
                {section(data.revenue)}
                {data.costs.flatMap(section)}
                {rowEl('EBITDA', data.ebitda, 'key', 'ebitda', { line: PL_TOKENS.ebitda })}
                {section(data.below)}
                {rowEl(t('Net result'), data.net, 'key', 'net', { line: PL_TOKENS.all })}
              </tbody>
            )}
          </table>
        </ReportFrame>
      )}
      <p className="text-xs text-gray-500">
        {t('Year to date compares the closed months only ({months}). Variance: green is better for the club than the budget, red is worse.', {
          months: data?.closedMonths.length ? `${bk.month(data.closedMonths[0])} – ${bk.month(data.closedMonths[data.closedMonths.length - 1])}` : '—',
        })}
      </p>
    </div>
  );
};
