/**
 * Bookkeeping-only translations. English is the key and the fallback; Italian is
 * used when the portal is switched to IT. Pure functions so they can be tested.
 *
 * Accountant text (descriptions, account names) and report line names are never
 * translated; only UI strings and the fixed vocabularies below.
 */
export type BkLang = 'en' | 'it';

const UI_IT: Record<string, string> = {
  // Page chrome
  'Bookkeeping': 'Contabilità',
  'Restricted': 'Riservato',
  'Review every journal movement and search purchases, expenses and invoices.': 'Revisiona ogni movimento di prima nota e cerca acquisti, spese e fatture.',
  'Season 2026/27 · journal movements and how each one reaches the management P&L': 'Stagione 2026/27 · movimenti di prima nota e come ciascuno arriva al P&L gestionale',
  'Back to Financial Center': 'Torna al Financial Center',
  'Back to the list': "Torna all'elenco",
  'Toggle theme': 'Cambia tema',
  'Home': 'Home',
  'Review': 'Revisione',
  'Search': 'Ricerca',
  'P&L movements': 'Movimenti P&L',
  'All journal rows': 'Tutta la prima nota',
  'Keyboard: ↑ ↓ move · Enter open · R mark reviewed · Esc close': 'Tastiera: ↑ ↓ sposta · Invio apre · R segna revisionato · Esc chiude',
  'Show all': 'Mostra tutto',
  'Showing what is left to do': 'Mostra solo ciò che resta da fare',
  'Left to do': 'Da fare',
  // Counters / progress
  'Review progress by booked month': 'Avanzamento revisione per mese di registrazione',
  'Unreviewed': 'Da revisionare',
  'Reviewed': 'Revisionato',
  'Changed since review': 'Modificato dopo la revisione',
  'Working month': 'Mese in lavorazione',
  'Fully reviewed': 'Revisione completata',
  '{a} of {b} reviewed': '{a} di {b} revisionati',
  'No movements in scope.': 'Nessun movimento in questo ambito.',
  'Opening': 'Apertura',
  'Opening balances': 'Saldi di apertura',
  // Filters
  'Status': 'Stato',
  'Booked month': 'Mese di registrazione',
  'Report line': 'Voce di report',
  'Accrual period': 'Periodo di competenza',
  'Company': 'Società',
  'Business unit': 'Business unit',
  'Accrual rule': 'Regola di competenza',
  'Flags': 'Segnalazioni',
  'Flagged / to review': 'Segnalati / da rivedere',
  'No flags': 'Senza segnalazioni',
  'Amount (€)': 'Importo (€)',
  'Min': 'Min',
  'Max': 'Max',
  'Sort': 'Ordina',
  'Newest first': 'Più recenti',
  'Oldest first': 'Meno recenti',
  'Largest amount': 'Importo maggiore',
  'Smallest amount': 'Importo minore',
  'All': 'Tutti',
  'Any': 'Qualsiasi',
  'From': 'Dal',
  'To': 'Al',
  'Account': 'Conto',
  'Code or name': 'Codice o nome',
  'P&L section': 'Sezione P&L',
  'Side': 'Dare/Avere',
  'Debit': 'Dare',
  'Credit': 'Avere',
  'Debit & credit': 'Dare e avere',
  'In ledger': 'Nel ledger',
  'In P&L ledger': 'Nel ledger P&L',
  'Not in ledger': 'Fuori dal ledger',
  'Review status': 'Stato revisione',
  'More filters': 'Altri filtri',
  'Clear all': 'Cancella tutto',
  'Done': 'Fatto',
  'Remove filter': 'Rimuovi filtro',
  'Search description, counterparty, document, account, AI opinion, note…': 'Cerca descrizione, controparte, documento, conto, parere dell\'IA, nota…',
  'Description, document, account…': 'Descrizione, documento, conto…',
  'Group by entry': 'Raggruppa per registrazione',
  'Entry': 'Registrazione',
  // Table
  'Date': 'Data',
  'Description': 'Descrizione',
  'Document': 'Documento',
  'Amount booked': 'Importo registrato',
  'Periods': 'Periodi',
  'Select all on this page': 'Seleziona tutti in questa pagina',
  'Ledger only': 'Solo ledger',
  'Reg.': 'Reg.',
  'line {x} of {y}': 'riga {x} di {y}',
  '{n} rows': '{n} righe',
  '{n} movements': '{n} movimenti',
  '1 movement': '1 movimento',
  '{n} entries': '{n} registrazioni',
  '{n} months': '{n} mesi',
  'Net': 'Netto',
  'Export CSV': 'Esporta CSV',
  'Export the current results': 'Esporta i risultati correnti',
  'Only the first {n} rows will be exported': 'Verranno esportate solo le prime {n} righe',
  '(first {n})': '(prime {n})',
  'Page {a} of {b}': 'Pagina {a} di {b}',
  'Previous page': 'Pagina precedente',
  'Next page': 'Pagina successiva',
  'Retry': 'Riprova',
  // Empty states
  '{month} is fully reviewed': '{month}: revisione completata',
  'Every movement in this month and scope has been reviewed.': 'Tutti i movimenti di questo mese e ambito sono stati revisionati.',
  'Everything is reviewed': 'Tutto è revisionato',
  'There is nothing left to review in this scope.': 'Non resta nulla da revisionare in questo ambito.',
  'Search the journal': 'Cerca nella prima nota',
  'Type a supplier, invoice number, account or any word from an explanation.': 'Scrivi un fornitore, un numero di fattura, un conto o una parola di una spiegazione.',
  'No movements match these filters': 'Nessun movimento corrisponde ai filtri',
  'Try removing a filter or widening the amount range.': "Prova a rimuovere un filtro o ad ampliare l'intervallo di importo.",
  // Bulk
  '{n} selected': '{n} selezionati',
  'Clear': 'Annulla',
  'Mark selected as reviewed': 'Segna selezionati come revisionati',
  'Mark {n} movements as reviewed?': 'Segnare {n} movimenti come revisionati?',
  'Mark 1 movement as reviewed?': 'Segnare 1 movimento come revisionato?',
  'Movements': 'Movimenti',
  'Total amount booked': 'Totale importo registrato',
  'Each one is recorded under your name with its current treatment. If the treatment changes later it will show as “Changed since review”.': 'Ognuno viene registrato a tuo nome con il trattamento attuale. Se il trattamento cambia in seguito apparirà come “Modificato dopo la revisione”.',
  'Cancel': 'Annulla',
  'Confirm': 'Conferma',
  'You can select at most {n} movements at a time': 'Puoi selezionare al massimo {n} movimenti alla volta',
  '{n} movements marked reviewed': '{n} movimenti segnati come revisionati',
  '1 movement marked reviewed': '1 movimento segnato come revisionato',
  'Review undone': 'Revisione annullata',
  'Could not save the review': 'Impossibile salvare la revisione',
  'Explanation saved': 'Spiegazione salvata',
  'Could not save the explanation': 'Impossibile salvare la spiegazione',
  'Link copied': 'Link copiato',
  // Detail
  'Movement details': 'Dettaglio movimento',
  'Movement': 'Movimento',
  'Movement not found': 'Movimento non trovato',
  'Close (Esc)': 'Chiudi (Esc)',
  'Open as page': 'Apri come pagina',
  'Copy link': 'Copia link',
  'amount booked': 'importo registrato',
  'Reviewed by {name}': 'Revisionato da {name}',
  'What this is': "Cos'è",
  'Automatic summary': 'Riepilogo automatico',
  'Assistant': 'Assistente',
  'Person': 'Persona',
  'Write an explanation': 'Scrivi una spiegazione',
  'Edit explanation': 'Modifica spiegazione',
  'Explain in plain words what this movement is: supplier, what was bought, why it is treated this way.': 'Spiega con parole semplici cosa è questo movimento: fornitore, cosa è stato acquistato, perché è trattato così.',
  'Save explanation': 'Salva spiegazione',
  'Saved as a new version; earlier versions stay in the history.': 'Salvata come nuova versione; le versioni precedenti restano nello storico.',
  'Previous versions ({n})': 'Versioni precedenti ({n})',
  'Accountant entry': 'Registrazione del commercialista',
  'Registration no.': 'N. registrazione',
  'Document ref': 'Rif. documento',
  'Subaccount': 'Sottoconto',
  'Accountant section': 'Sezione del commercialista',
  'Journal entry type': 'Tipo di registrazione',
  'Entry nature': 'Natura della registrazione',
  'Flag': 'Segnalazione',
  'To review': 'Da rivedere',
  'Loaded on': 'Caricato il',
  'Source': 'Origine',
  'Journal': 'Prima nota',
  'row {n}': 'riga {n}',
  'Mapping': 'Mappatura',
  'Xero code': 'Codice Xero',
  'Xero account': 'Conto Xero',
  'Xero group': 'Gruppo Xero',
  'Model line': 'Riga del modello',
  'Reclass source': 'Origine riclassifica',
  'Mapping note': 'Nota di mappatura',
  'Classifications': 'Classificazioni',
  'Rule sources': 'Origine delle regole',
  'Treatment in the management ledger': 'Trattamento nel ledger gestionale',
  'Edit treatment': 'Modifica trattamento',
  'coming soon': 'in arrivo',
  'Coming soon': 'In arrivo',
  'This movement does not reach the management P&L.': 'Questo movimento non entra nel P&L gestionale.',
  'Reason': 'Motivo',
  'Period': 'Periodo',
  'Statement section': 'Sezione del conto economico',
  'Category': 'Categoria',
  'Rule': 'Regola',
  'Rule source': 'Origine regola',
  'Split': 'Quota',
  'Amount': 'Importo',
  'Total · {n} lines': 'Totale · {n} righe',
  'Total · 1 line': 'Totale · 1 riga',
  'Accrual by month': 'Competenza per mese',
  'Same entry': 'Stessa registrazione',
  'The full double entry: counter-accounts, VAT and supplier or payable rows of registration {reg} on {date}.': 'La partita doppia completa: contropartite, IVA e righe fornitore o debito della registrazione {reg} del {date}.',
  'This row': 'Questa riga',
  'Show all {n} rows': 'Mostra tutte le {n} righe',
  'Show fewer': 'Mostra meno',
  'Balance': 'Saldo',
  'Review history': 'Storico revisioni',
  'Not reviewed yet.': 'Non ancora revisionato.',
  'Marked reviewed': 'Segnato come revisionato',
  'by {name}': 'da {name}',
  'Optional comment': 'Commento facoltativo',
  'Amounts are read-only in this stage': 'Gli importi sono in sola lettura in questa fase',
  'Undo review': 'Annulla revisione',
  'Mark reviewed': 'Segna revisionato',
  'Show more': 'Mostra di più',
  'Assistant opinion': "Parere dell'assistente",
  'Basis': 'Base',
  'What the AI thinks': "Cosa pensa l'IA",
  'No AI opinion yet': "Ancora nessun parere dell'IA",
  'Relied on': 'Si è basata su',
  "Reviewer's note": 'Nota del revisore',
  'No note yet.': 'Ancora nessuna nota.',
  'Write a note': 'Scrivi una nota',
  'Edit note': 'Modifica nota',
  'Save note': 'Salva nota',
  'Note saved': 'Nota salvata',
  'Agree': "D'accordo",
  'Disagree': "Non d'accordo",
  'Optional: what is wrong or what it should say': 'Facoltativo: cosa non va o cosa dovrebbe dire',
  'Send': 'Invia',
  'Feedback saved': 'Riscontro salvato',
  'Could not save the feedback': 'Impossibile salvare il riscontro',
  '{name} agreed': "{name} è d'accordo",
  '{name} disagreed': "{name} non è d'accordo",
  'AI opinion': "Parere dell'IA",
  'Has an opinion': 'Con parere',
  'Missing': 'Mancante',
  'Low confidence': 'Affidabilità bassa',
  'Supplier or customer': 'Fornitore o cliente',
  'Unknown verdict': 'Valutazione non valida',
  'First pass, to be confirmed by a person.': 'Prima lettura, da confermare da parte di una persona.',
  'Counterparty': 'Controparte',
  'AI': 'IA',
  'Rows in entry': 'Righe nella registrazione',
  // Server messages
  'Could not read the bookkeeping ledger from BigQuery. Please retry.': 'Impossibile leggere la contabilità da BigQuery. Riprova.',
  'Could not verify access.': "Impossibile verificare l'accesso.",
  'Unknown review action': 'Azione di revisione sconosciuta',
  'Select at least one movement': 'Seleziona almeno un movimento',
  'Some movements no longer exist; refresh and try again': 'Alcuni movimenti non esistono più; aggiorna e riprova',
  'Missing movement': 'Movimento mancante',
  'The explanation is empty': 'La spiegazione è vuota',
  'At most 4000 characters': 'Al massimo 4000 caratteri',
  'At most 200 movements per action': 'Al massimo 200 movimenti per azione',
  'Request failed': 'Richiesta non riuscita',
  'Yes': 'Sì',
  'No': 'No',
};

