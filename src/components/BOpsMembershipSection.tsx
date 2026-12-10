import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Contact, Loader2, Search } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { useRomeDay } from '../hooks/useRomeDay';
import { formatEuro } from '../utils/currency';
import {
  ageOn, filterMemberships, membershipSummary, membershipsCsv, NO_FILTERS, sortMemberships,
  type Breakdown, type MembershipFilters, type MembershipRow, type SortKey,
} from '../utils/membership';

type State =
  | { status: 'loading' }
  | { status: 'ok'; rows: MembershipRow[] }
  | { status: 'denied' }
  | { status: 'unavailable' };

const PAGE = 50;
const options = (rows: MembershipRow[], pick: (r: MembershipRow) => string) => [...new Set(rows.map(pick).filter(Boolean))].sort();

/**
 * Membership CRM inside the BOps revenue page: members from BigQuery `membership_db` (CRM permission),
 * KPIs, small breakdowns and a searchable table. "Accrued to date" is the ledger's Membership line.
 */
export function BOpsMembershipSection({ accrued, accruedThrough }: { accrued: number | null; accruedThrough: string }) {
  const { t } = useLanguage();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const today = useRomeDay();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [filters, setFilters] = useState<MembershipFilters>(NO_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'last_name', dir: 'asc' });
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/bops/memberships', { credentials: 'include' })
      .then(async r => {
        const body = await r.json().catch(() => null);
        if (cancelled) return;
        if (r.status === 401 || r.status === 403) setState({ status: 'denied' });
        else if (!r.ok || !body?.success || !Array.isArray(body.rows)) setState({ status: 'unavailable' });
        else setState({ status: 'ok', rows: body.rows });
      })
      .catch(() => { if (!cancelled) setState({ status: 'unavailable' }); });
    return () => { cancelled = true; };
  }, []);

  const rows = state.status === 'ok' ? state.rows : [];
  const summary = useMemo(() => membershipSummary(rows), [rows]);
  const filtered = useMemo(() => filterMemberships(rows, filters), [rows, filters]);
  const sorted = useMemo(() => sortMemberships(filtered, sort.key, sort.dir, today), [filtered, sort, today]);
  useEffect(() => setShown(PAGE), [filters, sort]);

  const cardClass = `rounded-xl border shadow-sm p-5 ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-100'}`;
  const labelClass = `text-xs font-medium ${isDark ? 'text-gray-400' : 'text-gray-500'}`;
  const valueClass = `text-2xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`;
  const muted = `text-[11px] ${isDark ? 'text-gray-400' : 'text-gray-500'}`;
  const inputClass = `rounded-lg border px-2.5 py-1.5 text-xs ${isDark ? 'bg-gray-800 border-gray-700 text-white' : 'bg-white border-gray-200 text-gray-800'}`;

  const header = (
    <div className="flex items-center gap-3">
      <div className="p-2.5 bg-emerald-100 dark:bg-emerald-900/20 rounded-xl"><Contact className="text-emerald-600" size={20} /></div>
      <div>
        <h3 className={`text-lg font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>{t('Membership')}</h3>
        <p className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{t('Members CRM')} · 26/27</p>
      </div>
    </div>
  );

  if (state.status !== 'ok') {
    const text = state.status === 'loading' ? t('Loading members…')
      : state.status === 'denied' ? t('Member details require CRM (Ticketing) access.')
      : t('Membership data not loaded yet');
    return (
      <section className="space-y-4" data-testid="membership-section">
        {header}
        <div className={`${cardClass} flex items-center gap-2 text-sm ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
          {state.status === 'loading' && <Loader2 size={14} className="animate-spin" />}{text}
        </div>
      </section>
    );
  }

  const download = () => {
    const blob = new Blob(['\uFEFF' + membershipsCsv(sorted, today)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `memberships_${today}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const kpi = (label: string, value: string, sub?: string) => (
    <div className={cardClass}>
      <div className={labelClass}>{label}</div>
      <div className={`${valueClass} mt-1`}>{value}</div>
      {sub && <div className={`mt-1 ${muted}`}>{sub}</div>}
    </div>
  );

  const breakdownCard = (title: string, items: Breakdown[], translate = false) => (
    <div className={cardClass}>
      <h4 className={`text-sm font-semibold mb-3 ${isDark ? 'text-white' : 'text-gray-800'}`}>{title}</h4>
      <div className="space-y-2">
        {items.map(b => (
          <div key={b.key}>
            <div className="flex justify-between text-xs">
              <span className={`truncate ${isDark ? 'text-gray-200' : 'text-gray-700'}`}>{translate ? t(b.key) : b.key}</span>
              <span className={`tabular-nums ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>{b.members} · {formatEuro(b.gross)}</span>
            </div>
            <div className={`mt-1 h-1.5 rounded-full ${isDark ? 'bg-gray-800' : 'bg-gray-100'}`}>
              <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${summary.members ? (b.members / summary.members) * 100 : 0}%` }} />
            </div>
          </div>
        ))}
        {!items.length && <p className={muted}>—</p>}
      </div>
    </div>
  );

  const select = (key: keyof MembershipFilters, label: string, values: string[], labelOf: (v: string) => string = v => v) => (
    <select aria-label={label} value={filters[key]} onChange={e => setFilters(f => ({ ...f, [key]: e.target.value }))} className={inputClass}>
      <option value="">{label}: {t('All')}</option>
      {values.map(v => <option key={v} value={v}>{labelOf(v)}</option>)}
    </select>
  );

  const columns: { key: SortKey; label: string; right?: boolean }[] = [
    { key: 'last_name', label: t('Last name') }, { key: 'name', label: t('Name') }, { key: 'email', label: 'Email' },
    { key: 'cell', label: t('Mobile') }, { key: 'age', label: t('Age'), right: true }, { key: 'province', label: t('Province') },
    { key: 'pv_zone', label: t('Zone') }, { key: 'seat', label: t('Seat') }, { key: 'package', label: t('Package') },
    { key: 'sell', label: t('Sell') }, { key: 'pass_price_gross', label: t('Pass price'), right: true },
    { key: 'membership_gross', label: t('Membership gross'), right: true }, { key: 'buy_date', label: t('Buy date') },
  ];
  const holderLabel = (v: string) => v === 'person' ? t('Persons') : v === 'company' ? t('Companies') : v === 'unassigned' ? t('Unassigned') : v;
  const statusLabel = (v: string) => v === 'paid' ? t('Paid') : v === 'included_sponsorship' ? t('Included in sponsorship') : v;
  const td = `py-2 px-2 whitespace-nowrap ${isDark ? 'text-gray-200' : 'text-gray-700'}`;

  return (
    <section className="space-y-4" data-testid="membership-section">
      {header}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpi(t('Members'), String(summary.members))}
        {kpi(t('Paid memberships'), String(summary.paid))}
        {kpi(t('Included in sponsorship'), String(summary.includedSponsorship))}
        {kpi(t('Membership revenue (gross)'), formatEuro(summary.gross))}
        {kpi(t('Membership revenue (net)'), formatEuro(summary.net))}
        {kpi(t('Accrued to date'), accrued === null ? '—' : formatEuro(accrued), accrued === null ? t('No Membership line in the ledger') : `${t('Ledger')} · ${t('through')} ${accruedThrough}`)}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {breakdownCard(t('By package'), summary.byPackage)}
        {breakdownCard(t('By zone'), summary.byZone)}
        {breakdownCard(t('By sell'), summary.bySell)}
        {breakdownCard(t('Persons vs companies'), summary.byHolder, true)}
      </div>

      <div className={cardClass}>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={filters.q} onChange={e => setFilters(f => ({ ...f, q: e.target.value }))} placeholder={t('Search name, email, seat or group')}
              className={`${inputClass} w-full pl-7`} />
          </div>
          {select('status', t('Status'), options(rows, r => r.status), statusLabel)}
          {select('package', t('Package'), options(rows, r => r.package))}
          {select('zone', t('Zone'), options(rows, r => r.pv_zone))}
          {select('sell', t('Sell'), options(rows, r => r.sell))}
          {select('holder', t('Holder'), options(rows, r => r.holder_type), holderLabel)}
          <button type="button" onClick={download} disabled={!sorted.length}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${isDark ? 'border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}>
            <Download size={13} /> CSV
          </button>
        </div>
        <p className={`mb-2 ${muted}`}>{sorted.length} / {rows.length} {t('members')}</p>
        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full text-xs min-w-[1100px]">
            <thead>
              <tr className={`border-b ${isDark ? 'border-gray-800' : 'border-gray-100'}`}>
                {columns.map(c => (
                  <th key={c.key} className={`py-2.5 px-2 font-semibold whitespace-nowrap ${c.right ? 'text-right' : 'text-left'} ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                    <button type="button" onClick={() => setSort(s => ({ key: c.key, dir: s.key === c.key && s.dir === 'asc' ? 'desc' : 'asc' }))} className="inline-flex items-center gap-1 hover:text-emerald-600">
                      {c.label}{sort.key === c.key && (sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.slice(0, shown).map((r, i) => (
                <tr key={r.membership_id || i} className={`border-b ${isDark ? 'border-gray-800/50' : 'border-gray-50'}`}>
                  <td className={`${td} font-medium`}>{r.last_name || '—'}</td>
                  <td className={td}>{r.name || '—'}</td>
                  <td className={td}>{r.email || '—'}</td>
                  <td className={td}>{r.cell || '—'}</td>
                  <td className={`${td} text-right tabular-nums`}>{ageOn(r.dob, today) ?? '—'}</td>
                  <td className={td}>{r.province || '—'}</td>
                  <td className={td}>{r.pv_zone || '—'}</td>
                  <td className={td}>{r.seat || '—'}</td>
                  <td className={td}>{r.package || '—'}</td>
                  <td className={td}>{r.sell || '—'}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.pass_price_gross === null ? '—' : formatEuro(r.pass_price_gross)}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.membership_gross === null ? '—' : formatEuro(r.membership_gross)}</td>
                  <td className={td}>{r.buy_date ? r.buy_date.slice(0, 10) : '—'}</td>
                </tr>
              ))}
              {!sorted.length && <tr><td colSpan={columns.length} className={`py-6 text-center ${muted}`}>{t('No members match these filters.')}</td></tr>}
            </tbody>
          </table>
        </div>
        {sorted.length > shown && (
          <button type="button" onClick={() => setShown(n => n + PAGE)} className="mt-3 text-xs font-medium text-emerald-600 hover:underline">
            {t('Show more')} ({sorted.length - shown})
          </button>
        )}
      </div>
    </section>
  );
}
