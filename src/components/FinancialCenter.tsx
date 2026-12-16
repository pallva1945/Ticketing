import React from 'react';
import { TrendingUp, TrendingDown, BarChart3, ArrowRight, Lock, Shield, Target, BookOpenCheck, Landmark, Users } from 'lucide-react';
import { useCRMAccess } from './crm/useCRMAccess';
import { useBookkeepingAccess } from './bookkeeping/useBookkeepingAccess';
import { useFinanceAccess } from './finance/useFinanceAccess';
import { useBk } from './bookkeeping/useBk';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { PV_LOGO_URL } from '../constants';

interface FinancialCenterProps {
  onNavigate: (section: string) => void;
  onHome?: () => void;
}

export const FinancialCenter: React.FC<FinancialCenterProps> = ({ onNavigate, onHome }) => {
  const { theme, toggleTheme } = useTheme();
  const { language, toggleLanguage, t } = useLanguage();
  const isDark = theme === 'dark';
  const bookkeeping = useBookkeepingAccess();
  const finance = useFinanceAccess();
  const crm = useCRMAccess();
  const accessLoading = bookkeeping === 'loading' || finance === 'loading' || crm === 'loading';
  const bk = useBk();

  const sections: { id: string; title: string; description: string; icon: any; color: string; iconBg: string; iconColor: string; available: boolean; restricted?: boolean }[] = [
    {
      id: 'revenue',
      title: t('Revenue Center'),
      description: t('Track all revenue streams including ticketing, sponsorship, merchandising, game day operations, and more.'),
      icon: TrendingUp,
      color: 'from-green-500 to-emerald-600',
      iconBg: 'bg-green-100 dark:bg-green-900/30',
      iconColor: 'text-green-600',
      available: true,
    },
    {
      id: 'cost',
      title: t('Cost Center'),
      description: t('Monitor and analyze operational costs, player salaries, facility expenses, and budget allocation.'),
      icon: TrendingDown,
      color: 'from-red-500 to-rose-600',
      iconBg: 'bg-red-100 dark:bg-red-900/30',
      iconColor: 'text-red-600',
      available: true,
    },
    {
      id: 'pnl',
      title: t('Verticals P&Ls'),
      description: t('Profit and loss analysis by business vertical — ticketing, sponsorship, merchandising, venue ops, and more.'),
      icon: BarChart3,
      color: 'from-blue-500 to-indigo-600',
      iconBg: 'bg-blue-100 dark:bg-blue-900/30',
      iconColor: 'text-blue-600',
      available: true,
    },
    {
      id: 'cost-control',
      title: t('Cost Control'),
      description: t('Track energy consumption, vehicle costs, and search accounting transactions across all cost units.'),
      icon: Shield,
      color: 'from-purple-500 to-violet-600',
      iconBg: 'bg-purple-100 dark:bg-purple-900/30',
      iconColor: 'text-purple-600',
      available: true,
    },
    {
      id: 'five-year',
      title: t('5 Year Financial Plan'),
      description: t('Long-term financial projections, revenue targets, and strategic budget planning across five seasons.'),
      icon: Target,
      color: 'from-amber-500 to-orange-600',
      iconBg: 'bg-amber-100 dark:bg-amber-900/30',
      iconColor: 'text-amber-600',
      available: true,
    },
    ...(crm !== 'loading' && crm.length > 0 ? [{
      id: 'crm',
      title: 'CRM',
      description: language === 'it' ? 'Persone e aziende collegate tra le fonti CRM autorizzate.' : 'People and companies across your permitted CRM sources.',
      icon: Users,
      color: 'from-teal-500 to-cyan-600',
      iconBg: 'bg-teal-100 dark:bg-teal-900/30',
      iconColor: 'text-teal-600',
      available: true,
    }] : []),
    ...(bookkeeping === 'allowed' ? [{
      id: 'bookkeeping',
      title: bk.t('Bookkeeping'),
      description: bk.t('Review every journal movement and search purchases, expenses and invoices.'),
      icon: BookOpenCheck,
      color: 'from-slate-500 to-slate-700',
      iconBg: 'bg-slate-100 dark:bg-slate-800/60',
      iconColor: 'text-slate-600 dark:text-slate-300',
      available: true,
      restricted: true,
    }] : []),
    ...(finance === 'allowed' ? [{
      id: 'finance',
      title: bk.t('Finance'),
      description: bk.t('P&L, balance sheet and cash flow, month by month and year to date against the budget.'),
      icon: Landmark,
      color: 'from-slate-500 to-slate-700',
      iconBg: 'bg-slate-100 dark:bg-slate-800/60',
      iconColor: 'text-slate-600 dark:text-slate-300',
      available: true,
      restricted: true,
    }] : []),
  ];

  const cardWidth = sections.length > 6
    ? 'w-[calc((100%-1rem)/2)] md:w-[calc((100%-2rem)/3)] lg:w-[calc((100%-4.5rem)/4)]'
    : sections.length > 5
      ? 'w-[calc((100%-1rem)/2)] md:w-[calc((100%-2rem)/3)] lg:w-[calc((100%-3rem)/3)]'
      : 'w-[calc((100%-1rem)/2)] md:w-[calc((100%-2rem)/3)] lg:w-[calc((100%-6rem)/5)]';

  return (
    <div className={`min-h-screen ${isDark ? 'dark bg-gray-950' : 'bg-gray-50'}`}>
      <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
        <button
          onClick={toggleLanguage}
          className="px-3 py-2 rounded-lg text-sm font-medium bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-sm"
        >
          {language === 'en' ? '🇮🇹 IT' : '🇬🇧 EN'}
        </button>
        <button
          onClick={toggleTheme}
          className="p-2 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-sm"
        >
          {isDark ? (
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
          ) : (
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
          )}
        </button>
        {onHome && (
          <button
            onClick={onHome}
            className="p-2 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-sm"
            title="Home"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
          </button>
        )}
      </div>

      <div className="max-w-6xl mx-auto px-4 py-16 sm:py-24">
        <div className="text-center mb-16">
          <div className="flex items-center justify-center mb-6">
            <button onClick={() => onNavigate('hub')} className="hover:opacity-70 transition-opacity">
              <img src={PV_LOGO_URL} alt="Pallacanestro Varese" className="w-20 h-20 object-contain" />
            </button>
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold text-gray-900 dark:text-white mb-3 tracking-tight">
            PV Internal Portal
          </h1>
          <p className="text-lg text-gray-500 dark:text-gray-400 max-w-2xl mx-auto">
            {t('Comprehensive financial intelligence for Pallacanestro Varese')}
          </p>
        </div>

        {/* Wait for the access answer so the grid appears once, already with its final number of cards. */}
        <div aria-busy={accessLoading} className={`flex flex-wrap justify-center gap-4 lg:gap-6 transition-opacity duration-300 ${accessLoading ? 'invisible opacity-0' : 'opacity-100'}`}>
          {/* 2 / 3 / 4 per row for 7–8 cards, 3 per row for 6, 5 for 5; incomplete rows are centred. */}
          {sections.map((section) => {
            const Icon = section.icon;
            return (
              <button
                key={section.id}
                onClick={() => section.available ? onNavigate(section.id) : null}
                disabled={!section.available}
                className={`group relative text-left rounded-2xl border transition-all duration-300 overflow-hidden ${cardWidth} ${
                  section.available
                    ? 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 hover:shadow-xl cursor-pointer'
                    : 'bg-gray-100 dark:bg-gray-900/50 border-gray-200 dark:border-gray-800/50 cursor-not-allowed opacity-60'
                }`}
              >
                <div className="p-5 sm:p-8">
                  <div className="flex items-center justify-between mb-6">
                    <div className={`w-14 h-14 rounded-xl ${section.iconBg} flex items-center justify-center`}>
                      <Icon size={28} className={section.iconColor} />
                    </div>
                    {section.restricted ? (
                      <div className="flex items-center gap-1.5 rounded-full border border-gray-200 dark:border-gray-700 px-2 py-0.5 text-gray-500 dark:text-gray-400">
                        <Lock size={12} />
                        <span className="text-[11px] font-medium">{bk.t('Restricted')}</span>
                      </div>
                    ) : section.available ? (
                      <ArrowRight size={20} className="text-gray-300 dark:text-gray-600 group-hover:text-gray-500 dark:group-hover:text-gray-400 group-hover:translate-x-1 transition-all" />
                    ) : (
                      <div className="flex items-center gap-1.5 text-gray-400 dark:text-gray-600">
                        <Lock size={14} />
                        <span className="text-xs font-medium">{t('Coming Soon')}</span>
                      </div>
                    )}
                  </div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                    {section.title}
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
                    {section.description}
                  </p>
                </div>
                {section.available && (
                  <div className={`h-1 bg-gradient-to-r ${section.color} opacity-0 group-hover:opacity-100 transition-opacity`} />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-16 text-center">
          <p className="text-xs text-gray-400 dark:text-gray-600">
            Pallacanestro Varese &middot; {t('Season')} 2026/27
          </p>
        </div>
      </div>
    </div>
  );
};
