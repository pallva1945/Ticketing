import React, { useCallback, useEffect, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatMerchDate } from '../utils/merchandisingDate';

interface MonthlyRow {
  period: string; orders: number; linesNet: number; feedNet: number;
  linesShipping: number; feedShipping: number; linesRefunds: number; feedRefunds: number;
}
interface DataStatus {
  webhookConfigured: boolean; canImport: boolean;
  lastOrder: { orderId: number; number: string; receivedAt: string; source: string } | null;
  deliveries7d: { total: number; failed: number; lastAccepted: string | null };
  storedOrders: number; awaitingBigQuery: number; historyComplete: string | null; lastApiRefresh: string | null;
  monthly: MonthlyRow[] | null; monthlyError: string | null;
}

const IMPORT_CHUNK = 500;
const euro = (value: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 }).format(value);

/** Merchandising page: how XShop data reaches the portal (webhooks, history import) and a monthly control. */
export function XShopDataStatus() {
  const { language } = useLanguage();
  const it = language === 'it';
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<DataStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/merch/data-status', { cache: 'no-store' });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.message || 'unavailable');
      setStatus(data);
      setError(null);
    } catch {
      setError(it ? 'Stato dati non disponibile.' : 'Data status is unavailable.');
    }
  }, [it]);
  useEffect(() => {
    if (!open) return;
    void load();
    const timer = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(timer);
  }, [open, load]);

  const date = (value: string | null | undefined) => value ? `${formatMerchDate(value, language, true)} (Europe/Rome)` : '—';
  const source = (value: string) => value === 'webhook' ? 'webhook' : value === 'import' ? (it ? 'importazione' : 'import') : 'API';

  async function importFile(file: File) {
    try {
      setImporting(it ? 'Lettura del file…' : 'Reading the file…');
      const parsed = JSON.parse(await file.text());
      const orders: unknown[] = Array.isArray(parsed) ? parsed : parsed?.orders;
      if (!Array.isArray(orders)) throw new Error(it ? 'Il file deve contenere un elenco di ordini.' : 'The file must contain a list of orders.');
      const totals = { stored: 0, unchanged: 0, stale: 0, invalid: 0, refundsWithoutDates: 0 };
      for (let start = 0; start < orders.length; start += IMPORT_CHUNK) {
        setImporting(`${it ? 'Importazione' : 'Importing'} ${Math.min(start + IMPORT_CHUNK, orders.length)} / ${orders.length}…`);
        const response = await fetch('/api/xshop/import', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orders: orders.slice(start, start + IMPORT_CHUNK), final: start + IMPORT_CHUNK >= orders.length }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.success) throw new Error(data?.message || 'Import failed');
        for (const key of Object.keys(totals) as (keyof typeof totals)[]) totals[key] += data[key] || 0;
      }
      setImporting(it
        ? `Importati ${orders.length} ordini: ${totals.stored} salvati, ${totals.unchanged} invariati, ${totals.stale} già più recenti, ${totals.invalid} non validi, ${totals.refundsWithoutDates} rimborsi senza data.`
        : `Imported ${orders.length} orders: ${totals.stored} saved, ${totals.unchanged} unchanged, ${totals.stale} already newer, ${totals.invalid} invalid, ${totals.refundsWithoutDates} refunds without dates.`);
      void load();
    } catch (failure) {
      setImporting(`${it ? 'Importazione non riuscita' : 'Import failed'}: ${failure instanceof Error ? failure.message : ''}`);
    }
  }

  return <details onToggle={event => setOpen(event.currentTarget.open)}
    className="rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
    <summary className="cursor-pointer font-semibold text-gray-700 dark:text-gray-200">{it ? 'Stato dati XShop' : 'XShop data status'}</summary>
    {open && <div className="mt-3 space-y-3" aria-live="polite">
      {error && <p role="alert" className="text-amber-700 dark:text-amber-300">{error}</p>}
      {!status && !error && <p>{it ? 'Caricamento…' : 'Loading…'}</p>}
      {status && <>
        {!status.webhookConfigured && <p role="alert" className="text-amber-700 dark:text-amber-300">{it
          ? 'Webhook non configurato: manca il segreto condiviso, ogni consegna viene rifiutata.'
          : 'Webhook not configured: the shared secret is missing, every delivery is refused.'}</p>}
        {!status.historyComplete && <p role="alert" className="text-amber-700 dark:text-amber-300">{it
          ? 'Lo storico completo non è ancora stato caricato: la pagina mostra l’ultimo snapshot completo.'
          : 'The full history has not been loaded yet: the page shows the last complete snapshot.'}</p>}
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
          <div><dt className="text-gray-400">{it ? 'Ultimo ordine ricevuto' : 'Last order received'}</dt>
            <dd className="font-medium text-gray-800 dark:text-gray-100">{status.lastOrder
              ? `#${status.lastOrder.number} · ${date(status.lastOrder.receivedAt)} · ${source(status.lastOrder.source)}` : '—'}</dd></div>
          <div><dt className="text-gray-400">{it ? 'Consegne fallite negli ultimi 7 giorni' : 'Deliveries failed in the last 7 days'}</dt>
            <dd className={`font-medium ${status.deliveries7d.failed ? 'text-red-600 dark:text-red-400' : 'text-gray-800 dark:text-gray-100'}`}>
              {status.deliveries7d.failed} / {status.deliveries7d.total}</dd></div>
          <div><dt className="text-gray-400">{it ? 'Ultima consegna webhook accettata' : 'Last webhook delivery accepted'}</dt>
            <dd>{date(status.deliveries7d.lastAccepted)}</dd></div>
          <div><dt className="text-gray-400">{it ? 'Ordini salvati · in attesa di BigQuery' : 'Orders stored · waiting for BigQuery'}</dt>
            <dd>{status.storedOrders.toLocaleString()} · {status.awaitingBigQuery.toLocaleString()}</dd></div>
          <div><dt className="text-gray-400">{it ? 'Ultimo aggiornamento manuale da API' : 'Last manual API refresh'}</dt>
            <dd>{date(status.lastApiRefresh)}</dd></div>
        </dl>
        <div>
          <p className="mb-1 font-semibold text-gray-700 dark:text-gray-200">{it ? 'Controllo mensile (tabelle ordini vs feed contabile, € netti IVA)' : 'Monthly control (order tables vs books feed, € ex VAT)'}</p>
          {status.monthlyError && <p role="alert" className="text-amber-700 dark:text-amber-300">{status.monthlyError}</p>}
          {status.monthly && <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-right">
            <thead className="text-gray-400"><tr>
              <th className="text-left font-medium">{it ? 'Mese' : 'Month'}</th><th className="font-medium">{it ? 'Ordini' : 'Orders'}</th>
              <th className="font-medium">{it ? 'Prodotti (tabelle)' : 'Products (tables)'}</th><th className="font-medium">{it ? 'Prodotti (feed)' : 'Products (feed)'}</th>
              <th className="font-medium">{it ? 'Spedizioni' : 'Shipping'}</th><th className="font-medium">{it ? 'Rimborsi' : 'Refunds'}</th><th className="font-medium">{it ? 'Differenza' : 'Difference'}</th>
            </tr></thead>
            <tbody>{status.monthly.map(row => {
              const difference = Math.round((row.linesNet + row.linesShipping - row.feedNet - row.feedShipping) * 100) / 100;
              return <tr key={row.period} className="border-t border-gray-100 dark:border-gray-800">
                <td className="text-left">{row.period.slice(0, 7)}</td><td>{row.orders.toLocaleString()}</td>
                <td>{euro(row.linesNet)}</td><td>{euro(row.feedNet)}</td><td>{euro(row.linesShipping)}</td><td>{euro(row.linesRefunds)}</td>
                <td className={Math.abs(difference) > 1 ? 'font-semibold text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}>{euro(difference)}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        </div>
        {status.canImport && <div className="border-t border-gray-100 pt-2 dark:border-gray-800">
          <label className="font-semibold text-gray-700 dark:text-gray-200">{it ? 'Importa lo storico XShop (JSON, admin)' : 'Import the XShop history (JSON, admin)'}
            <input type="file" accept=".json,application/json" disabled={!!importing && importing.endsWith('…')} className="mt-1 block text-xs"
              onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importFile(file); }} />
          </label>
          {importing && <p className="mt-1">{importing}</p>}
        </div>}
      </>}
    </div>}
  </details>;
}
