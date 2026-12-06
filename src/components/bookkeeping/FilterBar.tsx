import React, { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Facets, FilterState, Tab } from './api';
import { formatMonth } from '../../utils/bookkeepingFormat';

interface Props {
  tab: Tab;
  filters: FilterState;
  facets: Facets | null;
  onChange: (next: FilterState) => void;
}

const control = 'h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm text-gray-800 outline-none transition-colors duration-150 focus:border-gray-400 focus:ring-2 focus:ring-gray-900/5 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200 dark:focus:border-gray-600 dark:focus:ring-white/5';
const label = 'mb-1 block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-500';

const Select: React.FC<{ name: string; value?: string; onChange: (v: string) => void; options: { value: string; label: string }[]; all?: string; className?: string }> =
  ({ name, value, onChange, options, all = 'All', className = '' }) => (
    <label className={`min-w-0 ${className}`}>
      <span className={label}>{name}</span>
      <select className={`${control} w-full pr-7`} value={value ?? ''} onChange={e => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );

/** Text input that commits after a short pause so each keystroke is not a query. */
const Debounced: React.FC<{ value?: string; onCommit: (v: string) => void; placeholder?: string; type?: string; className?: string; inputClassName?: string; ariaLabel: string; autoFocus?: boolean }> =
  ({ value, onCommit, placeholder, type = 'text', className, inputClassName = '', ariaLabel, autoFocus }) => {
    const [draft, setDraft] = useState(value ?? '');
    useEffect(() => setDraft(value ?? ''), [value]);
    useEffect(() => {
      if ((value ?? '') === draft) return;
      const t = setTimeout(() => onCommit(draft), 350);
      return () => clearTimeout(t);
    }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
    return (
      <input
        aria-label={ariaLabel} type={type} value={draft} placeholder={placeholder} autoFocus={autoFocus}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') onCommit(draft); }}
        className={`${control} ${inputClassName} ${className ?? ''}`}
      />
    );
  };

const opts = (values: string[] = []) => values.map(v => ({ value: v, label: v }));
const monthOpts = (values: string[] = [], skipOpening = false) =>
  values.filter(v => !skipOpening || !/apertura/i.test(v)).map(v => ({ value: v, label: formatMonth(v, false) }));

const STATUS = [
  { value: 'unreviewed', label: 'Unreviewed' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'changed_since_review', label: 'Changed since review' },
];
const SORT = [
  { value: 'date_desc', label: 'Newest first' },
  { value: 'date_asc', label: 'Oldest first' },
  { value: 'amount_desc', label: 'Largest amount' },
  { value: 'amount_asc', label: 'Smallest amount' },
];

export const FilterBar: React.FC<Props> = ({ tab, filters, facets, onChange }) => {
  const set = (key: keyof FilterState) => (value: string) => onChange({ ...filters, [key]: value || undefined, page: undefined });
  const activeCount = Object.entries(filters).filter(([k, v]) => v && !['sort', 'page', 'q', 'inLedger'].includes(k)).length;
  const clear = () => onChange({ q: tab === 'search' ? filters.q : undefined, inLedger: tab === 'review' ? filters.inLedger : undefined, sort: filters.sort });

  const amount = (
    <div className="min-w-0">
      <span className={label}>Amount (€)</span>
      <div className="flex items-center gap-1.5">
        <Debounced ariaLabel="Minimum amount" type="number" placeholder="Min" value={filters.amountMin} onCommit={set('amountMin')} className="w-full min-w-0" />
        <span className="text-gray-400">–</span>
        <Debounced ariaLabel="Maximum amount" type="number" placeholder="Max" value={filters.amountMax} onCommit={set('amountMax')} className="w-full min-w-0" />
      </div>
    </div>
  );

  if (tab === 'search') {
    return (
      <div className="space-y-3">
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
          <Debounced
            ariaLabel="Search movements" autoFocus value={filters.q} onCommit={set('q')}
            placeholder="Search description, document, registration no., account or Xero account…"
            className="w-full" inputClassName="!h-12 !rounded-xl !pl-11 !text-base"
          />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <label className="min-w-0"><span className={label}>From</span><input type="date" className={`${control} w-full`} value={filters.dateFrom ?? ''} onChange={e => set('dateFrom')(e.target.value)} /></label>
          <label className="min-w-0"><span className={label}>To</span><input type="date" className={`${control} w-full`} value={filters.dateTo ?? ''} onChange={e => set('dateTo')(e.target.value)} /></label>
          <Select name="Booked month" value={filters.bookedMonth} onChange={set('bookedMonth')} options={monthOpts(facets?.bookedMonths)} />
          <Select name="Company" value={filters.company} onChange={set('company')} options={opts(facets?.companies)} />
          <label className="min-w-0"><span className={label}>Account</span><Debounced ariaLabel="Account or Xero account" placeholder="Code or name" value={filters.account} onCommit={set('account')} className="w-full" /></label>
          <Select name="P&L section" value={filters.plSection} onChange={set('plSection')} options={opts(facets?.plSections)} />
          <Select name="Side" value={filters.side} onChange={set('side')} options={[{ value: 'debit', label: 'Debit' }, { value: 'credit', label: 'Credit' }]} all="Debit & credit" />
          {amount}
          <Select name="In ledger" value={filters.inLedger} onChange={set('inLedger')} options={[{ value: 'yes', label: 'In P&L ledger' }, { value: 'no', label: 'Not in ledger' }]} all="Any" />
          <Select name="Review status" value={filters.status} onChange={set('status')} options={STATUS} />
          <Select name="Sort" value={filters.sort} onChange={set('sort')} options={SORT.slice(1)} all={SORT[0].label} />
          {activeCount > 0 && (
            <div className="flex items-end">
              <button onClick={clear} className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm text-gray-500 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-800 dark:hover:bg-gray-800 dark:hover:text-gray-200">
                <X size={14} /> Clear {activeCount}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
      <label className="col-span-2 min-w-0">
        <span className={label}>Search</span>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
          <Debounced ariaLabel="Filter by text" placeholder="Description, document, account…" value={filters.q} onCommit={set('q')} className="w-full" inputClassName="pl-8" />
        </div>
      </label>
      <Select name="Status" value={filters.status} onChange={set('status')} options={STATUS} />
      <Select name="Booked month" value={filters.bookedMonth} onChange={set('bookedMonth')} options={monthOpts(facets?.bookedMonths)} />
      <Select name="Accrual period" value={filters.period} onChange={set('period')} options={monthOpts(facets?.periods)} />
      <Select name="Company" value={filters.company} onChange={set('company')} options={opts(facets?.companies)} />
      <Select name="Report line" value={filters.reportLine} onChange={set('reportLine')} options={opts(facets?.reportLines)} />
      <Select name="Business unit" value={filters.businessUnit} onChange={set('businessUnit')} options={opts(facets?.businessUnits)} />
      <Select name="Accrual rule" value={filters.accrualRule} onChange={set('accrualRule')} options={opts(facets?.accrualRules)} className="md:col-span-2" />
      <Select name="Flags" value={filters.flagged} onChange={set('flagged')} options={[{ value: 'yes', label: 'Flagged / to review' }, { value: 'no', label: 'No flags' }]} />
      {amount}
      <Select name="Sort" value={filters.sort} onChange={set('sort')} options={SORT.slice(1)} all={SORT[0].label} />
      {activeCount > 0 && (
        <div className="flex items-end">
          <button onClick={clear} className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm text-gray-500 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-800 dark:hover:bg-gray-800 dark:hover:text-gray-200">
            <X size={14} /> Clear {activeCount}
          </button>
        </div>
      )}
    </div>
  );
};
