/**
 * Italian province codes (ISTAT sigle) with their names, used to turn free-text province fields
 * ("Varese", "VARESE", "va") into upper-case codes. Reference data, not business figures.
 */
export const ITALIAN_PROVINCES: Record<string, string> = {
  AG: 'Agrigento', AL: 'Alessandria', AN: 'Ancona', AO: 'Aosta', AP: 'Ascoli Piceno', AQ: "L'Aquila", AR: 'Arezzo', AT: 'Asti',
  AV: 'Avellino', BA: 'Bari', BG: 'Bergamo', BI: 'Biella', BL: 'Belluno', BN: 'Benevento', BO: 'Bologna', BR: 'Brindisi',
  BS: 'Brescia', BT: 'Barletta-Andria-Trani', BZ: 'Bolzano', CA: 'Cagliari', CB: 'Campobasso', CE: 'Caserta', CH: 'Chieti',
  CL: 'Caltanissetta', CN: 'Cuneo', CO: 'Como', CR: 'Cremona', CS: 'Cosenza', CT: 'Catania', CZ: 'Catanzaro', EN: 'Enna',
  FC: 'Forlì-Cesena', FE: 'Ferrara', FG: 'Foggia', FI: 'Firenze', FM: 'Fermo', FR: 'Frosinone', GE: 'Genova', GO: 'Gorizia',
  GR: 'Grosseto', IM: 'Imperia', IS: 'Isernia', KR: 'Crotone', LC: 'Lecco', LE: 'Lecce', LI: 'Livorno', LO: 'Lodi', LT: 'Latina',
  LU: 'Lucca', MB: 'Monza e Brianza', MC: 'Macerata', ME: 'Messina', MI: 'Milano', MN: 'Mantova', MO: 'Modena', MS: 'Massa-Carrara',
  MT: 'Matera', NA: 'Napoli', NO: 'Novara', NU: 'Nuoro', OR: 'Oristano', PA: 'Palermo', PC: 'Piacenza', PD: 'Padova', PE: 'Pescara',
  PG: 'Perugia', PI: 'Pisa', PN: 'Pordenone', PO: 'Prato', PR: 'Parma', PT: 'Pistoia', PU: 'Pesaro e Urbino', PV: 'Pavia',
  PZ: 'Potenza', RA: 'Ravenna', RC: 'Reggio Calabria', RE: 'Reggio Emilia', RG: 'Ragusa', RI: 'Rieti', RM: 'Roma', RN: 'Rimini',
  RO: 'Rovigo', SA: 'Salerno', SI: 'Siena', SO: 'Sondrio', SP: 'La Spezia', SR: 'Siracusa', SS: 'Sassari', SU: 'Sud Sardegna',
  SV: 'Savona', TA: 'Taranto', TE: 'Teramo', TN: 'Trento', TO: 'Torino', TP: 'Trapani', TR: 'Terni', TS: 'Trieste', TV: 'Treviso',
  UD: 'Udine', VA: 'Varese', VB: 'Verbano-Cusio-Ossola', VC: 'Vercelli', VE: 'Venezia', VI: 'Vicenza', VR: 'Verona', VT: 'Viterbo',
  VV: 'Vibo Valentia',
};

/** Extra spellings seen in the sources (English names, missing accents, short forms). */
const ALIASES: Record<string, string> = {
  MILAN: 'MI', ROME: 'RM', NAPLES: 'NA', TURIN: 'TO', FLORENCE: 'FI', GENOA: 'GE', VENICE: 'VE', PADUA: 'PD', MANTUA: 'MN',
  MONZA: 'MB', 'MONZA BRIANZA': 'MB', 'MONZA E DELLA BRIANZA': 'MB', 'FORLI CESENA': 'FC', 'FORLI': 'FC', 'PESARO URBINO': 'PU',
  'VERBANIA': 'VB', 'VERBANO CUSIO OSSOLA': 'VB', BOZEN: 'BZ', 'BOLZANO BOZEN': 'BZ', 'MASSA CARRARA': 'MS', AQUILA: 'AQ',
  'REGGIO NELL EMILIA': 'RE', 'REGGIO DI CALABRIA': 'RC', SPEZIA: 'SP',
};

const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/['’\-.]/g, ' ').replace(/\s+/g, ' ').trim();

export const PROVINCE_BY_NAME: Map<string, string> = new Map([
  ...Object.entries(ITALIAN_PROVINCES).map(([code, name]) => [key(name), code] as [string, string]),
  ...Object.entries(ALIASES),
]);

export const provinceNameKey = key;
