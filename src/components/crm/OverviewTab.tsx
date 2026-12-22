import React, { useEffect, useState } from 'react';
import { Users, Building2, Mail, Phone, ShoppingBag, ShieldCheck, ArrowRight, Loader2, AlertTriangle } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { useLanguage } from '../../contexts/LanguageContext';
import type { CRMLiveSourceId } from '../../crm/types';
import { CRM_SOURCES } from '../../crm/sources/registry';
import { crmGet, formatEuro, type CRMSummary, type CRMHashState } from './api';
import { SourceBadge, sourceColor } from './sourceUi';
const card = 'bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm';
const h3 = 'text-sm font-semibold text-gray-800 dark:text-gray-100';

/** What "not linked to a person" means in each source. */
const NOT_LINKED_TEXT: Record<string, string> = {
  ticketing: 'Ticket rows with no name or email',
  merchandising: 'Anonymous shop sales (no email)',
  hospitality: 'Passes without an identifiable payer',
  membership: 'Membership rows with no holder',
};

const CROSS_SELL_TEXT: Record<string, { title: string; hint: string }> = {
  guest_no_tix: { title: 'Hospitality guests without ticket purchases', hint: 'Offer tickets' },
  buyer_no_hospitality: { title: 'Ticket buyers without hospitality', hint: 'Offer hospitality' },
  guest_no_merch: { title: 'Hospitality guests without shop purchases', hint: 'Offer merchandise' },
  tix_no_merch: { title: 'Ticket buyers who never bought merchandise', hint: 'Offer merchandise' },
  merch_no_tix: { title: 'Merchandise customers who never bought a ticket', hint: 'Offer tickets' },
  abb_no_member: { title: 'Season ticket holders this season without a membership', hint: 'Offer a membership' },
  member_no_merch: { title: 'Members who never bought merchandise', hint: 'Offer merchandise' },
  lapsed: { title: 'Active last season, not yet this season', hint: 'Win back' },
};

interface Props {
  state: CRMHashState;
  onChange: (patch: Partial<CRMHashState>) => void;
  sourceLabel: (id: string) => string;
}

