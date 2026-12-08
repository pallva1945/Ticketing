import React, { useState, useMemo, useRef } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import { SponsorData } from '../types';
import { Flag, DollarSign, Building2, ArrowUpRight, ChevronDown, Banknote, RefreshCw, FileSpreadsheet, X, Filter, Target, Ticket, Award, TrendingUp, TrendingDown, Minus, Search, Calendar, Mail, User, Clock, History, ArrowRight, CheckCircle, Circle, Gift } from 'lucide-react';
import { getSponsorshipSeasonTarget } from '../utils/sponsorshipTargets';
import { useCorpVerticals } from '../hooks/useCorpVerticals';
import { corpVertical, formatBooksEuro, formatClosedMonth, formatCutoffMonth, isSeason2627 } from '../utils/corpVerticals';
import { useLanguage } from '../contexts/LanguageContext';
import { totalSponsorGameDaySplit, splitSponsorGameDay } from '../utils/sponsorReconciliation';
import { leagueLogoSrc } from './comparisonReport';

const SPONSOR_TIERS = {
  PLATINUM: { name: 'Platinum', min: 200000, color: '#475569', bgColor: 'bg-slate-600', textColor: 'text-white', borderColor: 'border-slate-600' },
  GOLD: { name: 'Gold', min: 100000, color: '#ca8a04', bgColor: 'bg-yellow-600', textColor: 'text-white', borderColor: 'border-yellow-600' },
  SILVER: { name: 'Silver', min: 50000, color: '#64748b', bgColor: 'bg-slate-400', textColor: 'text-white', borderColor: 'border-slate-400' },
  BRONZE: { name: 'Bronze', min: 10000, color: '#b45309', bgColor: 'bg-amber-700', textColor: 'text-white', borderColor: 'border-amber-700' },
  MICRO: { name: 'Micro', min: 0, color: '#78716c', bgColor: 'bg-stone-500', textColor: 'text-white', borderColor: 'border-stone-500' }
};

const getSponsorTier = (value: number) => {
  if (value >= 200000) return SPONSOR_TIERS.PLATINUM;
  if (value >= 100000) return SPONSOR_TIERS.GOLD;
  if (value >= 50000) return SPONSOR_TIERS.SILVER;
  if (value >= 10000) return SPONSOR_TIERS.BRONZE;
  return SPONSOR_TIERS.MICRO;
};

const getDealQuality = (delta: number, commercialValue: number) => {
  if (commercialValue === 0) return { label: 'N/A', score: 0, color: 'text-gray-400 dark:text-gray-500', bgColor: 'bg-gray-100 dark:bg-gray-800', icon: Minus };
  const ratio = delta / commercialValue;
  if (ratio >= 0.2) return { label: 'Excellent', score: 5, color: 'text-emerald-700', bgColor: 'bg-emerald-100 dark:bg-emerald-900/20', icon: TrendingUp };
  if (ratio >= 0.05) return { label: 'Good', score: 4, color: 'text-green-600', bgColor: 'bg-green-100 dark:bg-green-900/20', icon: TrendingUp };
  if (ratio >= -0.05) return { label: 'Fair', score: 3, color: 'text-slate-600', bgColor: 'bg-slate-100 dark:bg-slate-900/20', icon: Minus };
  if (ratio >= -0.2) return { label: 'Below', score: 2, color: 'text-amber-600', bgColor: 'bg-amber-100 dark:bg-amber-900/20', icon: TrendingDown };
  return { label: 'Poor', score: 1, color: 'text-red-600', bgColor: 'bg-red-100 dark:bg-red-900/20', icon: TrendingDown };
};

interface SponsorshipDashboardProps {
  data: SponsorData[];
  onUploadCsv: (content: string) => void;
  dataSource: 'local' | 'cloud';
  lastUpdated: string | null;
}

const COLORS = {
  primary: '#dc2626',
  secondary: '#3b82f6', 
  tertiary: '#10b981',
  quaternary: '#f59e0b',
  gray: '#64748b',
  cash: '#16a34a',
  cm: '#8b5cf6'
};

const SECTOR_COLORS: Record<string, string> = {
  'Finanziario/Bancario': '#3b82f6',
  'Industria': '#64748b',
  'Energia': '#f59e0b',
  'Commercio/GDO': '#10b981',
  'Food & Beverage': '#ef4444',
  'Tecnologia': '#8b5cf6',
  'Trasporti': '#06b6d4',
  'Aerospace': '#1e40af',
  'Servizi HR': '#ec4899',
  'Assicurazioni': '#84cc16',
  'Abbigliamento/Tessile': '#f97316',
  'Turismo': '#14b8a6',
  'Ho.Re.Ca.': '#a855f7',
  'Comunicazione/Pubblicità': '#6366f1',
  'Medico': '#22c55e',
  'Servizi/Artigiano': '#78716c',
  'Scolastico/Corsi': '#0ea5e9',
  'Serramenti': '#737373',
  'default': '#94a3b8'
};

const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: 'EUR',
    useGrouping: true,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
};

const formatCompactCurrency = (value: number) => {
  const absVal = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (absVal >= 1000000) return `${sign}€${(absVal / 1000000).toFixed(1)}M`;
  if (absVal >= 1000) return `${sign}€${(absVal / 1000).toFixed(0)}k`;
  return `${sign}€${absVal}`;
};