const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  it: ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'],
};
const MONTHS_LONG = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  it: ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'],
};

/** Translate a UI string; `{name}` placeholders are filled from vars. */
export function translate(lang: BkLang, key: string, vars?: Record<string, string | number>): string {
  let out = lang === 'it' ? UI_IT[key] ?? key : key;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

/** "2026-10" → "Oct 26" / "ott 26"; long → "October" / "Ottobre"; opening rows → "Opening". */
export function monthLabel(lang: BkLang, month: string | null | undefined, long = false): string {
  if (!month) return '—';
  if (/apertura/i.test(month)) return translate(lang, long ? 'Opening balances' : 'Opening');
  const m = /^(\d{4})-(\d{2})/.exec(month);
  if (!m) return month;
  const idx = Number(m[2]) - 1;
  return long ? MONTHS_LONG[lang][idx] : `${MONTHS[lang][idx]} ${m[1].slice(2)}`;
}

// ---- Fixed data vocabularies ------------------------------------------------

const STATUS_IT: Record<string, string> = {
  unreviewed: 'Da revisionare', reviewed: 'Revisionato', changed_since_review: 'Modificato dopo la revisione',
};
const STATUS_EN: Record<string, string> = {
  unreviewed: 'Unreviewed', reviewed: 'Reviewed', changed_since_review: 'Changed since review',
};

const CONFIDENCE_EN: Record<string, string> = { high: 'High', medium: 'Medium', low: 'Low' };
const CONFIDENCE_IT: Record<string, string> = { high: 'Alta', medium: 'Media', low: 'Bassa' };

const ENTRY_TYPE_IT: Record<string, string> = {
  'journal row': 'riga di prima nota',
  'carried from an earlier month': 'riportato da un mese precedente',
  'accrual without invoice': 'rateo senza fattura',
  'revenue from source sheet': 'ricavo dal foglio sorgente',
};

const SECTION_IT: Record<string, string> = {
  'SG&A': 'Spese generali (SG&A)',
  'Cost of sales': 'Costo del venduto',
  'Revenue': 'Ricavi',
  'Below EBITDA': "Sotto l'EBITDA",
};

const BUSINESS_UNIT_IT: Record<string, string> = {
  'PV+VB': 'PV + VB',
};

const RULE_IT: Record<string, string> = {
  'month of the cost': 'mese del costo',
  '10 BOps months (Sep-Jun)': '10 mesi BOps (set-giu)',
  'neutral (accountant interim closing of 30/11, replaced by our rules)': 'neutro (chiusura infrannuale del commercialista al 30/11, sostituita dalle nostre regole)',
  'excluded: 2025/26': 'escluso: 2025/26',
  'split: 90% 12 months / 5% 10 months / 5% per game': 'ripartito: 90% 12 mesi / 5% 10 mesi / 5% per partita',
  '12 months flat': '12 mesi costanti',
  'replaced by the Gameday Revenue sheet': 'sostituito dal foglio Gameday Revenue',
  'accrual or source sheet': 'rateo o foglio sorgente',
  'per LBA home game (15)': 'per partita casalinga LBA (15)',
  'replaced by the X Shop store sales': 'sostituito dalle vendite del negozio X Shop',
  'per Sponsor DataBase': 'secondo lo Sponsor DataBase',
  'month of the game (game cost, by invoice date)': 'mese della partita (costo partita, per data fattura)',
  'season item, 10 months Sep-Jun': 'voce stagionale, 10 mesi set-giu',
  'clears the contract accrual (image rights and agent fees, season total / 10)': 'chiude il rateo del contratto (diritti di immagine e commissioni agenti, totale stagione / 10)',
  'month named on the row': 'mese indicato sulla riga',
  'clears the contract accrual': 'chiude il rateo del contratto',
  'eliminated (intercompany)': 'eliminato (infragruppo)',
  'neutral (reclass pair)': 'neutro (coppia di riclassifica)',
  '90% per game / 10% 12 months': '90% per partita / 10% 12 mesi',
  '90% per game / 10% monthly': '90% per partita / 10% mensile',
  '5 years (90% per game, 10% monthly)': '5 anni (90% per partita, 10% mensile)',
  'month of the game (single tickets, gameday sales)': 'mese della partita (biglietti singoli, vendite gameday)',
  'prior season, excluded': 'stagione precedente, escluso',
  '6 months Jul-Dec (July caught up in August)': '6 mesi lug-dic (luglio recuperato ad agosto)',
  'neutral (accountant deferral, replaced by our 12-month spread)': 'neutro (risconto del commercialista, sostituito dalla nostra ripartizione su 12 mesi)',
  'ignored: accountant put it in June': 'ignorato: il commercialista lo ha messo a giugno',
  'July only': 'solo luglio',
};
const RULE_PATTERNS_IT: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^over the period stated \((\d+) months?\)$/, m => `sul periodo indicato (${m[1]} mesi)`],
];

