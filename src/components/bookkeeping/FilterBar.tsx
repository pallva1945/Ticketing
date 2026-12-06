import React, { useEffect, useRef, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import type { Facets, FilterState, Tab } from './api';
import { formatAmount } from '../../utils/bookkeepingFormat';
import { useBk, type Bk } from './useBk';

interface Props {
  tab: Tab;
  filters: FilterState;
  facets: Facets | null;
  onChange: (next: FilterState) => void;
  /** Extra controls rendered at the end of the main row (e.g. group toggle). */
  extra?: React.ReactNode;
}

const control = 'h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm text-gray-800 outline-none transition-colors duration-150 focus:border-gray-400 focus:ring-2 focus:ring-gray-900/5 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200 dark:focus:border-gray-600 dark:focus:ring-white/5';
const label = 'mb-1 block text-[11px] font-medium uppercase tracking-wide text-gray-500';

const Select: React.FC<{ name: string; value?: string; onChange: (v: string) => void; options: { value: string; label: string }[]; all: string; className?: string }> =
  ({ name, value, onChange, options, all, className = '' }) => (
    <label className={`min-w-0 ${className}`}>
      <span className={label}>{name}</span>
      <select className={`${control} w-full pr-7`} value={value ?? ''} onChange={e => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );

/** Text input that commits after a short pause so each keystroke is not a query. */
const Debounced: React.FC<{ value?: string; onCommit: (v: string) => void; placeholder?: string; type?: string; className?: string; inputClassName?: string; ariaLabel: string; autoFocus?: boolean; list?: string }> =
  ({ value, onCommit, placeholder, type = 'text', className, inputClassName = '', ariaLabel, autoFocus, list }) => {
    const [draft, setDraft] = useState(value ?? '');
    useEffect(() => setDraft(value ?? ''), [value]);
    useEffect(() => {
      if ((value ?? '') === draft) return;
      const t = setTimeout(() => onCommit(draft), 350);
      return () => clearTimeout(t);
    }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
      <input
        aria-label={ariaLabel} type={type} value={draft} placeholder={placeholder} autoFocus={autoFocus} list={list}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') onCommit(draft); }}
        className={`${control} ${inputClassName} ${className ?? ''}`}
      />
    );
  };

const opts = (values: string[] = [], fmt: (v: string) => string = v => v) => values.map(v => ({ value: v, label: fmt(v) }));

/** Keys shown in the main row; everything else lives in "More filters". */
const PRIMARY: (keyof FilterState)[] = ['q', 'status', 'bookedMonth', 'reportLine'];
const IGNORED: (keyof FilterState)[] = ['sort', 'page'];

function chipLabel(bk: Bk, key: keyof FilterState, value: string): string {
  const { t, v, month } = bk;
  switch (key) {
    case 'q': return `“${value}”`;
    case 'status': return v('status', value);
    case 'bookedMonth': return `${t('Booked month')}: ${month(value)}`;
    case 'period': return `${t('Accrual period')}: ${month(value)}`;
    case 'reportLine': return value;
    case 'company': return `${t('Company')}: ${value}`;
    case 'businessUnit': return v('businessUnit', value);
    case 'accrualRule': return v('rule', value);
    case 'flagged': return value === 'yes' ? t('Flagged / to review') : t('No flags');
    case 'amountMin': return `≥ ${formatAmount(Number(value))}`;
    case 'amountMax': return `≤ ${formatAmount(Number(value))}`;
    case 'dateFrom': return `${t('From')} ${value.split('-').reverse().join('/')}`;
    case 'dateTo': return `${t('To')} ${value.split('-').reverse().join('/')}`;
    case 'account': return `${t('Account')}: ${value}`;
    case 'plSection': return `${t('P&L section')}: ${value}`;
    case 'side': return value === 'debit' ? t('Debit') : t('Credit');
    case 'inLedger': return value === 'yes' ? t('In P&L ledger') : value === 'no' ? t('Not in ledger') : '';
    case 'aiOpinion': return `${t('AI opinion')}: ${value === 'has' ? t('Has an opinion') : value === 'missing' ? t('Missing') : t('Low confidence')}`;
    case 'counterparty': return `${t('Counterparty')}: ${value}`;
    case 'entryGroup': return `${t('Entry')}: ${value.split('|').filter(Boolean).join(' · ')}`;
    default: return value;
  }
}

export const FilterBar: React.FC<Props> = ({ tab, filters, facets, onChange, extra }) => {
  const bk = useBk();
  const { t, v, month } = bk;
  const [moreOpen, setMoreOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const close = (e: MouseEvent) => { if (popRef.current && !popRef.current.contains(e.target as Node)) setMoreOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setMoreOpen(false); } };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true); };
  }, [moreOpen]);

  const set = (key: keyof FilterState) => (value: string) => onChange({ ...filters, [key]: value || undefined, page: undefined });
  // In Review, the P&L/all scope is a separate switch, not a removable filter.
  const scopeKey = (k: string) => tab === 'review' && k === 'inLedger';
  const active = (Object.entries(filters) as [keyof FilterState, string][])
    .filter(([k, val]) => val && !IGNORED.includes(k) && !scopeKey(k));
  const moreCount = active.filter(([k]) => !PRIMARY.includes(k)).length;
  const clearAll = () => onChange({ sort: filters.sort, inLedger: tab === 'review' ? filters.inLedger : undefined });

  const statusOpts = ['unreviewed', 'reviewed', 'decided', 'changed_since_review'].map(s => ({ value: s, label: v('status', s) }));
  const sortOpts = [
    { value: 'date_asc', label: t('Oldest first') },
    { value: 'amount_desc', label: t('Largest amount') },
    { value: 'amount_asc', label: t('Smallest amount') },
  ];

  const more = (
    <div className="relative" ref={popRef}>
      <span className={`${label} invisible`} aria-hidden>·</span>
      <button
        onClick={() => setMoreOpen(o => !o)} aria-expanded={moreOpen}
        className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150 ${moreOpen || moreCount ? 'border-gray-400 bg-white text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:border-gray-700'}`}
      >
        <SlidersHorizontal size={15} /> {t('More filters')}
        {moreCount > 0 && <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-gray-900 px-1.5 text-[11px] tabular-nums text-white dark:bg-white dark:text-gray-900">{moreCount}</span>}
      </button>
      {moreOpen && (
        <div className="absolute right-0 z-40 mt-2 w-[min(92vw,640px)] rounded-xl border border-gray-200 bg-white p-4 shadow-xl dark:border-gray-800 dark:bg-gray-900">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select name={t('Accrual period')} value={filters.period} onChange={set('period')} options={opts(facets?.periods, m => month(m))} all={t('All')} />
            <Select name={t('Company')} value={filters.company} onChange={set('company')} options={opts(facets?.companies)} all={t('All')} />
            <Select name={t('Business unit')} value={filters.businessUnit} onChange={set('businessUnit')} options={opts(facets?.businessUnits, x => v('businessUnit', x))} all={t('All')} />
            <Select name={t('Accrual rule')} value={filters.accrualRule} onChange={set('accrualRule')} options={opts(facets?.accrualRules, x => v('rule', x))} all={t('All')} />
            <Select name={t('P&L section')} value={filters.plSection} onChange={set('plSection')} options={opts(facets?.plSections)} all={t('All')} />
            <label className="min-w-0"><span className={label}>{t('Account')}</span><Debounced ariaLabel={t('Account')} placeholder={t('Code or name')} value={filters.account} onCommit={set('account')} className="w-full" /></label>
            <label className="min-w-0"><span className={label}>{t('From')}</span><input type="date" className={`${control} w-full`} value={filters.dateFrom ?? ''} onChange={e => set('dateFrom')(e.target.value)} /></label>
            <label className="min-w-0"><span className={label}>{t('To')}</span><input type="date" className={`${control} w-full`} value={filters.dateTo ?? ''} onChange={e => set('dateTo')(e.target.value)} /></label>
            <div className="min-w-0">
              <span className={label}>{t('Amount (€)')}</span>
              <div className="flex items-center gap-1.5">
                <Debounced ariaLabel={t('Min')} type="number" placeholder={t('Min')} value={filters.amountMin} onCommit={set('amountMin')} className="w-full min-w-0" />
                <span className="text-gray-400">–</span>
                <Debounced ariaLabel={t('Max')} type="number" placeholder={t('Max')} value={filters.amountMax} onCommit={set('amountMax')} className="w-full min-w-0" />
              </div>
            </div>
            <label className="min-w-0">
              <span className={label}>{t('Counterparty')}</span>
              <Debounced ariaLabel={t('Counterparty')} placeholder={t('Supplier or customer')} value={filters.counterparty} onCommit={set('counterparty')} className="w-full" list="bk-counterparties" />
              <datalist id="bk-counterparties">{(facets?.counterparties ?? []).map(c => <option key={c} value={c} />)}</datalist>
            </label>
            <Select name={t('AI opinion')} value={filters.aiOpinion} onChange={set('aiOpinion')} options={[{ value: 'has', label: t('Has an opinion') }, { value: 'missing', label: t('Missing') }, { value: 'low', label: t('Low confidence') }]} all={t('Any')} />
            <Select name={t('Side')} value={filters.side} onChange={set('side')} options={[{ value: 'debit', label: t('Debit') }, { value: 'credit', label: t('Credit') }]} all={t('Debit & credit')} />
            <Select name={t('Flags')} value={filters.flagged} onChange={set('flagged')} options={[{ value: 'yes', label: t('Flagged / to review') }, { value: 'no', label: t('No flags') }]} all={t('All')} />
            {tab === 'search' && <Select name={t('In ledger')} value={filters.inLedger} onChange={set('inLedger')} options={[{ value: 'yes', label: t('In P&L ledger') }, { value: 'no', label: t('Not in ledger') }]} all={t('Any')} />}
            <Select name={t('Sort')} value={filters.sort} onChange={set('sort')} options={sortOpts} all={t('Newest first')} />
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3 dark:border-gray-800">
            <button onClick={clearAll} disabled={!active.length} className="text-sm text-gray-500 transition-colors duration-150 hover:text-gray-900 disabled:opacity-40 dark:hover:text-white">{t('Clear all')}</button>
            <button onClick={() => setMoreOpen(false)} className="h-8 rounded-lg bg-gray-900 px-3 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">{t('Done')}</button>
          </div>
        </div>
      )}
    </div>
  );

  const primary = (
    <>
      <Select name={t('Status')} value={filters.status} onChange={set('status')} options={statusOpts} all={t('All')} className="w-full sm:w-44" />
      <Select name={t('Booked month')} value={filters.bookedMonth} onChange={set('bookedMonth')} options={opts(facets?.bookedMonths, m => month(m))} all={t('All')} className="w-full sm:w-40" />
      <Select name={t('Report line')} value={filters.reportLine} onChange={set('reportLine')} options={opts(facets?.reportLines)} all={t('All')} className="w-full sm:w-52" />
    </>
  );

  return (
    <div className="space-y-3">
      {tab === 'search' && (
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
          <Debounced
            ariaLabel={t('Search')} autoFocus value={filters.q} onCommit={set('q')}
            placeholder={t('Search description, counterparty, document, account, AI opinion, note…')}
            className="w-full" inputClassName="!h-12 !rounded-xl !pl-11 !text-base"
          />
        </div>
      )}
      <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
        {tab === 'review' && (
          <label className="col-span-2 min-w-0 sm:w-72">
            <span className={label}>{t('Search')}</span>
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
              <Debounced ariaLabel={t('Search')} placeholder={t('Description, document, account…')} value={filters.q} onCommit={set('q')} className="w-full" inputClassName="pl-8" />
            </div>
          </label>
        )}
        {primary}
        {more}
        {extra && <div className="col-span-2 flex items-end sm:ml-auto">{extra}</div>}
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {active.map(([k, val]) => (
            <span key={k} className="inline-flex h-7 max-w-[22rem] items-center gap-1 rounded-full border border-gray-200 bg-white pl-2.5 pr-1 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
              <span className="truncate" title={chipLabel(bk, k, val)}>{chipLabel(bk, k, val)}</span>
              <button onClick={() => set(k)('')} aria-label={t('Remove filter')} className="rounded-full p-0.5 text-gray-400 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"><X size={12} /></button>
            </span>
          ))}
          <button onClick={clearAll} className="ml-1 text-xs text-gray-500 transition-colors duration-150 hover:text-gray-900 dark:hover:text-white">{t('Clear all')}</button>
        </div>
      )}
    </div>
  );
};
