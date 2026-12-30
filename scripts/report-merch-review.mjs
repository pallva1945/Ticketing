import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privateReviewFile } from '../server/merchReviewDownload.ts';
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
const Verifiche = [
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
];
// Use the order's original product label, without personalization. Never select
// billing, customer, free-form metadata, gift-card numbers or recipient fields.
const [free] = await getBigQueryClient().query({
  location: 'EU',
  query: `
 SELECT o.order_number AS number, CAST(DATE(t.event_rome) AS STRING) AS day, l.channel,
   TRIM(SPLIT(l.product_name, ':')[SAFE_OFFSET(0)]) AS product,
   TRIM(SPLIT(c.variant, ':')[SAFE_OFFSET(0)]) AS variant, l.units, l.department,
   CAST(SAFE_DIVIDE(l.cost,l.units) AS FLOAT64) AS unit_cost, l.source,
   o.total=0 AS zero_order, l.order_id AS id, l.seq
 FROM ticketing_migration.xshop_line_costs_v2 l
 JOIN ticketing_migration.xshop_orders o USING(order_id)
 JOIN ticketing_migration.xshop_order_lines t USING(order_id,seq)
 LEFT JOIN ticketing_migration.xshop_catalogue_costs_v1 c ON c.product_id=l.product_id AND c.id=l.variation_id
 WHERE l.gift AND l.units>0 AND DATE(t.event_rome) BETWEEN DATE '2026-07-01' AND CURRENT_DATE('Europe/Rome')
 ORDER BY t.event_rome,l.order_id,l.seq`,
});
if (!free.length || new Set(free.map((r) => `${r.id}:${r.seq}`)).size !== free.length)
  throw Error('Empty or duplicate gift lines');
const channels = {
  staff: 'Staff / aste',
  arena: 'Cassa arena',
  shop: 'Altre casse',
  imported: 'Import Shopify',
  online: 'Online',
  other: 'Altro',
};
const sources = { recorded: 'Registrato', estimated: 'Stimato (catalogo)', reference: 'Stimato per riferimento', missing: 'Mancante' };
const Omaggi = [
  [
    'Numero ordine',
    'Data',
    'Canale',
    'Prodotto',
    'Variante',
    'Unità',
    'Costo unitario EUR',
    'Fonte costo',
    'Reparto che paga',
    'Note',
  ],
];
for (const r of free) {
  if (
    !r.number ||
    !r.product ||
    !sources[r.source] ||
    !channels[r.channel] ||
    (r.unit_cost == null) !== (r.source === 'missing')
  )
    throw Error('Invalid gift line');
  // Sizes at sale take precedence over the current (sometimes renamed) SKU.
  const suffix = r.product.match(/ - ((?:\d?X{0,3}[SML]|Nero|Rosso|€\d+)(?:, (?:SI|NO))?)$/i);
  const product = suffix ? r.product.slice(0, -suffix[0].length) : r.product;
  const variant = suffix?.[1] || r.variant || '';
  Omaggi.push([
    String(r.number),
    r.day,
    channels[r.channel],
    product,
    variant,
    r.units,
    r.unit_cost,
    sources[r.source],
    r.department || '',
    '',
  ]);
}
const csv = (table) => Buffer.from('\ufeff' + table.map((row) => row.map(safe).join(';')).join('\r\n'));
const workbook = execFileSync('python3', [fileURLToPath(new URL('./merch-review-workbook.py', import.meta.url))], {
  input: JSON.stringify({ Verifiche, Omaggi }),
});
const files = [
  [`merch-verifiche-${date}.xlsx`, workbook],
  [`merch-verifiche-${date}.csv`, csv(Verifiche)],
  [
    `merch-omaggi-${date}.csv`,
    csv(Omaggi.map((row, i) => row.map((v, j) => (i && j === 6 && v != null ? String(v).replace('.', ',') : v)))),
  ],
];
for (const [name, bytes] of files) {
  const file = privateReviewFile(name);
  await file.save(bytes, {
    resumable: false,
    contentType: name.endsWith('.csv')
      ? 'text/csv; charset=utf-8'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    metadata: { cacheControl: 'private, no-store' },
  });
  const [copy] = await file.download();
  if (!copy.equals(bytes)) throw Error('Private export verification failed');
  console.log(name, bytes.length);
}
console.log('Verifiche', rows.length, 'Omaggi', free.length);
for (const zero of [true, false]) {
  const group = free.filter((r) => r.zero_order === zero);
  console.log(
    zero ? 'Zero' : 'Paid',
    new Set(group.map((r) => r.id)).size,
    group.length,
    group.reduce((n, r) => n + r.units, 0),
  );
}