export type Vocabulary = 'status' | 'entryType' | 'section' | 'businessUnit' | 'rule' | 'confidence';

/** Translate a value from a fixed data vocabulary; unknown values fall back to the original text. */
export function vocab(lang: BkLang, kind: Vocabulary, value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  if (kind === 'status') return (lang === 'it' ? STATUS_IT : STATUS_EN)[value] ?? value;
  if (kind === 'confidence') return (lang === 'it' ? CONFIDENCE_IT : CONFIDENCE_EN)[value] ?? value;
  if (lang !== 'it') return value;
  if (kind === 'entryType') return value.split(' / ').map(v => ENTRY_TYPE_IT[v.trim()] ?? v).join(' / ');
  if (kind === 'section') return SECTION_IT[value] ?? value;
  if (kind === 'businessUnit') return BUSINESS_UNIT_IT[value] ?? value;
  // Rules: movement rows join several with " | " or "; ".
  return value.split(/(\s*[|;]\s*)/).map(part => {
    if (/^\s*[|;]\s*$/.test(part)) return part;
    const key = part.trim();
    if (RULE_IT[key]) return RULE_IT[key];
    for (const [re, fn] of RULE_PATTERNS_IT) { const m = re.exec(key); if (m) return fn(m); }
    return part;
  }).join('');
}

