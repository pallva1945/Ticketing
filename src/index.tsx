import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { WelcomePage } from './components/WelcomePage';
import { InternalHub, PVUsPage, BOpsHub } from './components/InternalHub';
import { MarketWatch } from './components/MarketWatch';
import { VBHub, VBUsPage } from './components/VBHub';
import { CRMHub } from './components/crm/CRMHub';
import { FinancialCenter } from './components/FinancialCenter';
import { CostCenter } from './components/CostCenter';
import { VerticalsPnL } from './components/VerticalsPnL';
import { CostControlCenter } from './components/CostControlCenter';
import { FiveYearPlan } from './components/FiveYearPlan';
import { ProjectsHub } from './components/ProjectsHub';
import { LoginPage } from './components/LoginPage';
import { AdminPanel } from './components/AdminPanel';
import { InviteAcceptPage } from './components/InviteAcceptPage';
import { ApprovalPage } from './components/ApprovalPage';
import { AccessPendingPage } from './components/AccessPendingPage';
import { VBDashboard } from './components/VBDashboard';
import { VBManualPage } from './components/VBManualPage';
import { BookkeepingPage } from './components/bookkeeping/BookkeepingPage';
import { useBookkeepingAccess } from './components/bookkeeping/useBookkeepingAccess';
import { FinancePage } from './components/finance/FinancePage';
import { DataStatusPanel, useSectionDataStatus } from './components/DataStatusPanel';
import { useFinanceAccess } from './components/finance/useFinanceAccess';
import { ThemeProvider } from './contexts/ThemeContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';

