import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useCorpVerticals } from '../hooks/useCorpVerticals';
import { HISTORICAL_TARGET_MERCH } from '../constants';
import { closedCutoffFrom, compareWithBooks, corpVertical, periodOf, formatCutoffMonth, isSeason2627, openMonthName, withinClosed } from '../utils/corpVerticals';
import { useLanguage } from '../contexts/LanguageContext';
import { ShoppingBag, Package, Users, TrendingUp, DollarSign, BarChart3, RefreshCw, AlertCircle, ChevronDown, ChevronUp, Calendar, Tag, Layers, Search, Target, X, CreditCard, Eye, ToggleLeft, ToggleRight, ArrowUp, ArrowDown, Heart, Sparkles, AlertTriangle, Gift } from 'lucide-react';

type SortDirection = 'asc' | 'desc' | null;
type SortConfig<T extends string> = { key: T; direction: SortDirection };
import { GameDayData } from '../types';
import { processGameDayData } from '../utils/dataProcessor';
import { getMerchSeason, isMerchSale, isMerchGiveaway, merchLineNetRevenue } from '../types/merchandising';
import type { MerchOrder, MerchProduct, MerchCustomer, MerchandisingData, MerchFamily } from '../types/merchandising';
import { formatMerchDate } from '../utils/merchandisingDate';
import { XShopDataStatus } from './XShopDataStatus';
import { readMerchandisingResponse } from '../utils/merchandisingResponse';
import { buildMerchCustomers, merchCustomerKey, normalizeMerchEmail } from '../utils/merchandisingCustomers';
import { MERCH_FAMILIES, buildMerchFamilyRevenue, productFamily, scopeMerchOrders } from '../utils/merchandisingFamilies';
import { COUNTED_ELSEWHERE, compileProductMap, netByTreatment, scopeOrdersToTreatment, shippingByMonth, treatmentOf } from '../utils/xshopTreatments';
import type { XShopProductMap } from '../utils/xshopTreatments';
import { buildGameDayMerchTable, filterMerchGameDayView, homeGamesBySeason, MERCH_GAMEDAY_VIEWS } from '../utils/merchandisingGameDay';
import type { MerchGameDayView } from '../utils/merchandisingGameDay';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend, LineChart, Line } from 'recharts';

const COLORS = ['#dc2626', '#ea580c', '#d97706', '#ca8a04', '#65a30d', '#16a34a', '#0d9488', '#0891b2', '#0284c7', '#2563eb', '#7c3aed', '#c026d3'];


const formatCurrency = (value: number) => {
  const formatted = new Intl.NumberFormat('de-DE', { 
    minimumFractionDigits: 2, 
    maximumFractionDigits: 2 
  }).format(value);
  return `${formatted} €`;
};
/** Short euro amount for the goal banner: €28.1K (thousands, one decimal); below €1,000 the normal format. */
const compactEuro = (value: number) => (Math.abs(value) >= 1000
  ? `€${(value / 1000).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}K`
  : formatCurrency(value));

const getSeasonFromDate = getMerchSeason;

const getPaymentMethod = (order: MerchOrder): string => {
  return order.paymentMethod || 'Unknown';
};