/** Short label for long accrual rules in tables (full text goes in a tooltip). */
export function shortRule(text: string, max = 34): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

// ---- Automatic summary sentence templates -----------------------------------

const MONTH_EN = MONTHS.en;
const itMonthYear = (s: string) => s.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})\b/g, (_, mon: string, y: string) => `${MONTHS.it[MONTH_EN.indexOf(mon)]} ${y}`);
const itNumber = (s: string) => {
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  const [int, dec] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
};

const NOT_IN_PL = /^Accountant row on (.+) \((BS|P&L)\)\. It does not reach the management P&L(?:\.|: (.*))$/s;
const IN_PL = /^Accountant row on (.+?), mapped to (.+?)\. In the management P&L it goes to (.+), unit (.+?), under the rule "(.+?)"(?: \[(.+?)\])?: (\d+) line\(s\) from (\w{3} \d{4}) to (\w{3} \d{4}), total (-?[\d.]+) against (-?[\d.]+) booked\.(?: Note: (.*))?$/s;
const LEDGER_ONLY = /^Management entry with no accountant row \((.+?)\)\. Goes to (.+?) under the rule "(.+?)", (\d+) monthly line\(s\) from (\w{3} \d{4}) to (\w{3} \d{4}), total (-?[\d.]+)\.$/s;

