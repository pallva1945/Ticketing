import React, { useEffect, useState } from 'react';
import { AlertCircle, Coffee, RefreshCw } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useRomeDay } from '../../hooks/useRomeDay';
import { isSeason2627 } from '../../utils/corpVerticals';
import { byBar, metrics, mismatch, pv, ratio, type FBData, type FBGame, type Value } from '../../utils/fb';
import { Panel, Table, card, count, input, money, muted, percent, useCopy } from './shared';
import { Products, XShop } from './Detail';

export function GameDayFB() {
  const [data, setData] = useState<FBData>();
  const [failed, setFailed] = useState(false);
  const [request, setRequest] = useState(0);
  const [loading, setLoading] = useState(true);
  const l = useCopy();
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/fb/bigquery${request ? '?refresh=true' : ''}`, { credentials: 'include', cache: 'no-store', signal: controller.signal })
      .then(async res => {
        const result = await res.json();
        if (!res.ok || !result.success || !['games','bars','items','xshop'].every(k => Array.isArray(result[k]))) throw Error();
        if (!controller.signal.aborted) { setData(result); setFailed(false); }
      }).catch(() => { if (!controller.signal.aborted) { setData(undefined); setFailed(true); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [request]);
  return <div className="space-y-5 pb-10 text-gray-900 dark:text-gray-100">
    <div className="flex justify-between gap-3 items-center">
      <h2 className="flex items-center gap-2 text-xl font-bold"><Coffee className="text-indigo-500"/>F&amp;B</h2>
      <button disabled={loading} onClick={() => setRequest(x => x + 1)} className={`${input} flex items-center gap-2`}><RefreshCw size={14} className={loading ? 'animate-spin' : ''}/>{l('Refresh', 'Aggiorna')}</button>
    </div>
    <p className="rounded-xl bg-indigo-50 dark:bg-indigo-950/50 px-5 py-4 text-sm leading-relaxed text-indigo-900 dark:text-indigo-200">
      {l("A concessionaire runs the bars. PV earns a fixed rent per game (set by attendance) plus 5% of net bar sales in every game. Bar sales are the operator's turnover, not PV revenue. All amounts exclude VAT.", 'I bar sono gestiti da un concessionario. PV riceve un canone fisso a partita (in base alle presenze) più il 5% delle vendite nette in ogni partita. Le vendite dei bar sono fatturato del gestore, non ricavi PV. Importi IVA esclusa.')}
    </p>
    {failed ? <div role="alert" className="flex items-center gap-2 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"><AlertCircle size={16}/>{l('F&B data unavailable', 'Dati F&B non disponibili')}</div>
      : data ? <FBAnalysis data={data} /> : <p className={muted}>{l('Loading…','Caricamento…')}</p>}
  </div>;
}

function Difference({ current, previous }: { current: Value; previous: Value }) {
  const l = useCopy();
  if (current == null || previous == null || !previous) return <span className={muted}>{l('No comparison','Confronto non disponibile')}</span>;
  const change = (current - previous) / Math.abs(previous);
  return <span className={`text-xs font-semibold ${change > 0 ? 'text-green-600 dark:text-green-400' : change < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-500'}`}>{change > 0 ? '+' : ''}{percent(change)}</span>;
}

function GameLabel({ game }: { game: FBGame }) {
  const l = useCopy();
  return <><span className={`${muted} mr-2`}>{game.Data.slice(5).split('-').reverse().join('/')}</span>{game.Contro}
    {game.Estimated && <span className="ml-2 text-xs rounded bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5">{l('estimated', 'stima')}</span>}</>;
}
function PageAmount({ game }: { game: FBGame }) {
  const [open, setOpen] = useState(false);
  const l = useCopy();
  const detail = mismatch(game) ? `${l('PV minus GameDay', 'PV meno GameDay')}: ${money(pv(game)! - game.GameDay_Page_FB_eur!)}` : '';
  return <>{money(game.GameDay_Page_FB_eur)}{detail && <>
    <button title={detail} aria-label={detail} aria-expanded={open} onClick={() => setOpen(!open)} className="ml-1 align-middle rounded-full text-amber-500 focus-visible:ring-2 focus-visible:ring-amber-400"><AlertCircle size={12}/></button>
    {open && <div className="text-xs text-amber-600 dark:text-amber-300">{detail}</div>}
  </>}</>;
}
const seasonLabel = (s: string) => `20${s.replace('-', '/')}`;
const competition = (s: string) => s === 'LBA - Pre Season' ? 'Pre Season' : s;

export function FBAnalysis({ data }: { data: FBData }) {
  const l = useCopy();
  const today = useRomeDay();
  const [season, setSeason] = useState('26-27');
  const [league, setLeague] = useState('All');
  const seasons = [...new Set(['26-27', ...data.games.map(g => g.Season)])].sort().reverse();
  const leagues = [...new Set(data.games.filter(g => g.Season === season).map(g => g.Liga))].sort((a,b) => competition(a) === 'Pre Season' ? 1 : competition(b) === 'Pre Season' ? -1 : b.localeCompare(a));
  const previous = season.split('-').map(n => String(Number(n) - 1).padStart(2, '0')).join('-');
  const select = (s: string) => data.games.filter(g => g.Season === s && (league === 'All' || league === g.Liga));
  const fixtures = select(season);
  const played = fixtures.filter(g => g.Data < today);
  const ids = new Set(played.map(g => g.Game_ID));
  const current = metrics(played), prior = metrics(select(previous).filter(g => g.Data < today));
  const incomplete = played.filter(g => pv(g) == null).length;
  const sales = l('Bar sales', 'Vendite bar'), spectator = l('Sales / spectator', 'Vendite / spettatore');
  const rent = l('Fixed rent', 'Canone fisso'), share = l('Revenue share', 'Quota variabile');
  const receipts = l('Receipts', 'Scontrini'), avg = l('Average receipt', 'Scontrino medio');
  const game = l('Opponent', 'Avversario'), keep = l('PV revenue', 'Ricavo PV');
  const missing = <span className={muted}>{l('No data', 'Nessun dato')}</span>;
  const kpis: [string, string, Value, Value][] = [
    [l('PV F&B revenue', 'Ricavi F&B PV'), money(current.revenue), current.pvAverage, prior.pvAverage],
    [l('Bar sales ex VAT', 'Vendite bar IVA esclusa'), money(current.sales), current.average, prior.average],
    [l('Sales / game', 'Vendite / partita'), money(current.average), current.average, prior.average],
    [spectator, money(current.perHead), current.perHead, prior.perHead],
    [avg, money(current.ticket), current.ticket, prior.ticket],
    [l('Spectators buying', 'Spettatori acquirenti'), percent(current.penetration), current.penetration, prior.penetration],
  ];
  const plot = played.map(g => ({ label: `${g.Contro} · ${g.Data.slice(5).split('-').reverse().join('/')}`, sales: g.GameDay_Sales, perHead: ratio(g.GameDay_Sales, g.Total_Attendance) }));
  return <>
    <div className="flex flex-wrap items-end gap-4">
      <label className={`${muted} flex flex-col gap-1`}>{l('Season', 'Stagione')}
        <select className={input} value={season} onChange={e => { setSeason(e.target.value); setLeague('All'); }}>
          {seasons.map(s => <option key={s} value={s}>{seasonLabel(s)}</option>)}
        </select>
      </label>
      <div className="flex gap-1 flex-wrap">{['All', ...leagues].map(s => <button key={s} aria-pressed={league === s} onClick={() => setLeague(s)} className={`rounded-lg px-4 py-2 text-sm font-semibold ${league === s ? 'bg-indigo-600 text-white' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>{s === 'All' ? l('All', 'Tutte') : competition(s)}</button>)}</div>
    </div>
    <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
      {kpis.map(([title, value, now, before]) => <div key={title} className={`${card} p-4 flex flex-col gap-2`}>
        <p className={`${muted} font-medium`}>{title}</p><strong className="mt-auto text-base sm:text-lg xl:text-xl tabular-nums">{value}</strong>
        <Difference current={now} previous={before}/>
      </div>)}
    </div>
    <p className={muted}>{l(`Sales reported for ${current.count} of ${played.length} played games. Changes vs ${seasonLabel(previous)} (${prior.count} with sales): totals compared per game, rates from combined figures. Receipts ÷ attendance estimates the buying share, not unique buyers.`, `Vendite disponibili per ${current.count} partite giocate su ${played.length}. Confronto con ${seasonLabel(previous)} (${prior.count} con vendite): totali per partita, rapporti sui dati aggregati. Scontrini ÷ presenze stima la quota di acquisto, non i singoli clienti.`)}</p>
    {!!incomplete && <p className={muted}>{l(`Rent and share are incomplete for ${incomplete} games. PV revenue includes only games with both figures.`, `Canone e quota incompleti per ${incomplete} partite. I ricavi PV includono solo partite con entrambi i dati.`)}</p>}
    <Panel title={l('Game by game', 'Partita per partita')} note={l('Upcoming fixtures are excluded from performance.', 'Le partite future non incidono sui risultati.')}>
      {current.count > 0 && <div className="overflow-x-auto px-3 pb-3"><div style={{ minWidth: Math.max(520, plot.length * 95) }}>
        <ResponsiveContainer width="100%" height={310}>
          <ComposedChart data={plot} margin={{ top: 12, right: 10, bottom: 8, left: 10 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.35}/>
            <XAxis dataKey="label" interval={0} tickFormatter={v => v.split(' · ')[0]} angle={-20} height={58} textAnchor="end" fontSize={11} tickLine={false}/>
            <YAxis yAxisId="amount" tickFormatter={v => `€${count(v)}`} fontSize={11} axisLine={false} tickLine={false}/>
            <YAxis yAxisId="rate" orientation="right" fontSize={11} tickFormatter={money} axisLine={false} tickLine={false}/>
            <Tooltip formatter={(v: number) => money(v)} contentStyle={{ borderRadius: 10, color: '#111827' }}/><Legend iconSize={10}/>
            <Bar yAxisId="amount" dataKey="sales" name={sales} fill="#61A9BD" maxBarSize={50} radius={[5,5,0,0]}/>
            <Line yAxisId="rate" dataKey="perHead" name={spectator} stroke="#E98E2E" strokeWidth={3} dot={{ r: 4 }} connectNulls={false}/>
          </ComposedChart>
        </ResponsiveContainer>
      </div></div>}
      <Table heads={[game, 'Tier', l('Attendance', 'Presenze'), receipts, sales, spectator, rent, share, keep]} rows={fixtures.map(g => {
        const played = ids.has(g.Game_ID);
        return [<GameLabel game={g}/>, g.Tier ?? '—', played ? count(g.Total_Attendance) : '—', played ? count(g.Total_Transactions) : '—',
          !played || g.GameDay_Sales == null ? missing : money(g.GameDay_Sales), played ? money(ratio(g.GameDay_Sales, g.Total_Attendance)) : '—',
          played ? money(g.Fix_Rent) : '—', played ? money(g.Share_Revenue) : '—', played ? money(pv(g)) : '—'];
      })}/>
    </Panel>
    <Panel title={l('By bar', 'Per bar')} note={l('Penetration = receipts ÷ attendance in served sectors on reporting dates. Fan Zone uses total attendance.', 'Penetrazione = scontrini ÷ presenze nei settori serviti nelle date con dati. Fan Zone usa le presenze totali.')}>
      <Table heads={['Bar', sales, receipts, avg, l('Attendance', 'Presenze'), l('Penetration', 'Penetrazione')]}
        rows={byBar(data.bars, played).map(b => [`${b.code} · ${b.name}`, money(b.sales), count(b.receipts), money(b.average), count(b.attendance), percent(b.penetration)])}/>
    </Panel>
    {isSeason2627(season) && <Products key={league} items={data.items.filter(i => ids.has(i.Game_ID))}/>}
    <Panel title={l('What PV keeps', 'Quanto resta a PV')} note={<>{l(`GameDay page shows ${money(current.page)} for F&B`, `La pagina GameDay riporta ${money(current.page)} per F&B`)} · {l('Amber marks differences over €5. Totals use available values only.', 'In ambra gli scostamenti oltre €5. Totali sui soli dati disponibili.')}</>}>
      <Table heads={[game, sales, rent, share, keep, 'GameDay F&B']} rows={[
        ...played.map(g => [<GameLabel game={g}/>, g.GameDay_Sales == null ? missing : money(g.GameDay_Sales), money(g.Fix_Rent), money(g.Share_Revenue), money(pv(g)), <PageAmount key={g.Game_ID} game={g}/>]),
        [l('Season total', 'Totale stagione'), current.sales, current.rent, current.share, current.revenue, current.page].map(v => <strong>{typeof v === 'string' ? v : money(v)}</strong>),
      ]}/>
    </Panel>
    <div className={`${card} p-4 flex flex-wrap items-center gap-2 text-sm`}>
      <strong>{l('XShop data status', 'Stato dati XShop')}</strong>
      <span className={muted}>{data.fbConnected ? l('F&B store configured', 'Negozio F&B configurato') : l('F&B store not connected yet', 'Negozio F&B non ancora collegato')}</span>
    </div>
    <XShop rows={data.xshop.filter(r => r.Season === season && r.Liga === league)}/>
  </>;
}