export const OverviewTab: React.FC<Props> = ({ state, onChange, sourceLabel }) => {
  const { t } = useLanguage();
  const [summary, setSummary] = useState<CRMSummary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (state.season) params.set('season', state.season);
    if (state.source.length) params.set('source', state.source.join(','));
    crmGet<CRMSummary>('/api/crm/unified/summary', params)
      .then(s => { if (!cancelled) { setSummary(s); setError(''); } })
      .catch(() => { if (!cancelled) setError(t('The customer database is unavailable right now. Please retry in a minute.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [state.season, state.source.join(',')]);

  if (error) return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800 p-4 text-sm text-red-700 dark:text-red-300">{error}</div>;
  if (!summary) return <div className="flex items-center justify-center gap-2 py-24 text-sm text-gray-500 dark:text-gray-400"><Loader2 size={16} className="animate-spin" /> {t('Building the customer database…')}</div>;

  const toggleSource = (id: CRMLiveSourceId) => {
    const next = state.source.includes(id) ? state.source.filter(s => s !== id) : [...state.source, id];
    onChange({ source: next.length === summary.visible.length ? [] : next });
  };
  const selected = state.source.length ? state.source : summary.visible;
  const k = summary.kpis;
  const maxOverlap = Math.max(1, ...summary.overlap.map(o => o.people));
  const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');
  const openPeople = (patch: Partial<CRMHashState>) => onChange({ tab: 'people', q: '', combo: '', segment: '', ...patch });

  return (
    <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`}>
      {/* Source chips + season */}
      <div className="flex flex-wrap items-center gap-2">
        {CRM_SOURCES.map(def => {
          const live = def.status === 'live' && summary.visible.includes(def.id as CRMLiveSourceId);
          const on = live && selected.includes(def.id as CRMLiveSourceId);
          if (def.status === 'coming') {
            return <span key={def.id} className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-gray-300 dark:border-gray-700 px-3 py-1 text-xs text-gray-400 dark:text-gray-500 cursor-not-allowed" title={t('Coming soon')}>
              {t(def.label)} · {t('coming')}
            </span>;
          }
          if (!live) return null;
          return (
            <button key={def.id} onClick={() => toggleSource(def.id as CRMLiveSourceId)} aria-pressed={on}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? 'text-white' : 'bg-white dark:bg-gray-900 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700'}`}
              style={on ? { backgroundColor: def.color, borderColor: def.color } : undefined}>
              {sourceLabel(def.id)}
            </button>
          );
        })}
        <select value={state.season} onChange={e => onChange({ season: e.target.value })}
          className="ml-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-1.5 text-sm text-gray-700 dark:text-gray-200">
          <option value="">{t('All seasons')}</option>
          {summary.seasons.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {summary.missing.length > 0 && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-300">
        {t('Not loaded right now')}: {summary.missing.map(m => sourceLabel(m.source)).join(', ')}. {t('Figures below leave these sources out.')}
      </div>}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { icon: Users, label: t('People'), value: k.people.toLocaleString('it-IT'), sub: t('Unique people across sources') },
          { icon: Building2, label: t('Companies'), value: k.companies.toLocaleString('it-IT'), sub: t('Counted apart from people') },
          { icon: Mail, label: t('With email'), value: k.reachableEmail.toLocaleString('it-IT'), sub: pct(k.reachableEmail, k.people) },
          { icon: Phone, label: t('With phone'), value: k.reachablePhone.toLocaleString('it-IT'), sub: pct(k.reachablePhone, k.people) },
          ...(k.marketingConsent ? [{ icon: ShieldCheck, label: t('Marketing consent'), value: k.marketingConsent.yes.toLocaleString('it-IT'), sub: `${t('of')} ${k.marketingConsent.known.toLocaleString('it-IT')} ${t('shop customers with an answer')}` }] : []),
          ...(k.anonymousMerch ? [{ icon: ShoppingBag, label: t('Anonymous shop sales'), value: k.anonymousMerch.sales.toLocaleString('it-IT'), sub: `${formatEuro(k.anonymousMerch.amount)} · ${t('no email, not a person')}` }] : []),
        ].map(item => (
          <div key={item.label} className={card}>
            <div className="flex items-center gap-2 mb-2 text-gray-500 dark:text-gray-400"><item.icon size={16} className="text-teal-600" /><span className="text-xs font-medium">{item.label}</span></div>
            <p className="text-2xl font-bold text-gray-900 dark:text-white">{item.value}</p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">{item.sub}</p>
          </div>
        ))}
      </div>

      {/* Source totals and data quality */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${card} lg:col-span-2`}>
          <h3 className={h3}>{t('Spend by source')}</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{t('People + companies + not linked to a person = the source total.')}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700 text-xs text-gray-500 dark:text-gray-400">
                  <th className="text-left py-2 px-2">{t('Source')}</th>
                  <th className="text-right py-2 px-2">{t('People')}</th>
                  <th className="text-right py-2 px-2">{t('Companies')}</th>
                  <th className="text-right py-2 px-2">{t('Not linked to a person')}</th>
                  <th className="text-right py-2 px-2">{t('Total')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.bySource.map(b => {
                  const off = b.sourceTotal !== null && Math.abs(b.sourceTotal - b.total) >= 0.01;
                  return (
                    <tr key={b.source} className="border-b border-gray-50 dark:border-gray-800 align-top">
                      <td className="py-2 px-2"><SourceBadge id={b.source} label={sourceLabel(b.source)} small /></td>
                      <td className="py-2 px-2 text-right text-gray-700 dark:text-gray-200">{formatEuro(b.people)}</td>
                      <td className="py-2 px-2 text-right text-gray-700 dark:text-gray-200">{formatEuro(b.companies)}</td>
                      <td className="py-2 px-2 text-right text-gray-700 dark:text-gray-200">
                        {formatEuro(b.notLinked)}
                        <span className="block text-[11px] text-gray-500 dark:text-gray-400">{b.notLinkedCount.toLocaleString('it-IT')} · {t(NOT_LINKED_TEXT[b.source] ?? '')}</span>
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-gray-900 dark:text-white">
                        {formatEuro(b.total)}
                        {off && <span role="alert" className="block text-[11px] font-normal text-red-600">{t('Source total')}: {formatEuro(b.sourceTotal!)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className={card}>
          <h3 className={`${h3} flex items-center gap-2`}><AlertTriangle size={14} className="text-amber-500" />{t('Data quality')}</h3>
          <ul className="mt-3 space-y-3 text-sm">
            <li>
              <div className="flex justify-between text-gray-700 dark:text-gray-200"><span>{t('Shared emails')}</span><b>{summary.dataQuality.sharedEmails.toLocaleString('it-IT')}</b></div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{summary.dataQuality.peopleOnSharedEmails.toLocaleString('it-IT')} {t('people use them. An email is shared when more than 3 names own it in the same role; nobody is linked through it.')}</p>
            </li>
            <li>
              <div className="flex justify-between text-gray-700 dark:text-gray-200"><span>{t('Linked with lower confidence')}</span><b>{summary.dataQuality.lowConfidencePeople.toLocaleString('it-IT')}</b></div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('No email and no date of birth: matched by name within one source only.')}</p>
            </li>
          </ul>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Overlap */}
        <div className={card}>
          <h3 className={h3}>{t('Where people overlap')}</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">{t('Each person counted once, in the exact combination of sources they appear in. Click a bar to list them.')}</p>
          <div className="space-y-2">
            {summary.overlap.map(o => (
              <button key={o.combo} onClick={() => openPeople({ combo: o.combo, season: state.season })} className="w-full text-left group">
                <div className="flex items-center justify-between gap-2 text-xs mb-1">
                  <span className="flex flex-wrap gap-1">{o.sources.map(s => <SourceBadge key={s} id={s} label={sourceLabel(s)} small />)}</span>
                  <span className="text-gray-600 dark:text-gray-300 whitespace-nowrap">{o.people.toLocaleString('it-IT')} · {formatEuro(o.spend)}</span>
                </div>
                <div className="h-2.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden flex group-hover:opacity-80" style={{ width: `${Math.max(3, (o.people / maxOverlap) * 100)}%` }}>
                  {o.sources.map(s => <div key={s} className="h-full flex-1" style={{ backgroundColor: sourceColor(s) }} />)}
                </div>
              </button>
            ))}
            {!summary.overlap.length && <p className="text-sm text-gray-500 dark:text-gray-400">{t('No data')}</p>}
          </div>
        </div>

        {/* Cross-sell */}
        <div className={card}>
          <h3 className={h3}>{t('Cross-sell lists')}</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">{t('Ready-made lists of people to contact. Lists that need a source you cannot see are hidden.')}</p>
          <div className="divide-y divide-gray-100 dark:divide-gray-800">
            {summary.crossSell.filter(c => c.available).map(c => (
              <div key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-gray-800 dark:text-gray-100">{t(CROSS_SELL_TEXT[c.id]?.title ?? c.id)}</p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{t(CROSS_SELL_TEXT[c.id]?.hint ?? '')}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-lg font-bold text-gray-900 dark:text-white">{c.count.toLocaleString('it-IT')}</span>
                  <button onClick={() => openPeople({ segment: c.id, season: state.season })} className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline">
                    {t('Open list')} <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {summary.sponsorOverview && <SponsorLists stats={summary.sponsorOverview} />}
      {/* Spend by number of sources */}
      <div className={card}>
        <h3 className={h3}>{t('Spend by number of sources')}</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">{t('Average spend per person')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {summary.spendBySourceCount.filter(b => b.sources <= summary.visible.length).map(b => (
            <div key={b.sources} className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-4">
              <p className="text-xs text-gray-500 dark:text-gray-400">{b.sources === 1 ? t('1 source') : `${b.sources} ${t('sources')}`}</p>
              <p className="text-xl font-bold text-gray-900 dark:text-white mt-1">{formatEuro(b.avg)} <span className="text-xs font-normal text-gray-500 dark:text-gray-400">{t('per person')}</span></p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">{b.people.toLocaleString('it-IT')} {t('people')} · {formatEuro(b.spend)}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Demographics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${card} lg:col-span-2`}>
          <h3 className={`${h3} mb-3`}>{t('Age')}</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.demographics.age.map(a => ({ ...a, label: t(a.key) }))} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: number) => [v.toLocaleString('it-IT'), t('People')]} />
                <Bar dataKey="count" fill="#0d9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex gap-4 mt-3 text-xs text-gray-600 dark:text-gray-300">
            {summary.demographics.gender.map(g => <span key={g.key}>{g.key === 'M' ? t('Male') : g.key === 'F' ? t('Female') : t('Unknown')}: <b>{g.count.toLocaleString('it-IT')}</b> ({pct(g.count, k.people)})</span>)}
          </div>
        </div>
        <div className={card}>
          <h3 className={`${h3} mb-3`}>{t('Top provinces')}</h3>
          <ul className="space-y-1.5 text-sm">
            {summary.demographics.provinces.map(p => <li key={p.key} className="flex justify-between text-gray-700 dark:text-gray-200"><span>{p.key}</span><span className="text-gray-500 dark:text-gray-400">{p.count.toLocaleString('it-IT')}</span></li>)}
            <li className="flex justify-between text-gray-400 dark:text-gray-500 border-t border-gray-100 dark:border-gray-800 pt-1.5"><span>{t('Unknown')}</span><span>{summary.demographics.provincesUnknown.toLocaleString('it-IT')}</span></li>
          </ul>
          <h3 className={`${h3} mt-4 mb-3`}>{t('Top cities')}</h3>
          <ul className="space-y-1.5 text-sm">
            {summary.demographics.cities.slice(0, 5).map(p => <li key={p.key} className="flex justify-between text-gray-700 dark:text-gray-200"><span className="truncate">{p.key}</span><span className="text-gray-500 dark:text-gray-400">{p.count.toLocaleString('it-IT')}</span></li>)}
            <li className="flex justify-between text-gray-400 dark:text-gray-500 border-t border-gray-100 dark:border-gray-800 pt-1.5"><span>{t('Unknown')}</span><span>{summary.demographics.citiesUnknown.toLocaleString('it-IT')}</span></li>
          </ul>
        </div>
      </div>

      {/* New people per month */}
      <div className={card}>
        <h3 className={h3}>{t('New people per month')}</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{t('By the source where we first met them (last 24 months with data).')}</p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={summary.newPerMonth} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {summary.visible.filter(s => s !== 'schoolCup' && s !== 'sponsorship').map(s => <Bar key={s} dataKey={s} name={sourceLabel(s)} stackId="a" fill={sourceColor(s)} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Top 20 */}
      <div className={card}>
        <h3 className={`${h3} mb-3`}>{t('Top 20 by total spend')}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700 text-xs text-gray-500 dark:text-gray-400">
                <th className="text-left py-2 px-2">#</th>
                <th className="text-left py-2 px-2">{t('Name')}</th>
                {summary.visible.filter(s => s !== 'schoolCup' && s !== 'sponsorship').map(s => <th key={s} className="text-right py-2 px-2">{sourceLabel(s)}</th>)}
                <th className="text-right py-2 px-2">{t('Total')}</th>
              </tr>
            </thead>
            <tbody>
              {summary.top.map((p, i) => (
                <tr key={p.id} onClick={() => onChange({ tab: 'people', person: p.id })} className="border-b border-gray-50 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer">
                  <td className="py-2 px-2 text-gray-400">{i + 1}</td>
                  <td className="py-2 px-2 font-medium text-gray-800 dark:text-gray-100">{p.name}</td>
                  {summary.visible.filter(s => s !== 'schoolCup' && s !== 'sponsorship').map(s => <td key={s} className="py-2 px-2 text-right text-gray-600 dark:text-gray-300">{p[s] ? formatEuro(p[s]) : '—'}</td>)}
                  <td className="py-2 px-2 text-right font-semibold text-gray-900 dark:text-white">{formatEuro(p.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

function SponsorLists({stats:s}: {stats: NonNullable<CRMSummary['sponsorOverview']>}) {
  return <section className={card}>
    <h3 className={h3}>Sponsorship · cross-sell</h3>
    <p className="text-xs text-gray-500 mb-3">All seasons · confirmed company links only. Contract values are not customer spend.</p>
    <div className="grid gap-3 lg:grid-cols-3 text-sm text-gray-800 dark:text-gray-100">
      {[
        {title:`No linked ticketing company · ${s.unlinked} (${s.active} active in 2026/27)`, list:s.unlinkedNames.map(r=>r.name+(r.active?' · active':''))},
        {title:`Employees buy tickets or are members · ${s.engaged}`, list:s.engagedNames.map(r=>`${r.name} · ${r.buyers} buyers, ${r.members} members`)},
        {title:`Top ticket net prospects · ${s.prospectCount}`,list:s.prospects.map(c=>`${c.company_name} · ${formatEuro(c.net_total)}`)},
      ].map(({title,list})=><details className="rounded-lg bg-gray-50 dark:bg-gray-800 p-3" key={title}>
        <summary className="font-medium cursor-pointer">{title}</summary>
        <ul className="mt-2 max-h-60 overflow-auto text-xs divide-y dark:divide-gray-700">{list.map((r,i)=><li className="py-2" key={i}>{r}</li>)}</ul>
        {!list.length && <span className="text-xs text-gray-500">No visible entries</span>}
      </details>)}
    </div>
  </section>;
}