export const SponsorshipDashboard: React.FC<SponsorshipDashboardProps> = ({ 
  data, 
  onUploadCsv
}) => {
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedSeason, setSelectedSeason] = useState<string>('26/27');
  const corpVerticals = useCorpVerticals();
  const booksSeason = isSeason2627(selectedSeason);
  const sponsorshipBooks = booksSeason ? corpVertical(corpVerticals, 'Sponsorship') : null;
  // 2026/27: the goal comes only from the management books; null = unavailable.
  const seasonTarget = getSponsorshipSeasonTarget(selectedSeason, sponsorshipBooks?.goal_full_year ?? null);
  const [showSeasonDropdown, setShowSeasonDropdown] = useState(false);
  const [excludeCorpTix, setExcludeCorpTix] = useState(true);
  const [excludeGameDay, setExcludeGameDay] = useState(true);
  const [excludeVB, setExcludeVB] = useState(true);
  
  const [filterCompany, setFilterCompany] = useState<string | null>(null);
  const [filterSector, setFilterSector] = useState<string | null>(null);
  const [filterContractType, setFilterContractType] = useState<'CASH' | 'CM' | null>(null);
  const [filterTier, setFilterTier] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterRecType, setFilterRecType] = useState<'sponsorship' | 'vb' | 'csr' | 'corptix' | 'gameday' | null>(null);
  const [selectedSponsor, setSelectedSponsor] = useState<SponsorData | null>(null);
  
  const hasActiveFilter = filterCompany || filterSector || filterContractType || filterTier || searchQuery || filterRecType;
  
  const clearAllFilters = () => {
    setFilterCompany(null);
    setFilterSector(null);
    setFilterContractType(null);
    setFilterTier(null);
    setSearchQuery('');
    setFilterRecType(null);
  };

  const seasons = useMemo(() => {
    return Array.from(new Set(['26/27', ...data.map(d => d.season)])).filter(Boolean).sort().reverse();
  }, [data]);

  // Combine sponsors with their _CM variants
  const combinedData = useMemo(() => {
    // Helper to get base company name (without _CM suffix)
    const getBaseCompany = (name: string) => name.replace(/[-_]cm$/i, '').trim();
    const isCM = (name: string) => /[-_]cm$/i.test(name);
    
    // Group by base company name + season
    const combined = new Map<string, SponsorData>();
    
    data.forEach(d => {
      const baseCompany = getBaseCompany(d.company);
      const key = `${baseCompany.toLowerCase()}|${d.season}`;
      
      const existing = combined.get(key);
      if (existing) {
        // Merge: add values together
        existing.commercialValue += d.commercialValue;
        existing.delta += d.delta;
        existing.sponsorReconciliation += d.sponsorReconciliation;
        existing.vbReconciliation += d.vbReconciliation;
        existing.csrReconciliation += d.csrReconciliation;
        existing.corpTixReconciliation += d.corpTixReconciliation;
        existing.gamedayReconciliation += d.gamedayReconciliation;
        existing.europeanCompetitionByGame = (existing.europeanCompetitionByGame ?? 0) + (d.europeanCompetitionByGame ?? 0);
        existing.europeanCompetitionReconciliation = (existing.europeanCompetitionReconciliation ?? 0) + (d.europeanCompetitionReconciliation ?? 0);
        existing.hospitalityReconciliation += d.hospitalityReconciliation;
        existing.parkingReconciliation += d.parkingReconciliation;
        existing.bonusPlayoff += d.bonusPlayoff;
        // Track CM component
        if (isCM(d.company)) {
          (existing as any).hasCMComponent = true;
          (existing as any).cmCommercialValue = ((existing as any).cmCommercialValue || 0) + d.commercialValue;
        }
        // If this is the base (non-CM), update the contract type
        if (!isCM(d.company)) {
          existing.contractType = d.contractType;
          existing.company = d.company; // Use base company name
        }
      } else {
        // First entry for this company+season
        const entry = { ...d };
        if (isCM(d.company)) {
          entry.company = baseCompany.toUpperCase(); // Normalize to base name
          (entry as any).hasCMComponent = true;
          (entry as any).cmCommercialValue = d.commercialValue;
        }
        combined.set(key, entry);
      }
    });
    
    return Array.from(combined.values());
  }, [data]);

  const filteredData = useMemo(() => {
    return combinedData.filter(d => d.season === selectedSeason);
  }, [combinedData, selectedSeason]);

  const chartFilteredData = useMemo(() => {
    let result = [...filteredData];
    
    // Search filter - search by company name
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      result = result.filter(d => d.company.toLowerCase().includes(query));
    }
    
    if (filterCompany) {
      result = result.filter(d => d.company === filterCompany);
    }
    if (filterSector) {
      result = result.filter(d => (d.sector || 'Other') === filterSector);
    }
    if (filterContractType) {
      result = result.filter(d => d.contractType === filterContractType);
    }
    if (filterTier) {
      result = result.filter(d => getSponsorTier(d.commercialValue).name === filterTier);
    }
    // Reconciliation type filter - filter sponsors who have value in that category
    if (filterRecType) {
      result = result.filter(d => {
        switch (filterRecType) {
          case 'sponsorship': return d.sponsorReconciliation > 0;
          case 'vb': return d.vbReconciliation > 0;
          case 'csr': return d.csrReconciliation > 0;
          case 'corptix': return d.corpTixReconciliation > 0;
          case 'gameday': return d.gamedayReconciliation > 0;
          default: return true;
        }
      });
    }
    return result;
  }, [filteredData, searchQuery, filterCompany, filterSector, filterContractType, filterTier, filterRecType]);

  const stats = useMemo(() => {
    const dataSource = chartFilteredData;
    const GAMES_PER_SEASON = 15; // GameDay reconciliation values are per-game, multiply by 15 for season total
    
    const totalCommercial = dataSource.reduce((sum, d) => sum + d.commercialValue, 0);
    // For CM calculation: use cmCommercialValue from combined sponsors + pure CM contract types
    const totalCM = dataSource.reduce((sum, d) => {
      // If sponsor has CM component tracked, use that value
      const cmValue = (d as any).cmCommercialValue || 0;
      // If it's a pure CM contract (no merge happened), add full commercial value
      const pureCM = d.contractType === 'CM' && !cmValue ? d.commercialValue : 0;
      return sum + cmValue + pureCM;
    }, 0);
    // Cash is total minus CM portion
    const totalCash = totalCommercial - totalCM;
    const totalSponsors = dataSource.length;
    const uniqueCompanies = new Set(dataSource.map(d => d.company)).size;
    
    // GameDay reconciliation is per-game, so multiply by 15 for season total
    const totalGameday = dataSource.reduce((sum, d) => sum + d.gamedayReconciliation, 0) * GAMES_PER_SEASON;
    const gameDaySplit = totalSponsorGameDaySplit(dataSource);
    const totalVB = dataSource.reduce((sum, d) => sum + d.vbReconciliation, 0);
    const totalCSR = dataSource.reduce((sum, d) => sum + d.csrReconciliation, 0);
    const totalCorpTix = dataSource.reduce((sum, d) => sum + d.corpTixReconciliation, 0);
    const totalSponsorRec = dataSource.reduce((sum, d) => sum + d.sponsorReconciliation, 0);
    
    const avgDealSize = uniqueCompanies > 0 ? totalCommercial / uniqueCompanies : 0;
    
    const pureSponsorship = totalSponsorRec + totalCSR;
    
    // Adjusted values based on toggles
    // When ALL exclusions are enabled, use pureSponsorship directly to ensure consistency with Season Target
    const allExcluded = excludeCorpTix && excludeGameDay && excludeVB;
    const adjustedCommercial = allExcluded 
      ? pureSponsorship 
      : totalCommercial 
        - (excludeCorpTix ? totalCorpTix : 0) 
        - (excludeGameDay ? totalGameday : 0)
        - (excludeVB ? totalVB : 0);
    
    // For Cash/CM breakdown - CM portion is tracked in cmCommercialValue
    // Adjusted CM stays the same (it's the CM commercial value portion)
    const adjustedCM = totalCM; // CM portion doesn't have VB/CorpTix/GameDay to exclude
    // Adjusted Cash = adjusted total minus CM
    const adjustedCash = allExcluded
      ? pureSponsorship - totalCM
      : totalCash 
        - (excludeCorpTix ? totalCorpTix : 0)
        - (excludeGameDay ? totalGameday : 0)
        - (excludeVB ? totalVB : 0);
    
    return {
      totalCommercial,
      totalCash,
      totalCM,
      adjustedCommercial,
      adjustedCash,
      adjustedCM,
      totalSponsors,
      uniqueCompanies,
      totalGameday,
      totalGamedayLBA: gameDaySplit.lba,
      totalEuropeanCompetition: gameDaySplit.european,
      totalVB,
      totalCSR,
      totalCorpTix,
      totalSponsorRec,
      pureSponsorship,
      avgDealSize,
      cashRatio: totalCommercial > 0 ? (totalCash / totalCommercial) * 100 : 0
    };
  }, [chartFilteredData, excludeCorpTix, excludeGameDay, excludeVB]);

  // 2026/27 labelled figures, always on the whole season (not the chart filters).
  const seasonFigures = useMemo(() => {
    const sum = (pick: (d: SponsorData) => number) => Math.round(filteredData.reduce((acc, d) => acc + (pick(d) || 0) * 100, 0)) / 100;
    const contracts = sum(d => d.commercialValue);
    const counts = Math.round((sum(d => d.sponsorReconciliation) + sum(d => d.csrReconciliation)) * 100) / 100;
    const corpTickets = sum(d => d.corpTixReconciliation);
    const vb = sum(d => d.vbReconciliation);
    const gameDay = Math.round((contracts - counts - corpTickets - vb) * 100) / 100;
    return { contracts, counts, corpTickets, vb, gameDay };
  }, [filteredData]);

  const topSponsors = useMemo(() => {
    return [...chartFilteredData]
      .sort((a, b) => b.commercialValue - a.commercialValue)
      .slice(0, 10);
  }, [chartFilteredData]);

  const tableFilteredData = useMemo(() => {
    return [...chartFilteredData].sort((a, b) => b.commercialValue - a.commercialValue);
  }, [chartFilteredData]);

  const sectorData = useMemo(() => {
    const sectorMap: Record<string, { value: number, count: number }> = {};
    chartFilteredData.forEach(d => {
      const sector = d.sector || 'Other';
      if (!sectorMap[sector]) sectorMap[sector] = { value: 0, count: 0 };
      sectorMap[sector].value += d.commercialValue;
      sectorMap[sector].count += 1;
    });
    return Object.entries(sectorMap)
      .map(([name, { value, count }]) => ({ name, value, count }))
      .sort((a, b) => b.value - a.value);
  }, [chartFilteredData]);

  const contractTypeData = useMemo(() => {
    return [
      { name: 'Cash', value: stats.totalCash, fill: COLORS.cash },
      { name: 'Cambio Merce', value: stats.totalCM, fill: COLORS.cm }
    ];
  }, [stats]);

  const reconciliationData = useMemo(() => {
    // Always show all reconciliation categories (no exclusion toggles applied to charts)
    const items = [
      { name: 'Sponsorship', value: stats.totalSponsorRec, fill: COLORS.primary },
      { name: 'VB (Youth)', value: stats.totalVB, fill: COLORS.quaternary },
      { name: 'CSR', value: stats.totalCSR, fill: COLORS.gray },
      { name: 'Corp Tickets', value: stats.totalCorpTix, fill: COLORS.secondary },
      { name: t('GameDay LBA'), value: stats.totalGamedayLBA, fill: COLORS.tertiary },
      { name: t('GameDay BCL'), value: stats.totalEuropeanCompetition, fill: COLORS.cm }
    ];
    return items.filter(d => d.value > 0);
  }, [stats, t]);

  const monthlyData = useMemo(() => {
    const months = ['july', 'august', 'september', 'october', 'november', 'december', 
                    'january', 'february', 'march', 'april', 'may', 'june'];
    const monthLabels = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
    
    return months.map((m, i) => {
      const total = chartFilteredData.reduce((sum, d) => sum + (d.monthlyPayments[m] || 0), 0);
      return { name: monthLabels[i], value: total, month: m };
    });
  }, [chartFilteredData]);

  const tierStats = useMemo(() => {
    const tiers = Object.values(SPONSOR_TIERS).map(tier => ({
      ...tier,
      sponsors: chartFilteredData.filter(d => getSponsorTier(d.commercialValue).name === tier.name),
      count: 0,
      totalValue: 0,
      avgDealQuality: 0
    }));

    tiers.forEach(tier => {
      tier.count = tier.sponsors.length;
      tier.totalValue = tier.sponsors.reduce((sum, s) => sum + s.commercialValue, 0);
      const qualityScores = tier.sponsors.map(s => {
        return getDealQuality(s.delta, s.commercialValue).score;
      });
      tier.avgDealQuality = qualityScores.length > 0 
        ? qualityScores.reduce((a, b) => a + b, 0) / qualityScores.length 
        : 0;
    });

    return tiers;
  }, [chartFilteredData]);

  const dealQualityStats = useMemo(() => {
    const qualityBuckets = { excellent: 0, good: 0, fair: 0, below: 0, poor: 0 };
    let totalDelta = 0;
    
    chartFilteredData.forEach(sponsor => {
      totalDelta += sponsor.delta;
      const quality = getDealQuality(sponsor.delta, sponsor.commercialValue);
      if (quality.label === 'Excellent') qualityBuckets.excellent++;
      else if (quality.label === 'Good') qualityBuckets.good++;
      else if (quality.label === 'Fair') qualityBuckets.fair++;
      else if (quality.label === 'Below') qualityBuckets.below++;
      else if (quality.label === 'Poor') qualityBuckets.poor++;
    });

    const avgQualityScore = chartFilteredData.length > 0 
      ? chartFilteredData.reduce((sum, s) => sum + getDealQuality(s.delta, s.commercialValue).score, 0) / chartFilteredData.length 
      : 0;

    return { ...qualityBuckets, totalDelta, avgQualityScore, total: chartFilteredData.length };
  }, [chartFilteredData]);

  const topAndWorstDeals = useMemo(() => {
    const withDelta = chartFilteredData.map(s => ({
      ...s,
      delta: s.delta,
      quality: getDealQuality(s.delta, s.commercialValue)
    }));
    const sorted = [...withDelta].sort((a, b) => b.delta - a.delta);
    return {
      top5: sorted.slice(0, 5),
      worst5: sorted.slice(-5).reverse()
    };
  }, [chartFilteredData]);

  // Historical data for selected sponsor (same company across all seasons)
  // Uses combinedData which already has _CM variants merged
  const sponsorHistory = useMemo(() => {
    if (!selectedSponsor) return { past: [], current: [], future: [], all: [], hasCM: false };
    
    // Helper to extract start year from season (handles both "25-26" and "25/26" formats)
    const getSeasonYear = (season: string): number => {
      const match = season.match(/(\d+)/);
      if (!match) return 0;
      const year = parseInt(match[1], 10);
      return year >= 2000 ? year % 100 : year;
    };
    
    // Normalize company name for comparison (case-insensitive, trimmed)
    const normalizeCompany = (name: string) => name.toLowerCase().trim();
    const selectedCompanyNorm = normalizeCompany(selectedSponsor.company);
    
    // Find all contracts for this company (combinedData already has _CM merged)
    const allContracts = combinedData
      .filter(d => normalizeCompany(d.company) === selectedCompanyNorm)
      .sort((a, b) => getSeasonYear(a.season) - getSeasonYear(b.season));
    
    // Current season is 26/27
    const currentSeasonYear = 26;
    
    const past = allContracts.filter(c => getSeasonYear(c.season) < currentSeasonYear);
    const current = allContracts.filter(c => getSeasonYear(c.season) === currentSeasonYear);
    const future = allContracts.filter(c => getSeasonYear(c.season) > currentSeasonYear);
    
    const hasCM = allContracts.some(c => (c as any).hasCMComponent);
    
    return { past, current, future, all: allContracts, hasCM };
  }, [combinedData, selectedSponsor]);

  // Monthly payment breakdown for selected sponsor
  const selectedSponsorMonthly = useMemo(() => {
    if (!selectedSponsor) return [];
    const months = ['july', 'august', 'september', 'october', 'november', 'december', 
                    'january', 'february', 'march', 'april', 'may', 'june'];
    const monthLabels = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
    
    // Determine current month for highlighting future payments
    const now = new Date();
    const currentMonthIndex = now.getMonth(); // 0-11
    // Map calendar month to fiscal month (July = 0)
    const fiscalMonthMap: Record<number, number> = { 6: 0, 7: 1, 8: 2, 9: 3, 10: 4, 11: 5, 0: 6, 1: 7, 2: 8, 3: 9, 4: 10, 5: 11 };
    const currentFiscalMonth = fiscalMonthMap[currentMonthIndex] ?? 0;
    
    return months.map((m, i) => ({
      name: monthLabels[i],
      month: m,
      value: selectedSponsor.monthlyPayments[m] || 0,
      isPast: i < currentFiscalMonth,
      isCurrent: i === currentFiscalMonth,
      isFuture: i > currentFiscalMonth
    }));
  }, [selectedSponsor]);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result as string;
        onUploadCsv(content);
      };
      reader.readAsText(file);
    }
  };

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white dark:bg-gray-900 p-3 border border-gray-200 dark:border-gray-700 shadow-xl rounded-lg text-xs">
          <p className="font-bold text-gray-900 dark:text-white mb-1">{payload[0].name}</p>
          <p className="text-gray-600 dark:text-gray-400">{formatCurrency(payload[0].value)}</p>
        </div>
      );
    }
    return null;
  };

  const selectedSponsorGameDaySplit = selectedSponsor ? splitSponsorGameDay(selectedSponsor) : null;

  return (
    <div className="space-y-6 animate-fade-in">
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileUpload} 
        accept=".csv" 
        className="hidden" 
      />
      
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Flag className="text-red-600" size={24} />
            {t('Sponsorship Analytics')}
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {t('Revenue breakdown and sponsor portfolio analysis')}
          </p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          {/* Search Box */}
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
            <input
              type="text"
              placeholder={t("Search sponsors...")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-4 py-2 w-48 text-sm border border-gray-200 dark:border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:text-gray-400"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Type Filter Dropdown */}
          <select
            value={filterRecType || ''}
            onChange={(e) => setFilterRecType(e.target.value as any || null)}
            className="px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500"
          >
            <option value="">{t('All Types')}</option>
            <option value="sponsorship">{t('Sponsorship')}</option>
            <option value="vb">{t('VB (Youth)')}</option>
            <option value="csr">{t('CSR')}</option>
            <option value="corptix">{t('Corp Tickets')}</option>
            <option value="gameday">{t('GameDay')}</option>
          </select>

          <div className="relative">
            <button 
              onClick={() => setShowSeasonDropdown(!showSeasonDropdown)}
              className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              <span className="text-sm font-medium text-gray-700 dark:text-gray-200">{t('Season')}: {selectedSeason}</span>
              <ChevronDown size={16} className="text-gray-500 dark:text-gray-400" />
            </button>
            {showSeasonDropdown && (
              <div className="absolute right-0 mt-1 w-40 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-20">
                {seasons.map(s => (
                  <button
                    key={s}
                    onClick={() => { setSelectedSeason(s); setShowSeasonDropdown(false); }}
                    className={`w-full text-left px-4 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800 first:rounded-t-lg last:rounded-b-lg ${
                      selectedSeason === s ? 'bg-red-50 dark:bg-red-900/30 text-red-700 font-medium' : 'text-gray-700 dark:text-gray-200'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {hasActiveFilter && (
        <div className="bg-amber-50 dark:bg-amber-900/30 border border-amber-200 rounded-xl p-4 shadow-sm">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <Filter size={16} className="text-amber-600" />
              <span className="text-sm font-medium text-amber-800">{t('Active Filters:')}</span>
              <div className="flex items-center gap-2 flex-wrap">
                {filterCompany && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-gray-900 border border-amber-300 rounded-full text-xs font-medium text-amber-800">
                    {t('Company')}: {filterCompany}
                    <button onClick={() => setFilterCompany(null)} className="hover:text-amber-600">
                      <X size={12} />
                    </button>
                  </span>
                )}
                {filterSector && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-gray-900 border border-amber-300 rounded-full text-xs font-medium text-amber-800">
                    {t('Sector')}: {filterSector}
                    <button onClick={() => setFilterSector(null)} className="hover:text-amber-600">
                      <X size={12} />
                    </button>
                  </span>
                )}
                {filterContractType && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-gray-900 border border-amber-300 rounded-full text-xs font-medium text-amber-800">
                    {t('Type')}: {filterContractType === 'CASH' ? t('Cash') : t('Cambio Merce')}
                    <button onClick={() => setFilterContractType(null)} className="hover:text-amber-600">
                      <X size={12} />
                    </button>
                  </span>
                )}
                {filterTier && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-gray-900 border border-amber-300 rounded-full text-xs font-medium text-amber-800">
                    {t('Tier')}: {filterTier}
                    <button onClick={() => setFilterTier(null)} className="hover:text-amber-600">
                      <X size={12} />
                    </button>
                  </span>
                )}
                {searchQuery && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-gray-900 border border-amber-300 rounded-full text-xs font-medium text-amber-800">
                    {t('Search')}: "{searchQuery}"
                    <button onClick={() => setSearchQuery('')} className="hover:text-amber-600">
                      <X size={12} />
                    </button>
                  </span>
                )}
                {filterRecType && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-white dark:bg-gray-900 border border-amber-300 rounded-full text-xs font-medium text-amber-800">
                    {t('Type')}: {filterRecType === 'vb' ? t('VB (Youth)') : filterRecType === 'csr' ? t('CSR') : filterRecType === 'corptix' ? t('Corp Tickets') : filterRecType === 'gameday' ? t('GameDay') : t('Sponsorship')}
                    <button onClick={() => setFilterRecType(null)} className="hover:text-amber-600">
                      <X size={12} />
                    </button>
                  </span>
                )}
              </div>
            </div>
            <button 
              onClick={clearAllFilters}
              className="text-xs font-medium text-amber-700 hover:text-amber-900 underline"
            >
              {t('Clear All')}
            </button>
          </div>
          <p className="text-xs text-amber-600 mt-2">
            {t('Showing')} {tableFilteredData.length} {t('of')} {filteredData.length} {t('sponsors')} • {t('Click any chart element to filter')}
          </p>
        </div>
      )}

      {/* Season Target Pacing Widget */}
      {(() => {
        const goalLoading = booksSeason && corpVerticals.status === 'loading';
        if (seasonTarget === null) {
          return (
            <div className="bg-slate-900 rounded-xl p-6 text-white shadow-lg border border-slate-700">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 bg-red-600/20 rounded-lg flex items-center justify-center">
                  <Target size={20} className="text-red-400" />
                </div>
                <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wide">{t('Season Target (Sponsorship + CSR)')}</h3>
              </div>
              <p className="text-4xl font-extrabold">{formatCompactCurrency(seasonFigures.counts)}</p>
              <p role="alert" className="mt-3 rounded-lg border border-amber-500/60 bg-amber-500/15 p-2 text-xs text-amber-300">
                {goalLoading ? t('Loading the goal from the management books…') : t('Goal unavailable: the management books could not be read.')}
              </p>
            </div>
          );
        }
        // 2026/27 counts only Sponsorship + CSR reconciliation toward the goal.
        const sold = booksSeason ? seasonFigures.counts : stats.pureSponsorship;
        const progress = Math.min((sold / seasonTarget) * 100, 100);
        const isOnTrack = sold >= seasonTarget * 0.8;
        const variance = sold - seasonTarget;
        const variancePercent = ((sold / seasonTarget) - 1) * 100;
        const recognition = sponsorshipBooks && sponsorshipBooks.goal_to_date > 0
          ? (sponsorshipBooks.earned_to_date / sponsorshipBooks.goal_to_date - 1) * 100 : null;
        const closedThrough = corpVerticals.status === 'ok' ? formatClosedMonth(corpVerticals.data.closedThrough) : '—';
        
        return (
          <div className="bg-slate-900 rounded-xl p-6 text-white shadow-lg border border-slate-700 relative overflow-hidden">
            {!isOnTrack && <div className="absolute top-0 right-0 w-24 h-24 bg-red-600/20 blur-3xl rounded-full" />}
            
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-red-600/20 rounded-lg flex items-center justify-center">
                  <Target size={20} className="text-red-400" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wide">{t('Season Target (Sponsorship + CSR)')}</h3>
                  <p className="text-xs text-slate-500">{t('Excludes Corp Tickets, GameDay, VB')}</p>
                </div>
              </div>
              <div className={`text-right px-3 py-1.5 rounded-lg ${variance >= 0 ? 'bg-green-900/40' : 'bg-amber-900/40'}`}>
                <span className={`text-lg font-bold ${variance >= 0 ? 'text-green-400' : 'text-amber-400'}`}>
                  {variancePercent >= 0 ? '+' : ''}{variancePercent.toFixed(1)}%
                </span>
                <p className="text-xs text-slate-400">{variance >= 0 ? t('Above Target') : t('Below Target')}</p>
              </div>
            </div>
            
            <div className="flex items-baseline gap-3 mb-4">
              <span className="text-4xl font-extrabold">{formatCompactCurrency(sold)}</span>
              <span className="text-lg text-slate-400 font-medium">/ {formatCompactCurrency(seasonTarget)}</span>
            </div>
            {booksSeason && <p data-testid="sponsorship-season-label" className="-mt-3 mb-3 text-[11px] text-slate-400">{t('Sold for the season vs full-year goal')}</p>}
            
            <div className="relative h-3 bg-slate-800 rounded-full overflow-hidden mb-3">
              <div 
                className={`absolute top-0 left-0 h-full transition-all duration-1000 ease-out ${variance >= 0 ? 'bg-green-500' : 'bg-red-500'}`}
                style={{ width: `${progress}%` }}
              />
            </div>
            
            <div className="flex justify-between text-xs text-slate-500">
              <span>{t('Sponsorship')}: {formatCompactCurrency(stats.totalSponsorRec)}</span>
              <span>{t('CSR')}: {formatCompactCurrency(stats.totalCSR)}</span>
              <span>{progress.toFixed(1)}% {t('of target')}</span>
            </div>

            {booksSeason && (
              <div className="mt-4 pt-4 border-t border-slate-700 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-400">{t('Total contracts signed')}</p>
                    <p className="font-bold">{formatBooksEuro(seasonFigures.contracts)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-400">{t('Counts toward the sponsorship goal')}</p>
                    <p className="font-bold">{formatBooksEuro(seasonFigures.counts)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-400">{t('Still to sell')}</p>
                    <p className="font-bold">{formatBooksEuro(Math.max(0, seasonTarget - seasonFigures.counts))}</p>
                  </div>
                </div>
                <p className="text-xs text-slate-400">
                  {t('Booked in other verticals')}: {t('GameDay')} {formatBooksEuro(seasonFigures.gameDay)} · {t('Ticketing (corporate tickets)')} {formatBooksEuro(seasonFigures.corpTickets)} · {t('Varese Basketball')} {formatBooksEuro(seasonFigures.vb)}
                </p>
                {sponsorshipBooks && (
                  <p className="text-xs text-slate-300 flex flex-wrap items-center gap-1">
                    <CheckCircle size={12} className="text-green-400" />
                    {t('Recognition pace (books)')}: {formatBooksEuro(sponsorshipBooks.earned_to_date)} {t('earned vs')} {formatBooksEuro(sponsorshipBooks.goal_to_date)} {t('goal to date')}
                    {recognition !== null && <span className={recognition >= 0 ? 'text-green-400 font-semibold' : 'text-amber-400 font-semibold'}>({recognition >= 0 ? '+' : ''}{recognition.toFixed(1)}%)</span>}
                    <span className="text-[10px] text-slate-500">· {t('through')} {corpVerticals.status === 'ok' ? formatCutoffMonth(corpVerticals.data.closedThrough) : closedThrough}</span>
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Sponsor Tiers & Deal Quality Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Sponsor Tiers */}
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4 flex items-center gap-2">
            <Award size={20} className="text-amber-500" />
            {t('Sponsor Tiers')}
          </h3>
          <div className="space-y-3">
            {tierStats.map((tier) => (
              <div 
                key={tier.name} 
                className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                  filterTier === tier.name 
                    ? 'ring-2 ring-amber-400 border-amber-400' 
                    : tier.count > 0 ? tier.borderColor : 'border-gray-200 dark:border-gray-700'
                } ${tier.count > 0 ? 'bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-800' : 'bg-gray-50 dark:bg-gray-800 opacity-50'}`}
                onClick={() => tier.count > 0 && setFilterTier(filterTier === tier.name ? null : tier.name)}
              >
                <div className={`w-10 h-10 rounded-lg ${tier.bgColor} ${tier.textColor} flex items-center justify-center font-bold text-sm`}>
                  {tier.count}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-gray-800 dark:text-gray-100">{tier.name}</span>
                    <span className="font-bold text-gray-900 dark:text-white">{formatCompactCurrency(tier.totalValue)}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    <span>{tier.min >= 200000 ? '€200k+' : tier.min >= 100000 ? '€100k-200k' : tier.min >= 50000 ? '€50k-100k' : tier.min >= 10000 ? '€10k-50k' : '€0-10k'}</span>
                    {tier.count > 0 && (
                      <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${tier.avgDealQuality >= 4 ? 'bg-emerald-100 dark:bg-emerald-900/20 text-emerald-700' : tier.avgDealQuality >= 3 ? 'bg-slate-100 dark:bg-slate-900/20 text-slate-700' : 'bg-amber-100 dark:bg-amber-900/20 text-amber-700'}`}>
                        {t('Avg Quality')}: {tier.avgDealQuality.toFixed(1)}/5
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Deal Quality Overview */}
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm flex flex-col justify-center">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-3 flex items-center gap-2">
            <TrendingUp size={20} className="text-emerald-500" />
            {t('Deal Quality Overview')}
          </h3>
          <div className="mb-3">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm text-gray-500 dark:text-gray-400">{t('Portfolio Net Delta')}</span>
              <span className={`text-xl font-bold ${dealQualityStats.totalDelta >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                {dealQualityStats.totalDelta >= 0 ? '+' : ''}{formatCompactCurrency(dealQualityStats.totalDelta)}
              </span>
            </div>
            <p className="text-xs text-gray-400 dark:text-gray-500">{t('Revenue received minus value given (LED, jersey, tickets, etc.)')}</p>
          </div>
          <div className="flex items-center gap-2 mb-3">
            <span className="text-sm text-gray-500 dark:text-gray-400">{t('Avg Score')}:</span>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map(i => (
                <div key={i} className={`w-4 h-4 rounded ${i <= Math.round(dealQualityStats.avgQualityScore) ? 'bg-emerald-500' : 'bg-gray-200 dark:bg-gray-700'}`} />
              ))}
            </div>
            <span className="text-sm font-bold text-gray-700 dark:text-gray-200">{dealQualityStats.avgQualityScore.toFixed(1)}/5</span>
          </div>
          <div className="grid grid-cols-5 gap-2 text-center mb-3">
            <div className="bg-emerald-50 dark:bg-emerald-900/30 rounded-lg p-2">
              <p className="text-lg font-bold text-emerald-700">{dealQualityStats.excellent}</p>
              <p className="text-[10px] text-emerald-600 font-medium">{t('Excellent')}</p>
            </div>
            <div className="bg-green-50 dark:bg-green-900/30 rounded-lg p-2">
              <p className="text-lg font-bold text-green-600">{dealQualityStats.good}</p>
              <p className="text-[10px] text-green-600 font-medium">{t('Good')}</p>
            </div>
            <div className="bg-slate-50 dark:bg-slate-900/30 rounded-lg p-2">
              <p className="text-lg font-bold text-slate-600">{dealQualityStats.fair}</p>
              <p className="text-[10px] text-slate-600 font-medium">{t('Fair')}</p>
            </div>
            <div className="bg-amber-50 dark:bg-amber-900/30 rounded-lg p-2">
              <p className="text-lg font-bold text-amber-600">{dealQualityStats.below}</p>
              <p className="text-[10px] text-amber-600 font-medium">{t('Below')}</p>
            </div>
            <div className="bg-red-50 dark:bg-red-900/30 rounded-lg p-2">
              <p className="text-lg font-bold text-red-600">{dealQualityStats.poor}</p>
              <p className="text-[10px] text-red-600 font-medium">{t('Poor')}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 pt-3 border-t border-gray-100 dark:border-gray-800 items-start">
            <div>
              <p className="text-[10px] font-bold text-emerald-600 uppercase mb-2">{t('Best Deals')}</p>
              <div className="space-y-1">
                {topAndWorstDeals.top5.map((s, i) => {
                  const score = (5 - i * 0.8).toFixed(1);
                  return (
                    <div key={s.id} className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-900/30 rounded px-2 py-1">
                      <span className="w-4 h-4 bg-emerald-600 text-white rounded-full flex items-center justify-center text-[9px] font-bold shrink-0">{i + 1}</span>
                      <span 
                        className="flex-1 text-[11px] font-semibold text-gray-800 dark:text-gray-100 truncate cursor-pointer hover:text-emerald-700 hover:underline"
                        onClick={() => setFilterCompany(filterCompany === s.company ? null : s.company)}
                      >{s.company}</span>
                      <span className="text-[11px] font-bold text-emerald-700 shrink-0">{score}/5</span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div>
              <p className="text-[10px] font-bold text-red-600 uppercase mb-2">{t('Worst Deals')}</p>
              <div className="space-y-1">
                {topAndWorstDeals.worst5.map((s, i) => {
                  const score = (i * 0.2).toFixed(1);
                  return (
                    <div key={s.id} className="flex items-center gap-2 bg-red-50 dark:bg-red-900/30 rounded px-2 py-1">
                      <span className="w-4 h-4 bg-red-600 text-white rounded-full flex items-center justify-center text-[9px] font-bold shrink-0">{i + 1}</span>
                      <span 
                        className="flex-1 text-[11px] font-semibold text-gray-800 dark:text-gray-100 truncate cursor-pointer hover:text-red-700 hover:underline"
                        onClick={() => setFilterCompany(filterCompany === s.company ? null : s.company)}
                      >{s.company}</span>
                      <span className="text-[11px] font-bold text-red-700 shrink-0">{score}/5</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 shadow-sm">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <FileSpreadsheet size={14} />
            <span>{stats.totalSponsors} {t('contracts')} | {stats.uniqueCompanies} {t('companies')}</span>
          </div>
          <div className="flex items-center gap-4">
            <button
              onClick={() => setExcludeCorpTix(!excludeCorpTix)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                excludeCorpTix ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 border-blue-200' : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700'
              }`}
            >
              {excludeCorpTix ? '✓' : '○'} {t('Exclude Corp Tickets')}
            </button>
            <button
              onClick={() => setExcludeGameDay(!excludeGameDay)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                excludeGameDay ? 'bg-green-50 dark:bg-green-900/30 text-green-700 border-green-200' : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700'
              }`}
            >
              {excludeGameDay ? '✓' : '○'} {t('Exclude GameDay')}
            </button>
            <button
              onClick={() => setExcludeVB(!excludeVB)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                excludeVB ? 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 border-amber-200' : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700'
              }`}
            >
              {excludeVB ? '✓' : '○'} {t('Exclude VB')}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 bg-red-50 dark:bg-red-900/30 rounded-lg flex items-center justify-center">
              <DollarSign size={20} className="text-red-600" />
            </div>
            <span className="text-xs font-medium text-green-600 bg-green-50 dark:bg-green-900/30 px-2 py-0.5 rounded-full flex items-center gap-1">
              <ArrowUpRight size={12} /> {t('Active')}
            </span>
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCompactCurrency(stats.adjustedCommercial)}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Commercial Value')}</p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 bg-green-50 dark:bg-green-900/30 rounded-lg flex items-center justify-center">
              <Banknote size={20} className="text-green-600" />
            </div>
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded-full">
              {stats.cashRatio.toFixed(0)}% {t('Cash')}
            </span>
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCompactCurrency(stats.adjustedCash)}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Cash')}</p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 bg-purple-50 dark:bg-purple-900/30 rounded-lg flex items-center justify-center">
              <RefreshCw size={20} className="text-purple-600" />
            </div>
            <span className="text-xs font-medium text-purple-600 bg-purple-50 dark:bg-purple-900/30 px-2 py-0.5 rounded-full">
              {t('Barter')}
            </span>
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCompactCurrency(stats.adjustedCM)}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Cambio Merce')}</p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 bg-orange-50 dark:bg-orange-900/30 rounded-lg flex items-center justify-center">
              <Ticket size={20} className="text-orange-600" />
            </div>
            <span className="text-xs font-medium text-orange-600 bg-orange-50 dark:bg-orange-900/30 px-2 py-0.5 rounded-full">
              {t('Corp')}
            </span>
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCompactCurrency(stats.totalCorpTix)}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Corp Tickets')}</p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 bg-blue-50 dark:bg-blue-900/30 rounded-lg flex items-center justify-center">
              <Building2 size={20} className="text-blue-600" />
            </div>
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCompactCurrency(stats.avgDealSize)}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Avg. Deal Size')}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4 flex items-center justify-between">
            {t('Top 10 Sponsors')}
            <span className="text-xs font-normal text-gray-400 dark:text-gray-500">{t('Click bar to filter')}</span>
          </h3>
          <div className="h-80 -ml-8">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart 
                data={topSponsors} 
                layout="vertical" 
                margin={{ left: -20, right: 20 }}
                onClick={(e) => {
                  if (e && e.activePayload && e.activePayload[0]) {
                    const company = e.activePayload[0].payload.company;
                    setFilterCompany(filterCompany === company ? null : company);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} />
                <XAxis type="number" tickFormatter={formatCompactCurrency} tick={{ fontSize: 10 }} />
                <YAxis 
                  type="category" 
                  dataKey="company" 
                  width={160} 
                  tick={{ fontSize: 10, fontWeight: 600, textAnchor: 'end' }}
                  tickFormatter={(v) => v.length > 22 ? v.substring(0, 22) + '..' : v}
                />
                <Tooltip 
                  formatter={(value: number) => [formatCurrency(value), 'Value']}
                  labelFormatter={(label) => label}
                  contentStyle={{ fontSize: '12px' }}
                />
                <Bar dataKey="commercialValue" radius={[0, 4, 4, 0]}>
                  {topSponsors.map((entry) => (
                    <Cell 
                      key={entry.id} 
                      fill={filterCompany === entry.company ? '#991b1b' : COLORS.primary}
                      opacity={filterCompany && filterCompany !== entry.company ? 0.4 : 1}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4 flex items-center justify-between">
            {t('Revenue by Sector')}
            <span className="text-xs font-normal text-gray-400 dark:text-gray-500">{t('Click slice to filter')}</span>
          </h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sectorData.slice(0, 8)}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={100}
                  paddingAngle={2}
                  dataKey="value"
                  nameKey="name"
                  label={({ name, percent }) => `${name.substring(0, 10)}${name.length > 10 ? '..' : ''} ${(percent * 100).toFixed(0)}%`}
                  labelLine={true}
                  onClick={(data) => {
                    if (data && data.name) {
                      setFilterSector(filterSector === data.name ? null : data.name);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {sectorData.slice(0, 8).map((entry, index) => (
                    <Cell 
                      key={`cell-${index}`} 
                      fill={SECTOR_COLORS[entry.name] || SECTOR_COLORS.default}
                      opacity={filterSector && filterSector !== entry.name ? 0.4 : 1}
                      stroke={filterSector === entry.name ? '#000' : 'none'}
                      strokeWidth={filterSector === entry.name ? 2 : 0}
                    />
                  ))}
                </Pie>
                <Tooltip content={<CustomTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4 flex items-center justify-between">
            {t('Contract Type Split')}
            <span className="text-xs font-normal text-gray-400 dark:text-gray-500">{t('Click slice to filter')}</span>
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={contractTypeData}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="value"
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  onClick={(data) => {
                    if (data && data.name) {
                      const type = data.name === 'Cash' ? 'CASH' : 'CM';
                      setFilterContractType(filterContractType === type ? null : type);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {contractTypeData.map((entry, index) => {
                    const type = entry.name === 'Cash' ? 'CASH' : 'CM';
                    return (
                      <Cell 
                        key={`cell-${index}`} 
                        fill={entry.fill}
                        opacity={filterContractType && filterContractType !== type ? 0.4 : 1}
                        stroke={filterContractType === type ? '#000' : 'none'}
                        strokeWidth={filterContractType === type ? 2 : 0}
                      />
                    );
                  })}
                </Pie>
                <Tooltip content={<CustomTooltip />} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4">{t('Revenue Reconciliation')}</h3>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={reconciliationData} layout="vertical" margin={{ left: 0, right: 24 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} />
                <XAxis type="number" tickFormatter={formatCompactCurrency} tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="name" width={170} tick={{ fontSize: 10 }} />
                <Tooltip 
                  formatter={(value: number) => [formatCurrency(value), 'Value']}
                  contentStyle={{ fontSize: '12px' }}
                />
                <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                  {reconciliationData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4">{t('Monthly Cash Flow Projection')}</h3>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthlyData} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tickFormatter={formatCompactCurrency} tick={{ fontSize: 11 }} />
              <Tooltip 
                formatter={(value: number) => [formatCurrency(value), 'Projected']}
                contentStyle={{ fontSize: '12px' }}
              />
              <Bar dataKey="value" fill={COLORS.secondary} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-5 shadow-sm">
        <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-4 flex items-center justify-between">
          <span>{t('Sponsor Portfolio')} {hasActiveFilter && <span className="text-sm font-normal text-amber-600">({tableFilteredData.length} {t('filtered')})</span>}</span>
          {hasActiveFilter && (
            <button 
              onClick={clearAllFilters}
              className="text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:text-gray-200 flex items-center gap-1"
            >
              <X size={14} /> {t('Clear filters')}
            </button>
          )}
        </h3>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-gray-900">
              <tr className="border-b border-gray-100 dark:border-gray-800">
                <th className="text-left py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Company')}</th>
                <th className="text-center py-3 px-2 font-semibold text-gray-600 dark:text-gray-400">{t('Tier')}</th>
                <th className="text-left py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Sector')}</th>
                <th className="text-left py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Type')}</th>
                <th className="text-right py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Value')}</th>
                <th className="text-center py-3 px-4 font-semibold text-gray-600 dark:text-gray-400">{t('Deal Quality')}</th>
              </tr>
            </thead>
            <tbody>
              {(hasActiveFilter ? tableFilteredData : topSponsors.slice(0, 15)).map((sponsor, idx) => {
                const tier = getSponsorTier(sponsor.commercialValue);
                const quality = getDealQuality(sponsor.delta, sponsor.commercialValue);
                const QualityIcon = quality.icon;
                return (
                <tr 
                  key={sponsor.id} 
                  className="border-b border-gray-50 hover:bg-red-50 dark:bg-red-900/30 transition-colors cursor-pointer group"
                  onClick={() => setSelectedSponsor(sponsor)}
                >
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center text-xs font-bold text-gray-600 dark:text-gray-400 group-hover:bg-red-100 dark:bg-red-900/20 group-hover:text-red-700 transition-colors">
                        {idx + 1}
                      </span>
                      <span className="font-medium text-gray-900 dark:text-white group-hover:text-red-700 transition-colors">{sponsor.company}</span>
                      <ArrowRight size={14} className="text-gray-400 dark:text-gray-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  </td>
                  <td className="py-3 px-2 text-center">
                    <span className={`px-2 py-1 rounded text-[10px] font-bold ${tier.bgColor} ${tier.textColor}`}>
                      {tier.name}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <button 
                      onClick={() => setFilterSector(filterSector === (sponsor.sector || 'Other') ? null : (sponsor.sector || 'Other'))}
                      className="px-2 py-0.5 rounded-full text-xs font-medium hover:ring-2 hover:ring-offset-1 transition-all"
                      style={{ 
                        backgroundColor: `${SECTOR_COLORS[sponsor.sector] || SECTOR_COLORS.default}20`,
                        color: SECTOR_COLORS[sponsor.sector] || SECTOR_COLORS.default
                      }}
                    >
                      {sponsor.sector || 'Other'}
                    </button>
                  </td>
                  <td className="py-3 px-4">
                    <button 
                      onClick={() => setFilterContractType(filterContractType === sponsor.contractType ? null : sponsor.contractType)}
                      className={`px-2 py-0.5 rounded-full text-xs font-medium hover:ring-2 hover:ring-offset-1 transition-all ${
                        sponsor.contractType === 'CASH' 
                          ? 'bg-green-50 dark:bg-green-900/30 text-green-700' 
                          : 'bg-purple-50 dark:bg-purple-900/30 text-purple-700'
                      }`}
                    >
                      {sponsor.contractType}
                    </button>
                  </td>
                  <td className="py-3 px-4 text-right font-medium text-gray-900 dark:text-white">
                    {formatCompactCurrency(sponsor.commercialValue)}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center justify-center gap-1.5 group relative">
                      <span className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 ${quality.bgColor} ${quality.color}`}>
                        <QualityIcon size={12} />
                        {t(quality.label)}
                      </span>
                      <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-xs rounded-lg px-3 py-2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-10">
                        <p>{t('Delta')}: {sponsor.delta >= 0 ? '+' : ''}{formatCompactCurrency(sponsor.delta)}</p>
                        <p className="text-slate-400">({((sponsor.delta / sponsor.commercialValue) * 100).toFixed(1)}% {t('margin')})</p>
                      </div>
                    </div>
                  </td>
                </tr>
              )})}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sponsor Detail Modal */}
      {selectedSponsor && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setSelectedSponsor(null)}>
          <div 
            className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="sticky top-0 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${getSponsorTier(selectedSponsor.commercialValue).bgColor}`}>
                  <Building2 size={24} className="text-white" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">{selectedSponsor.company}</h2>
                  <div className="flex items-center gap-2 mt-1">
                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${getSponsorTier(selectedSponsor.commercialValue).bgColor} ${getSponsorTier(selectedSponsor.commercialValue).textColor}`}>
                      {getSponsorTier(selectedSponsor.commercialValue).name}
                    </span>
                    <span className="text-sm text-gray-500 dark:text-gray-400">{selectedSponsor.sector || 'N/A'}</span>
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${selectedSponsor.contractType === 'CASH' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' : 'bg-purple-100 dark:bg-purple-900/20 text-purple-700'}`}>
                      {selectedSponsor.contractType}
                    </span>
                  </div>
                </div>
              </div>
              <button 
                onClick={() => setSelectedSponsor(null)}
                className="w-10 h-10 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center transition-colors"
              >
                <X size={20} className="text-gray-500 dark:text-gray-400" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Contact & Contract Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-gray-600 dark:text-gray-400 mb-3 flex items-center gap-2">
                    <User size={16} /> {t('Contact Information')}
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-gray-500 dark:text-gray-400 w-16">{t('Contact')}:</span>
                      <span className="font-medium text-gray-900 dark:text-white">{selectedSponsor.contact || 'N/A'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-500 dark:text-gray-400 w-16">{t('Email')}:</span>
                      <span className="font-medium text-gray-900 dark:text-white">{selectedSponsor.email || 'N/A'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-500 dark:text-gray-400 w-16">{t('Size')}:</span>
                      <span className="font-medium text-gray-900 dark:text-white">{selectedSponsor.dimension || 'N/A'}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-gray-600 dark:text-gray-400 mb-3 flex items-center gap-2">
                    <Calendar size={16} /> {t('Contract Details')}
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-gray-500 dark:text-gray-400 w-16">{t('Season')}:</span>
                      <span className="font-medium text-gray-900 dark:text-white">{selectedSponsor.season}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-500 dark:text-gray-400 w-16">{t('Duration')}:</span>
                      <span className="font-medium text-gray-900 dark:text-white">{selectedSponsor.contractDuration || 'N/A'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-500 dark:text-gray-400 w-16">{t('Level')}:</span>
                      <span className="font-medium text-gray-900 dark:text-white">{selectedSponsor.level || 'N/A'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Financial Summary */}
              <div className="bg-gradient-to-r from-red-50 to-orange-50 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-4">{t('Financial Summary')}</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="text-center">
                    <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCurrency(selectedSponsor.commercialValue)}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Commercial Value')}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-2xl font-bold text-green-600">{formatCurrency(selectedSponsor.sponsorReconciliation)}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Sponsorship')}</p>
                  </div>
                  <div className="text-center">
                    <p className={`text-2xl font-bold ${selectedSponsor.delta >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      {selectedSponsor.delta >= 0 ? '+' : ''}{formatCurrency(selectedSponsor.delta)}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Delta (Profit/Loss)')}</p>
                  </div>
                  <div className="text-center">
                    {(() => {
                      const quality = getDealQuality(selectedSponsor.delta, selectedSponsor.commercialValue);
                      const Icon = quality.icon;
                      return (
                        <div className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg ${quality.bgColor} ${quality.color}`}>
                          <Icon size={16} />
                          <span className="font-bold">{t(quality.label)}</span>
                        </div>
                      );
                    })()}
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Deal Quality')}</p>
                  </div>
                </div>
              </div>

              {/* What We Give In Exchange */}
              <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-4 flex items-center justify-between">
                  <span className="flex items-center gap-2"><Gift size={16} /> {t('What We Give In Exchange')}</span>
                  <span className="text-xs font-normal text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded">{t('Season')} {selectedSponsor.season}</span>
                </h3>
                <div className="space-y-3">
                  {[
                    { label: t('Sponsorship'), desc: t('Brand visibility, jersey/arena signage, media exposure'), value: selectedSponsor.sponsorReconciliation, color: 'bg-red-100 dark:bg-red-900/20 text-red-700', icon: '🎯' },
                    { label: t('VB (Youth)'), desc: t('Youth team sponsorship, academy branding'), value: selectedSponsor.vbReconciliation, color: 'bg-amber-100 dark:bg-amber-900/20 text-amber-700', icon: '⭐' },
                    { label: t('CSR'), desc: t('Corporate social responsibility activities'), value: selectedSponsor.csrReconciliation, color: 'bg-slate-100 dark:bg-slate-900/20 text-slate-700', icon: '🤝' },
                    { label: t('Corporate Tickets'), desc: t('Tickets, parking, VIP access, hospitality (x15 games)'), value: selectedSponsor.corpTixReconciliation + ((selectedSponsor.hospitalityReconciliation + selectedSponsor.parkingReconciliation) * 15), color: 'bg-blue-100 dark:bg-blue-900/20 text-blue-700', icon: '🎟️' },
                    { label: t('GameDay LBA'), desc: t('LED displays, naming rights, jersey, banners (LBA)'), value: selectedSponsorGameDaySplit?.lba ?? 0, color: 'bg-emerald-100 dark:bg-emerald-900/20 text-emerald-700', icon: '', competition: 'LBA' },
                    { label: t('GameDay BCL'), desc: t('European competition visibility'), value: selectedSponsorGameDaySplit?.european ?? 0, perGame: selectedSponsor.europeanCompetitionByGame ?? 0, color: 'bg-blue-100 dark:bg-blue-900/20 text-blue-700', icon: '', competition: 'BCL' }
                  ].filter(item => item.value > 0).map(item => (
                    <div key={item.label} className={`rounded-lg p-4 ${item.color} flex items-center justify-between`}>
                      <div className="flex items-center gap-3">
                        {item.competition ? (
                          <img
                            src={leagueLogoSrc(item.competition) ?? undefined}
                            alt={`${item.competition} competition logo`}
                            className="h-10 w-10 shrink-0 rounded bg-white p-1 object-contain"
                          />
                        ) : (
                          <span className={item.icon.length > 2 ? 'text-xs font-bold tracking-wide' : 'text-xl'}>{item.icon}</span>
                        )}
                        <div>
                          <p className="font-semibold">{item.label}</p>
                          <p className="text-xs opacity-75">{item.desc}</p>
                          {'perGame' in item && typeof item.perGame === 'number' && item.perGame > 0 && (
                            <p className="text-xs opacity-75">{formatCurrency(item.perGame)} {t('per game')}</p>
                          )}
                        </div>
                      </div>
                      <p className="text-xl font-bold">{formatCurrency(item.value)}</p>
                    </div>
                  ))}
                  {[selectedSponsor.sponsorReconciliation, selectedSponsor.vbReconciliation, selectedSponsor.csrReconciliation, selectedSponsor.corpTixReconciliation, selectedSponsor.gamedayReconciliation, selectedSponsor.hospitalityReconciliation, selectedSponsor.parkingReconciliation, selectedSponsor.europeanCompetitionReconciliation ?? 0].every(v => v === 0) && (
                    <p className="text-gray-500 dark:text-gray-400 text-sm italic">{t('No benefits breakdown available for this contract')}</p>
                  )}
                </div>
                <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700 flex justify-between items-center">
                  <span className="text-sm font-medium text-gray-600 dark:text-gray-400">{t('Total Value Given')}</span>
                  <span className="text-xl font-bold text-gray-900 dark:text-white">
                    {formatCurrency(
                      selectedSponsor.sponsorReconciliation + 
                      selectedSponsor.vbReconciliation + 
                      selectedSponsor.csrReconciliation + 
                      selectedSponsor.corpTixReconciliation + 
                      ((selectedSponsor.hospitalityReconciliation + selectedSponsor.parkingReconciliation) * 15) +
                      (selectedSponsor.gamedayReconciliation * 15)
                    )}
                  </span>
                </div>
              </div>

              {/* Monthly Payment Schedule */}
              <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-4 flex items-center gap-2">
                  <Clock size={16} /> {t('Monthly Payment Schedule')}
                </h3>
                <div className="grid grid-cols-6 md:grid-cols-12 gap-2">
                  {selectedSponsorMonthly.map((month) => (
                    <div 
                      key={month.month}
                      className={`text-center p-2 rounded-lg border ${
                        month.isCurrent 
                          ? 'border-red-500 bg-red-50 dark:bg-red-900/30 ring-2 ring-red-200' 
                          : month.isPast 
                            ? 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800' 
                            : 'border-blue-200 bg-blue-50 dark:bg-blue-900/30'
                      }`}
                    >
                      <p className="text-[10px] font-medium text-gray-500 dark:text-gray-400">{month.name}</p>
                      <p className={`text-xs font-bold mt-1 ${month.value > 0 ? 'text-gray-900 dark:text-white' : 'text-gray-300'}`}>
                        {month.value > 0 ? formatCompactCurrency(month.value) : '-'}
                      </p>
                      <div className="mt-1">
                        {month.isPast ? (
                          <CheckCircle size={12} className="mx-auto text-green-500" />
                        ) : month.isCurrent ? (
                          <Clock size={12} className="mx-auto text-red-500" />
                        ) : (
                          <Circle size={12} className="mx-auto text-blue-300" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-4 mt-3 text-xs text-gray-500 dark:text-gray-400">
                  <span className="flex items-center gap-1"><CheckCircle size={12} className="text-green-500" /> {t('Paid')}</span>
                  <span className="flex items-center gap-1"><Clock size={12} className="text-red-500" /> {t('Current')}</span>
                  <span className="flex items-center gap-1"><Circle size={12} className="text-blue-300" /> {t('Upcoming')}</span>
                </div>
              </div>

              {/* Future Contracts */}
              {sponsorHistory.future.length > 0 && (
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-blue-700 mb-4 flex items-center gap-2">
                    <Calendar size={16} /> {t('Future Contracts')} ({sponsorHistory.future.length} {sponsorHistory.future.length === 1 ? t('season') : t('seasons')})
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-blue-200">
                          <th className="text-left py-2 px-3 font-medium text-blue-600">{t('Season')}</th>
                          <th className="text-left py-2 px-3 font-medium text-blue-600">{t('Type')}</th>
                          <th className="text-right py-2 px-3 font-medium text-blue-600">{t('Commercial Value')}</th>
                          <th className="text-right py-2 px-3 font-medium text-blue-600">{t('Sponsorship')}</th>
                          <th className="text-right py-2 px-3 font-medium text-blue-600">{t('Delta')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sponsorHistory.future.map((hist) => {
                          const histQuality = getDealQuality(hist.delta, hist.commercialValue);
                          return (
                            <tr key={hist.id} className="border-b border-blue-100 hover:bg-blue-100/50 dark:bg-blue-900/20">
                              <td className="py-2 px-3">
                                <span className="font-medium text-blue-800 flex items-center gap-1">
                                  <Circle size={8} className="text-blue-400" />
                                  {hist.season}
                                </span>
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1">
                                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${hist.contractType === 'CASH' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' : 'bg-purple-100 dark:bg-purple-900/20 text-purple-700'}`}>
                                    {hist.contractType}
                                  </span>
                                  {(hist as any).hasCMComponent && (
                                    <span className="px-2 py-0.5 rounded text-xs font-medium bg-purple-100 dark:bg-purple-900/20 text-purple-700">+CM</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-medium text-blue-900">{formatCurrency(hist.commercialValue)}</td>
                              <td className="py-2 px-3 text-right text-blue-800">{formatCurrency(hist.sponsorReconciliation)}</td>
                              <td className={`py-2 px-3 text-right font-medium ${hist.delta >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                                {hist.delta >= 0 ? '+' : ''}{formatCompactCurrency(hist.delta)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-blue-100/50 dark:bg-blue-900/20 font-semibold">
                          <td className="py-2 px-3 text-blue-700">{t('Future Total')}</td>
                          <td className="py-2 px-3"></td>
                          <td className="py-2 px-3 text-right text-blue-900">{formatCurrency(sponsorHistory.future.reduce((sum, h) => sum + h.commercialValue, 0))}</td>
                          <td className="py-2 px-3 text-right text-blue-800">{formatCurrency(sponsorHistory.future.reduce((sum, h) => sum + h.sponsorReconciliation, 0))}</td>
                          <td className="py-2 px-3 text-right text-emerald-600">
                            +{formatCompactCurrency(sponsorHistory.future.reduce((sum, h) => sum + h.delta, 0))}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}

              {/* Current Contract */}
              {sponsorHistory.current.length > 0 && (
                <div className="bg-gradient-to-r from-red-50 to-orange-50 border border-red-200 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-red-700 mb-4 flex items-center gap-2">
                    <Clock size={16} /> {t('Current Contract (26/27 Season)')}
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-red-200">
                          <th className="text-left py-2 px-3 font-medium text-red-600">{t('Season')}</th>
                          <th className="text-left py-2 px-3 font-medium text-red-600">{t('Type')}</th>
                          <th className="text-right py-2 px-3 font-medium text-red-600">{t('Commercial Value')}</th>
                          <th className="text-right py-2 px-3 font-medium text-red-600">{t('Sponsorship')}</th>
                          <th className="text-right py-2 px-3 font-medium text-red-600">{t('Delta')}</th>
                          <th className="text-center py-2 px-3 font-medium text-red-600">{t('Quality')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sponsorHistory.current.map((hist) => {
                          const histQuality = getDealQuality(hist.delta, hist.commercialValue);
                          const HistIcon = histQuality.icon;
                          return (
                            <tr key={hist.id} className="border-b border-red-100 bg-red-50/50 dark:bg-red-900/30">
                              <td className="py-2 px-3">
                                <span className="font-medium text-red-800 flex items-center gap-1">
                                  <Clock size={12} className="text-red-500" />
                                  {hist.season}
                                </span>
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1">
                                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${hist.contractType === 'CASH' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' : 'bg-purple-100 dark:bg-purple-900/20 text-purple-700'}`}>
                                    {hist.contractType}
                                  </span>
                                  {(hist as any).hasCMComponent && (
                                    <span className="px-2 py-0.5 rounded text-xs font-medium bg-purple-100 dark:bg-purple-900/20 text-purple-700">+CM</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-medium text-red-900">{formatCurrency(hist.commercialValue)}</td>
                              <td className="py-2 px-3 text-right text-red-800">{formatCurrency(hist.sponsorReconciliation)}</td>
                              <td className={`py-2 px-3 text-right font-medium ${hist.delta >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                                {hist.delta >= 0 ? '+' : ''}{formatCompactCurrency(hist.delta)}
                              </td>
                              <td className="py-2 px-3 text-center">
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${histQuality.bgColor} ${histQuality.color}`}>
                                  <HistIcon size={10} /> {t(histQuality.label)}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Historical Data (Past Contracts) */}
              {sponsorHistory.past.length > 0 && (
                <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-4 flex items-center gap-2">
                    <History size={16} /> {t('Past Contracts')} ({sponsorHistory.past.length} {sponsorHistory.past.length === 1 ? t('season') : t('seasons')})
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-100 dark:border-gray-800">
                          <th className="text-left py-2 px-3 font-medium text-gray-600 dark:text-gray-400">{t('Season')}</th>
                          <th className="text-left py-2 px-3 font-medium text-gray-600 dark:text-gray-400">{t('Type')}</th>
                          <th className="text-right py-2 px-3 font-medium text-gray-600 dark:text-gray-400">{t('Commercial Value')}</th>
                          <th className="text-right py-2 px-3 font-medium text-gray-600 dark:text-gray-400">{t('Sponsorship')}</th>
                          <th className="text-right py-2 px-3 font-medium text-gray-600 dark:text-gray-400">{t('Delta')}</th>
                          <th className="text-center py-2 px-3 font-medium text-gray-600 dark:text-gray-400">{t('Quality')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sponsorHistory.past.map((hist) => {
                          const histQuality = getDealQuality(hist.delta, hist.commercialValue);
                          const HistIcon = histQuality.icon;
                          return (
                            <tr key={hist.id} className="border-b border-gray-50 hover:bg-gray-50 dark:hover:bg-gray-800">
                              <td className="py-2 px-3">
                                <span className="font-medium text-gray-600 dark:text-gray-400 flex items-center gap-1">
                                  <CheckCircle size={12} className="text-green-500" />
                                  {hist.season}
                                </span>
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1">
                                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${hist.contractType === 'CASH' ? 'bg-green-100 dark:bg-green-900/20 text-green-700' : 'bg-purple-100 dark:bg-purple-900/20 text-purple-700'}`}>
                                    {hist.contractType}
                                  </span>
                                  {(hist as any).hasCMComponent && (
                                    <span className="px-2 py-0.5 rounded text-xs font-medium bg-purple-100 dark:bg-purple-900/20 text-purple-700">+CM</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-medium">{formatCurrency(hist.commercialValue)}</td>
                              <td className="py-2 px-3 text-right">{formatCurrency(hist.sponsorReconciliation)}</td>
                              <td className={`py-2 px-3 text-right font-medium ${hist.delta >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                                {hist.delta >= 0 ? '+' : ''}{formatCompactCurrency(hist.delta)}
                              </td>
                              <td className="py-2 px-3 text-center">
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${histQuality.bgColor} ${histQuality.color}`}>
                                  <HistIcon size={10} /> {t(histQuality.label)}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-gray-50 dark:bg-gray-800 font-semibold">
                          <td className="py-2 px-3 text-gray-700 dark:text-gray-200">{t('Past Total')}</td>
                          <td className="py-2 px-3"></td>
                          <td className="py-2 px-3 text-right">{formatCurrency(sponsorHistory.past.reduce((sum, h) => sum + h.commercialValue, 0))}</td>
                          <td className="py-2 px-3 text-right">{formatCurrency(sponsorHistory.past.reduce((sum, h) => sum + h.sponsorReconciliation, 0))}</td>
                          <td className="py-2 px-3 text-right text-emerald-600">
                            +{formatCompactCurrency(sponsorHistory.past.reduce((sum, h) => sum + h.delta, 0))}
                          </td>
                          <td className="py-2 px-3"></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}

              {/* All-Time Summary */}
              {sponsorHistory.all.length > 1 && (
                <div className="bg-slate-50 dark:bg-slate-900/30 border border-slate-200 rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-slate-700 mb-3">{t('Lifetime Partnership Summary')}</h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                    <div>
                      <p className="text-2xl font-bold text-slate-900">{sponsorHistory.all.length}</p>
                      <p className="text-xs text-slate-500">{t('Total Seasons')}</p>
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-slate-900">{formatCurrency(sponsorHistory.all.reduce((sum, h) => sum + h.commercialValue, 0))}</p>
                      <p className="text-xs text-slate-500">{t('Total Value')}</p>
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-green-600">{formatCurrency(sponsorHistory.all.reduce((sum, h) => sum + h.sponsorReconciliation, 0))}</p>
                      <p className="text-xs text-slate-500">{t('Total Sponsorship')}</p>
                    </div>
                    <div>
                      <p className="text-2xl font-bold text-emerald-600">+{formatCurrency(sponsorHistory.all.reduce((sum, h) => sum + h.delta, 0))}</p>
                      <p className="text-xs text-slate-500">{t('Lifetime Delta')}</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Bonus Info */}
              {selectedSponsor.bonusPlayoff > 0 && (
                <div className="bg-amber-50 dark:bg-amber-900/30 border border-amber-200 rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-amber-800 mb-2 flex items-center gap-2">
                    <Award size={16} /> {t('Playoff Bonus')}
                  </h3>
                  <p className="text-lg font-bold text-amber-700">{formatCurrency(selectedSponsor.bonusPlayoff)}</p>
                  <p className="text-xs text-amber-600 mt-1">{t('Additional bonus if team qualifies for playoffs')}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SponsorshipDashboard;
