import React, { useEffect, useState } from 'react';
import { ArrowLeft, Home, Lock } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useBk } from '../bookkeeping/useBk';
import { ReportButton, useFinanceReport } from './FinanceBits';
import type { BsResponse, CfResponse, PlResponse } from './financeApi';
import { PlTab } from './PlTab';
import { BsTab } from './BsTab';
import { XShopCosts } from './XShopCosts';
import { CfTab } from './CfTab';

export type FinanceTab = 'pl' | 'bs' | 'cf' | 'cogs';
const TABS: { id: FinanceTab; label: string }[] = [
  { id: 'pl', label: 'P&L' }, { id: 'bs', label: 'Balance sheet' }, { id: 'cf', label: 'Cash flow' }, { id: 'cogs', label: 'COGS' },
];

/** `#finance`, `#finance?tab=bs`, `#finance?tab=cf`. */
export const parseFinanceTab = (hash: string): FinanceTab => {
  const tab = new URLSearchParams(hash.replace(/^#?finance\??/, '')).get('tab');
  return tab === 'bs' || tab === 'cf' || tab === 'cogs' ? tab : 'pl';
};

/** Restricted Finance section: P&L, balance sheet and cash flow, read-only. */
export const FinancePage: React.FC<{ onBack: () => void; onHome: () => void; dataStatus?: React.ReactNode }> = ({ onBack, onHome, dataStatus }) => {
  const { theme, toggleTheme } = useTheme();
  const { language, toggleLanguage } = useLanguage();
  const isDark = theme === 'dark';
  const bk = useBk();
  const { t } = bk;
  const [tab, setTab] = useState<FinanceTab>(() => parseFinanceTab(window.location.hash));
  useEffect(() => {
    const onHash = () => { if (/^#finance(\?|$)/.test(window.location.hash)) setTab(parseFinanceTab(window.location.hash)); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const choose = (id: FinanceTab) => {
    setTab(id);
    const next = id === 'pl' ? '#finance' : `#finance?tab=${id}`;
    if (window.location.hash !== next) window.history.replaceState(null, '', next);
  };

  // Each report loads the first time its tab is opened, then stays in memory while the page is open.
  const [opened, setOpened] = useState<Set<FinanceTab>>(() => new Set([tab]));
  useEffect(() => { setOpened(prev => (prev.has(tab) ? prev : new Set(prev).add(tab))); }, [tab]);
  const pl = useFinanceReport<PlResponse>('/pl', opened.has('pl') || tab === 'pl');
  const bs = useFinanceReport<BsResponse>('/bs', opened.has('bs') || tab === 'bs');
  const cf = useFinanceReport<CfResponse>('/cf', opened.has('cf') || tab === 'cf');

  const headerBtn = 'rounded-lg border border-gray-200 bg-white p-2 text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800';
  return (
    <div className={isDark ? 'dark' : ''}>
      <div className="min-h-screen bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
        <div className="mx-auto max-w-[1600px] px-4 sm:px-6">
          <header className="flex items-center justify-between gap-4 pb-4 pt-6">
            <div className="flex min-w-0 items-center gap-3">
              <button onClick={onBack} aria-label={t('Back to Financial Center')} title={t('Back to Financial Center')} className="rounded-lg p-2 text-gray-500 transition-colors duration-150 hover:bg-gray-200/60 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-white"><ArrowLeft size={18} /></button>
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight">{t('Finance')}</h1>
                  <span className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:border-gray-700 dark:text-gray-400"><Lock size={11} />{t('Restricted')}</span>
                </div>
                <p className="text-sm text-gray-500">{t("P&L: management ledger (closed months). Balance sheet and cash flow: accountant's books, not yet adjusted.")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ReportButton bk={bk} />
              <button onClick={toggleLanguage} className={`${headerBtn} px-2.5 text-xs font-medium`}>{language === 'en' ? 'IT' : 'EN'}</button>
              <button onClick={toggleTheme} aria-label={t('Toggle theme')} className={headerBtn}>
                {isDark ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" /></svg>
                  : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>}
              </button>
              <button onClick={onHome} aria-label={t('Home')} className={headerBtn}><Home size={16} /></button>
            </div>
          </header>
          {dataStatus}

          <nav role="tablist" className="flex overflow-x-auto gap-6 border-b border-gray-200 dark:border-gray-800">
            {TABS.map(({ id, label }) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => choose(id)}
                className={`relative whitespace-nowrap px-1 pb-3 pt-1 text-sm font-medium transition-colors duration-150 ${tab === id ? 'text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-300'}`}>
                {t(label)}
                <span className={`absolute inset-x-0 -bottom-px h-0.5 rounded-full transition-opacity duration-150 ${tab === id ? 'bg-gray-900 opacity-100 dark:bg-white' : 'opacity-0'}`} />
              </button>
            ))}
          </nav>

          {tab === 'cogs' && <XShopCosts bk={bk} />}
          {tab === 'pl' && <PlTab bk={bk} report={pl} />}
          {tab === 'bs' && <BsTab bk={bk} report={bs} />}
          {tab === 'cf' && <CfTab bk={bk} report={cf} />}
        </div>
      </div>
    </div>
  );
};
