import React, { useState } from 'react';
import type { FBDetail, FBItem } from '../../utils/fb';
import { group, products, sum } from '../../utils/fb';
import { Panel, Table, card, count, money, percent, input, muted, useCopy } from './shared';

export function Products({ items }: { items: FBItem[] }) {
  const l = useCopy();
  const [bar, setBar] = useState('');
  const groups = group(items, i => i.Bar);
  const selected = items.filter(i => !bar || i.Bar === bar);
  const n = new Set(selected.map(i => i.Game_ID)).size;
  return <Panel title={l('By product', 'Per prodotto')}
    note={l(`Item detail available for ${n} games · share of recorded item sales`, `Dettaglio prodotti disponibile per ${n} partite · quota delle vendite registrate`)}
    action={<select aria-label="Bar" className={input} value={bar} onChange={e => setBar(e.target.value)}>
      <option value="">{l('All bars', 'Tutti i bar')}</option>
      {groups.map(([b]) => <option key={b.Bar} value={b.Bar}>{b.Bar} · {b.Bar_Name}</option>)}
    </select>}>
    <Table heads={[l('Product', 'Prodotto'), l('Units', 'Unità'), l('Net sales', 'Vendite nette'), l('Share of sales', 'Quota vendite')]}
      rows={products(selected).map(p => [bar ? p.item : <details>
        <summary className="cursor-pointer text-indigo-600 dark:text-indigo-300">{p.item}</summary>
        <div className="mt-2 space-y-1">{p.bars.map(b => <div key={b.bar} className={muted}>{b.bar} · {b.name} — {count(b.units)} {l('units','unità')} · {money(b.net)}</div>)}</div>
      </details>, count(p.units), money(p.net), percent(p.share)])} />
  </Panel>;
}

function List({ entries }: { entries: [string, string][] }) {
  return <dl className="mt-3 divide-y divide-gray-100 dark:divide-gray-700 text-sm max-h-72 overflow-auto">
    {entries.map(([label, value]) => <div key={label} className="flex justify-between gap-2 py-2"><dt>{label}</dt><dd className="font-semibold whitespace-nowrap tabular-nums">{value}</dd></div>)}
  </dl>;
}
export function XShop({ rows }: { rows: FBDetail[] }) {
  const l = useCopy();
  const customer = rows.find(r => r.kind === 'customers');
  const times = rows.filter(r => r.kind === 'time').sort((a,b) => Number(a.label) - Number(b.label));
  const payments = rows.filter(r => r.kind === 'payment').sort((a,b) => b.sales - a.sales);
  const slot = (n: number) => n > 0 ? `+${n}` : String(n);
  const panels: [string, React.ReactNode][] = [
    [l('Sales by time', 'Vendite per orario'), <>
      <List entries={[
        [l('Before tip-off', 'Prima della palla a due'), money(sum(times.filter(r => Number(r.label) < 0), r => r.sales))],
        [l('From tip-off', 'Dalla palla a due'), money(sum(times.filter(r => Number(r.label) >= 0), r => r.sales))],
      ]} />
      <p className={muted}>{l('15-minute intervals from tip-off. Final buzzer time is not recorded.', 'Intervalli di 15 minuti dalla palla a due. Orario di fine gara non disponibile.')}</p>
      <List entries={times.map(r => [r.label === '—' ? '—' : `${slot(+r.label)} → ${slot(+r.label + 15)}`, money(r.sales)])} />
    </>],
    [l('Payment method', 'Metodo di pagamento'), <List entries={payments.map(r => [`${r.label} (${count(r.receipts)})`, money(r.sales)])} />],
    [l('Customers', 'Clienti'), customer && <List entries={[
      [l('Identified receipts', 'Scontrini identificati'), count(customer.identified)],
      [l('Anonymous receipts', 'Scontrini anonimi'), count(customer.anonymous)],
      [l('Distinct buyers', 'Acquirenti distinti'), count(customer.buyers)],
      [l('Fan card holders', 'Titolari di tessera'), count(customer.holders)],
      [l('Repeat buyers', 'Acquirenti ricorrenti'), count(customer.repeat)],
    ]} />],
  ];
  return <section><h3 className="text-lg font-bold mb-3">{l('XShop detail', 'Dettaglio XShop')}</h3>
    <div className="grid md:grid-cols-3 gap-4">{panels.map(([title, content]) =>
      <div key={title} className={`${card} p-5 ${customer ? '' : 'opacity-70'}`}>
        <h4 className="font-semibold text-sm">{title}</h4>
        {customer ? content : <p className={`${muted} mt-3`}>{l('Available from the first game sold through XShop', 'Disponibile dalla prima partita con vendite tramite XShop')}</p>}
      </div>)}
    </div>
  </section>;
}
