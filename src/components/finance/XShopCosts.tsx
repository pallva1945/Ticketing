import React from 'react';
import type { Bk } from '../bookkeeping/useBk';
import { LoadFailed, UpdatedStamp } from '../bookkeeping/ReadOnlyBits';
import { SkeletonTable, useFinanceReport } from './FinanceBits';
import { formatMerchDate } from '../../utils/merchandisingDate';
import type { CostData } from '../../utils/merchCosts';
import { SalesCosts } from '../merchCosts/SalesCosts';
import { StockCosts } from '../merchCosts/StockCosts';

export function XShopCosts({ bk }: { bk: Bk }) {
  const { data, loading, failed, retry, refresh } = useFinanceReport<CostData & { updatedAt: string }>(
    '/xshop-costs',
  );
  const it = bk.lang === 'it';
  if (failed)
    return <LoadFailed message={it ? 'Costi XShop non disponibili' : 'XShop costs unavailable'} onRetry={retry} />;
  if (!data) return <SkeletonTable cols={6} />;
  return (
    <section className="space-y-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">XShop · 2026/27</h2>
        <UpdatedStamp updatedAt={data.updatedAt} loading={loading} onRefresh={refresh} />
      </div>
      <p className="text-sm text-gray-500">
        {it ? 'Ultima sincronizzazione XShop' : 'Last XShop sync'}: {formatMerchDate(data.syncedAt, bk.lang, true)}{' '}
        ·{' '}
        {it
          ? 'Incluse le vendite in arena. Solo per verifica, senza registrazioni contabili.'
          : 'Includes arena sales. For review only; no entries posted to the books.'}
      </p>
      <SalesCosts lines={data.lines} it={it} />
      <StockCosts items={data.inventory} it={it} />
    </section>
  );
}
