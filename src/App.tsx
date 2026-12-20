import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { LayoutDashboard, MessageSquare, Upload, Filter, X, Loader2, ArrowLeftRight, UserX, Cloud, Database, Settings, ExternalLink, ShieldAlert, Calendar, Briefcase, Calculator, Ticket, ShoppingBag, Landmark, Flag, Activity, GraduationCap, Construction, PieChart, TrendingUp, ArrowRight, Menu, Clock, ToggleLeft, ToggleRight, Bell, Users, FileText, ChevronDown, Target, Shield, RefreshCw, Sun, Moon, LogOut, CheckCircle2, AlertTriangle, AlertCircle } from 'lucide-react';
import { useTheme } from './contexts/ThemeContext';
import { useLanguage } from './contexts/LanguageContext';
import { useAuth } from './contexts/AuthContext';
import { DashboardChart } from './components/DashboardChart';
import { StatsCards } from './components/StatsCards';
import { ZoneTable } from './components/ZoneTable';
import { SeatMap } from './components/SeatMap';
import { ChatInterface, AIAvatar } from './components/ChatInterface';
import { ComparisonView } from './components/ComparisonView';
import { Simulator } from './components/Simulator';
import { MultiSelect } from './components/MultiSelect';
import { PacingWidget } from './components/PacingWidget';
import { CorpPhaseGoals } from './components/CorpPhaseGoals';
import { DistressedZones } from './components/DistressedZones';
import { CompKillerWidget } from './components/CompKillerWidget';
import { Coffee } from 'lucide-react';
import { GameDayFB } from './components/fb/GameDayFB';
import { GameDayDashboard } from './components/GameDayDashboard';
import { GameDayComparisonView } from './components/GameDayComparisonView';
import { UpcomingGames } from './components/UpcomingGames';
import { fixtureDay, isUpcomingFixture, playedFixtures } from './utils/fixtureEligibility';
import { useRomeDay } from './hooks/useRomeDay';
import { compareRevenueForecast } from './utils/revenueForecast';
import { getRevenueSeasonGames, getDefaultRevenueLeagues } from './utils/revenueSeasonGames';
import { getTicketingSeasonPlan } from './utils/ticketingTargets';
import { getGameDaySeasonPlan, getGameDayRevenueForecast } from './utils/gameDayTargets';
import { getSponsorshipSeasonTarget } from './utils/sponsorshipTargets';
import type { MerchSnapshotStatus, MerchandisingData } from './types/merchandising';
import { MerchSnapshotNotice } from './components/MerchSnapshotNotice';
import { MerchRefreshHistory } from './components/MerchRefreshHistory';
import { crmGameDate, getCRMSeason } from './utils/crmGames';
import { MobileTicker, TickerItem } from './components/MobileTicker';
import { BoardReportModal } from './components/BoardReportModal';
import { assertCompleteCRMResponse } from './utils/crmResponse';
import { SponsorshipDashboard } from './components/SponsorshipDashboard';
import { MerchandisingView } from './components/MerchandisingView';
import { VenueOpsDashboard, parseVenueOpsSheetData } from './components/VenueOpsDashboard';
import { VareseBasketballDashboard, parseVbPnlSheetData } from './components/VareseBasketballDashboard';
import { BOpsDashboard, parseBopsSheetData } from './components/BOpsDashboard';
import { useSeatCapacity } from './hooks/useSeatCapacity';
import { occupancyPercent, occupancySlice } from './config/arenaSeats';
import { TEAM_NAME, GOOGLE_SHEET_CSV_URL, PV_LOGO_URL, getFixedCapacityForSeason, isSeason26_27, FIXED_CORP_25_26, HISTORICAL_TARGET_VB, HISTORICAL_TARGET_BOPS, HISTORICAL_TARGET_VENUE_OPS, HISTORICAL_TARGET_MERCH } from './constants';
import { GameData, GameDayData, SponsorData, CRMRecord, DashboardStats, SalesChannel, TicketZone, KPIConfig, RevenueModule } from './types';
import { PieChart as RechartsPie, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { FALLBACK_CSV_CONTENT } from './data/csvData';
import { GAMEDAY_CSV_CONTENT } from './data/gameDayData';
import { SPONSOR_CSV_CONTENT } from './data/sponsorData';
import { CRM_CSV_CONTENT } from './data/crmData';
import { processGameData, processGameDayData, processSponsorData, processCRMData, convertBigQueryToGameData, convertBigQueryToCRMData, BigQueryTicketingRow } from './utils/dataProcessor';

// Client-safe CSV converters (avoid importing server-side BigQuery code)
import { getExecutiveRevenue } from './utils/executiveRevenue';
import { useCorpVerticals, refreshCorpVerticals } from './hooks/useCorpVerticals';
import TicketingReportDialog from './components/TicketingReportDialog';
import GameDayReportDialog from './components/GameDayReportDialog';
import MonthlyBoardReportDialog from './components/MonthlyBoardReportDialog';
import MerchReportDialog from './components/MerchReportDialog';
import { merchBooksRevenue } from './utils/merchBooks';
import { closedCutoffFrom, corpGoalsFrom, corpVertical, compareWithBooks, filterToClosed, formatBooksEuro, formatClosedMonth, formatCutoffMonth, isSeason2627, openMonthName, periodOf, PHASE_GOAL_SHARE, phaseTargets, inPlayForecast, type CorpVerticalsState } from './utils/corpVerticals';
function convertBigQueryRowsToGameDayCSV(rows: any[]): string {
  if (!rows || rows.length === 0) return '';
  const columns = Object.keys(rows[0]);
  const headerRow = columns.map(col => {
    let header = col;
    header = header.replace(/F_B/gi, 'F&B');
    header = header.replace(/_/g, ' ');
    header = header.replace(/\bEur\b/gi, '$');
    header = header.replace(/\bNum\b/gi, '#');
    header = header.replace(/\bPct\b/gi, '%');
    return header;
  }).join(',');
  const formatValue = (val: any): string => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'object' && val.value) return String(val.value);
    if (typeof val === 'number') return val.toString();
    const str = String(val);
    return str.includes(',') || str.includes('"') || str.includes('\n') ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const dataRows = rows.map(row => columns.map(col => formatValue(row[col])).join(','));
  return [headerRow, ...dataRows].join('\n');
}

function convertBigQueryRowsToSponsorCSV(rows: any[]): string {
  if (!rows || rows.length === 0) return '';
  const columns = Object.keys(rows[0]);
  const headerRow = columns.map(col => col.replace(/_/g, ' ')).join(',');
  const formatValue = (val: any): string => {
    if (val === null || val === undefined) return '';
    if (typeof val === 'object' && val.value) return String(val.value);
    if (typeof val === 'number') return val.toString();
    const str = String(val);
    return str.includes(',') || str.includes('"') || str.includes('\n') ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const dataRows = rows.map(row => columns.map(col => formatValue(row[col])).join(','));
  return [headerRow, ...dataRows].join('\n');
}
import { getCsvFromFirebase, saveCsvToFirebase } from './services/dbService';
import { isFirebaseConfigured } from './firebaseConfig';

const getDayName = (dateStr: string) => {
  const day = fixtureDay(dateStr);
  return day ? new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) : '';
};

// --- PLACEHOLDER MODULE VIEW ---
const PlaceholderView = ({ moduleName, icon: Icon }: { moduleName: string, icon: any }) => {
  const { t } = useLanguage();
  return (
  <div className="flex flex-col items-center justify-center h-[calc(100vh-200px)] text-center p-8 animate-fade-in pt-6">
    <div className="w-24 h-24 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center mb-6 shadow-inner relative overflow-hidden">
        <Icon size={40} className="text-gray-400 relative z-10" />
        <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/50 to-transparent opacity-50"></div>
    </div>
    <h2 className="text-3xl font-bold text-gray-800 dark:text-white mb-2">{moduleName}</h2>
    <p className="text-gray-500 dark:text-gray-400 max-w-md mb-8">
      {t('This revenue vertical is currently being integrated into the PV Revenue Center.')} {t('Data pipelines are under construction.')}
    </p>
    <div className="flex items-center gap-2 px-4 py-2 bg-yellow-50 dark:bg-yellow-900/30 border border-yellow-200 dark:border-yellow-800 rounded-full text-yellow-700 dark:text-yellow-400 text-xs font-bold uppercase tracking-wider">
      <Construction size={14} />
      {t('Module In Development')}
    </div>
  </div>
  );
};

