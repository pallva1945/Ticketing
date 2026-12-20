import React, { useState, useMemo } from 'react';
import { GameData, SalesChannel, TicketZone } from '../types';
import { getFixedCapacityForSeason } from '../constants';
import { Calculator, TrendingUp, TrendingDown, RefreshCcw, Plus, Trash2, Sun, Snowflake, ArrowRight } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

// Total capacities for 25-26 season (used as baseline)
const TOTAL_CAPACITIES: Record<string, number> = {
  [TicketZone.PAR_O]: 373,
  [TicketZone.PAR_EX]: 75,
  [TicketZone.PAR_E]: 200,
  [TicketZone.TRIB_G]: 2209,
  [TicketZone.TRIB_S]: 367,
  [TicketZone.GALL_G]: 389,
  [TicketZone.GALL_S]: 669,
  [TicketZone.CURVA]: 458,
  [TicketZone.COURTSIDE]: 44,
  [TicketZone.OSPITI]: 233,
  [TicketZone.SKYBOX]: 60
};

interface SimulatorProps {
  data: GameData[];
}

type StrategyMode = 'SUMMER' | 'IN_SEASON';

interface Decision {
  id: string;
  zone: string;
  priceAdj: number;
  demandAdj: number;
}

export const Simulator: React.FC<SimulatorProps> = ({ data }) => {
  const { t } = useLanguage();
  const [mode, setMode] = useState<StrategyMode>('IN_SEASON');
  const [decisions, setDecisions] = useState<Decision[]>([]);
  
  // Current Input State
  const [selectedZone, setSelectedZone] = useState<string>('Curva');
  const [priceAdjustment, setPriceAdjustment] = useState<number>(0);
  const [demandElasticity, setDemandElasticity] = useState<number>(0);

  const zones = useMemo(() => {
      const z = new Set<string>();
      data.forEach(g => g.salesBreakdown.forEach(s => z.add(s.zone)));
      return Array.from(z).sort();
  }, [data]);

  // Helper to filter data based on mode
  const getRelevantData = (games: GameData[]) => {
      return games.map(g => {
          let relevantSales = g.salesBreakdown;
          if (mode === 'SUMMER') {
              // Summer: Full view - all channels (Total capacity planning)
              // Include everything: ABB, TIX, MP, VB, FREE, PROTOCOL, CORP
          } else {
              // Game Day: Tix, MP, VB, Giveaway (Exclude ABB, Corp, Protocol)
              relevantSales = relevantSales.filter(s => 
                  [SalesChannel.TIX, SalesChannel.MP, SalesChannel.VB, SalesChannel.GIVEAWAY].includes(s.channel)
              );
          }
          return { ...g, salesBreakdown: relevantSales };
      });
  };

  const processedData = useMemo(() => getRelevantData(data), [data, mode]);
  const capacities = useMemo(() => {
    if (!data.length) return TOTAL_CAPACITIES;
    const totals: Record<string, number> = {};
    data.forEach(game => Object.entries(game.zoneCapacities).forEach(([zone, capacity]) => {
      totals[zone] = (totals[zone] || 0) + capacity;
    }));
    return Object.fromEntries(Object.entries(totals).map(([zone, total]) => [zone, total / data.length]));
  }, [data]);
  const availableCapacities = useMemo(() => {
    if (!data.length) return Object.fromEntries(Object.entries(capacities).map(([zone, total]) =>
      [zone, Math.max(0, total - getFixedCapacityForSeason('25-26', zone, total))]));
    const totals: Record<string, number> = {};
    data.forEach(game => Object.entries(game.zoneCapacities).forEach(([zone, capacity]) => {
      totals[zone] = (totals[zone] || 0) + Math.max(0, capacity - getFixedCapacityForSeason(game.season, zone, capacity));
    }));
    return Object.fromEntries(Object.entries(totals).map(([zone, total]) => [zone, total / data.length]));
  }, [data, capacities]);

  // Calculate Baseline for ALL zones (to show total impact)
  const baselineStats = useMemo(() => {
      const stats: Record<string, { totalRev: number, totalSold: number }> = {};
      
      // Initialize all zones from capacity constants
      Object.keys(capacities).forEach(zone => {
          stats[zone] = { totalRev: 0, totalSold: 0 };
      });

      processedData.forEach(g => {
          g.salesBreakdown.forEach(s => {
              if (!stats[s.zone]) stats[s.zone] = { totalRev: 0, totalSold: 0 };
              stats[s.zone].totalRev += s.revenue;
              stats[s.zone].totalSold += s.quantity;
          });
      });

      const gameCount = data.length || 1;
      
      // Use correct capacity based on mode
      const modeCapacities = mode === 'SUMMER' ? capacities : availableCapacities;

      const zoneBaselines: Record<string, { avgPrice: number, avgVol: number, avgRev: number, totalCapacity: number }> = {};
      
      Object.entries(stats).forEach(([z, val]) => {
          const avgVol = val.totalSold / gameCount;
          const avgRev = val.totalRev / gameCount;
          const avgPrice = val.totalSold > 0 ? val.totalRev / val.totalSold : 0;
          // Use the mode-appropriate capacity
          zoneBaselines[z] = { avgPrice, avgVol, avgRev, totalCapacity: modeCapacities[z] || 0 };
      });

      return zoneBaselines;
  }, [processedData, data, mode, capacities, availableCapacities]);

  const addDecision = () => {
      const newDecision: Decision = {
          id: Math.random().toString(36).substr(2, 9),
          zone: selectedZone,
          priceAdj: priceAdjustment,
          demandAdj: demandElasticity
      };
      setDecisions([...decisions, newDecision]);
      // Reset inputs slightly but keep zone for rapid entry if needed
      setPriceAdjustment(0);
      setDemandElasticity(0);
  };

  const removeDecision = (id: string) => {
      setDecisions(decisions.filter(d => d.id !== id));
  };

  // Calculate Cumulative Impact with Constraints
  const simulationResults = useMemo(() => {
      let totalBaselineRev = 0;
      let totalNewRev = 0;
      
      const zoneModifications: Record<string, { priceDelta: number, volDeltaPercent: number }> = {};
      
      decisions.forEach(d => {
          if (!zoneModifications[d.zone]) zoneModifications[d.zone] = { priceDelta: 0, volDeltaPercent: 0 };
          zoneModifications[d.zone].priceDelta += d.priceAdj;
          zoneModifications[d.zone].volDeltaPercent += d.demandAdj;
      });

      Object.keys(baselineStats).forEach(z => {
          const base = baselineStats[z];
          totalBaselineRev += base.avgRev;

          const mod = zoneModifications[z];
          if (mod) {
              const newPrice = Math.max(0, base.avgPrice + mod.priceDelta);
              
              // Capacity is already mode-appropriate (Total for Summer, GameDay for In-Season)
              const availableCapacity = base.totalCapacity;

              const calculatedVol = Math.max(0, base.avgVol * (1 + mod.volDeltaPercent / 100));
              
              // Apply Cap
              const finalVol = Math.min(calculatedVol, availableCapacity);

              totalNewRev += (newPrice * finalVol);
          } else {
              totalNewRev += base.avgRev;
          }
      });

      return {
          baselineRev: totalBaselineRev,
          newRev: totalNewRev,
          netImpact: totalNewRev - totalBaselineRev
      };
  }, [baselineStats, decisions, mode]);

  // Preview Calculation for Input Form (Duplicates logic for single zone preview)
  const currentZoneBaseline = baselineStats[selectedZone] || { avgPrice: 0, avgVol: 0, avgRev: 0, totalCapacity: 0 };
  
  const previewNewPrice = Math.max(0, currentZoneBaseline.avgPrice + priceAdjustment);
  
  // Capacity is already mode-appropriate
  const previewAvailableCap = currentZoneBaseline.totalCapacity;

  const previewCalculatedVol = Math.max(0, currentZoneBaseline.avgVol * (1 + demandElasticity / 100));
  const previewFinalVol = Math.min(previewCalculatedVol, previewAvailableCap);
  
  const previewImpact = (previewNewPrice * previewFinalVol) - currentZoneBaseline.avgRev;
  const isCapped = previewCalculatedVol > previewAvailableCap;
  const seatsLost = demandElasticity < 0 ? Math.round(currentZoneBaseline.avgVol - previewFinalVol) : 0;
  const seatsCapped = isCapped ? Math.round(previewCalculatedVol - previewAvailableCap) : 0;
  
  // Calculate percentage of bar to be "capped" (red)
  // const capOverflowWidth = isCapped ? Math.min(((previewCalculatedVol - previewAvailableCap) / previewAvailableCap) * 100, 100) : 0; // Removed unused variable

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-fade-in pb-12">
        {/* Header & Mode Switch */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-3">
                <div className="p-3 bg-indigo-100 dark:bg-indigo-900/30 rounded-xl text-indigo-700 shadow-sm">
                    <Calculator size={28} />
                </div>
                <div>
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{t('Strategy Simulator')}</h2>
                    <p className="text-gray-500 dark:text-gray-400 text-sm">{t('Build a comprehensive pricing strategy.')}</p>
                </div>
            </div>
            
            <div className="bg-gray-100 dark:bg-gray-800 p-1 rounded-xl flex gap-1 border border-gray-200 dark:border-gray-700">
                <button 
                    onClick={() => { setMode('SUMMER'); setDecisions([]); }}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all ${
                        mode === 'SUMMER' 
                        ? 'bg-white dark:bg-gray-900 text-orange-600 shadow-sm border border-gray-100 dark:border-gray-800' 
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                >
                    <Sun size={16} />
                    {t('Summer (Season Tix)')}
                </button>
                <button 
                    onClick={() => { setMode('IN_SEASON'); setDecisions([]); }}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all ${
                        mode === 'IN_SEASON' 
                        ? 'bg-white dark:bg-gray-900 text-blue-600 shadow-sm border border-gray-100 dark:border-gray-800' 
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                >
                    <Snowflake size={16} />
                    {t('In-Season (Game Day)')}
                </button>
            </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            
            {/* LEFT COLUMN: Input Form */}
            <div className="lg:col-span-4 space-y-6">
                <div className="bg-white dark:bg-gray-900 p-6 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-1 bg-indigo-500"></div>
                    <h3 className="font-bold text-gray-800 dark:text-white mb-6 flex items-center gap-2">
                        <Plus size={18} className="text-indigo-500" />
                        {t('New Decision')}
                    </h3>

                    <div className="space-y-5">
                        <div>
                            <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">{t('Zone')}</label>
                            <select 
                                value={selectedZone}
                                onChange={(e) => setSelectedZone(e.target.value)}
                                className="w-full border border-gray-300 dark:border-gray-700 rounded-xl p-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-gray-50 dark:bg-gray-800 dark:text-white font-medium"
                            >
                                {zones.map(z => <option key={z} value={z}>{z}</option>)}
                            </select>
                        </div>

                        <div>
                            <div className="flex justify-between mb-2">
                                <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{t('Price Adj. (€)')}</label>
                                <span className={`text-xs font-bold px-2 py-0.5 rounded ${priceAdjustment > 0 ? 'bg-green-100 dark:bg-green-900/30 text-green-700' : (priceAdjustment < 0 ? 'bg-red-100 dark:bg-red-900/30 text-red-700' : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400')}`}>
                                    {priceAdjustment > 0 ? '+' : ''}{priceAdjustment}€
                                </span>
                            </div>
                            <input 
                                type="range" min="-20" max="20" step="1" 
                                value={priceAdjustment}
                                onChange={(e) => setPriceAdjustment(parseFloat(e.target.value))}
                                className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                            />
                        </div>

                        <div>
                            <div className="flex justify-between mb-2">
                                <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{t('Demand Impact (%)')}</label>
                                <span className={`text-xs font-bold px-2 py-0.5 rounded ${demandElasticity > 0 ? 'bg-green-100 dark:bg-green-900/30 text-green-700' : (demandElasticity < 0 ? 'bg-red-100 dark:bg-red-900/30 text-red-700' : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400')}`}>
                                    {demandElasticity > 0 ? '+' : ''}{demandElasticity}%
                                </span>
                            </div>
                            <input 
                                type="range" min="-50" max="200" step="5" 
                                value={demandElasticity}
                                onChange={(e) => setDemandElasticity(parseFloat(e.target.value))}
                                className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer accent-blue-600"
                            />
                        </div>

                        <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-xl border border-dashed border-gray-300 dark:border-gray-700 relative overflow-hidden">
                            <div className="flex justify-between items-center text-sm mb-1 relative z-10">
                                <span className="text-gray-500 dark:text-gray-400">{t('Current Yield')}:</span>
                                <span className="font-mono text-gray-700 dark:text-gray-200">€{currentZoneBaseline.avgPrice.toFixed(1)}</span>
                            </div>
                            <div className="flex justify-between items-center text-sm font-bold relative z-10">
                                <span className="text-gray-800 dark:text-gray-200">{t('Proj. Impact')}:</span>
                                <span className={`${previewImpact >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                    {previewImpact > 0 ? '+' : ''}€{Math.round(previewImpact).toLocaleString()}
                                </span>
                            </div>
                            
                            {isCapped && (
                                <div className="mt-2 text-[10px] text-white bg-amber-500 px-2 py-1 rounded font-bold text-center border border-amber-600 relative z-10">
                                    {t('CAPPED AT CAPACITY')}: +{seatsCapped} {t('OVERFLOW')}
                                </div>
                            )}
                            
                            {seatsLost > 0 && !isCapped && (
                                <div className="mt-2 text-[10px] text-white bg-red-500 px-2 py-1 rounded font-bold text-center border border-red-600 relative z-10 animate-pulse">
                                    {t('DEMAND DROP')}: {seatsLost} {t('SEATS LOST')}
                                </div>
                            )}

                            {/* Visual Bar for Capacity */}
                            <div className="mt-3 h-2 bg-gray-200 rounded-full overflow-hidden flex relative">
                                <div className="h-full bg-indigo-500" style={{ width: `${Math.min((previewFinalVol / previewAvailableCap) * 100, 100)}%` }}></div>
                                {isCapped && (
                                    <div 
                                      className="h-full bg-[repeating-linear-gradient(45deg,red,red_5px,white_5px,white_10px)] opacity-70"
                                      style={{ width: '100%' }} // Fill remaining space implies overflow
                                    ></div>
                                )}
                                {/* Season Average Marker */}
                                <div 
                                    className="absolute top-0 h-full w-0.5 bg-gray-600"
                                    style={{ left: `${Math.min((currentZoneBaseline.avgVol / previewAvailableCap) * 100, 100)}%` }}
                                    title={`Avg: ${Math.round(currentZoneBaseline.avgVol)}`}
                                ></div>
                            </div>
                            <div className="flex justify-between text-[9px] text-gray-400 mt-1">
                                <span>0</span>
                                <span className="text-gray-600 font-medium">Avg: {Math.round(currentZoneBaseline.avgVol)}</span>
                                <span className="font-bold text-indigo-600">Proj: {Math.round(previewFinalVol)}</span>
                                <span>Cap: {Math.round(previewAvailableCap)}</span>
                            </div>
                        </div>

                        <button 
                            onClick={addDecision}
                            className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-sm transition-all shadow-md active:scale-95 flex items-center justify-center gap-2"
                        >
                            {t('Add to Strategy')} <ArrowRight size={16} />
                        </button>
                    </div>
                </div>
            </div>

            {/* RIGHT COLUMN: Strategy Overview */}
            <div className="lg:col-span-8 space-y-6">
                
                {/* Scoreboard */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-white dark:bg-gray-900 p-5 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm">
                        <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">{t('Baseline Rev (Avg)')}</p>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white">€{Math.round(simulationResults.baselineRev).toLocaleString()}</p>
                    </div>
                    <div className="bg-white dark:bg-gray-900 p-5 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm relative overflow-hidden">
                        <div className={`absolute top-0 right-0 p-4 opacity-10 ${simulationResults.netImpact >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                            {simulationResults.netImpact >= 0 ? <TrendingUp size={48} /> : <TrendingDown size={48} />}
                        </div>
                        <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">{t('Projected Rev (Avg)')}</p>
                        <p className={`text-2xl font-bold ${simulationResults.netImpact >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                            €{Math.round(simulationResults.newRev).toLocaleString()}
                        </p>
                    </div>
                    <div className={`p-5 rounded-xl border shadow-sm flex flex-col justify-center ${simulationResults.netImpact >= 0 ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
                        <p className={`text-xs font-bold uppercase tracking-wider mb-1 ${simulationResults.netImpact >= 0 ? 'text-green-700' : 'text-red-700'}`}>{t('Net Impact / Game')}</p>
                        <div className="flex items-baseline gap-1">
                            <span className={`text-2xl font-extrabold ${simulationResults.netImpact >= 0 ? 'text-green-800' : 'text-red-800'}`}>
                                {simulationResults.netImpact > 0 ? '+' : ''}€{Math.round(simulationResults.netImpact).toLocaleString()}
                            </span>
                        </div>
                        <p className={`text-[10px] font-medium mt-1 ${simulationResults.netImpact >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            {t('Season Est')}: {simulationResults.netImpact > 0 ? '+' : ''}€{Math.round(simulationResults.netImpact * 15).toLocaleString()}
                        </p>
                    </div>
                </div>

                {/* Decision List */}
                <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm min-h-[300px] flex flex-col">
                    <div className="p-5 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center bg-gray-50 dark:bg-gray-800 rounded-t-2xl">
                        <h3 className="font-bold text-gray-800 dark:text-white">{t('Active Decisions')}</h3>
                        <div className="flex items-center gap-2">
                            {decisions.length > 0 && (
                                <button 
                                    onClick={() => setDecisions([])} 
                                    className="flex items-center gap-1 px-2 py-1 text-xs font-bold text-red-600 bg-red-50 dark:bg-red-900/30 border border-red-200 rounded-lg hover:bg-red-100 transition-all"
                                >
                                    <RefreshCcw size={12} /> {t('Reset')}
                                </button>
                            )}
                            <span className="text-xs font-medium px-2 py-1 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded text-gray-500 dark:text-gray-400">
                                {decisions.length} {t('Applied')}
                            </span>
                        </div>
                    </div>
                    
                    <div className="flex-1 p-2">
                        {decisions.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-gray-400 space-y-3 opacity-60 min-h-[200px]">
                                <Calculator size={40} />
                                <p className="text-sm">{t('No decisions added yet.')}</p>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {decisions.map((d) => {
                                    const zoneBase = baselineStats[d.zone];
                                    const seatChange = zoneBase ? Math.round(zoneBase.avgVol * (d.demandAdj / 100)) : 0;
                                    return (
                                    <div key={d.id} className="group flex items-center justify-between p-4 bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-xl hover:shadow-md transition-all hover:border-indigo-100">
                                        <div className="flex items-center gap-4">
                                            <div className="w-10 h-10 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400 font-bold text-xs">
                                                {d.zone.substring(0, 2).toUpperCase()}
                                            </div>
                                            <div>
                                                <p className="font-bold text-gray-900 dark:text-white text-sm">{d.zone}</p>
                                                <div className="flex items-center gap-3 text-xs mt-0.5">
                                                    <span className={`${d.priceAdj > 0 ? 'text-green-600' : 'text-red-600'} font-medium bg-gray-50 dark:bg-gray-800 px-1.5 rounded`}>
                                                        {t('Price')}: {d.priceAdj > 0 ? '+' : ''}{d.priceAdj}€
                                                    </span>
                                                    <span className={`${d.demandAdj > 0 ? 'text-green-600' : 'text-red-600'} font-medium bg-gray-50 dark:bg-gray-800 px-1.5 rounded`}>
                                                        {t('Vol')}: {d.demandAdj > 0 ? '+' : ''}{d.demandAdj}% ({seatChange > 0 ? '+' : ''}{seatChange} {t('seats')})
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                        <button 
                                            onClick={() => removeDecision(d.id)}
                                            className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                        >
                                            <Trash2 size={18} />
                                        </button>
                                    </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                    
                </div>

            </div>
        </div>
    </div>
  );
};