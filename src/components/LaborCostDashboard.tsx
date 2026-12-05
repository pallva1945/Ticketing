import React from 'react';
import { HardHat, Euro, Users, TrendingUp } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from 'recharts';
import { useLanguage } from '../contexts/LanguageContext';
import { financePeriodLabel } from '../utils/financeLedgerClient';
import type { LaborFinancials } from '../utils/costFinancials';

const currency = (value: number) => `€${value.toLocaleString('it-IT', { maximumFractionDigits: 0 })}`;
const COLORS = ['#ef4444', '#f97316', '#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#e11d48', '#06b6d4', '#64748b'];

/** The prop contains department aggregates only; no person-level data is requested by this component. */
export const LaborCostDashboard: React.FC<{ financials: LaborFinancials }> = ({ financials }) => {
  const { t } = useLanguage();
  const { totals, departments } = financials.data;
  const sorted = [...departments].sort((a, b) => b.total - a.total)
    .map((department, index) => ({ ...department, color: COLORS[index % COLORS.length] }));
  const structure = [
    { name: t('Net Salary'), value: totals.netSalary, color: '#ef4444' },
    { name: t('Taxes'), value: totals.taxes, color: '#f97316' },
    { name: t('Employee Related Cost'), value: totals.relatedCost, color: '#3b82f6' },
  ];
  const cardClass = 'rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5';
  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center gap-3">
        <div className="p-2.5 bg-orange-100 dark:bg-orange-900/20 rounded-xl"><HardHat className="text-orange-600" size={22} /></div>
        <div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('Labor')} — {t('Cost Structure')}</h2>
          <p className="text-xs text-gray-500">{financePeriodLabel(financials.periods)} · PV {(financials.data.pvShare * 100).toFixed(1)}% · YTD {financials.months}/12</p>
        </div>
        <span className="ml-auto text-[10px] text-emerald-600">Labor Financials sheet</span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Labor Cost', value: currency(totals.total), icon: Euro },
          { label: 'Headcount', value: totals.headcount.toString(), icon: Users },
          { label: 'Departments', value: departments.length.toString(), icon: HardHat },
          { label: 'Average Cost per Employee', value: totals.headcount ? currency(totals.total / totals.headcount) : '—', icon: TrendingUp },
        ].map(card => (
          <div key={card.label} className={cardClass}>
            <card.icon size={18} className="text-orange-500 mb-2" />
            <p className="text-xs text-gray-500">{t(card.label)}</p>
            <p className="text-xl font-bold text-gray-900 dark:text-white">{card.value}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className={cardClass}>
          <h3 className="font-semibold text-gray-800 dark:text-white mb-4">{t('Department Costs')}</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={sorted} layout="vertical" margin={{ left: 10, right: 20 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" tickFormatter={value => `${Math.round(value / 1000)}k`} />
              <YAxis type="category" dataKey="department" width={90} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(value: number) => currency(value)} />
              <Bar dataKey="total" name={t('Total')} radius={[0, 4, 4, 0]}>
                {sorted.map(department => <Cell key={department.department} fill={department.color} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className={cardClass}>
          <h3 className="font-semibold text-gray-800 dark:text-white mb-4">{t('Cost Structure')}</h3>
          <ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie data={structure.filter(item => item.value > 0)} dataKey="value" nameKey="name" innerRadius={65} outerRadius={95}>
                {structure.filter(item => item.value > 0).map(item => <Cell key={item.name} fill={item.color} />)}
              </Pie>
              <Tooltip formatter={(value: number) => currency(value)} />
            </PieChart>
          </ResponsiveContainer>
          {structure.map(item => <div key={item.name} className="flex justify-between text-xs text-gray-500 py-1"><span>{item.name}</span><span>{currency(item.value)}</span></div>)}
        </div>
      </div>
      <div className={cardClass}>
        <h3 className="font-semibold text-gray-800 dark:text-white mb-4">{t('Department Breakdown')} · PV YTD</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-gray-500 border-b dark:border-gray-800">
              {['Department', 'Headcount', 'Net Salary', 'Taxes', 'Related Costs', 'Total'].map((label, index) => <th key={label} className={`p-3 ${index ? 'text-right' : 'text-left'}`}>{t(label)}</th>)}
            </tr></thead>
            <tbody>
              {sorted.map(department => <tr key={department.department} className="border-b border-gray-100 dark:border-gray-800 text-gray-700 dark:text-gray-300">
                <td className="p-3">{t(department.department)}</td><td className="p-3 text-right">{department.headcount}</td>
                {[department.netSalary, department.taxes, department.relatedCost, department.total].map((value, index) => <td key={index} className="p-3 text-right tabular-nums whitespace-nowrap">{currency(value)}</td>)}
              </tr>)}
              <tr className="font-bold text-gray-900 dark:text-white"><td className="p-3">{t('Total')}</td><td className="p-3 text-right">{totals.headcount}</td>
                {[totals.netSalary, totals.taxes, totals.relatedCost, totals.total].map((value, index) => <td key={index} className="p-3 text-right tabular-nums whitespace-nowrap">{currency(value)}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[10px] text-gray-400 mt-3">PV allocation × {financials.months}/12. {t('Professional Services')} {t('is included in General & Administrative, not Labor.')}</p>
      </div>
    </div>
  );
};