/**
 * Translate the automatic summary built from fixed templates. Accountant text inside
 * it (account names, notes, categories) is kept verbatim. Unknown shapes fall back to
 * phrase replacement, and finally to the English text.
 */
export function translateAutoSummary(lang: BkLang, text: string | null | undefined): string {
  if (!text) return '';
  if (lang !== 'it') return text;
  let m = NOT_IN_PL.exec(text);
  if (m) return `Riga del commercialista su ${m[1]} (${m[2]}). Non entra nel P&L gestionale${m[3] ? `: ${m[3]}` : '.'}`;
  m = IN_PL.exec(text);
  if (m) {
    const lines = Number(m[7]);
    const span = m[8] === m[9] ? `in ${itMonthYear(m[8])}` : `da ${itMonthYear(m[8])} a ${itMonthYear(m[9])}`;
    return `Riga del commercialista su ${m[1]}, mappata su ${m[2]}. Nel P&L gestionale va a ${m[3]}, unità ${vocab('it', 'businessUnit', m[4])}, `
      + `con la regola «${vocab('it', 'rule', m[5])}»${m[6] ? ` [${m[6]}]` : ''}: ${lines} ${lines === 1 ? 'riga' : 'righe'} ${span}, `
      + `totale € ${itNumber(m[10])} a fronte di € ${itNumber(m[11])} registrati.${m[12] ? ` Nota: ${m[12]}` : ''}`;
  }
  m = LEDGER_ONLY.exec(text);
  if (m) {
    const lines = Number(m[4]);
    const span = m[5] === m[6] ? `in ${itMonthYear(m[5])}` : `da ${itMonthYear(m[5])} a ${itMonthYear(m[6])}`;
    return `Scrittura gestionale senza riga del commercialista (${vocab('it', 'entryType', m[1])}). Va a ${m[2]} con la regola «${vocab('it', 'rule', m[3])}», `
      + `${lines} ${lines === 1 ? 'riga mensile' : 'righe mensili'} ${span}, totale € ${itNumber(m[7])}.`;
  }
  // Partial phrase replacement for any other template.
  return itMonthYear(text)
    .replace(/^Accountant row on /, 'Riga del commercialista su ')
    .replace(/, mapped to /, ', mappata su ')
    .replace(/It does not reach the management P&L/, 'Non entra nel P&L gestionale')
    .replace(/In the management P&L it goes to /, 'Nel P&L gestionale va a ')
    .replace(/, unit /, ', unità ')
    .replace(/ under the rule /, ' con la regola ')
    .replace(/(\d+) line\(s\) from /, '$1 righe da ')
    .replace(/ to (\w{3} \d{4})/, ' a $1')
    .replace(/, total /, ', totale ')
    .replace(/ against (-?[\d.]+) booked\./, ' a fronte di $1 registrati.')
    .replace(/ Note: /, ' Nota: ');
}
