import React, { useMemo } from 'react';
import { Heart, Sparkles, AlertTriangle, TrendingUp, Target, Package, BarChart3, Layers } from 'lucide-react';
import { ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend, LineChart, Line, Cell } from 'recharts';
import { useLanguage } from '../../contexts/LanguageContext';
import type { MerchOrder } from '../../types/merchandising';
import { normalizeMerchEmail } from '../../utils/merchandisingCustomers';
import { MERCH_COLORS as COLORS, formatMerchCurrency as formatCurrency } from './merchFormat';

/**
 * Merchandising community analytics (RFM segments, evolution, gateway products, bundles, cohorts).
 * Moved unchanged from the Merchandising page to the CRM: `allOrdersForCommunity` = every sale
 * (isMerchSale) of every season, with the same 2026/27 product scope as the Merchandising page.
 */
export const MerchCommunityTab: React.FC<{ allOrdersForCommunity: MerchOrder[] }> = ({ allOrdersForCommunity }) => {
  const { t, language } = useLanguage();
  const dateLocale = language === 'it' ? 'it-IT' : 'en-GB';
  const rfmData = useMemo(() => {
    if (!allOrdersForCommunity.length) return null;
    const now = new Date();
    const sixMonthsAgo = new Date(now); sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const thirtyDaysAgo = new Date(now); thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const customerMap: Record<string, { email: string; name: string; orders: number; totalSpent: number; firstOrder: Date; lastOrder: Date }> = {};
    allOrdersForCommunity.forEach(order => {
      const email = normalizeMerchEmail(order.customerEmail);
      if (!email) return;
      const orderDate = new Date(order.processedAt);
      const netAmount = order.totalPrice - (order.totalTax || 0);
      if (!customerMap[email]) {
        customerMap[email] = { email, name: order.customerName, orders: 0, totalSpent: 0, firstOrder: orderDate, lastOrder: orderDate };
      }
      customerMap[email].orders++;
      customerMap[email].totalSpent += netAmount;
      if (orderDate < customerMap[email].firstOrder) customerMap[email].firstOrder = orderDate;
      if (orderDate > customerMap[email].lastOrder) customerMap[email].lastOrder = orderDate;
    });
    const customers = Object.values(customerMap);
    const totalCustomers = customers.length;
    const champions = customers.filter(c => c.orders >= 3 && c.totalSpent >= 100);
    const atRisk = customers.filter(c => c.orders >= 2 && c.lastOrder < sixMonthsAgo);
    const newBlood = customers.filter(c => c.orders === 1 && c.firstOrder >= thirtyDaysAgo);
    const repeatCustomers = customers.filter(c => c.orders >= 2);
    const repeatRate = totalCustomers > 0 ? (repeatCustomers.length / totalCustomers) * 100 : 0;
    return {
      champions: { count: champions.length, avgSpend: champions.length > 0 ? champions.reduce((s, c) => s + c.totalSpent, 0) / champions.length : 0, totalRevenue: champions.reduce((s, c) => s + c.totalSpent, 0) },
      atRisk: { count: atRisk.length, avgSpend: atRisk.length > 0 ? atRisk.reduce((s, c) => s + c.totalSpent, 0) / atRisk.length : 0, totalRevenue: atRisk.reduce((s, c) => s + c.totalSpent, 0) },
      newBlood: { count: newBlood.length, avgSpend: newBlood.length > 0 ? newBlood.reduce((s, c) => s + c.totalSpent, 0) / newBlood.length : 0 },
      repeatRate, totalCustomers, repeatCustomers: repeatCustomers.length,
    };
  }, [allOrdersForCommunity]);

  const rfmEvolution = useMemo(() => {
    if (!allOrdersForCommunity.length) return [];
    const sorted = [...allOrdersForCommunity].sort((a, b) => new Date(a.processedAt).getTime() - new Date(b.processedAt).getTime());
    const firstDate = new Date(sorted[0].processedAt);
    const lastDate = new Date(sorted[sorted.length - 1].processedAt);
    const months: { label: string; endDate: Date }[] = [];
    const cur = new Date(firstDate.getFullYear(), firstDate.getMonth(), 1);
    while (cur <= lastDate) {
      const end = new Date(cur.getFullYear(), cur.getMonth() + 1, 0, 23, 59, 59);
      const mmYY = `${String(cur.getMonth() + 1).padStart(2, '0')}/${String(cur.getFullYear()).slice(-2)}`;
      months.push({ label: mmYY, endDate: end });
      cur.setMonth(cur.getMonth() + 1);
    }
    return months.map(({ label, endDate }) => {
      const sixBefore = new Date(endDate); sixBefore.setMonth(sixBefore.getMonth() - 6);
      const thirtyBefore = new Date(endDate); thirtyBefore.setDate(thirtyBefore.getDate() - 30);
      const custMap: Record<string, { orders: number; totalSpent: number; firstOrder: Date; lastOrder: Date }> = {};
      allOrdersForCommunity.forEach(o => {
        const d = new Date(o.processedAt);
        if (d > endDate) return;
        const email = normalizeMerchEmail(o.customerEmail);
        if (!email) return;
        const net = o.totalPrice - (o.totalTax || 0);
        if (!custMap[email]) custMap[email] = { orders: 0, totalSpent: 0, firstOrder: d, lastOrder: d };
        custMap[email].orders++;
        custMap[email].totalSpent += net;
        if (d < custMap[email].firstOrder) custMap[email].firstOrder = d;
        if (d > custMap[email].lastOrder) custMap[email].lastOrder = d;
      });
      const custs = Object.values(custMap);
      const total = custs.length;
      const champions = custs.filter(c => c.orders >= 3 && c.totalSpent >= 100).length;
      const atRisk = custs.filter(c => c.orders >= 2 && c.lastOrder < sixBefore).length;
      const newBlood = custs.filter(c => c.orders === 1 && c.firstOrder >= thirtyBefore).length;
      const repeat = custs.filter(c => c.orders >= 2).length;
      const repeatRate = total > 0 ? Math.round((repeat / total) * 1000) / 10 : 0;
      return { month: label, Champions: champions, 'At Risk': atRisk, 'New Blood': newBlood, RepeatRate: repeatRate, total };
    });
  }, [allOrdersForCommunity]);

  const gatewayData = useMemo(() => {
    if (!allOrdersForCommunity.length) return { entryProducts: [] as { title: string; count: number }[], bundles: [] as { product1: string; product2: string; count: number }[] };
    const customerFirstOrders: Record<string, MerchOrder> = {};
    allOrdersForCommunity.forEach(order => {
      const email = normalizeMerchEmail(order.customerEmail);
      if (!email) return;
      const orderDate = new Date(order.processedAt).getTime();
      if (!customerFirstOrders[email] || orderDate < new Date(customerFirstOrders[email].processedAt).getTime()) {
        customerFirstOrders[email] = order;
      }
    });
    const entryProductCount: Record<string, { title: string; count: number }> = {};
    Object.values(customerFirstOrders).forEach(order => {
      order.lineItems.forEach(item => {
        if (!entryProductCount[item.title]) entryProductCount[item.title] = { title: item.title, count: 0 };
        entryProductCount[item.title].count++;
      });
    });
    const entryProducts = Object.values(entryProductCount).sort((a, b) => b.count - a.count).slice(0, 10);
    const pairCount: Record<string, { product1: string; product2: string; count: number }> = {};
    allOrdersForCommunity.forEach(order => {
      const titles = [...new Set(order.lineItems.map(i => i.title))];
      for (let i = 0; i < titles.length; i++) {
        for (let j = i + 1; j < titles.length; j++) {
          const key = [titles[i], titles[j]].sort().join('|||');
          if (!pairCount[key]) pairCount[key] = { product1: titles[i], product2: titles[j], count: 0 };
          pairCount[key].count++;
        }
      }
    });
    const bundles = Object.values(pairCount).sort((a, b) => b.count - a.count).slice(0, 8);
    return { entryProducts, bundles };
  }, [allOrdersForCommunity]);

  const cohortData = useMemo(() => {
    if (!allOrdersForCommunity.length) return { cohorts: [] as any[], months: [] as string[] };
    const customerOrders: Record<string, Date[]> = {};
    allOrdersForCommunity.forEach(order => {
      const email = normalizeMerchEmail(order.customerEmail);
      if (!email) return;
      if (!customerOrders[email]) customerOrders[email] = [];
      customerOrders[email].push(new Date(order.processedAt));
    });
    const cohortCustomers: Record<string, { email: string; firstMonth: string; orderMonths: Set<string> }> = {};
    Object.entries(customerOrders).forEach(([email, dates]) => {
      dates.sort((a, b) => a.getTime() - b.getTime());
      const firstDate = dates[0];
      const firstMonth = `${firstDate.getFullYear()}-${String(firstDate.getMonth() + 1).padStart(2, '0')}`;
      const orderMonths = new Set(dates.map(d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`));
      cohortCustomers[email] = { email, firstMonth, orderMonths };
    });
    const allMonths = [...new Set(Object.values(cohortCustomers).flatMap(c => [...c.orderMonths]))].sort();
    const cohortGroups: Record<string, typeof cohortCustomers[string][]> = {};
    Object.values(cohortCustomers).forEach(c => {
      if (!cohortGroups[c.firstMonth]) cohortGroups[c.firstMonth] = [];
      cohortGroups[c.firstMonth].push(c);
    });
    const recentCohorts = Object.keys(cohortGroups).sort().slice(-12);
    const cohorts = recentCohorts.map(cohortMonth => {
      const customers = cohortGroups[cohortMonth];
      const total = customers.length;
      const monthsAfter = allMonths.filter(m => m >= cohortMonth);
      const retention: { month: string; monthIndex: number; rate: number; count: number }[] = [];
      monthsAfter.forEach((month, idx) => {
        if (idx > 11) return;
        const active = customers.filter(c => c.orderMonths.has(month)).length;
        retention.push({ month, monthIndex: idx, rate: total > 0 ? (active / total) * 100 : 0, count: active });
      });
      const label = new Date(cohortMonth + '-01').toLocaleDateString(dateLocale, { year: '2-digit', month: 'short' });
      return { cohortMonth, label, total, retention };
    });
    const maxLen = Math.max(...cohorts.map(c => c.retention.length), 0);
    const months = Array.from({ length: Math.min(maxLen, 12) }, (_, i) => i === 0 ? 'M0' : `M+${i}`);
    return { cohorts, months };
  }, [allOrdersForCommunity, dateLocale]);

  const getHeatmapColor = (rate: number) => {
    if (rate === 0) return 'bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500';
    if (rate <= 5) return 'bg-orange-100 dark:bg-orange-900/20 text-orange-700';
    if (rate <= 15) return 'bg-orange-200 text-orange-800';
    if (rate <= 30) return 'bg-orange-300 text-orange-900';
    if (rate <= 50) return 'bg-orange-400 text-white';
    if (rate <= 75) return 'bg-orange-500 text-white';
    return 'bg-orange-600 text-white';
  };

  if (!rfmData) return <p className="text-sm text-gray-500 dark:text-gray-400">{t('No data')}</p>;
  return (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 flex items-center gap-2">
                <Heart size={20} className="text-orange-600" />
                {t('Customer Loyalty & RFM Breakdown')}
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('All seasons')} | {allOrdersForCommunity.length.toLocaleString()} {t('orders')} | {rfmData.totalCustomers.toLocaleString()} {t('unique customers')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 bg-green-50 dark:bg-green-900/30 rounded-lg flex items-center justify-center">
                  <Sparkles size={20} className="text-green-600" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('Champions')}</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('High frequency, high spend')}</p>
                </div>
              </div>
              <p className="text-3xl font-bold text-gray-800 dark:text-gray-100">{rfmData.champions.count}</p>
              <div className="mt-2 space-y-1">
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('Avg Spend')}: <span className="font-medium text-gray-700 dark:text-gray-200">{formatCurrency(rfmData.champions.avgSpend)}</span></p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('Total Revenue')}: <span className="font-medium text-green-600">{formatCurrency(rfmData.champions.totalRevenue)}</span></p>
              </div>
              <div className="mt-3 h-1 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                <div className="h-full bg-green-500 rounded-full" style={{ width: `${Math.min((rfmData.champions.count / rfmData.totalCustomers) * 100, 100)}%` }} />
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">{((rfmData.champions.count / rfmData.totalCustomers) * 100).toFixed(1)}% {t('of customers')}</p>
            </div>

            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 bg-red-50 dark:bg-red-900/30 rounded-lg flex items-center justify-center">
                  <AlertTriangle size={20} className="text-red-600" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('At Risk')}</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('No purchase in 6+ months')}</p>
                </div>
              </div>
              <p className="text-3xl font-bold text-gray-800 dark:text-gray-100">{rfmData.atRisk.count}</p>
              <div className="mt-2 space-y-1">
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('Avg Spend')}: <span className="font-medium text-gray-700 dark:text-gray-200">{formatCurrency(rfmData.atRisk.avgSpend)}</span></p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('Revenue at Risk')}: <span className="font-medium text-red-600">{formatCurrency(rfmData.atRisk.totalRevenue)}</span></p>
              </div>
              <div className="mt-3 h-1 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                <div className="h-full bg-red-500 rounded-full" style={{ width: `${Math.min((rfmData.atRisk.count / rfmData.totalCustomers) * 100, 100)}%` }} />
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">{((rfmData.atRisk.count / rfmData.totalCustomers) * 100).toFixed(1)}% {t('of customers')}</p>
            </div>

            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 bg-blue-50 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
                  <TrendingUp size={20} className="text-blue-600" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('New Blood')}</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('First-time buyers (last 30 days)')}</p>
                </div>
              </div>
              <p className="text-3xl font-bold text-gray-800 dark:text-gray-100">{rfmData.newBlood.count}</p>
              <div className="mt-2 space-y-1">
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('Avg First Purchase')}: <span className="font-medium text-gray-700 dark:text-gray-200">{formatCurrency(rfmData.newBlood.avgSpend)}</span></p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('Conversion Window')}: <span className="font-medium text-blue-600">{t('Active')}</span></p>
              </div>
              <div className="mt-3 h-1 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                <div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.min((rfmData.newBlood.count / rfmData.totalCustomers) * 100, 100)}%` }} />
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">{((rfmData.newBlood.count / rfmData.totalCustomers) * 100).toFixed(1)}% {t('of customers')}</p>
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Target size={18} className="text-orange-600" />
                <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('Repeat Purchase Rate')}</h3>
              </div>
              <span className="text-2xl font-bold text-orange-600">{rfmData.repeatRate.toFixed(1)}%</span>
            </div>
            <div className="h-3 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
              <div className="h-full bg-gradient-to-r from-orange-400 to-orange-600 rounded-full transition-all duration-1000" style={{ width: `${Math.min(rfmData.repeatRate, 100)}%` }} />
            </div>
            <div className="flex justify-between mt-2">
              <p className="text-xs text-gray-500 dark:text-gray-400">{rfmData.repeatCustomers.toLocaleString()} {t('repeat customers')}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{rfmData.totalCustomers.toLocaleString()} {t('total')}</p>
            </div>
          </div>

          {rfmEvolution.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-1 flex items-center gap-2">
                  <TrendingUp size={16} className="text-green-600" />
                  {t('Segment Evolution')}
                </h3>
                <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-4">{t('Champions, At Risk & New Blood over time')}</p>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={rfmEvolution} margin={{ top: 5, right: 20, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 9 }} interval={Math.max(Math.floor(rfmEvolution.length / 10), 1)} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)', fontSize: '12px' }} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Line type="monotone" dataKey="Champions" stroke="#10b981" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="At Risk" stroke="#ef4444" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="New Blood" stroke="#3b82f6" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-1 flex items-center gap-2">
                  <Target size={16} className="text-orange-600" />
                  {t('Repeat Purchase Rate Evolution')}
                </h3>
                <p className="text-[10px] text-gray-500 dark:text-gray-400 mb-4">{t('% of customers with 2+ orders over time')}</p>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={rfmEvolution} margin={{ top: 5, right: 20, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 9 }} interval={Math.max(Math.floor(rfmEvolution.length / 10), 1)} />
                      <YAxis tick={{ fontSize: 10 }} domain={[0, 'auto']} tickFormatter={(v: number) => `${v}%`} />
                      <Tooltip contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)', fontSize: '12px' }} formatter={(v: number) => `${v}%`} />
                      <Line type="monotone" dataKey="RepeatRate" name={t('Repeat Rate')} stroke="#f97316" strokeWidth={2.5} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {gatewayData.entryProducts.length > 0 && (
            <>
              <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 flex items-center gap-2">
                <Package size={20} className="text-orange-600" />
                {t('Gateway & Bundle Analysis')}
              </h2>

              <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
                <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-4 flex items-center gap-2">
                  <BarChart3 size={16} className="text-orange-600" />
                  {t('Top Entry Products')}
                  <span className="text-xs font-normal text-gray-500 dark:text-gray-400 ml-1">{t('Most common first purchase')}</span>
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={gatewayData.entryProducts} layout="vertical" margin={{ left: 10, right: 20, top: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 12 }} />
                      <YAxis type="category" dataKey="title" width={180} tick={{ fontSize: 11 }} tickFormatter={(v: string) => v.length > 28 ? v.slice(0, 25) + '...' : v} />
                      <Tooltip contentStyle={{ borderRadius: '12px', border: '1px solid #e5e7eb', fontSize: '12px' }} formatter={(value: number) => [`${value} customers`, 'Entry Count']} />
                      <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={28}>
                        {gatewayData.entryProducts.map((_, idx) => (
                          <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {gatewayData.bundles.length > 0 && (
                <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
                  <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-4 flex items-center gap-2">
                    <Layers size={16} className="text-orange-600" />
                    {t('Frequently Bought Together')}
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 dark:border-gray-700">
                          <th className="text-left py-2 px-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">#</th>
                          <th className="text-left py-2 px-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('Product 1')}</th>
                          <th className="text-left py-2 px-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('Product 2')}</th>
                          <th className="text-right py-2 px-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('Co-Purchases')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gatewayData.bundles.map((bundle, idx) => (
                          <tr key={idx} className="border-b border-gray-50 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                            <td className="py-2.5 px-3 text-gray-400 dark:text-gray-500 font-medium">{idx + 1}</td>
                            <td className="py-2.5 px-3 text-gray-800 dark:text-gray-100 font-medium"><span className="line-clamp-1">{bundle.product1}</span></td>
                            <td className="py-2.5 px-3 text-gray-800 dark:text-gray-100 font-medium"><span className="line-clamp-1">{bundle.product2}</span></td>
                            <td className="py-2.5 px-3 text-right">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-orange-50 dark:bg-orange-900/30 text-orange-700 text-xs font-medium">{bundle.count}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}

          {cohortData.cohorts.length > 0 && (
            <>
              <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 flex items-center gap-2">
                <BarChart3 size={20} className="text-orange-600" />
                {t('Cohort Retention Heatmap')}
              </h2>

              <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">{t('Percentage of customers who returned in subsequent months after their first purchase')}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr>
                        <th className="text-left py-2 px-2 text-gray-500 dark:text-gray-400 font-medium sticky left-0 bg-white dark:bg-gray-900 min-w-[80px]">{t('Cohort')}</th>
                        <th className="text-center py-2 px-1 text-gray-500 dark:text-gray-400 font-medium min-w-[44px]">{t('Size')}</th>
                        {cohortData.months.map((m: string) => (
                          <th key={m} className="text-center py-2 px-1 text-gray-500 dark:text-gray-400 font-medium min-w-[44px]">{m}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {cohortData.cohorts.map((cohort: any) => (
                        <tr key={cohort.cohortMonth} className="border-t border-gray-50">
                          <td className="py-1.5 px-2 font-medium text-gray-700 dark:text-gray-200 sticky left-0 bg-white dark:bg-gray-900 whitespace-nowrap">{cohort.label}</td>
                          <td className="py-1.5 px-1 text-center text-gray-600 dark:text-gray-400 font-medium">{cohort.total}</td>
                          {cohortData.months.map((_: string, idx: number) => {
                            const ret = cohort.retention[idx];
                            if (!ret) return <td key={idx} className="py-1.5 px-1"><div className="w-10 h-8 rounded bg-gray-50 dark:bg-gray-800 mx-auto" /></td>;
                            return (
                              <td key={idx} className="py-1.5 px-1">
                                <div
                                  className={`w-10 h-8 rounded flex items-center justify-center text-[10px] font-medium mx-auto ${getHeatmapColor(ret.rate)}`}
                                  title={`${ret.count} of ${cohort.total} customers (${ret.rate.toFixed(1)}%)`}
                                >
                                  {ret.rate >= 1 ? `${Math.round(ret.rate)}%` : ret.rate > 0 ? '<1%' : '0%'}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center gap-2 mt-4 text-xs text-gray-500 dark:text-gray-400">
                  <span>{t('Low')}</span>
                  <div className="flex gap-0.5">
                    <div className="w-6 h-4 rounded bg-gray-100 dark:bg-gray-800" />
                    <div className="w-6 h-4 rounded bg-orange-100 dark:bg-orange-900/20" />
                    <div className="w-6 h-4 rounded bg-orange-200" />
                    <div className="w-6 h-4 rounded bg-orange-300" />
                    <div className="w-6 h-4 rounded bg-orange-400" />
                    <div className="w-6 h-4 rounded bg-orange-500" />
                    <div className="w-6 h-4 rounded bg-orange-600" />
                  </div>
                  <span>{t('High')}</span>
                </div>
              </div>
            </>
          )}
        </div>
  );
};
