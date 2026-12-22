import { useState, useEffect } from 'react';
import { AlertCircle, CheckCircle2, ConciergeBell, RefreshCw } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Panel, Table, card, count, input, money, muted, useCopy } from '../fb/shared';
import { BOOKS_MATCH_TOLERANCE } from '../../utils/corpVerticals';
import type { HospitalityData, HospitalityFilters, HospitalityGame } from '../../utils/hospitality';
import { Directories } from './Directory';

const date = (day: string) => day.split('-').reverse().join('/');
const colors = ['#1F74AD', '#61A9BD', '#9267C6', '#E98E2E', '#CED14E'];
function Chart({ data, by }: { data: HospitalityData; by?: 'areas' | 'sells' }) {
  const l = useCopy();
  const [passes, setPasses] = useState(false);
  const labels = by ? data[by].map((x) => x.label) : [l('Revenue', 'Ricavi')];
  const rows = data.games.map((g) => ({
    label: `${date(g.date).slice(0, 5)} ${g.opponent}`,
    values: by
      ? labels.map((label) => g[by].find((x) => x.label === label)?.[passes ? 'passes' : 'revenue'] ?? 0)
      : [g.revenue],
  }));
  return (
    <>
      {by && (
        <div className="px-5 pb-2">
          <select
            className={input}
            aria-label={l('Chart measure', 'Metrica grafico')}
            value={passes ? 'passes' : 'revenue'}
            onChange={(e) => setPasses(e.target.value === 'passes')}
          >
            <option value="revenue">{l('Revenue', 'Ricavi')} (€)</option>
            <option value="passes">Pass</option>
          </select>
        </div>
      )}
      <div className="overflow-x-auto px-3">
        <div style={{ minWidth: rows.length * 74, height: by ? 305 : 245 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 12, right: 12, left: 12, bottom: 8 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.35} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11 }}
                height={54}
                interval={0}
                angle={-28}
                textAnchor="end"
              />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => (passes ? '' : '€') + count(v)} />
              <Tooltip
                contentStyle={{ color: '#172033', borderRadius: 10 }}
                formatter={(v: number) => (passes ? count(v) : money(v))}
              />
              {by && <Legend wrapperStyle={{ fontSize: 12 }} />}
              {labels.map((label, i) => (
                <Bar
                  key={label}
                  dataKey={`values[${i}]`}
                  name={label}
                  fill={colors[i % colors.length]}
                  stackId="group"
                  maxBarSize={48}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </>
  );
}
function Reconcile({ game: g }: { game: HospitalityGame }) {
  const l = useCopy();
  const ok = g.gameDay != null && Math.abs(g.listTotal - g.gameDay) < BOOKS_MATCH_TOLERANCE;
  const label = `${l('List', 'Lista')} ${money(g.listTotal)} · GameDay ${money(g.gameDay)}`;
  return ok ? (
    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400" title={label}>
      <CheckCircle2 size={16} />
      OK
    </span>
  ) : (
    <span className="inline-flex gap-1 items-center text-amber-700 dark:text-amber-300 text-xs">
      <AlertCircle size={14} />
      {label}
    </span>
  );
}
export function HospitalityAnalysis({ data: d }: { data: HospitalityData }) {
  const l = useCopy(),
    t = d.totals,
    revenue = l('Revenue', 'Ricavi'),
    paid = l('Paid passes', 'Pass a pagamento'),
    free = l('Giveaways', 'Omaggi');
  const averages = d.options.competition.map((c) => {
    const games = d.games.filter((g) => g.competition === c);
    return `${c} ${money(games.length ? games.reduce((n, g) => n + g.revenue, 0) / games.length : null)}`;
  });
  const cards = [
    [l('Hospitality revenue', 'Ricavi hospitality'), money(t.revenue)],
    ['Pass', count(t.passes)],
    [paid, count(t.paid)],
    [free, count(t.giveaways)],
    [l('Average revenue / game', 'Ricavo medio / gara'), money(t.revenue / d.games.length), averages.join(' · ')],
    [l('Average / paid pass', 'Media / pass a pagamento'), money(t.paid ? t.revenue / t.paid : null)],
    [l('Companies and sponsors', 'Aziende e sponsor'), count(d.companies.length)],
    [l('Distinct guests', 'Ospiti distinti'), count(d.guestCount)],
  ];
  if (!d.games.length)
    return (
      <p className={`${card} p-6`}>{l('No passes match these filters.', 'Nessun pass corrisponde ai filtri.')}</p>
    );
  return (
    <>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {cards.map(([label, value, note]) => (
          <div key={label} className={`${card} p-4`}>
            <p className={muted}>{label}</p>
            <div className="font-bold text-lg sm:text-2xl mt-1 tabular-nums break-words">{value}</div>
            {note && <p className={`${muted} mt-1`}>{note}</p>}
          </div>
        ))}
      </div>
      <Panel
        title={l('Revenue by game', 'Ricavi per partita')}
        note={l(
          'GameDay check uses the full game, before area and sell filters. A difference below €5 matches.',
          'Il controllo GameDay confronta la partita intera, senza filtri area e vendita. Scostamento ammesso: meno di €5.',
        )}
      >
        <Chart data={d} />
        <Table
          heads={[
            l('Date', 'Data'),
            l('Opponent', 'Avversario'),
            l('Competition', 'Competizione'),
            'Pass',
            paid,
            free,
            revenue,
            l('Revenue / pass', 'Ricavo / pass'),
            'GameDay',
          ]}
          rows={d.games.map((g) => [
            date(g.date),
            g.opponent,
            g.competition,
            count(g.passes),
            count(g.paid),
            count(g.giveaways),
            money(g.revenue),
            money(g.revenue / g.passes),
            <Reconcile game={g} />,
          ])}
        />
      </Panel>
      <div className="grid gap-5 xl:grid-cols-2">
        {(['areas', 'sells'] as const).map((by) => {
          const label = by === 'areas' ? l('Area', 'Area') : l('Sell', 'Vendita');
          return (
            <Panel key={by} title={by === 'areas' ? l('By area', 'Per area') : l('By sell', 'Per vendita')}>
              <Chart data={d} by={by} />
              <Table
                heads={[label, 'Pass', revenue]}
                rows={d[by].map((x) => [x.label, count(x.passes), money(x.revenue)])}
              />
            </Panel>
          );
        })}
      </div>
      <Panel title={l('Value categories', 'Categorie di valore')}>
        <Table
          heads={[l('Category', 'Categoria'), 'Pass', paid, free, revenue]}
          rows={d.categories.map((x) => [
            x.label,
            count(x.passes),
            count(x.paid),
            count(x.giveaways),
            money(x.revenue),
          ])}
        />
      </Panel>
      <Directories data={d} />
    </>
  );
}
export function GameDayHospitality() {
  const l = useCopy();
  const [data, setData] = useState<HospitalityData>();
  const [filters, setFilters] = useState<HospitalityFilters>({});
  const [refresh, setRefresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(filters);
    if (refresh) params.set('refresh', '1');
    setLoading(true);
    setFailed(false);
    fetch(`/api/hospitality/bigquery?${params}`, {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const d = await res.json();
        if (!d.success) throw Error();
        if (!controller.signal.aborted) setData(d);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setData(undefined);
          setFailed(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filters, refresh]);
  const labels = {
    competition: l('Competition', 'Competizione'),
    game: l('Game', 'Partita'),
    area: 'Area',
    sell: l('Sell', 'Vendita'),
  };
  return (
    <div className="space-y-5 pb-10 text-gray-900 dark:text-gray-100">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <ConciergeBell className="text-indigo-500" />
            Hospitality · 2026/27
          </h2>
          {data && (
            <p className={`${muted} mt-1`}>
              {l('Last loaded', 'Ultimo caricamento')}:{' '}
              {new Date(data.loadedAt).toLocaleString('it-IT', { timeZone: 'Europe/Rome' })} · {l('Rome', 'Roma')}
            </p>
          )}
        </div>
        <button
          disabled={loading}
          onClick={() => setRefresh((n) => n + 1)}
          className={`${input} flex items-center gap-2`}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          {l('Refresh', 'Aggiorna')}
        </button>
      </div>
      <p className="rounded-xl bg-indigo-50 dark:bg-indigo-950/50 px-5 py-4 text-sm leading-relaxed text-indigo-900 dark:text-indigo-200">
        {l(
          'Every listed pass counts for its game. Paid passes contribute their full commercial value. Zero-value passes are giveaways.',
          'Ogni pass in lista conta per la sua partita. I pass a pagamento contribuiscono con il loro intero valore commerciale. I pass a valore zero sono omaggi.',
        )}
      </p>
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {(Object.keys(labels) as (keyof HospitalityFilters)[]).map((key) => (
            <label key={key} className={`${muted} flex flex-col gap-1`}>
              {labels[key]}
              <select
                className={`${input} text-gray-800 dark:text-gray-100`}
                value={filters[key] || ''}
                onChange={(e) => {
                  setRefresh(0);
                  setFilters({
                    ...filters,
                    ...(key === 'competition' ? { game: '' } : {}),
                    [key]: e.target.value,
                  });
                }}
              >
                <option value="">{l('All', 'Tutti')}</option>
                {key === 'game'
                  ? data.options.game
                      .filter((g) => !filters.competition || filters.competition === g.competition)
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.label}
                        </option>
                      ))
                  : data.options[key].map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
      {failed ? (
        <div
          role="alert"
          className="flex items-center gap-2 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
        >
          <AlertCircle size={16} />
          {l('Hospitality data unavailable', 'Dati hospitality non disponibili')}
        </div>
      ) : loading || !data ? (
        <p className={muted}>{l('Loading…', 'Caricamento…')}</p>
      ) : (
        <HospitalityAnalysis data={data} />
      )}
    </div>
  );
}
