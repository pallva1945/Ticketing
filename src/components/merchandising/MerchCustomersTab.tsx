import React, { useMemo, useState, useCallback } from 'react';
import { Search, Eye, ArrowUp, ArrowDown, X, Users, CreditCard } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { isMerchSale } from '../../types/merchandising';
import type { MerchCustomer, MerchOrder } from '../../types/merchandising';
import { formatMerchDate } from '../../utils/merchandisingDate';
import { merchCustomerKey } from '../../utils/merchandisingCustomers';
import { formatMerchCurrency as formatCurrency } from './merchFormat';

type SortDirection = 'asc' | 'desc' | null;
type SortConfig<T extends string> = { key: T; direction: SortDirection };

/**
 * Merchandising customer list, moved unchanged from the Merchandising page to the CRM:
 * customers = buildMerchCustomers(customers, orders) of the page's snapshot (same 2026/27 product
 * scope), spend = sales (isMerchSale) totalPrice − totalTax. Clicking a row opens its purchase history.
 */
export const MerchCustomersTab: React.FC<{ customers: MerchCustomer[]; orders: MerchOrder[] }> = ({ customers, orders }) => {
  const { t, language } = useLanguage();
  const formatDate = useCallback((dateStr: string) => formatMerchDate(dateStr, language), [language]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customersLimit, setCustomersLimit] = useState(50);
  const [customerSort, setCustomerSort] = useState<SortConfig<'name' | 'email' | 'ordersCount' | 'totalSpent' | 'createdAt'>>({ key: 'totalSpent', direction: 'desc' });
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);

  const handleSort = <T extends string>(currentSort: SortConfig<T>, key: T, setSort: React.Dispatch<React.SetStateAction<SortConfig<T>>>) => {
    if (currentSort.key === key) {
      const nextDir = currentSort.direction === 'asc' ? 'desc' : currentSort.direction === 'desc' ? null : 'asc';
      setSort({ key, direction: nextDir });
    } else {
      setSort({ key, direction: 'asc' });
    }
  };

  const SortableHeader = ({ label, sortKey, currentSort, onSort, align = 'left' }: { label: string; sortKey: string; currentSort: { key: string; direction: SortDirection }; onSort: () => void; align?: 'left' | 'right' | 'center' }) => (
    <th className={`text-${align} px-4 py-3 font-semibold text-gray-700 dark:text-gray-200 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 select-none`} onClick={onSort}>
      <div className={`flex items-center gap-1 ${align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : ''}`}>
        {label}
        {currentSort.key === sortKey && currentSort.direction && (currentSort.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </div>
    </th>
  );

  const filteredCustomers = useMemo(() => {
    let result = customers;
    if (customerSearch.trim()) {
      const searchWords = customerSearch.toLowerCase().trim().split(/\s+/).filter(w => w.length > 0);
      result = result.filter(c => {
        const fullName = `${c.firstName || ''} ${c.lastName || ''}`.toLowerCase();
        const searchableText = `${fullName} ${(c.email || '').toLowerCase()} ${(c.tags || []).join(' ').toLowerCase()} ${(c.nameAliases || []).join(' ').toLowerCase()}`;
        return searchWords.every(word => searchableText.includes(word));
      });
    }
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
  }, [customers, customerSearch, customerSort]);

  const selectedCustomer = selectedCustomerId ? customers.find(c => c.id === selectedCustomerId) : null;
  const selectedOrders = useMemo(() => selectedCustomerId
    ? orders.filter(o => merchCustomerKey(o) === selectedCustomerId).sort((a, b) => new Date(b.processedAt).getTime() - new Date(a.processedAt).getTime())
    : [], [orders, selectedCustomerId]);
  const sales = selectedOrders.filter(isMerchSale);

  return (
    <>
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

      {selectedCustomerId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setSelectedCustomerId(null)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="sticky top-0 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/20 rounded-full flex items-center justify-center"><Users size={18} className="text-blue-600" /></div>
                <div>
                  <h2 className="text-lg font-bold text-gray-800 dark:text-gray-100">{selectedCustomer ? `${selectedCustomer.firstName} ${selectedCustomer.lastName}` : selectedOrders[0]?.customerName || t('Guest')}</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{selectedCustomer?.email || t('Guest')}</p>
                </div>
              </div>
              <button onClick={() => setSelectedCustomerId(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"><X size={20} className="text-gray-500 dark:text-gray-400" /></button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-green-50 dark:bg-green-900/30 rounded-lg p-3 text-center">
                  <p className="text-xs text-green-600">{t('Total Spent')}</p>
                  <p className="text-lg font-bold text-green-700">{formatCurrency(sales.reduce((sum, o) => sum + o.totalPrice - (o.totalTax || 0), 0))}</p>
                </div>
                <div className="bg-orange-50 dark:bg-orange-900/30 rounded-lg p-3 text-center">
                  <p className="text-xs text-orange-600">{t('Orders')}</p>
                  <p className="text-lg font-bold text-orange-700">{sales.length}</p>
                </div>
                <div className="bg-purple-50 dark:bg-purple-900/30 rounded-lg p-3 text-center">
                  <p className="text-xs text-purple-600">{t('Member Since')}</p>
                  <p className="text-sm font-bold text-purple-700">{selectedCustomer ? formatDate(selectedCustomer.createdAt) : formatDate(selectedOrders[selectedOrders.length - 1]?.processedAt || '')}</p>
                </div>
              </div>
              <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('Purchase History')} ({selectedOrders.length})</h4>
              <div className="space-y-3">
                {selectedOrders.map(order => (
                  <div key={order.id} className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{t('Order')} #{order.orderNumber}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{formatDate(order.processedAt)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-green-600">{formatCurrency(order.totalPrice - (order.totalTax || 0))}</p>
                        <span className="text-xs px-2 py-0.5 rounded-full inline-flex items-center gap-1 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"><CreditCard size={10} />{order.paymentMethod || 'Unknown'}</span>
                      </div>
                    </div>
                    {order.lineItems.map((item, i) => (
                      <div key={i} className="flex items-center justify-between text-sm">
                        <span className="text-gray-600 dark:text-gray-400">{item.title}</span>
                        <span className="text-gray-800 dark:text-gray-100">{item.quantity} x {formatCurrency(item.price)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
