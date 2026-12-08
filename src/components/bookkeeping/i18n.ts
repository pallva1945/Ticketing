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
  // Stage 2 — cases, questions and decisions
  'View': 'Vista',
  'Cases': 'Casi',
  'Rows': 'Righe',
  'Decisions': 'Decisioni',
  'Case': 'Caso',
  'Finding': 'Anomalia',
  'Doubt': 'Dubbio',
  'Needs your decision': 'Serve una tua decisione',
  'Routine — approve in bulk': 'Ordinari — approva in blocco',
  'Accountant closing entries': 'Scritture di chiusura del commercialista',
  '{a} of {b} cases left': '{a} di {b} casi da fare',
  '1 movement left': '1 movimento da fare',
  '{n} movements left': '{n} movimenti da fare',
  'All done': 'Tutto fatto',
  'No open questions this month.': 'Nessuna domanda aperta questo mese.',
  'No cases in this month': 'Nessun caso in questo mese',
  'Choose a month in the progress strip above.': 'Scegli un mese nella barra di avanzamento qui sopra.',
  'Nothing left here.': 'Non resta nulla qui.',
  'Select all open cases in this section': 'Seleziona tutti i casi aperti di questa sezione',
  'Select case': 'Seleziona caso',
  '{n} cases selected': '{n} casi selezionati',
  'Approve selected': 'Approva selezionati',
  'Approve all closing entries for this month': 'Approva tutte le chiusure di questo mese',
  'Approve all closing entries for {month}?': 'Approvare tutte le chiusure di {month}?',
  'Approve {n} cases?': 'Approvare {n} casi?',
  'Total': 'Totale',
  'Each open movement is recorded as reviewed under your name with its current treatment.': 'Ogni movimento aperto viene registrato come revisionato a tuo nome con il trattamento attuale.',
  '{c} cases approved · {n} movements reviewed': '{c} casi approvati · {n} movimenti revisionati',
  'Could not approve the cases': 'Impossibile approvare i casi',
  'You can approve at most {n} cases at a time': 'Puoi approvare al massimo {n} casi alla volta',
  'At most 100 cases per action': 'Al massimo 100 casi per azione',
  'Keyboard: J/K next/previous case · 1–9 answer · O other · S split · Enter confirm': 'Tastiera: J/K caso successivo/precedente · 1–9 risposta · O altro · S dividi · Invio conferma',
  'Examples': 'Esempi',
  'Confidence': 'Affidabilità',
  'no report line': 'nessuna voce di report',
  'These are not all the same': 'Non sono tutti uguali',
  'Record a decision…': 'Registra una decisione…',
  'Select the movements that are different and take them out. The rest of the case stays together.': 'Seleziona i movimenti diversi e toglili dal caso. Il resto del caso resta unito.',
  'Take out of this case': 'Togli da questo caso',
  'Answer the case question to decide for all of them': 'Rispondi alla domanda del caso per decidere per tutti',
  'Own decision for 1 movement': 'Decisione propria per 1 movimento',
  'Own decision for {n} movements': 'Decisione propria per {n} movimenti',
  'Reviewed · {n} movements': 'Revisionato · {n} movimenti',
  'Suggested': 'Suggerita',
  'Other…': 'Altro…',
  'Split…': 'Dividi…',
  'No preset question for this case. Write what it should be, or split it.': 'Nessuna domanda predefinita per questo caso. Scrivi come dovrebbe essere, oppure dividilo.',
  'Write the answer in your own words (required)': 'Scrivi la risposta con parole tue (obbligatorio)',
  'Optional note for the split': 'Nota facoltativa per la divisione',
  'Change the timing…': 'Cambia la competenza…',
  'Timing': 'Competenza',
  'Keep the current timing': 'Mantieni la competenza attuale',
  'Month of the cost': 'Mese del costo',
  'A specific month': 'Un mese specifico',
  'Spread 10 months (Sep–Jun)': 'Ripartito su 10 mesi (set–giu)',
  'Spread 12 months (Jul–Jun)': 'Ripartito su 12 mesi (lug–giu)',
  'Per home game': 'Per partita in casa',
  'Period on the document': 'Periodo indicato nel documento',
  'Month': 'Mese',
  'Month by month': 'Mese per mese',
  'Spread over the home-game calendar when the decision is applied.': 'Ripartito sul calendario delle partite in casa quando la decisione viene applicata.',
  'By percentage': 'Per percentuale',
  'By amount': 'Per importo',
  'Fully assigned': 'Tutto assegnato',
  '10 months Sep–Jun': '10 mesi set–giu',
  '12 months Jul–Jun': '12 mesi lug–giu',
  'A chosen month': 'Un mese scelto',
  'After': 'Dopo',
  'Before': 'Prima',
  'Booked': 'Registrato',
  'Choose the line…': 'Scegli la voce…',
  'How should it be booked?': 'Come va registrato?',
  'Not in the P&L': 'Fuori dal conto economico',
  'Note': 'Nota',
  'Note (optional)': 'Nota (facoltativa)',
  'Nothing in the P&L': 'Niente nel conto economico',
  'Now': 'Ora',
  'Other': 'Altro',
  'PV share': 'Quota PV',
  'Spread over months': 'Distribuito su più mesi',
  'This month': 'Questo mese',
  'months': 'mesi',
  'Applied to the ledger': 'Applicato al libro contabile',
  'Change timing…': 'Cambia competenza…',
  'Changes the ledger now: {n} movements, marked reviewed.': 'Modifica subito il libro contabile: {n} movimenti, segnati come revisionati.',
  'Continue': 'Continua',
  'Only text: saved for Claude to apply. The ledger does not change yet.': 'Solo testo: salvato perché lo applichi Claude. Il libro contabile non cambia ancora.',
  'Optional note': 'Nota facoltativa',
  'Saved · waiting to be applied by Claude': 'Salvato · in attesa di essere applicato da Claude',
  'Write the answer in your own words': 'Scrivi la risposta con parole tue',
  '{n} movements can’t be changed here and are waiting to be applied by Claude.': '{n} movimenti non si possono modificare qui e sono in attesa di essere applicati da Claude.',
  '{n} movements changed and marked reviewed.': '{n} movimenti modificati e segnati come revisionati.',
  '{n} movements come from the ledger only and can’t be changed here; they will wait to be applied by Claude.': '{n} movimenti provengono solo dal libro contabile e non si possono modificare qui; resteranno in attesa di essere applicati da Claude.',
  'Changed in Bookkeeping': 'Modificato in Contabilità',
  'Subcategory': 'Sottocategoria',
  'Detail': 'Dettaglio',
  'Transfer between group companies — not in the P&L': 'Trasferimento tra società del gruppo — fuori dal conto economico',
  'Does not count as cost or revenue; it is tracked so both companies match.': 'Non è né un costo né un ricavo; viene tracciato perché le due società quadrino.',
  'From company': 'Da società',
  'To company': 'A società',
  'Kind': 'Tipo',
  'Choose…': 'Scegli…',
  'Other company…': 'Altra società…',
  'Company name': 'Nome della società',
  'Contribution': 'Contributo',
  'Loan': 'Finanziamento',
  'Recharge of costs': 'Riaddebito di costi',
  'Choose both group companies': 'Scegli entrambe le società del gruppo',
  'Choose the kind of transfer': 'Scegli il tipo di trasferimento',
  'Decided': 'Decisi',
  'Every movement of this case is decided.': 'Tutti i movimenti di questo caso sono decisi.',
  '{n} decided': '{n} decisi',
  '{a} of {b} movements still to decide': '{a} di {b} movimenti ancora da decidere',
  'Waiting to be applied by Claude · {n}': 'In attesa di essere applicati da Claude · {n}',
  'Waiting to be applied by Claude': 'In attesa di essere applicato da Claude',
  'by {name} · {when}': 'da {name} · {when}',
  '{n} waiting to be applied by Claude': '{n} in attesa di essere applicati da Claude',
  'PV 80% · VB 20%': 'PV 80% · VB 20%',
  'PV 50% · VB 50%': 'PV 50% · VB 50%',
  'Write the answer, or change how it is booked': 'Scrivi la risposta, o cambia come va registrato',
  'Change how it is booked, or write a note': 'Cambia come va registrato, o scrivi una nota',
  'Put back as it was in the ledger': 'Ripristinato nel libro contabile com’era prima',
  'The ledger goes back to how it was before this decision; both stay in the history.': 'Il libro contabile torna com’era prima di questa decisione; entrambe restano nella cronologia.',
  'Unknown report line': 'Voce di report sconosciuta',
  'PV share must be between 0 and 100': 'La quota PV deve essere tra 0 e 100',
  'Set the parts and timing in the booking form': 'Imposta parti e competenza nel modulo di registrazione',
  'Could not read the current treatment': 'Impossibile leggere il trattamento attuale',
  'Could not change the ledger. Nothing was saved for the remaining cases. Retry.': 'Impossibile modificare il libro contabile. Niente è stato salvato per i casi rimanenti. Riprova.',
  'The ledger was changed, but saving the decision did not finish. Retry to complete it.': 'Il libro contabile è stato modificato, ma il salvataggio della decisione non è terminato. Riprova per completarlo.',
  'Choose a case or movements': 'Scegli un caso o dei movimenti',
  'Too many movements': 'Troppi movimenti',
  'Left to assign: {x}': 'Da assegnare: {x}',
  'Part {n}': 'Parte {n}',
  'Share': 'Quota',
  'Remove part': 'Rimuovi parte',
  'Add a part': 'Aggiungi una parte',
  'Custom %': '% personalizzata',
  'Apply to': 'Applica a',
  'Only this case': 'Solo questo caso',
  'Also similar cases this season': 'Anche i casi simili di questa stagione',
  'Also similar cases this season ({n})': 'Anche i casi simili di questa stagione ({n})',
  'Make it the rule from now on': "Rendila la regola d'ora in poi",
  'Keeps the current treatment: {n} movements will be marked reviewed.': 'Mantiene il trattamento attuale: {n} movimenti saranno segnati come revisionati.',
  'Could not save the decision': 'Impossibile salvare la decisione',
  'Applied': 'Applicata',
  'Needs info': 'Servono informazioni',
  'Withdrawn': 'Ritirata',
  'One movement': 'Un movimento',
  'Selected movements': 'Movimenti selezionati',
  'Whole case': 'Intero caso',
  'Rule from now on': "Regola d'ora in poi",
  'Split in {n} parts': 'Diviso in {n} parti',
  'Movement taken out of a case': 'Movimento tolto da un caso',
  'No decisions yet': 'Nessuna decisione per ora',
  'Answers you give in Cases appear here, newest first.': 'Le risposte date in Casi compaiono qui, dalla più recente.',
  'Undo': 'Annulla',
  'Withdraw': 'Ritira',
  'Decision withdrawn': 'Decisione ritirata',
  'Could not undo the decision': 'Impossibile annullare la decisione',
  'Choose an answer, write one, or split': 'Scegli una risposta, scrivine una o dividi',
  'Choose a preset or write your own answer, not both': 'Scegli una risposta predefinita o scrivi la tua, non entrambe',
  'A split replaces the preset answers': 'La divisione sostituisce le risposte predefinite',
  'That answer is not one of the options': 'Questa risposta non è tra le opzioni',
  'At most 2000 characters': 'Al massimo 2000 caratteri',
  'Set the timing on each part of the split': 'Imposta la competenza su ciascuna parte della divisione',
  'The split is empty': 'La divisione è vuota',
  'Choose percentage or amount': 'Scegli percentuale o importo',
  'A split needs at least 2 parts': 'Una divisione richiede almeno 2 parti',
  'At most 4 parts': 'Al massimo 4 parti',
  'Every part needs a positive share': 'Ogni parte deve avere una quota positiva',
  'Every part needs a report line': 'Ogni parte deve avere una voce di report',
  'Every part needs a business unit': 'Ogni parte deve avere una business unit',
  'Custom PV share must be between 0 and 100': 'La quota PV personalizzata deve essere tra 0 e 100',
  'The parts must add up to 100%': 'Le parti devono sommare al 100%',
  'The parts must add up to the total': 'Le parti devono sommare al totale',
  'Unknown timing': 'Competenza sconosciuta',
  'Choose the month': 'Scegli il mese',
  'Choose the period dates': 'Scegli le date del periodo',
  'The period ends before it starts': 'Il periodo finisce prima di iniziare',
  'Use percentages to apply a split to several cases': 'Usa le percentuali per applicare una divisione a più casi',
  'Similar cases can only be included for the whole case': "I casi simili si possono includere solo per l'intero caso",
  'Some movements are not in this case; refresh and try again': 'Alcuni movimenti non sono in questo caso; aggiorna e riprova',
  'Choose exactly one movement': 'Scegli esattamente un movimento',
  'Case not found': 'Caso non trovato',
  'Select at least one case': 'Seleziona almeno un caso',
  'Some cases no longer exist; refresh and try again': 'Alcuni casi non esistono più; aggiorna e riprova',
  'Choose a month': 'Scegli un mese',
  'Unknown scope': 'Ambito sconosciuto',
  'Missing case': 'Caso mancante',
  'Yes': 'Sì',
  'No': 'No',
  'Reopened': 'Riaperto',
  '{n} decided · being applied': '{n} decisi · in applicazione',
  '{n} movements reopened': '{n} movimenti riaperti',
  'Decided · being applied': 'Deciso · in applicazione',
  'History': 'Cronologia',
  'Reason (optional)': 'Motivo (facoltativo)',
  'Reopen case': 'Riapri il caso',
  'Reopen {n} reviewed movements': 'Riapri {n} movimenti revisionati',
  'decision applied': 'decisione applicata',
  '{n} done cases': '{n} casi completati',
  'A new decision will ask the bookkeeping to undo this one.': 'Una nuova decisione chiederà alla contabilità di annullare questa.',
  'Applied · {when}': 'Applicata · {when}',
  'Asked to put it back as it was before': 'Richiesto di ripristinare com’era prima',
  'Change this decision': 'Cambia questa decisione',
  'Decided by {name} · {when}': 'Decisa da {name} · {when}',
  'No decisions yet.': 'Ancora nessuna decisione.',
  'Put it back as before': 'Ripristina com’era',
  'Put it back as it was before': 'Ripristina com’era prima',
  'Replaced by decision #{id}': 'Sostituita dalla decisione #{id}',
  'Replaces decision #{id}': 'Sostituisce la decisione #{id}',
  'The bookkeeping asked for more information · {when}': 'La contabilità ha chiesto più informazioni · {when}',
  'The decision will be withdrawn; it stays in the history.': 'La decisione sarà ritirata; resta nella cronologia.',
  'Undoes decision #{id}': 'Annulla la decisione #{id}',
  'Withdrawn by {name} · {when}': 'Ritirata da {name} · {when}',
  'All decisions': 'Tutte le decisioni',
  'Already reopened': 'Già riaperto',
  'Bulk approvals': 'Approvazioni in blocco',
  'Decision #{id} and its history': 'Decisione #{id} e la sua cronologia',
  'Each bulk approval can be undone as a whole: its movements go back to do.': 'Ogni approvazione in blocco si può annullare per intero: i suoi movimenti tornano da fare.',
  'Full history': 'Cronologia completa',
  'No bulk approvals yet.': 'Ancora nessuna approvazione in blocco.',
  'Undo this batch': 'Annulla questo blocco',
  '{n} movements go back to do.': '{n} movimenti tornano da fare.',
  '{n} still reviewed': '{n} ancora revisionati',
  'Decisions, newest first': 'Decisioni, dalla più recente',
  'Put it back to do. The comment is kept as the reason.': 'Rimettilo da fare. Il commento resta come motivo.',
  'Reopen': 'Riapri',
  'Change it anyway': 'Modifica comunque',
  'Months': 'Mesi',
  'Changes the treatment: your decision is the approval; the bookkeeping applies it.': 'Cambia il trattamento: la tua decisione è l’approvazione; la contabilità la applica.',
  'Changing your earlier decision · the old one stays in the history': 'Stai cambiando la decisione precedente · quella vecchia resta nella cronologia',
  'The bookkeeping needs more information': 'La contabilità ha bisogno di più informazioni',
  'Bulk approval #{id}': 'Approvazione in blocco #{id}',
  'By decision #{id}': 'Per decisione #{id}',
  'This month is already published on the site. The change will alter published numbers once applied.': 'Questo mese è già pubblicato sul sito. La modifica cambierà i numeri pubblicati una volta applicata.',
  'Could not undo the batch': 'Impossibile annullare il blocco',
  'Could not reopen the case': 'Impossibile riaprire il caso',
  'Could not open the decision': 'Impossibile aprire la decisione',
  'This decision has no case to answer again': 'Questa decisione non ha un caso a cui rispondere di nuovo',
  'Unknown batch': 'Blocco sconosciuto',
  'This case has no movements': 'Questo caso non ha movimenti',
  'This decision was already withdrawn': 'Questa decisione è già stata ritirata',
  'This decision changed in the meantime; refresh and try again': 'Questa decisione è cambiata nel frattempo; aggiorna e riprova',
  'Could not check which months are published. Please retry.': 'Impossibile verificare quali mesi sono pubblicati. Riprova.',
  'Choose a case, movement or decision': 'Scegli un caso, un movimento o una decisione',
  'Unknown decision': 'Decisione sconosciuta',
  'Change cancelled': 'Modifica annullata',
  // Workload strip (task names come from the view in English and are not translated)
  'Workload': 'Carico di lavoro',
  'Hours needed': 'Ore necessarie',
  'Hours done': 'Ore fatte',
  'Hours left': 'Ore rimanenti',
  'Calculated hours, not measured': 'Ore calcolate, non misurate',
  'Workload not available': 'Carico di lavoro non disponibile',
  'No workload data yet.': 'Nessun dato sul carico di lavoro.',
  'Show workload detail': 'Mostra il dettaglio del carico di lavoro',
  'Hide workload detail': 'Nascondi il dettaglio del carico di lavoro',
  'Tasks in {month}': 'Attività di {month}',
  'Task': 'Attività',
  'Units done / needed': 'Unità fatte / necessarie',
  'Minutes per unit': 'Minuti per unità',
  'No task detail for this month.': 'Nessun dettaglio attività per questo mese.',
  // Read-only Invoices and Preview
  'Invoices': 'Fatture',
  'Preview': 'Anteprima',
  'Updated {time}': 'Aggiornato alle {time}',
  'Refresh': 'Aggiorna',
  'Loading': 'Caricamento',
  'All months': 'Tutti i mesi',
  'In the journal': 'In prima nota',
  'Not in the journal yet': 'Non ancora in prima nota',
  'Amount differs': 'Importo diverso',
  'Unknown': 'Sconosciuto',
  '1 invoice': '1 fattura',
  '{n} invoices': '{n} fatture',
  '{n} in the journal': '{n} in prima nota',
  '{n} not yet': '{n} non ancora',
  '{n} differ': '{n} con importo diverso',
  'Supplier invoices received and whether each one is already in the accountant’s journal. Read-only.': 'Fatture fornitori ricevute e se ciascuna è già nella prima nota del commercialista. Sola lettura.',
  'Could not load the invoices.': 'Impossibile caricare le fatture.',
  'Could not load this invoice.': 'Impossibile caricare questa fattura.',
  'Could not load the preview.': "Impossibile caricare l'anteprima.",
  'Search supplier or document number': 'Cerca fornitore o numero documento',
  'Supplier or document number': 'Fornitore o numero documento',
  'Supplier': 'Fornitore',
  'Journal month': 'Mese in prima nota',
  'Credit note': 'Nota di credito',
  'No invoices match these filters': 'Nessuna fattura corrisponde a questi filtri',
  'Try removing a filter.': 'Prova a togliere un filtro.',
  'Invoice details': 'Dettagli fattura',
  'Supplier invoice': 'Fattura fornitore',
  'Total incl. VAT': 'Totale IVA inclusa',
  'Supplier VAT number': 'Partita IVA fornitore',
  'Document type': 'Tipo documento',
  'Document number': 'Numero documento',
  'Document date': 'Data documento',
  'Competence': 'Competenza',
  'Batch': 'Lotto',
  'Match status': 'Stato abbinamento',
  'Source file': 'File di origine',
  'Proposed treatment': 'Trattamento proposto',
  'How this invoice is expected to reach the management P&L until it is in the journal.': 'Come si prevede che questa fattura entri nel P&L gestionale finché non è in prima nota.',
  'Confirmed': 'Confermato',
  'Proposed': 'Proposto',
  'Question': 'Domanda',
  'Preview, not published. Includes estimates.': 'Anteprima, non pubblicata. Include stime.',
  'Pallacanestro Varese only. Each month adds invoices not in the journal yet and estimates to the management ledger, compared with the budget.': 'Solo Pallacanestro Varese. Ogni mese somma al libro gestionale le fatture non ancora in prima nota e le stime, a confronto con il budget.',
  'Revenue': 'Ricavi',
  'Costs': 'Costi',
  'Budget EBITDA': 'EBITDA a budget',
  'Difference': 'Differenza',
  'No preview data yet.': "Nessun dato per l'anteprima.",
  'Completed months only': 'Solo mesi conclusi',
  'Difference: green is better for the club than the budget, red is worse.': 'Differenza: verde è meglio del budget per il club, rosso è peggio.',
  'Month in progress': 'Mese in corso',
  'Estimated': 'Stimato',
  'Estimates': 'Stime',
  'Management ledger': 'Libro gestionale',
  'Invoices not in the journal yet': 'Fatture non ancora in prima nota',
  'Ledger': 'Libro',
  'Actual': 'Effettivo',
  'Budget': 'Budget',
  'Cost of sales': 'Costo del venduto',
  'SG&A': 'SG&A',
  'Below EBITDA (not in EBITDA)': "Sotto l'EBITDA (non incluso)",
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
  unreviewed: 'Da revisionare', reviewed: 'Revisionato', changed_since_review: 'Modificato dopo la revisione', decided: 'In attesa di essere applicato da Claude',
};
const STATUS_EN: Record<string, string> = {
  unreviewed: 'Unreviewed', reviewed: 'Reviewed', changed_since_review: 'Changed since review', decided: 'Waiting to be applied by Claude',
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
