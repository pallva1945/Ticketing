import React, { useState } from 'react';
import { stockTotals, type StockItem } from '../../utils/merchCosts';
import { box, head, labels, table, tone } from './format';

export function StockCosts({ items, it }: { items: StockItem[]; it: boolean }) {
  const { eur, pct, l } = labels(it);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState(0);
  const s = stockTotals(items);
  const unpriced = items.filter((r) => (r.units ?? 0) > 0 && r.price == null);
  const choices = [items, s.missing, s.negative, unpriced];
  const shown = choices[mode].filter((r) =>
    `${r.name} ${r.sku} ${r.variant}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <section className={`${box} overflow-hidden`}>
      <div className="space-y-3 p-4 md:p-5">
        <h3 className="font-semibold">{l('Current inventory · ex VAT', 'Magazzino attuale · IVA esclusa')}</h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            [l('Units in stock', 'Unità in magazzino'), s.units],
            [l('At retail', 'Prezzo di vendita'), eur(s.retail)],
            [l('At known cost', 'Costo noto'), eur(s.cost)],
            [l('Potential margin', 'Margine potenziale'), `${eur(s.potential)} · ${pct(s.rate)}`],
          ].map(([title, v], i) => (
            <div key={title} className="rounded-lg bg-gray-50 dark:bg-gray-800 p-3">
              <p className="text-xs text-gray-500 dark:text-gray-400">{title}</p>
              <strong className={`text-lg ${i === 3 ? tone(s.rate) : ''}`}>{v}</strong>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {l(
            'Only positive quantities valued. Potential margin requires both price and cost. Untracked variants',
            'Solo quantità positive. Il margine potenziale richiede prezzo e costo. Varianti non tracciate',
          )}
          : {s.untracked}.
        </p>
        <div className="flex flex-wrap gap-2 text-sm">
          {[
            l('All items', 'Tutti'),
            `${l('Units without cost', 'Unità senza costo')} (${s.missingUnits})`,
            `${l('Errors: negative stock', 'Errori: stock negativo')} (${s.negative.length})`,
            `${l('Units without price', 'Unità senza prezzo')} (${s.unpriced})`,
          ].map((x, i) => (
            <button
              key={i}
              className={`rounded-lg border px-3 py-1.5 dark:border-gray-700 ${mode === i ? 'bg-gray-100 dark:bg-gray-800 font-semibold' : ''} ${i === 2 && s.negative.length ? 'text-red-600 dark:text-red-400' : ''}`}
              aria-pressed={mode === i}
              onClick={() => {
                setMode(i);
                setQuery('');
              }}
            >
              {x}
            </button>
          ))}
        </div>
        <input
          type="search"
          className={`${box} text-sm px-3 py-2`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={l('Product, variant or SKU', 'Prodotto, variante o SKU')}
        />
      </div>
      <div className="max-h-80 overflow-auto">
        <table className={table}>
          <thead className={head}>
            <tr>
              <th className="text-left">{l('Product', 'Prodotto')}</th>
              <th>SKU</th>
              <th>{l('Units', 'Unità')}</th>
              <th>{l('Net price', 'Prezzo netto')}</th>
              <th>{l('Unit cost', 'Costo unitario')}</th>
              <th>{l('Stock at cost', 'Valore al costo')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className="text-left">
                  {r.name} {r.variant}
                </td>
                <td>{r.sku || '—'}</td>
                <td className={(r.units ?? 0) < 0 ? 'text-red-600 font-bold' : ''}>{r.units ?? '—'}</td>
                <td>{eur(r.price == null ? null : r.price * 100)}</td>
                <td>{eur(r.cost == null ? null : r.cost * 100)}</td>
                <td>{eur(r.units != null && r.units >= 0 && r.cost != null ? r.cost * r.units * 100 : null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="text-sm p-4">{l('No results', 'Nessun risultato')}</p>}
      </div>
    </section>
  );
}
