// Archived 2026-12-06: previous Arena remodelation plan. Not shown in the portal. Kept for later phases.
//
// Verbatim copy of the Arena detail-page content (EN/IT) before the page was refocused on
// "The Westminster Wall": hero, KPIs, the 9 Key Upgrades, the revenue uplift table and totals,
// old milestones and the renderings list. The investment block figures were hard-coded in the
// page markup and are kept in ARENA_LEGACY_INVESTMENT. Nothing imports this file.

export const ARENA_LEGACY_HERO_IMAGE = '/arena/renderings/museo_facade.png';

/** Old Financial Overview cards (were hard-coded in the page markup). */
export const ARENA_LEGACY_INVESTMENT = {
  totalInvestment: '€4M',
  publicFundingSought: '€2M',
  publicFundingConfidence: { en: 'High', it: 'Alta' },
  netPrivateInvestment: '€2M',
  revenueTotalsLabel: 'TOTALE',
};

/** Old Projects-hub card for the Arena. */
export const ARENA_LEGACY_HUB_CARD = {
  title: 'Arena Remodelation',
  subtitle: 'Palazzetto dello Sport',
  description: 'Comprehensive renovation of the arena to enhance the fan experience, modernize facilities, and increase revenue potential.',
  status: 'Concept Phase',
  image: '/arena/renderings/museo_facade.png',
};

