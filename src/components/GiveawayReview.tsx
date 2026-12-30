import React, { useEffect, useState } from 'react';
import { giftTotals, groupGifts, type GiftLine } from '../utils/giveaways';

const card = 'rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-sm';
const money = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const cost = (r: ReturnType<typeof giftTotals>) =>
  r.missing === r.units ? '—' : money.format(r.cents / 100) + (r.missing ? ' †' : '');

export function GiveawayReview({
  orderIds,
  family,
  it,
  sync,
}: {
  orderIds: Set<string>;
  family: string;
  it: boolean;
  sync?: string | null;
}) {
  const [lines, setLines] = useState<GiftLine[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch('/api/merch/giveaways', { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!Array.isArray(data.lines)) throw Error();
        if (!controller.signal.aborted) setLines(data.lines);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [sync, retry]);
  if (failed)
    return (
      <div className={card} role="alert">
        {it ? 'Omaggi non disponibili.' : 'Giveaways unavailable.'}{' '}
        <button className="underline" onClick={() => setRetry((i) => i + 1)}>
          {it ? 'Riprova' : 'Retry'}
        </button>
      </div>
    );
  if (!lines) return <div className={card}>{it ? 'Caricamento omaggi…' : 'Loading giveaways…'}</div>;
  return (
    <GiveawayReport
      lines={lines.filter((l) => orderIds.has(l.id) && (family === 'all' || family === l.family))}
      it={it}
    />
  );
}

export function GiveawayReport({ lines, it }: { lines: GiftLine[]; it: boolean }) {
  const t = (en: string, italian: string) => (it ? italian : en);
  const [search, setSearch] = useState('');
  const total = giftTotals(lines),
    orders = groupGifts(lines, 'id');
  const giftCards = lines.filter((l) => l.kind === 'gift_card');
  const sourceLabels = {
    recorded: t('Recorded', 'Registrato'),
    estimated: t('Estimated from catalogue', 'Stimato da catalogo'),
    reference: t('Estimated by reference', 'Stimato per riferimento'),
    missing: t('Cost missing', 'Costo mancante'),
  };
  const review = orders.filter((o) => o.items[0].status !== 'approved');
  const labels = {
    approved: t('Approved (ELT)', 'Approvato (ELT)'),
    outside: t('Authorized outside ELT', 'Autorizzato fuori ELT'),
    missing: t('Missing tag', 'Etichetta mancante'),
  };
  const table = (rows: typeof orders) => (
    <div className="overflow-auto max-h-[30rem] mt-3">
      <table className="w-full text-sm text-left tabular-nums">
        <thead className="sticky top-0 bg-gray-100 dark:bg-gray-800 text-xs uppercase text-gray-500 dark:text-gray-300">
          <tr>
            {[
              t('Order / Date', 'Ordine / Data'),
              t('Products', 'Prodotti'),
              t('Units', 'Unità'),
              t('Cost', 'Costo'),
              'MOT',
              'AUT',
              t('Department', 'Reparto'),
              t('Status', 'Stato'),
            ].map((label) => (
              <th className="p-3" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => {
            const r = o.items[0];
            return (
              <tr key={o.label} className="border-b border-gray-100 dark:border-gray-800 align-top">
                <td className="p-3 font-semibold">
                  #{r.number}
                  <div className="font-normal text-xs text-gray-500 whitespace-nowrap">
                    {r.day.split('-').reverse().join('/')}
                  </div>
                </td>
                <td className="p-3 min-w-48">
                  {o.items.map((i, k) => (
                    <div key={k} className="mb-1">
                      {i.units} × {i.product}
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {i.cost == null ? '—' : money.format(i.cost)} · {sourceLabels[i.source]}
                      </div>
                      {i.referenceNote && (
                        <div className="text-xs text-gray-500 dark:text-gray-400">{i.referenceNote}</div>
                      )}
                    </div>
                  ))}
                </td>
                <td className="p-3">{o.units}</td>
                <td className="p-3 whitespace-nowrap font-medium">{cost(o)}</td>
                <td className="p-3 min-w-32 break-words">{r.reason || '—'}</td>
                <td className="p-3">{r.approver || '—'}</td>
                <td className="p-3">{r.department || '—'}</td>
                <td className="p-3 min-w-40">
                  <span
                    className={
                      'inline-block rounded-lg px-2 py-1 text-xs font-semibold ' +
                      (r.status === 'approved' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800')
                    }
                  >
                    {!r.fetched ? t('Notes pending', 'Note in attesa') : labels[r.status]}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && <p className="p-3 text-sm text-gray-500">{t('No orders', 'Nessun ordine')}</p>}
    </div>
  );
  return (
    <div className="space-y-5 text-gray-800 dark:text-gray-100">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          [t('Giveaway orders', 'Ordini omaggio'), orders.length],
          [t('Units', 'Unità'), total.units],
          [t('Known cost', 'Costo noto'), cost(total)],
          [t('To review', 'Da verificare'), review.length],
        ].map(([label, value]) => (
          <div key={label} className={card}>
            <div className="text-sm text-gray-500 dark:text-gray-400">{label}</div>
            <strong className="text-xl">{value}</strong>
          </div>
        ))}
      </div>
      <section className={card}>
        <h3 className="font-semibold mb-3">{t('Net merchandise cost', 'Costo netto della merce')}</h3>
        <div className="grid gap-4 md:grid-cols-3">
          {(['recorded', 'estimated', 'reference'] as const).map((k) => (
            <div key={k}>
              <div className="text-sm text-gray-500 dark:text-gray-400">{sourceLabels[k]}</div>
              <span className="text-lg font-semibold tabular-nums">{money.format(total.bySource[k] / 100)}</span>
            </div>
          ))}
        </div>
      </section>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {t(
          'Only ELT can approve. Both MOT and AUT are required. Birthday Experience shirts excluded.',
          'Solo ELT può approvare. Servono MOT e AUT. Maglie Birthday Experience escluse.',
        )}{' '}
        · † {t('Units without cost excluded from totals', 'Unità senza costo escluse dai totali')}: {total.missing}
      </p>
      <div className="grid lg:grid-cols-3 gap-4">
        {(['approver', 'reason', 'department'] as const).map((key) => (
          <section className={card} key={key}>
            <h3 className="font-semibold mb-3">
              {key === 'approver'
                ? t('Cost by approver', 'Costo per autorizzante')
                : key === 'department'
                  ? t('Department charge', 'Addebito al reparto')
                  : t('Cost by reason', 'Costo per motivo')}
            </h3>
            <div className="max-h-60 overflow-auto">
              {groupGifts(lines, key).map((g) => (
                <div
                  key={g.label}
                  className="flex gap-3 text-sm border-t border-gray-100 dark:border-gray-800 py-2"
                >
                  <span className="flex-1 break-words">
                    {g.label === '—'
                      ? key === 'department'
                        ? t('Unassigned', 'Da assegnare')
                        : t('Missing', 'Mancante')
                      : g.label}{' '}
                    ({g.orders.size})
                  </span>
                  <strong>{cost(g)}</strong>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {giftCards.length > 0 && (
        <section className={card}>
          <h3 className="font-semibold">{t('Gift card given away', 'Gift card regalata')}</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t('Face value only. Cost applies on redemption, not at issue.',
              'Solo valore nominale. Il costo si rileva al riscatto, non all’emissione.')}
          </p>
          {giftCards.map((r, i) => (
            <div key={i} className="mt-2 flex justify-between text-sm">
              <span>#{r.number} · {r.day.split('-').reverse().join('/')} · {r.units} × {r.product}</span>
              <strong>{r.nominal == null ? '—' : money.format(r.nominal)}</strong>
            </div>
          ))}
        </section>
      )}
      <section className={card}>
        <h3 className="font-semibold">
          {t('For Lorenzo to review', 'Da verificare con Lorenzo')} ({review.length})
        </h3>
        {table(review)}
      </section>
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">
            {t('All giveaway orders', 'Tutti gli omaggi')} ({orders.length})
          </h3>
          <input
            type="search"
            className="border dark:border-gray-700 dark:bg-gray-800 rounded-lg px-3 py-2 text-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Order, product, MOT, AUT', 'Ordine, prodotto, MOT, AUT')}
            aria-label={t('Find giveaway', 'Cerca omaggio')}
          />
        </div>
        {table(
          orders.filter((o) =>
            o.items.some((r) =>
              [r.number, r.product, r.reason, r.approver]
                .join(' ')
                .toLowerCase()
                .includes(search.trim().toLowerCase()),
            ),
          ),
        )}
      </section>
    </div>
  );
}