export const MerchandisingView: React.FC<{
  onSnapshotChange?: (snapshot: MerchandisingData | null, error: string | null) => void;
}> = ({ onSnapshotChange }) => {
  const { t, language } = useLanguage();
  const dateLocale = language === 'it' ? 'it-IT' : 'en-GB';
  const formatDate = useCallback((dateStr: string) => formatMerchDate(dateStr, language), [language]);
  const [rawData, setData] = useState<MerchandisingData | null>(null);
  const [gameDayData, setGameDayData] = useState<GameDayData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { onSnapshotChange?.(rawData, error); }, [rawData, error, onSnapshotChange]);
  const [activeTab, setActiveTab] = useState<'overview' | 'products' | 'orders' | 'customers' | 'inventory' | 'giveaways' | 'community'>('overview');
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null);
  
  const [selectedSeason, setSelectedSeason] = useState<string>('26/27');
  // Luis's product split from BigQuery: in 2026/27 only `merchandise` products count as Merchandising.
  const [productMap, setProductMap] = useState<XShopProductMap | null>(null);
  const [productMapError, setProductMapError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/merch/product-map').then(async response => {
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !Array.isArray(result.rules)) throw new Error('mapping');
      if (!cancelled) { setProductMap(compileProductMap(result.rules)); setProductMapError(false); }
    }).catch(() => { if (!cancelled) setProductMapError(true); });
    return () => { cancelled = true; };
  }, []);
  const mappedSeason = isSeason2627(selectedSeason);
  // 2026/27 analytics see merchandise products only; earlier seasons stay as they were.
  const data = useMemo<MerchandisingData | null>(() => {
    if (!rawData || !mappedSeason || !productMap) return rawData;
    const inSeason = (order: MerchOrder) => isSeason2627(getMerchSeason(order.processedAt));
    return {
      ...rawData,
      orders: [...rawData.orders.filter(order => !inSeason(order)),
        ...scopeOrdersToTreatment(rawData.orders.filter(inSeason), productMap, 'merchandise')],
      products: rawData.products.filter(product => treatmentOf(product.title, productMap) === 'merchandise'),
    };
  }, [rawData, mappedSeason, productMap]);
  const mappingUnavailable = mappedSeason && !productMap;
  // "Sold on XShop, counted elsewhere": 2026/27 sales of non-merchandise products (never in Merchandising).
  const countedElsewhere = useMemo(() => {
    if (!rawData || !productMap || !mappedSeason) return null;
    const totals = netByTreatment(rawData.orders.filter(order => isMerchSale(order) && isSeason2627(getMerchSeason(order.processedAt))), productMap);
    return COUNTED_ELSEWHERE.map(row => ({ ...row, net: totals.get(row.treatment)?.net ?? 0, units: totals.get(row.treatment)?.units ?? 0 }));
  }, [rawData, productMap, mappedSeason]);
  const [selectedFamily, setSelectedFamily] = useState<MerchFamily | 'all'>('all');
  const selectFamily = (family: MerchFamily) => {
    setSelectedFamily(current => current === family ? 'all' : family);
    setTopProductCategoryFilter('all');
    setSelectedCategory(null);
    setSelectedProductId(null);
    setSelectedCustomerId(null);
    setSelectedOrderId(null);
    setProductsLimit(50);
    setOrdersLimit(50);
    setCustomersLimit(50);
  };
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const selectedMonthLabel = selectedMonth
    ? new Date(selectedMonth).toLocaleDateString(dateLocale, { month: 'short', year: 'numeric' }) : null;
  const [excludeGameDayMerchSetting, setExcludeGameDayMerch] = useState(true);
  // 2026/27: arena merchandise is booked in GameDay (as in the management books), so the goal
  // comparison always leaves it out — no double counting. The old toggle is replaced by a
  // view-only game-day filter on the analytics (never on the goal banner or the home card).
  const arenaInGameDay = isSeason2627(selectedSeason);
  const excludeGameDayMerch = excludeGameDayMerchSetting || arenaInGameDay;
  const [gameDayViewSetting, setGameDayView] = useState<MerchGameDayView>('all');
  const gameDayView: MerchGameDayView = arenaInGameDay ? gameDayViewSetting : 'all';
  const [excludeVB, setExcludeVB] = useState(false);
  // Goal banner details: closed by default, kept as left when the game-day view changes.
  const [bannerDetailsOpen, setBannerDetailsOpen] = useState(false);
  
  const [topProductCategoryFilter, setTopProductCategoryFilter] = useState<string>('all');
  const [productSearch, setProductSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  
  const [productsLimit, setProductsLimit] = useState(50);
  const [ordersLimit, setOrdersLimit] = useState(50);
  const [customersLimit, setCustomersLimit] = useState(50);

  // Sorting state for tables
  const [productSort, setProductSort] = useState<SortConfig<'title' | 'productType' | 'price' | 'inventory' | 'status'>>({ key: 'title', direction: null });
  const [orderSort, setOrderSort] = useState<SortConfig<'orderNumber' | 'processedAt' | 'customerName' | 'itemCount' | 'totalPrice' | 'paymentMethod' | 'fulfillmentStatus' | 'clientType'>>({ key: 'processedAt', direction: 'desc' });
  const [customerSort, setCustomerSort] = useState<SortConfig<'name' | 'email' | 'ordersCount' | 'totalSpent' | 'createdAt'>>({ key: 'totalSpent', direction: 'desc' });

  const handleSort = <T extends string>(currentSort: SortConfig<T>, key: T, setSort: React.Dispatch<React.SetStateAction<SortConfig<T>>>) => {
    if (currentSort.key === key) {
      const nextDir = currentSort.direction === 'asc' ? 'desc' : currentSort.direction === 'desc' ? null : 'asc';
      setSort({ key, direction: nextDir });
    } else {
      setSort({ key, direction: 'asc' });
    }
  };

  const SortableHeader = ({ label, sortKey, currentSort, onSort, align = 'left' }: { label: string; sortKey: string; currentSort: { key: string; direction: SortDirection }; onSort: () => void; align?: 'left' | 'right' | 'center' }) => (
    <th 
      className={`text-${align} px-4 py-3 font-semibold text-gray-700 dark:text-gray-200 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 select-none`}
      onClick={onSort}
    >
      <div className={`flex items-center gap-1 ${align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : ''}`}>
        {label}
        {currentSort.key === sortKey && currentSort.direction && (
          currentSort.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />
        )}
      </div>
    </th>
  );

  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const loadingRef = React.useRef(false);

  const loadData = async (refresh = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    if (!data) setIsLoading(true);
    setError(null);
    if (refresh) setData(current => current ? {
      ...current,
      snapshotStatus: {
        stale: false, restored: false, persistenceError: null, ...current.snapshotStatus,
        refreshing: true, refreshError: null, refreshErrorCode: null,
      },
    } : current);
    try {
      const merchResponse = await fetch(`/api/merch/data${refresh ? '?refresh=true' : data?.snapshotStatus?.refreshing ? '?wait=true' : ''}`);
      const merchResult = await readMerchandisingResponse(merchResponse);
      setData(merchResult);
    } catch (err: any) {
      setError(err.message);
      setData(current => current?.snapshotStatus ? {
        ...current, snapshotStatus: { ...current.snapshotStatus, refreshing: false },
      } : current);
    } finally {
      loadingRef.current = false;
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // GameDay may be slow; it must not delay displaying the saved XShop snapshot.
    let cancelled = false;
    fetch('/api/gameday/bigquery').then(async response => {
      if (!response.ok) return;
      const result = await response.json();
      if (!cancelled && result.success && result.csvContent) {
        setGameDayData(processGameDayData(result.csvContent));
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => { void loadData(); }, data?.snapshotStatus?.refreshing ? 5000 : 60000);
    return () => window.clearInterval(timer);
  }, [data?.snapshotStatus?.refreshing, !!data]);

  useEffect(() => {
    const handleMerchRefresh = () => loadData(true);
    window.addEventListener('merchandising-refresh', handleMerchRefresh);
    return () => window.removeEventListener('merchandising-refresh', handleMerchRefresh);
  }, [!!data]);

  const availableSeasons = useMemo(() => {
    if (!data) return ['26/27'];
    const seasons = new Set<string>(['26/27']);
    data.orders.forEach(order => {
      seasons.add(getSeasonFromDate(order.processedAt));
    });
    return Array.from(seasons).sort().reverse();
  }, [data]);

  // Season, month and VB filters only: the goal banner reads these, never the game-day view.
  const scopeOrders = useMemo(() => {
    if (!data) return [];
    let orders = data.orders.filter(order => getSeasonFromDate(order.processedAt) === selectedSeason);
    
    if (selectedMonth) {
      orders = orders.filter(order => {
        const d = new Date(order.processedAt);
        const monthKey = d.toLocaleDateString('en-US', { year: 'numeric', month: 'short' });
        return monthKey === selectedMonth;
      });
    }

    if (excludeVB) {
      orders = orders.filter(order => !order.customerName.toLowerCase().includes('varese basketball'));
    }
    
    return orders;
  }, [data, selectedSeason, selectedMonth, excludeVB]);
  const homeGames = useMemo(() => homeGamesBySeason(gameDayData, selectedSeason), [gameDayData, selectedSeason]);
  const baseFilteredOrders = useMemo(() => filterMerchGameDayView(scopeOrders, gameDayView, homeGames),
    [scopeOrders, gameDayView, homeGames]);
  const goalScopeOrders = useMemo(() => scopeMerchOrders(scopeOrders, data?.products || [], selectedFamily),
    [scopeOrders, data, selectedFamily]);
  const filteredOrders = useMemo(() => scopeMerchOrders(baseFilteredOrders, data?.products || [], selectedFamily),
    [baseFilteredOrders, data, selectedFamily]);
  const scopedProducts = useMemo(() => (data?.products || [])
    .filter(product => selectedFamily === 'all' || productFamily(product) === selectedFamily), [data, selectedFamily]);
  const unifiedCustomers = useMemo(() => data ? buildMerchCustomers(data.customers, data.orders) : [], [data]);
  const scopedCustomers = useMemo(() => {
    if (!data) return [];
    if (selectedFamily === 'all' && gameDayView === 'all') return unifiedCustomers;
    return unifiedCustomers.flatMap(customer => {
      const orders = filteredOrders.filter(order => isMerchSale(order) && merchCustomerKey(order) === customer.id);
      return orders.length ? [{ ...customer, ordersCount: orders.length,
        totalSpent: orders.reduce((sum, order) => sum + order.totalPrice - order.totalTax, 0) }] : [];
    });
  }, [data, unifiedCustomers, filteredOrders, selectedFamily, gameDayView]);

  const gameDayMerchByMonth = useMemo(() => {
    const merchByMonth: Record<string, number> = {};
    const normalizedSeason = selectedSeason.replace('/', '-');
    
    gameDayData
      .filter(gd => gd.season === normalizedSeason)
      .forEach(gd => {
        const dateParts = gd.date.split('/');
        if (dateParts.length === 3) {
          const day = parseInt(dateParts[0]);
          const month = parseInt(dateParts[1]) - 1;
          const year = parseInt(dateParts[2]) + (dateParts[2].length === 2 ? 2000 : 0);
          const d = new Date(year, month, day);
          const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          merchByMonth[monthKey] = (merchByMonth[monthKey] || 0) + (gd.merchRevenue || 0);
        }
      });
    
    return merchByMonth;
  }, [gameDayData, selectedSeason]);

  const totalGameDayMerch = useMemo(() => {
    return Object.values(gameDayMerchByMonth).reduce((sum, val) => sum + val, 0);
  }, [gameDayMerchByMonth]);

  const vbSeasonRevenue = useMemo(() => {
    if (!data) return 0;
    const seasonOrders = data.orders.filter(order => getSeasonFromDate(order.processedAt) === selectedSeason);
    const vbOrders = seasonOrders.filter(o => o.customerName.toLowerCase().includes('varese basketball'));
    const vbGross = vbOrders.reduce((sum, o) => sum + o.totalPrice, 0);
    const vbTax = vbOrders.reduce((sum, o) => sum + (o.totalTax || 0), 0);
    return vbGross - vbTax;
  }, [data, selectedSeason]);

  const corpVerticals = useCorpVerticals();
  const booksSeason = isSeason2627(selectedSeason);
  const baseSeasonGoal = booksSeason ? corpVertical(corpVerticals, 'Merchandising')?.goal_full_year ?? null : HISTORICAL_TARGET_MERCH;
  const goalUnavailable = baseSeasonGoal === null;
  // 2026/27: the goal and the actual cover the same closed months (books cut-off).
  const cutoff = booksSeason ? closedCutoffFrom(corpVerticals) : null;
  const merchBooks = booksSeason ? corpVertical(corpVerticals, 'Merchandising') : null;
  const closedShipping = (orders: MerchOrder[]) => !cutoff ? 0 : Object.entries(shippingByMonth(
    orders.filter(order => isMerchSale(order) && isSeason2627(getMerchSeason(order.processedAt))), periodOf)).filter(([period]) => cutoff.periods.includes(period)).reduce((sum, [, value]) => sum + value, 0);
  const closedMerch = useMemo(() => {
    if (!cutoff) return null;
    const sales = goalScopeOrders.filter(order => isMerchSale(order) && withinClosed(order.processedAt, cutoff));
    const net = sales.reduce((sum, o) => sum + o.totalPrice - (o.totalTax || 0), 0);
    // Arena merchandise as booked (books), so XShop merchandise − arena compares like for like.
    const arena = corpVerticals.status === 'ok' ? corpVerticals.data.arenaMerchandise?.earned_to_date ?? null : null;
    const gameDayClosed = arena ?? cutoff.periods.reduce((sum, period) => sum + (gameDayMerchByMonth[period.slice(0, 7)] || 0), 0);
    const deduction = excludeGameDayMerch && selectedFamily === 'all' ? gameDayClosed : 0;
    // Shipping charged to customers is Merchandising revenue in the books (its own ledger row).
    const shipping = Math.round(closedShipping(rawData?.orders || []) * 100) / 100;
    const forBooks = arena !== null && productMap ? Math.round((net + shipping - arena) * 100) / 100 : null;
    return { revenue: Math.max(0, net - deduction), forBooks, shipping };
  }, [cutoff, goalScopeOrders, gameDayMerchByMonth, excludeGameDayMerch, selectedFamily, corpVerticals, productMap, rawData]);
  // Live figure for the goal banner (includes the open month), independent of the game-day view.
  const bannerLive = useMemo(() => {
    const net = goalScopeOrders.filter(isMerchSale).reduce((sum, o) => sum + o.totalPrice - (o.totalTax || 0), 0);
    return Math.max(0, net - (excludeGameDayMerch && selectedFamily === 'all' ? totalGameDayMerch : 0));
  }, [goalScopeOrders, excludeGameDayMerch, selectedFamily, totalGameDayMerch]);
  // Earlier seasons only: the aggregate GameDay-sheet deduction from the analytics (2026/27 filters real orders instead).
  const aggregateGameDayDeduction = excludeGameDayMerch && selectedFamily === 'all' && !arenaInGameDay;

  const adjustedSeasonGoal = useMemo(() => {
    if (baseSeasonGoal === null) return 0;
    let goal = baseSeasonGoal;
    if (!excludeGameDayMerch) goal += totalGameDayMerch;
    if (excludeVB) goal -= vbSeasonRevenue;
    return Math.max(0, goal);
  }, [baseSeasonGoal, excludeGameDayMerch, excludeVB, totalGameDayMerch, vbSeasonRevenue]);

  const stats = useMemo(() => {
    if (!data) return null;
    
    const salesOrders = filteredOrders.filter(isMerchSale);
    const giveawayOrders = filteredOrders.filter(isMerchGiveaway);
    const parseTag = (tags: string, prefix: string): string | null => {
      if (!tags) return null;
      const regex = new RegExp(prefix + ':\\s*([^,]+)', 'i');
      const match = tags.match(regex);
      return match ? match[1].trim() : null;
    };
    const giveawayByClient: Record<string, { recipient: string; items: { title: string; quantity: number; cost: number; date: string; orderId: string; orderNumber: string; authorizedBy: string | null; detail: string | null }[]; totalCost: number; totalItems: number; authorizedBy: string | null; detail: string | null }> = {};
    giveawayOrders.forEach(order => {
      const recipient = order.customerName.startsWith('PV') ? order.customerName.slice(2).trim() : (order.customerName || 'N/A');
      // XShop: staff order notes ("AUT …", "MOT …"/"DET …"); Shopify history: order tags.
      const authorizedBy = order.giveawayAuthorizedBy || parseTag(order.tags || '', 'AUT');
      const detail = order.giveawayReason || parseTag(order.tags || '', 'DET');
      if (!giveawayByClient[recipient]) {
        giveawayByClient[recipient] = { recipient, items: [], totalCost: 0, totalItems: 0, authorizedBy: null, detail: null };
      }
      if (authorizedBy && !giveawayByClient[recipient].authorizedBy) giveawayByClient[recipient].authorizedBy = authorizedBy;
      if (detail && !giveawayByClient[recipient].detail) giveawayByClient[recipient].detail = detail;
      order.lineItems.forEach(item => {
        const product = data.products.find(p => p.id === item.productId);
        const unitCost = product?.variants?.[0]?.price || item.price || 0;
        const cost = unitCost * item.quantity;
        giveawayByClient[recipient].items.push({
          title: item.title,
          quantity: item.quantity,
          cost,
          date: order.processedAt,
          orderId: order.id,
          orderNumber: order.orderNumber,
          authorizedBy,
          detail
        });
        giveawayByClient[recipient].totalCost += cost;
        giveawayByClient[recipient].totalItems += item.quantity;
      });
    });
    const giveawayClients = Object.values(giveawayByClient).sort((a, b) => b.totalCost - a.totalCost);
    const grossRevenueWithTax = salesOrders.reduce((sum, o) => sum + o.totalPrice, 0);
    const totalIVA = salesOrders.reduce((sum, o) => sum + (o.totalTax || 0), 0);
    const grossRevenue = grossRevenueWithTax - totalIVA;
    const gameDayDeduction = aggregateGameDayDeduction ? totalGameDayMerch : 0;
    const totalRevenue = Math.max(0, grossRevenue - gameDayDeduction);
    const totalOrders = salesOrders.length;
    const avgOrderValue = totalOrders > 0 ? grossRevenue / totalOrders : 0;
    const totalCustomers = scopedCustomers.length;
    const realisticRevenue = selectedFamily === 'all' ? Math.max(0, grossRevenue - totalGameDayMerch) : grossRevenue;
    const goalProgress = adjustedSeasonGoal > 0 ? (totalRevenue / adjustedSeasonGoal) * 100 : 0;
    const totalProducts = scopedProducts.length;
    const totalInventory = scopedProducts.filter(p => productFamily(p) !== 'Experiences & Services').reduce((sum, p) => sum + p.totalInventory, 0);
    
    const productSales: Record<string, { title: string; revenue: number; quantity: number; type: string }> = {};
    filteredOrders.forEach(order => {
      order.lineItems.forEach(item => {
        if (!productSales[item.productId]) {
          const product = data.products.find(p => p.id === item.productId);
          productSales[item.productId] = { title: item.title, revenue: 0, quantity: 0, type: productFamily(product) };
        }
        productSales[item.productId].revenue += merchLineNetRevenue(order, item);
        productSales[item.productId].quantity += item.quantity;
      });
    });
    
    const topProducts = Object.entries(productSales)
      .map(([id, stats]) => ({ id, ...stats }))
      .filter(p => !p.title.toLowerCase().startsWith('robur') && !p.title.toLowerCase().startsWith('vb') && p.title.toLowerCase() !== 'vendita di prova')
      .sort((a, b) => b.revenue - a.revenue);
    
    const familyRevenue = buildMerchFamilyRevenue(baseFilteredOrders, data.products);
    const categoryData = familyRevenue.categories;
    
    const getOrderDate = (order: MerchOrder) => new Date(order.processedAt);
    
    const monthlyRevenue: Record<string, number> = {};
    const allSeasonOrders = scopeMerchOrders(filterMerchGameDayView(data.orders.filter(order => getSeasonFromDate(order.processedAt) === selectedSeason
      && (!excludeVB || !order.customerName.toLowerCase().includes('varese basketball'))), gameDayView, homeGames), data.products, selectedFamily);
    allSeasonOrders.forEach(order => {
      const d = getOrderDate(order);
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const orderNetRevenue = order.totalPrice - (order.totalTax || 0);
      monthlyRevenue[monthKey] = (monthlyRevenue[monthKey] || 0) + orderNetRevenue;
    });
    
    const topCustomers = buildMerchCustomers([], filteredOrders.filter(isMerchSale))
      .map(customer => ({ ...customer, spent: customer.totalSpent, orders: customer.ordersCount }))
      .sort((a, b) => b.spent - a.spent)
      .slice(0, 10);
    
    const allMonths: { month: string; revenue: number; gameDayMerch: number; onlineRevenue: number; monthKey: string }[] = [];
    if (allSeasonOrders.length > 0) {
      const orderDates = allSeasonOrders.map(o => getOrderDate(o));
      const earliest = new Date(Math.min(...orderDates.map(d => d.getTime())));
      const now = new Date();
      
      const startDate = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
      const endDate = new Date(now.getFullYear(), now.getMonth(), 1);
      
      let current = new Date(startDate);
      while (current <= endDate) {
        const monthKey = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}`;
        const displayMonth = current.toLocaleDateString(dateLocale, { year: 'numeric', month: 'short' });
        const totalMonthRevenue = monthlyRevenue[monthKey] || 0;
        const gameDayMerch = selectedFamily === 'all' ? gameDayMerchByMonth[monthKey] || 0 : 0;
        const onlineRevenue = aggregateGameDayDeduction ? Math.max(0, totalMonthRevenue - gameDayMerch) : totalMonthRevenue;
        allMonths.push({ 
          month: displayMonth, 
          revenue: totalMonthRevenue,
          gameDayMerch: gameDayMerch,
          onlineRevenue: onlineRevenue,
          monthKey: current.toLocaleDateString('en-US', { year: 'numeric', month: 'short' })
        });
        current.setMonth(current.getMonth() + 1);
      }
    }
    
    return {
      totalRevenue,
      grossRevenue,
      realisticRevenue,
      gameDayDeduction,
      totalOrders,
      totalCustomers,
      avgOrderValue,
      totalProducts,
      totalInventory,
      topProducts,
      categoryData,
      familyRevenue,
      monthlyData: allMonths,
      topCustomers,
      goalProgress,
      giveawayClients,
      gameDayTable: gameDayView === 'gameday' ? buildGameDayMerchTable(filteredOrders, homeGames, data.products) : [],
    };
  }, [data, filteredOrders, baseFilteredOrders, scopedProducts, scopedCustomers, selectedFamily, excludeVB, selectedSeason, aggregateGameDayDeduction, totalGameDayMerch, gameDayMerchByMonth, adjustedSeasonGoal, dateLocale, gameDayView, homeGames]);

  // 2026/27 banner: the big figure is the books' earned (same as the home card); XShop is an info line.
  // GOAL BANNER INPUTS — 2026/27 books: each game-day view is measured against its own goal
  // (checked by check-merch-gameday-view). Store = Merchandising vertical; arena = GameDay component
  // 'Arena merchandise'; whole store = store + arena, so nothing is counted twice.
  const booksMerchFigure = closedMerch && merchBooks && !excludeVB ? merchBooks.earned_to_date : null;
  const arenaBooks = corpVerticals.status === 'ok' ? corpVerticals.data.arenaMerchandise : null;
  const bannerBooks = useMemo(() => {
    if (booksMerchFigure === null || !merchBooks) return null;
    const store = { goal: merchBooks.goal_full_year, goalToDate: merchBooks.goal_to_date, earned: merchBooks.earned_to_date };
    if (gameDayView === 'outside') return store;
    if (!arenaBooks) return 'unavailable' as const;
    const arena = { goal: arenaBooks.goal_full_year, goalToDate: arenaBooks.goal_to_date, earned: arenaBooks.earned_to_date };
    if (gameDayView === 'gameday') return arena;
    const add = (a: number, b: number) => (Math.round(a * 100) + Math.round(b * 100)) / 100;
    return { goal: add(store.goal, arena.goal), goalToDate: add(store.goalToDate, arena.goalToDate), earned: add(store.earned, arena.earned) };
  }, [booksMerchFigure, merchBooks, arenaBooks, gameDayView]);
  const bannerBooksView = bannerBooks && bannerBooks !== 'unavailable' ? bannerBooks : null;
  const bannerGoal = bannerBooks === 'unavailable' ? 0 : bannerBooksView ? bannerBooksView.goal : adjustedSeasonGoal;
  const bannerGoalUnavailable = goalUnavailable || bannerBooks === 'unavailable';
  // Live figure (includes the open month) for the same view: store, arena (GameDay sheet) or both.
  const bannerLiveView = !bannerBooksView ? bannerLive : gameDayView === 'gameday' ? totalGameDayMerch
    : gameDayView === 'all' ? bannerLive + totalGameDayMerch : bannerLive;
  const bannerRevenue = bannerBooksView ? bannerBooksView.earned : (closedMerch ? closedMerch.revenue : bannerLive);
  const bannerProgress = bannerGoal > 0 ? bannerRevenue / bannerGoal * 100 : 0;
  // Pace mark: goal to date (books cut-off) of the selected view; green at or beyond it, red behind.
  const bannerPace = bannerBooksView && bannerBooksView.goal > 0 && bannerBooksView.goalToDate > 0 ? {
    goalToDate: bannerBooksView.goalToDate,
    position: Math.min(100, bannerBooksView.goalToDate / bannerBooksView.goal * 100),
    diff: bannerBooksView.earned - bannerBooksView.goalToDate,
    ahead: bannerBooksView.earned >= bannerBooksView.goalToDate,
    percent: Math.round(bannerBooksView.earned / bannerBooksView.goalToDate * 100),
  } : null;
  // END GOAL BANNER INPUTS

  const filteredProducts = useMemo(() => {
    if (!data) return [];
    let result = scopedProducts;
    if (productSearch.trim()) {
      const searchLower = productSearch.toLowerCase();
      result = result.filter(p => 
        p.title.toLowerCase().includes(searchLower) ||
        p.productType?.toLowerCase().includes(searchLower) ||
        p.variants.some(v => v.sku?.toLowerCase().includes(searchLower))
      );
    }
    // Apply sorting
    if (productSort.direction) {
      result = [...result].sort((a, b) => {
        let aVal: any, bVal: any;
        switch (productSort.key) {
          case 'title': aVal = a.title.toLowerCase(); bVal = b.title.toLowerCase(); break;
          case 'productType': aVal = (a.productType || '').toLowerCase(); bVal = (b.productType || '').toLowerCase(); break;
          case 'price': aVal = a.variants[0]?.price || 0; bVal = b.variants[0]?.price || 0; break;
          case 'inventory': aVal = a.variants.reduce((sum, v) => sum + (v.inventoryQuantity || 0), 0); bVal = b.variants.reduce((sum, v) => sum + (v.inventoryQuantity || 0), 0); break;
          case 'status': aVal = a.status; bVal = b.status; break;
          default: return 0;
        }
        if (aVal < bVal) return productSort.direction === 'asc' ? -1 : 1;
        if (aVal > bVal) return productSort.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return result;
  }, [data, scopedProducts, productSearch, productSort]);

  const allOrdersForCommunity = useMemo(() => {
    if (!data) return [];
    return scopeMerchOrders(data.orders, data.products, selectedFamily).filter(isMerchSale);
  }, [data, selectedFamily]);

  const customerClassification = useMemo(() => {
    if (!allOrdersForCommunity.length) return new Map<string, { segment: string; color: string; bg: string; orders: number; totalSpent: number }>();
    const now = new Date();
    const sixMonthsAgo = new Date(now); sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const thirtyDaysAgo = new Date(now); thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const cMap: Record<string, { orders: number; totalSpent: number; firstOrder: Date; lastOrder: Date }> = {};
    allOrdersForCommunity.forEach(order => {
      const email = normalizeMerchEmail(order.customerEmail);
      if (!email) return;
      const orderDate = new Date(order.processedAt);
      const netAmount = order.totalPrice - (order.totalTax || 0);
      if (!cMap[email]) {
        cMap[email] = { orders: 0, totalSpent: 0, firstOrder: orderDate, lastOrder: orderDate };
      }
      cMap[email].orders++;
      cMap[email].totalSpent += netAmount;
      if (orderDate < cMap[email].firstOrder) cMap[email].firstOrder = orderDate;
      if (orderDate > cMap[email].lastOrder) cMap[email].lastOrder = orderDate;
    });
    const result = new Map<string, { segment: string; color: string; bg: string; orders: number; totalSpent: number }>();
    for (const [email, c] of Object.entries(cMap)) {
      let segment: string, color: string, bg: string;
      if (c.orders >= 3 && c.totalSpent >= 100) {
        segment = 'Champion'; color = 'text-emerald-700 dark:text-emerald-400'; bg = 'bg-emerald-100 dark:bg-emerald-900/20';
      } else if (c.orders >= 2 && c.lastOrder >= sixMonthsAgo) {
        segment = 'Loyal'; color = 'text-blue-700 dark:text-blue-400'; bg = 'bg-blue-100 dark:bg-blue-900/20';
      } else if (c.orders >= 2 && c.lastOrder < sixMonthsAgo) {
        segment = 'At Risk'; color = 'text-red-700 dark:text-red-400'; bg = 'bg-red-100 dark:bg-red-900/20';
      } else if (c.orders === 1 && c.firstOrder >= thirtyDaysAgo) {
        segment = 'New Blood'; color = 'text-violet-700 dark:text-violet-400'; bg = 'bg-violet-100 dark:bg-violet-900/20';
      } else {
        segment = 'One-Timer'; color = 'text-gray-600 dark:text-gray-400'; bg = 'bg-gray-100 dark:bg-gray-800';
      }
      result.set(email, { segment, color, bg, orders: c.orders, totalSpent: c.totalSpent });
    }
    return result;
  }, [allOrdersForCommunity]);

  const searchedOrders = useMemo(() => {
    let result = filteredOrders.filter(o => o.totalPrice > 0);
    if (orderSearch.trim()) {
      const searchLower = orderSearch.toLowerCase().trim();
      const monthMap: Record<string, number> = {
        jan: 0, january: 0, gen: 0, gennaio: 0,
        feb: 1, february: 1, febbraio: 1,
        mar: 2, march: 2, marzo: 2,
        apr: 3, april: 3, aprile: 3,
        may: 4, maggio: 4, mag: 4,
        jun: 5, june: 5, giu: 5, giugno: 5,
        jul: 6, july: 6, lug: 6, luglio: 6,
        aug: 7, august: 7, ago: 7, agosto: 7,
        sep: 8, september: 8, set: 8, settembre: 8,
        oct: 9, october: 9, ott: 9, ottobre: 9,
        nov: 10, november: 10, novembre: 10,
        dec: 11, december: 11, dic: 11, dicembre: 11,
      };
      const words = searchLower.split(/[\s,/\-]+/).filter(w => w.length > 0);
      let dateMonth: number | null = null;
      let dateYear: number | null = null;
      let dateDay: number | null = null;
      const textParts: string[] = [];
      words.forEach(w => {
        if (monthMap[w] !== undefined) { dateMonth = monthMap[w]; }
        else if (/^\d{4}$/.test(w)) { dateYear = parseInt(w); }
        else if (/^\d{1,2}$/.test(w) && parseInt(w) >= 1 && parseInt(w) <= 31) { dateDay = parseInt(w); }
        else { textParts.push(w); }
      });
      const hasDateFilter = dateMonth !== null || dateYear !== null;
      if (hasDateFilter) {
        result = result.filter(o => {
          const d = new Date(o.processedAt);
          if (dateMonth !== null && d.getMonth() !== dateMonth) return false;
          if (dateYear !== null && d.getFullYear() !== dateYear) return false;
          if (dateDay !== null && d.getDate() !== dateDay) return false;
          return true;
        });
      }
      if (textParts.length > 0) {
        const textSearch = textParts.join(' ');
        result = result.filter(o =>
          o.orderNumber.toLowerCase().includes(textSearch) ||
          o.customerName.toLowerCase().includes(textSearch) ||
          o.customerEmail.toLowerCase().includes(textSearch) ||
          formatDate(o.processedAt).toLowerCase().includes(textSearch) ||
          o.totalPrice.toString().includes(textSearch) ||
          o.financialStatus.toLowerCase().includes(textSearch) ||
          o.fulfillmentStatus?.toLowerCase().includes(textSearch) ||
          (o.paymentMethod || '').toLowerCase().includes(textSearch) ||
          o.lineItems.some(li => li.title.toLowerCase().includes(textSearch))
        );
      }
    }
    // Apply sorting
    if (orderSort.direction) {
      result = [...result].sort((a, b) => {
        let aVal: any, bVal: any;
        switch (orderSort.key) {
          case 'orderNumber': aVal = parseInt(a.orderNumber) || 0; bVal = parseInt(b.orderNumber) || 0; break;
          case 'processedAt': aVal = new Date(a.processedAt).getTime(); bVal = new Date(b.processedAt).getTime(); break;
          case 'customerName': aVal = a.customerName.toLowerCase(); bVal = b.customerName.toLowerCase(); break;
          case 'itemCount': aVal = a.itemCount; bVal = b.itemCount; break;
          case 'totalPrice': aVal = a.totalPrice - (a.totalTax || 0); bVal = b.totalPrice - (b.totalTax || 0); break;
          case 'paymentMethod': aVal = (a.paymentMethod || '').toLowerCase(); bVal = (b.paymentMethod || '').toLowerCase(); break;
          case 'fulfillmentStatus': aVal = a.fulfillmentStatus || ''; bVal = b.fulfillmentStatus || ''; break;
          case 'clientType': {
            const segOrder: Record<string, number> = { 'Champion': 5, 'Loyal': 4, 'New Blood': 3, 'At Risk': 2, 'One-Timer': 1 };
            aVal = segOrder[customerClassification.get(normalizeMerchEmail(a.customerEmail))?.segment || ''] || 0;
            bVal = segOrder[customerClassification.get(normalizeMerchEmail(b.customerEmail))?.segment || ''] || 0;
            break;
          }
          default: return 0;
        }
        if (aVal < bVal) return orderSort.direction === 'asc' ? -1 : 1;
        if (aVal > bVal) return orderSort.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return result;
  }, [filteredOrders, orderSearch, orderSort, customerClassification, formatDate]);

  const filteredCustomers = useMemo(() => {
    if (!data) return [];
    let result = scopedCustomers;
    if (customerSearch.trim()) {
      const searchLower = customerSearch.toLowerCase().trim();
      const searchWords = searchLower.split(/\s+/).filter(w => w.length > 0);
      result = result.filter(c => {
        const fullName = `${c.firstName || ''} ${c.lastName || ''}`.toLowerCase();
        const email = (c.email || '').toLowerCase();
        const tagsStr = (c.tags || []).join(' ').toLowerCase();
        const searchableText = `${fullName} ${email} ${tagsStr} ${(c.nameAliases || []).join(' ').toLowerCase()}`;
        
        // All search words must match somewhere in the searchable text
        return searchWords.every(word => searchableText.includes(word));
      });
    }
    // Apply sorting
    if (customerSort.direction) {
      result = [...result].sort((a, b) => {
        let aVal: any, bVal: any;
        switch (customerSort.key) {
          case 'name': aVal = `${a.firstName} ${a.lastName}`.toLowerCase(); bVal = `${b.firstName} ${b.lastName}`.toLowerCase(); break;
          case 'email': aVal = (a.email || '').toLowerCase(); bVal = (b.email || '').toLowerCase(); break;
          case 'ordersCount': aVal = a.ordersCount; bVal = b.ordersCount; break;
          case 'totalSpent': aVal = a.totalSpent; bVal = b.totalSpent; break;
          case 'createdAt': aVal = new Date(a.createdAt).getTime(); bVal = new Date(b.createdAt).getTime(); break;
          default: return 0;
        }
        if (aVal < bVal) return customerSort.direction === 'asc' ? -1 : 1;
        if (aVal > bVal) return customerSort.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    return result;
  }, [data, scopedCustomers, customerSearch, customerSort]);

  const getProductOrders = (productId: string) => {
    if (!data) return [];
    return filteredOrders.filter(order => 
      order.lineItems.some(item => item.productId === productId)
    ).map(order => ({
      ...order,
      purchasedItems: order.lineItems.filter(item => item.productId === productId)
    }));
  };

  const getCustomerOrders = (customerId: string) => {
    if (!data) return [];
    // Show ALL orders for this customer, not just filtered by season
    return scopeMerchOrders(data.orders, data.products, selectedFamily)
      .filter(order => merchCustomerKey(order) === customerId)
      .sort((a, b) => new Date(b.processedAt).getTime() - new Date(a.processedAt).getTime());
  };

  const getProductStats = (productId: string) => {
    const product = data?.products.find(p => p.id === productId);
    if (!product) return null;
    
    const orders = getProductOrders(productId);
    const totalSold = orders.reduce((sum, o) => 
      sum + o.purchasedItems.reduce((s, item) => s + item.quantity, 0), 0
    );
    const totalRevenue = orders.reduce((sum, o) =>
      sum + o.purchasedItems.reduce((s, item) => s + merchLineNetRevenue(o, item), 0), 0
    );
    
    const monthlySales: Record<string, { month: string; quantity: number; revenue: number }> = {};
    orders.forEach(order => {
      const d = new Date(order.processedAt);
      const monthKey = d.toLocaleDateString(dateLocale, { year: 'numeric', month: 'short' });
      if (!monthlySales[monthKey]) {
        monthlySales[monthKey] = { month: monthKey, quantity: 0, revenue: 0 };
      }
      order.purchasedItems.forEach(item => {
        monthlySales[monthKey].quantity += item.quantity;
        monthlySales[monthKey].revenue += merchLineNetRevenue(order, item);
      });
    });
    
    return {
      product,
      orders,
      totalSold,
      totalRevenue,
      monthlySales: Object.values(monthlySales).sort((a, b) => new Date(a.month).getTime() - new Date(b.month).getTime())
    };
  };

  const inventoryStats = useMemo(() => {
    if (!data) return null;
    
    const products = scopedProducts.filter(p => productFamily(p) !== 'Experiences & Services'
      && p.variants.some(v => v.inventoryTracked !== false));
    const totalUnits = products.reduce((sum, p) => sum + p.totalInventory, 0);
    const totalValue = products.reduce((sum, p) => {
      return sum + p.variants.reduce((vSum, v) => vSum + (v.price * v.inventoryQuantity), 0);
    }, 0);
    
    const outOfStock = products.filter(p => p.totalInventory <= 0);
    const lowStock = products.filter(p => p.totalInventory > 0 && p.totalInventory <= 5);
    const healthyStock = products.filter(p => p.totalInventory > 5);
    
    const categoryInventory: Record<string, { units: number; value: number; products: number }> = {};
    products.forEach(p => {
      const cat = p.productType || 'Uncategorized';
      if (!categoryInventory[cat]) categoryInventory[cat] = { units: 0, value: 0, products: 0 };
      categoryInventory[cat].units += p.totalInventory;
      categoryInventory[cat].products += 1;
      p.variants.forEach(v => {
        categoryInventory[cat].value += v.price * v.inventoryQuantity;
      });
    });
    
    const byCategory = Object.entries(categoryInventory)
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.value - a.value);
    
    const topStocked = [...products]
      .filter(p => p.totalInventory > 0)
      .sort((a, b) => b.totalInventory - a.totalInventory)
      .slice(0, 10);
    
    const allVariants = products.flatMap(p => 
      p.variants.filter(v => v.inventoryTracked !== false).map(v => ({
        productTitle: p.title,
        productType: p.productType,
        variantTitle: v.title,
        sku: v.sku,
        price: v.price,
        quantity: v.inventoryQuantity,
        value: v.price * v.inventoryQuantity
      }))
    );
    
    const lowStockVariants = allVariants
      .filter(v => v.quantity > 0 && v.quantity <= 5)
      .sort((a, b) => a.quantity - b.quantity);
    
    const outOfStockVariants = allVariants.filter(v => v.quantity <= 0);
    
    const avgPrice = allVariants.length > 0 
      ? allVariants.reduce((sum, v) => sum + v.price, 0) / allVariants.length 
      : 0;
    
    return {
      totalUnits,
      totalValue,
      totalProducts: products.length,
      totalVariants: allVariants.length,
      outOfStock,
      lowStock,
      healthyStock,
      byCategory,
      topStocked,
      lowStockVariants,
      outOfStockVariants,
      avgPrice
    };
  }, [data, scopedProducts]);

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

  const clearMonthFilter = () => {
    setSelectedMonth(null);
  };

  const handleMonthClick = (monthData: any) => {
    const monthKey = monthData?.monthKey || monthData?.month;
    if (!monthKey) return;
    if (selectedMonth === monthKey) {
      setSelectedMonth(null);
    } else {
      setSelectedMonth(monthKey);
    }
  };

  if (isLoading && !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <RefreshCw size={32} className="animate-spin text-orange-600 mx-auto mb-3" />
          <p className="text-gray-600 dark:text-gray-400">{t('Loading XShop data...')}</p>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 rounded-xl p-6 text-center">
        <AlertCircle size={32} className="text-red-500 mx-auto mb-3" />
        <h3 className="text-lg font-semibold text-red-800 mb-2">{t('Failed to Load Merchandising Data')}</h3>
        <p className="text-red-600 mb-4">{error}</p>
        <button onClick={() => loadData(true)} className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors">
          <RefreshCw size={16} className="inline mr-2" /> {t('Retry')}
        </button>
      </div>
    );
  }

  if (!data || !stats) {
    return (
      <div className="bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-6 text-center">
        <Package size={32} className="text-gray-400 dark:text-gray-500 mx-auto mb-3" />
        <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-200">{t('No Merchandising Data Available')}</h3>
        <p className="text-gray-500 dark:text-gray-400">{t('Connect your XShop store to see merchandising analytics.')}</p>
      </div>
    );
  }

  const selectedProductStats = selectedProductId ? getProductStats(selectedProductId) : null;
  const selectedCustomerOrders = selectedCustomerId ? getCustomerOrders(selectedCustomerId) : [];
  const selectedOrder = selectedOrderId ? (data?.orders.find(o => o.id === selectedOrderId) || filteredOrders.find(o => o.id === selectedOrderId)) : null;
  const selectedCustomer = selectedCustomerId ? unifiedCustomers.find(c => c.id === selectedCustomerId) : null;

  return (
    <div className="space-y-6 pt-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 flex items-center gap-2">
            <ShoppingBag size={28} className="text-orange-600" />
            {t('Merchandising Analytics')}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {stats.totalOrders.toLocaleString()} {t('orders')} | {formatCurrency(stats.totalRevenue)} {t('revenue')}
            <span className="ml-2">• XShop</span>
            {selectedMonth && <span className="ml-2 text-orange-600">• {t('Filtered')}: {selectedMonthLabel}</span>}
            {data.lastUpdated && <span className="ml-2 whitespace-nowrap">• {t('Updated')} {formatDate(data.lastUpdated)}</span>}
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {!arenaInGameDay && <button
            disabled={selectedFamily !== 'all'}
            onClick={() => setExcludeGameDayMerch(!excludeGameDayMerchSetting)}
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed ${
              excludeGameDayMerch 
                ? 'bg-red-100 dark:bg-red-900/20 text-red-700 border border-red-200' 
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-gray-700'
            }`}
            title={excludeGameDayMerch ? 'GameDay merch is excluded (no double counting)' : 'GameDay merch is included (may double count)'}
          >
            {excludeGameDayMerch ? <ToggleRight size={16} /> : <ToggleLeft size={16} />}
            {t('Exclude GameDay')}
            {totalGameDayMerch > 0 && (
              <span className="text-xs opacity-75">({formatCurrency(totalGameDayMerch)})</span>
            )}
          </button>}
          <button
            onClick={() => setExcludeVB(!excludeVB)}
            className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
              excludeVB 
                ? 'bg-red-100 dark:bg-red-900/20 text-red-700 border border-red-200' 
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-gray-700'
            }`}
          >
            {excludeVB ? <ToggleRight size={16} /> : <ToggleLeft size={16} />}
            {t('Exclude VB')}
          </button>
          {selectedMonth && (
            <button
              onClick={clearMonthFilter}
              className="px-3 py-2 bg-orange-100 dark:bg-orange-900/20 text-orange-700 rounded-lg text-sm font-medium hover:bg-orange-200 transition-colors flex items-center gap-2"
            >
              <X size={14} /> {t('Clear Month Filter')}
            </button>
          )}
          <select
            aria-label={t('Product Family')}
            value={selectedFamily}
            onChange={event => event.target.value === 'all' ? setSelectedFamily('all') : selectFamily(event.target.value as MerchFamily)}
            className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
          >
            <option value="all">{t('All Product Families')}</option>
            {MERCH_FAMILIES.map(family => <option key={family} value={family}>{t(family)}</option>)}
          </select>
          <select
            value={selectedSeason}
            onChange={(e) => { setSelectedSeason(e.target.value); setSelectedMonth(null); }}
            className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
          >
            {availableSeasons.map(season => (
              <option key={season} value={season}>{t('Season')} {season}</option>
            ))}
          </select>
        </div>
      </div>

      {mappingUnavailable && <div role="alert" data-testid="merch-mapping-alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
        {productMapError ? t('The XShop product mapping could not be read: figures below include every XShop product (birthdays, Coaches Club, experiences, gift cards, tickets) and are not compared with the books.') : t('Loading the XShop product mapping…')}
      </div>}
      {arenaInGameDay && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div role="radiogroup" aria-label={t('Game days')} data-testid="merch-gameday-view"
          className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 p-0.5">
          {MERCH_GAMEDAY_VIEWS.map(view => (
            <button key={view} role="radio" aria-checked={gameDayView === view}
              onClick={() => { setGameDayView(view); setSelectedOrderId(null); setSelectedCustomerId(null); setSelectedProductId(null); }}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${gameDayView === view
                ? 'bg-white dark:bg-gray-900 text-orange-700 dark:text-orange-300 shadow-sm'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'}`}>
              {view === 'all' ? t('Whole store') : view === 'gameday' ? t('Game days only') : t('Excluding game days')}
            </button>
          ))}
        </div>
        <span className="text-xs text-gray-500 dark:text-gray-400">{t('View only. Arena sales count toward the GameDay goal.')}</span>
        {gameDayView !== 'all' && <span className="text-xs text-gray-500 dark:text-gray-400">· {t('Game-day sales: till (POS) orders on home game dates.')}</span>}
        {gameDayView !== 'all' && homeGames.size === 0 && <span role="alert" className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{t('Home game dates unavailable; game-day sales cannot be identified yet.')}</span>}
      </div>}

      {selectedFamily !== 'all' && <div className="flex flex-wrap items-center gap-3 rounded-lg border border-orange-200 bg-orange-50 p-3 dark:border-orange-800 dark:bg-orange-900/20">
        <button onClick={() => setSelectedFamily('all')} className="flex items-center gap-2 text-sm font-semibold text-orange-700 dark:text-orange-300">
          <X size={14} /> {t('Product Family')}: {t(selectedFamily)} · {t('Clear Filter')}
        </button>
        <span className="text-xs text-gray-600 dark:text-gray-400">{t('Figures use matching items only. Shipping, fees and the aggregate GameDay deduction are excluded.')}</span>
      </div>}

      <XShopDataStatus />

      <div className="flex items-center gap-2 flex-wrap">
        {(['overview', 'products', 'orders', 'customers', 'inventory', 'giveaways', 'community'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeTab === tab 
                ? 'bg-orange-600 text-white' 
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200'
            }`}
          >
            {tab === 'overview' && <BarChart3 size={14} className="inline mr-2" />}
            {tab === 'products' && <Package size={14} className="inline mr-2" />}
            {tab === 'orders' && <ShoppingBag size={14} className="inline mr-2" />}
            {tab === 'customers' && <Users size={14} className="inline mr-2" />}
            {tab === 'inventory' && <Layers size={14} className="inline mr-2" />}
            {tab === 'giveaways' && <Gift size={14} className="inline mr-2" />}
            {tab === 'community' && <Target size={14} className="inline mr-2" />}
            {tab === 'community' ? t('Community') : tab === 'giveaways' ? t('Giveaways') : tab === 'overview' ? t('Overview') : tab === 'products' ? t('Products') : tab === 'orders' ? t('Orders') : tab === 'customers' ? t('Customers') : t('Inventory')}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-green-50 dark:bg-green-900/30 rounded-lg flex items-center justify-center">
                  <DollarSign size={16} className="text-green-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Total Revenue')}</p>
              <p className="text-lg font-bold text-gray-800 dark:text-gray-100">{formatCurrency(stats.totalRevenue)}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-orange-50 dark:bg-orange-900/30 rounded-lg flex items-center justify-center">
                  <ShoppingBag size={16} className="text-orange-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Total Orders')}</p>
              <p className="text-lg font-bold text-gray-800 dark:text-gray-100">{stats.totalOrders.toLocaleString()}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-blue-50 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
                  <Users size={16} className="text-blue-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Customers')}</p>
              <p className="text-lg font-bold text-gray-800 dark:text-gray-100">{stats.totalCustomers.toLocaleString()}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-purple-50 dark:bg-purple-900/30 rounded-lg flex items-center justify-center">
                  <TrendingUp size={16} className="text-purple-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Avg Order Value')}</p>
              <p className="text-lg font-bold text-gray-800 dark:text-gray-100">{formatCurrency(stats.avgOrderValue)}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-indigo-50 dark:bg-indigo-900/30 rounded-lg flex items-center justify-center">
                  <Package size={16} className="text-indigo-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Products')}</p>
              <p className="text-lg font-bold text-gray-800 dark:text-gray-100">{stats.totalProducts.toLocaleString()}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-teal-50 dark:bg-teal-900/30 rounded-lg flex items-center justify-center">
                  <Layers size={16} className="text-teal-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Inventory Units')}</p>
              <p className="text-lg font-bold text-gray-800 dark:text-gray-100">{stats.totalInventory.toLocaleString()}</p>
            </div>
          </div>

          {selectedFamily === 'all' && <div data-testid="merch-goal-banner" className="bg-gradient-to-r from-orange-500 to-red-600 rounded-xl px-5 py-3 shadow-lg text-white">
            <div className="flex flex-col lg:flex-row lg:items-center gap-x-5 gap-y-2">
              <div className="flex items-center gap-2 shrink-0">
                <Target size={18} className="text-white" />
                <p data-testid="merch-banner-view" className="text-sm font-semibold whitespace-nowrap">{bannerBooks ? (gameDayView === 'all' ? t('Whole store') : gameDayView === 'gameday' ? t('Game days only') : t('Excluding game days')) : `${t('Season')} ${selectedSeason} ${t('Goal')}`}</p>
              </div>
              <div className="flex items-baseline gap-1.5 shrink-0 whitespace-nowrap">
                <span className="text-xs text-white/80">{booksMerchFigure !== null ? t('Earned (books)') : t('Current Revenue')}</span>
                <span data-testid="merch-current" className="text-xl font-bold">{bannerBooks === 'unavailable' ? '—' : formatCurrency(bannerRevenue)}</span>
                <span className="text-sm text-white/80">/ <span data-testid="merch-goal" className="font-semibold text-white">{bannerGoalUnavailable ? '—' : formatCurrency(bannerGoal)}</span></span>
              </div>
              {/* Bar: earned vs season goal; the tick marks the goal to date (books cut-off). */}
              <div className="relative flex-1 min-w-[160px] pt-4">
                {bannerPace && <span data-testid="merch-pace-label" className="absolute top-0 -translate-x-1/2 text-[11px] font-semibold whitespace-nowrap" style={{ left: `${Math.min(Math.max(bannerPace.position, 6), 94)}%` }}>{t('Pace')} {compactEuro(bannerPace.goalToDate)}</span>}
                <div className="relative h-3 bg-black/20 rounded-full">
                  <div className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ${bannerPace ? (bannerPace.ahead ? 'bg-emerald-400' : 'bg-red-800') : 'bg-white'}`}
                    style={{ width: `${Math.min(bannerProgress, 100)}%` }} />
                  {bannerPace && <div data-testid="merch-pace-mark" title={`${t('Goal to date')}: ${formatCurrency(bannerPace.goalToDate)}`}
                    className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 bg-white shadow transition-all duration-500" style={{ left: `${bannerPace.position}%` }} />}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {bannerPace
                  ? <span data-testid="merch-pace-status" className={`rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${bannerPace.ahead ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                      {compactEuro(Math.abs(bannerPace.diff))} {bannerPace.ahead ? t('ahead of pace') : t('behind pace')}, {bannerPace.percent}% {t('of pace')}
                    </span>
                  : <span className="text-xs text-white/80 whitespace-nowrap">{bannerProgress.toFixed(1)}% {t('achieved')}</span>}
                <button type="button" data-testid="merch-banner-details-toggle" aria-expanded={bannerDetailsOpen} aria-controls="merch-banner-details"
                  onClick={() => setBannerDetailsOpen(open => !open)}
                  className="inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-xs font-medium text-white/90 hover:bg-white/15">
                  {t('Details')} {bannerDetailsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              </div>
            </div>
            {goalUnavailable && <p role="alert" className="mt-2 inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{corpVerticals.status === 'loading' ? t('Loading the goal from the management books…') : t('Goal unavailable: the management books could not be read.')}</p>}
            {!goalUnavailable && bannerBooks === 'unavailable' && <p role="alert" className="mt-2 inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{t('Arena merchandise from the books unavailable')}</p>}
            <div id="merch-banner-details" data-testid="merch-banner-details" hidden={!bannerDetailsOpen} className="mt-3 border-t border-white/20 pt-2">
              <div className="flex flex-wrap justify-between gap-x-4 text-xs text-white/80">
                <span>{t('Season')} {selectedSeason} {t('Goal')}{closedMerch && cutoff && <> · {t('through')} {formatCutoffMonth(cutoff.closedThrough, language)}</>}</span>
                {closedMerch && cutoff && <span>{t('Live, includes')} {openMonthName(cutoff, language)} ({t('not closed')}): {formatCurrency(bannerLiveView)}</span>}
              </div>
              <div className="flex justify-between mt-1 text-xs">
                <span data-testid="merch-achieved" className="text-white/80">{bannerProgress.toFixed(1)}% {t('achieved')}</span>
                <span data-testid="merch-remaining" className="text-white/80">{bannerGoalUnavailable ? '—' : formatCurrency(Math.max(0, bannerGoal - bannerRevenue))} {t('remaining')}</span>
              </div>
                {closedMerch && cutoff && merchBooks && <p data-testid="merch-goal-to-date" className="mt-2 text-xs text-white/80">
                  {t('Goal to date')}: {bannerBooksView ? formatCurrency(bannerBooksView.goalToDate) : '—'}
                  {gameDayView === 'all' && bannerBooksView && arenaBooks && <> ({t('store')} {formatCurrency(merchBooks.goal_to_date)} + {t('arena')} {formatCurrency(arenaBooks.goal_to_date)})</>}
                  {gameDayView !== 'gameday' && <> · {t('XShop merchandise + shipping, same months, less arena')}: {closedMerch.forBooks === null ? '—' : <>{formatCurrency(closedMerch.forBooks)}{compareWithBooks(merchBooks.earned_to_date, closedMerch.forBooks).matches
                    ? <span data-testid="merch-books-tick" title={t('Matches the books')}> ✓ {t('matches the books')}</span>
                    : <>, {t('differs from the books by')} {formatCurrency(Math.abs(closedMerch.forBooks - merchBooks.earned_to_date))}</>}</>}</>}
                  <span className="text-[10px]"> · {t('through')} {formatCutoffMonth(cutoff.closedThrough, language)}</span>
                </p>}
                {closedMerch && cutoff && merchBooks && gameDayView !== 'gameday' && <p data-testid="merch-shipping" className="mt-1 text-xs text-white/70">
                  {t('Shipping charged to customers')}: {formatCurrency(closedMerch.shipping)}, {t('included')}
                </p>}
                {/* Information only: the arena part is already in GameDay and is never added to Merchandising. */}
                {cutoff && merchBooks && corpVerticals.status === 'ok' && <p data-testid="merch-arena-info" className="mt-1 text-xs text-white/70">
                  {corpVerticals.data.arenaMerchandise
                    ? <>{t('Sold at the arena on game days')}: {formatCurrency(corpVerticals.data.arenaMerchandise.earned_to_date)} — {t('counted in GameDay')} · {t('Whole store')}: {formatCurrency(merchBooks.earned_to_date + corpVerticals.data.arenaMerchandise.earned_to_date)}</>
                    : t('Arena merchandise from the books unavailable')}
                </p>}
            </div>
          </div>}
          {gameDayView === 'gameday' && <div data-testid="merch-gameday-table" className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('Sales by home game')}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Revenue excluding VAT. Arena sales count toward the GameDay goal.')}</p>
            {stats.gameDayTable.length ? <div className="overflow-x-auto mt-3">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-800/50 text-gray-700 dark:text-gray-200">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold">{t('Game')}</th>
                    <th className="text-left px-3 py-2 font-semibold">{t('Date')}</th>
                    <th className="text-right px-3 py-2 font-semibold">{t('Orders')}</th>
                    <th className="text-right px-3 py-2 font-semibold">{t('Revenue')}</th>
                    <th className="text-right px-3 py-2 font-semibold">{t('Avg Order Value')}</th>
                    <th className="text-right px-3 py-2 font-semibold">{t('Units')}</th>
                    <th className="text-left px-3 py-2 font-semibold">{t('Top product')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800 text-gray-700 dark:text-gray-300">
                  {stats.gameDayTable.map(game => <tr key={game.day}>
                    <td className="px-3 py-2">{game.opponent} <span className="text-xs text-gray-500 dark:text-gray-400">· {game.league}</span></td>
                    <td className="px-3 py-2 whitespace-nowrap">{new Date(`${game.day}T12:00:00`).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                    <td className="px-3 py-2 text-right">{game.orders.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{formatCurrency(game.revenue)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{formatCurrency(game.avgOrderValue)}</td>
                    <td className="px-3 py-2 text-right">{game.units.toLocaleString()}</td>
                    <td className="px-3 py-2 max-w-[16rem] truncate" title={game.topProduct?.title}>{game.topProduct ? `${game.topProduct.title} (${formatCurrency(game.topProduct.revenue)})` : '—'}</td>
                  </tr>)}
                </tbody>
              </table>
            </div> : <p className="py-6 text-center text-sm text-gray-500">{t('No game-day sales for this selection.')}</p>}
          </div>}
          {selectedFamily === 'all' && countedElsewhere && <div data-testid="merch-counted-elsewhere" className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('Sold on XShop, counted elsewhere')}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Season')} {selectedSeason}, {t('excluding VAT. Not part of Merchandising or its goal.')}</p>
            <ul className="mt-2 divide-y divide-gray-100 dark:divide-gray-800 text-sm">
              {countedElsewhere.map(row => <li key={row.treatment} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="text-gray-700 dark:text-gray-200">{t(row.label)} <span className="text-xs text-gray-500 dark:text-gray-400">→ {t(row.countsIn)}</span></span>
                <span className="whitespace-nowrap text-gray-800 dark:text-gray-100">{formatCurrency(row.net)}</span>
              </li>)}
            </ul>
          </div>}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('Revenue by Product Family')}</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Product revenue excluding VAT, shipping and fees.')}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Click a family to filter the page; click again to clear.')}</p>
              <p className="text-lg font-semibold text-gray-800 dark:text-gray-100 mt-2">{formatCurrency(stats.familyRevenue.total)}</p>
              {stats.categoryData.length > 0 ? <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie
                    data={stats.categoryData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={100}
                    paddingAngle={2}
                    dataKey="value"
                    nameKey="name"
                    label={false}
                    labelLine={false}
                    onClick={(entry) => selectFamily(entry.name as MerchFamily)}
                    cursor="pointer"
                  >
                    {stats.categoryData.map((category, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]}
                        opacity={selectedFamily === 'all' || selectedFamily === category.name ? 1 : 0.3} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(value: number, name: string) => [formatCurrency(value), t(name)]} />
                </PieChart>
              </ResponsiveContainer> : <p className="py-12 text-center text-sm text-gray-500">{t('No product revenue for this selection.')}</p>}
              <ul className="space-y-2 text-sm">
                {stats.categoryData.map((category, index) => (
                  <li key={category.name}>
                    <button onClick={() => selectFamily(category.name)}
                      aria-label={`${t('Filter by family')}: ${t(category.name)}`}
                      aria-pressed={selectedFamily === category.name}
                      className={`w-full flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-orange-50 dark:hover:bg-orange-900/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 ${selectedFamily === category.name ? 'bg-orange-50 ring-1 ring-orange-300 dark:bg-orange-900/20' : ''}`}>
                    <span className="flex items-center gap-2 text-gray-700 dark:text-gray-200">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                      {t(category.name)}
                    </span>
                    <span className="text-gray-600 dark:text-gray-300 whitespace-nowrap">
                      {formatCurrency(category.value)} · {(category.value / stats.familyRevenue.total * 100).toFixed(1)}%
                    </span>
                    </button>
                  </li>
                ))}
              </ul>
              {aggregateGameDayDeduction && totalGameDayMerch > 0 && <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t('Before the aggregate GameDay deduction; no product-level allocation is available.')}</p>}
              {stats.familyRevenue.allocatedTaxOrders > 0 && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                {stats.familyRevenue.allocatedTaxOrders} {t('imported orders: actual order VAT allocated proportionally to products and shipping.')}
              </p>}
              {stats.familyRevenue.allocatedDiscountOrders > 0 && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                {stats.familyRevenue.allocatedDiscountOrders} {t('POS orders: order-level discounts allocated proportionally to products.')}
              </p>}
              {stats.familyRevenue.unreconciledOrders > 0 && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                {stats.familyRevenue.unreconciledOrders} {t('orders pending reconciliation; their net revenue is included in Unclassified, not assigned to products.')}
              </p>}
            </div>

            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('Monthly Revenue Trend')}</h3>
                  {aggregateGameDayDeduction && totalGameDayMerch > 0 && (
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                      <span className="inline-block w-2 h-2 bg-red-400 rounded mr-1"></span>
                      {t('GameDay merch shown in red (excluded from totals)')}
                    </p>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('Click a bar to filter by month')}</p>
              </div>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={stats.monthlyData} onClick={(data) => data?.activePayload && handleMonthClick(data.activePayload[0]?.payload)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tickFormatter={(v) => `€${(v/1000).toFixed(0)}k`} tick={{ fontSize: 11 }} />
                  <Tooltip 
                    formatter={(value: number, name: string) => [
                      formatCurrency(value), 
                      name === 'Online Sales' ? 'Online' : name === 'GameDay Sales' ? 'GameDay' : 'Revenue'
                    ]}
                  />
                  {aggregateGameDayDeduction ? (
                    <>
                      <Bar 
                        dataKey="onlineRevenue" 
                        stackId="a"
                        fill="#ea580c" 
                        name={t('Online Sales')}
                        cursor="pointer"
                      >
                        {stats.monthlyData.map((entry, index) => (
                          <Cell 
                            key={`online-${index}`} 
                            fill={selectedMonth === entry.monthKey ? '#c2410c' : '#ea580c'}
                          />
                        ))}
                      </Bar>
                      <Bar 
                        dataKey="gameDayMerch" 
                        stackId="a"
                        fill="#ef4444" 
                        name={t('GameDay Sales')}
                        radius={[4, 4, 0, 0]}
                        cursor="pointer"
                      >
                        {stats.monthlyData.map((entry, index) => (
                          <Cell 
                            key={`gameday-${index}`} 
                            fill={selectedMonth === entry.monthKey ? '#dc2626' : '#fca5a5'}
                          />
                        ))}
                      </Bar>
                    </>
                  ) : (
                    <Bar 
                      dataKey="revenue" 
                      fill="#ea580c" 
                      radius={[4, 4, 0, 0]}
                      cursor="pointer"
                    >
                      {stats.monthlyData.map((entry, index) => (
                        <Cell 
                          key={`cell-${index}`} 
                          fill={selectedMonth === entry.monthKey ? '#c2410c' : '#ea580c'}
                          stroke={selectedMonth === entry.monthKey ? '#9a3412' : 'none'}
                          strokeWidth={selectedMonth === entry.monthKey ? 2 : 0}
                        />
                      ))}
                    </Bar>
                  )}
                  {aggregateGameDayDeduction && <Legend />}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('Top Selling Products')}</h3>
                <select
                  value={topProductCategoryFilter}
                  onChange={(e) => setTopProductCategoryFilter(e.target.value)}
                  className="text-xs border border-gray-200 dark:border-gray-700 rounded-lg px-2 py-1.5 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-1 focus:ring-orange-500"
                >
                  <option value="all">{t('All Categories')}</option>
                  {stats.categoryData.map(cat => (
                    <option key={cat.name} value={cat.name}>{t(cat.name)}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-3">
                {stats.topProducts
                  .filter(p => topProductCategoryFilter === 'all' || p.type === topProductCategoryFilter)
                  .slice(0, 5)
                  .map((product, i) => (
                  <div 
                    key={product.id} 
                    className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                    onClick={() => setSelectedProductId(product.id)}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 bg-orange-100 dark:bg-orange-900/20 text-orange-700 rounded-full flex items-center justify-center text-xs font-bold">{i + 1}</span>
                      <div>
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate max-w-[200px]">{product.title}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{product.quantity} {t('units sold')}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-green-600">{formatCurrency(product.revenue)}</p>
                      <Eye size={14} className="text-gray-400 dark:text-gray-500" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-6 shadow-sm">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-4">{t('Top Customers')}</h3>
              <div className="space-y-3">
                {stats.topCustomers.slice(0, 5).map((customer, i) => (
                  <div 
                    key={customer.id}
                    className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                    role="button"
                    tabIndex={0}
                    onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedCustomerId(customer.id);
                      }
                    }}
                    onClick={() => setSelectedCustomerId(customer.id)}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 bg-blue-100 dark:bg-blue-900/20 text-blue-700 rounded-full flex items-center justify-center text-xs font-bold">{i + 1}</span>
                      <div>
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{customer.firstName} {customer.lastName}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{customer.orders} {t('orders')}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-green-600">{formatCurrency(customer.spent)}</p>
                      <Eye size={14} className="text-gray-400 dark:text-gray-500" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

        </>
      )}

      {activeTab === 'products' && (
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 dark:text-gray-500" />
              <input
                type="text"
                placeholder={t("Search products by name, type, or SKU...")}
                value={productSearch}
                onChange={(e) => { setProductSearch(e.target.value); setProductsLimit(50); }}
                className="w-full pl-10 pr-4 py-2 border border-gray-200 dark:border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800">
                <tr>
                  <SortableHeader label={t("Product")} sortKey="title" currentSort={productSort} onSort={() => handleSort(productSort, 'title', setProductSort)} />
                  <SortableHeader label={t("Type")} sortKey="productType" currentSort={productSort} onSort={() => handleSort(productSort, 'productType', setProductSort)} />
                  <SortableHeader label={t("Price")} sortKey="price" currentSort={productSort} onSort={() => handleSort(productSort, 'price', setProductSort)} align="right" />
                  <SortableHeader label={t("Inventory")} sortKey="inventory" currentSort={productSort} onSort={() => handleSort(productSort, 'inventory', setProductSort)} align="right" />
                  <SortableHeader label={t("Status")} sortKey="status" currentSort={productSort} onSort={() => handleSort(productSort, 'status', setProductSort)} align="center" />
                  <th className="text-center px-4 py-3 font-semibold text-gray-700 dark:text-gray-200">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.slice(0, productsLimit).map((product) => (
                  <React.Fragment key={product.id}>
                    <tr 
                      className="border-t border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
                      onClick={() => setSelectedProductId(product.id)}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {product.images[0] ? (
                            <img src={product.images[0].src} alt={product.title} className="w-10 h-10 object-cover rounded-lg" />
                          ) : (
                            <div className="w-10 h-10 bg-gray-100 dark:bg-gray-800 rounded-lg flex items-center justify-center">
                              <Package size={16} className="text-gray-400 dark:text-gray-500" />
                            </div>
                          )}
                          <span className="font-medium text-gray-800 dark:text-gray-100">{product.title}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-600 dark:text-gray-400">
                        {t(productFamily(product))}
                        {!!product.collections?.length && <p className="text-xs text-gray-400 mt-1">{product.collections.join(' · ')}</p>}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-800 dark:text-gray-100">
                        {product.variants.length === 1 
                          ? formatCurrency(product.variants[0].price)
                          : `${formatCurrency(Math.min(...product.variants.map(v => v.price)))} - ${formatCurrency(Math.max(...product.variants.map(v => v.price)))}`
                        }
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className={product.variants.every(v => v.inventoryTracked === false) ? 'text-gray-400' : product.totalInventory <= 0 ? 'text-red-600 font-semibold' : product.totalInventory < 10 ? 'text-amber-600' : 'text-gray-800 dark:text-gray-100'}>
                          {product.variants.every(v => v.inventoryTracked === false) ? '—' : product.totalInventory}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                          product.status === 'active' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                        }`}>
                          {product.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button 
                          onClick={(e) => { e.stopPropagation(); setSelectedProductId(product.id); }}
                          className="px-3 py-1 bg-orange-100 dark:bg-orange-900/20 text-orange-700 rounded-lg text-xs font-medium hover:bg-orange-200 transition-colors"
                        >
                          <Eye size={12} className="inline mr-1" /> {t('View')}
                        </button>
                      </td>
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {filteredProducts.length > productsLimit ? (
            <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 text-center">
              <span className="text-sm text-gray-500 dark:text-gray-400 mr-3">{t('Showing')} {productsLimit} {t('of')} {filteredProducts.length} {t('products')}</span>
              <button 
                onClick={() => setProductsLimit(l => l + 50)}
                className="px-4 py-1.5 bg-orange-600 text-white text-sm rounded-lg hover:bg-orange-700 transition-colors"
              >
                {t('Load More')}
              </button>
            </div>
          ) : filteredProducts.length > 0 && (
            <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 text-center text-sm text-gray-500 dark:text-gray-400">
              {t('Showing all')} {filteredProducts.length} {t('products')}
            </div>
          )}
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="space-y-4">
          {/* Scorecards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <p className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">{t('Orders')}</p>
              <p className="text-2xl font-bold text-gray-800 dark:text-gray-100">{searchedOrders.length.toLocaleString()}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">{selectedSeason}{selectedMonth ? ` · ${selectedMonthLabel}` : ''}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <p className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">{t('Total Items')}</p>
              <p className="text-2xl font-bold text-gray-800 dark:text-gray-100">{searchedOrders.reduce((s, o) => s + o.itemCount, 0).toLocaleString()}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">{(searchedOrders.reduce((s, o) => s + o.itemCount, 0) / Math.max(searchedOrders.length, 1)).toFixed(1)} {t('avg per order')}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <p className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">{t('Net Revenue')}</p>
              <p className="text-2xl font-bold text-green-600">{formatCurrency(searchedOrders.reduce((s, o) => s + o.totalPrice - (o.totalTax || 0), 0))}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">{t('excl. IVA')}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <p className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">{t('Avg Order Value')}</p>
              <p className="text-2xl font-bold text-orange-600">{formatCurrency(searchedOrders.length > 0 ? searchedOrders.reduce((s, o) => s + o.totalPrice - (o.totalTax || 0), 0) / searchedOrders.length : 0)}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5">{t('net per order')}</p>
            </div>
          </div>
          {/* Client Type Legend */}
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-3">
            <p className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2 font-semibold">{t('Client Type Classification')}</p>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5">
              {[
                { label: 'Champion', color: 'text-emerald-700 dark:text-emerald-400', bg: 'bg-emerald-100 dark:bg-emerald-900/20', desc: language === 'en' ? '3+ orders & €100+ spent' : '3+ ordini & €100+ spesi' },
                { label: 'Loyal', color: 'text-blue-700 dark:text-blue-400', bg: 'bg-blue-100 dark:bg-blue-900/20', desc: language === 'en' ? '2+ orders, active last 6 months' : '2+ ordini, attivo ultimi 6 mesi' },
                { label: 'At Risk', color: 'text-red-700 dark:text-red-400', bg: 'bg-red-100 dark:bg-red-900/20', desc: language === 'en' ? '2+ orders, inactive 6+ months' : '2+ ordini, inattivo da 6+ mesi' },
                { label: 'New Blood', color: 'text-violet-700 dark:text-violet-400', bg: 'bg-violet-100 dark:bg-violet-900/20', desc: language === 'en' ? 'First order in last 30 days' : 'Primo ordine negli ultimi 30 giorni' },
                { label: 'One-Timer', color: 'text-gray-600 dark:text-gray-400', bg: 'bg-gray-100 dark:bg-gray-800', desc: language === 'en' ? 'Single order, 30+ days ago' : 'Singolo ordine, 30+ giorni fa' },
              ].map(seg => (
                <div key={seg.label} className="flex items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${seg.color} ${seg.bg}`}>{t(seg.label)}</span>
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">{seg.desc}</span>
                </div>
              ))}
            </div>
          </div>
          {/* Table */}
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 dark:text-gray-500" />
              <input
                type="text"
                placeholder={t("Search: dec 2025, customer name, product, payment method...")}
                value={orderSearch}
                onChange={(e) => { setOrderSearch(e.target.value); setOrdersLimit(50); }}
                className="w-full pl-10 pr-4 py-2 border border-gray-200 dark:border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800">
                <tr>
                  <SortableHeader label={t("Order")} sortKey="orderNumber" currentSort={orderSort} onSort={() => handleSort(orderSort, 'orderNumber', setOrderSort)} />
                  <SortableHeader label={t("Date")} sortKey="processedAt" currentSort={orderSort} onSort={() => handleSort(orderSort, 'processedAt', setOrderSort)} />
                  <SortableHeader label={t("Customer")} sortKey="customerName" currentSort={orderSort} onSort={() => handleSort(orderSort, 'customerName', setOrderSort)} />
                  <SortableHeader label={t("Client Type")} sortKey="clientType" currentSort={orderSort} onSort={() => handleSort(orderSort, 'clientType', setOrderSort)} align="center" />
                  <th className="text-left px-4 py-3 font-semibold text-gray-700 dark:text-gray-200 min-w-[160px]">{t('Products')}</th>
                  <SortableHeader label={t("Items")} sortKey="itemCount" currentSort={orderSort} onSort={() => handleSort(orderSort, 'itemCount', setOrderSort)} align="right" />
                  <SortableHeader label={t("Total")} sortKey="totalPrice" currentSort={orderSort} onSort={() => handleSort(orderSort, 'totalPrice', setOrderSort)} align="right" />
                  <SortableHeader label={t("Payment")} sortKey="paymentMethod" currentSort={orderSort} onSort={() => handleSort(orderSort, 'paymentMethod', setOrderSort)} align="center" />
                  <th className="text-center px-4 py-3 font-semibold text-gray-700 dark:text-gray-200">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {searchedOrders.slice(0, ordersLimit).map((order) => (
                  <tr 
                    key={order.id} 
                    className="border-t border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
                    onClick={() => setSelectedOrderId(order.id)}
                  >
                    <td className="px-4 py-3 font-medium text-gray-800 dark:text-gray-100">#{order.orderNumber}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{formatDate(order.processedAt)}</td>
                    <td className="px-4 py-3">
                      <p className="text-gray-800 dark:text-gray-100">{order.customerName}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">{order.customerEmail}</p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {(() => {
                        const cls = customerClassification.get(normalizeMerchEmail(order.customerEmail));
                        if (!cls) return <span className="text-xs text-gray-400">—</span>;
                        return (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${cls.color} ${cls.bg}`} title={`${cls.orders} ${t('orders')} · ${formatCurrency(cls.totalSpent)}`}>
                            {t(cls.segment)}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1 max-w-[220px]">
                        {order.lineItems.slice(0, 2).map((li, i) => (
                          <span key={i} className="text-[10px] px-1.5 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded truncate max-w-[200px]" title={li.title}>
                            {li.quantity > 1 ? `${li.quantity}× ` : ''}{li.title.length > 28 ? li.title.slice(0, 28) + '…' : li.title}
                          </span>
                        ))}
                        {order.lineItems.length > 2 && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 rounded">+{order.lineItems.length - 2}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-gray-600 dark:text-gray-400">{order.itemCount}</td>
                    <td className="px-4 py-3 text-right font-medium text-gray-800 dark:text-gray-100">{formatCurrency(order.totalPrice - (order.totalTax || 0))}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1 ${
                        order.financialStatus === 'paid' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' :
                        order.financialStatus === 'pending' ? 'bg-amber-100 dark:bg-amber-900/20 text-amber-700' :
                        'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                      }`}>
                        <CreditCard size={10} />
                        {getPaymentMethod(order)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button 
                        onClick={(e) => { e.stopPropagation(); setSelectedOrderId(order.id); }}
                        className="px-3 py-1 bg-orange-100 dark:bg-orange-900/20 text-orange-700 rounded-lg text-xs font-medium hover:bg-orange-200 transition-colors"
                      >
                        <Eye size={12} className="inline mr-1" /> {t('View')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {searchedOrders.length > ordersLimit ? (
            <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 text-center">
              <span className="text-sm text-gray-500 dark:text-gray-400 mr-3">{t('Showing')} {ordersLimit} {t('of')} {searchedOrders.length} {t('orders')}</span>
              <button 
                onClick={() => setOrdersLimit(l => l + 50)}
                className="px-4 py-1.5 bg-orange-600 text-white text-sm rounded-lg hover:bg-orange-700 transition-colors"
              >
                {t('Load More')}
              </button>
            </div>
          ) : (
            <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 text-center text-sm text-gray-500 dark:text-gray-400">
              {t('Showing all')} {searchedOrders.length} {t('orders')} {t('for season')} {selectedSeason}
              {selectedMonth && ` in ${selectedMonthLabel}`}
            </div>
          )}
          </div>
        </div>
      )}

      {activeTab === 'customers' && (
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 dark:text-gray-500" />
              <input
                type="text"
                placeholder={t("Search all customers by name, email, or tag...")}
                value={customerSearch}
                onChange={(e) => { setCustomerSearch(e.target.value); setCustomersLimit(50); }}
                className="w-full pl-10 pr-4 py-2 border border-gray-200 dark:border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800">
                <tr>
                  <SortableHeader label={t("Customer")} sortKey="name" currentSort={customerSort} onSort={() => handleSort(customerSort, 'name', setCustomerSort)} />
                  <SortableHeader label={t("Email")} sortKey="email" currentSort={customerSort} onSort={() => handleSort(customerSort, 'email', setCustomerSort)} />
                  <SortableHeader label={t("Orders")} sortKey="ordersCount" currentSort={customerSort} onSort={() => handleSort(customerSort, 'ordersCount', setCustomerSort)} align="right" />
                  <SortableHeader label={t("Total Spent")} sortKey="totalSpent" currentSort={customerSort} onSort={() => handleSort(customerSort, 'totalSpent', setCustomerSort)} align="right" />
                  <SortableHeader label={t("Member Since")} sortKey="createdAt" currentSort={customerSort} onSort={() => handleSort(customerSort, 'createdAt', setCustomerSort)} />
                  <th className="text-left px-4 py-3 font-semibold text-gray-700 dark:text-gray-200">{t('Tags')}</th>
                  <th className="text-center px-4 py-3 font-semibold text-gray-700 dark:text-gray-200">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.slice(0, customerSearch.trim() ? Math.max(customersLimit, 100) : customersLimit).map((customer) => (
                  <tr 
                    key={customer.id} 
                    className="border-t border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
                    onClick={() => setSelectedCustomerId(customer.id)}
                  >
                    <td className="px-4 py-3 font-medium text-gray-800 dark:text-gray-100">{customer.firstName} {customer.lastName}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{customer.email}</td>
                    <td className="px-4 py-3 text-right text-gray-600 dark:text-gray-400">{customer.ordersCount}</td>
                    <td className="px-4 py-3 text-right font-medium text-green-600">{formatCurrency(customer.totalSpent)}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{formatDate(customer.createdAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {customer.tags.slice(0, 3).map((tag, i) => (
                          <span key={i} className="px-2 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded text-xs">{tag}</span>
                        ))}
                        {customer.tags.length > 3 && (
                          <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 rounded text-xs">+{customer.tags.length - 3}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button 
                        onClick={(e) => { e.stopPropagation(); setSelectedCustomerId(customer.id); }}
                        className="px-3 py-1 bg-orange-100 dark:bg-orange-900/20 text-orange-700 rounded-lg text-xs font-medium hover:bg-orange-200 transition-colors"
                      >
                        <Eye size={12} className="inline mr-1" /> {t('View')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(() => {
            const displayLimit = customerSearch.trim() ? Math.max(customersLimit, 100) : customersLimit;
            const isSearching = customerSearch.trim().length > 0;
            if (filteredCustomers.length > displayLimit) {
              return (
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 text-center">
                  <span className="text-sm text-gray-500 dark:text-gray-400 mr-3">
                    {isSearching ? `${t('Found')} ${filteredCustomers.length} ${t('customers matching')} "${customerSearch}" - ${t('showing')} ${displayLimit}` : `${t('Showing')} ${displayLimit} ${t('of')} ${filteredCustomers.length} ${t('customers')}`}
                  </span>
                  <button 
                    onClick={() => setCustomersLimit(l => l + 100)}
                    className="px-4 py-1.5 bg-orange-600 text-white text-sm rounded-lg hover:bg-orange-700 transition-colors"
                  >
                    {t('Load More')}
                  </button>
                </div>
              );
            } else if (filteredCustomers.length > 0) {
              return (
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 text-center text-sm text-gray-500 dark:text-gray-400">
                  {isSearching ? `${t('Found')} ${filteredCustomers.length} ${t('customers matching')} "${customerSearch}"` : `${t('Showing all')} ${filteredCustomers.length} ${t('customers')}`}
                </div>
              );
            }
            return null;
          })()}
        </div>
      )}

      {activeTab === 'inventory' && inventoryStats && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-blue-100 dark:bg-blue-900/20 rounded-lg flex items-center justify-center">
                  <Layers size={16} className="text-blue-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Total Units')}</p>
              <p className="text-xl font-bold text-gray-800 dark:text-gray-100">{inventoryStats.totalUnits.toLocaleString()}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-green-100 dark:bg-green-900/20 rounded-lg flex items-center justify-center">
                  <DollarSign size={16} className="text-green-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Inventory Value')}</p>
              <p className="text-xl font-bold text-gray-800 dark:text-gray-100">{formatCurrency(inventoryStats.totalValue)}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-orange-100 dark:bg-orange-900/20 rounded-lg flex items-center justify-center">
                  <AlertCircle size={16} className="text-orange-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Low Stock')}</p>
              <p className="text-xl font-bold text-orange-600">{inventoryStats.lowStock.length}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500">≤5 units</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-red-100 dark:bg-red-900/20 rounded-lg flex items-center justify-center">
                  <X size={16} className="text-red-600" />
                </div>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Out of Stock')}</p>
              <p className="text-xl font-bold text-red-600">{inventoryStats.outOfStock.length}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500">{inventoryStats.totalProducts} {t('total products')}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-4 flex items-center gap-2">
                <BarChart3 size={16} className="text-gray-400 dark:text-gray-500" />
                {t('Inventory by Category')}
                <span className="text-xs text-gray-400 dark:text-gray-500 ml-auto">{t('Click to view products')}</span>
              </h3>
              <div className="space-y-2">
                {inventoryStats.byCategory.slice(0, 8).map((cat, i) => (
                  <div 
                    key={cat.name} 
                    className="flex items-center justify-between p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer transition-colors"
                    onClick={() => setSelectedCategory(cat.name)}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                      <span className="text-sm text-gray-700 dark:text-gray-200 hover:text-blue-600">{cat.name}</span>
                      <span className="text-xs text-gray-400 dark:text-gray-500">({cat.products} {t('products')})</span>
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                      <span className="text-gray-500 dark:text-gray-400">{cat.units.toLocaleString()} {t('units')}</span>
                      <span className="font-medium text-gray-800 dark:text-gray-100 w-24 text-right">{formatCurrency(cat.value)}</span>
                    </div>
                  </div>
                ))}
              </div>
              {inventoryStats.byCategory.length > 0 && (
                <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800">
                  <ResponsiveContainer width="100%" height={180}>
                    <PieChart>
                      <Pie
                        data={inventoryStats.byCategory.slice(0, 8)}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={40}
                        outerRadius={70}
                        paddingAngle={2}
                      >
                        {inventoryStats.byCategory.slice(0, 8).map((_, i) => (
                          <Cell key={i} fill={COLORS[i % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value: number) => formatCurrency(value)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-4 flex items-center gap-2">
                <Package size={16} className="text-gray-400 dark:text-gray-500" />
                {t('Top Stocked Products')}
              </h3>
              <div className="space-y-2">
                {inventoryStats.topStocked.map((product, i) => (
                  <div key={product.id} className="flex items-center justify-between p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <span className="text-xs text-gray-400 dark:text-gray-500 w-5">{i + 1}.</span>
                      <span className="text-sm text-gray-700 dark:text-gray-200 truncate">{product.title}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-gray-400 dark:text-gray-500">{product.productType || 'N/A'}</span>
                      <span className="text-sm font-bold text-gray-800 dark:text-gray-100 bg-blue-50 dark:bg-blue-900/30 px-2 py-0.5 rounded">
                        {product.totalInventory.toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {inventoryStats.lowStockVariants.length > 0 && (
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-orange-200 p-5">
              <h3 className="text-sm font-semibold text-orange-700 mb-4 flex items-center gap-2">
                <AlertCircle size={16} />
                {t('Low Stock Alert')} ({inventoryStats.lowStockVariants.length} {t('variants')})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-orange-100">
                      <th className="text-left py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('Product')}</th>
                      <th className="text-left py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('Variant')}</th>
                      <th className="text-left py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('SKU')}</th>
                      <th className="text-right py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('Price')}</th>
                      <th className="text-right py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('Qty')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventoryStats.lowStockVariants.slice(0, 15).map((v, i) => (
                      <tr key={i} className="border-b border-orange-50 hover:bg-orange-50/50 dark:bg-orange-900/30">
                        <td className="py-2 px-3 text-gray-700 dark:text-gray-200">{v.productTitle}</td>
                        <td className="py-2 px-3 text-gray-500 dark:text-gray-400">{v.variantTitle}</td>
                        <td className="py-2 px-3 text-gray-400 dark:text-gray-500 font-mono text-xs">{v.sku || '-'}</td>
                        <td className="py-2 px-3 text-right text-gray-600 dark:text-gray-400">{formatCurrency(v.price)}</td>
                        <td className="py-2 px-3 text-right">
                          <span className="font-bold text-orange-600 bg-orange-100 dark:bg-orange-900/20 px-2 py-0.5 rounded">{v.quantity}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {inventoryStats.lowStockVariants.length > 15 && (
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-3 text-center">
                  {t('Showing')} 15 {t('of')} {inventoryStats.lowStockVariants.length} {t('low stock items')}
                </p>
              )}
            </div>
          )}

          {inventoryStats.outOfStockVariants.length > 0 && (
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-red-200 p-5">
              <h3 className="text-sm font-semibold text-red-700 mb-4 flex items-center gap-2">
                <X size={16} />
                {t('Out of Stock')} ({inventoryStats.outOfStockVariants.length} {t('variants')})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-red-100">
                      <th className="text-left py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('Product')}</th>
                      <th className="text-left py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('Variant')}</th>
                      <th className="text-left py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('SKU')}</th>
                      <th className="text-right py-2 px-3 text-gray-600 dark:text-gray-400 font-medium">{t('Price')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventoryStats.outOfStockVariants.slice(0, 20).map((v, i) => (
                      <tr key={i} className="border-b border-red-50 hover:bg-red-50/50 dark:bg-red-900/30">
                        <td className="py-2 px-3 text-gray-700 dark:text-gray-200">{v.productTitle}</td>
                        <td className="py-2 px-3 text-gray-500 dark:text-gray-400">{v.variantTitle}</td>
                        <td className="py-2 px-3 text-gray-400 dark:text-gray-500 font-mono text-xs">{v.sku || '-'}</td>
                        <td className="py-2 px-3 text-right text-gray-600 dark:text-gray-400">{formatCurrency(v.price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {inventoryStats.outOfStockVariants.length > 20 && (
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-3 text-center">
                  {t('Showing')} 20 {t('of')} {inventoryStats.outOfStockVariants.length} {t('out of stock items')}
                </p>
              )}
            </div>
          )}

          <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-4">{t('Inventory Summary')}</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <p className="text-gray-500 dark:text-gray-400">{t('Products')}</p>
                <p className="font-bold text-gray-800 dark:text-gray-100">{inventoryStats.totalProducts}</p>
              </div>
              <div>
                <p className="text-gray-500 dark:text-gray-400">{t('Variants')}</p>
                <p className="font-bold text-gray-800 dark:text-gray-100">{inventoryStats.totalVariants}</p>
              </div>
              <div>
                <p className="text-gray-500 dark:text-gray-400">{t('Avg. Price')}</p>
                <p className="font-bold text-gray-800 dark:text-gray-100">{formatCurrency(inventoryStats.avgPrice)}</p>
              </div>
              <div>
                <p className="text-gray-500 dark:text-gray-400">{t('Stock Health')}</p>
                <p className="font-bold text-green-600">
                  {((inventoryStats.healthyStock.length / inventoryStats.totalProducts) * 100).toFixed(0)}% {t('healthy')}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'giveaways' && stats && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Total Giveaways')}</p>
              <p className="text-xl font-bold text-gray-800 dark:text-gray-100">{stats.giveawayClients.length}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500">{t('recipients')}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Items Given')}</p>
              <p className="text-xl font-bold text-gray-800 dark:text-gray-100">{stats.giveawayClients.reduce((sum, c) => sum + c.totalItems, 0)}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500">{t('units')}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Opportunity Cost')}</p>
              <p className="text-xl font-bold text-orange-600">{formatCurrency(stats.giveawayClients.reduce((sum, c) => sum + c.totalCost, 0))}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500">{t('retail value')}</p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{t('Avg per Recipient')}</p>
              <p className="text-xl font-bold text-gray-800 dark:text-gray-100">{stats.giveawayClients.length > 0 ? formatCurrency(stats.giveawayClients.reduce((sum, c) => sum + c.totalCost, 0) / stats.giveawayClients.length) : '€0'}</p>
              <p className="text-[10px] text-gray-400 dark:text-gray-500">{t('opportunity cost')}</p>
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-800">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('Giveaways by Department')}</h3>
            </div>
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {stats.giveawayClients.map((client) => (
                <details key={client.recipient} className="group">
                  <summary className="flex items-center justify-between px-5 py-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-orange-100 dark:bg-orange-900/20 rounded-full flex items-center justify-center">
                        <Gift size={14} className="text-orange-600" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{client.recipient}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{client.totalItems} {t('items')}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className="text-sm font-semibold text-orange-600">{formatCurrency(client.totalCost)}</p>
                      <ChevronDown size={14} className="text-gray-400 group-open:rotate-180 transition-transform" />
                    </div>
                  </summary>
                  <div className="px-5 pb-3">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-100 dark:border-gray-800">
                          <th className="text-left px-2 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400">{t('Product')}</th>
                          <th className="text-right px-2 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400">{t('Qty')}</th>
                          <th className="text-right px-2 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400">{t('Opportunity Cost')}</th>
                          <th className="text-left px-2 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400">{t('Authorized By')}</th>
                          <th className="text-left px-2 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400">{t('Detail')}</th>
                          <th className="text-right px-2 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400">{t('Date')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {client.items.map((item, i) => (
                          <tr key={i} className="border-b border-gray-50 dark:border-gray-800/50 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors" onClick={() => setSelectedOrderId(item.orderId)}>
                            <td className="px-2 py-2 text-gray-800 dark:text-gray-100">
                              <div className="flex items-center gap-2">
                                <span>{item.title}</span>
                                <Eye size={12} className="text-gray-400 flex-shrink-0" />
                              </div>
                            </td>
                            <td className="px-2 py-2 text-right text-gray-800 dark:text-gray-100">{item.quantity}</td>
                            <td className="px-2 py-2 text-right text-orange-600">{formatCurrency(item.cost)}</td>
                            <td className="px-2 py-2 text-left text-gray-700 dark:text-gray-300 text-xs">{item.authorizedBy || '—'}</td>
                            <td className="px-2 py-2 text-left text-gray-700 dark:text-gray-300 text-xs break-words max-w-xs">{item.detail || '—'}</td>
                            <td className="px-2 py-2 text-right text-gray-500 dark:text-gray-400 text-xs">{formatDate(item.date)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              ))}
              {stats.giveawayClients.length === 0 && (
                <div className="px-5 py-8 text-center text-gray-500 dark:text-gray-400 text-sm">
                  {t('No giveaways found for this season')}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'community' && rfmData && (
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
      )}

      {selectedCategory && data && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setSelectedCategory(null)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100">{selectedCategory}</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {data.products.filter(p => (p.productType || 'Uncategorized') === selectedCategory).length} {t('products in this category')}
                </p>
              </div>
              <button onClick={() => setSelectedCategory(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
                <X size={20} className="text-gray-500 dark:text-gray-400" />
              </button>
            </div>
            <div className="p-6">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 dark:border-gray-800">
                      <th className="text-left py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Product')}</th>
                      <th className="text-right py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Price')}</th>
                      <th className="text-right py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Inventory')}</th>
                      <th className="text-right py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Value')}</th>
                      <th className="text-center py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.products
                      .filter(p => (p.productType || 'Uncategorized') === selectedCategory)
                      .sort((a, b) => b.totalInventory - a.totalInventory)
                      .map(product => {
                        const inventoryValue = product.variants.reduce((sum, v) => sum + (v.price * v.inventoryQuantity), 0);
                        const avgPrice = product.variants.length > 0 
                          ? product.variants.reduce((sum, v) => sum + v.price, 0) / product.variants.length 
                          : 0;
                        return (
                          <tr key={product.id} className="border-b border-gray-50 hover:bg-gray-50 dark:hover:bg-gray-800">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                {product.images[0] ? (
                                  <img src={product.images[0].src} alt="" className="w-10 h-10 rounded-lg object-cover" />
                                ) : (
                                  <div className="w-10 h-10 bg-gray-100 dark:bg-gray-800 rounded-lg flex items-center justify-center">
                                    <Package size={16} className="text-gray-400 dark:text-gray-500" />
                                  </div>
                                )}
                                <div>
                                  <p className="font-medium text-gray-800 dark:text-gray-100">{product.title}</p>
                                  <p className="text-xs text-gray-400 dark:text-gray-500">{product.variants.length} {product.variants.length !== 1 ? t('variants_plural') : t('variant')}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right text-gray-700 dark:text-gray-200">{formatCurrency(avgPrice)}</td>
                            <td className="py-3 px-4 text-right">
                              <span className={product.totalInventory <= 0 ? 'text-red-600 font-semibold' : product.totalInventory < 10 ? 'text-amber-600' : 'text-gray-800 dark:text-gray-100'}>
                                {product.totalInventory.toLocaleString()}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-medium text-gray-800 dark:text-gray-100">{formatCurrency(inventoryValue)}</td>
                            <td className="py-3 px-4 text-center">
                              {product.totalInventory <= 0 ? (
                                <span className="px-2 py-1 text-xs font-medium bg-red-100 dark:bg-red-900/20 text-red-700 rounded-full">{t('Out of Stock')}</span>
                              ) : product.totalInventory < 10 ? (
                                <span className="px-2 py-1 text-xs font-medium bg-amber-100 dark:bg-amber-900/20 text-amber-700 rounded-full">{t('Low Stock')}</span>
                              ) : (
                                <span className="px-2 py-1 text-xs font-medium bg-green-100 dark:bg-green-900/20 text-green-700 rounded-full">{t('In Stock')}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800 flex justify-between items-center text-sm text-gray-500 dark:text-gray-400">
                <span>
                  {t('Total')}: {data.products.filter(p => (p.productType || 'Uncategorized') === selectedCategory).reduce((sum, p) => sum + p.totalInventory, 0).toLocaleString()} {t('units')}
                </span>
                <span>
                  {t('Value')}: {formatCurrency(data.products.filter(p => (p.productType || 'Uncategorized') === selectedCategory).reduce((sum, p) => sum + p.variants.reduce((vs, v) => vs + v.price * v.inventoryQuantity, 0), 0))}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedProductStats && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setSelectedProductId(null)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100">{t('Product Details')}</h2>
              <button onClick={() => setSelectedProductId(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
                <X size={20} className="text-gray-500 dark:text-gray-400" />
              </button>
            </div>
            <div className="p-6 space-y-6">
              <div className="flex items-start gap-6">
                {selectedProductStats.product.images[0] ? (
                  <img 
                    src={selectedProductStats.product.images[0].src} 
                    alt={selectedProductStats.product.title} 
                    className="w-32 h-32 object-cover rounded-xl"
                  />
                ) : (
                  <div className="w-32 h-32 bg-gray-100 dark:bg-gray-800 rounded-xl flex items-center justify-center">
                    <Package size={40} className="text-gray-400 dark:text-gray-500" />
                  </div>
                )}
                <div className="flex-1">
                  <h3 className="text-lg font-bold text-gray-800 dark:text-gray-100">{selectedProductStats.product.title}</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{t(productFamily(selectedProductStats.product))}</p>
                  {!!selectedProductStats.product.collections?.length && <p className="text-xs text-gray-400 mt-1">
                    {t('Collections')}: {selectedProductStats.product.collections.join(' · ')}
                  </p>}
                  {!!selectedProductStats.product.promotions?.length && <p className="text-xs text-gray-400 mt-1">
                    {t('Promotions')}: {selectedProductStats.product.promotions.join(' · ')}
                  </p>}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
                    <div className="bg-green-50 dark:bg-green-900/30 rounded-lg p-3 text-center">
                      <p className="text-xs text-green-600">{t('Revenue')}</p>
                      <p className="text-lg font-bold text-green-700">{formatCurrency(selectedProductStats.totalRevenue)}</p>
                    </div>
                    <div className="bg-orange-50 dark:bg-orange-900/30 rounded-lg p-3 text-center">
                      <p className="text-xs text-orange-600">{t('Units Sold')}</p>
                      <p className="text-lg font-bold text-orange-700">{selectedProductStats.totalSold}</p>
                    </div>
                    <div className="bg-blue-50 dark:bg-blue-900/30 rounded-lg p-3 text-center">
                      <p className="text-xs text-blue-600">{t('In Stock')}</p>
                      <p className="text-lg font-bold text-blue-700">{selectedProductStats.product.totalInventory}</p>
                    </div>
                    <div className="bg-purple-50 dark:bg-purple-900/30 rounded-lg p-3 text-center">
                      <p className="text-xs text-purple-600">{t('Price')}</p>
                      <p className="text-lg font-bold text-purple-700">
                        {selectedProductStats.product.variants.length === 1
                          ? formatCurrency(selectedProductStats.product.variants[0].price)
                          : `${formatCurrency(Math.min(...selectedProductStats.product.variants.map(v => v.price)))}`
                        }
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {selectedProductStats.product.variants.length > 1 && (
                <div>
                  <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">{t('Variants')}</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedProductStats.product.variants.map(variant => (
                      <div key={variant.id} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
                        <span className="text-sm text-gray-700 dark:text-gray-200">{variant.title}</span>
                        <div className="flex items-center gap-4 text-sm">
                          <span className="font-medium">{formatCurrency(variant.price)}</span>
                          <span className={variant.inventoryQuantity <= 0 ? 'text-red-600' : 'text-gray-500 dark:text-gray-400'}>
                            {variant.inventoryQuantity} {t('in stock')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedProductStats.monthlySales.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">{t('Sales History')}</h4>
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={selectedProductStats.monthlySales}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                      <YAxis tickFormatter={(v) => `€${(v/1).toLocaleString('it-IT', { maximumFractionDigits: 0 })}`} tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(value: number) => [formatCurrency(value), t('Revenue_tooltip')]} />
                      <Bar dataKey="revenue" fill="#ea580c" radius={[4, 4, 0, 0]} name={t('Revenue_tooltip')} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              <div>
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">{t('Recent Purchases')} ({selectedProductStats.orders.length})</h4>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {selectedProductStats.orders.slice(0, 20).map(order => (
                    <div key={order.id} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
                      <div>
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{order.customerName}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{formatDate(order.processedAt)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">
                          {order.purchasedItems.reduce((sum, item) => sum + item.quantity, 0)} {t('units')}
                        </p>
                        <span className={`text-xs px-2 py-0.5 rounded-full ${
                          order.financialStatus === 'paid' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                        }`}>
                          {getPaymentMethod(order)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedCustomerId && selectedCustomerOrders.length > 0 && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setSelectedCustomerId(null)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100">{t('Customer Details')}</h2>
              <button onClick={() => setSelectedCustomerId(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
                <X size={20} className="text-gray-500 dark:text-gray-400" />
              </button>
            </div>
            <div className="p-6 space-y-6">
              <div className="flex items-start gap-6">
                <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900/20 rounded-full flex items-center justify-center">
                  <Users size={28} className="text-blue-600" />
                </div>
                <div className="flex-1">
                  <h3 className="text-lg font-bold text-gray-800 dark:text-gray-100">
                    {selectedCustomer ? `${selectedCustomer.firstName} ${selectedCustomer.lastName}` : selectedCustomerOrders[0]?.customerName || t('Guest')}
                  </h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{selectedCustomer?.email || t('Guest')}</p>
                  {selectedCustomer?.tags && selectedCustomer.tags.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {selectedCustomer.tags.map((tag, i) => (
                        <span key={i} className="px-2 py-1 bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded text-xs">{tag}</span>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4">
                    <div className="bg-green-50 dark:bg-green-900/30 rounded-lg p-3 text-center">
                      <p className="text-xs text-green-600">{t('Total Spent')}</p>
                      <p className="text-lg font-bold text-green-700">
                        {formatCurrency(selectedCustomerOrders.filter(isMerchSale).reduce((sum, o) => sum + o.totalPrice - (o.totalTax || 0), 0))}
                      </p>
                    </div>
                    <div className="bg-orange-50 dark:bg-orange-900/30 rounded-lg p-3 text-center">
                      <p className="text-xs text-orange-600">{t('Orders')}</p>
                      <p className="text-lg font-bold text-orange-700">{selectedCustomerOrders.filter(isMerchSale).length}</p>
                    </div>
                    <div className="bg-blue-50 dark:bg-blue-900/30 rounded-lg p-3 text-center">
                      <p className="text-xs text-blue-600">{t('This Season')}</p>
                      <p className="text-lg font-bold text-blue-700">{selectedCustomerOrders.length}</p>
                    </div>
                    <div className="bg-purple-50 dark:bg-purple-900/30 rounded-lg p-3 text-center">
                      <p className="text-xs text-purple-600">{t('Member Since')}</p>
                      <p className="text-sm font-bold text-purple-700">
                        {selectedCustomer ? formatDate(selectedCustomer.createdAt) : formatDate(selectedCustomerOrders[selectedCustomerOrders.length - 1]?.processedAt || '')}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">{t('Purchase History')} ({selectedCustomerOrders.length})</h4>
                <div className="space-y-3 max-h-96 overflow-y-auto">
                  {selectedCustomerOrders.map(order => (
                    <div key={order.id} className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4">
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <button
                            type="button"
                            onClick={() => setSelectedOrderId(order.id)}
                            className="text-sm font-medium text-gray-800 dark:text-gray-100 hover:text-orange-600 inline-flex items-center gap-2"
                          >
                            {t('Order')} #{order.orderNumber}
                            <Eye size={14} />
                          </button>
                          <p className="text-xs text-gray-500 dark:text-gray-400">{formatDate(order.processedAt)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold text-green-600">{formatCurrency(order.totalPrice - (order.totalTax || 0))}</p>
                          <span className={`text-xs px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                            order.financialStatus === 'paid' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                          }`}>
                            <CreditCard size={10} />
                            {getPaymentMethod(order)}
                          </span>
                        </div>
                      </div>
                      <div className="space-y-1">
                        {order.lineItems.map((item, i) => (
                          <div key={i} className="flex items-center justify-between text-sm">
                            <span className="text-gray-600 dark:text-gray-400">{item.title}</span>
                            <span className="text-gray-800 dark:text-gray-100">{item.quantity} x {formatCurrency(item.price)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setSelectedOrderId(null)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100">{t('Order')} #{selectedOrder.orderNumber}</h2>
              <button onClick={() => setSelectedOrderId(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
                <X size={20} className="text-gray-500 dark:text-gray-400" />
              </button>
            </div>
            <div className="p-6 space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('Customer')}</p>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{selectedOrder.customerName}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{selectedOrder.customerEmail}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('Date')}</p>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{formatDate(selectedOrder.processedAt)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('Payment Method')}</p>
                  <span className={`text-sm px-2 py-1 rounded-full inline-flex items-center gap-1 ${
                    selectedOrder.financialStatus === 'paid' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' : 'bg-amber-100 dark:bg-amber-900/20 text-amber-700'
                  }`}>
                    <CreditCard size={12} />
                    {getPaymentMethod(selectedOrder)}
                  </span>
                </div>
                <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('Fulfillment')}</p>
                  <span className={`text-sm px-2 py-1 rounded-full ${
                    selectedOrder.fulfillmentStatus === 'fulfilled' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' :
                    selectedOrder.fulfillmentStatus === 'partial' ? 'bg-amber-100 dark:bg-amber-900/20 text-amber-700' :
                    'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400'
                  }`}>
                    {selectedOrder.fulfillmentStatus || t('Unfulfilled')}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">{t('Items')} ({selectedOrder.itemCount})</h4>
                <div className="space-y-2">
                  {selectedOrder.lineItems.map((item, i) => (
                    <div key={i} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
                      <div>
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{item.title}</p>
                        {item.sku && <p className="text-xs text-gray-500 dark:text-gray-400">{t('SKU')}: {item.sku}</p>}
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{item.quantity} x {formatCurrency(item.price)}</p>
                        <p className="text-sm font-bold text-green-600">{formatCurrency(item.price * item.quantity)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-lg font-semibold text-gray-800 dark:text-gray-100">{t('Total')}</span>
                  <span className="text-xl font-bold text-green-600">{formatCurrency(selectedOrder.totalPrice - (selectedOrder.totalTax || 0))}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MerchandisingView;
