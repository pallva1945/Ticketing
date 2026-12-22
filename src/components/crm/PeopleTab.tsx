import { SponsorBadges } from './sourceUi';
import React, { useEffect, useState } from 'react';
import { Search, Download, ArrowUp, ArrowDown, Loader2, X, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import type { CRMLiveSourceId } from '../../crm/types';
import { crmGet, formatDay, formatEuro, type CRMHashState, type CRMPeoplePage } from './api';
import { SourceBadge } from './sourceUi';

interface Props {
  state: CRMHashState;
  visible: CRMLiveSourceId[];
  onChange: (patch: Partial<CRMHashState>) => void;
  sourceLabel: (id: string) => string;
}

const SEGMENT_LABEL: Record<string, string> = {
  guest_no_tix: 'Hospitality guests without ticket purchases',
  buyer_no_hospitality: 'Ticket buyers without hospitality',
  guest_no_merch: 'Hospitality guests without shop purchases',
  tix_no_merch: 'Ticket buyers who never bought merchandise',
  merch_no_tix: 'Merchandise customers who never bought a ticket',
  abb_no_member: 'Season ticket holders this season without a membership',
  member_no_merch: 'Members who never bought merchandise',
  lapsed: 'Active last season, not yet this season',
};

export const PeopleTab: React.FC<Props> = ({ state, visible, onChange, sourceLabel }) => {
  const { t } = useLanguage();
  const [query, setQuery] = useState(state.q);
  const [type, setType] = useState<'person' | 'company' | 'all'>('person');
  const [hasEmail, setHasEmail] = useState<'' | 'yes' | 'no'>('');
  const [relation,setRelation] = useState('');
  const [sponsor,setSponsor] = useState('');
  const [province, setProvince] = useState('');
  const [sort, setSort] = useState('totalSpend:desc');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CRMPeoplePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { setQuery(state.q); }, [state.q]);
  // Debounced search goes into the hash, so the list can be shared.
  useEffect(() => {
    if (query === state.q) return;
    const id = setTimeout(() => onChange({ q: query.trim() }), 300);
    return () => clearTimeout(id);
  }, [query]);

  const params = () => {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.source.length) p.set('source', state.source.join(','));
    if (state.season) p.set('season', state.season);
    if (state.combo) p.set('combo', state.combo);
    if (state.segment) p.set('segment', state.segment);
    if (type !== 'person') p.set('type', type);
    if (hasEmail) p.set('hasEmail', hasEmail);
    if (province.trim()) p.set('province', province.trim());
    if (relation) p.set('relation',relation);
    if (sponsor) p.set('sponsor',sponsor);
    p.set('sort', sort);
    return p;
  };
  const key = [state.q, state.source.join(','), state.season, state.combo, state.segment, type, hasEmail, province, relation, sponsor, sort].join('|');
  useEffect(() => { setPage(1); }, [key]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const p = params();
    p.set('page', String(page));
    crmGet<CRMPeoplePage>('/api/crm/unified/people', p)
      .then(d => { if (!cancelled) { setData(d); setError(''); } })
      .catch(() => { if (!cancelled) setError(t('The customer database is unavailable right now. Please retry in a minute.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [key, page]);

  const toggleSort = (k: string) => {
    const [cur, dir] = sort.split(':');
    setSort(cur === k ? `${k}:${dir === 'desc' ? 'asc' : 'desc'}` : `${k}:${['name', 'province', 'email'].includes(k) ? 'asc' : 'desc'}`);
  };
  const Th: React.FC<{ k: string; label: string; right?: boolean }> = ({ k, label, right }) => {
    const [cur, dir] = sort.split(':');
    return (
      <th onClick={() => toggleSort(k)} className={`px-3 py-2.5 text-xs font-semibold text-gray-600 dark:text-gray-300 cursor-pointer select-none whitespace-nowrap hover:bg-gray-100 dark:hover:bg-gray-800 ${right ? 'text-right' : 'text-left'}`}>
        <span className={`inline-flex items-center gap-1 ${right ? 'justify-end' : ''}`}>{label}{cur === k && (dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}</span>
      </th>
    );
  };
  const toggleSource = (s: CRMLiveSourceId) => onChange({ source: state.source.includes(s) ? state.source.filter(x => x !== s) : [...state.source, s] });
  const seasons = data?.seasons ?? [];
  const sel = 'rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-sm text-gray-700 dark:text-gray-200';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search name, email or phone…')}
            className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 py-2 pl-9 pr-3 text-sm text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-teal-500" />
        </div>
        <select value={state.season} onChange={e => onChange({ season: e.target.value })} className={sel}>
          <option value="">{t('All seasons')}</option>
          {seasons.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={type} onChange={e => setType(e.target.value as typeof type)} className={sel}>
          <option value="person">{t('People')}</option>
          <option value="company">{t('Companies')}</option>
          <option value="all">{t('People and companies')}</option>
        </select>
        <select value={hasEmail} onChange={e => setHasEmail(e.target.value as typeof hasEmail)} className={sel}>
          <option value="">{t('Any email')}</option>
          <option value="yes">{t('With email')}</option>
          <option value="no">{t('Without email')}</option>
        </select>
        {visible.includes('sponsorship') && <>
          <select aria-label="Sponsor relation" className={sel} value={relation} onChange={e=>setRelation(e.target.value)}>
            <option value="">All sponsor relations</option><option value="sponsor_contact">Sponsor contact</option>
            <option value="company_email">Works at a sponsor</option>
            {visible.includes('ticketing') && <option value="seat_user">Uses sponsor seats</option>}
          </select>
          <select aria-label="Sponsor company" className={`${sel} max-w-64`} value={sponsor} onChange={e=>setSponsor(e.target.value)}>
            <option value="">All sponsor companies</option>{data?.sponsorOptions?.map(a=><option key={a.key} value={a.key}>{a.name}</option>)}
          </select>
        </>}
        <input value={province} onChange={e => setProvince(e.target.value.toUpperCase().slice(0, 4))} placeholder={t('Province')} className={`${sel} w-24`} />
        <a href={`/api/crm/unified/export.csv?${params()}`} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 px-3 py-2 text-sm font-medium text-white">
          <Download size={14} /> CSV
        </a>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-gray-500 dark:text-gray-400">{t('Seen in')}:</span>
        {visible.map(s => (
          <button key={s} onClick={() => toggleSource(s)} aria-pressed={state.source.includes(s)}
            className={`rounded-full border px-2.5 py-0.5 ${state.source.includes(s) ? 'border-teal-600 bg-teal-600 text-white' : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'}`}>{sourceLabel(s)}</button>
        ))}
        {state.combo && <Chip onClear={() => onChange({ combo: '' })}>{t('Exactly')}: {state.combo.split('+').map(sourceLabel).join(' + ')}</Chip>}
        {state.segment && <Chip onClear={() => onChange({ segment: '' })}>{t(SEGMENT_LABEL[state.segment] ?? state.segment)}</Chip>}
      </div>

      {data && data.missing.length > 0 && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-2.5 text-xs text-amber-800 dark:text-amber-300">
        {t('Not loaded right now')}: {data.missing.map(m => sourceLabel(m.source)).join(', ')}.
      </div>}
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

      {data && <p className="text-xs text-gray-500 dark:text-gray-400">
        {data.total.toLocaleString('it-IT')} {t('results')} · {formatEuro(data.totals.spend)} · {data.totals.withEmail.toLocaleString('it-IT')} {t('with email')}
        {visible.includes('schoolCup') && ` · ${t('CSV excludes School Cup-only contacts')}`}
        {data.total > 10000 && ` · ${t('CSV export is limited to the first 10,000 rows')}`}
      </p>}

      <div className={`overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm ${loading ? 'opacity-60' : ''}`}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-800/60">
            <tr>
              <Th k="name" label={t('Name')} />
              <th className="px-3 py-2.5 text-left text-xs font-semibold text-gray-600 dark:text-gray-300">{t('Sources')}</th>
              <Th k="email" label={t('Email')} />
              <Th k="age" label={t('Age')} right />
              <Th k="province" label={t('Province')} />
              {visible.includes('ticketing') && <Th k="ticketingSpend" label={t('Ticketing')} right />}
              {visible.includes('merchandising') && <Th k="merchSpend" label={t('Merchandising')} right />}
              {visible.includes('hospitality') && <Th k="hospitalitySpend" label="Hospitality" right />}
              {visible.includes('membership') && <Th k="membershipSpend" label={t('Membership')} right />}
              <Th k="totalSpend" label={t('Total')} right />
              <Th k="lastActivity" label={t('Last activity')} right />
            </tr>
          </thead>
          <tbody>
            {data?.rows.map(r => (
              <tr key={r.id} onClick={() => onChange({ person: r.id })} className="border-t border-gray-50 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer">
                <td className="px-3 py-2 font-medium text-gray-800 dark:text-gray-100 whitespace-nowrap">
                  {r.name}{r.flags.length > 0 && <AlertTriangle size={12} className="inline ml-1 text-amber-500" aria-label={t('Linked with lower confidence')} />}
                </td>
                <td className="px-3 py-2"><span className="flex flex-wrap gap-1">{r.sources.map(s => <SourceBadge key={s} id={s} label={sourceLabel(s)} small />)}</span><SponsorBadges relations={r.sponsors}/>{r.school && <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{r.school}</div>}</td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-300 max-w-[220px] truncate">{r.email || '—'}</td>
                <td className="px-3 py-2 text-right text-gray-600 dark:text-gray-300">{r.age ?? '—'}</td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-300">{r.province || '—'}</td>
                {visible.includes('ticketing') && <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-200">{r.ticketingSpend ? formatEuro(r.ticketingSpend) : '—'}</td>}
                {visible.includes('merchandising') && <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-200">{r.merchSpend ? formatEuro(r.merchSpend) : '—'}</td>}
                {visible.includes('hospitality') && <td className="px-3 py-2 text-right">{r.sources.includes('hospitality') ? formatEuro(r.hospitalitySpend) : '—'}</td>}
                {visible.includes('membership') && <td className="px-3 py-2 text-right text-gray-700 dark:text-gray-200">{r.membership ? (r.membershipSpend ? formatEuro(r.membershipSpend) : r.membership.package || '€0') : '—'}{r.membership?.tier && <div className="text-xs text-teal-600 dark:text-teal-300">{r.membership.tier}</div>}</td>}
                <td className="px-3 py-2 text-right font-semibold text-gray-900 dark:text-white">{formatEuro(r.totalSpend)}</td>
                <td className="px-3 py-2 text-right text-gray-500 dark:text-gray-400 whitespace-nowrap">{formatDay(r.lastActivity)}</td>
              </tr>
            ))}
            {data && !data.rows.length && <tr><td colSpan={10} className="px-3 py-10 text-center text-sm text-gray-500">{t('No people match these filters.')}</td></tr>}
          </tbody>
        </table>
        {!data && loading && <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500"><Loader2 size={16} className="animate-spin" /> {t('Building the customer database…')}</div>}
      </div>

      {data && data.pages > 1 && <div className="flex items-center justify-center gap-3 text-sm">
        <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-1.5 disabled:opacity-40">{t('Previous')}</button>
        <span className="text-gray-600 dark:text-gray-300">{data.page} / {data.pages}</span>
        <button disabled={page >= data.pages} onClick={() => setPage(p => p + 1)} className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-1.5 disabled:opacity-40">{t('Next')}</button>
      </div>}
    </div>
  );
};

const Chip: React.FC<{ children: React.ReactNode; onClear: () => void }> = ({ children, onClear }) => (
  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 dark:bg-teal-900/30 px-2.5 py-0.5 text-teal-800 dark:text-teal-300">
    {children}<button onClick={onClear} aria-label="clear"><X size={11} /></button>
  </span>
);
