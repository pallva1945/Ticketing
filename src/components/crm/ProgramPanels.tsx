import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import type { membershipRoster, schoolCupSummary } from '../../crm/programs';
import { crmGet, formatEuroCents } from './api';
import { sourceDef } from '../../crm/sources/registry';

const panel = 'rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 space-y-4';
const muted = 'text-xs text-gray-500 dark:text-gray-400';
const control = 'rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm disabled:opacity-40';
const count = (n: number) => n.toLocaleString('it-IT');

export function usePanel<T>(url: string) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    crmGet<T>(url).then(d => { if (active) setData(d); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [url]);
  return { data, failed };
}
function Metrics({ items }: { items: [string, number][] }) {
  return <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">{items.map(([label, n]) =>
    <div key={label} className="rounded-lg bg-gray-50 dark:bg-gray-800 p-4">
      <dt className={muted}>{label}</dt><dd className="text-2xl font-bold tabular-nums mt-1">{count(n)}</dd>
    </div>)}</dl>;
}

export function SchoolCupTab() {
  const { language, t } = useLanguage();
  const it = language === 'it';
  const { data: d, failed } = usePanel<ReturnType<typeof schoolCupSummary>>('/api/crm/unified/schoolCup');
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold text-lg">School Cup</h2>
      <span className="inline-flex items-center gap-2 text-xs font-semibold rounded-lg px-3 py-2 text-violet-800 bg-violet-50 dark:text-violet-200 dark:bg-violet-950"><ShieldCheck size={16}/>Internal use, not a mailing list</span>
    </div>
    {failed ? <p role="alert">{it ? 'Dati non disponibili' : 'School Cup unavailable'}</p> : !d ? <p>{t('Loading...')}</p> : <>
      <p className={muted}>{count(d.records)} {it ? 'iscrizioni · Studenti unici in base alle identità CRM' : 'registrations · Students counted once by CRM identity'}</p>
      <Metrics items={[[it ? 'Studenti' : 'Total students', d.students], [it ? 'Già a una partita PV' : 'Attended a PV game', d.yes], [it ? 'Mai a una partita PV' : 'Never attended', d.no], [it ? 'Anche in altre fonti' : 'Also in other sources', d.linked]]}/>
      {d.students > d.yes + d.no && <p className={muted}>{t('Unknown')}: {count(d.students - d.yes - d.no)}</p>}
      <div className="grid md:grid-cols-2 gap-8 pt-2">
        <div><h3 className="font-semibold text-sm mb-2">{it ? 'Scuole principali' : 'Top schools'}</h3>
          {d.schools.map(s => <div key={s.name} className="flex justify-between gap-4 py-2 border-b dark:border-gray-800 text-sm"><span>{s.name}</span><strong>{count(s.count)}</strong></div>)}
        </div>
        <div><h3 className="font-semibold text-sm mb-2">{it ? 'Studenti già nel CRM' : 'Students also in customer sources'}</h3>
          {d.overlaps.map(([id, n]) => <div key={id} className="flex justify-between py-2 border-b dark:border-gray-800 text-sm"><span>{t(sourceDef(id)!.label)}</span><strong>{count(n)}</strong></div>)}
          <p className={`${muted} mt-3`}>{it ? 'Uno studente può comparire in più fonti.' : 'A student can appear in several sources. The total counts each student once.'}</p>
          {!!d.missing.length && <p className="text-sm text-amber-600">{it ? 'Dati parziali. Fonti mancanti' : 'Partial overlap. Missing sources'}: {d.missing.map(m => sourceDef(m.source)?.label).join(', ')}</p>}
        </div>
      </div>
    </>}
  </section>;
}

export function ProgramRoster({ open }: { open: (id: string) => void }) {
  const { language, t } = useLanguage();
  const it = language === 'it';
  const [tier, setTier] = useState('');
  const [page, setPage] = useState(1);
  const { data: d, failed } = usePanel<ReturnType<typeof membershipRoster>>(`/api/crm/unified/membership?tier=${encodeURIComponent(tier)}&page=${page}`);
  const select = (value: string) => { setPage(1); setTier(value); };
  if (failed || !d) return <section className={panel}>{failed ? (it ? 'Elenco non disponibile' : 'Program list unavailable') : t('Loading...')}</section>;
  return <section className={panel}>
    <h2 className="font-bold text-lg">{it ? 'Programma Membership' : 'Membership program'}</h2>
    <Metrics items={[[it ? 'Righe elenco' : 'Program list records', d.listRows], [it ? 'In entrambe le fonti' : 'In both lists', d.overlap], [it ? 'Solo elenco' : 'Program list only', d.listOnly], [it ? 'Membri selezionati' : 'Matching members', d.total]]}/>
    <h3 className="text-sm font-semibold">{it ? 'Membri per livello' : 'Members by tier'}</h3>
    <div className="flex flex-wrap gap-2">{[['', 0] as const, ...d.tiers].map(([key, n]) => <button key={key} aria-pressed={tier === key} onClick={() => select(key)} className={`text-xs font-medium rounded-full border py-1.5 px-3 ${tier === key ? 'bg-teal-700 text-white border-teal-700' : 'border-gray-200 dark:border-gray-700'}`}>{key ? `${key} · ${count(n)}` : it ? 'Tutti' : 'All tiers'}</button>)}</div>
    <p className={muted}>{it ? 'Ogni membro compare una sola volta. Membri con più livelli' : 'Each member appears once in the table. Members matching multiple tiers'}: {count(d.multiple)}. {it ? 'Ricavi solo da BOps.' : 'Revenue comes only from BOps.'}</p>
    <div className="overflow-auto max-h-80"><table className="w-full text-left text-sm">
      <thead className="sticky top-0 bg-gray-50 dark:bg-gray-800 text-xs"><tr>{[t('Name'), it ? 'Livello' : 'Tier', t('Package'), t('Status'), t('Net')].map(k => <th key={k} className="p-2">{k}</th>)}</tr></thead>
      <tbody>{d.rows.map(r => <tr key={r.id} className="border-b dark:border-gray-800"><td className="p-2"><button className="text-left font-medium text-teal-700 dark:text-teal-300 hover:underline" onClick={() => open(r.id)}>{r.name}</button></td><td className="p-2">{r.membership?.tier || '—'}</td><td className="p-2">{r.membership?.package || '—'}</td><td className="p-2">{r.membership?.status || '—'}</td><td className="p-2 tabular-nums">{formatEuroCents(r.membershipSpend)}</td></tr>)}</tbody>
    </table></div>
    <div className="flex justify-end items-center gap-3 text-sm"><button className={control} disabled={d.page <= 1} onClick={() => setPage(d.page - 1)}>{t('Previous')}</button>{d.page} / {d.pages}<button className={control} disabled={d.page >= d.pages} onClick={() => setPage(d.page + 1)}>{t('Next')}</button></div>
  </section>;
}