export const arenaLegacyPlan = (lang: string) => {
  const isEN = lang === 'en';
  return {
    nav: isEN
      ? [['#arena-upgrades', 'Upgrades'], ['#arena-plans', 'Floor Plans'], ['#arena-financials', 'Financials'], ['#arena-milestones', 'Milestones'], ['#arena-renderings', 'Renderings']]
      : [['#arena-upgrades', 'Interventi'], ['#arena-plans', 'Planimetrie'], ['#arena-financials', 'Finanziari'], ['#arena-milestones', 'Fasi'], ['#arena-renderings', 'Rendering']],
    heroTitle: isEN ? 'Remodeling the Heart of Varese Basketball' : 'La Riqualificazione del Cuore del Basket Varesino',
    heroDesc: isEN
      ? 'A comprehensive renovation of the Enerxenia Arena to enhance fan experience, unlock 24/7 commercial potential, and bring the venue up to modern European standards.'
      : "Una riqualificazione completa dell'Enerxenia Arena per migliorare l'esperienza dei tifosi, sbloccare il potenziale commerciale 24/7 e portare la struttura agli standard europei moderni.",
    kpis: isEN
      ? [
          { label: 'New Seats', value: '+1,500', color: 'text-white' },
          { label: 'Commercial Space', value: '1,030 m²', color: 'text-white' },
          { label: 'New Revenue Streams', value: '24/7', color: 'text-blue-400' },
        ]
      : [
          { label: 'Nuovi Posti', value: '+1.500', color: 'text-white' },
          { label: 'Spazi Commerciali', value: '1.030 m²', color: 'text-white' },
          { label: 'Nuovi Flussi di Ricavo', value: '24/7', color: 'text-blue-400' },
        ],
    upgradesTitle: isEN ? 'Key Upgrades' : 'Interventi Principali',
    upgradesDesc: isEN
      ? 'The renovation addresses every aspect of the arena — from hospitality and commercial spaces to acoustics, energy, and seating capacity.'
      : "La ristrutturazione affronta ogni aspetto dell'arena — dall'ospitalità e spazi commerciali all'acustica, energia e capacità di posti.",
    upgrades: isEN ? [
      { icon: '🍽️', title: 'Premium Restaurant', detail: '400 m² · 24/7 Operation', desc: 'Full-service premium dining available year-round, not just on game days.' },
      { icon: '🍸', title: 'Bar with Terrace', detail: '300 m² · 24/7 Operation', desc: 'A modern bar with outdoor terrace space for events and daily service.' },
      { icon: '🏢', title: 'Office Space', detail: '330 m² · 24/7 Access', desc: 'Modern office facilities within the arena complex for club operations and tenants.' },
      { icon: '🛍️', title: '6 New Selling Points', detail: 'Game Day Revenue', desc: 'Six additional retail and food concession points to boost in-arena spending.' },
      { icon: '⭐', title: 'New VIP Area', detail: 'Game Day Premium', desc: 'Redesigned VIP hospitality zone with premium seating and exclusive services.' },
      { icon: '🏛️', title: 'Museum & Presidential Section', detail: 'Exclusive Hospitality', desc: 'A dedicated hospitality area featuring the club museum and an exclusive presidential seating section for top-tier guests.' },
      { icon: '💺', title: 'Seating Expansion', detail: '5,500 → 8,000 Target', desc: 'Current capacity of 5,500 with +500 seats achievable without structural changes. The +1,500 seat expansion brings the overall target to 8,000.' },
      { icon: '🎵', title: 'Concert-Ready Acoustics', detail: 'Multi-Use Venue', desc: 'Professional acoustic treatment enabling concerts, shows, and live events.' },
      { icon: '☀️', title: 'Solar Panels & Energy', detail: 'Sustainability', desc: 'Rooftop solar installation and energy optimization for reduced operating costs.' },
    ] : [
      { icon: '🍽️', title: 'Ristorante Premium', detail: '400 m² · Operativo 24/7', desc: 'Ristorazione premium disponibile tutto l\'anno, non solo nei giorni di gara.' },
      { icon: '🍸', title: 'Bar con Terrazza', detail: '300 m² · Operativo 24/7', desc: 'Bar moderno con terrazza esterna per eventi e servizio giornaliero.' },
      { icon: '🏢', title: 'Uffici', detail: '330 m² · Accesso 24/7', desc: 'Spazi ufficio moderni nel complesso dell\'arena per operazioni del club e locatari.' },
      { icon: '🛍️', title: '6 Nuovi Punti Vendita', detail: 'Ricavi Game Day', desc: 'Sei punti vendita aggiuntivi per incrementare la spesa in arena.' },
      { icon: '⭐', title: 'Nuova Area VIP', detail: 'Premium Game Day', desc: 'Zona ospitalità VIP ridisegnata con posti premium e servizi esclusivi.' },
      { icon: '🏛️', title: 'Museo & Sezione Presidenziale', detail: 'Ospitalità Esclusiva', desc: 'Un\'area ospitalità dedicata con il museo del club e una sezione presidenziale esclusiva per ospiti di primo livello.' },
      { icon: '💺', title: 'Ampliamento Sedute', detail: '5.500 → 8.000 Obiettivo', desc: 'Capacità attuale di 5.500 con +500 posti raggiungibili senza interventi strutturali. L\'espansione di +1.500 posti porta l\'obiettivo complessivo a 8.000.' },
      { icon: '🎵', title: 'Acustica da Concerto', detail: 'Venue Multi-Uso', desc: 'Trattamento acustico professionale per concerti, spettacoli ed eventi dal vivo.' },
      { icon: '☀️', title: 'Pannelli Solari & Energia', detail: 'Sostenibilità', desc: 'Installazione solare sul tetto e ottimizzazione energetica per ridurre i costi operativi.' },
    ],
    plansTitle: isEN ? 'Architectural Plans' : 'Planimetrie Architettoniche',
    plansDesc: isEN
      ? 'Detailed floor plans from the definitive architectural project by Studio Brusa Pasquè. Click to download the full PDF.'
      : 'Planimetrie dettagliate dal progetto architettonico definitivo dello Studio Brusa Pasquè. Clicca per scaricare il PDF completo.',
    plans: isEN ? [
      { title: 'Ground Floor (+0.85)', desc: 'Main entry level, concessions, team facilities, emergency generator.', file: '/arena/floorplans/piano_0_85.pdf' },
      { title: 'First Floor (+3.80)', desc: 'Skyboxes 5–7, Gold tribunes, camera positions, VIP corridors.', file: '/arena/floorplans/piano_3_80.pdf' },
      { title: 'Second Floor (+7.35)', desc: 'Offices (330 m²), distribution areas, stairwells, technical spaces.', file: '/arena/floorplans/piano_7_35.pdf' },
      { title: 'Third Floor (+9.25)', desc: 'Additional offices, skybox level (63 seats), distribution areas.', file: '/arena/floorplans/piano_9_25.pdf' },
      { title: 'Seating Comparison (+9.25)', desc: 'New seating additions, metal risers, parapets, emergency exits.', file: '/arena/floorplans/comp_piano_9_25.pdf' },
      { title: 'North-East Elevation', desc: 'External facade details, metalwork parapets, glazing specifications.', file: '/arena/floorplans/prospetto_nord_est.pdf' },
      { title: 'Visibility Curves', desc: 'Sightline analysis ensuring optimal viewing angles from all sections.', file: '/arena/floorplans/curve_visibilita.pdf' },
    ] : [
      { title: 'Piano Terra (+0,85)', desc: 'Livello d\'ingresso principale, punti vendita, strutture squadra, gruppo elettrogeno.', file: '/arena/floorplans/piano_0_85.pdf' },
      { title: 'Primo Piano (+3,80)', desc: 'Skybox 5–7, tribune Gold, posizioni telecamere, corridoi VIP.', file: '/arena/floorplans/piano_3_80.pdf' },
      { title: 'Secondo Piano (+7,35)', desc: 'Uffici (330 m²), aree di distribuzione, scale, spazi tecnici.', file: '/arena/floorplans/piano_7_35.pdf' },
      { title: 'Terzo Piano (+9,25)', desc: 'Uffici aggiuntivi, livello skybox (63 posti), aree di distribuzione.', file: '/arena/floorplans/piano_9_25.pdf' },
      { title: 'Confronto Sedute (+9,25)', desc: 'Nuove sedute aggiuntive, rialzi metallici, parapetti, uscite di sicurezza.', file: '/arena/floorplans/comp_piano_9_25.pdf' },
      { title: 'Prospetto Nord-Est', desc: 'Dettagli facciata esterna, parapetti in lamiera, specifiche vetrate.', file: '/arena/floorplans/prospetto_nord_est.pdf' },
      { title: 'Curve di Visibilità', desc: 'Analisi delle linee visive per angoli di visione ottimali da tutte le sezioni.', file: '/arena/floorplans/curve_visibilita.pdf' },
    ],
    milestonesTitle: isEN ? 'Project Milestones' : 'Fasi del Progetto',
    milestonesDesc: isEN
      ? 'A phased approach to renovation ensuring minimal disruption to ongoing operations.'
      : 'Un approccio graduale alla ristrutturazione per garantire minime interruzioni alle operazioni in corso.',
    milestones: isEN ? [
      { label: 'Concept & Vision', done: true },
      { label: 'Definitive Architectural Project', done: true },
      { label: 'Stakeholder Alignment', done: true },
      { label: 'Permits & Approvals', done: true },
      { label: 'Phase 1 — Funding', done: true },
      { label: 'Phase 1 — Renovation', done: true },
      { label: 'Phase 2 — Funding', done: false, current: true },
      { label: 'Phase 2 — Renovation', done: false },
      { label: 'Completion & Inauguration', done: false },
    ] : [
      { label: 'Concept & Visione', done: true },
      { label: 'Progetto Architettonico Definitivo', done: true },
      { label: 'Allineamento Stakeholder', done: true },
      { label: 'Permessi & Approvazioni', done: true },
      { label: 'Fase 1 — Finanziamento', done: true },
      { label: 'Fase 1 — Ristrutturazione', done: true },
      { label: 'Fase 2 — Finanziamento', done: false, current: true },
      { label: 'Fase 2 — Ristrutturazione', done: false },
      { label: 'Completamento & Inaugurazione', done: false },
    ],
    financialsTitle: isEN ? 'Financial Overview' : 'Panoramica Finanziaria',
    financialsDesc: isEN
      ? 'Investment structure and projected revenue uplift across three scenarios.'
      : 'Struttura dell\'investimento e proiezioni di aumento dei ricavi in tre scenari.',
    investmentLabel: isEN ? 'Total Investment' : 'Investimento Totale',
    publicFundingLabel: isEN ? 'Public Funding (Sought)' : 'Finanziamento Pubblico (Richiesto)',
    confidenceLabel: isEN ? 'Confidence' : 'Fiducia',
    confidenceValue: isEN ? 'High' : 'Alta',
    netInvestmentLabel: isEN ? 'Net Private Investment' : 'Investimento Privato Netto',
    revenueTableTitle: isEN ? 'Projected Annual Revenue Uplift' : 'Proiezioni Aumento Ricavi Annuali',
    scenarioLabels: isEN ? ['Conservative', 'Realistic', 'Aggressive'] : ['Conservativo', 'Realistico', 'Aggressivo'],
    revenueSourceLabel: isEN ? 'Revenue Source' : 'Fonte di Ricavo',
    revenueRows: isEN ? [
      { source: 'Energy Efficiency', values: ['70.000', '150.000', '200.000'],
        desc: 'Solar panels, heat pumps, and batteries based on current arena consumption.',
        assumptions: ['Current energy production value.', 'Energy production + heating conversion from gas to electric.', 'Energy production + heating conversion + energy sales to Regional Energy Community (CER).'] },
      { source: 'Bar', values: ['15.000', '20.000', '24.000'],
        desc: 'New bar (~70 m²) in the external piazza with outdoor terrace (~80 m²).',
        assumptions: ['Below market rate (€8.3/m²).', 'Market rate (€11/m²).', 'Above market rate (€13.3/m²).'] },
      { source: 'Restaurant', values: ['72.000', '84.000', '108.000'],
        desc: 'Completion of restaurant space (~380 m²), currently shell-state after Phase 1.',
        assumptions: ['Below market rate (€15.8/m²).', 'Market rate (€18.4/m²).', 'Above market rate (€23.7/m²).'] },
      { source: 'Offices', values: ['30.000', '36.000', '48.000'],
        desc: 'Completion of office space (~300 m²), currently shell-state. Primary goal: relocate PV offices, reducing utility costs and potentially subletting additional space.',
        assumptions: ['Below market rate (€8.3/m²).', 'Market rate (€10/m²).', 'Above market rate (€13.3/m²).'] },
      { source: 'Ticket Sales — New Section', values: ['60.000', '81.000', '96.000'],
        desc: 'Expansion of "Curva Nord" with 500 additional seats. Project developed, awaiting CONI approval. Scenarios based on occupancy rate (€10/ticket, below average). Playoff/European games not included.',
        assumptions: ['60% capacity (300 seats × 15 games × €10).', '80% capacity (400 seats × 15 games × €10).', '95% capacity (475 seats × 15 games × €10).'] },
      { source: 'Ticket Sales — Extra Seats', values: ['18.000', '25.000', '28.500'],
        desc: '200 extra seats across away section, courtside, and unused areas. Scenarios based on occupancy (€10/ticket). Playoff/European games not included.',
        assumptions: ['60% capacity (120 seats × 15 games × €10).', '80% capacity (160 seats × 15 games × €10).', '95% capacity (190 seats × 15 games × €10).'] },
      { source: 'Hospitality Remodeling', values: ['0', '15.000', '25.000'],
        desc: 'Relocating PV offices frees ~100 m² for a new or expanded VIP area, enabling more hospitality passes at higher prices and potential area sponsorship.',
        assumptions: ['Break-even.', '€15,000 from additional hospitality sales.', '€25,000 from hospitality sales + area sponsorship.'] },
      { source: 'Facility Operations Upgrade', values: ['50.000', '75.000', '100.000'],
        desc: 'Acoustic roof upgrade, sound system, and raised videoboard make the venue attractive for diverse events (tennis, volleyball, concerts, festivals).',
        assumptions: ['10 extra events × €5,000 net each.', '15 extra events × €5,000 net each.', '20 extra events × €5,000 net each.'] },
      { source: 'Selling Points', values: ['5.000', '20.000', '40.000'] },
    ] : [
      { source: 'Efficienza Energetica', values: ['70.000', '150.000', '200.000'],
        desc: 'Pannelli solari, pompe di calore e batterie basati sul consumo attuale dell\'arena.',
        assumptions: ['Valore attuale della produzione di energia.', 'Produzione di energia + conversione riscaldamento da gas a elettricità.', 'Produzione di energia + conversione riscaldamento + vendita energia alla Comunità Energetica Regionale (CER).'] },
      { source: 'Bar', values: ['15.000', '20.000', '24.000'],
        desc: 'Nuovo bar (~70 m²) nel piazzale esterno con terrazza all\'aperto (~80 m²).',
        assumptions: ['Sotto prezzo di mercato (€8,3/m²).', 'Prezzo di mercato (€11/m²).', 'Sopra prezzo di mercato (€13,3/m²).'] },
      { source: 'Ristorante', values: ['72.000', '84.000', '108.000'],
        desc: 'Completamento spazio ristorante (~380 m²), attualmente "al grezzo" dopo la Fase 1.',
        assumptions: ['Sotto prezzo di mercato (€15,8/m²).', 'Prezzo di mercato (€18,4/m²).', 'Sopra prezzo di mercato (€23,7/m²).'] },
      { source: 'Uffici', values: ['30.000', '36.000', '48.000'],
        desc: 'Completamento spazio ufficio (~300 m²), attualmente "al grezzo". Obiettivo primario: trasferire uffici PV, riducendo costi utenze e potenzialmente subaffittando.',
        assumptions: ['Sotto prezzo di mercato (€8,3/m²).', 'Prezzo di mercato (€10/m²).', 'Sopra prezzo di mercato (€13,3/m²).'] },
      { source: 'Vendite Biglietti — Nuova Sezione', values: ['60.000', '81.000', '96.000'],
        desc: 'Espansione "Curva Nord" con 500 posti aggiuntivi. Progetto sviluppato, in attesa approvazione CONI. Scenari basati su tasso di occupazione (€10/biglietto). Play-off/europee escluse.',
        assumptions: ['60% capacità (300 posti × 15 partite × €10).', '80% capacità (400 posti × 15 partite × €10).', '95% capacità (475 posti × 15 partite × €10).'] },
      { source: 'Vendite Biglietti — Posti Extra', values: ['18.000', '25.000', '28.500'],
        desc: '200 posti extra tra sezione ospiti, bordo campo e aree inutilizzate. Scenari basati su occupazione (€10/biglietto). Play-off/europee escluse.',
        assumptions: ['60% capacità (120 posti × 15 partite × €10).', '80% capacità (160 posti × 15 partite × €10).', '95% capacità (190 posti × 15 partite × €10).'] },
      { source: 'Rimodellamento Hospitality', values: ['0', '15.000', '25.000'],
        desc: 'Lo spostamento degli uffici PV libera ~100 m² per una nuova area VIP o espansione di quella attuale, con più pass hospitality a prezzi più alti e potenziale sponsor d\'area.',
        assumptions: ['Pareggio.', '€15.000 da vendite hospitality aggiuntive.', '€25.000 da vendite hospitality + sponsor d\'area.'] },
      { source: 'Aggiornamento Operazioni Struttura', values: ['50.000', '75.000', '100.000'],
        desc: 'Aggiornamento acustico del tetto, impianto audio e innalzamento videoboard rendono la struttura attraente per diversi eventi (tennis, pallavolo, concerti, festival).',
        assumptions: ['10 eventi extra × €5.000 netti ciascuno.', '15 eventi extra × €5.000 netti ciascuno.', '20 eventi extra × €5.000 netti ciascuno.'] },
      { source: 'Selling Points', values: ['5.000', '20.000', '40.000'] },
    ],
    revenueTotals: ['320.000', '536.000', '708.500'],
    rendersTitle: isEN ? 'Renderings' : 'Rendering',
    rendersDesc: isEN
      ? 'A preview of the renovated Enerxenia Arena — more renderings will be added as the design evolves.'
      : "Un'anteprima dell'Enerxenia Arena ristrutturata — altri rendering verranno aggiunti man mano che il progetto evolve.",
    renders: isEN ? [
      { src: '/arena/renderings/museo_facade.png', caption: 'Basket Museo — Museum Facade' },
      { src: '/arena/renderings/tribuna_ovest.png', caption: 'Tribuna Ovest — Store & Bar Entrance' },
      { src: '/arena/renderings/bar.png', caption: 'Premium Bar — 24/7 Operation' },
      { src: '/arena/renderings/terrace.png', caption: 'Outdoor Terrace — Lounge & Events' },
      { src: '/arena/renderings/store_exterior.png', caption: 'Official Store — Street View' },
      { src: '/arena/renderings/seating.jpg', caption: 'New VIP Seating — Red & Black' },
      { src: '/arena/renderings/vip_lounge_1.png', caption: 'VIP Lounge — Premium Hospitality' },
      { src: '/arena/renderings/vip_lounge_2.png', caption: 'VIP Lounge — Catering Area' },
      { src: '/arena/renderings/vip_entrance.png', caption: 'VIP Lounge — Reception Entrance' },
      { src: '/arena/renderings/piazza_overview.jpg', caption: 'Arena Piazza — Bar, Store & Fan Area' },
      { src: '/arena/renderings/parking_fanzone.png', caption: 'Parking & Fan Zone — Multi-Level Facility' },
      { src: '/arena/renderings/tourism_bar.png', caption: 'PV Tourism Center & Bar — Street View' },
      { src: '/arena/renderings/arena_aerial.png', caption: 'Arena Aerial — Full Exterior View' },
    ] : [
      { src: '/arena/renderings/museo_facade.png', caption: 'Basket Museo — Facciata Museo' },
      { src: '/arena/renderings/tribuna_ovest.png', caption: 'Tribuna Ovest — Ingresso Store & Bar' },
      { src: '/arena/renderings/bar.png', caption: 'Bar Premium — Operativo 24/7' },
      { src: '/arena/renderings/terrace.png', caption: 'Terrazza Esterna — Lounge & Eventi' },
      { src: '/arena/renderings/store_exterior.png', caption: 'Official Store — Vista Esterna' },
      { src: '/arena/renderings/seating.jpg', caption: 'Nuove Sedute VIP — Rosso & Nero' },
      { src: '/arena/renderings/vip_lounge_1.png', caption: 'VIP Lounge — Ospitalità Premium' },
      { src: '/arena/renderings/vip_lounge_2.png', caption: 'VIP Lounge — Area Catering' },
      { src: '/arena/renderings/vip_entrance.png', caption: 'VIP Lounge — Ingresso Reception' },
      { src: '/arena/renderings/piazza_overview.jpg', caption: 'Piazza Arena — Bar, Store & Area Fan' },
      { src: '/arena/renderings/parking_fanzone.png', caption: 'Parcheggio & Fan Zone — Struttura Multi-Livello' },
      { src: '/arena/renderings/tourism_bar.png', caption: 'Centro Turismo PV & Bar — Vista Strada' },
      { src: '/arena/renderings/arena_aerial.png', caption: 'Arena Aerea — Vista Esterna Completa' },
    ],
    videoId: 'bNir570yS0U',
    contactTitle: isEN ? 'Contact' : 'Contatti',
    contactDesc: isEN
      ? 'For inquiries about the arena renovation project, please reach out to us.'
      : 'Per informazioni sul progetto di ristrutturazione dell\'arena, non esitate a contattarci.',
    rights: isEN ? 'All rights reserved.' : 'Tutti i diritti riservati.',
    projectInfo: isEN ? 'Project Information' : 'Informazioni Progetto',
    architect: isEN ? 'Architect' : 'Architetto',
    structEng: isEN ? 'Structural Eng.' : 'Ing. Strutturista',
    mepEng: isEN ? 'MEP Engineering' : 'Ing. Impianti',
    location: isEN ? 'Location' : 'Luogo',
    projectType: isEN ? 'Project Type' : 'Tipo di Intervento',
    buildingRenovation: isEN ? 'Building Renovation' : 'Ristrutturazione Edilizia',
  };
};

export const ARENA_LEGACY_PLAN = { en: arenaLegacyPlan('en'), it: arenaLegacyPlan('it') };
