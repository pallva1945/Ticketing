import React, { useEffect, useMemo, useState } from 'react';
import { Users, Target, Loader2 } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { readMerchandisingResponse } from '../../utils/merchandisingResponse';
import { buildMerchCustomers } from '../../utils/merchandisingCustomers';
import { scopeMerchOrders } from '../../utils/merchandisingFamilies';
import { compileProductMap, scopeOrdersToTreatment, treatmentOf } from '../../utils/xshopTreatments';
import type { XShopProductMap } from '../../utils/xshopTreatments';
import { isSeason2627 } from '../../utils/corpVerticals';
import { getMerchSeason, isMerchSale } from '../../types/merchandising';
import type { MerchandisingData, MerchOrder } from '../../types/merchandising';
import { MerchCustomersTab } from '../merchandising/MerchCustomersTab';
import { MerchCommunityTab } from '../merchandising/MerchCommunityTab';

/**
 * Merchandising customers and community, moved from the Merchandising page. Same data and scope:
 * /api/merch/data, with 2026/27 orders limited to `merchandise` products of the XShop product map
 * (earlier seasons unchanged); if the map cannot be read, every product is included and a warning shows.
 */
export const MerchandisingCRMTab: React.FC = () => {
  const { t } = useLanguage();
  const [rawData, setRawData] = useState<MerchandisingData | null>(null);
  const [productMap, setProductMap] = useState<XShopProductMap | null>(null);
  const [mapError, setMapError] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState<'customers' | 'community'>('customers');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/merch/data').then(readMerchandisingResponse)
      .then(d => { if (!cancelled) setRawData(d); })
      .catch(e => { if (!cancelled) setError(e?.message || 'unavailable'); });
    fetch('/api/merch/product-map').then(async r => {
      const body = await r.json().catch(() => null);
      if (!r.ok || !body?.success || !Array.isArray(body.rules)) throw new Error('mapping');
      if (!cancelled) setProductMap(compileProductMap(body.rules));
    }).catch(() => { if (!cancelled) setMapError(true); });
    return () => { cancelled = true; };
  }, []);

  const data = useMemo<MerchandisingData | null>(() => {
    if (!rawData || !productMap) return rawData;
    const inSeason = (o: MerchOrder) => isSeason2627(getMerchSeason(o.processedAt));
    return {
      ...rawData,
      orders: [...rawData.orders.filter(o => !inSeason(o)), ...scopeOrdersToTreatment(rawData.orders.filter(inSeason), productMap, 'merchandise')],
      products: rawData.products.filter(p => treatmentOf(p.title, productMap) === 'merchandise'),
    };
  }, [rawData, productMap]);
  const customers = useMemo(() => data ? buildMerchCustomers(data.customers, data.orders) : [], [data]);
  const communityOrders = useMemo(() => data ? scopeMerchOrders(data.orders, data.products, 'all').filter(isMerchSale) : [], [data]);
  const waitingForMap = !productMap && !mapError;

  if (error) return <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-4 text-sm text-amber-800 dark:text-amber-300">{t('Merchandising data unavailable.')}</div>;
  if (!data || waitingForMap) return <div className="flex items-center gap-2 py-16 justify-center text-sm text-gray-500 dark:text-gray-400"><Loader2 size={16} className="animate-spin" /> {t('Loading...')}</div>;

  return (
    <div className="space-y-4">
      {mapError && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-300">
        {t('The XShop product mapping could not be read: figures below include every XShop product (birthdays, Coaches Club, experiences, gift cards, tickets) and are not compared with the books.')}
      </div>}
      <div className="flex gap-2">
        {(['customers', 'community'] as const).map(v => (
          <button key={v} onClick={() => setView(v)} className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors inline-flex items-center gap-2 ${view === v ? 'bg-orange-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>
            {v === 'customers' ? <Users size={14} /> : <Target size={14} />}
            {v === 'customers' ? t('Customers') : t('Community')}
          </button>
        ))}
      </div>
      {view === 'customers' ? <MerchCustomersTab customers={customers} orders={data.orders} /> : <MerchCommunityTab allOrdersForCommunity={communityOrders} />}
    </div>
  );
};
