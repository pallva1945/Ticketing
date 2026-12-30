import React, { useState } from 'react';
import { summarize, sources, type Summary, type CostLine } from '../../utils/merchCosts';
import { box, head, labels, table, tone } from './format';

type Field = 'name' | 'units' | 'net' | 'cost' | 'margin' | 'rate' | 'source' | 'missing';
function Breakdown({
  rows,
  it,
  products = false,
  lines = [],
}: {
  rows: Summary[];
  it: boolean;
  products?: boolean;
  lines?: CostLine[];
}) {
  const { l, eur, pct } = labels(it);
  const [sort, setSort] = useState<Field>('net');
  const [asc, setAsc] = useState(false);
  const [open, setOpen] = useState('');
  const [query, setQuery] = useState('');
  const [missing, setMissing] = useState(false);
  const columns: [Field, string][] = [
    ['name', l('Product', 'Prodotto')],
    ['units', l('Sold', 'Venduti')],
    ['net', l('Net sales', 'Vendite nette')],
    ['cost', 'COGS'],
    ['margin', l('Gross margin', 'Margine lordo')],
    ['rate', '%'],
  ];
  if (products)
    columns.push(['source', l('Source', 'Fonte')], ['missing', l('Sales without cost', 'Vendite senza costo')]);
  const names: Record<string, string> = {
    arena: l('Arena till', 'Cassa arena'),
    shop: l('Other till sales', 'Altre vendite POS'),
    staff: l('Staff / auctions', 'Staff / aste'),
    online: 'Online',
    imported: l('Shopify imports', 'Import Shopify'),
    other: l('Other', 'Altro'),
    Total: l('Total', 'Totale'),
  };
  const source = {
    reference: l('Estimated by reference', 'Stimato per riferimento'),
    recorded: l('Recorded', 'Registrato'),
    estimated: l('Estimated', 'Stimato'),
    missing: l('Missing', 'Mancante'),
  };
  const shown = products
    ? rows
        .filter(
          (r) => r.net && (!missing || r.missing) && r.name.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .sort((a, b) => {
          const x = a[sort],
            y = b[sort];
          if (x == null || y == null) return Number(x == null) - Number(y == null);
          return (asc ? 1 : -1) * (typeof x === 'number' ? x - Number(y) : x.localeCompare(String(y)));
        })
    : rows;
  return (
    <>
      {products && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
          <input
            className={`${box} px-3 py-2`}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={l('Search products', 'Cerca prodotti')}
          />
          <button
            className={`rounded-lg border px-3 py-2 ${missing ? 'bg-amber-100 text-amber-900' : 'dark:border-gray-700'}`}
            aria-pressed={missing}
            onClick={() => setMissing(!missing)}
          >
            {l('Missing cost', 'Costo mancante')} ({rows.filter((r) => r.missing > 0).length})
          </button>
        </div>
      )}
      <div className="overflow-auto max-h-96">
        <table className={table}>
          <thead className={head}>
            <tr>
              {columns.map(([key, title]) => (
                <th
                  key={key}
                  className={key === 'name' ? 'text-left' : ''}
                  aria-sort={products && sort === key ? (asc ? 'ascending' : 'descending') : undefined}
                >
                  {products ? (
                    <button
                      onClick={() => {
                        setAsc(key === sort ? !asc : key === 'name');
                        setSort(key);
                      }}
                    >
                      {title} {sort === key ? (asc ? '↑' : '↓') : '↕'}
                    </button>
                  ) : key === 'name' ? (
                    l('Group', 'Gruppo')
                  ) : (
                    title
                  )}
                </th>
              ))}
              <th>{l('Recorded / estimated / missing', 'Registrato / stimato / mancante')}</th>
              {!products && <th>{l('Gifts · units / cost', 'Omaggi · unità / costo')}</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <React.Fragment key={r.id}>
                <tr className="hover:bg-gray-50 dark:hover:bg-gray-800">
                  <td className="text-left whitespace-normal min-w-36 font-medium">
                    {products ? (
                      <button
                        className="text-left hover:underline"
                        aria-expanded={open === r.id}
                        onClick={() => setOpen(open === r.id ? '' : r.id)}
                      >
                        {open === r.id ? '−' : '+'} {r.name}
                      </button>
                    ) : (
                      names[r.name] || r.name
                    )}
                  </td>
                  <td>{r.units}</td>
                  <td>{eur(r.net)}</td>
                  <td>
                    {eur(r.cost)}
                    {r.estimated > 0 ? ' *' : ''}
                  </td>
                  <td className={tone(r.rate)}>{eur(r.margin)}</td>
                  <td className={`font-semibold ${tone(r.rate)}`}>{pct(r.rate)}</td>
                  {products && (
                    <>
                      <td>
                        {sources
                          .filter((k) => r[k])
                          .map((k) => source[k])
                          .join(' / ')}
                      </td>
                      <td>{r.missing ? eur(r.missing) : '—'}</td>
                    </>
                  )}
                  <td>{r.net ? sources.map((k) => pct(r[k] / r.net)).join(' / ') : '—'}</td>
                  {!products && (
                    <td>
                      {r.gifts
                        ? `${r.gifts} / ${eur(r.giftKnown ? r.giftRecorded + r.giftEstimated + r.giftReference : null)}${r.giftEstimated || r.giftReference ? ' *' : ''}${r.giftKnown < r.gifts ? ' †' : ''}`
                        : '—'}
                    </td>
                  )}
                </tr>
                {products && open === r.id && (
                  <tr>
                    <td colSpan={9} className="bg-gray-50 dark:bg-gray-800">
                      <div className="max-h-52 overflow-auto">
                        <table className={table}>
                          <thead>
                            <tr>
                              <th className="text-left">{l('Month', 'Mese')}</th>
                              <th>{l('Channel', 'Canale')}</th>
                              <th>{l('Units', 'Unità')}</th>
                              <th>{l('Net sales', 'Vendite nette')}</th>
                              <th>COGS</th>
                              <th>{l('Source', 'Fonte')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {lines
                              .filter((line) => line.product === r.id && !line.gift && line.units > 0)
                              .map((line, i) => (
                                <tr key={i}>
                                  <td className="text-left">{line.month}</td>
                                  <td>{names[line.channel] || line.channel}</td>
                                  <td>{line.units}</td>
                                  <td>{eur(line.net * 100)}</td>
                                  <td>{eur(line.cost == null ? null : line.cost * 100)}</td>
                                  <td>
                                    {line.source === 'estimated'
                                      ? l('Estimated (current cost)', 'Stimato (costo attuale)')
                                      : source[line.source]}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="p-4 text-sm">{l('No results', 'Nessun risultato')}</p>}
      </div>
    </>
  );
}
export function SalesCosts({ lines, it }: { lines: CostLine[]; it: boolean }) {
  const { l, eur, pct } = labels(it);
  const [group, setGroup] = useState<'month' | 'family' | 'channel'>('month');
  const [s] = summarize(lines);
  if (!s)
    return (
      <p className={`${box} p-4`}>{l('No cost data for this selection', 'Nessun dato costi per la selezione')}</p>
    );
  const rows = summarize(lines, (r) => r[group]).sort((a, b) =>
    group === 'month' ? a.name.localeCompare(b.name) : b.net - a.net,
  );
  const products = summarize(
    lines.filter((r) => !r.unsplit && r.units > 0),
    (r) => r.product,
  );
  const coverage = (n: number) => (s.net ? pct(n / s.net) : '—');
  return (
    <section className={`${box} overflow-hidden`}>
      <div className="space-y-3 p-4 md:p-5">
        <h3 className="font-semibold">
          {l('Cost of goods sold & gross margin', 'Costo del venduto e margine lordo')} ·{' '}
          {l('ex VAT', 'IVA esclusa')}
        </h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            [l('Net sales', 'Vendite nette'), eur(s.net)],
            ['COGS', eur(s.cost)],
            [l('Gross margin', 'Margine lordo'), eur(s.margin)],
            [l('Gross margin %', 'Margine lordo %'), pct(s.rate)],
          ].map(([title, v], i) => (
            <div key={title} className="rounded-lg bg-gray-50 dark:bg-gray-800 p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400">{title}</p>
              <strong className={`text-lg ${i > 1 ? tone(s.rate) : ''}`}>{v}</strong>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>
            {l('Recorded', 'Registrato')}: <b>{eur(s.recorded ? s.actualCost : null)}</b> · {coverage(s.recorded)}
          </span>
          <span>
            * {l('Estimated (current cost)', 'Stimato (costo attuale)')}:{' '}
            <b>{eur(s.estimated ? s.estimateCost : null)}</b> · {coverage(s.estimated)}
          </span>
          <span className="text-amber-700 dark:text-amber-300">
            {l('Sales without cost', 'Vendite senza costo')}: <b>{eur(s.missing)}</b> · {coverage(s.missing)}
          </span>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {l(
            'Coverage is a share of net sales. Both margins use only sales with cost',
            'Copertura sulle vendite nette. Entrambi i margini usano solo le vendite con costo',
          )}{' '}
          ({eur(s.net - s.missing)}). {l('Red below 20%, green from 40%.', 'Rosso sotto il 20%, verde dal 40%.')}
        </p>
        <div className="text-sm border-l-2 border-gray-300 pl-3">
          {l('Gifts excluded', 'Omaggi esclusi')}: {s.gifts} ·{' '}
          {eur(s.giftKnown ? s.giftRecorded + s.giftEstimated + s.giftReference : null)} ({l('recorded', 'registrato')}{' '}
          {eur(s.giftRecorded || null)} / {l('catalogue', 'catalogo')} {eur(s.giftEstimated)} / {l('estimated by reference', 'stimato per riferimento')} {eur(s.giftReference)}) · †{' '}
          {s.gifts - s.giftKnown} {l('units without cost', 'unità senza costo')}
        </div>
        <div className="flex flex-wrap gap-2">
          {(['month', 'family', 'channel'] as const).map((k, i) => (
            <button
              key={k}
              aria-pressed={group === k}
              onClick={() => setGroup(k)}
              className={`rounded-md text-sm px-3 py-1.5 ${group === k ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'bg-gray-100 dark:bg-gray-800'}`}
            >
              {[l('Month', 'Mese'), l('Family', 'Famiglia'), l('Channel', 'Canale')][i]}
            </button>
          ))}
        </div>
      </div>
      <Breakdown rows={rows} it={it} />
      <details>
        <summary className="cursor-pointer p-4 text-sm font-semibold">
          {l('Product margins', 'Margini per prodotto')} · {products.filter((r) => r.missing > 0).length}{' '}
          {l('products missing cost', 'prodotti senza costo')}
        </summary>
        {s.unresolved > 0 && (
          <p className="text-xs px-4 text-amber-700 dark:text-amber-300">
            {eur(s.unresolved)}{' '}
            {l(
              'in unsplit sales or zero-unit adjustments: included in sales without cost, excluded from product rankings.',
              'di vendite non ripartite o rettifiche senza unità: incluse nelle vendite senza costo, escluse dalla classifica.',
            )}
          </p>
        )}
        <Breakdown rows={products} it={it} products lines={lines} />
      </details>
    </section>
  );
}

export function GiftCosts({ lines, it }: { lines: CostLine[]; it: boolean }) {
  const { l, eur } = labels(it);
  const rows = summarize(
    lines.filter((r) => r.gift),
    (r) => r.product,
  );
  const [s] = summarize(lines);
  if (!s || !s.gifts) return null;
  return (
    <details className={`${box} p-4`}>
      <summary className="cursor-pointer text-sm font-semibold">
        {l(
          'Gift cost · includes free items in paid orders',
          'Costo omaggi · inclusi articoli gratuiti negli ordini pagati',
        )}{' '}
        · {s.gifts} {l('units', 'unità')} · {eur(s.giftKnown ? s.giftRecorded + s.giftEstimated + s.giftReference : null)} ·{' '}
        {s.gifts - s.giftKnown} {l('without cost', 'senza costo')}
      </summary>
      <div className="overflow-auto max-h-80 mt-3">
        <table className={table}>
          <thead className={head}>
            <tr>
              <th className="text-left">{l('Product', 'Prodotto')}</th>
              <th>{l('Units', 'Unità')}</th>
              <th>{l('Recorded', 'Registrato')}</th>
              <th>{l('Estimated (current cost)', 'Stimato (costo attuale)')}</th>
              <th>{l('Estimated by reference', 'Stimato per riferimento')}</th>
              <th>{l('Units without cost', 'Unità senza costo')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="text-left">{r.name}</td>
                <td>{r.gifts}</td>
                <td>{eur(r.giftRecorded || null)}</td>
                <td>{eur(r.giftEstimated || null)}</td>
                <td>{eur(r.giftReference || null)}</td>
                <td>{r.gifts - r.giftKnown}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
