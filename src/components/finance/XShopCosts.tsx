import React, { useState } from 'react';
import type { Bk } from '../bookkeeping/useBk';
import { LoadFailed, UpdatedStamp } from '../bookkeeping/ReadOnlyBits';
import { SkeletonTable, useFinanceReport } from './FinanceBits';
import { formatMerchDate } from '../../utils/merchandisingDate';

type Report = {
  syncedAt:string; updatedAt:string; units:number; missing:number; value:number; negative:number; untracked:number;
  months:{month:string; sold:number; covered:number; cost:number; gifts:number; giftCovered:number; giftCost:number; unresolved:number}[];
  inventory:{id:string;sku:string;name:string;variant:string;units:number|null;price:number|null;cost:number|null}[];
};
const box='rounded-xl border border-gray-200 bg-white dark:bg-gray-900 dark:border-gray-800';
const table='w-full text-sm tabular-nums text-right whitespace-nowrap [&_td]:p-3 [&_th]:p-3 [&_th]:font-medium [&_th]:text-gray-500 [&_tr]:border-b [&_tr]:border-gray-100 dark:[&_tr]:border-gray-800';
export function XShopCosts({bk}:{bk:Bk}) {
  const {data,loading,failed,retry,refresh}=useFinanceReport<Report>('/xshop-costs');
  const [search,setSearch]=useState('');
  const [gaps,setGaps]=useState(false);
  const l=(en:string,it:string)=>bk.lang==='it'?it:en;
  const format=new Intl.NumberFormat(bk.lang==='it'?'it-IT':'en-IE',{style:'currency',currency:'EUR'});
  const eur=(v:number|null)=>v==null?'—':format.format(v);
  if(failed) return <LoadFailed message={l('XShop costs unavailable','Costi XShop non disponibili')} onRetry={retry}/>;
  if(!data) return <SkeletonTable cols={6}/>;
  const shown=data.inventory.filter(r=>(!gaps || r.units==null || r.units<0 || !r.cost) && `${r.name} ${r.variant} ${r.sku}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="space-y-4 py-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">XShop · {l('Inventory and cost of goods sold','Magazzino e costo del venduto')}</h2>
      <UpdatedStamp updatedAt={data.updatedAt} loading={loading} onRefresh={refresh}/></div>
    <p className="text-sm text-gray-500">{l('Last XShop sync','Ultima sincronizzazione XShop')}: {formatMerchDate(data.syncedAt,bk.lang,true)} · {l('Merchandise including arena sales. For review only; no entries posted to the books.','Merchandising incluse le vendite in arena. Solo per verifica, senza registrazioni contabili.')}</p>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[
      [l('Positive stock · units','Giacenze positive · unità'),data.units],
      [l('Stock at known cost','Giacenze a costo noto'),eur(data.units>data.missing?data.value:null)],
      [l('Units missing cost','Unità senza costo'),data.missing],
      [l('Negative / untracked SKUs','SKU negativi / non tracciati'),`${data.negative} / ${data.untracked}`]
    ].map(([label,value])=><div key={label} className={`${box} p-4`}><p className="text-xs text-gray-500">{label}</p><strong className="text-lg">{value}</strong></div>)}</div>
    <div className={`${box} overflow-auto`}><table className={table}><thead><tr>
      <th className="text-left">{l('Sale month','Mese vendita')}</th><th>{l('Costed / sold units','Con costo / venduti')}</th><th>{l('Recorded COGS','Costo rilevato')}</th><th>{l('Costed / gifted units','Con costo / omaggi')}</th><th>{l('Gift cost','Costo omaggi')}</th><th>{l('Unsplit units','Unità non ripartite')}</th>
    </tr></thead><tbody>{data.months.map(m=><tr key={m.month}><td className="text-left">{bk.month(m.month)}</td><td>{m.covered} / {m.sold}</td><td className="font-semibold">{eur(m.covered?m.cost:null)}</td><td>{m.giftCovered} / {m.gifts}</td><td>{eur(m.giftCovered?m.giftCost:null)}</td><td>{m.unresolved}</td></tr>)}</tbody></table></div>
    <p className="text-xs text-amber-700 dark:text-amber-300">{l('Partial totals: only positive costs recorded at sale, adjusted for returned units. Missing costs are not estimated from current prices. Unsplit units are excluded pending review.','Totali parziali: solo costi positivi registrati alla vendita, al netto delle unità rese. I costi mancanti non sono stimati dai prezzi attuali. Unità non ripartite escluse in attesa di verifica.')}</p>
    <div className="flex flex-wrap items-center gap-4 text-sm"><input className={`${box} px-3 py-2`} type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder={l('Product, variant or SKU','Prodotto, variante o SKU')}/><label><input type="checkbox" checked={gaps} onChange={e=>setGaps(e.target.checked)}/> {l('Missing cost or stock issue','Costo mancante o anomalia stock')}</label><span>{shown.length} SKU</span></div>
    <div className={`${box} max-h-96 overflow-auto`}><table className={table}><thead className="sticky top-0 bg-gray-50 dark:bg-gray-900"><tr><th className="text-left">{l('Product','Prodotto')}</th><th>SKU</th><th>{l('Units','Unità')}</th><th>{l('Retail price','Prezzo di vendita')}</th><th>{l('Unit cost','Costo unitario')}</th><th>{l('Stock at cost','Valore al costo')}</th></tr></thead>
    <tbody>{shown.map(r=><tr key={r.id}><td className="text-left">{r.name} {r.variant}</td><td>{r.sku||'—'}</td><td>{r.units??'—'}</td><td>{eur(r.price)}</td><td>{eur(r.cost)}</td><td>{eur(r.units!=null && r.units>=0 && r.cost!=null?r.units*r.cost:null)}</td></tr>)}</tbody></table></div>
  </section>;
}
