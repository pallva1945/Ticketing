import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, Users, LayoutDashboard, Ticket, ShoppingBag, BadgeCheck, GraduationCap, Building2, ConciergeBell, Briefcase, Lock } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { PV_LOGO_URL } from '../../constants';
import type { CRMLiveSourceId } from '../../crm/types';
import { sourceDef } from '../../crm/sources/registry';
import { useCRMAccess } from './useCRMAccess';
import { crmHash, readCRMHash, type CRMHashState, type CRMTab } from './api';
import { OverviewTab } from './OverviewTab';
import { PeopleTab } from './PeopleTab';
import { PersonDrawer } from './PersonDrawer';

// Source tabs load their (large) data only when opened.
const HospitalityTab = lazy(() => import('./HospitalityTab'));
const CompaniesTab = lazy(() => import('./CompaniesTab'));
const SponsorsTab = lazy(() => import('./SponsorsTab'));
const SchoolCupTab = lazy(() => import('./ProgramPanels').then(m => ({ default: m.SchoolCupTab })));
const TicketingCRMTab = lazy(() => import('./TicketingCRMTab').then(m => ({ default: m.TicketingCRMTab })));
const MerchandisingCRMTab = lazy(() => import('./MerchandisingCRMTab').then(m => ({ default: m.MerchandisingCRMTab })));
const MembershipTab = lazy(() => import('./MembershipCRMTab').then(m => ({ default: m.MembershipCRMTab })));

/**
 * #crm — one customer database across the live sources (Ticketing, Merchandising, Membership;
 * F&B and TV are planned). Unified figures include only the sources the user may see.
 */
export const CRMHub: React.FC<{ onBack: () => void; onHome: () => void }> = ({ onBack, onHome }) => {
  const { theme, toggleTheme } = useTheme();
  const { language, toggleLanguage, t } = useLanguage();
  const isDark = theme === 'dark';
  const access = useCRMAccess();
  const [state, setState] = useState<CRMHashState>(() => readCRMHash());

  useEffect(() => {
    const onHash = () => { if (window.location.hash.startsWith('#crm')) setState(readCRMHash()); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const update = useCallback((patch: Partial<CRMHashState>) => {
    setState(prev => {
      const next = { ...prev, ...patch };
      const hash = crmHash(next);
      if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
      return next;
    });
  }, []);

  const sourceLabel = useCallback((id: string) => t(sourceDef(id)?.label ?? id), [t]);
  const visible: CRMLiveSourceId[] = access === 'loading' ? [] : access;

  const tabs: { id: CRMTab; label: string; icon: React.ElementType; needs?: CRMLiveSourceId }[] = [
    { id: 'overview', label: t('Overview'), icon: LayoutDashboard },
    { id: 'people', label: t('People'), icon: Users },
    { id: 'ticketing', label: t('Ticketing'), icon: Ticket, needs: 'ticketing' },
    { id: 'merchandising', label: t('Merchandising'), icon: ShoppingBag, needs: 'merchandising' },
    { id: 'membership', label: t('Membership'), icon: BadgeCheck, needs: 'membership' },
    { id: 'sponsorship', label: 'Sponsors', icon: Building2, needs: 'sponsorship' },
    { id: 'companies', label: t('Companies'), icon: Briefcase },
    { id: 'hospitality', label: 'Hospitality', icon: ConciergeBell, needs:'hospitality' },
    { id: 'schoolCup', label: 'School Cup', icon: GraduationCap, needs: 'schoolCup' },
  ];
  const shownTabs = tabs.filter(tab => tab.id === 'companies' ? visible.includes('sponsorship') && visible.includes('ticketing') && visible.includes('hospitality') : !tab.needs || visible.includes(tab.needs));
  const activeTab = shownTabs.some(tab => tab.id === state.tab) ? state.tab : 'overview';

  return (
    <div className={`min-h-screen ${isDark ? 'dark bg-gray-950 text-gray-100' : 'bg-gray-50 text-gray-900'}`}>
      <div className="sticky top-0 z-30 backdrop-blur-xl border-b" style={{ borderColor: isDark ? '#1f2937' : '#e5e7eb', backgroundColor: isDark ? 'rgba(3,7,18,0.85)' : 'rgba(249,250,251,0.85)' }}>
        <div className="max-w-[1400px] mx-auto px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={onBack} aria-label={t('Back')} className={`p-2 rounded-lg transition-colors ${isDark ? 'hover:bg-gray-800' : 'hover:bg-gray-200'}`}><ArrowLeft size={18} /></button>
            <img src={PV_LOGO_URL} alt="PV" className="w-8 h-8 object-contain" />
            <div>
              <h1 className="text-sm font-bold">CRM</h1>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">{visible.map(sourceLabel).join(' · ')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={toggleLanguage} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300">{language === 'en' ? '🇮🇹 IT' : '🇬🇧 EN'}</button>
            <button onClick={toggleTheme} aria-label="theme" className="p-1.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300">
              {isDark
                ? <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
                : <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>}
            </button>
            <button onClick={onHome} title="Home" className="p-1.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-[1400px] mx-auto px-4 py-6 space-y-5">
        {access === 'loading' && <div className="flex items-center justify-center gap-2 py-24 text-sm text-gray-500"><Loader2 size={16} className="animate-spin" /> {t('Loading...')}</div>}
        {access !== 'loading' && !access.length && (
          <div className="mx-auto max-w-md text-center py-24">
            <Lock size={28} className="mx-auto text-gray-400 mb-3" />
            <p className="text-sm text-gray-600 dark:text-gray-300">{t('You do not have access to any customer source. Ask an administrator for Ticketing or Merchandising access.')}</p>
          </div>
        )}
        {access !== 'loading' && access.length > 0 && <>
          <div className="flex flex-wrap items-center gap-2">
            {shownTabs.map(tab => (
              <button key={tab.id} onClick={() => update({ tab: tab.id })}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeTab === tab.id ? 'bg-teal-600 text-white' : 'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
                <tab.icon size={14} />{tab.label}
              </button>
            ))}
          </div>
          {(activeTab === 'overview' || activeTab === 'people') && <p className="text-xs text-gray-500 dark:text-gray-400">
            {t('Unified figures include only the sources you can see')}: {visible.map(sourceLabel).join(', ')}.
          </p>}

          {activeTab === 'overview' && <OverviewTab state={state} onChange={update} sourceLabel={sourceLabel} />}
          {activeTab === 'people' && <PeopleTab state={state} visible={visible} onChange={update} sourceLabel={sourceLabel} />}
          <Suspense fallback={<div className="flex items-center justify-center gap-2 py-24 text-sm text-gray-500"><Loader2 size={16} className="animate-spin" /> {t('Loading...')}</div>}>
            {activeTab === 'ticketing' && <TicketingCRMTab />}
            {activeTab === 'merchandising' && <MerchandisingCRMTab />}
            {activeTab === 'membership' && <MembershipTab open={person => update({ person })} />}
            {activeTab === 'sponsorship' && <SponsorsTab open={person => update({ person })} />}
            {activeTab === 'hospitality' && <HospitalityTab />}
            {activeTab === 'companies' && <CompaniesTab open={person=>update({person})}/>}
            {activeTab === 'schoolCup' && <SchoolCupTab />}
          </Suspense>
        </>}
      </main>

      {state.person && access !== 'loading' && access.length > 0 && <PersonDrawer id={state.person} onClose={() => update({ person: '' })} sourceLabel={sourceLabel} />}
    </div>
  );
};