const Root: React.FC = () => {
  const { isAuthenticated, isLoading, isAdmin, isPendingApproval, accessLevel, permissions } = useAuth();
  const [currentView, setCurrentView] = useState<string>(() => {
    const hash = window.location.hash.replace('#', '');
    return hash || 'welcome';
  });

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#', '');
      if (hash) setCurrentView(hash);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleNavigate = (section: string) => {
    setCurrentView(section);
    window.location.hash = section;
  };

  const handleBackToHub = () => {
    setCurrentView('hub');
    window.location.hash = 'hub';
  };

  const handleBackToVBHub = () => {
    setCurrentView('vb-hub');
    window.location.hash = 'vb-hub';
  };

  const handleBackToFinancial = () => {
    setCurrentView('landing');
    window.location.hash = 'landing';
  };

  const handleBackToWelcome = () => {
    setCurrentView('welcome');
    window.location.hash = '';
  };

  const canAccessPage = (pageId: string): boolean => {
    if (isAdmin) return true;
    if (accessLevel === 'full') return true;
    if (accessLevel === 'partial') return permissions.includes(pageId);
    return true;
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
        <div className="w-8 h-8 border-2 border-red-800 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (currentView.startsWith('invite/')) {
    const token = currentView.replace('invite/', '');
    return <InviteAcceptPage token={token} onAccepted={() => {
      handleNavigate('welcome');
      window.location.reload();
    }} />;
  }

  if (currentView.startsWith('approve/')) {
    const token = currentView.replace('approve/', '');
    return <ApprovalPage token={token} onDone={() => {
      handleNavigate('hub');
    }} />;
  }

  if (isPendingApproval) {
    return <AccessPendingPage />;
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  if (currentView === 'admin' && isAdmin) {
    return <AdminPanel onBack={() => handleNavigate('hub')} />;
  }

  if (currentView === 'vb-manual' && canAccessPage('hub')) {
    return <VBManualPage onBack={handleBackToVBHub} />;
  }

  if (currentView === 'vb' && canAccessPage('hub')) {
    return <VBDashboard onBack={handleBackToVBHub} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'revenue' && canAccessPage('revenue')) {
    return <App onBackToLanding={handleBackToFinancial} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'cost' && canAccessPage('cost')) {
    return <CostCenter onBackToLanding={handleBackToFinancial} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'pnl' && canAccessPage('pnl')) {
    return <VerticalsPnL onBackToLanding={handleBackToFinancial} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'cost-control') {
    return <CostControlCenter onBackToLanding={handleBackToFinancial} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'five-year') {
    return <FiveYearPlan onBackToLanding={handleBackToFinancial} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'bookkeeping' || currentView.startsWith('bookkeeping?')) {
    return (
      <BookkeepingRoute
        onBack={handleBackToFinancial}
        onHome={handleBackToWelcome}
        fallback={<WelcomePage onEnterPV={() => handleNavigate('hub')} onEnterVB={() => handleNavigate('vb-hub')} onEnterProjects={() => handleNavigate('projects')} />}
      />
    );
  }

  if (currentView === 'finance' || currentView.startsWith('finance?')) {
    return (
      <FinanceRoute
        onBack={handleBackToFinancial}
        onHome={handleBackToWelcome}
        fallback={<WelcomePage onEnterPV={() => handleNavigate('hub')} onEnterVB={() => handleNavigate('vb-hub')} onEnterProjects={() => handleNavigate('projects')} />}
      />
    );
  }

  if (currentView === 'crm' || currentView.startsWith('crm?')) {
    // The page asks the server which customer sources this user may see.
    return <CRMHub onBack={handleBackToFinancial} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'landing') {
    return <FinancialCenter onNavigate={(section) => {
      // Bookkeeping and Finance are never implied by role/access level; their pages check the server themselves.
      // CRM checks its sources on the server too.
      if (section === 'bookkeeping' || section === 'finance' || section === 'crm' || canAccessPage(section)) handleNavigate(section);
    }} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'vb-us' && canAccessPage('hub')) {
    return <VBUsPage onBack={handleBackToVBHub} onHome={handleBackToWelcome} onNavigate={handleNavigate} />;
  }

  if (currentView === 'vb-hub' && canAccessPage('hub')) {
    return <VBHub onNavigate={handleNavigate} onBackToWelcome={handleBackToWelcome} />;
  }

  if (currentView === 'pv-us' && canAccessPage('hub')) {
    return <PVUsPage onBack={handleBackToHub} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'bops' && canAccessPage('hub')) {
    return <BOpsHub onBack={handleBackToHub} onHome={handleBackToWelcome} onNavigate={handleNavigate} />;
  }

  if (currentView === 'market-watch' && canAccessPage('hub')) {
    return <MarketWatch onBack={() => handleNavigate('bops')} onHome={handleBackToWelcome} />;
  }

  if (currentView === 'projects') {
    return <ProjectsHub onBackToWelcome={handleBackToWelcome} />;
  }

  if (currentView === 'hub' && canAccessPage('hub')) {
    return <InternalHub onNavigate={handleNavigate} onBackToWelcome={handleBackToWelcome} />;
  }

  return <WelcomePage onEnterPV={() => handleNavigate('hub')} onEnterVB={() => handleNavigate('vb-hub')} onEnterProjects={() => handleNavigate('projects')} />;
};

/** Explicit-permission gate: users without it get the normal fallback, as for any other unavailable page. */
const BookkeepingRoute: React.FC<{ onBack: () => void; onHome: () => void; fallback: React.ReactNode }> = ({ onBack, onHome, fallback }) => {
  const access = useBookkeepingAccess();
  if (access === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
        <div className="w-8 h-8 border-2 border-red-800 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }
  if (access !== 'allowed') return <>{fallback}</>;
  return <BookkeepingWithStatus onBack={onBack} onHome={onHome} />;
};

/** Data status + Refresh: a refresh drops the server caches, then remounts the page so every tab and widget reloads. */
const BookkeepingWithStatus: React.FC<{ onBack: () => void; onHome: () => void }> = ({ onBack, onHome }) => {
  const status = useSectionDataStatus('/api/bookkeeping');
  return <BookkeepingPage key={status.reloadKey} onBack={onBack} onHome={onHome} dataStatus={<DataStatusPanel status={status} variant="card" />} />;
};

const FinanceRoute: React.FC<{ onBack: () => void; onHome: () => void; fallback: React.ReactNode }> = ({ onBack, onHome, fallback }) => {
  const access = useFinanceAccess();
  if (access === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
        <div className="w-8 h-8 border-2 border-red-800 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }
  if (access !== 'allowed') return <>{fallback}</>;
  return <FinanceWithStatus onBack={onBack} onHome={onHome} />;
};

const FinanceWithStatus: React.FC<{ onBack: () => void; onHome: () => void }> = ({ onBack, onHome }) => {
  const status = useSectionDataStatus('/api/finance');
  return <FinancePage key={status.reloadKey} onBack={onBack} onHome={onHome} dataStatus={<DataStatusPanel status={status} />} />;
};

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <Root />
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  </React.StrictMode>
);