// --- REVENUE CENTER HOME ---
const RevenueHome = ({ 
    ticketingRevenue,
    gameDayTicketing,
    gameDayViewTicketing,
    gameDayRevenue, 
    sponsorshipRevenue,
    sponsorshipHasData,
    merchRevenue,
    merchGameDayRevenue,
    onNavigate,
    onAiClick,
    gamesPlayed,
    executiveRevenue,
    onExecutiveContext,
    seasonFilter,
    onSeasonChange,
    activeFilters,
    onClearFilters,
    corpVerticals,
    pageClosedTotals,
    yoyStats
}: { 
    modules: any[], 
    ticketingRevenue: number,
    gameDayTicketing: number,
    gameDayViewTicketing: number,
    gameDayRevenue: number, 
    sponsorshipRevenue: number,
    sponsorshipHasData: boolean,
    merchRevenue: number,
    merchGameDayRevenue: number,
    onNavigate: (id: RevenueModule) => void,
    onAiClick: (prompt: string) => void,
    gamesPlayed: number,
    executiveRevenue: ReturnType<typeof getExecutiveRevenue>,
    onExecutiveContext: (context: string) => void,
    seasonFilter: string,
    onSeasonChange: (s: string) => void,
    activeFilters: { seasons: string[]; leagues: string[]; opponents: string[]; zones: string[] },
    onClearFilters: () => void,
    corpVerticals?: CorpVerticalsState,
    pageClosedTotals?: { ticketing: number | null; gameday: number | null; merchandising: number | null } | null,
    yoyStats: {
        seasons: Array<{
            season: string,
            ticketing: number,
            ticketingActual: number,
            ticketingGames: number,
            avgAtt: number,
            gameDay: number,
            gameDayActual: number,
            gameDayGames: number,
            sponsorship: number,
            corpTix: number,
            isProjected: boolean
        }>,
        chartData: Array<{
            vertical: string,
            '23-24': number,
            '24-25': number,
            '25-26': number,
            '26-27': number | null,
            isProjected: boolean
        }>,
        corpTixBySeason: {
            '23-24': number,
            '24-25': number,
            '25-26': number,
            '26-27': number
        }
    }
}) => {
    const { t } = useLanguage();
    const [corpTixInSponsorship, setCorpTixInSponsorship] = useState(true);
    const [bopsYTD, setBopsYTD] = useState(0);
    const [venueOpsYTD, setVenueOpsYTD] = useState(0);
    const [vbRevenueYTD, setVbRevenueYTD] = useState(0);
    const [vbHasSheetData, setVbHasSheetData] = useState(false);
    const [sheetDataMonths, setSheetDataMonths] = useState(7);
    // Home card whose books marker was tapped (touch has no hover tooltip).
    const [openBooksDetail, setOpenBooksDetail] = useState<string | null>(null);
    // July-first monthly ledger totals, to compare the closed months with the books.
    const [bopsMonthly, setBopsMonthly] = useState<number[] | null>(null);
    const [venueOpsMonthly, setVenueOpsMonthly] = useState<number[] | null>(null);
    const [vbMonthly, setVbMonthly] = useState<number[] | null>(null);

    const detectLastDataMonth = (items: { values: number[] }[]): number => {
      let lastMonth = 0;
      for (const item of items) {
        for (let m = 11; m >= 0; m--) {
          if (item.values[m] !== 0 && m + 1 > lastMonth) { lastMonth = m + 1; break; }
        }
      }
      return lastMonth || 7;
    };

    useEffect(() => {
      const dataMonths: number[] = [];
      fetch('/api/revenue/sheet-data/bops')
        .then(r => r.json())
        .then(res => {
          if (res.success && res.data) {
            const parsed = parseBopsSheetData(res.data);
            if (parsed) {
              const ytd = parsed.monthlyRevenue.reduce((s: number, item: any) => s + item.values.reduce((a: number, b: number) => a + b, 0), 0);
              setBopsYTD(ytd);
              setBopsMonthly(new Array(12).fill(0).map((_, m) => parsed.monthlyRevenue.reduce((acc: number, item: any) => acc + (item.values[m] || 0), 0)));
              dataMonths.push(detectLastDataMonth(parsed.monthlyRevenue));
              setSheetDataMonths(Math.max(...dataMonths));
            }
          }
        })
        .catch(() => {});
      fetch('/api/revenue/sheet-data/venue_ops')
        .then(r => r.json())
        .then(res => {
          if (res.success && res.data) {
            const parsed = parseVenueOpsSheetData(res.data);
            if (parsed) {
              const ytd = parsed.monthlyRevenue.reduce((s: number, item: any) => s + item.values.reduce((a: number, b: number) => a + b, 0), 0);
              setVenueOpsYTD(ytd);
              setVenueOpsMonthly(new Array(12).fill(0).map((_, m) => parsed.monthlyRevenue.reduce((acc: number, item: any) => acc + (item.values[m] || 0), 0)));
              dataMonths.push(detectLastDataMonth(parsed.monthlyRevenue));
              setSheetDataMonths(Math.max(...dataMonths));
            }
          }
        })
        .catch(() => {});
      fetch('/api/revenue/sheet-data/vb_pnl')
        .then(r => r.json())
        .then(res => {
          if (res.success && res.data) {
            const parsed = parseVbPnlSheetData(res.data);
            if (parsed) {
              const ytd = parsed.revenue.reduce((s: number, l: any) => s + l.total, 0);
              setVbRevenueYTD(ytd);
              setVbHasSheetData(true);
              const vbItems = parsed.revenue.map((l: any) => ({ values: l.values || new Array(12).fill(0) }));
              setVbMonthly(new Array(12).fill(0).map((_, m) => vbItems.reduce((acc: number, item: any) => acc + (item.values[m] || 0), 0)));
              dataMonths.push(detectLastDataMonth(vbItems));
              setSheetDataMonths(Math.max(...dataMonths));
            }
          }
        })
        .catch(() => {});
    }, []);

    // Constants
    const TOTAL_GAMES_SEASON = executiveRevenue.ticketing.games;
    const hasLeagueFilter = activeFilters.leagues.length !== 1
        || activeFilters.leagues[0] !== getDefaultRevenueLeagues(seasonFilter)[0];
    const gamesCount = Math.max(gamesPlayed, 1);
    const seasonProgressPct = TOTAL_GAMES_SEASON > 0 ? (gamesPlayed / TOTAL_GAMES_SEASON) * 100 : 0;

    // Annual sponsorship recognition retains its existing season denominator;
    // selecting one competition must not recognize an entire annual contract.
    const seasonProgressFraction = gamesPlayed / getRevenueSeasonGames(seasonFilter, gamesPlayed);

    // 2026/27: goals, earned and closed months come from the management books.
    const useBooks = isSeason2627(seasonFilter);
    const booksOk = useBooks && corpVerticals?.status === 'ok';
    const booksState = useBooks ? corpVerticals?.status ?? 'loading' : null;
    const closedPeriods = corpVerticals?.status === 'ok' ? corpVerticals.data.closedPeriods : [];
    const closedThroughLabel = corpVerticals?.status === 'ok' ? formatClosedMonth(corpVerticals.data.closedThrough) : '—';
    // Small "through November 2026" caption beside every books comparison.
    const throughCaption = booksOk && corpVerticals?.status === 'ok' ? `${t('through')} ${formatCutoffMonth(corpVerticals.data.closedThrough)}` : null;
    const books = (name: Parameters<typeof corpVertical>[1]) => useBooks ? corpVertical(corpVerticals, name) : null;
    const closedMonthsSum = (monthly: number[] | null) => monthly
        ? Math.round(closedPeriods.reduce((acc, period) => acc + (monthly[(Number(period.slice(5, 7)) + 5) % 12] || 0) * 100, 0)) / 100
        : null;
    // Each page's own total for the same closed months (null when the page has no data yet).
    const pageForBooks: Record<string, number | null> = {
        sponsorship: sponsorshipHasData ? Math.round(sponsorshipRevenue * closedPeriods.length / 12 * 100) / 100 : null,
        ticketing: pageClosedTotals?.ticketing ?? null,
        gameday: pageClosedTotals?.gameday ?? null,
        bops: closedMonthsSum(bopsMonthly),
        venue_ops: closedMonthsSum(venueOpsMonthly),
        sg: closedMonthsSum(vbMonthly),
        merchandising: pageClosedTotals?.merchandising ?? null,
    };
    // A 2026/27 goal is either the books' goal_full_year or unavailable (never an old constant).
    const goalFor = (name: Parameters<typeof corpVertical>[1], historical: number | null) =>
        useBooks ? books(name)?.goal_full_year ?? null : historical;

    // 7 Revenue Verticals with actual data for Ticketing, GameDay, Sponsorship
    // isProrated: Sponsorship contracts are signed for the full year but recognized over time
    // hasData: indicates if this vertical has real data connected
    // pacingType: 'monthly' (time-based), 'games' (by games played), 'monthClosed' (last closed month), 'daily' (day of season)
    const baseVerticals = [
      { 
          id: 'sponsorship', 
          name: 'Sponsorship', 
          signedValue: sponsorshipRevenue,
          current: sponsorshipRevenue * seasonProgressFraction,
          target: goalFor('Sponsorship', getSponsorshipSeasonTarget(seasonFilter)),
          booksName: 'Sponsorship' as const,
          pacingType: 'monthly' as const,
          icon: Flag, colorClass: 'text-blue-600', bgClass: 'bg-blue-50', barClass: 'bg-blue-500', isVariable: false, isProrated: true, hasData: sponsorshipHasData
      },
      { 
          id: 'ticketing', 
          name: 'Ticketing', 
          current: ticketingRevenue, 
          target: executiveRevenue.ticketing.goalUnavailable ? null : executiveRevenue.ticketing.target,
          booksName: 'Ticketing' as const,
          revenueStream: executiveRevenue.ticketing,
          pacingType: 'games' as const,
          icon: Ticket, colorClass: 'text-red-600', bgClass: 'bg-red-50', barClass: 'bg-red-500', isVariable: true, isProrated: false, hasData: gamesPlayed > 0
      },
      { 
          id: 'gameday', 
          name: 'GameDay', 
          current: gameDayRevenue, 
          target: executiveRevenue.gameDay.goalUnavailable ? null : executiveRevenue.gameDay.target,
          booksName: 'GameDay' as const,
          revenueStream: executiveRevenue.gameDay,
          pacingType: 'games' as const,
          icon: Calendar, colorClass: 'text-indigo-600', bgClass: 'bg-indigo-50', barClass: 'bg-indigo-500', isVariable: true, isProrated: false, hasData: executiveRevenue.gameDay.hasData
      },
      { 
          id: 'sg', 
          name: 'Varese Basketball', 
          current: vbRevenueYTD, 
          target: goalFor('Varese Basketball', HISTORICAL_TARGET_VB), 
          booksName: 'Varese Basketball' as const,
          pacingType: 'monthClosed' as const,
          icon: GraduationCap, colorClass: 'text-teal-600', bgClass: 'bg-teal-50', barClass: 'bg-teal-500', isVariable: false, isProrated: false, hasData: vbHasSheetData 
      },
      { 
          id: 'bops', 
          name: 'BOps', 
          current: bopsYTD, 
          target: goalFor('BOps', HISTORICAL_TARGET_BOPS), 
          booksName: 'BOps' as const,
          pacingType: 'monthClosed' as const,
          icon: Activity, colorClass: 'text-emerald-600', bgClass: 'bg-emerald-50', barClass: 'bg-emerald-500', isVariable: false, isProrated: false, hasData: bopsYTD > 0 
      },
      { 
          id: 'venue_ops', 
          name: 'Venue Ops', 
          current: venueOpsYTD, 
          target: goalFor('Venue Operations', HISTORICAL_TARGET_VENUE_OPS), 
          booksName: 'Venue Operations' as const,
          pacingType: 'monthClosed' as const,
          icon: Landmark, colorClass: 'text-slate-600', bgClass: 'bg-slate-50', barClass: 'bg-slate-500', isVariable: false, isProrated: false, hasData: venueOpsYTD > 0 
      },
      { 
          id: 'merchandising', 
          name: 'Merchandising', 
          current: Math.max(0, merchRevenue - merchGameDayRevenue), 
          target: goalFor('Merchandising', HISTORICAL_TARGET_MERCH), 
          booksName: 'Merchandising' as const,
          pacingType: 'daily' as const,
          icon: ShoppingBag, colorClass: 'text-orange-600', bgClass: 'bg-orange-50', barClass: 'bg-orange-500', isVariable: false, isProrated: false, hasData: merchRevenue > 0 
      },
    ];
    // With the books available, these cards show "Earned (books)" and pace it against goal_to_date.
    const verticalPerformance = baseVerticals.map(v => {
        const goalUnavailable = v.target === null;
        const book = booksOk && v.booksName ? books(v.booksName) : null;
        if (!book) return { ...v, target: v.target ?? 0, fullYearGoal: v.target ?? 0, ifQualify: 0, goalUnavailable, books: null, inPlay: null };
        const pageValue = pageForBooks[v.id] ?? null;
        // In-play target: Ticketing/GameDay = goals of the phases in play at the page's share
        // (qualification phases not yet reached stay out, shown as "If we qualify");
        // other verticals = full-year goal. A competition filter keeps its own fixture share.
        const share = v.id === 'ticketing' ? PHASE_GOAL_SHARE.ticketing : v.id === 'gameday' ? PHASE_GOAL_SHARE.gameday : null;
        const split = share !== null && !hasLeagueFilter && corpVerticals?.status === 'ok'
            ? phaseTargets(corpVerticals.data.phases, closedPeriods, share) : null;
        const fullYearGoal = v.target ?? 0;
        const inPlay = goalUnavailable ? null : inPlayForecast(book.earned_to_date, book.goal_to_date, split ? split.inPlay : fullYearGoal);
        return {
            // Game-paced streams still need played fixtures for their forecast and totals.
            ...v, target: inPlay ? inPlay.inPlayTarget : fullYearGoal, fullYearGoal, ifQualify: inPlay && split ? split.ifQualify : 0,
            goalUnavailable, current: book.earned_to_date, hasData: v.pacingType === 'games' ? v.hasData : true,
            books: { earned: book.earned_to_date, goalToDate: book.goal_to_date, pageValue, ...compareWithBooks(book.earned_to_date, pageValue) },
            inPlay,
        };
    });

    // Calculate days into season for daily pacing (season = Jul 1 - Jun 30)
    const today = new Date();
    const seasonStart = new Date(today.getFullYear(), 6, 1); // Jul 1
    if (today < seasonStart) seasonStart.setFullYear(seasonStart.getFullYear() - 1);
    const seasonEnd = new Date(seasonStart.getFullYear() + 1, 5, 30); // Jun 30
    const totalSeasonDays = Math.round((seasonEnd.getTime() - seasonStart.getTime()) / (1000 * 60 * 60 * 24));
    const daysIntoSeason = Math.round((today.getTime() - seasonStart.getTime()) / (1000 * 60 * 60 * 24));
    const dailyProgressFraction = Math.min(daysIntoSeason / totalSeasonDays, 1);

    // Month-closed pacing: uses actual loaded data months (e.g. Jan data = 7/12)
    const monthClosedFraction = (booksOk ? closedPeriods.length : sheetDataMonths) / 12;

    // Calculate pacing for each vertical with differential logic
    const verticalsWithPacing = verticalPerformance.map(v => {
        let pacePct: number;
        let expectedAtThisPoint: number;
        let paceMarkerPct: number; // Where the pace marker sits on the progress bar (0-100)
        
        if (v.books) {
            // Books: earned to date against the goal to date for the closed months.
            expectedAtThisPoint = v.books.goalToDate;
            paceMarkerPct = v.target > 0 ? Math.min(v.books.goalToDate / v.target * 100, 100) : 0;
        } else switch (v.pacingType) {
            case 'games':
                // Each provider's actuals and completed-game count stay together.
                paceMarkerPct = v.revenueStream && v.revenueStream.games > 0
                    ? v.revenueStream.played / v.revenueStream.games * 100 : 0;
                expectedAtThisPoint = v.target * paceMarkerPct / 100;
                break;
            case 'monthly':
                // Monthly/time-based: even distribution across the season
                expectedAtThisPoint = v.target * seasonProgressFraction;
                paceMarkerPct = seasonProgressFraction * 100;
                break;
            case 'monthClosed':
                // Month-closed: pace by last closed month (Jan=7/12, Feb=8/12, etc.)
                expectedAtThisPoint = v.target * monthClosedFraction;
                paceMarkerPct = monthClosedFraction * 100;
                break;
            case 'daily':
                // Daily: pace by actual day of the season
                expectedAtThisPoint = v.target * dailyProgressFraction;
                paceMarkerPct = dailyProgressFraction * 100;
                break;
        }
        
        pacePct = expectedAtThisPoint > 0 ? ((v.current / expectedAtThisPoint) - 1) * 100 : 0;
        
        // Projected finish calculation
        let projectedFinish: number;
        if (v.inPlay) {
            // Books: in-play target × (1 + pace), following the budget's own monthly phasing.
            projectedFinish = v.inPlay.projection;
        } else if (v.pacingType === 'games' && v.books && closedPeriods.length > 0 && v.revenueStream && v.revenueStream.played > 0) {
            // Earned through the cut-off over the home games played through the cut-off.
            projectedFinish = v.books.earned / v.revenueStream.played * v.revenueStream.games;
        } else if (v.pacingType === 'games') {
            projectedFinish = v.revenueStream?.projectedFinish ?? 0;
        } else if (v.isProrated && 'signedValue' in v) {
            projectedFinish = v.signedValue as number;
        } else if (v.pacingType === 'monthClosed' || (v.books && v.pacingType === 'daily')) {
            // Earned through the last closed month, extended over the season.
            projectedFinish = monthClosedFraction > 0 ? v.current / monthClosedFraction : v.current;
        } else if (v.pacingType === 'daily') {
            projectedFinish = dailyProgressFraction > 0 ? v.current / dailyProgressFraction : v.current;
        } else {
            projectedFinish = v.current;
        }
        
        return { ...v, pacePct, expectedAtThisPoint, projectedFinish, paceMarkerPct,
            forecast: compareRevenueForecast(projectedFinish, v.target, v.hasData && !v.goalUnavailable) };
    });

    // Filter verticals with actual data for aggregates
    const verticalsWithData = verticalsWithPacing.filter(v => v.hasData);

    // SORTED VERTICALS (Only those with data, highest YTD first)
    const sortedVerticals = [...verticalsWithData].sort((a, b) => b.current - a.current);
    const worstPacingVertical = [...verticalsWithData].sort((a, b) => a.pacePct - b.pacePct)[0];

    // AGGREGATES (Only verticals with actual data)
    const totalRevenueYTD = verticalsWithData.reduce((acc, v) => acc + v.current, 0);
    const totalTarget = verticalsWithData.reduce((acc, v) => acc + v.target, 0);
    const totalRevenueProjected = verticalsWithData.reduce((acc, v) => acc + v.projectedFinish, 0);
    
    // PACING LOGIC - weighted average accounted % across verticals
    const totalExpected = verticalsWithData.reduce((acc, v) => acc + v.expectedAtThisPoint, 0);
    const weightedAccountedPct = totalTarget > 0
        ? verticalsWithData.reduce((acc, v) => acc + (v.paceMarkerPct * (v.target / totalTarget)), 0)
        : seasonProgressPct;
    const ytdDifference = totalRevenueYTD - totalExpected;
    // Known annual/monthly forecasts remain available even before the first game.
    const seasonForecast = compareRevenueForecast(totalRevenueProjected, totalTarget,
        verticalsWithData.some(v => v.forecast.available));
    const projectionDiff = seasonForecast.difference ?? 0;
    // Qualification phases not yet reached: never in the target or the projection, shown apart.
    const ifQualifyTotal = verticalsWithData.reduce((acc, v) => acc + v.ifQualify, 0);
    const formatQualify = (value: number) => `${t('If we qualify')}: + ${formatBooksEuro(value).replace(/,\d{2}$/, '')}`;

    // Ticketing + GameDay: with the books, the same in-play rule as the cards; otherwise the games baseline.
    const tixRow = verticalsWithPacing.find(v => v.id === 'ticketing');
    const gdRow = verticalsWithPacing.find(v => v.id === 'gameday');
    const combinedInPlay = tixRow?.inPlay && gdRow?.inPlay && tixRow.hasData && gdRow.hasData;
    const combinedProjection = combinedInPlay ? tixRow.projectedFinish + gdRow.projectedFinish : executiveRevenue.combined.projectedFinish;
    const combinedTarget = combinedInPlay ? tixRow.target + gdRow.target : executiveRevenue.combined.target;
    const combinedForecast = combinedInPlay
        ? compareRevenueForecast(combinedProjection, combinedTarget, !executiveRevenue.combined.goalUnavailable)
        : executiveRevenue.combined.forecast;
    const combinedIfQualify = combinedInPlay ? tixRow.ifQualify + gdRow.ifQualify : 0;

    // Share the exact displayed calculations (including independent sheet streams)
    // with the advisor, rather than maintaining another set of budgets in App.
    const executiveContext = JSON.stringify({
        module: 'EXECUTIVE_OVERVIEW',
        seasons: activeFilters.seasons, leagues: activeFilters.leagues,
        gamesPlayed, totalGames: TOTAL_GAMES_SEASON,
        definitions: 'Ticketing includes all ticket sales. GameDay is total revenue minus Ticketing. 2026/27: pace = earned to date / goal to date - 1 (closed months); projection = in-play target x (1 + pace); target = in-play target (Ticketing/GameDay: competition phases in play; others: full-year goal). Qualification phases not yet reached are excluded and reported as ifWeQualify. Aggregate totals include only connected streams; missing forecasts are null, not zero.',
        streams: verticalsWithPacing.map(v => ({
            id: v.id, target: v.target, fullYearGoal: v.fullYearGoal, ifWeQualify: v.ifQualify, hasData: v.hasData,
            actual: v.hasData ? v.current : null,
            projectedFinish: v.forecast.available ? v.projectedFinish : null,
            forecastVsTarget: v.forecast,
            ytdPacingPercent: v.hasData ? v.pacePct : null,
            // Prorated goal compared with the actual (goal_to_date when the books are read).
            expectedToDate: v.hasData ? v.expectedAtThisPoint : null,
            ...('signedValue' in v ? { signedValue: v.signedValue } : {}),
            ...(v.revenueStream ? { gamesPlayed: v.revenueStream.played, totalGames: v.revenueStream.games } : {}),
        })),
        paceThrough: booksOk && corpVerticals?.status === 'ok' ? corpVerticals.data.closedThrough : null,
        totals: { actual: totalRevenueYTD, target: totalTarget,
            projectedFinish: seasonForecast.available ? totalRevenueProjected : null,
            forecastVsTarget: seasonForecast, ytdDifference, ifWeQualify: ifQualifyTotal },
        ticketingAndGameDay: { ...executiveRevenue.combined, target: combinedTarget, forecast: combinedForecast,
            projectedFinish: combinedForecast.available ? combinedProjection : null, ifWeQualify: combinedIfQualify },
    });
    useEffect(() => onExecutiveContext(executiveContext), [executiveContext, onExecutiveContext]);

    const fixedTicketing = ticketingRevenue - gameDayTicketing;
    const variableYTD = gameDayTicketing + gameDayRevenue;
    const sponsorshipProrated = verticalsWithData.find(v => v.id === 'sponsorship')?.current || 0;
    const fixedYTD = sponsorshipProrated + fixedTicketing;
    const currentVariableRunRate = variableYTD / gamesCount;

    // Helper for formatting
    const formatCompact = (val: number) => {
        const absVal = Math.abs(val);
        const sign = val < 0 ? '-' : '';
        if (absVal >= 1000000) return `${sign}€${(absVal/1000000).toFixed(2)}M`;
        if (absVal >= 1000) return `${sign}€${(absVal/1000).toFixed(0)}k`;
        return `€${val.toFixed(0)}`;
    };

    return (
        <div className="max-w-7xl mx-auto animate-fade-in space-y-6 pt-2 pb-12">
            {booksState === 'error' && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                    <span>{t('Goals unavailable: the management books could not be read. No goal is shown rather than an old figure.')}</span>
                </div>
            )}
            
            {/* Top Bar: Title & Season Selector */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{t('Executive Overview')}</h1>
                    <p className="text-gray-500 dark:text-gray-400 text-sm">{t('Season')} {seasonFilter} • {gamesPlayed} {t('of')} {TOTAL_GAMES_SEASON} {t('games played')}{throughCaption && <span className="text-xs"> · {throughCaption}</span>}</p>
                    {isSeason26_27(seasonFilter) && activeFilters.leagues.includes('All') && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('Baseline: 15 LBA + 3 guaranteed BCL + 1 friendly')}</p>}
                </div>
                
                <div className="flex items-center gap-3">
                    <div className="relative">
                        <select 
                            value={seasonFilter}
                            onChange={(e) => onSeasonChange(e.target.value)}
                            className="appearance-none bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 py-2 pl-4 pr-10 rounded-lg text-sm font-bold focus:outline-none focus:ring-2 focus:ring-red-500 shadow-sm cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800"
                        >
                            <option value="26-27">{t('Season')} 26-27</option>
                            <option value="25-26">{t('Season')} 25-26</option>
                            <option value="24-25">{t('Season')} 24-25</option>
                            <option value="23-24">{t('Season')} 23-24</option>
                        </select>
                        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-500 dark:text-gray-400">
                            <ChevronDown size={16} />
                        </div>
                    </div>
                </div>
            </div>

            {/* Active Filters Indicator */}
            {(hasLeagueFilter || !activeFilters.opponents.includes('All') || !activeFilters.zones.includes('All')) && (
                <div className="flex flex-wrap items-center gap-2 p-3 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 rounded-lg">
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-400">{t('Active Filters')}:</span>
                    {hasLeagueFilter && (
                        <span className="text-xs bg-amber-100 dark:bg-amber-800/40 text-amber-800 dark:text-amber-300 px-2 py-1 rounded-full">{t('League')}: {activeFilters.leagues.join(', ')}</span>
                    )}
                    {!activeFilters.opponents.includes('All') && (
                        <span className="text-xs bg-amber-100 dark:bg-amber-800/40 text-amber-800 dark:text-amber-300 px-2 py-1 rounded-full">{t('Opponents')}: {activeFilters.opponents.length}</span>
                    )}
                    {!activeFilters.zones.includes('All') && (
                        <span className="text-xs bg-amber-100 dark:bg-amber-800/40 text-amber-800 dark:text-amber-300 px-2 py-1 rounded-full">{t('Zones')}: {activeFilters.zones.join(', ')}</span>
                    )}
                    <button 
                        onClick={onClearFilters}
                        className="ml-auto text-xs font-bold text-red-600 hover:text-red-800 dark:hover:text-red-400 flex items-center gap-1 px-2 py-1 rounded hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                    >
                        <X size={12} /> {t('Clear All')}
                    </button>
                </div>
            )}

            {/* AI Executive Summary */}
            <div className="hidden md:block relative bg-gradient-to-br from-slate-900 to-slate-800 rounded-2xl p-6 text-white shadow-xl overflow-hidden border border-slate-700">
                <div className="absolute top-4 right-4 opacity-30">
                    <AIAvatar size="sm" />
                </div>
                <div className="relative z-10">
                    <div className="mb-4">
                        <h3 className="font-bold text-sm mb-2 flex items-center gap-2 text-slate-300 uppercase tracking-wide">
                            <MessageSquare size={16} /> {t('Strategic Assessment')}
                        </h3>
                        <p className="text-white/90 text-lg font-medium leading-relaxed">
                            {seasonForecast.available ? (
                                <>
                                    {t('Projected Revenue')}: <strong>{formatCompact(totalRevenueProjected)}</strong>
                                    {' '}({projectionDiff >= 0 ? '+' : ''}{formatCompact(projectionDiff)} {t('vs season target')}).
                                    <span className="text-slate-300"> {t('YTD vs Expected')}: <span className={ytdDifference >= 0 ? 'text-green-400' : 'text-red-400'}>{ytdDifference >= 0 ? '+' : ''}{formatCompact(ytdDifference)}</span>.</span>
                                    {ifQualifyTotal > 0 && <span data-testid="if-qualify-total" className="block text-sm text-slate-400">{formatQualify(ifQualifyTotal)}</span>}
                                </>
                            ) : t('No revenue projection available.')}
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button onClick={() => onAiClick("Give me a full executive summary of our revenue performance. Where are we strong and where do we need to focus?")} className="bg-white/10 backdrop-blur-md text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-white/20 transition-colors border border-white/20">
                            {t('Executive Summary')}
                        </button>
                        <button onClick={() => onAiClick("Which revenue vertical is most at risk of missing target? What specific actions should we take this week?")} className="bg-white/10 backdrop-blur-md text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-white/20 transition-colors border border-white/20">
                            {t('Risk Assessment')}
                        </button>
                        <button onClick={() => onAiClick("What are the top 3 revenue opportunities we should prioritize right now to close the gap to target?")} className="bg-white/10 backdrop-blur-md text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-white/20 transition-colors border border-white/20">
                            {t('Top Opportunities')}
                        </button>
                        <button onClick={() => onAiClick("Compare our year-over-year performance. Are we ahead or behind last season and why?")} className="bg-white/10 backdrop-blur-md text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-white/20 transition-colors border border-white/20">
                            {t('YoY Comparison')}
                        </button>
                    </div>
                </div>
            </div>

            {/* MAIN PACE WIDGET (Stacked Bar) */}
            <div className="bg-white dark:bg-gray-900 rounded-2xl p-6 border border-gray-200 dark:border-gray-700 shadow-sm relative overflow-hidden">
                <div className="flex flex-wrap justify-between items-end gap-3 mb-4">
                    <div>
                        <h2 className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-1">{t('Season Pacing')}</h2>
                        <div className="flex items-baseline gap-3">
                            <span className="text-4xl font-extrabold text-gray-900 dark:text-white">{formatCompact(totalRevenueYTD)}</span>
                            <span className="text-lg text-gray-400 dark:text-gray-500 font-medium">/ {formatCompact(totalTarget)}</span>
                        </div>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{verticalsWithData.some(v => v.inPlay) ? t('Revenue YTD / Target in play') : t('Revenue YTD / Season Target')}</p>
                        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                            {t('YTD vs Expected')}: <span className={`font-semibold ${ytdDifference >= 0 ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>{ytdDifference >= 0 ? '+' : ''}{formatCompact(ytdDifference)}</span>
                        </p>
                        {throughCaption && <p className="text-[10px] text-gray-400 dark:text-gray-500">{throughCaption}</p>}
                    </div>
                    <div className={`ml-auto text-right px-4 py-2 rounded-lg ${!seasonForecast.available ? 'bg-gray-50 dark:bg-gray-800' : seasonForecast.onTarget ? 'bg-green-50 dark:bg-green-900/30' : 'bg-red-50 dark:bg-red-900/30'}`}>
                        <p className="text-xs font-bold uppercase text-gray-500 dark:text-gray-400">
                            {t('Forecast vs Target')}
                        </p>
                        <p className={`text-2xl font-bold ${!seasonForecast.available ? 'text-gray-400' : seasonForecast.onTarget ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                            {seasonForecast.percent === null ? '—' : `${seasonForecast.percent >= 0 ? '+' : ''}${seasonForecast.percent.toFixed(1)}%`}
                        </p>
                        <div className="mt-1 mb-2">
                            <p className="text-[10px] text-gray-500 dark:text-gray-400">{t('Projected Revenue')}</p>
                            <p className="text-sm font-semibold text-gray-900 dark:text-white">
                                {seasonForecast.available ? formatCompact(totalRevenueProjected) : '—'}
                            </p>
                        </div>
                        <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
                            {seasonForecast.available ? `${projectionDiff >= 0 ? '+' : ''}${formatCompact(projectionDiff)} ${t('vs season target')}` : t('No revenue projection available.')}
                        </p>
                        {ifQualifyTotal > 0 && <p className="text-[10px] text-gray-400 dark:text-gray-500">{formatQualify(ifQualifyTotal)}</p>}
                    </div>
                </div>

                {/* Stacked Progress Bar */}
                <div className="relative h-8 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden mb-3 flex border border-gray-200 dark:border-gray-700">
                    {/* Weighted Accounted Marker */}
                    <div 
                        className="absolute top-0 bottom-0 border-r-2 border-dashed border-gray-800 z-20 opacity-60"
                        style={{ width: `${weightedAccountedPct}%` }}
                    >
                        <div className="bg-gray-800 text-white text-[9px] font-bold px-1.5 py-0.5 rounded absolute -bottom-5 right-0 transform translate-x-1/2 whitespace-nowrap">
                            {weightedAccountedPct.toFixed(0)}% {t('Accounted')}
                        </div>
                    </div>

                    {/* Stacked Segments (YTD) */}
                    {sortedVerticals.map((v) => {
                        const widthPct = totalTarget > 0 ? (v.current / totalTarget) * 100 : 0;
                        if (widthPct <= 0) return null;
                        return (
                            <div 
                                key={v.id}
                                className={`h-full ${v.barClass} first:rounded-l-full relative group transition-all duration-300 hover:brightness-110 cursor-help`}
                                style={{ width: `${widthPct}%` }}
                            >
                                {/* Enhanced Tooltip */}
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 bg-slate-900 text-white text-xs rounded-lg shadow-xl opacity-0 group-hover:opacity-100 transition-all duration-200 z-50 min-w-[180px] pointer-events-none">
                                    <div className="p-3 border-b border-slate-700 font-bold bg-slate-950 rounded-t-lg flex justify-between items-center">
                                        <span>{t(v.name)}</span>
                                        <span className={`text-xs px-1.5 py-0.5 rounded ${v.isVariable ? 'bg-purple-600' : v.isProrated ? 'bg-cyan-600' : 'bg-blue-600'}`}>
                                            {v.isVariable ? t('Variable') : v.isProrated ? t('Prorated') : t('Fixed')}
                                        </span>
                                    </div>
                                    <div className="p-3 space-y-2">
                                        {v.isProrated && 'signedValue' in v && (
                                            <div className="flex justify-between">
                                                <span className="text-slate-400">{t('Signed (Full Year)')}:</span>
                                                <span className="font-mono text-cyan-400">{formatCompact(v.signedValue as number)}</span>
                                            </div>
                                        )}
                                        <div className="flex justify-between">
                                            <span className="text-slate-400">{v.isProrated ? t('Recognized YTD') : t('YTD Collected')}:</span>
                                            <span className="font-mono font-bold">{formatCompact(v.current)}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-400">{v.inPlay && v.ifQualify > 0 ? t('Target (in play)') : t('Season Target')}:</span>
                                            <span className="font-mono text-slate-300">{formatCompact(v.target)}</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-slate-400">{t('Achievement')}:</span>
                                            <span className="font-mono text-blue-400">{v.target > 0 ? `${((v.current / v.target) * 100).toFixed(1)}%` : '—'}</span>
                                        </div>
                                        <div className="flex justify-between border-t border-slate-700 pt-2 mt-1">
                                            <span className="text-slate-400">{t('Pace vs Time')}:</span>
                                            <span className={`font-mono font-bold ${v.pacePct >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                                                {v.pacePct >= 0 ? '+' : ''}{v.pacePct.toFixed(1)}%
                                            </span>
                                        </div>
                                        {(v.isVariable || v.isProrated) && (
                                            <div className="flex justify-between">
                                                <span className="text-slate-400">{v.isProrated ? t('Full Year') : t('Projected')}:</span>
                                                <span className="font-mono text-purple-400">{v.forecast.available ? formatCompact(v.projectedFinish) : '—'}</span>
                                            </div>
                                        )}
                                    </div>
                                    <div className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-x-8 border-x-transparent border-t-8 border-t-slate-900"></div>
                                </div>
                            </div>
                        );
                    })}
                </div>
                
                {/* Legend */}
                <div className="flex flex-wrap gap-3 justify-center mt-5">
                    {sortedVerticals.map((v) => (
                        <div key={v.id} className="flex items-center gap-1.5">
                            <div className={`w-2.5 h-2.5 rounded-full ${v.barClass}`}></div>
                            <span className="text-[10px] font-medium text-gray-600 dark:text-gray-400">{t(v.name)}</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* 7 VERTICAL SCORE CARDS */}
            <div>
                <h3 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">{t('Revenue Verticals')}</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
                    {verticalsWithPacing.map((v) => {
                        const progressPct = v.hasData && v.target > 0 ? Math.min((v.current / v.target) * 100, 100) : 0;
                        const isOnTrack = v.forecast.onTarget;
                        
                        // Every card has the same rows at the same heights: icon; figure (+ tick/marker);
                        // caption; goal; bar; name + %; forecast. Nothing else, and nothing overflows.
                        const cardShell = 'relative h-full rounded-xl border p-4 shadow-sm';
                        const cardBody = 'flex h-full min-w-0 flex-col overflow-hidden';
                        const lineCaption = 'h-6 line-clamp-2 break-words text-[9px] leading-3';
                        const lineGoal = 'mb-2 h-4 truncate text-[10px] leading-4';

                        // Card for verticals WITHOUT data - Coming Soon
                        if (!v.hasData) {
                            return (
                                <div key={v.id} data-testid={`vertical-card-${v.id}`} className={`${cardShell} bg-gray-50 dark:bg-gray-950 border-dashed border-gray-300 dark:border-gray-700`}>
                                    <div className={cardBody}>
                                        <div className="flex h-8 items-center gap-2 mb-3">
                                            <div className={`w-8 h-8 bg-gray-100 dark:bg-gray-800 rounded-lg flex items-center justify-center`}>
                                                <v.icon size={16} className="text-gray-400 dark:text-gray-500" />
                                            </div>
                                        </div>
                                        <p className="h-6 truncate text-sm font-medium leading-6 text-gray-400 dark:text-gray-500">{t('Coming Soon')}</p>
                                        <p className={`${lineCaption} text-gray-300 dark:text-gray-600`}>&nbsp;</p>
                                        <p className={`${lineGoal} text-gray-300 dark:text-gray-600`}>{t('Target')}: {v.goalUnavailable ? '—' : formatCompact(v.target)}</p>
                                        <div className="h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full mb-1" />
                                        <div className="flex min-w-0 items-center justify-between gap-1">
                                            <span className="truncate text-[10px] text-gray-400 dark:text-gray-500">{t(v.name)}</span>
                                            <span className="shrink-0 text-[10px] font-medium text-gray-400 dark:text-gray-500">—</span>
                                        </div>
                                        <div className="mt-auto pt-2 text-right">
                                            <p className="truncate text-[9px] text-gray-400 dark:text-gray-500">{t('Forecast vs Target')}</p>
                                            <p className="truncate text-[10px] text-gray-400 dark:text-gray-500">{t('Projected Revenue')}</p>
                                            <p className="truncate text-sm font-semibold text-gray-400 dark:text-gray-500">—</p>
                                        </div>
                                    </div>
                                </div>
                            );
                        }

                        // Page total vs the books: tick when they match, amber marker otherwise (detail in the tooltip).
                        const booksDetail = v.books && !v.books.matches
                            ? (v.books.pageValue === null
                                ? `${t('Page total not available')} · ${t('books')} ${formatBooksEuro(v.books.earned)}`
                                : `${t('Page')} ${formatBooksEuro(v.books.pageValue)} ${t('vs books')} ${formatBooksEuro(v.books.earned)}, ${t('differs by')} ${formatBooksEuro(Math.abs(v.books.difference ?? 0))}`)
                            : null;
                        const showBooksDetail = booksDetail !== null && openBooksDetail === v.id;

                        // Card for verticals WITH data
                        return (
                            <div 
                                key={v.id} 
                                data-testid={`vertical-card-${v.id}`}
                                className={`${cardShell} bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 group hover:shadow-md hover:border-gray-300 dark:hover:border-gray-600 transition-all cursor-pointer`}
                                onClick={() => onNavigate(v.id as RevenueModule)}
                            >
                              <div className={cardBody}>
                                {/* Icon */}
                                <div className="flex h-8 items-center gap-2 mb-3">
                                    <div className={`w-8 h-8 ${v.bgClass} rounded-lg flex items-center justify-center`}>
                                        <v.icon size={16} className={v.colorClass} />
                                    </div>
                                    <span className={`text-[10px] font-bold uppercase ${v.isVariable ? 'text-purple-600' : v.isProrated ? 'text-cyan-600' : 'text-gray-500 dark:text-gray-400'}`}>
                                        {v.isVariable ? '●' : v.isProrated ? '◐' : '○'}
                                    </span>
                                </div>
                                
                                {/* Earned figure with the books tick or marker */}
                                <p className="flex h-6 min-w-0 items-center gap-1 text-lg font-bold leading-6 text-gray-900 dark:text-white">
                                    <span className="truncate">{formatCompact(v.current)}</span>
                                    {v.books?.matches && (
                                        <span data-testid="books-tick" className="shrink-0" title={`${t('Matches the management books')} · ${t('closed months through')} ${closedThroughLabel}`} aria-label={t('Matches the management books')}>
                                            <CheckCircle2 size={12} className="text-green-600" />
                                        </span>
                                    )}
                                    {booksDetail && (
                                        <button type="button" data-testid="books-differs" title={booksDetail} aria-label={booksDetail}
                                            className="shrink-0 rounded-full text-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                                            onClick={(e) => { e.stopPropagation(); setOpenBooksDetail(openBooksDetail === v.id ? null : v.id); }}>
                                            <AlertCircle size={12} />
                                        </button>
                                    )}
                                </p>
                                <p className={`${lineCaption} text-gray-500 dark:text-gray-400`}>{v.books ? `${t('Earned (books)')} · ${throughCaption}` : '\u00a0'}</p>
                                {v.goalUnavailable ? (
                                    <p className={`${lineGoal} flex items-center gap-1 text-amber-700 dark:text-amber-300`} role="alert">
                                        <AlertTriangle size={10} className="shrink-0" /> <span className="truncate">{t('Goal unavailable')}</span>
                                    </p>
                                ) : (
                                    <p className={`${lineGoal} text-gray-400 dark:text-gray-500`}>/ {formatCompact(v.target)}</p>
                                )}
                                
                                {/* Progress Bar */}
                                <div className="relative h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden mb-1">
                                    <div 
                                        className={`h-full ${v.barClass} transition-all duration-500`}
                                        style={{ width: `${progressPct}%` }}
                                    />
                                    {/* Pace marker (per-vertical) */}
                                    <div 
                                        className="absolute top-0 bottom-0 w-0.5 bg-gray-800 opacity-40"
                                        style={{ left: `${v.paceMarkerPct}%` }}
                                    />
                                </div>
                                
                                {/* Full-season forecast compared with the full-season target */}
                                <div className="flex min-w-0 items-center justify-between gap-1">
                                    <span className="truncate text-[10px] text-gray-500 dark:text-gray-400">{t(v.name)}</span>
                                    <span className={`shrink-0 text-[10px] font-bold ${!v.forecast.available ? 'text-gray-400' : isOnTrack ? 'text-green-600' : 'text-red-600'}`}>
                                        {v.forecast.percent === null ? '—' : `${v.forecast.percent >= 0 ? '+' : ''}${v.forecast.percent.toFixed(1)}%`}
                                    </span>
                                </div>
                                <div className="mt-auto pt-2 text-right">
                                    <p className="truncate text-[9px] text-gray-500 dark:text-gray-400">{t('Forecast vs Target')}</p>
                                    <p className="truncate text-[10px] text-gray-500 dark:text-gray-400">{t('Projected Revenue')}</p>
                                    <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{v.forecast.available ? formatCompact(v.projectedFinish) : '—'}</p>
                                </div>
                              </div>

                                {/* Tapped amber marker: the books detail floats over the card (no extra lines in the body). */}
                                {showBooksDetail && (
                                    <div role="tooltip" className="absolute left-2 right-2 top-[4.25rem] z-40 rounded-lg bg-slate-900 p-2 text-[10px] leading-snug text-amber-200 shadow-xl break-words"
                                        onClick={(e) => { e.stopPropagation(); setOpenBooksDetail(null); }}>
                                        {booksDetail}
                                    </div>
                                )}

                                {/* Hover Tooltip */}
                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 bg-slate-900 text-white text-[10px] rounded-lg shadow-xl opacity-0 group-hover:opacity-100 transition-all duration-200 z-50 min-w-[140px] max-w-[220px] break-words pointer-events-none p-2">
                                    <p className="font-bold mb-1">{t(v.name)}</p>
                                    {v.isProrated && 'signedValue' in v && (
                                        <p className="text-cyan-400">{t('Signed')}: {formatCompact(v.signedValue as number)}</p>
                                    )}
                                    <p>{v.books ? t('Earned (books)') : v.isProrated ? t('Recognized') : t('Collected')}: {formatCompact(v.current)}</p>
                                    {v.books && <p className={v.books.matches ? 'text-green-400' : 'text-amber-300'}>{v.books.matches ? `${t('Matches the management books')} · ${t('closed months through')} ${closedThroughLabel}` : booksDetail}</p>}
                                    <p>{v.inPlay && v.ifQualify > 0 ? t('Target (in play)') : t('Target')}: {v.goalUnavailable ? '—' : formatCompact(v.target)}</p>
                                    {v.ifQualify > 0 && <p className="text-slate-400">{formatQualify(v.ifQualify)}</p>}
                                    <p>{t('Progress')}: {v.target > 0 ? `${((v.current / v.target) * 100).toFixed(1)}%` : '—'}</p>
                                    <p className="text-cyan-400">
                                        {t('Accounted')}: {v.paceMarkerPct.toFixed(0)}%
                                    </p>
                                    <p className={v.pacePct >= 0 ? 'text-green-400' : 'text-red-400'}>
                                        {t('YTD Pace')}: {v.pacePct >= 0 ? '+' : ''}{v.pacePct.toFixed(1)}%
                                    </p>
                                    <p className="text-purple-400">{t('Proj')}: {v.forecast.available ? formatCompact(v.projectedFinish) : '—'}</p>
                                    <div className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0 border-x-4 border-x-transparent border-t-4 border-t-slate-900"></div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* STRATEGIC SIGNALS */}
            <div>
                <h3 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">{t('Strategic Signals')}</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    
                    {/* Signal 1: Projected Finish */}
                    <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-xl p-5 text-white shadow-lg border border-slate-700">
                        <div className="flex items-center gap-2 mb-3">
                            <Target size={16} className="text-slate-400" />
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">{t('Projected Finish')}</span>
                        </div>
                        <p className="text-2xl font-bold">{seasonForecast.available ? formatCompact(totalRevenueProjected) : '—'}</p>
                        <p className={`text-sm font-medium mt-1 ${projectionDiff >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                            {seasonForecast.available ? `${projectionDiff >= 0 ? '+' : ''}${formatCompact(projectionDiff)} ${t('vs season target')}` : t('No revenue projection available.')}
                        </p>
                        {ifQualifyTotal > 0 && <p className="mt-1 text-[10px] text-slate-500">{formatQualify(ifQualifyTotal)}</p>}
                        <div className="mt-3 pt-3 border-t border-slate-700 text-[10px] text-slate-500">
                            {booksOk ? t('In-play target × (1 + YTD pace)') : t('Based on current run-rate extrapolation')}
                        </div>
                    </div>

                    {/* Signal 2: GameDay Projection */}
                    {(() => {
                        const gameDayProjection = combinedProjection;
                        const gameDayPct = combinedForecast.percent === null ? 0 : combinedForecast.percent + 100;
                        const combinedAvailable = combinedForecast.available;
                        return (
                        <div className="bg-white dark:bg-gray-900 border border-purple-200 dark:border-purple-800 rounded-xl p-5 shadow-sm">
                            <div className="flex items-center gap-2 mb-3">
                                <TrendingUp size={16} className="text-purple-600" />
                                <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{t('GameDay Projection')}</span>
                            </div>
                            <p className="text-2xl font-bold text-gray-900 dark:text-white">{combinedAvailable ? formatCompact(gameDayProjection) : '—'}</p>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{t('Ticketing')} + {t('GameDay')} • {t('Projected Revenue')}</p>
                            <div className="mt-3 flex items-center gap-2">
                                <div className="flex-1 h-1.5 bg-purple-100 dark:bg-purple-900/40 rounded-full overflow-hidden">
                                    <div 
                                        className="h-full bg-purple-500" 
                                        style={{ width: `${Math.min(gameDayPct, 100)}%` }}
                                    />
                                </div>
                                <span className={`text-[10px] font-bold ${!combinedAvailable ? 'text-purple-600' : combinedForecast.onTarget ? 'text-green-600' : 'text-red-600'}`}>
                                     {combinedAvailable ? `${gameDayPct.toFixed(0)}%` : '—'}
                                </span>
                            </div>
                            {combinedIfQualify > 0 && <p className="mt-1 text-[10px] text-gray-400 dark:text-gray-500">{formatQualify(combinedIfQualify)}</p>}
                        </div>
                        );
                    })()}

                    {/* Signal 3: GameDay Tickets Projection */}
                    {(() => {
                        const perGame = gameDayViewTicketing / gamesCount;
                        // Books: game-day tickets keep their share of Ticketing, projected with the Ticketing rule
                        // (in-play target × (1 + pace)); otherwise the per-game baseline.
                        const viewShare = ticketingRevenue > 0 ? gameDayViewTicketing / ticketingRevenue : 0;
                        const tixInPlay = tixRow?.inPlay ?? null;
                        const projection = tixInPlay ? tixInPlay.projection * viewShare : perGame * TOTAL_GAMES_SEASON;
                        const projectionTarget = tixInPlay ? tixInPlay.inPlayTarget * viewShare
                            : (isSeason26_27(seasonFilter) ? executiveRevenue.ticketing.target || 1 : 450000);
                        return (
                        <div className="bg-white dark:bg-gray-900 border border-blue-200 dark:border-blue-800 rounded-xl p-5 shadow-sm">
                            <div className="flex items-center gap-2 mb-3">
                                <Ticket size={16} className="text-blue-600" />
                                <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{t('GameDay Tickets Projection')}</span>
                            </div>
                             <p className="text-2xl font-bold text-gray-900 dark:text-white">{gamesPlayed > 0 ? formatCompact(projection) : '—'}</p>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{tixInPlay
                                ? `${t('GameDay view tickets')} · ${(viewShare * 100).toFixed(0)}% ${t('of the Ticketing projection')}`
                                : `${t('GameDay view tickets')} × ${TOTAL_GAMES_SEASON} ${t('games')}`}</p>
                            <div className="mt-3 flex items-center gap-2">
                                <div className="flex-1 h-1.5 bg-blue-100 dark:bg-blue-900/40 rounded-full overflow-hidden">
                                    <div 
                                        className="h-full bg-blue-500" 
                                        style={{ width: `${Math.min((projection / projectionTarget) * 100, 100)}%` }}
                                    />
                                </div>
                                <span className="text-[10px] font-bold text-blue-600">
                                     {gamesPlayed > 0 ? `${formatCompact(perGame)}/game` : '—'}
                                </span>
                            </div>
                        </div>
                        );
                    })()}

                    {/* Signal 4: Attention Required */}
                    {worstPacingVertical ? (
                    <div className={`rounded-xl p-5 shadow-sm border ${worstPacingVertical.pacePct >= 0 ? 'bg-green-50 dark:bg-green-900/30 border-green-200 dark:border-green-800' : worstPacingVertical.pacePct < -10 ? 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800' : 'bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800'}`}>
                        <div className="flex items-center gap-2 mb-3">
                            <Bell size={16} className={worstPacingVertical.pacePct >= 0 ? 'text-green-600' : worstPacingVertical.pacePct < -10 ? 'text-red-600' : 'text-amber-600'} />
                            <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{t('YTD Pace Watch')}</span>
                        </div>
                        <p className="text-lg font-bold text-gray-900 dark:text-white">{t(worstPacingVertical.name)}</p>
                        <p className={`text-2xl font-bold ${worstPacingVertical.pacePct >= 0 ? 'text-green-600' : worstPacingVertical.pacePct < -10 ? 'text-red-600' : 'text-amber-600'}`}>
                            {worstPacingVertical.pacePct >= 0 ? '+' : ''}{worstPacingVertical.pacePct.toFixed(1)}% {t('YTD Pace')}
                        </p>
                        <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-2">
                            {t('YTD vs Expected')}: {worstPacingVertical.current >= worstPacingVertical.expectedAtThisPoint ? '+' : ''}{formatCompact(worstPacingVertical.current - worstPacingVertical.expectedAtThisPoint)}
                        </p>
                    </div>
                    ) : <div className="rounded-xl border border-gray-200 p-5 text-gray-500">{t('No revenue projection available.')}</div>}

                </div>
            </div>

            {/* YoY COMPARISON - 4 Season Chart */}
            <div className="mt-6">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
                    <h3 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{t('4-Season Revenue Trend')}</h3>
                    <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-xs text-gray-600 dark:text-gray-400">
                        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-slate-300"></div> 23-24</div>
                        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-slate-500"></div> 24-25</div>
                        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-red-600"></div> 25-26</div>
                        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-red-800"></div> 26-27 ({t('Current')})</div>
                        <div className="flex items-center gap-1.5"><div className="w-6 h-0.5 bg-amber-500"></div> {t('Trend')}</div>
                    </div>
                </div>
                <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 p-4 sm:p-6 shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5 pb-4 border-b border-gray-100 dark:border-gray-800">
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-500 dark:text-gray-400">{t('View')}:</span>
                            <button
                                onClick={() => setCorpTixInSponsorship(false)}
                                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${!corpTixInSponsorship ? 'bg-slate-800 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'}`}
                            >
                                {t('Accounting')}
                            </button>
                            <button
                                onClick={() => setCorpTixInSponsorship(true)}
                                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${corpTixInSponsorship ? 'bg-slate-800 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'}`}
                            >
                                {t('Realistic')}
                            </button>
                        </div>
                        <p className="text-[10px] text-gray-400 dark:text-gray-500 max-w-xs">
                            {corpTixInSponsorship 
                                ? t('Corp Tickets moved from Ticketing → Sponsorship (realistic view)') 
                                : t('Corp Tickets in Ticketing (standard accounting view)')}
                        </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8">
                        {yoyStats.chartData.map((vertical) => {
                            const corpTix = yoyStats.corpTixBySeason;
                            const chartSeasons = ['23-24', '24-25', '25-26', '26-27'] as const;
                            const vals = chartSeasons.map(season => {
                                const value = vertical[season];
                                if (value === null) {
                                    return corpTixInSponsorship && vertical.vertical === 'Sponsorship' && corpTix[season] > 0 ? corpTix[season] : null;
                                }
                                if (!corpTixInSponsorship) return value;
                                if (vertical.vertical === 'Ticketing') return value - corpTix[season];
                                if (vertical.vertical === 'Sponsorship') return value + corpTix[season];
                                return value;
                            });
                            const isProjected = vertical.isProjected || (vertical.vertical === 'Sponsorship' && corpTixInSponsorship && yoyStats.seasons[3].isProjected && corpTix['26-27'] > 0);
                            const maxVal = Math.max(...vals.map(v => v ?? 0)) * 1.15;
                            const MAX_BAR_HEIGHT = 115;
                            const BAR_WIDTH = 40;
                            const BAR_GAP = 12;
                            const CHART_WIDTH = BAR_WIDTH * 4 + BAR_GAP * 3;
                            const barCenters = chartSeasons.map((_, index) => BAR_WIDTH / 2 + index * (BAR_WIDTH + BAR_GAP));
                            const getHeight = (val: number) => maxVal > 0 ? (val / maxVal) * MAX_BAR_HEIGHT : 0;
                            const yoy = vals[3] !== null && vals[2] !== null && vals[2] > 0
                                ? ((vals[3] - vals[2]) / vals[2]) * 100
                                : null;
                            const trendY = vals.map(v => v === null ? null : MAX_BAR_HEIGHT - getHeight(v));
                            
                            return (
                                <div key={vertical.vertical} className="text-center">
                                    <div className="flex items-center justify-center gap-2 mb-3">
                                        {vertical.vertical === 'Ticketing' && <Ticket size={14} className="text-red-600" />}
                                        {vertical.vertical === 'GameDay' && <Calendar size={14} className="text-indigo-600" />}
                                        {vertical.vertical === 'Sponsorship' && <Flag size={14} className="text-blue-600" />}
                                        <span className="font-semibold text-gray-800 dark:text-gray-200 text-sm">{vertical.vertical}</span>
                                        {yoy !== null && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${yoy >= 0 ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400' : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400'}`}>
                                            {yoy >= 0 ? '+' : ''}{yoy.toFixed(0)}%
                                        </span>}
                                    </div>
                                    <div className="relative bg-gray-50 dark:bg-gray-950 rounded-lg overflow-hidden mx-auto" style={{ height: `${MAX_BAR_HEIGHT + 55}px`, maxWidth: `${CHART_WIDTH + 60}px`, padding: '20px 12px 12px 12px' }}>
                                        <div className="absolute left-2 top-5 flex flex-col justify-between text-[9px] text-gray-400 dark:text-gray-500 w-7" style={{ height: `${MAX_BAR_HEIGHT}px` }}>
                                            <span>{formatCompact(maxVal)}</span>
                                            <span>{formatCompact(maxVal * 0.5)}</span>
                                            <span>€0</span>
                                        </div>
                                        <div className="absolute left-10 right-3 top-5 border-b border-gray-300 dark:border-gray-600" style={{ height: `${MAX_BAR_HEIGHT}px` }}>
                                            <div className="absolute w-full border-t border-dashed border-gray-200 dark:border-gray-700" style={{ top: '50%' }}></div>
                                        </div>
                                        <div className="flex justify-center" style={{ paddingLeft: '28px' }}>
                                            <div className="relative" style={{ width: `${CHART_WIDTH}px`, height: `${MAX_BAR_HEIGHT}px` }}>
                                                <div className="absolute bottom-0 left-0 flex items-end" style={{ gap: `${BAR_GAP}px` }}>
                                                     {vals.map((value, index) => (
                                                         <div
                                                             key={chartSeasons[index]}
                                                             className={`${['bg-slate-300 hover:bg-slate-400', 'bg-slate-500 hover:bg-slate-600', 'bg-red-600 hover:bg-red-700', 'bg-red-800 hover:bg-red-900'][index]} rounded-t transition-colors`}
                                                             style={{ width: `${BAR_WIDTH}px`, height: value === null ? 0 : `${Math.max(getHeight(value), 6)}px` }}
                                                             title={`${chartSeasons[index]}${index === 3 && isProjected ? ` (${t('Proj')})` : ''}: ${value === null ? t('No data') : formatCompact(value)}`}
                                                         />
                                                     ))}
                                                </div>
                                                <svg className="absolute inset-0 pointer-events-none" style={{ width: `${CHART_WIDTH}px`, height: `${MAX_BAR_HEIGHT}px` }}>
                                                     {trendY.slice(1).map((y, i) => y !== null && trendY[i] !== null && (
                                                         <line key={i} x1={barCenters[i]} y1={trendY[i]!} x2={barCenters[i + 1]} y2={y} stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeDasharray={i === 2 && isProjected ? "4 3" : undefined} />
                                                     ))}
                                                     {trendY.map((y, i) => y !== null && (
                                                         <circle key={i} cx={barCenters[i]} cy={y} r={i === 3 ? 5 : 4} fill="#f59e0b" stroke={i === 3 ? 'white' : undefined} strokeWidth={i === 3 ? 1.5 : undefined} />
                                                     ))}
                                                </svg>
                                            </div>
                                        </div>
                                        <div className="flex justify-center mt-2" style={{ paddingLeft: '28px' }}>
                                            <div className="flex" style={{ width: `${CHART_WIDTH}px`, gap: `${BAR_GAP}px` }}>
                                                 {chartSeasons.map((season, index) => (
                                                     <span key={season} className={`text-[10px] text-center ${index === 3 ? 'text-gray-600 dark:text-gray-300 font-semibold' : 'text-gray-500 dark:text-gray-400 font-medium'}`} style={{ width: `${BAR_WIDTH}px` }}>{season}</span>
                                                 ))}
                                            </div>
                                        </div>
                                         {vals[3] === null && <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-2">26-27: {t('No data')}</p>}
                                         {vals[3] !== null && isProjected && <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-2">26-27: {t('Proj')}</p>}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
};

const SetupModal = ({ onClose }: { onClose: () => void }) => {
  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden">
        <div className="bg-slate-900 p-6 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="bg-red-600 p-2 rounded-lg">
              <Database className="text-white" size={24} />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">Connect Database</h2>
              <p className="text-slate-400 text-sm">Enable cloud storage for team collaboration</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition-colors">
            <X size={24} />
          </button>
        </div>
        
        <div className="p-8 space-y-6">
          <div className="space-y-4">
            <div className="flex gap-4">
              <div className="w-8 h-8 rounded-full bg-red-100 text-red-600 font-bold flex items-center justify-center flex-shrink-0">1</div>
              <div>
                <h3 className="font-semibold text-gray-900">Create a Firebase Project</h3>
                <p className="text-sm text-gray-500 mt-1">Go to the <a href="https://console.firebase.google.com/" target="_blank" rel="noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">Firebase Console <ExternalLink size={12}/></a>, create a project (e.g. "pv-sales"), and disable Analytics.</p>
              </div>
            </div>

            <div className="flex gap-4">
              <div className="w-8 h-8 rounded-full bg-red-100 text-red-600 font-bold flex items-center justify-center flex-shrink-0">2</div>
              <div>
                <h3 className="font-semibold text-gray-900">Create the Database</h3>
                <p className="text-sm text-gray-500 mt-1">
                  In the left sidebar, go to <strong>Build &gt; Firestore Database</strong>. Click "Create Database", choose a location (eur3), and select <strong>"Start in Test Mode"</strong>.
                </p>
              </div>
            </div>

            <div className="flex gap-4">
              <div className="w-8 h-8 rounded-full bg-red-100 text-red-600 font-bold flex items-center justify-center flex-shrink-0">3</div>
              <div>
                <h3 className="font-semibold text-gray-900">Get Config & Paste</h3>
                <p className="text-sm text-gray-500 mt-1">
                  Click the <strong>Project Overview (Gear Icon)</strong> &gt; Project Settings. Scroll down to "Your apps", click the Web icon <code>&lt;/&gt;</code>, register app, and copy the <code>firebaseConfig</code> object.
                </p>
                <div className="mt-3 bg-slate-50 p-3 rounded-lg border border-slate-200 font-mono text-xs text-slate-600">
                  Paste it into <span className="font-bold text-slate-900">firebaseConfig.ts</span> in your project files.
                </div>
              </div>
            </div>
          </div>

          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 flex gap-3">
            <Settings className="text-yellow-600 flex-shrink-0" size={20} />
            <p className="text-xs text-yellow-800">
              <strong>Tip:</strong> Without this setup, data uploads will only save to your browser's temporary memory or fail silently.
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
            <button 
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            >
              Continue Offline
            </button>
            <button 
              onClick={() => window.open('https://console.firebase.google.com/', '_blank')}
              className="px-4 py-2 text-sm font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors flex items-center gap-2"
            >
              Open Console <ExternalLink size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const RulesErrorModal = ({ onClose }: { onClose: () => void }) => (
  <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
    <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
      <div className="bg-orange-600 p-6 flex justify-between items-center">
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <ShieldAlert size={24} />
          Database Access Denied
        </h2>
        <button onClick={onClose} className="text-white/80 hover:text-white transition-colors">
          <X size={24} />
        </button>
      </div>
      <div className="p-6">
        <div className="bg-orange-50 border-l-4 border-orange-500 p-4 mb-4">
          <p className="text-sm text-orange-800">
            <strong>Permission Blocked:</strong> Firebase is rejecting your request. This usually happens if "Test Mode" wasn't selected or has expired.
          </p>
        </div>
        
        <p className="text-sm font-bold text-gray-800 mb-2">How to unlock your database:</p>
        <ol className="list-decimal list-inside space-y-3 text-sm text-gray-600 mb-5">
          <li>Go to <a href="https://console.firebase.google.com/" target="_blank" className="text-blue-600 underline font-medium inline-flex items-center gap-1">Firebase Console <ExternalLink size={10}/></a> &gt; Firestore Database.</li>
          <li>Click the <strong>Rules</strong> tab at the top.</li>
          <li>Delete the existing code and paste the code below.</li>
          <li>Click <strong>Publish</strong>.</li>
        </ol>
        
        <div className="bg-slate-900 p-4 rounded-lg border border-slate-700 relative group">
          <code className="text-green-400 font-mono text-xs whitespace-pre">
{`rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if true;
    }
  }
}`}
          </code>
        </div>
        
        <div className="mt-6 flex justify-end">
           <button 
              onClick={onClose}
              className="px-4 py-2 bg-orange-600 text-white rounded-lg text-sm font-semibold hover:bg-orange-700 transition-colors"
           >
             I've Updated The Rules
           </button>
        </div>
      </div>
    </div>
  </div>
);

const ticketingCacheKey = 'ticketing-raw-26-27';

const App: React.FC<{ onBackToLanding?: () => void; onHome?: () => void }> = ({ onBackToLanding, onHome }) => {
  const { theme, toggleTheme } = useTheme();
  const { language, toggleLanguage, t } = useLanguage();
  const { userEmail, userName, userPicture, logout, isAdmin, accessLevel, permissions } = useAuth();
  const isDark = theme === 'dark';
  const performanceDay = useRomeDay();
  
  // Navigation State - Defaults to HOME
  const [activeModule, setActiveModule] = useState<RevenueModule>(() => {
    const saved = localStorage.getItem('activeModule');
    return (saved as RevenueModule) || 'home';
  });
  
  useEffect(() => {
    localStorage.setItem('activeModule', activeModule);
  }, [activeModule]);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'comparison' | 'simulator'>(() => {
    const saved = localStorage.getItem('activeTab');
    // A saved 'crm' (the CRM moved to #crm) falls back to the default tab.
    const validTabs = ['dashboard', 'comparison', 'simulator'];
    return validTabs.includes(saved || '') ? (saved as 'dashboard' | 'comparison' | 'simulator') : 'dashboard';
  });
  const [showAIAdvisor, setShowAIAdvisor] = useState(false);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(undefined);
  const [executiveAIContext, setExecutiveAIContext] = useState('');
  
  const openAIWithPrompt = (prompt: string) => {
    setAiInitialPrompt(prompt);
    setShowAIAdvisor(true);
  };
  
  useEffect(() => {
    localStorage.setItem('activeTab', activeTab);
  }, [activeTab]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  
  // Data State
  const [rawTicketing, setData] = useState<GameData[]>([]);
  const { data, failed: capacityFailed, loading: capacityLoading } = useSeatCapacity(rawTicketing);
  const [showTicketingReport, setShowTicketingReport] = useState(false);
  const [showGameDayReport, setShowGameDayReport] = useState(false);
  const [showMonthlyReport, setShowMonthlyReport] = useState(false);
  const [showMerchReport, setShowMerchReport] = useState(false);
  const [gameDayData, setGameDayData] = useState<GameDayData[]>([]);
  const [sponsorData, setSponsorData] = useState<SponsorData[]>([]);
  const [crmData, setCrmData] = useState<CRMRecord[]>([]);
  const [crmStats, setCrmStats] = useState<{ all: any; fixed: any; flexible: any } | null>(null); // Server-computed CRM stats for fast loading
  const [sponsorDataSource, setSponsorDataSource] = useState<'local' | 'cloud'>('local');
  const [sponsorLastUpdated, setSponsorLastUpdated] = useState<string | null>(null);
  const [merchRevenue, setMerchRevenue] = useState<number>(0);
  const [merchByMonth, setMerchByMonth] = useState<Record<string, number> | null>(null);
  const [merchShippingByMonth, setMerchShippingByMonth] = useState<Record<string, number> | null>(null);
  const [merchSnapshot, setMerchSnapshot] = useState<{ lastUpdated: string; snapshotStatus: MerchSnapshotStatus } | null>(null);
  const [merchError, setMerchError] = useState<string | null>(null);
  const handleMerchSnapshot = React.useCallback((snapshot: MerchandisingData | null, error: string | null) => {
    if (snapshot?.snapshotStatus) {
      setMerchSnapshot({ lastUpdated: snapshot.lastUpdated, snapshotStatus: snapshot.snapshotStatus });
    }
    setMerchError(error);
  }, []);
  const merchLoadingRef = React.useRef(false);

  const loadMerchRevenue = async (refresh = false) => {
    if (merchLoadingRef.current) return;
    merchLoadingRef.current = true;
    try {
      const response = await fetch(`/api/merch/season-revenue${refresh ? '?refresh=true' : merchSnapshot?.snapshotStatus?.refreshing ? '?wait=true' : ''}`);
      if (response.status === 401) throw new Error('Please sign in again to load merchandising data.');
      if (response.status === 403) throw new Error('Your account does not have access to merchandising data.');
      const result = await response.json();
      if (!response.ok || !result.success || result.source !== 'XShop' || result.complete !== true) {
        throw new Error('XShop revenue is unavailable');
      }
      setMerchRevenue(result.revenue);
      setMerchByMonth(result.byMonth && typeof result.byMonth === 'object' ? result.byMonth : null);
      setMerchShippingByMonth(result.shippingByMonth && typeof result.shippingByMonth === 'object' ? result.shippingByMonth : null);
      setMerchSnapshot({ lastUpdated: result.lastUpdated, snapshotStatus: result.snapshotStatus });
      setMerchError(null);
      saveToLocalCache('merch-xshop-26-27', result.revenue);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      setMerchError(['Please sign in again to load merchandising data.', 'Your account does not have access to merchandising data.'].includes(message)
        ? message : 'XShop revenue could not be updated');
    } finally {
      merchLoadingRef.current = false;
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => { void loadMerchRevenue(); }, merchSnapshot?.snapshotStatus?.refreshing ? 5000 : 60000);
    return () => window.clearInterval(timer);
  }, [merchSnapshot?.snapshotStatus?.refreshing]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  
  // Sources separated by vertical
  const [dataSources, setDataSources] = useState<Record<string, 'live' | 'cloud' | 'local' | 'bigquery'>>({
      ticketing: 'local',
      gameday: isFirebaseConfigured ? 'cloud' : 'local',
      crm: 'local'
  });
  
  const [lastUploadTimes, setLastUploadTimes] = useState<Record<string, string | null>>({ ticketing: null, gameday: null, crm: null });
  const [isUploading, setIsUploading] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(!isFirebaseConfigured);
  const [showRulesError, setShowRulesError] = useState(false);
  
  // View Mode
  const [viewMode, setViewMode] = useState<'total' | 'gameday'>('gameday');
  const [gameDayIncludeTicketing, setGameDayIncludeTicketing] = useState(false);
  const [gameDayTab, setGameDayTab] = useState<'dashboard' | 'comparison' | 'fb'>(() => {
    const tab = localStorage.getItem('gameday-active-tab');
    return tab === 'comparison' || tab === 'fb' ? tab : 'dashboard';
  });
  useEffect(() => {
    localStorage.setItem('gameday-active-tab', gameDayTab);
  }, [gameDayTab]);

  // KPI Configuration (Hardcoded)
  const [kpiConfig] = useState<KPIConfig>({
    arpgGrowth: 10,
    yieldGrowth: 10,
    revPasGrowth: 10,
    occupancyGrowth: 10,
    giveawayTarget: 10, 
    baselineMode: 'prev_season'
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const crmFileInputRef = useRef<HTMLInputElement>(null);
  
  // Filters (Arrays for Multi-Select)
  const [selectedSeasons, setSelectedSeasons] = useState<string[]>(['26-27']);
  const [selectedLeagues, setSelectedLeagues] = useState<string[]>(() => getDefaultRevenueLeagues(selectedSeasons[0]));
  const [selectedZones, setSelectedZones] = useState<string[]>(['All']);
  const [selectedOpponents, setSelectedOpponents] = useState<string[]>(['All']);
  const [selectedTiers, setSelectedTiers] = useState<string[]>(['All']);
  const [selectedDays, setSelectedDays] = useState<string[]>(['All']);
  const [selectedChannels, setSelectedChannels] = useState<string[]>(['All']);
  const changeSelectedSeasons = (seasons: string[]) => {
    setSelectedSeasons(seasons);
    setSelectedLeagues(getDefaultRevenueLeagues(seasons[0] || ''));
  };
  // Strategy Filters
  const [ignoreOspiti, setIgnoreOspiti] = useState(false);

  // --- VERTICALS CONFIGURATION ---
  const ALL_MODULES: { id: RevenueModule; label: string; icon: any }[] = [
    { id: 'home', label: t('Executive Overview'), icon: PieChart },
    { id: 'ticketing', label: t('Ticketing'), icon: Ticket },
    { id: 'gameday', label: t('GameDay'), icon: Calendar },
    { id: 'sponsorship', label: t('Sponsorship'), icon: Flag },
    { id: 'merchandising', label: t('Merchandising'), icon: ShoppingBag },
    { id: 'venue_ops', label: t('Venue Ops'), icon: Landmark },
    { id: 'bops', label: t('BOps'), icon: Activity },
    { id: 'sg', label: t('Varese Basketball'), icon: GraduationCap },
  ];

  const MODULES = isAdmin || accessLevel === 'full'
    ? ALL_MODULES
    : ALL_MODULES.filter(m => permissions.includes(m.id));

  const LOCAL_CACHE_KEY = 'pv_data_cache_26_27';
  const CACHE_MAX_AGE = 24 * 60 * 60 * 1000; // 24 hours

  const saveToLocalCache = (key: string, data: any) => {
    try {
      const cache = JSON.parse(localStorage.getItem(LOCAL_CACHE_KEY) || '{}');
      cache[key] = { data, timestamp: Date.now() };
      localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(cache));
    } catch (e) { console.warn('Cache save failed:', e); }
  };

  const getFromLocalCache = (key: string): any | null => {
    try {
      const cache = JSON.parse(localStorage.getItem(LOCAL_CACHE_KEY) || '{}');
      const entry = cache[key];
      if (entry && (Date.now() - entry.timestamp) < CACHE_MAX_AGE) {
        return entry.data;
      }
    } catch (e) { /* ignore */ }
    return null;
  };

  const getLocalCacheAge = (): number | null => {
    try {
      const cache = JSON.parse(localStorage.getItem(LOCAL_CACHE_KEY) || '{}');
      const timestamps = Object.values(cache).map((e: any) => e.timestamp).filter(Boolean);
      if (timestamps.length > 0) return Math.min(...timestamps);
    } catch (e) { /* ignore */ }
    return null;
  };

  const clearLocalCache = () => {
    try { localStorage.removeItem(LOCAL_CACHE_KEY); } catch(e) { /* ignore */ }
  };

  const loadData = async (forceRefresh = false) => {
    // Try instant hydration from localStorage cache first (only on non-forced loads)
    if (!forceRefresh) {
      const cachedTicketing = getFromLocalCache(ticketingCacheKey);
      const cachedGameDay = getFromLocalCache('gameday');
      const cachedSponsor = getFromLocalCache('sponsor-european-reconciliation');
      const cachedMerch = getFromLocalCache('merch-xshop-26-27');

      if (cachedTicketing && cachedGameDay?.length &&
          cachedGameDay.every((game: GameDayData) => !!game.reported) && cachedSponsor) {
        console.log('Hydrating from local cache (instant load)');
        setData(cachedTicketing);
        setGameDayData(cachedGameDay);
        setSponsorData(cachedSponsor);
        if (cachedMerch) setMerchRevenue(cachedMerch);
        setDataSources({ ticketing: 'bigquery', gameday: 'bigquery', sponsorship: 'bigquery', crm: 'bigquery' });
        setIsLoadingData(false);
        // Always revalidate browser revenue against the private server snapshot.
        void loadMerchRevenue();
        return;
      }
    }

    if (forceRefresh) {
      clearLocalCache();
      await fetch('/api/cache/clear', { method: 'POST' }).catch(() => {});
    }

    setIsLoadingData(true);
    let loadedTicketing: GameData[] = [];
    let loadedGameDay: GameDayData[] = [];
    
    const refreshParam = forceRefresh ? '?refresh=true' : '';
    void loadMerchRevenue(forceRefresh);
    const [ticketingResponse, gdResponse, sponsorResponse] = await Promise.all([
      fetch(`/api/ticketing${refreshParam}`).catch(e => { console.warn('Ticketing fetch failed:', e); return null; }),
      fetch(`/api/gameday/bigquery${refreshParam}`).catch(e => { console.warn('GameDay fetch failed:', e); return null; }),
      fetch(`/api/sponsorship/bigquery${refreshParam}`).catch(e => { console.warn('Sponsorship fetch failed:', e); return null; }),
    ]);
    
    // 1. TICKETING DATA - Process first (most critical for Executive Overview)
    try {
        let ticketingSource: 'local' | 'cloud' | 'bigquery' = 'local';
        
        if (ticketingResponse && ticketingResponse.ok) {
            const ticketingResult = await ticketingResponse.json();
            if (ticketingResult.success && ticketingResult.data && ticketingResult.data.length > 0) {
                loadedTicketing = convertBigQueryToGameData(
                    ticketingResult.data as BigQueryTicketingRow[],
                    ticketingResult.rawRows
                );
                const totalRevenue = loadedTicketing.reduce((sum, g) => sum + g.totalRevenue, 0);
                if (loadedTicketing.length > 0 && totalRevenue > 0) {
                    setData(loadedTicketing);
                    ticketingSource = 'bigquery';
                    setDataSources(prev => ({...prev, ticketing: 'bigquery'}));
                    console.log(`Ticketing loaded from BigQuery: ${loadedTicketing.length} games - ${totalRevenue.toLocaleString('it-IT', {style:'currency', currency:'EUR'})} total`);
                }
            }
        }
        
        // If BigQuery didn't work, try cloud storage
        if (ticketingSource === 'local' && isFirebaseConfigured) {
            const cloudTicketing = await getCsvFromFirebase('ticketing');
            if (cloudTicketing) {
                const testData = processGameData(cloudTicketing.content);
                const testRevenue = testData.reduce((sum, g) => sum + g.totalRevenue, 0);
                const gamesWithZoneData = testData.filter(g => g.salesBreakdown && g.salesBreakdown.length > 0);
                const hasZoneData = gamesWithZoneData.length > 0;
                
                if (testData.length > 0 && testRevenue > 0) {
                    loadedTicketing = testData;
                    setData(loadedTicketing);
                    setLastUploadTimes(prev => ({...prev, ticketing: cloudTicketing.updatedAt}));
                    ticketingSource = 'cloud';
                    setDataSources(prev => ({...prev, ticketing: 'cloud'}));
                    console.log(`Ticketing loaded from cloud: ${testData.length} games (${hasZoneData ? 'with' : 'NO'} zone data) - ${testRevenue.toLocaleString('it-IT', {style:'currency', currency:'EUR'})} total`);
                }
            }
        }
        
        // Final fallback to local data
        if (ticketingSource === 'local') {
            loadedTicketing = processGameData(FALLBACK_CSV_CONTENT);
            setData(loadedTicketing);
            setDataSources(prev => ({...prev, ticketing: 'local'}));
            const totalRevenue = loadedTicketing.reduce((sum, g) => sum + g.totalRevenue, 0);
            console.log(`Ticketing loaded from local fallback: ${loadedTicketing.length} games - ${totalRevenue.toLocaleString('it-IT', {style:'currency', currency:'EUR'})} total`);
        }
    } catch(e) {
        console.error("Error loading Ticketing data", e);
        loadedTicketing = processGameData(FALLBACK_CSV_CONTENT);
        setData(loadedTicketing);
        setDataSources(prev => ({...prev, ticketing: 'local'}));
    }
    
    // 2. GAME DAY DATA - Process parallel response
    try {
        let gdCsv = GAMEDAY_CSV_CONTENT;
        let gdSource: 'local' | 'cloud' | 'bigquery' = 'local';
        
        if (gdResponse && gdResponse.ok) {
            const gdResult = await gdResponse.json();
            if (gdResult.success && gdResult.csvContent) {
                gdCsv = gdResult.csvContent;
                gdSource = 'bigquery';
                console.log(`GameDay loaded from BigQuery: ${gdResult.rowCount} records`);
            }
        }
        
        // Fallback to cloud storage if BigQuery didn't work
        if (gdSource === 'local' && isFirebaseConfigured) {
            const cloudGd = await getCsvFromFirebase('gameday');
            if (cloudGd) {
                gdCsv = cloudGd.content;
                setLastUploadTimes(prev => ({...prev, gameday: cloudGd.updatedAt}));
                gdSource = 'cloud';
            }
        }
        loadedGameDay = processGameDayData(gdCsv);
        setDataSources(prev => ({...prev, gameday: gdSource}));
    } catch(e) {
        console.error("Error loading GameDay data", e);
        loadedGameDay = processGameDayData(GAMEDAY_CSV_CONTENT);
        setDataSources(prev => ({...prev, gameday: 'local'}));
    }
    setGameDayData(loadedGameDay);

    // 3. SPONSOR DATA - Process parallel response
    try {
        let sponsorCsv = SPONSOR_CSV_CONTENT;
        let sponsorSource: 'local' | 'cloud' | 'bigquery' = 'local';
        
        if (sponsorResponse && sponsorResponse.ok) {
            const sponsorResult = await sponsorResponse.json();
            if (sponsorResult.success && sponsorResult.csvContent) {
                sponsorCsv = sponsorResult.csvContent;
                sponsorSource = 'bigquery';
                console.log(`Sponsorship loaded from BigQuery: ${sponsorResult.rowCount} records`);
            }
        }
        
        // Fallback to cloud storage if BigQuery didn't work
        if (sponsorSource === 'local' && isFirebaseConfigured) {
            const cloudSponsor = await getCsvFromFirebase('sponsor');
            if (cloudSponsor) {
                const hasCloudDelta = cloudSponsor.content.toLowerCase().includes(',delta,');
                const hasLocalDelta = SPONSOR_CSV_CONTENT.toLowerCase().includes(',delta,');
                if (hasCloudDelta || !hasLocalDelta) {
                    sponsorCsv = cloudSponsor.content;
                    setSponsorLastUpdated(cloudSponsor.updatedAt);
                    sponsorSource = 'cloud';
                } else {
                    await saveCsvToFirebase('sponsor', SPONSOR_CSV_CONTENT);
                }
            }
        }
        const loadedSponsors = processSponsorData(sponsorCsv);
        setSponsorData(loadedSponsors);
        setSponsorDataSource(sponsorSource as any);
        setDataSources(prev => ({...prev, sponsorship: sponsorSource}));
        if (loadedSponsors.length > 0) saveToLocalCache('sponsor-european-reconciliation', loadedSponsors);
    } catch(e) {
        console.error("Error loading Sponsor data", e);
        setSponsorData(processSponsorData(SPONSOR_CSV_CONTENT));
        setSponsorDataSource('local');
        setDataSources(prev => ({...prev, sponsorship: 'local'}));
    }

    // Primary dashboards must not wait for the full XShop download.
    if (loadedTicketing.length > 0) saveToLocalCache(ticketingCacheKey, loadedTicketing);
    if (loadedGameDay.length > 0) saveToLocalCache('gameday', loadedGameDay);
    setIsLoadingData(false);


  };

  // Lazy load CRM data only when user navigates to CRM tab
  const crmLoadedRef = React.useRef(false);
  const [isLoadingCRM, setIsLoadingCRM] = useState(false);
  const [isLoadingCRMSearch, setIsLoadingCRMSearch] = useState(false);
  
  const crmStatsLoadedRef = React.useRef(false);
  const crmFullDataLoadedRef = React.useRef(false);
  
  const loadCRMData = async () => {
    if (crmLoadedRef.current || isLoadingCRM) return;
    setIsLoadingCRM(true);
    
    try {
      // Phase 1: Load stats only (fast) - this is what dashboard needs
      if (!crmStatsLoadedRef.current) {
        const statsResponse = await fetch('/api/crm/bigquery', { credentials: 'include' });
        if (statsResponse && statsResponse.ok) {
          const statsResult = await statsResponse.json();
          assertCompleteCRMResponse(statsResult);
          if (statsResult.success && statsResult.stats) {
            setCrmStats({
              all: statsResult.stats,
              fixed: statsResult.fixedStats,
              flexible: statsResult.flexibleStats
            });
            console.log(`CRM stats loaded from BigQuery (${statsResult.cached ? 'cached' : 'fresh'})`);
            crmStatsLoadedRef.current = true;
            setDataSources(prev => ({...prev, crm: 'bigquery'}));
            setLastUploadTimes(prev => ({...prev, crm: new Date().toISOString()}));
            // Show UI immediately after stats load
            setIsLoadingCRM(false);
          }
        }
      }
      
      // Phase 2: Load full data for client search (background, non-blocking with retry)
      if (!crmFullDataLoadedRef.current) {
        setIsLoadingCRMSearch(true);
        
        const fetchWithRetry = async (retries = 3, delay = 2000): Promise<void> => {
          for (let attempt = 1; attempt <= retries; attempt++) {
            try {
              console.log(`CRM full data fetch attempt ${attempt}/${retries}`);
              const crmResponse = await fetch('/api/crm/bigquery?full=true', { credentials: 'include' });
              console.log('CRM full data fetch response:', crmResponse.status, crmResponse.ok);
              
              if (crmResponse && crmResponse.ok) {
                const crmResult = await crmResponse.json();
                console.log('CRM full data result:', crmResult.success, 'rawRows:', crmResult.rawRows?.length || 0);
                
                assertCompleteCRMResponse(crmResult, true);
                if (crmResult.success && crmResult.rawRows) {
                  const loadedCRM = convertBigQueryToCRMData(crmResult.rawRows);
                  setCrmData(loadedCRM);
                  setCrmStats({ all: crmResult.stats, fixed: crmResult.fixedStats, flexible: crmResult.flexibleStats });
                  console.log(`CRM full data loaded: ${loadedCRM.length} records`);
                  crmFullDataLoadedRef.current = true;
                  return;
                } else {
                  console.warn(`CRM full data attempt ${attempt}: No rawRows in response`);
                }
              } else {
                console.warn(`CRM full data attempt ${attempt} failed:`, crmResponse.status);
              }
              
              // Wait before retry (but not after last attempt)
              if (attempt < retries) {
                await new Promise(r => setTimeout(r, delay));
              }
            } catch (err) {
              console.warn(`CRM full data attempt ${attempt} error:`, err);
              if (attempt < retries) {
                await new Promise(r => setTimeout(r, delay));
              }
            }
          }
          console.warn('CRM full data: All retry attempts exhausted');
        };
        
        fetchWithRetry().finally(() => setIsLoadingCRMSearch(false));
      }
      
      crmLoadedRef.current = true;
    } catch (crmError) {
      console.warn('Failed to load CRM from BigQuery:', crmError);
      setIsLoadingCRM(false);
    }
  };

  const dataLoadedRef = React.useRef(false);
  
  useEffect(() => {
    if (dataLoadedRef.current) return;
    dataLoadedRef.current = true;
    loadData();
  }, []);

  // Lazy load CRM when user navigates to CRM or ticketing tabs (discount chart needs CRM data)
  useEffect(() => {
    if (activeModule === 'ticketing' && !crmLoadedRef.current) {
      loadCRMData();
    }
  }, [activeTab, activeModule]);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!isFirebaseConfigured) {
        alert("Cannot upload: Database is not connected.");
        setShowSetupModal(true);
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
    }

    // Determine target based on active module
    const targetDataset = activeModule === 'gameday' ? 'gameday' : activeModule === 'sponsorship' ? 'sponsor' : 'ticketing';

    setIsUploading(true);
    const reader = new FileReader();
    reader.onload = async (e) => {
      const text = e.target?.result as string;
      if (text) {
        try {
          // Validate Processing
          let isValid = false;
          if (targetDataset === 'ticketing') {
              const testData = processGameData(text);
              isValid = testData.length > 0;
              if (isValid) setData(testData);
          } else if (targetDataset === 'gameday') {
              const testData = processGameDayData(text);
              isValid = testData.length > 0;
              if (isValid) setGameDayData(testData);
          } else if (targetDataset === 'sponsor') {
              const testData = processSponsorData(text);
              isValid = testData.length > 0;
              if (isValid) {
                  setSponsorData(testData);
                  setSponsorDataSource('cloud');
              }
          }

          if (isValid) {
            try {
              // Upload to separate database path based on dataset
              await saveCsvToFirebase(text, targetDataset);
              const now = new Date().toISOString();
              
              // UPDATE STATE IMMEDIATELY
              if (targetDataset === 'sponsor') {
                  setSponsorLastUpdated(now);
              } else {
                  setLastUploadTimes(prev => ({...prev, [targetDataset]: now}));
                  setDataSources(prev => ({...prev, [targetDataset]: 'cloud'}));
              }
              
              // Auto-sync ticketing data to BigQuery
              if (targetDataset === 'ticketing') {
                try {
                  const bqResponse = await fetch('/api/bigquery/sync', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ csvContent: text })
                  });
                  const bqResult = await bqResponse.json();
                  if (bqResult.success) {
                    console.log('BigQuery sync successful:', bqResult.message);
                    alert(`Success! Ticketing data updated in cloud AND synced to BigQuery (${bqResult.rowCount} rows).`);
                  } else {
                    console.warn('BigQuery sync failed:', bqResult.message);
                    alert(`Success! Ticketing data updated in cloud. (BigQuery sync failed: ${bqResult.message})`);
                  }
                } catch (bqError) {
                  console.warn('BigQuery sync error:', bqError);
                  alert(`Success! ${targetDataset.toUpperCase()} data updated in cloud. (BigQuery sync unavailable)`);
                }
              } else {
                alert(`Success! ${targetDataset.toUpperCase()} data updated in cloud.`);
              }
            } catch (dbError: any) {
              if (dbError.message === 'permission-denied') setShowRulesError(true);
              else alert("Database Error: " + dbError.message);
            }
          } else {
            alert("Error: The CSV file format seems invalid for this module.");
          }
        } catch (error) {
          alert("Failed to upload data.");
        } finally {
          setIsUploading(false);
          // Reset input in finally block to ensure it's cleared even if errors occur
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      }
    };
    reader.readAsText(file);
  };

  const triggerFileUpload = () => {
    if (!isFirebaseConfigured) { setShowSetupModal(true); return; }
    if (activeModule === 'home') return; // Disable for home
    // Removed window.confirm for smoother UX
    if (fileInputRef.current) {
        fileInputRef.current.click();
    } else {
        alert("Upload interface error. Please refresh.");
    }
  };

  const [isRefreshingTicketing, setIsRefreshingTicketing] = useState(false);
  
  const refreshTicketingFromBigQuery = async () => {
    setIsRefreshingTicketing(true);
    try {
      const response = await fetch('/api/ticketing?refresh=true');
      if (response.ok) {
        const result = await response.json();
        if (result.success && result.data && result.data.length > 0) {
          // Use rawRows for full zone data processing, fallback to aggregate data
          const loadedData = convertBigQueryToGameData(
            result.data as BigQueryTicketingRow[],
            result.rawRows
          );
          
          // Validate zone data was loaded
          const hasZoneData = loadedData.some(g => g.salesBreakdown && g.salesBreakdown.length > 0);
          
          setData(loadedData);
          setDataSources(prev => ({...prev, ticketing: 'bigquery'}));
          
          const totalRevenue = loadedData.reduce((sum, g) => sum + g.totalRevenue, 0);
          console.log(`Refreshed ${loadedData.length} games from BigQuery (${hasZoneData ? 'with' : 'NO'} zone data) - Total: ${totalRevenue.toLocaleString('it-IT', {style:'currency', currency:'EUR'})}`);
          
          if (hasZoneData) {
            alert(`Loaded ${loadedData.length} games from BigQuery with full zone breakdown.`);
          } else {
            alert(`Loaded ${loadedData.length} games from BigQuery. Note: Zone breakdown may be limited.`);
          }
          return true;
        }
      }
      console.warn('BigQuery refresh failed');
      alert('Failed to refresh from BigQuery. Check console for details.');
      return false;
    } catch (error) {
      console.error('Error refreshing from BigQuery:', error);
      alert('Error connecting to BigQuery. Check console for details.');
      return false;
    } finally {
      setIsRefreshingTicketing(false);
    }
  };
  
  const reloadTicketingFromCloud = async () => {
    setIsRefreshingTicketing(true);
    try {
      const cloudTicketing = await getCsvFromFirebase('ticketing');
      if (cloudTicketing && cloudTicketing.content) {
        const cloudData = processGameData(cloudTicketing.content);
        // Validate that cloud data has meaningful totals
        const totalRevenue = cloudData.reduce((sum: number, g: GameData) => sum + g.totalRevenue, 0);
        if (totalRevenue > 0) {
          setData(cloudData);
          setDataSources(prev => ({...prev, ticketing: 'cloud'}));
          console.log(`Reloaded ${cloudData.length} games from cloud storage (${totalRevenue.toLocaleString('it-IT', {style:'currency', currency:'EUR'})} total)`);
          alert(`Restored ${cloudData.length} games with full zone data from cloud storage.`);
          return true;
        }
      }
      alert('No valid ticketing data found in cloud storage. Try uploading a CSV.');
      return false;
    } catch (error) {
      console.error('Error reloading from cloud:', error);
      alert('Failed to reload from cloud storage.');
      return false;
    } finally {
      setIsRefreshingTicketing(false);
    }
  };

  const [isRefreshingCRM, setIsRefreshingCRM] = useState(false);
  
  const refreshCRMFromBigQuery = async () => {
    setIsRefreshingCRM(true);
    try {
      const response = await fetch('/api/crm/bigquery?refresh=true&full=true', { credentials: 'include' });
      if (response.ok) {
        const result = await response.json();
        assertCompleteCRMResponse(result, true);
        if (result.success && result.rawRows) {
          const loadedCRM = convertBigQueryToCRMData(result.rawRows);
          
          if (loadedCRM.length === result.totalRows) {
            setCrmData(loadedCRM);
            setCrmStats({ all: result.stats, fixed: result.fixedStats, flexible: result.flexibleStats });
            setDataSources(prev => ({...prev, crm: 'bigquery'}));
            setLastUploadTimes(prev => ({...prev, crm: new Date().toISOString()}));
            console.log(`Refreshed ${loadedCRM.length} CRM records from BigQuery`);
            alert(`Loaded ${loadedCRM.length} CRM records from BigQuery.`);
            return true;
          }
        }
      }
      console.warn('BigQuery CRM refresh failed');
      alert('Failed to refresh CRM from BigQuery. Check console for details.');
      return false;
    } catch (error) {
      console.error('Error refreshing CRM from BigQuery:', error);
      alert('Error connecting to BigQuery for CRM data. Check console for details.');
      return false;
    } finally {
      setIsRefreshingCRM(false);
    }
  };

  // Master sync function to refresh ALL data from BigQuery
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  
  const syncAllFromBigQuery = async () => {
    setIsSyncingAll(true);
    try {
      console.log('Starting full BigQuery sync...');
      clearLocalCache();
      await fetch('/api/cache/clear', { method: 'POST' }).catch(() => {});
      void refreshCorpVerticals(); // re-read the management books' goals and earned figures
      
      const [ticketingRes, crmRes, gameDayRes, sponsorRes] = await Promise.all([
        fetch('/api/ticketing?refresh=true'),
        fetch('/api/crm/bigquery?refresh=true&full=true', { credentials: 'include' }),
        fetch('/api/gameday/bigquery?refresh=true'),
        fetch('/api/sponsorship/bigquery?refresh=true')
      ]);
      
      let results = { ticketing: false, crm: false, gameDay: false, sponsor: false };
      let errors: string[] = [];
      
      // Process Ticketing
      try {
        if (ticketingRes.ok) {
          const result = await ticketingRes.json();
          if (result.success && result.data?.length > 0) {
            const loadedData = convertBigQueryToGameData(result.data, result.rawRows);
            setData(loadedData);
            setDataSources(prev => ({...prev, ticketing: 'bigquery'}));
            saveToLocalCache(ticketingCacheKey, loadedData);
            results.ticketing = true;
            console.log(`Synced ${loadedData.length} ticketing games`);
          } else {
            errors.push(`Ticketing: ${result.message || 'No data returned'}`);
          }
        } else {
          errors.push(`Ticketing: HTTP ${ticketingRes.status}`);
        }
      } catch (e: any) {
        errors.push(`Ticketing: ${e.message}`);
      }
      
      // Process CRM
      try {
        if (crmRes.ok) {
          const result = await crmRes.json();
          assertCompleteCRMResponse(result, true);
          if (result.success && result.rawRows) {
            const loadedCRM = convertBigQueryToCRMData(result.rawRows);
            setCrmData(loadedCRM);
            setCrmStats({ all: result.stats, fixed: result.fixedStats, flexible: result.flexibleStats });
            setDataSources(prev => ({...prev, crm: 'bigquery'}));
            results.crm = true;
            console.log(`Synced ${loadedCRM.length} CRM records`);
          } else {
            errors.push(`CRM: ${result.message || 'No data returned'}`);
          }
        } else {
          errors.push(`CRM: HTTP ${crmRes.status}`);
        }
      } catch (e: any) {
        errors.push(`CRM: ${e.message}`);
      }
      
      // Process GameDay
      try {
        if (gameDayRes.ok) {
          const result = await gameDayRes.json();
          if (result.success && result.rawRows?.length > 0) {
            const loadedGameDay = processGameDayData(convertBigQueryRowsToGameDayCSV(result.rawRows));
            setGameDayData(loadedGameDay);
            setDataSources(prev => ({...prev, gameday: 'bigquery'}));
            saveToLocalCache('gameday', loadedGameDay);
            results.gameDay = true;
            console.log(`Synced ${loadedGameDay.length} GameDay records`);
          } else {
            errors.push(`GameDay: ${result.message || 'No data returned'}`);
          }
        } else {
          errors.push(`GameDay: HTTP ${gameDayRes.status}`);
        }
      } catch (e: any) {
        errors.push(`GameDay: ${e.message}`);
      }
      
      // Process Sponsorship
      try {
        if (sponsorRes.ok) {
          const result = await sponsorRes.json();
          if (result.success && result.rawRows?.length > 0) {
            const loadedSponsors = processSponsorData(convertBigQueryRowsToSponsorCSV(result.rawRows));
            setSponsorData(loadedSponsors);
            setDataSources(prev => ({...prev, sponsor: 'bigquery', sponsorship: 'bigquery'}));
            saveToLocalCache('sponsor-european-reconciliation', loadedSponsors);
            results.sponsor = true;
            console.log(`Synced ${loadedSponsors.length} Sponsor records`);
          } else {
            errors.push(`Sponsorship: ${result.message || 'No data returned'}`);
          }
        } else {
          errors.push(`Sponsorship: HTTP ${sponsorRes.status}`);
        }
      } catch (e: any) {
        errors.push(`Sponsorship: ${e.message}`);
      }
      
      if (errors.length > 0) {
        console.warn('Sync errors:', errors);
      }
      
      const successCount = Object.values(results).filter(Boolean).length;
      alert(`Sync complete! Updated ${successCount}/4 data sources from BigQuery.`);
      
    } catch (error) {
      console.error('Error during BigQuery sync:', error);
      alert('Error syncing from BigQuery. Check console for details.');
    } finally {
      setIsSyncingAll(false);
    }
  };

  const handleCRMFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    
    // New limit: 50MB for App Storage
    const MAX_SIZE_MB = 50;
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      alert(`File too large (${(file.size / 1024 / 1024).toFixed(1)}MB). Maximum size is ${MAX_SIZE_MB}MB.`);
      if (crmFileInputRef.current) crmFileInputRef.current.value = '';
      return;
    }
    
    // First validate the file can be parsed
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const csvContent = e.target?.result as string;
        const crmRecords = processCRMData(csvContent);
        if (crmRecords.length > 0) {
          try {
            // Upload to cloud storage using FormData for large files
            const formData = new FormData();
            formData.append('file', file);
            
            const uploadResponse = await fetch('/api/crm/upload', {
              method: 'POST',
              body: formData  // No Content-Type header - browser sets it with boundary
            });
            
            if (!uploadResponse.ok) {
              const errorData = await uploadResponse.json().catch(() => ({}));
              throw new Error(errorData.error || 'Failed to upload CRM data');
            }
            
            const result = await uploadResponse.json();
            console.log('CRM upload result:', result);
            
            setCrmData(crmRecords);
            setCrmStats(null); // Uploaded CSV is a different complete dataset.
            alert(`Success! ${crmRecords.length} CRM records saved to cloud (${(result.size / 1024 / 1024).toFixed(1)}MB).`);
          } catch (uploadError: any) {
            console.error('Upload error:', uploadError);
            setCrmData(crmRecords);
            setCrmStats(null);
            alert(`Loaded ${crmRecords.length} CRM records locally. Cloud sync failed: ${uploadError.message}`);
          }
        } else {
          alert("Error: No valid CRM records found in the CSV file.");
        }
      } catch (error) {
        alert("Failed to parse CRM data. Please check the file format.");
      } finally {
        if (crmFileInputRef.current) crmFileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const triggerCRMFileUpload = () => {
    if (crmFileInputRef.current) {
      crmFileInputRef.current.click();
    }
  };

  // --- Filtering & Logic ---

  const getFilteredGames = () => {
    const result = data.filter(d => {
      const matchSeason = selectedSeasons.includes('All') || selectedSeasons.includes(d.season);
      const matchLeague = selectedLeagues.includes('All') || selectedLeagues.includes(d.league);
      const matchOpponent = selectedOpponents.includes('All') || selectedOpponents.includes(d.opponent);
      const matchTier = selectedTiers.includes('All') || selectedTiers.includes(String(d.tier));
      const matchDay = selectedDays.includes('All') || selectedDays.includes(getDayName(d.date));
      return matchSeason && matchLeague && matchOpponent && matchTier && matchDay;
    });
    if (data.length > 0 && result.length === 0) {
      console.log('Filter mismatch! Data seasons:', [...new Set(data.map(d => d.season))], 'Selected:', selectedSeasons);
    }
    return result;
  };

  // Keep uploaded fixtures for navigation and advance-sales inspection, while
  // every performance calculation downstream receives only played fixtures.
  const corpVerticals = useCorpVerticals();
  const corpGoals = useMemo(() => corpGoalsFrom(corpVerticals), [corpVerticals]);
  const matchingGames = useMemo(() => getFilteredGames(), [data, selectedSeasons, selectedLeagues, selectedOpponents, selectedTiers, selectedDays]);
  const playedTicketingData = useMemo(() => playedFixtures(data, performanceDay), [data, performanceDay]);
  const filteredGames = useMemo(() => playedFixtures(matchingGames, performanceDay), [matchingGames, performanceDay]);
  const upcomingGames = useMemo(() => matchingGames.filter(game => isUpcomingFixture(game, performanceDay)), [matchingGames, performanceDay]);
  const ticketingSeasonPlan = useMemo(() => getTicketingSeasonPlan(
    selectedSeasons.includes('All') ? [...new Set(data.map(game => game.season))] : selectedSeasons,
    selectedLeagues,
    viewMode,
    filteredGames.length,
    corpGoals.ticketing,
  ), [data, selectedSeasons, selectedLeagues, viewMode, filteredGames.length, corpGoals.ticketing]);
  const ticketingReportPlan = useMemo(() => getTicketingSeasonPlan(
    selectedSeasons.includes('All') ? [...new Set(data.map(game => game.season))] : selectedSeasons,
    selectedLeagues,
    'total',
    filteredGames.length,
    corpGoals.ticketing,
  ), [data, selectedSeasons, selectedLeagues, filteredGames.length, corpGoals.ticketing]);
  
  // Debug logging for data state
  useEffect(() => {
    console.log('Data state updated:', data.length, 'games. FilteredGames:', filteredGames.length, 'Selected season:', selectedSeasons);
  }, [data, filteredGames, selectedSeasons]);

  // NEW: Total View Data (Independent of viewMode) for Executive Overview
  const totalViewData = useMemo(() => {
    return filteredGames.map(game => {
      let zoneSales = game.salesBreakdown;

      if (ignoreOspiti) zoneSales = zoneSales.filter(s => s.zone !== TicketZone.OSPITI);
      if (!selectedZones.includes('All')) zoneSales = zoneSales.filter(s => selectedZones.includes(s.zone));
      if (!selectedChannels.includes('All')) zoneSales = zoneSales.filter(s => selectedChannels.includes(s.channel));

      const zoneRevenue = zoneSales.reduce((acc, curr) => acc + curr.revenue, 0);
      const zoneAttendance = zoneSales.reduce((acc, curr) => acc + curr.quantity, 0);

      let zoneCapacity = 0;
      let filteredZoneCapacities = { ...game.zoneCapacities };
      if (ignoreOspiti) delete filteredZoneCapacities[TicketZone.OSPITI];
      
      if (!selectedZones.includes('All')) {
          const newCapMap: Record<string, number> = {};
          Object.keys(filteredZoneCapacities).forEach(z => {
              if (selectedZones.includes(z)) newCapMap[z] = filteredZoneCapacities[z];
          });
          filteredZoneCapacities = newCapMap;
      }

      Object.values(filteredZoneCapacities).forEach((cap) => { zoneCapacity += (cap as number); });

      // Use original values if salesBreakdown is empty (e.g., from BigQuery data)
      const hasSalesBreakdown = game.salesBreakdown.length > 0;
      const noZoneFiltering = selectedZones.includes('All') && !ignoreOspiti && selectedChannels.includes('All');
      
      return {
        ...game,
        ...occupancySlice(game, filteredZoneCapacities, selectedChannels, false),
        attendance: hasSalesBreakdown ? zoneAttendance : game.attendance,
        totalRevenue: (hasSalesBreakdown || !noZoneFiltering) ? zoneRevenue : game.totalRevenue,
        capacity: hasSalesBreakdown || game.occupancyZones ? zoneCapacity : game.capacity,
        salesBreakdown: zoneSales,
        zoneCapacities: filteredZoneCapacities
      };
    });
  }, [filteredGames, selectedZones, ignoreOspiti, selectedChannels]);

  const totalStats = useMemo(() => {
      const totalRevenue = totalViewData.reduce((sum, game) => sum + game.totalRevenue, 0);
      const totalAttendance = totalViewData.reduce((sum, game) => sum + game.attendance, 0);
      const totalCapacity = totalViewData.reduce((sum, game) => sum + game.capacity, 0);
      const avgAttendance = totalViewData.length > 0 ? totalAttendance / totalViewData.length : 0;
      const occupancyRate = occupancyPercent(totalViewData);
      
      const totalGiveaways = totalViewData.reduce((sum, game) => {
         const ga = game.salesBreakdown.filter(s => s.channel === SalesChannel.GIVEAWAY || s.channel === SalesChannel.PROTOCOL);
         return sum + ga.reduce((acc, curr) => acc + curr.quantity, 0);
      }, 0);
      const giveawayRate = totalAttendance > 0 ? (totalGiveaways / totalAttendance) * 100 : 0;
      
      return { totalRevenue, avgAttendance, topPerformingZone: '', occupancyRate, giveawayRate };
  }, [totalViewData]);

  const viewData = useMemo(() => {
    return filteredGames.map(game => {
      let zoneSales = game.salesBreakdown;

      if (ignoreOspiti) zoneSales = zoneSales.filter(s => s.zone !== TicketZone.OSPITI);
      if (!selectedZones.includes('All')) zoneSales = zoneSales.filter(s => selectedZones.includes(s.zone));
      if (!selectedChannels.includes('All')) zoneSales = zoneSales.filter(s => selectedChannels.includes(s.channel));

      if (viewMode === 'gameday') {
          zoneSales = zoneSales.filter(s => 
              [SalesChannel.TIX, SalesChannel.MP, SalesChannel.VB, SalesChannel.GIVEAWAY].includes(s.channel)
          );
      }
      
      const zoneRevenue = zoneSales.reduce((acc, curr) => acc + curr.revenue, 0);
      const zoneAttendance = zoneSales.reduce((acc, curr) => acc + curr.quantity, 0);

      let zoneCapacity = 0;
      let filteredZoneCapacities = { ...game.zoneCapacities };
      if (ignoreOspiti) delete filteredZoneCapacities[TicketZone.OSPITI];
      
      if (!selectedZones.includes('All')) {
          const newCapMap: Record<string, number> = {};
          Object.keys(filteredZoneCapacities).forEach(z => {
              if (selectedZones.includes(z)) newCapMap[z] = filteredZoneCapacities[z];
          });
          filteredZoneCapacities = newCapMap;
      }

      if (viewMode === 'gameday') {
          // Calculate total CORP tickets per zone from this game's data
          const totalCorpPerZone: Record<string, number> = {};
          game.salesBreakdown.forEach(s => {
              if (s.channel === SalesChannel.CORP) {
                  totalCorpPerZone[s.zone] = (totalCorpPerZone[s.zone] || 0) + s.quantity;
              }
          });
          
          Object.keys(filteredZoneCapacities).forEach(z => {
              // Deduct fixed capacity (ABB season tickets)
              const fixedDeduction = getFixedCapacityForSeason(game.season, z, filteredZoneCapacities[z]);
              // Calculate game-by-game CORP = Total CORP - Fixed CORP (summer season)
              const totalCorp = totalCorpPerZone[z] || 0;
              const fixedCorp = FIXED_CORP_25_26[z] || 0;
              // 26/27 GameDay capacities were supplied as the available seats themselves.
              const gameByGameCorp = isSeason26_27(game.season) ? 0 : Math.max(0, totalCorp - fixedCorp);
              // Deduct game-by-game CORP from capacity
              filteredZoneCapacities[z] = Math.max(0, filteredZoneCapacities[z] - fixedDeduction - gameByGameCorp);
          });
      }

      Object.values(filteredZoneCapacities).forEach((cap) => { zoneCapacity += (cap as number); });

      // Use original values if salesBreakdown is empty (e.g., from BigQuery data)
      const hasSalesBreakdown = game.salesBreakdown.length > 0;
      const noZoneFiltering = selectedZones.includes('All') && !ignoreOspiti && selectedChannels.includes('All');
      
      return {
        ...game,
        ...occupancySlice(game, filteredZoneCapacities, selectedChannels, viewMode === 'gameday'),
        attendance: hasSalesBreakdown ? zoneAttendance : game.attendance,
        totalRevenue: (hasSalesBreakdown || !noZoneFiltering) ? zoneRevenue : game.totalRevenue,
        capacity: hasSalesBreakdown || game.occupancyZones ? zoneCapacity : game.capacity,
        salesBreakdown: zoneSales,
        zoneCapacities: filteredZoneCapacities
      };
    });
  }, [filteredGames, selectedZones, ignoreOspiti, viewMode, selectedChannels]);

  // GameDay Data Filtering
  const matchingGameDayData = useMemo(() => {
      return gameDayData.filter(d => {
          const matchSeason = selectedSeasons.includes('All') || selectedSeasons.includes(d.season);
          const matchLeague = selectedLeagues.includes('All') || selectedLeagues.includes(d.league);
          const matchOpponent = selectedOpponents.includes('All') || selectedOpponents.includes(d.opponent);
          const matchDay = selectedDays.includes('All') || selectedDays.includes(getDayName(d.date));
          
          // Filter by Tier (Indirectly using main data)
          let matchTier = true;
          if (!selectedTiers.includes('All')) {
              // Find the matching game in the main dataset to get the tier
              const matchingGame = data.find(g => g.season === d.season && g.league === d.league && g.opponent === d.opponent && fixtureDay(g.date) === fixtureDay(d.date));
              if (matchingGame) {
                  matchTier = selectedTiers.includes(String(matchingGame.tier));
              } else {
                  matchTier = true; 
              }
          }

          return matchSeason && matchLeague && matchOpponent && matchDay && matchTier;
      });
  }, [gameDayData, data, selectedSeasons, selectedLeagues, selectedOpponents, selectedDays, selectedTiers]);
  const filteredGameDayData = useMemo(() => playedFixtures(matchingGameDayData, performanceDay), [matchingGameDayData, performanceDay]);
  // 2026/27 books cut-off: the goal and the actual must cover the same period, so every
  // figure compared with a goal keeps only games/sales dated in the closed months.
  const closedCutoff = useMemo(() => selectedSeasons.length === 1 && isSeason2627(selectedSeasons[0])
      ? closedCutoffFrom(corpVerticals) : null, [selectedSeasons, corpVerticals]);
  const closedGameDayData = useMemo(() => filterToClosed(filteredGameDayData, game => game.date, closedCutoff),
      [filteredGameDayData, closedCutoff]);
  // Home games counted for pace come from the books (home_games_played through the cut-off);
  // a filtered subset (competition, opponent, day, tier) has no books count, so it uses its own closed games.
  const booksHomeGames = corpVertical(corpVerticals, 'Ticketing')?.home_games_to_date ?? null;
  const paceGames = useCallback((closedCount: number) =>
      closedCutoff && booksHomeGames !== null && [selectedLeagues, selectedOpponents, selectedDays, selectedTiers].every(f => f.includes('All'))
          ? booksHomeGames : closedCount,
      [closedCutoff, selectedLeagues, selectedOpponents, selectedDays, selectedTiers, booksHomeGames]);
  const upcomingGameDayData = useMemo(() => matchingGameDayData.filter(game => isUpcomingFixture(game, performanceDay)), [matchingGameDayData, performanceDay]);
  const gameDaySeasonPlan = useMemo(() => {
    const seasons = selectedSeasons.includes('All') ? [...new Set(gameDayData.map(game => game.season))] : selectedSeasons;
    return {
      ...getGameDaySeasonPlan(seasons, selectedLeagues, gameDayIncludeTicketing, filteredGameDayData.length, corpGoals),
      // Projection baseline: closed-month games only (no open-month games).
      ...getGameDayRevenueForecast(seasons, selectedLeagues, gameDayIncludeTicketing, closedGameDayData),
    };
  }, [gameDayData, selectedSeasons, selectedLeagues, gameDayIncludeTicketing, filteredGameDayData, closedGameDayData, corpGoals]);

  const efficiencyData = useMemo(() => {
    return filteredGames.map(game => {
      // GameDay channels: Only tickets sold on game day (TIX, MP, VB) + giveaways
      // Excludes: ABB (season tickets), CORP (corporate), PROTOCOL (fixed allocations)
      let gameDaySales = game.salesBreakdown.filter(s => 
          [SalesChannel.TIX, SalesChannel.MP, SalesChannel.VB, SalesChannel.GIVEAWAY].includes(s.channel)
      );
      // Total channels: All tickets including presold (ABB, CORP) and protocol
      let totalSales = game.salesBreakdown.filter(s => 
          [SalesChannel.ABB, SalesChannel.CORP, SalesChannel.TIX, SalesChannel.MP, SalesChannel.VB, SalesChannel.GIVEAWAY, SalesChannel.PROTOCOL].includes(s.channel)
      );

      if (ignoreOspiti) {
        gameDaySales = gameDaySales.filter(s => s.zone !== TicketZone.OSPITI);
        totalSales = totalSales.filter(s => s.zone !== TicketZone.OSPITI);
      }
      if (!selectedZones.includes('All')) {
        gameDaySales = gameDaySales.filter(s => selectedZones.includes(s.zone));
        totalSales = totalSales.filter(s => selectedZones.includes(s.zone));
      }
      if (!selectedChannels.includes('All')) {
        gameDaySales = gameDaySales.filter(s => selectedChannels.includes(s.channel));
        totalSales = totalSales.filter(s => selectedChannels.includes(s.channel));
      }

      // GameDay = only game day sales (TIX + MP + VB + GIVEAWAY)
      const gameDayRevenue = gameDaySales.reduce((acc, curr) => acc + curr.revenue, 0);
      const gameDayAttendance = gameDaySales.reduce((acc, curr) => acc + curr.quantity, 0);
      
      // Total = all tickets including presold (ABB + CORP + TIX + MP + VB + GIVEAWAY + PROTOCOL)
      const totalRevenue = totalSales.reduce((acc, curr) => acc + curr.revenue, 0);
      const totalAttendance = totalSales.reduce((acc, curr) => acc + curr.quantity, 0);

      // Capacity calculation
      let zoneCapacity = 0;
      let gameDayCapacity = 0;
      let filteredZoneCapacities = { ...game.zoneCapacities };
      if (ignoreOspiti) delete filteredZoneCapacities[TicketZone.OSPITI];
      
      if (!selectedZones.includes('All')) {
          const newCapMap: Record<string, number> = {};
          Object.keys(filteredZoneCapacities).forEach(z => {
              if (selectedZones.includes(z)) newCapMap[z] = filteredZoneCapacities[z];
          });
          filteredZoneCapacities = newCapMap;
      }

      // Total capacity (full arena)
      Object.values(filteredZoneCapacities).forEach((cap) => { zoneCapacity += (cap as number); });
      
      // GameDay capacity = Total - FIXED (ABB + CORP + PROTOCOL presold seats)
      Object.keys(filteredZoneCapacities).forEach(z => {
          const fixedDeduction = getFixedCapacityForSeason(game.season, z, filteredZoneCapacities[z]);
          gameDayCapacity += Math.max(0, filteredZoneCapacities[z] - fixedDeduction);
      });

      return {
        ...game,
        ...occupancySlice(game, filteredZoneCapacities, selectedChannels, viewMode === 'gameday'),
        attendance: totalAttendance,           // Total view: all tickets
        attendanceGameDay: gameDayAttendance,  // GameDay view: only game day sales
        totalRevenue: totalRevenue,            // Total view revenue
        revenueGameDay: gameDayRevenue,        // GameDay view revenue
        capacity: zoneCapacity,                // Total capacity
        capacityGameDay: gameDayCapacity,      // GameDay capacity (seats available on game day)
        salesBreakdown: totalSales,
        zoneCapacities: filteredZoneCapacities
      };
    });
  }, [filteredGames, selectedZones, ignoreOspiti, selectedChannels, viewMode]);

  const gameDayTicketingRevenue = useMemo(() => {
      return efficiencyData.reduce((sum, game) => sum + game.totalRevenue, 0);
  }, [efficiencyData]);

  const gameDayViewTicketingRevenue = useMemo(() => {
      return efficiencyData.reduce((sum, game) => sum + game.revenueGameDay, 0);
  }, [efficiencyData]);

  // Closed-month versions of the figures compared with goals (identical to the live
  // figures outside 2026/27 or before the books load).
  const closedFigures = useMemo(() => {
      const keep = <T extends { date: string }>(items: readonly T[]) => filterToClosed(items, game => game.date, closedCutoff);
      const tixTotal = keep(totalViewData);
      const tixView = keep(viewData);
      const efficiency = keep(efficiencyData);
      const games = keep(filteredGames);
      return {
          ticketingRevenue: tixTotal.reduce((sum, game) => sum + game.totalRevenue, 0),
          ticketingViewRevenue: tixView.reduce((sum, game) => sum + game.totalRevenue, 0),
          ticketingGames: games.length,
          ticketingViewGames: tixView.length,
          gameDayTicketing: efficiency.reduce((sum, game) => sum + game.totalRevenue, 0),
          gameDayViewTicketing: efficiency.reduce((sum, game) => sum + game.revenueGameDay, 0),
          gameDayNet: closedGameDayData.reduce((sum, game) => sum + game.totalRevenue - game.tixRevenue, 0),
          gameDayForPacing: closedGameDayData.reduce((sum, game) => sum + game.totalRevenue - (gameDayIncludeTicketing ? 0 : game.tixRevenue), 0),
          gameDayGames: closedGameDayData.length,
          gameDayMerch: closedGameDayData.reduce((sum, game) => sum + (game.merchRevenue || 0), 0),
      };
  }, [closedCutoff, totalViewData, viewData, efficiencyData, filteredGames, closedGameDayData, gameDayIncludeTicketing]);
  const cutoffLabel = closedCutoff ? formatCutoffMonth(closedCutoff.closedThrough, language) : null;
  // 2026/27 books rule on the unfiltered detail pages: pace vs goal to date, projection =
  // in-play target × (1 + pace). Filtered subsets have no books goal to date, so they keep their own baseline.
  const detailBooksPace = useCallback((parts: ('Ticketing' | 'GameDay')[]) => {
      if (!closedCutoff || corpVerticals.status !== 'ok') return null;
      if (![selectedLeagues, selectedOpponents, selectedDays, selectedTiers, selectedZones, selectedChannels].every(f => f.includes('All')) || ignoreOspiti) return null;
      let goalToDate = 0;
      let fullYear = 0;
      let share = 0;
      for (const part of parts) {
          const book = corpVertical(corpVerticals, part);
          if (!book) return null;
          goalToDate += book.goal_to_date;
          fullYear += book.goal_full_year;
          share += part === 'Ticketing' ? PHASE_GOAL_SHARE.ticketing : PHASE_GOAL_SHARE.gameday;
      }
      const split = phaseTargets(corpVerticals.data.phases, closedCutoff.periods, share);
      return { goalToDate, inPlayTarget: split ? split.inPlay : fullYear, ifQualify: split ? split.ifQualify : null };
  }, [closedCutoff, corpVerticals, selectedLeagues, selectedOpponents, selectedDays, selectedTiers, selectedZones, selectedChannels, ignoreOspiti]);
  // 2026/27: the books' Ticketing goal covers all tickets (season tickets included); the
  // "GameDay Only" view (single-game tickets) has no goal of its own, so it is never compared.
  const ticketingGoalTotalViewOnly = viewMode !== 'total' && selectedSeasons.some(season => isSeason2627(season));
  const ticketingBooksPace = useMemo(() => viewMode === 'total' ? detailBooksPace(['Ticketing']) : null, [viewMode, detailBooksPace]);
  const gameDayBooksPace = useMemo(() => detailBooksPace(gameDayIncludeTicketing ? ['GameDay', 'Ticketing'] : ['GameDay']), [gameDayIncludeTicketing, detailBooksPace]);
  const openMonth = openMonthName(closedCutoff, language);

  const filteredCrmForCharts = useMemo(() => {
    if (!crmData.length) return [];
    const gameOpponents = new Set(filteredGames.map(g => g.opponent.toLowerCase().trim()));
    const playedDates = new Set(filteredGames.map(game => `${game.season}|${fixtureDay(game.date)}`));
    const zoneAll = selectedZones.includes('All');
    const zoneSet = new Set(selectedZones);
    const channelAll = selectedChannels.includes('All');
    const channelSet = new Set(selectedChannels.map(c => c.toLowerCase()));
    const channelMap: Record<string, string> = { 'abb': 'abb', 'tix': 'tix', 'corp': 'corp', 'mp': 'mp', 'vb': 'vb', 'giveaway': 'giveaway', 'protocol': 'protocol' };
    const gameDayChannels = new Set(['tix', 'mp', 'vb', 'giveaway', 'giveaways', 'give away', 'ga']);
    return crmData.filter(r => {
      // Match date, not purchase date: tickets bought for a future fixture
      // must not enter played-game pricing charts, even for a repeat opponent.
      const matchDate = crmGameDate(r.gmDateTime);
      if (!matchDate || !playedDates.has(`${getCRMSeason(r)}|${matchDate}`)) return false;
      if (viewMode === 'gameday') {
        const sellRaw = (r.sell || r.sellType || '').trim().toLowerCase();
        if (!gameDayChannels.has(sellRaw)) return false;
      }
      const opp = (r.gm || '').toLowerCase().trim();
      if (opp) {
        const matches = gameOpponents.has(opp) || [...gameOpponents].some(go => go.includes(opp) || opp.includes(go));
        if (!matches) return false;
      } else if (r.season && r.season.trim()) {
        if (!selectedSeasons.includes(r.season.trim())) return false;
      }
      if (!zoneAll) {
        const rZone = (r.pvZone || r.zone || '').trim();
        if (!zoneSet.has(rZone)) return false;
      }
      if (!channelAll) {
        const sellRaw = (r.sell || r.sellType || '').trim().toLowerCase();
        const mapped = channelMap[sellRaw] || sellRaw;
        if (!channelSet.has(mapped) && !channelSet.has(sellRaw.toUpperCase())) return false;
      }
      return true;
    });
  }, [crmData, filteredGames, selectedSeasons, selectedZones, selectedChannels, viewMode]);

  const discountTypeData = useMemo(() => {
    if (!filteredCrmForCharts.length) return [];
    const map = new Map<string, { count: number; revenue: number }>();
    filteredCrmForCharts.forEach(r => {
      const sellRaw = (r.sell || r.sellType || '').trim().toLowerCase();
      const isGiveaway = ['protocol', 'giveaway', 'giveaways', 'give away'].includes(sellRaw);
      let dt: string;
      if (isGiveaway) {
        dt = 'Giveaways';
      } else {
        const discRaw = (r.discountType || '').trim().toLowerCase();
        dt = (discRaw === '' || discRaw === 'full price') ? 'Full Price' : 'Discounted';
      }
      const entry = map.get(dt) || { count: 0, revenue: 0 };
      entry.count += r.quantity || 1;
      entry.revenue += (r.commercialValue || 0) * (r.quantity || 1);
      map.set(dt, entry);
    });
    const order = ['Full Price', 'Discounted', 'Giveaways'];
    return order
      .filter(name => map.has(name))
      .map(name => ({ name, count: map.get(name)!.count, revenue: map.get(name)!.revenue }));
  }, [filteredCrmForCharts]);

  const discountDetailData = useMemo(() => {
    if (!filteredCrmForCharts.length) return [];
    const map = new Map<string, { count: number; revenue: number }>();
    filteredCrmForCharts.forEach(r => {
      const sellRaw = (r.sell || r.sellType || '').trim().toLowerCase();
      if (['protocol', 'giveaway', 'giveaways', 'give away'].includes(sellRaw)) return;
      const discRaw = (r.discountType || '').trim();
      if (discRaw === '' || discRaw.toLowerCase() === 'full price') return;
      const label = discRaw.charAt(0).toUpperCase() + discRaw.slice(1).toLowerCase();
      const entry = map.get(label) || { count: 0, revenue: 0 };
      entry.count += r.quantity || 1;
      entry.revenue += (r.commercialValue || 0) * (r.quantity || 1);
      map.set(label, entry);
    });
    return Array.from(map.entries())
      .map(([name, v]) => ({ name, count: v.count, revenue: v.revenue }))
      .sort((a, b) => b.count - a.count);
  }, [filteredCrmForCharts]);

  const stats: DashboardStats = useMemo(() => {
    const totalRevenue = viewData.reduce((sum, game) => sum + game.totalRevenue, 0);
    const totalAttendance = viewData.reduce((sum, game) => sum + game.attendance, 0);
    const totalCapacity = viewData.reduce((sum, game) => sum + game.capacity, 0);
    const avgAttendance = viewData.length > 0 ? totalAttendance / viewData.length : 0;
    
    const totalGiveaways = viewData.reduce((sum, game) => {
       const ga = game.salesBreakdown.filter(s => 
           s.channel === SalesChannel.GIVEAWAY || s.channel === SalesChannel.PROTOCOL
       );
       return sum + ga.reduce((acc, curr) => acc + curr.quantity, 0);
    }, 0);

    const giveawayRate = totalAttendance > 0 ? (totalGiveaways / totalAttendance) * 100 : 0;
    
    const zoneCounts: Record<string, number> = {};
    viewData.forEach(game => {
      game.salesBreakdown.forEach(pt => {
        zoneCounts[pt.zone] = (zoneCounts[pt.zone] || 0) + pt.quantity;
      });
    });
    
    const topZone = Object.entries(zoneCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'N/A';
    const occupancyRate = occupancyPercent(viewData);

    return { totalRevenue, avgAttendance, topPerformingZone: topZone, occupancyRate, giveawayRate };
  }, [viewData]);

  // Aggregate Game Day Revenue
  const gameDayRevenueNet = useMemo(() => {
      return filteredGameDayData.reduce((acc, game) => {
          return acc + (game.totalRevenue - game.tixRevenue);
      }, 0);
  }, [filteredGameDayData]);

  const executiveRevenue = useMemo(() => getExecutiveRevenue(
      selectedSeasons.includes('All') ? [...new Set([...data, ...gameDayData].map(game => game.season))] : selectedSeasons,
      // Closed months only: revenue and home games through the books' cut-off.
      selectedLeagues, closedFigures.ticketingRevenue, paceGames(closedFigures.ticketingGames),
      closedFigures.gameDayNet, paceGames(closedFigures.gameDayGames), corpGoals,
  ), [selectedSeasons, selectedLeagues, data, gameDayData, closedFigures, paceGames, corpGoals]);

  // GameDay Merchandising Revenue (for Executive Overview calculation)
  const gameDayMerchRevenue = useMemo(() => {
      return filteredGameDayData.reduce((acc, game) => acc + game.merchRevenue, 0);
  }, [filteredGameDayData]);

  // Filtered Game Day Revenue for PACING WIDGET
  const filteredGameDayRevForPacing = useMemo(() => {
      return filteredGameDayData.reduce((acc, game) => {
          if (gameDayIncludeTicketing) {
              return acc + game.totalRevenue; 
          } 
          else {
              return acc + (game.totalRevenue - game.tixRevenue);
          }
      }, 0);
  }, [filteredGameDayData, gameDayIncludeTicketing]);

  // Sponsorship Stats for Executive Overview
  const sponsorshipStats = useMemo(() => {
      // Convert season filter format: "25-26" -> "25/26"
      const seasonMatch = selectedSeasons[0]?.replace('-', '/') || '26/27';
      const filteredSponsors = sponsorData.filter(s => s.season === seasonMatch);
      
      const totalSponsorRec = filteredSponsors.reduce((sum, d) => sum + d.sponsorReconciliation, 0);
      const totalCSR = filteredSponsors.reduce((sum, d) => sum + d.csrReconciliation, 0);
      const pureSponsorship = totalSponsorRec + totalCSR;
      const totalCommercial = filteredSponsors.reduce((sum, d) => sum + d.commercialValue, 0);
      
      return { pureSponsorship, totalCommercial, sponsorCount: filteredSponsors.length };
  }, [sponsorData, selectedSeasons]);

  // Each page's own 2026/27 totals for exactly the months closed in the books,
  // so the revenue home can show whether they match the management books.
  const pageClosedTotals = useMemo(() => {
      if (corpVerticals.status !== 'ok') return null;
      const closed = new Set(corpVerticals.data.closedPeriods);
      const inClosed = (date: string) => { const period = periodOf(date); return !!period && closed.has(period); };
      const season = (value: string) => isSeason2627(value);
      const tixGames = playedTicketingData.filter(game => season(game.season) && inClosed(game.date));
      const gdGames = playedFixtures(gameDayData, performanceDay).filter(game => season(game.season) && inClosed(game.date));
      const sum = (values: number[]) => Math.round(values.reduce((acc, v) => acc + v * 100, 0)) / 100;
      return {
          ticketing: data.length ? sum(tixGames.map(game => game.totalRevenue)) : null,
          gameday: gameDayData.length ? sum(gdGames.map(game => game.totalRevenue - game.tixRevenue)) : null,
          // Merchandise products only (Luis's mapping, applied by the server) + shipping charged to
          // customers − arena + independent non-store books lines (closed months only).
          merchandising: merchByMonth && merchShippingByMonth && corpVerticals.data.arenaMerchandise
              ? merchBooksRevenue(sum([...closed].map(period => (merchByMonth[period] || 0) + (merchShippingByMonth[period] || 0)))
                  - corpVerticals.data.arenaMerchandise.earned_to_date,
                  corpVerticals.data.otherMerchandiseByMonth ? Object.values(corpVerticals.data.otherMerchandiseByMonth) : null).total
              : null,
      };
  }, [corpVerticals, playedTicketingData, gameDayData, performanceDay, data.length, merchByMonth, merchShippingByMonth]);

  // YoY Comparison Stats (4 Seasons with current-season projections) - LBA only (excludes FEC)
  const yoyComparisonStats = useMemo(() => {
      const TOTAL_GAMES = 15;
      const seasons = ['23-24', '24-25', '25-26', '26-27'];
      
      const getSeasonData = (season: string) => {
          // Ticketing - LBA only (exclude FEC)
          const ticketingData = playedFixtures(data, performanceDay).filter(d => d.season === season && d.league === 'LBA');
          const ticketingRev = ticketingData.reduce((sum, g) => sum + g.totalRevenue, 0);
          const ticketingGames = ticketingData.length;
          const avgAtt = ticketingData.length > 0 
              ? ticketingData.reduce((sum, g) => sum + g.attendance, 0) / ticketingData.length 
              : 0;
          
          // GameDay - LBA only (exclude FEC)
          const gdData = playedFixtures(gameDayData, performanceDay).filter(d => d.season === season && d.league === 'LBA');
          const gdRev = gdData.reduce((acc, g) => acc + (g.totalRevenue - g.tixRevenue), 0);
          const gdGames = gdData.length;
          
          // Corp Tickets revenue from TICKETING data (aggregate "Corp Eur" column)
          const corpTixRev = ticketingData.reduce((sum, game) => sum + game.corpRevenue, 0);
          
          // Sponsorship
          const sponsorSeason = season.replace('-', '/');
          const sponsors = sponsorData.filter(s => s.season === sponsorSeason);
          const sponsorRev = sponsors.reduce((sum, d) => sum + d.sponsorReconciliation + d.csrReconciliation, 0);
          
           // Project only the current season, and only where games are available.
           const isCurrent = season === '26-27';
           const projectTicketing = isCurrent && ticketingGames > 0 && ticketingGames < TOTAL_GAMES;
           const projectGameDay = isCurrent && gdGames > 0 && gdGames < TOTAL_GAMES;
          
          return {
              season,
               ticketing: projectTicketing ? (ticketingRev / ticketingGames) * TOTAL_GAMES : ticketingRev,
              ticketingActual: ticketingRev,
              ticketingGames,
              avgAtt,
               gameDay: projectGameDay ? (gdRev / gdGames) * TOTAL_GAMES : gdRev,
              gameDayActual: gdRev,
              gameDayGames: gdGames,
              sponsorship: sponsorRev,
               corpTix: projectTicketing ? (corpTixRev / ticketingGames) * TOTAL_GAMES : corpTixRev,
               hasSponsorship: sponsors.length > 0,
               isProjected: projectTicketing,
               gameDayProjected: projectGameDay
          };
      };
      
      const seasonData = seasons.map(getSeasonData);
      
      return {
          seasons: seasonData,
          chartData: [
              { 
                  vertical: 'Ticketing', 
                  '23-24': seasonData[0].ticketing, 
                  '24-25': seasonData[1].ticketing, 
                  '25-26': seasonData[2].ticketing,
                   '26-27': seasonData[3].ticketingGames > 0 ? seasonData[3].ticketing : null,
                   isProjected: seasonData[3].isProjected
              },
              { 
                  vertical: 'GameDay', 
                  '23-24': seasonData[0].gameDay, 
                  '24-25': seasonData[1].gameDay, 
                  '25-26': seasonData[2].gameDay,
                   '26-27': seasonData[3].gameDayGames > 0 ? seasonData[3].gameDay : null,
                   isProjected: seasonData[3].gameDayProjected
              },
              { 
                  vertical: 'Sponsorship', 
                  '23-24': seasonData[0].sponsorship, 
                  '24-25': seasonData[1].sponsorship, 
                  '25-26': seasonData[2].sponsorship,
                   '26-27': seasonData[3].hasSponsorship ? seasonData[3].sponsorship : null,
                  isProjected: false
              }
          ],
          corpTixBySeason: {
              '23-24': seasonData[0].corpTix,
              '24-25': seasonData[1].corpTix,
               '25-26': seasonData[2].corpTix,
               '26-27': seasonData[3].corpTix
          }
      };
  }, [data, gameDayData, sponsorData, performanceDay]);

  const getAvailableOptions = (targetField: 'season' | 'league' | 'opponent' | 'tier' | 'day' | 'zone') => {
      // ... logic same as previous block ...
      const filtered = data.filter(d => {
        const matchSeason = targetField === 'season' || selectedSeasons.includes('All') || selectedSeasons.includes(d.season);
        const matchLeague = targetField === 'league' || selectedLeagues.includes('All') || selectedLeagues.includes(d.league);
        const matchOpponent = targetField === 'opponent' || selectedOpponents.includes('All') || selectedOpponents.includes(d.opponent);
        const matchTier = targetField === 'tier' || selectedTiers.includes('All') || selectedTiers.includes(String(d.tier));
        const matchDay = targetField === 'day' || selectedDays.includes('All') || selectedDays.includes(getDayName(d.date));
        return matchSeason && matchLeague && matchOpponent && matchTier && matchDay;
      });

      const unique = new Set<string>();
      filtered.forEach(d => {
          if (targetField === 'season') unique.add(d.season);
          if (targetField === 'league') unique.add(d.league);
          if (targetField === 'opponent') unique.add(d.opponent);
          if (targetField === 'tier') unique.add(String(d.tier));
          if (targetField === 'day') unique.add(getDayName(d.date));
          if (targetField === 'zone') {
              d.salesBreakdown.forEach(s => unique.add(s.zone));
              d.occupancyZones?.forEach(z => { if (z.sellable) unique.add(z.name); });
          }
      });

      const arr = Array.from(unique);
      if (targetField === 'season') return arr.sort().reverse();
      if (targetField === 'tier') return arr.sort((a,b) => Number(a)-Number(b));
      if (targetField === 'day') {
          const order = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
          return arr.sort((a,b) => order.indexOf(a) - order.indexOf(b));
      }
      if (targetField === 'opponent') {
          const opponentDates: Record<string, Date> = {};
          filtered.forEach(d => {
              const opp = d.opponent;
              const gameDate = new Date(d.date);
              if (!opponentDates[opp] || gameDate > opponentDates[opp]) {
                  opponentDates[opp] = gameDate;
              }
          });
          return arr.sort((a, b) => {
              const dateA = opponentDates[a]?.getTime() || 0;
              const dateB = opponentDates[b]?.getTime() || 0;
              return dateB - dateA;
          });
      }
      return arr.sort();
  };

  const seasons = useMemo(() => Array.from(new Set(['26-27', ...getAvailableOptions('season')])).sort().reverse(), [data, selectedLeagues, selectedOpponents, selectedTiers, selectedDays]);
  const leagues = useMemo(() => getAvailableOptions('league'), [data, selectedSeasons, selectedOpponents, selectedTiers, selectedDays]);
  const opponents = useMemo(() => getAvailableOptions('opponent'), [data, selectedSeasons, selectedLeagues, selectedTiers, selectedDays]);
  const tiers = useMemo(() => getAvailableOptions('tier'), [data, selectedSeasons, selectedLeagues, selectedOpponents, selectedDays]);
  const days = useMemo(() => getAvailableOptions('day'), [data, selectedSeasons, selectedLeagues, selectedOpponents, selectedTiers]);
  const zones = useMemo(() => getAvailableOptions('zone'), [data, selectedSeasons, selectedLeagues, selectedOpponents, selectedTiers, selectedDays]);
  const channels = useMemo(() => {
    const channelSet = new Set<string>();
    filteredGames.forEach(g => g.salesBreakdown.forEach(s => channelSet.add(s.channel)));
    return Array.from(channelSet).sort();
  }, [filteredGames]);

  // START INSERTION
  const allSeasons = useMemo(() => Array.from(new Set(data.map(d => d.season))).sort().reverse(), [data]);
  const allLeagues = useMemo(() => Array.from(new Set(data.map(d => d.league))).sort(), [data]);
  const allOpponents = useMemo(() => Array.from(new Set(data.map(d => d.opponent))).sort(), [data]);
  const allTiers = useMemo(() => Array.from(new Set(data.map(d => d.tier))).filter((t: any) => t > 0).map(String).sort((a: any,b: any)=>Number(a)-Number(b)), [data]);
  const allZones = useMemo(() => {
     const z = new Set<string>();
     data.forEach(g => g.salesBreakdown.forEach(s => z.add(s.zone)));
     return Array.from(z).sort();
  }, [data]);
  // END INSERTION

  const aiContext = useMemo(() => {
    const buildZoneAnalysis = (games: typeof viewData) => {
      const zoneMap: Record<string, { tickets: number; revenue: number; capacity: number }> = {};
      
      games.forEach(game => {
        game.salesBreakdown?.forEach(sale => {
          const zoneName = sale.zone;
          if (!zoneMap[zoneName]) {
            zoneMap[zoneName] = { tickets: 0, revenue: 0, capacity: 0 };
          }
          zoneMap[zoneName].tickets += sale.quantity;
          zoneMap[zoneName].revenue += sale.revenue;
        });
        Object.entries(game.zoneCapacities || {}).forEach(([zone, cap]) => {
          if (zoneMap[zone]) zoneMap[zone].capacity += cap as number;
        });
      });
      
      return Object.entries(zoneMap).map(([name, data]) => ({
        zone: name,
        tickets: data.tickets,
        revenue: Math.round(data.revenue),
        capacity: data.capacity,
        occupancy: data.capacity > 0 ? Math.round((data.tickets / data.capacity) * 100) : 0,
        avgTicketPrice: data.tickets > 0 ? Math.round(data.revenue / data.tickets) : 0
      })).sort((a, b) => b.revenue - a.revenue);
    };

    const zoneAnalysis = buildZoneAnalysis(viewData);
    
    const crmSummary = crmStats ? {
      totalTickets: crmStats.all?.totalTickets || 0,
      totalRevenue: Math.round(crmStats.all?.totalRevenue || 0),
      totalCommercialValue: Math.round(crmStats.all?.totalCommercialValue || 0),
      sellTypeBreakdown: crmStats.all?.sellBreakdown || {},
      giveawayCount: (crmStats.all?.sellBreakdown?.Giveaway?.tickets || 0) + (crmStats.all?.sellBreakdown?.Protocol?.tickets || 0),
      giveawayOpportunityCost: Math.round(crmStats.all?.giveawayOpportunityCost || 0)
    } : null;

    if (activeModule === 'home') {
        return executiveAIContext || JSON.stringify({
            module: 'EXECUTIVE_OVERVIEW', status: 'Revenue context is loading; do not infer missing figures.',
        });
    }

    if (activeModule === 'gameday') {
        const totalNet = filteredGameDayData.reduce((acc, g) => acc + (g.totalRevenue - g.tixRevenue), 0);
        const totalMerch = filteredGameDayData.reduce((acc, g) => acc + g.merchRevenue, 0);
        const totalFb = filteredGameDayData.reduce((acc, g) => acc + g.fbRevenue, 0);
        const totalAtt = filteredGameDayData.reduce((acc, g) => acc + g.attendance, 0);
        const sph = totalAtt > 0 ? totalNet / totalAtt : 0;
        
        const byGame = filteredGameDayData.map(g => ({
            opponent: g.opponent,
            date: g.date,
            attendance: g.attendance,
            merch: Math.round(g.merchRevenue),
            fb: Math.round(g.fbRevenue),
            sph: g.attendance > 0 ? Math.round((g.totalRevenue - g.tixRevenue) / g.attendance * 100) / 100 : 0
        })).sort((a, b) => b.sph - a.sph);

        return JSON.stringify({
            module: 'GAMEDAY',
            season: selectedSeasons,
            leagues: selectedLeagues,
            includeTicketing: gameDayIncludeTicketing,
            gamesCount: filteredGameDayData.length,
            totalSeasonGames: gameDaySeasonPlan.games,
            totals: {
                pacingRevenue: Math.round(filteredGameDayRevForPacing),
                netRevenue: Math.round(totalNet),
                merchRevenue: Math.round(totalMerch),
                fbRevenue: Math.round(totalFb),
                attendance: totalAtt,
                avgSpendPerHead: Math.round(sph * 100) / 100
            },
            ...(gameDayBooksPace && gameDayBooksPace.goalToDate > 0 && gameDayBooksPace.inPlayTarget > 0 ? (() => {
                const pace = closedFigures.gameDayForPacing / gameDayBooksPace.goalToDate - 1;
                return { target: gameDayBooksPace.inPlayTarget, ifWeQualify: gameDayBooksPace.ifQualify,
                    projectedRevenue: Math.round(gameDayBooksPace.inPlayTarget * (1 + pace)),
                    projectionMethod: 'in_play_target_x_(1+pace)', pacing: Math.round(pace * 1000) / 10 };
            })() : {
                target: gameDaySeasonPlan.goalUnavailable ? null : gameDaySeasonPlan.target,
                projectedRevenue: gameDaySeasonPlan.projectedRevenue,
                projectionMethod: 'sum_of_competition_forecasts',
                pacing: gameDaySeasonPlan.projectedRevenue !== null && gameDaySeasonPlan.target > 0 ? Math.round((gameDaySeasonPlan.projectedRevenue / gameDaySeasonPlan.target - 1) * 100) : null,
            }),
            topGames: byGame.slice(0, 5),
            worstGames: byGame.slice(-3).reverse()
        });
    }

    const totalTickets = viewData.reduce((acc, g) => acc + g.attendance, 0);
    const totalCapacity = viewData.reduce((acc, g) => acc + g.capacity, 0);

    return JSON.stringify({
      module: 'TICKETING',
      season: selectedSeasons[0],
      viewMode: viewMode,
      gamesCount: viewData.length,
      totals: {
        tickets: totalTickets,
        revenue: Math.round(stats.totalRevenue),
        avgTicketPrice: totalTickets > 0 ? Math.round(stats.totalRevenue / totalTickets) : 0,
        occupancy: Math.round(stats.occupancyRate),
        capacity: totalCapacity
      },
      totalSeasonGames: ticketingSeasonPlan.games,
      ...(ticketingGoalTotalViewOnly ? { target: null, pacing: null, projectedRevenue: null,
          goalNote: 'The Ticketing goal covers all tickets (season tickets included); it applies to the Total view only, so single-game tickets are not compared with it.' }
        : ticketingBooksPace && ticketingBooksPace.goalToDate > 0 && ticketingBooksPace.inPlayTarget > 0 ? (() => {
          const pace = closedFigures.ticketingViewRevenue / ticketingBooksPace.goalToDate - 1;
          return { target: ticketingBooksPace.inPlayTarget, ifWeQualify: ticketingBooksPace.ifQualify,
              projectedRevenue: Math.round(ticketingBooksPace.inPlayTarget * (1 + pace)),
              projectionMethod: 'in_play_target_x_(1+pace)', pacing: Math.round(pace * 1000) / 10 };
      })() : {
      target: ticketingSeasonPlan.goalUnavailable ? null : ticketingSeasonPlan.target,
      // Pace on the books' closed months only (same period for goal and actual).
      pacing: closedFigures.ticketingViewGames && ticketingSeasonPlan.target > 0 ? Math.round((closedFigures.ticketingViewRevenue / (ticketingSeasonPlan.target * (paceGames(closedFigures.ticketingViewGames) / ticketingSeasonPlan.games))) * 100 - 100) : null,
      }),
      paceThrough: closedCutoff?.closedThrough ?? null,
      zoneBreakdown: zoneAnalysis,
      crmInsights: crmSummary,
      premiumZones: zoneAnalysis.filter(z => z.zone.toLowerCase().includes('parterre') || z.zone.toLowerCase().includes('courtside')),
      volumeZones: zoneAnalysis.filter(z => z.zone.toLowerCase().includes('curva') || z.zone.toLowerCase().includes('galleria'))
    });
  }, [viewData, stats, selectedSeasons, selectedLeagues, selectedZones, viewMode, activeModule, filteredGameDayData, filteredGameDayRevForPacing, totalStats, crmStats, ticketingSeasonPlan, gameDaySeasonPlan, gameDayIncludeTicketing, executiveAIContext, closedFigures, paceGames, closedCutoff, ticketingBooksPace, gameDayBooksPace, ticketingGoalTotalViewOnly]);

  const lastGame = useMemo(() => {
    if (playedTicketingData.length === 0) return null;
    const sorted = [...playedTicketingData].sort((a, b) => {
         const [da, ma, ya] = a.date.split('/').map(Number);
         const [db, mb, yb] = b.date.split('/').map(Number);
         return new Date(yb, mb-1, db).getTime() - new Date(ya, ma-1, da).getTime();
    });
    return sorted[0];
  }, [playedTicketingData]);

  const clearFilters = () => {
    setSelectedSeasons(['26-27']);
    setSelectedLeagues(getDefaultRevenueLeagues('26-27'));
    setSelectedZones(['All']);
    setSelectedOpponents(['All']);
    setSelectedTiers(['All']);
    setSelectedDays(['All']);
    setSelectedChannels(['All']);
    setIgnoreOspiti(false);
  };

  const handleChartFilterChange = (type: 'opponent' | 'tier' | 'day', value: string) => {
    if (!value) return;
    if (type === 'opponent') setSelectedOpponents(selectedOpponents.includes(value) && selectedOpponents.length === 1 ? ['All'] : [value]);
    if (type === 'tier') setSelectedTiers(selectedTiers.includes(value) && selectedTiers.length === 1 ? ['All'] : [value]);
    if (type === 'day') setSelectedDays(selectedDays.includes(value) && selectedDays.length === 1 ? ['All'] : [value]);
  };

  const handleZoneClick = (zone: string) => {
     setSelectedZones(selectedZones.includes(zone) && selectedZones.length === 1 ? ['All'] : [zone]);
  };

  const FilterBar = () => (
    <div className="mb-6 bg-white dark:bg-gray-900 p-4 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm">
        <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 text-gray-500 dark:text-gray-400">
            <Filter size={18} />
            <span className="text-sm font-medium">{t('Data Filters')}</span>
        </div>
        <div className="flex items-center gap-3">
            {activeModule === 'ticketing' && (
                <button onClick={() => setIgnoreOspiti(!ignoreOspiti)} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors border ${ignoreOspiti ? 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>
                    <UserX size={14} /> {ignoreOspiti ? t('Zona Ospiti Excluded') : t('Ignore Zona Ospiti')}
                </button>
            )}
            {(selectedSeasons.length > 1 || !selectedSeasons.includes('26-27') || !selectedLeagues.includes('LBA') || !selectedZones.includes('All') || !selectedOpponents.includes('All') || !selectedTiers.includes('All') || !selectedDays.includes('All') || !selectedChannels.includes('All') || ignoreOspiti) && (
                <button onClick={clearFilters} className="flex items-center gap-1 text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-red-700 dark:hover:text-red-400 transition-colors ml-2">
                    <X size={14} /> {t('Clear All')}
                </button>
            )}
        </div>
        </div>
        <div className={`grid grid-cols-2 ${activeModule === 'ticketing' ? 'lg:grid-cols-7' : 'lg:grid-cols-6'} gap-4`}>
        <div><MultiSelect label={t('Season')} options={seasons} selected={selectedSeasons} onChange={changeSelectedSeasons} /></div>
        <div><MultiSelect label={t('League')} options={leagues} selected={selectedLeagues} onChange={setSelectedLeagues} /></div>
        <div><MultiSelect label={t('Tier')} options={tiers} selected={selectedTiers} onChange={setSelectedTiers} /></div>
        <div><MultiSelect label={t('Opponent')} options={opponents} selected={selectedOpponents} onChange={setSelectedOpponents} /></div>
        <div><MultiSelect label={t('Day')} options={days} selected={selectedDays} onChange={setSelectedDays} /></div>
        {activeModule === 'ticketing' && (
            <div><MultiSelect label={t('Zone')} options={zones} selected={selectedZones} onChange={setSelectedZones} /></div>
        )}
        {activeModule === 'ticketing' && (
            <div><MultiSelect label={t('Sell')} options={channels} selected={selectedChannels} onChange={setSelectedChannels} /></div>
        )}
        </div>
    </div>
  );

  const tickerItems: TickerItem[] = useMemo(() => [
    { label: "TICKET", value: `€${(stats.totalRevenue/1000).toFixed(0)}k`, icon: Ticket, color: "text-red-400" },
    { label: "AVG ATT", value: stats.avgAttendance.toFixed(0), icon: Users, color: "text-red-200" },
    { label: "SPONSOR", value: "€800k", icon: Flag, color: "text-blue-400" },
    { label: "GAMEDAY", value: `€${(gameDayRevenueNet/1000).toFixed(0)}k`, icon: Calendar, color: "text-indigo-400" },
    { label: "MERCH", value: "€90k", icon: ShoppingBag, color: "text-orange-400" },
    { label: "VARESE BSK", value: "€550k", icon: GraduationCap, color: "text-teal-400" },
    { label: "VENUE", value: "€100k", icon: Landmark, color: "text-slate-400" },
    { label: "BOPS", value: "€174k", icon: Activity, color: "text-emerald-400" },
  ], [stats, gameDayRevenueNet]);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex flex-col md:flex-row relative">
      {showSetupModal && <SetupModal onClose={() => setShowSetupModal(false)} />}
      {showRulesError && <RulesErrorModal onClose={() => { setShowRulesError(false); window.location.reload(); }} />}
      {showReportModal && (
        <BoardReportModal 
            stats={totalStats} 
            data={totalViewData} 
            onClose={() => setShowReportModal(false)} 
            seasonTarget={ticketingReportPlan.target}
            totalGamesInSeason={ticketingReportPlan.games}
            goalUnavailable={ticketingReportPlan.goalUnavailable}
            closedBase={closedCutoff && cutoffLabel ? { revenue: closedFigures.ticketingRevenue, games: paceGames(closedFigures.ticketingGames), through: cutoffLabel } : null}
        />
      )}
      
      {/* Top Navigation */}
      <div className="fixed top-0 left-0 w-full bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 h-16 z-50 px-6 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-4 w-full md:w-auto">
             <button className="md:hidden text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 p-2 rounded-lg" onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}>
                <Menu size={24} />
             </button>
             {onBackToLanding ? (
               <button onClick={onBackToLanding} className="w-8 h-8 flex-shrink-0 hover:opacity-70 transition-opacity" title="Back to Financial Center">
                 <img src={PV_LOGO_URL} alt="PV" className="w-full h-full object-contain" />
               </button>
             ) : (
               <div className="w-8 h-8 flex-shrink-0">
                 <img src={PV_LOGO_URL} alt="PV" className="w-full h-full object-contain" />
               </div>
             )}
             
             {!isLoadingData && (
                <MobileTicker items={tickerItems} />
             )}

             <div className="h-6 w-px bg-gray-200 dark:bg-gray-700 hidden md:block"></div>
             <div className="hidden md:flex items-center gap-1 overflow-x-auto">
                {MODULES.map((module) => (
                    <button 
                        key={module.id}
                        onClick={() => { setActiveModule(module.id); setActiveTab('dashboard'); }}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                            activeModule === module.id 
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-gray-900 shadow-md' 
                            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                        }`}
                    >
                        <module.icon size={16} className={activeModule === module.id ? 'text-white dark:text-gray-900' : 'text-gray-400'} />
                        {module.label}
                    </button>
                ))}
             </div>
          </div>
          <div className="hidden md:flex items-center gap-3">
             <button 
                onClick={() => setShowAIAdvisor(true)}
                className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-lg text-sm font-bold hover:from-indigo-500 hover:to-purple-500 transition-all shadow-lg hover:shadow-xl"
             >
                <MessageSquare size={16} />
                {t('AI Advisor')}
             </button>
             <div className="h-6 w-px bg-gray-200 dark:bg-gray-700"></div>
             <button
                onClick={toggleLanguage}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm font-bold transition-all border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 bg-white dark:bg-gray-900"
                title={language === 'en' ? t('Switch to Italian') : t('Passa a Inglese')}
             >
                <span className="text-base">{language === 'en' ? '🇮🇹' : '🇬🇧'}</span>
                <span className="text-[10px] text-gray-500 dark:text-gray-400 uppercase">{language === 'en' ? 'IT' : 'EN'}</span>
             </button>
             <button
                onClick={toggleTheme}
                className="p-2 rounded-lg transition-all border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 bg-white dark:bg-gray-900"
                title={isDark ? t('Switch to Light Mode') : t('Switch to Dark Mode')}
             >
                {isDark ? <Sun size={16} className="text-yellow-400" /> : <Moon size={16} className="text-gray-500" />}
             </button>
             {onHome && (
               <button
                 onClick={onHome}
                 className="p-2 rounded-lg transition-all border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 bg-white dark:bg-gray-900"
                 title={t('Back to Home')}
               >
                 <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-500 dark:text-gray-400"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
               </button>
             )}
             <div className="h-6 w-px bg-gray-200 dark:bg-gray-700"></div>
             <div className="text-right">
                 <p className="text-xs font-bold text-gray-900 dark:text-white">{TEAM_NAME}</p>
                 <p className="text-[10px] text-gray-500 dark:text-gray-400 uppercase">{t('Revenue Intelligence')}</p>
             </div>
             <div className="relative group">
               {userPicture ? (
                 <img src={userPicture} alt="" className="w-8 h-8 rounded-full border border-gray-200 dark:border-gray-700 cursor-pointer object-cover" referrerPolicy="no-referrer" />
               ) : (
                 <div className="w-8 h-8 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center border border-gray-200 dark:border-gray-700 cursor-pointer">
                   <span className="text-xs font-bold text-gray-600 dark:text-gray-300">
                     {userEmail ? userEmail.substring(0, 2).toUpperCase() : 'PV'}
                   </span>
                 </div>
               )}
               <div className="absolute right-0 top-full mt-1 w-56 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50">
                 {userEmail && (
                   <div className="px-3 py-2.5 border-b border-gray-100 dark:border-gray-700 flex items-center gap-2.5">
                     {userPicture && <img src={userPicture} alt="" className="w-7 h-7 rounded-full flex-shrink-0" referrerPolicy="no-referrer" />}
                     <div className="min-w-0">
                       {userName && <p className="text-xs font-medium text-gray-800 dark:text-gray-200 truncate">{userName}</p>}
                       <p className="text-[10px] text-gray-400 dark:text-gray-500 truncate">{userEmail}</p>
                     </div>
                   </div>
                 )}
                 <button
                   onClick={logout}
                   className="w-full flex items-center gap-2 px-3 py-2.5 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors rounded-b-lg"
                 >
                   <LogOut size={12} />
                   {t('Sign Out')}
                 </button>
               </div>
             </div>
          </div>
      </div>

      {/* Sidebar - Contextual */}
      {showMerchReport && (
        <MerchReportDialog gameDays={gameDayData} asOf={performanceDay} corpVerticals={corpVerticals} onClose={() => setShowMerchReport(false)} />
      )}
      {showMonthlyReport && <MonthlyBoardReportDialog onClose={() => setShowMonthlyReport(false)} />}
      {showGameDayReport && (
        <GameDayReportDialog games={gameDayData} asOf={performanceDay} corpVerticals={corpVerticals} onClose={() => setShowGameDayReport(false)} />
      )}
      {showTicketingReport && (
        <TicketingReportDialog games={data} asOf={performanceDay} corpVerticals={corpVerticals} onClose={() => setShowTicketingReport(false)} />
      )}
      <aside className={`bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 w-64 md:w-24 lg:w-64 flex-shrink-0 flex flex-col fixed left-0 top-16 bottom-0 z-40 overflow-y-auto transform transition-transform duration-300 ease-in-out ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}>
        
        {/* Module Specific Tools */}
        <div className="p-4 flex-1">
            <div className="md:hidden mb-6 space-y-2 border-b border-gray-100 dark:border-gray-700 pb-4">
                <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider px-2 mb-2">{t('Modules')}</p>
                {MODULES.map((module) => (
                    <button 
                        key={module.id}
                        onClick={() => { setActiveModule(module.id); setActiveTab('dashboard'); setIsMobileMenuOpen(false); }}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                            activeModule === module.id 
                            ? 'bg-slate-900 text-white shadow-md dark:bg-white dark:text-gray-900' 
                            : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800'
                        }`}
                    >
                        <module.icon size={18} className={activeModule === module.id ? 'text-white dark:text-gray-900' : 'text-gray-400 dark:text-gray-500'} />
                        {module.label}
                    </button>
                ))}
            </div>

                    {activeModule === 'ticketing' && (
                        <div className="animate-in slide-in-from-left-2 duration-300 space-y-1">
                            <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3 px-2">{t('Ticketing Tools')}</p>
                            <button onClick={() => { setActiveTab('dashboard'); setIsMobileMenuOpen(false); }} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${activeTab === 'dashboard' ? 'bg-red-50 text-red-700 font-bold border border-red-100 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800'}`}>
                                <LayoutDashboard size={18} /> <span className="inline md:hidden lg:inline text-sm">{t('Overview')}</span>
                            </button>
                            <button onClick={() => { setActiveTab('comparison'); setIsMobileMenuOpen(false); }} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${activeTab === 'comparison' ? 'bg-red-50 text-red-700 font-bold border border-red-100 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800'}`}>
                                <ArrowLeftRight size={18} /> <span className="inline md:hidden lg:inline text-sm">{t('Comparison')}</span>
                            </button>
                    <button onClick={() => { setActiveTab('simulator'); setIsMobileMenuOpen(false); }} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${activeTab === 'simulator' ? 'bg-red-50 text-red-700 font-bold border border-red-100 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800'}`}>
                        <Calculator size={18} /> <span className="inline md:hidden lg:inline text-sm">{t('Simulator')}</span>
                    </button>
                    <button onClick={() => { setShowTicketingReport(true); setIsMobileMenuOpen(false); }} disabled={data.length === 0} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800 disabled:opacity-50">
                        <FileText size={18} /> <span className="inline md:hidden lg:inline text-sm">{t('Download report')}</span>
                    </button>

                    {(activeTab === 'dashboard' || activeTab === 'comparison') && (
                        <div className="mt-4 bg-gray-50 dark:bg-gray-800 p-3 rounded-xl border border-gray-100 dark:border-gray-700">
                            <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">{t('Data View')}</p>
                            <div className="flex flex-col gap-2">
                                <button 
                                    onClick={() => setViewMode('total')}
                                    className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition-all ${
                                        viewMode === 'total' 
                                        ? 'bg-white text-gray-900 shadow-sm border border-gray-200 dark:bg-gray-700 dark:text-white dark:border-gray-600' 
                                        : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                                    }`}
                                >
                                    <Briefcase size={14} />
                                    {t('Total View')}
                                </button>
                                <button 
                                    onClick={() => setViewMode('gameday')}
                                    className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-bold transition-all ${
                                        viewMode === 'gameday' 
                                        ? 'bg-white text-red-600 shadow-sm border border-gray-200 dark:bg-gray-700 dark:text-red-400 dark:border-gray-600' 
                                        : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                                    }`}
                                >
                                    <Calendar size={14} />
                                    {t('GameDay Only')}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {activeModule === 'gameday' && (
                <div className="animate-in slide-in-from-left-2 duration-300 space-y-1">
                    <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3 px-2">{t('GameDay Tools')}</p>
                    <button onClick={() => { setGameDayTab('dashboard'); setIsMobileMenuOpen(false); }} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-all ${gameDayTab === 'dashboard' ? 'bg-indigo-50 text-indigo-700 font-bold border-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-400 dark:border-indigo-800' : 'text-gray-600 border-transparent hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800'}`}>
                        <LayoutDashboard size={18} /> <span className="inline md:hidden lg:inline text-sm">{t('Dashboard')}</span>
                    </button>
                    <button onClick={() => { setGameDayTab('comparison'); setIsMobileMenuOpen(false); }} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-all ${gameDayTab === 'comparison' ? 'bg-indigo-50 text-indigo-700 font-bold border-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-400 dark:border-indigo-800' : 'text-gray-600 border-transparent hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800'}`}>
                        <ArrowLeftRight size={18} /> <span className="inline md:hidden lg:inline text-sm">{t('Comparison')}</span>
                    </button>
                    <button title="F&B" onClick={() => { setGameDayTab('fb'); setIsMobileMenuOpen(false); }} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-all ${gameDayTab === 'fb' ? 'bg-indigo-50 text-indigo-700 font-bold border-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-400 dark:border-indigo-800' : 'text-gray-600 border-transparent hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800'}`}>
                        <Coffee size={18} /> <span className="inline md:hidden lg:inline text-sm">F&amp;B</span>
                    </button>
                    <button onClick={() => { setShowGameDayReport(true); setIsMobileMenuOpen(false); }} disabled={gameDayData.length === 0} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border border-transparent transition-all mb-4 text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800 disabled:opacity-50">
                        <FileText size={18} /> <span className="inline md:hidden lg:inline text-sm">{t('Download report')}</span>
                    </button>

                    <div className="bg-gray-50 dark:bg-gray-800 p-3 rounded-xl border border-gray-100 dark:border-gray-700">
                        <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">{t('View Configuration')}</p>
                        <button 
                            onClick={() => setGameDayIncludeTicketing(!gameDayIncludeTicketing)}
                            className={`w-full flex items-center justify-between p-2 rounded-lg text-xs font-bold transition-all ${gameDayIncludeTicketing ? 'bg-indigo-600 text-white shadow-md' : 'bg-white text-gray-500 border border-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700'}`}
                        >
                            <span>{t('Include Ticketing')}</span>
                            {gameDayIncludeTicketing ? <ToggleRight size={20} /> : <ToggleLeft size={20} />}
                        </button>
                    </div>
                </div>
            )}

            {activeModule === 'merchandising' && (
                <div className="animate-in slide-in-from-left-2 duration-300 space-y-1">
                    <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3 px-2">{t('Merchandising Tools')}</p>
                    <button onClick={() => { setShowMerchReport(true); setIsMobileMenuOpen(false); }} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border border-transparent transition-all mb-4 text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800">
                        <FileText size={18} /> <span className="inline md:hidden lg:inline text-sm">{t('Download report')}</span>
                    </button>
                </div>
            )}

            {activeModule === 'home' && (
                <div className="space-y-4 animate-in slide-in-from-left-2 duration-300">
                    <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg text-center border border-gray-100 dark:border-gray-700">
                        <PieChart size={32} className="mx-auto text-gray-300 dark:text-gray-600 mb-2" />
                        <p className="text-xs text-gray-500 dark:text-gray-400">{t('Global Overview Mode')}</p>
                    </div>

                    <button onClick={() => { setShowMonthlyReport(true); setIsMobileMenuOpen(false); }} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg bg-red-600 text-white font-medium shadow-sm hover:bg-red-700 transition-all">
                        <FileText size={16} /> <span className="inline md:hidden lg:inline text-sm">{t('Monthly board report')}</span>
                    </button>
                    
                </div>
            )}
        </div>

        {/* Data Source Controls - Context Aware */}
        {activeModule !== 'venue_ops' && activeModule !== 'sg' && activeModule !== 'bops' && (
        <div className="p-4 border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50">
           <div className="flex items-center gap-2 mb-4 text-xs font-semibold uppercase text-gray-400 dark:text-gray-500">
              <Database size={14} />
              <span>{t('Data Management')}</span>
           </div>
           {(activeModule === 'merchandising' || activeModule === 'home') && <div className="mb-3">
             <MerchSnapshotNotice compact lastUpdated={merchSnapshot?.lastUpdated} status={merchSnapshot?.snapshotStatus} error={merchError} />
             {(isAdmin || accessLevel === 'full' || permissions.includes('merchandising')) && <MerchRefreshHistory />}
           </div>}
           
           <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".csv" className="hidden" />
           <input type="file" ref={crmFileInputRef} onChange={handleCRMFileUpload} accept=".csv" className="hidden" />
           
           {!isFirebaseConfigured ? (
             <button onClick={() => setShowSetupModal(true)} className="w-full mb-3 flex items-center justify-center gap-2 py-2 px-4 text-xs font-medium text-white bg-red-600 hover:bg-red-700 border border-transparent rounded-lg transition-colors shadow-sm animate-pulse">
                {t('Connect Database')}
             </button>
           ) : (
             <div className="space-y-2 mb-4">
                 {activeModule === 'merchandising' ? (
                     <>
                        <div className="text-[10px] text-gray-500 dark:text-gray-400 mb-1 px-1 flex items-center gap-1">
                            {t('Current Source')}: 
                            <strong className="flex items-center gap-1 text-orange-600 dark:text-orange-400">
                                <ShoppingBag size={10} />
                                XSHOP
                            </strong>
                        </div>
                        <button
                          disabled={merchSnapshot?.snapshotStatus?.refreshing}
                          onClick={() => {
                            const event = new CustomEvent('merchandising-refresh');
                            window.dispatchEvent(event);
                          }}
                          className="w-full mt-2 flex items-center justify-center gap-2 py-2 px-4 text-xs font-medium text-orange-700 bg-white border border-orange-300 rounded-lg hover:bg-orange-50 transition-colors dark:text-orange-400 dark:bg-gray-800 dark:border-orange-700 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-wait"
                        >
                          <RefreshCw size={14} className={merchSnapshot?.snapshotStatus?.refreshing ? 'animate-spin' : ''} />
                          {t('Refresh XShop Data')}
                        </button>
                     </>
                 ) : activeModule !== 'home' ? (
                     <>
                        <div className="text-[10px] text-gray-500 dark:text-gray-400 mb-1 px-1 flex items-center gap-1">
                            {t('Current Source')}: 
                            <strong className={`flex items-center gap-1 text-blue-600 dark:text-blue-400`}>
                                <Database size={10} />
                                BIGQUERY
                            </strong>
                        </div>
                        {(() => {
                          const cacheAge = getLocalCacheAge();
                          if (cacheAge) {
                            const ageMs = Date.now() - cacheAge;
                            const ageHrs = Math.floor(ageMs / (1000 * 60 * 60));
                            const ageMins = Math.floor((ageMs % (1000 * 60 * 60)) / (1000 * 60));
                            const ageStr = ageHrs > 0 ? `${ageHrs}h ${ageMins}m ago` : `${ageMins}m ago`;
                            return (
                              <div className="text-center py-2 px-3 text-[10px] text-emerald-600 bg-emerald-50 border border-emerald-200 rounded-lg dark:text-emerald-400 dark:bg-emerald-900/30 dark:border-emerald-800">
                                <Clock size={10} className="inline mr-1" />
                                {t('Cached')} · {ageStr}
                              </div>
                            );
                          }
                          return (
                            <div className="text-center py-2 px-3 text-[10px] text-blue-600 bg-blue-50 border border-blue-200 rounded-lg dark:text-blue-400 dark:bg-blue-900/30 dark:border-blue-800">
                              {t('Auto-synced from BigQuery')}
                            </div>
                          );
                        })()}
                        <button
                          onClick={syncAllFromBigQuery}
                          disabled={isSyncingAll}
                          className="w-full mt-2 flex items-center justify-center gap-2 py-2 px-4 text-xs font-medium text-blue-700 bg-white border border-blue-300 rounded-lg hover:bg-blue-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed dark:text-blue-400 dark:bg-gray-800 dark:border-blue-700 dark:hover:bg-gray-700"
                        >
                          <RefreshCw size={14} className={isSyncingAll ? 'animate-spin' : ''} />
                          {isSyncingAll ? t('Syncing...') : t('Sync All Data')}
                        </button>
                     </>
                 ) : (
                     <div className="text-center p-2 bg-white dark:bg-gray-800 rounded border border-gray-200 dark:border-gray-700">
                         <p className="text-[10px] text-gray-400 dark:text-gray-500">{t('Select a specific vertical to manage its data.')}</p>
                     </div>
                 )}
             </div>
           )}
           
           {!isLoadingData && activeModule !== 'home' && activeModule !== 'merchandising' && (
             <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3">
                <p className="text-[10px] text-gray-400 dark:text-gray-500 font-semibold uppercase mb-1">{t('Data Source Info')}</p>
                <div className="flex flex-col">
                    {lastGame ? (
                        <>
                            <div className="flex items-center gap-1 text-blue-600 dark:text-blue-400 mb-0.5">
                                <Calendar size={10} />
                                <span className="text-[10px] font-bold uppercase">{t('Latest Game')}</span>
                            </div>
                            <span className="text-xs font-bold text-gray-800 dark:text-gray-200 truncate">{lastGame.opponent}</span>
                            <span className="text-[10px] text-gray-500 dark:text-gray-400">{lastGame.season} • {lastGame.date}</span>
                            {lastUploadTimes[activeModule === 'gameday' ? 'gameday' : 'ticketing'] && (
                                <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                                    <div className="flex items-center gap-1 text-green-600 dark:text-green-400 mb-0.5">
                                        <Clock size={10} />
                                        <span className="text-[10px] font-bold uppercase">{t('Last Synced')}</span>
                                    </div>
                                    <span className="text-[10px] text-gray-500 dark:text-gray-400">
                                        {new Date(lastUploadTimes[activeModule === 'gameday' ? 'gameday' : 'ticketing']!).toLocaleDateString()} at {new Date(lastUploadTimes[activeModule === 'gameday' ? 'gameday' : 'ticketing']!).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                                    </span>
                                </div>
                            )}
                        </>
                    ) : (
                        <span className="text-[10px] text-gray-400 dark:text-gray-500">{t('No data loaded')}</span>
                    )}
                </div>
             </div>
           )}
        </div>
        )}
      </aside>

      {/* Overlay for mobile sidebar */}
      {isMobileMenuOpen && (
        <div 
            className="fixed inset-0 bg-black/50 z-30 md:hidden backdrop-blur-sm"
            onClick={() => setIsMobileMenuOpen(false)}
        ></div>
      )}

      <main className="flex-1 overflow-x-hidden pt-16 pl-0 md:pl-24 lg:pl-64">
        
        <div className="p-6 max-w-7xl mx-auto min-h-[calc(100vh-64px)]">
          
          {/* --- CONTENT AREA SWITCHER --- */}
          {!isLoadingData && (() => {
            // Live data unavailable: the loaders fell back to Firebase ('cloud') or the bundled CSV ('local').
            const fallbacks = ([['ticketing', 'Ticketing'], ['gameday', 'GameDay'], ['sponsorship', 'Sponsorship']] as const)
              .filter(([key]) => activeModule === 'home' || activeModule === key)
              .filter(([key]) => dataSources[key] === 'cloud' || dataSources[key] === 'local');
            return fallbacks.map(([key, label]) => (
              <div key={key} role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>{activeModule === 'home' ? `${t(label)}: ` : ''}{t('Showing saved data from')} {dataSources[key] === 'cloud' ? 'Firebase' : t('bundled CSV')}; {t('live data unavailable')}</span>
              </div>
            ));
          })()}
          
          {activeModule === 'home' ? (<>
              <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">{t('Performance uses played games only. Games become eligible the following day (Europe/Rome).')}</p>
              {filteredGames.length === 0 && <p className="mb-4 rounded-xl border border-gray-200 p-4 text-sm text-gray-600 dark:border-gray-700 dark:text-gray-300">{t('No games played yet for these filters. Game-based averages and projections are unavailable.')}</p>}
              <RevenueHome 
                modules={MODULES} 
                ticketingRevenue={closedFigures.ticketingRevenue}
                gameDayTicketing={closedFigures.gameDayTicketing}
                gameDayViewTicketing={closedFigures.gameDayViewTicketing}
                gameDayRevenue={closedFigures.gameDayNet} 
                sponsorshipRevenue={sponsorshipStats.pureSponsorship}
                sponsorshipHasData={sponsorshipStats.sponsorCount > 0}
                merchRevenue={merchRevenue}
                merchGameDayRevenue={closedCutoff ? closedFigures.gameDayMerch : gameDayMerchRevenue}
                onNavigate={(id) => { setActiveModule(id); setActiveTab('dashboard'); }}
                onAiClick={(prompt: string) => openAIWithPrompt(prompt)}
                gamesPlayed={paceGames(closedFigures.ticketingGames)}
                executiveRevenue={executiveRevenue}
                onExecutiveContext={setExecutiveAIContext}
                seasonFilter={selectedSeasons[0]}
                onSeasonChange={(s) => changeSelectedSeasons([s])}
                activeFilters={{ 
                    seasons: selectedSeasons, 
                    leagues: selectedLeagues, 
                    opponents: selectedOpponents, 
                    zones: selectedZones 
                }}
                onClearFilters={() => {
                    setSelectedLeagues(getDefaultRevenueLeagues(selectedSeasons[0]));
                    setSelectedOpponents(['All']);
                    setSelectedZones(['All']);
                }}
                yoyStats={yoyComparisonStats}
                corpVerticals={corpVerticals}
                pageClosedTotals={pageClosedTotals}
              />
              <UpcomingGames ticketing={upcomingGames} gameDay={upcomingGameDayData} module="ticketing" />
              </>
          ) : activeModule === 'gameday' ? (
              <div className="pt-6">
                {gameDayTab === 'fb' ? <GameDayFB /> : gameDayTab === 'comparison' ? (
                  <GameDayComparisonView data={gameDayData} ticketingData={data} includeTicketing={gameDayIncludeTicketing} isLoading={isLoadingData} />
                ) : (<>
                {!isLoadingData && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
                        <div className="hidden md:block lg:col-span-2 relative bg-gradient-to-br from-indigo-800 to-slate-900 rounded-xl p-6 text-white shadow-lg overflow-hidden border border-indigo-700">
                            <div className="relative z-10">
                                <h3 className="font-bold text-sm mb-3 flex items-center gap-2 text-indigo-200 uppercase tracking-wide">
                                  <MessageSquare size={16} /> {t('Ask AI Advisor')}
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <button onClick={() => openAIWithPrompt("Which GameDay revenue streams are underperforming? Identify the biggest opportunities to increase spend per head.")} className="text-left bg-white/10 hover:bg-white/20 backdrop-blur px-4 py-3 rounded-lg text-sm transition-all border border-white/10 hover:border-white/30">
                                    {t('Spend per head optimization opportunities')}
                                  </button>
                                  <button onClick={() => openAIWithPrompt("Analyze merchandising revenue by opponent. Which matchups drive the highest merch sales and why?")} className="text-left bg-white/10 hover:bg-white/20 backdrop-blur px-4 py-3 rounded-lg text-sm transition-all border border-white/10 hover:border-white/30">
                                    {t('Merch sales by opponent analysis')}
                                  </button>
                                  <button onClick={() => openAIWithPrompt("Compare F&B revenue across all games. Which games had low F&B performance and what factors might explain it?")} className="text-left bg-white/10 hover:bg-white/20 backdrop-blur px-4 py-3 rounded-lg text-sm transition-all border border-white/10 hover:border-white/30">
                                    {t('F&B performance breakdown')}
                                  </button>
                                  <button onClick={() => openAIWithPrompt("Are we on pace to hit the GameDay budget targets? What's the revenue gap and how can we close it?")} className="text-left bg-white/10 hover:bg-white/20 backdrop-blur px-4 py-3 rounded-lg text-sm transition-all border border-white/10 hover:border-white/30">
                                    {t('GameDay pacing and gap analysis')}
                                  </button>
                                </div>
                            </div>
                            <div className="absolute -bottom-10 -left-10 w-40 h-40 bg-indigo-600/20 rounded-full blur-3xl"></div>
                        </div>

                        <div className="lg:col-span-1 h-full">
                            <PacingWidget 
                                currentRevenue={closedFigures.gameDayForPacing} 
                                gamesPlayed={paceGames(closedFigures.gameDayGames)} 
                                cutoffLabel={cutoffLabel}
                                liveFigure={closedCutoff && filteredGameDayData.length > closedFigures.gameDayGames
                                    ? { revenue: filteredGameDayRevForPacing, games: filteredGameDayData.length, openMonth } : null}
                                seasonTarget={gameDaySeasonPlan.target}
                                totalGamesInSeason={gameDaySeasonPlan.games}
                                projectedRevenue={gameDaySeasonPlan.projectedRevenue}
                                goalUnavailable={gameDaySeasonPlan.goalUnavailable}
                                goalLoading={corpVerticals.status === 'loading'}
                                booksPace={gameDayBooksPace}
                                phaseGoals={closedCutoff && corpVerticals.status === 'ok'
                                    ? <CorpPhaseGoals phases={corpVerticals.data.phases} share={PHASE_GOAL_SHARE.gameday} tone="dark" /> : null}
                            />
                        </div>
                    </div>
                )}
                
                <FilterBar />
                <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">{t('Performance uses played games only. Games become eligible the following day (Europe/Rome).')}</p>
                <UpcomingGames ticketing={upcomingGames} gameDay={upcomingGameDayData} module="gameday" />
                
                <GameDayDashboard data={filteredGameDayData} includeTicketing={gameDayIncludeTicketing}
                    target={gameDayBooksPace ? gameDayBooksPace.inPlayTarget : gameDaySeasonPlan.goalUnavailable || !(gameDaySeasonPlan.target > 0) ? null : gameDaySeasonPlan.target}
                    targetInPlay={!!gameDayBooksPace} />
                </>)}
              </div>
          ) : activeModule === 'ticketing' ? (
            <>
                {/* EXISTING TICKETING LOGIC */}
                {activeTab === 'dashboard' && (
                    <div className="pt-6">
                    {/* DIRECTOR'S NOTE */}
                    {!isLoadingData && (
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
                            <div className="hidden md:block lg:col-span-2 relative bg-gradient-to-br from-red-700 to-slate-900 rounded-xl p-6 text-white shadow-lg overflow-hidden border border-red-900">
                                <div className="relative z-10">
                                    <h3 className="font-bold text-sm mb-3 flex items-center gap-2 text-red-200 uppercase tracking-wide">
                                      <MessageSquare size={16} /> {t('Ask AI Advisor')}
                                    </h3>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <button onClick={() => openAIWithPrompt("Which zones have occupancy below 70%? What pricing or promo strategy should we use to fill them?")} className="text-left bg-white/10 hover:bg-white/20 backdrop-blur px-4 py-3 rounded-lg text-sm transition-all border border-white/10 hover:border-white/30">
                                        {t('Low occupancy zones strategy')}
                                      </button>
                                      <button onClick={() => openAIWithPrompt("Analyze our giveaway and protocol tickets. What's the opportunity cost and are we over-comping any zones?")} className="text-left bg-white/10 hover:bg-white/20 backdrop-blur px-4 py-3 rounded-lg text-sm transition-all border border-white/10 hover:border-white/30">
                                        {t('Giveaway opportunity cost analysis')}
                                      </button>
                                      <button onClick={() => openAIWithPrompt("Which premium zones (Parterre, Courtside) have yield upside? Should we raise prices for high-demand games?")} className="text-left bg-white/10 hover:bg-white/20 backdrop-blur px-4 py-3 rounded-lg text-sm transition-all border border-white/10 hover:border-white/30">
                                        {t('Premium zone yield opportunities')}
                                      </button>
                                      <button onClick={() => openAIWithPrompt(`Are we on pace to hit the €${ticketingSeasonPlan.target.toLocaleString('en-GB')} ticketing target across ${ticketingSeasonPlan.games} games for the selected seasons and competitions? Break down the gap by zone and sell type.`)} className="text-left bg-white/10 hover:bg-white/20 backdrop-blur px-4 py-3 rounded-lg text-sm transition-all border border-white/10 hover:border-white/30">
                                        {t('Ticketing pacing by zone')}
                                      </button>
                                    </div>
                                </div>
                                <div className="absolute -bottom-10 -left-10 w-40 h-40 bg-red-600/20 rounded-full blur-3xl"></div>
                            </div>

                            <div className="lg:col-span-1 h-full">
                                {/* PACING WIDGET */}
                                <PacingWidget 
                                    currentRevenue={closedFigures.ticketingViewRevenue} 
                                    gamesPlayed={paceGames(closedFigures.ticketingViewGames)} 
                                    cutoffLabel={cutoffLabel}
                                    liveFigure={closedCutoff && viewData.length > closedFigures.ticketingViewGames
                                        ? { revenue: stats.totalRevenue, games: viewData.length, openMonth } : null}
                                    seasonTarget={ticketingSeasonPlan.target}
                                    totalGamesInSeason={ticketingSeasonPlan.games}
                                    goalUnavailable={ticketingSeasonPlan.goalUnavailable}
                                    goalLoading={corpVerticals.status === 'loading'}
                                    booksPace={ticketingBooksPace}
                                    goalAppliesToTotalView={ticketingGoalTotalViewOnly}
                                    phaseGoals={closedCutoff && corpVerticals.status === 'ok'
                                        ? <CorpPhaseGoals phases={corpVerticals.data.phases} share={PHASE_GOAL_SHARE.ticketing} tone="dark" /> : null}
                                />
                            </div>
                        </div>
                    )}

                    {/* Filter Bar */}
                    <FilterBar />
                    <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">{t('Performance uses played games only. Games become eligible the following day (Europe/Rome).')}</p>
                    {matchingGames.some(g => g.occupied === null) && (
                      <p role="status" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                        {capacityLoading ? t('Loading seat capacity…') : capacityFailed || matchingGames.some(g => g.capacityMissing)
                          ? t('Seat capacity unavailable. Attendance still includes all tickets.')
                          : t('Occupancy excludes games without seat records:') + ' ' + matchingGames.filter(g => g.occupied === null).map(g => `${g.opponent} (${g.date})`).join(', ')}
                      </p>
                    )}
                    <UpcomingGames ticketing={upcomingGames} module="ticketing" viewMode={viewMode} />
                    
                    {isLoadingData && data.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-96">
                            <Loader2 size={40} className="text-red-600 animate-spin mb-4" />
                            <p className="text-gray-500 dark:text-gray-400 font-medium">{t('Loading sales data...')}</p>
                        </div>
                    ) : viewData.length === 0 ? (
                        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400">
                          {t('No games played yet for these filters. Open an upcoming game above to inspect sales progress.')}
                          {upcomingGames.length > 0 && <SeatMap season={selectedSeasons[0]} games={matchingGames} crmData={crmData} useNextGame={false} />}
                        </div>
                    ) : (
                        <div className="animate-fade-in space-y-6">
                        
                        <StatsCards 
                            stats={stats} 
                            data={viewData} 
                            fullDataset={playedTicketingData} 
                            filters={{ season: selectedSeasons, league: selectedLeagues, zone: selectedZones, opponent: selectedOpponents, tier: selectedTiers }} 
                            kpiConfig={{ ...kpiConfig, giveawayTarget: viewMode === 'gameday' ? 15 : 10 }}
                            viewMode={viewMode}
                        />

                        <div className="mb-8">
                            <div className="flex justify-between items-end mb-4">
                                <h2 className="text-xl font-bold text-gray-800 dark:text-white">{t('Venue Intelligence')}</h2>
                            </div>
                            
                            <SeatMap
                                season={selectedSeasons[0]}
                                games={matchingGames}
                                crmData={crmData}
                                useNextGame={selectedSeasons.length === 1 &&
                                    [selectedLeagues, selectedOpponents, selectedTiers, selectedDays]
                                        .every(filter => filter.includes('All'))}
                            />

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 my-6">
                                <div className="h-96 min-w-0">
                                    <DistressedZones
                                        data={viewData}
                                        fullDataset={playedTicketingData}
                                        currentSeasons={selectedSeasons}
                                    />
                                </div>
                                <CompKillerWidget data={viewData} />
                            </div>

                            {/* Full Width Zone Table */}
                            <div className="h-[600px] w-full">
                                {selectedZones.includes('All') ? (
                                    <ZoneTable data={viewData} onZoneClick={handleZoneClick} />
                                ) : (
                                    (() => {
                                        const totalSeasonRev = viewData.reduce((s, g) => s + g.totalRevenue, 0);
                                        const sortedGames = [...viewData].sort((a, b) => {
                                            const [da, ma, ya] = a.date.split('/').map(Number);
                                            const [db, mb, yb] = b.date.split('/').map(Number);
                                            return new Date(yb < 100 ? 2000 + yb : yb, mb - 1, db).getTime() - new Date(ya < 100 ? 2000 + ya : ya, ma - 1, da).getTime();
                                        });
                                        return (
                                        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden h-full flex flex-col">
                                            <div className="p-4 border-b border-gray-100 font-semibold text-gray-700 flex justify-between items-center bg-gray-50 flex-shrink-0">
                                                <div className="flex items-center gap-2">
                                                    <span>{t('Detailed Games Log')} ({selectedZones.join(', ')})</span>
                                                    <button onClick={() => setSelectedZones(['All'])} className="text-xs text-red-600 hover:underline ml-2 bg-white px-2 py-1 rounded border border-red-200">{t('Reset View')}</button>
                                                </div>
                                                <span className="text-xs bg-white border border-gray-200 px-2 py-1 rounded text-gray-500">{viewData.length} {t('Matches')}</span>
                                            </div>
                                            <div className="overflow-auto flex-1">
                                                <table className="w-full text-xs">
                                                    <thead className="bg-gray-50 sticky top-0 z-10">
                                                        <tr className="text-[10px] text-gray-500 uppercase tracking-wider">
                                                            <th className="text-left py-2.5 px-3 font-semibold">{t('Match')}</th>
                                                            <th className="text-right py-2.5 px-2 font-semibold">{t('Sold/Cap')}</th>
                                                            <th className="text-right py-2.5 px-2 font-semibold">{t('Fill %')}</th>
                                                            <th className="text-right py-2.5 px-2 font-semibold">{t('Revenue')}</th>
                                                            <th className="text-right py-2.5 px-2 font-semibold">{t('Rev %')}</th>
                                                            <th className="text-right py-2.5 px-2 font-semibold">{t('Yield')}</th>
                                                            <th className="text-right py-2.5 px-3 font-semibold">{t('RevPAS')}</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-gray-50">
                                                        {sortedGames.map((game) => {
                                                            const fillRate = occupancyPercent([game]);
                                                            const yieldVal = game.attendance > 0 ? game.totalRevenue / game.attendance : 0;
                                                            const revPas = game.capacity > 0 ? game.totalRevenue / game.capacity : 0;
                                                            const revShare = totalSeasonRev > 0 ? (game.totalRevenue / totalSeasonRev) * 100 : 0;
                                                            return (
                                                                <tr key={game.id} className="hover:bg-gray-50 transition-colors">
                                                                    <td className="py-2.5 px-3">
                                                                        <p className="font-bold text-gray-900">{game.opponent}</p>
                                                                        <p className="text-[10px] text-gray-400">{game.date}</p>
                                                                    </td>
                                                                    <td className="text-right py-2.5 px-2 font-medium text-gray-700">
                                                                        {game.occupied === null ? '—' : (game.occupied ?? game.attendance).toLocaleString('it-IT')}<span className="text-gray-400">/{game.capacity.toLocaleString('it-IT')}</span>
                                                                    </td>
                                                                    <td className="text-right py-2.5 px-2">
                                                                        <span className={`font-bold ${fillRate >= 85 ? 'text-green-600' : fillRate >= 65 ? 'text-amber-600' : 'text-red-600'}`}>
                                                                            {game.occupied === null ? '—' : `${fillRate.toFixed(1)}%`}
                                                                        </span>
                                                                    </td>
                                                                    <td className="text-right py-2.5 px-2 font-bold text-gray-900">
                                                                        €{(game.totalRevenue / 1000).toFixed(1)}k
                                                                    </td>
                                                                    <td className="text-right py-2.5 px-2 text-gray-500">
                                                                        {revShare.toFixed(1)}%
                                                                    </td>
                                                                    <td className="text-right py-2.5 px-2 font-medium text-gray-700">
                                                                        €{yieldVal.toFixed(2)}
                                                                    </td>
                                                                    <td className="text-right py-2.5 px-3 font-medium text-gray-700">
                                                                        €{revPas.toFixed(2)}
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                    <tfoot className="bg-gray-50 border-t-2 border-gray-200 sticky bottom-0">
                                                        {(() => {
                                                            const totAtt = viewData.reduce((s, g) => s + g.attendance, 0);
                                                            const totCap = viewData.reduce((s, g) => s + g.capacity, 0);
                                                            const totFill = occupancyPercent(viewData);
                                                            const totOccupied = viewData.reduce((s,g) => s + (g.occupied === null ? 0 : g.occupied ?? g.attendance), 0);
                                                            const totYield = totAtt > 0 ? totalSeasonRev / totAtt : 0;
                                                            const totRevPas = totCap > 0 ? totalSeasonRev / totCap : 0;
                                                            return (
                                                                <tr className="text-[11px] font-bold text-gray-800">
                                                                    <td className="py-2.5 px-3 uppercase tracking-wider">{t('Total / Avg')}</td>
                                                                    <td className="text-right py-2.5 px-2">{viewData.some(g=>g.occupied !== null) ? totOccupied.toLocaleString('it-IT') : '—'}<span className="text-gray-400 font-normal">/{totCap.toLocaleString('it-IT')}</span></td>
                                                                    <td className="text-right py-2.5 px-2">{viewData.some(g => g.occupied !== null) ? `${totFill.toFixed(1)}%` : '—'}</td>
                                                                    <td className="text-right py-2.5 px-2">€{(totalSeasonRev / 1000).toFixed(1)}k</td>
                                                                    <td className="text-right py-2.5 px-2">100%</td>
                                                                    <td className="text-right py-2.5 px-2">€{totYield.toFixed(2)}</td>
                                                                    <td className="text-right py-2.5 px-3">€{totRevPas.toFixed(2)}</td>
                                                                </tr>
                                                            );
                                                        })()}
                                                    </tfoot>
                                                </table>
                                            </div>
                                        </div>
                                        );
                                    })()
                                )}
                            </div>
                        </div>
                        
                        {discountTypeData.length > 0 && (
                        <div className="mb-8">
                            <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-100 dark:border-gray-800 p-6">
                                <h2 className="text-xl font-bold text-gray-800 dark:text-white mb-4">{t('Ticket Pricing Breakdown')}</h2>
                                {(() => {
                                    const COLOR_MAP: Record<string, string> = { 'Full Price': '#10b981', 'Discounted': '#f97316', 'Giveaways': '#8b5cf6' };
                                    const totalTickets = discountTypeData.reduce((s, d) => s + d.count, 0);
                                    const pieData = discountTypeData.map((d) => ({
                                        ...d,
                                        pct: totalTickets > 0 ? (d.count / totalTickets * 100) : 0,
                                        fill: COLOR_MAP[d.name] || '#6366f1'
                                    }));
                                    return (
                                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                                            <div>
                                                <h3 className="text-sm font-semibold text-gray-600 mb-3 uppercase tracking-wider">{t('Tickets by Type')}</h3>
                                                <ResponsiveContainer width="100%" height={300}>
                                                    <RechartsPie>
                                                        <Pie
                                                            data={pieData}
                                                            cx="50%"
                                                            cy="50%"
                                                            innerRadius={50}
                                                            outerRadius={100}
                                                            paddingAngle={2}
                                                            dataKey="count"
                                                            nameKey="name"
                                                            label={({ name, percent }: any) => `${name} (${(percent * 100).toFixed(1)}%)`}
                                                        >
                                                            {pieData.map((entry: any, idx: number) => (
                                                                <Cell key={`cell-${idx}`} fill={entry.fill} />
                                                            ))}
                                                        </Pie>
                                                        <Tooltip formatter={(value: number) => [`${value.toLocaleString('it-IT')} ${t('tickets')}`, t('Count')]} />
                                                    </RechartsPie>
                                                </ResponsiveContainer>
                                                <div className="mt-3 text-center text-xs text-gray-500">{totalTickets.toLocaleString('it-IT')} {t('total tickets')}</div>
                                            </div>
                                            <div>
                                                <h3 className="text-sm font-semibold text-gray-600 mb-3 uppercase tracking-wider">{t('Discount Breakdown')}</h3>
                                                {discountDetailData.length > 0 ? (() => {
                                                    const DETAIL_COLORS = ['#f97316', '#ef4444', '#3b82f6', '#8b5cf6', '#ec4899', '#06b6d4', '#f59e0b', '#14b8a6'];
                                                    const totalDisc = discountDetailData.reduce((s, d) => s + d.count, 0);
                                                    return (
                                                        <>
                                                        <ResponsiveContainer width="100%" height={300}>
                                                            <BarChart data={discountDetailData} layout="vertical" margin={{ left: 10, right: 60, top: 5, bottom: 5 }}>
                                                                <XAxis type="number" style={{ fontSize: '10px' }} />
                                                                <YAxis type="category" dataKey="name" width={100} style={{ fontSize: '10px' }} tick={{ fontSize: 10 }} />
                                                                <Tooltip content={({ active, payload }: any) => {
                                                                    if (!active || !payload?.[0]) return null;
                                                                    const d = payload[0].payload;
                                                                    const avg = d.count > 0 ? d.revenue / d.count : 0;
                                                                    return (
                                                                        <div className="bg-white border border-gray-200 rounded-lg shadow-sm p-2.5 text-xs">
                                                                            <div className="font-semibold text-gray-800 mb-1">{d.name}</div>
                                                                            <div className="text-gray-600">{d.count.toLocaleString('it-IT')} tickets</div>
                                                                            <div className="text-gray-600">€{d.revenue.toLocaleString('it-IT', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} revenue</div>
                                                                            <div className="font-semibold text-gray-800 mt-1">Avg: €{avg.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/ticket</div>
                                                                        </div>
                                                                    );
                                                                }} />
                                                                <Bar dataKey="count" radius={[0, 4, 4, 0]}
                                                                    label={({ x, y, width, height, index }: any) => {
                                                                        const d = discountDetailData[index];
                                                                        if (!d || d.count === 0) return <text />;
                                                                        const avg = d.revenue / d.count;
                                                                        return <text x={x + width + 4} y={y + height / 2} dy={4} fontSize={9} fill="#6b7280">€{avg.toFixed(1)}</text>;
                                                                    }}
                                                                >
                                                                    {discountDetailData.map((_, idx) => (
                                                                        <Cell key={idx} fill={DETAIL_COLORS[idx % DETAIL_COLORS.length]} />
                                                                    ))}
                                                                </Bar>
                                                            </BarChart>
                                                        </ResponsiveContainer>
                                                        <div className="mt-3 text-center text-xs text-gray-500">{totalDisc.toLocaleString('it-IT')} {t('discounted tickets')}</div>
                                                        </>
                                                    );
                                                })() : (
                                                    <div className="flex items-center justify-center h-[300px] text-gray-400 text-sm">{t('No discounted tickets found')}</div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                        </div>
                        )}

                        <div className="mb-8 relative z-0">
                            <h2 className="text-xl font-bold text-gray-800 dark:text-white mb-4">
                            {t('Trend & Performance Analysis')}
                            </h2>
                            <DashboardChart 
                                data={viewData} 
                                efficiencyData={efficiencyData}
                                onFilterChange={handleChartFilterChange}
                                viewMode={viewMode}
                            />
                        </div>
                        </div>
                    )}
                    </div>
                )}

                {activeTab === 'comparison' && (
                    <div className="pt-6">
                        <ComparisonView fullData={data} scheduleData={gameDayData} options={{ seasons: allSeasons, leagues: allLeagues, opponents: allOpponents, tiers: allTiers, zones: allZones }} viewMode={viewMode} />
                    </div>
                )}

                {activeTab === 'simulator' && (
                    <div className="pt-6">
                        <Simulator data={totalViewData} />
                    </div>
                )}

            </>
          ) : activeModule === 'sponsorship' ? (
              <div className="pt-6">
                <SponsorshipDashboard 
                  data={sponsorData}
                  onUploadCsv={async (content: string) => {
                    const newData = processSponsorData(content);
                    setSponsorData(newData);
                    if (isFirebaseConfigured) {
                      await saveCsvToFirebase('sponsor', content);
                      setSponsorDataSource('cloud');
                      setSponsorLastUpdated(new Date().toLocaleString());
                    }
                  }}
                  dataSource={sponsorDataSource}
                  lastUpdated={sponsorLastUpdated}
                />
              </div>
          ) : activeModule === 'merchandising' ? (
              <MerchandisingView onSnapshotChange={handleMerchSnapshot} />
          ) : activeModule === 'venue_ops' ? (
              <VenueOpsDashboard />
          ) : activeModule === 'bops' ? (
              <BOpsDashboard />
          ) : activeModule === 'sg' ? (
              <VareseBasketballDashboard />
          ) : (
              <PlaceholderView 
                moduleName={MODULES.find(m => m.id === activeModule)?.label || 'Module'} 
                icon={MODULES.find(m => m.id === activeModule)?.icon || Construction}
              />
          )}
        </div>
      </main>

      {showAIAdvisor && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 animate-fade-in" onClick={() => setShowAIAdvisor(false)}>
          <div 
            className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-indigo-600 to-purple-600 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center">
                  <MessageSquare size={20} className="text-white" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">{t('AI Strategy Advisor')}</h2>
                  <p className="text-xs text-white/70">{t('Powered by comprehensive business intelligence')}</p>
                </div>
              </div>
              <button 
                onClick={() => setShowAIAdvisor(false)}
                className="w-8 h-8 bg-white/20 rounded-full flex items-center justify-center hover:bg-white/30 transition-colors"
              >
                <X size={18} className="text-white" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              <ChatInterface 
                contextData={aiContext} 
                initialPrompt={aiInitialPrompt}
                onPromptConsumed={() => setAiInitialPrompt(undefined)}
                userEmail={userEmail || undefined}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
