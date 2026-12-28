import { writeFileSync, mkdirSync } from 'node:fs';
import { estimates } from '../server/merchReconciliation.ts';
import { fetchXShopCosts } from '../server/xshopCosts.ts';
import { summarize, stockTotals } from '../src/utils/merchCosts.ts';
import { getBigQueryClient } from '../src/services/bigQueryService.ts';
const data = await fetchXShopCosts();
const { inventory, lines } = data;
const review = estimates(data).filter((r) => r.line.source === 'missing');
const date = new Date(data.syncedAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const rows = [];
const eur = (n) => (n == null ? '' : n.toFixed(2).replace('.', ','));
function add(issue, item, units, net, cost, ask, method = '', peers = '') {
  rows.push([rows.length + 1, issue, item, units, eur(net), eur(cost), method, ask, '', peers]);
}
for (const gift of [false, true]) {
  const grouped = new Map();
  for (const { line, amount, method, peers } of review.filter((r) => r.line.gift === gift)) {
    const key = line.unsplit
      ? 'Ordine non ripartito ' + line.orderId
      : !line.units
        ? 'Rettifica ' + line.orderId
        : line.product;
    const item = grouped.get(key) ?? {
      name: key === line.product ? line.name : `${key} · ${line.month}`,
      units: 0,
      net: 0,
      cost: amount == null ? null : amount / 100 / line.units,
      method,
      peers,
    };
    item.units += line.units;
    item.net += line.net;
    grouped.set(key, item);
  }
  for (const i of [...grouped.values()].sort((a, b) => b.net - a.net))
    add(
      gift ? 'Omaggio' : 'Vendita',
      i.name,
      i.units,
      i.net,
      i.cost,
      i.method === 'Da riconciliare'
        ? 'Verificare articoli e resi'
        : 'Confermare costo unitario netto e fattura; indicare se non merce',
      i.method,
      i.peers.join(' / '),
    );
}
const id = (r) => [r.name, r.variant, r.sku].filter(Boolean).join(' · ');
const stats = stockTotals(inventory);
for (const r of stats.negative)
  add('Stock negativo', id(r), r.units, null, r.cost, 'Confermare quantità fisica e movimenti mancanti');
for (const r of stats.missing)
  add('Stock senza costo', id(r), r.units, null, null, 'Indicare costo unitario netto');
for (const r of inventory.filter((r) => r.units > 0 && r.price == null))
  add('Prezzo assente', id(r), r.units, null, r.cost, 'Indicare prezzo netto corrente');
for (const r of inventory.filter((r) => r.units > 0 && r.price != null && r.cost > r.price))
  add(
    'Costo > prezzo',
    id(r),
    r.units,
    null,
    r.cost,
    `Confermare prezzo netto ${eur(r.price)} e costo; saldo autorizzato?`,
  );
for (const r of summarize(lines, (r) => r.product).filter((r) => r.rate != null && r.rate < 0))
  add(
    'Margine negativo',
    r.name,
    r.units,
    r.net / 100,
    null,
    `Margine ${eur(r.margin / 100)} EUR: confermare costo e sconti`,
    r.source,
  );
const [games] = await getBigQueryClient().query({
  location: 'EU',
  query: `SELECT g.Contro AS game,CAST(g.Data AS STRING) AS day,g.Merch_eur AS sheet,x.Merch_eur AS pos FROM ticketing_migration.gameday_db g JOIN ticketing_migration.gameday_xshop_v1 x USING(Game_ID) WHERE g.Data BETWEEN '2026-07-01' AND CURRENT_DATE('Europe/Rome') AND ABS(COALESCE(g.Merch_eur,0)-x.Merch_eur)>=5 ORDER BY g.Data`,
});
for (const g of games)
  add(
    'Incasso arena',
    `${g.day} · ${g.game}`,
    null,
    g.pos,
    null,
    `Foglio ${eur(g.sheet)} EUR. Confermare POS netto e incassi fuori XShop`,
  );
const safe = (v) => {
  const s = String(v ?? '');
  return (
    '"' +
    ((/^[=+@\-\t\r]/.test(s) && !/^[-+]?[0-9]+(,[0-9]+)?$/.test(s) ? "'" : '') + s).replaceAll('"', '""') +
    '"'
  );
};
const csv = [
  [
    'N',
    'Controllo',
    'Articolo / riferimento',
    'Unità',
    'Vendite nette EUR',
    'Costo unitario EUR (proposta se stimato)',
    'Metodo',
    'Da verificare',
    'Risposta Merch',
    'Articoli di confronto',
  ],
  ...rows,
]
  .map((r) => r.map(safe).join(';'))
  .join('\r\n');
mkdirSync('generated-artifacts', { recursive: true });
writeFileSync(`generated-artifacts/merch-verifiche-${date}.csv`, '\ufeff' + csv);
console.log(date, rows.length, games);
for (const gift of [false, true]) {
  const a = review.filter((x) => x.line.gift === gift);
  console.log({
    gift,
    estimated: a.reduce((n, r) => n + (r.amount ?? 0), 0) / 100,
    pending: a.filter((r) => r.amount == null).reduce((n, r) => n + r.line.net, 0),
    count: new Set(a.filter((r) => r.amount != null).map((r) => r.line.product)).size,
  });
}
