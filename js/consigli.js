// Consigli sui codici di errore: urgenza, se si può guidare, cause più probabili e cosa fare.
// Sono indicazioni generali per famiglia di codice: la diagnosi vera la fa l'officina.

const GUIDA = {
  alta: 'Meglio non guidare, o solo piano fino all\'officina più vicina.',
  media: 'Si può guidare con prudenza, ma fai controllare l\'auto entro pochi giorni.',
  bassa: 'Si può guidare: fai controllare al prossimo tagliando o quando puoi.'
};

// [condizione sul codice, urgenza, cause, cosa fare]
const n = c => parseInt(c.slice(1), 16);
const tra = (c, lettera, da, a) => c[0] === lettera && n(c) >= da && n(c) <= a;
const REGOLE = [
  [c => tra(c, 'P', 0x300, 0x300), 'alta', ['Candele consumate', 'Bobine di accensione', 'Iniettori sporchi o guasti', 'Perdite d\'aria dall\'aspirazione', 'Benzina di cattiva qualità'],
    'Mancate accensioni in più cilindri. Se la spia lampeggia, il catalizzatore si può danneggiare in poco tempo: fermati.'],
  [c => tra(c, 'P', 0x301, 0x30C), 'alta', ['Candela del cilindro indicato', 'Bobina del cilindro indicato (prova a scambiarla con un altro cilindro)', 'Iniettore', 'Compressione bassa (valvole, fasce)'],
    'Un cilindro non brucia bene. Se la spia lampeggia fermati: il carburante incombusto rovina il catalizzatore.'],
  [c => ['P0171', 'P0174'].includes(c), 'media', ['Perdite d\'aria (manicotti crepati, guarnizioni, valvola PCV)', 'Debimetro (MAF) sporco', 'Pompa o filtro carburante deboli', 'Iniettori sporchi'],
    'Miscela magra: entra più aria del previsto. Controlla i manicotti dell\'aspirazione e pulisci il debimetro con lo spray apposito.'],
  [c => ['P0172', 'P0175'].includes(c), 'media', ['Iniettore che gocciola', 'Pressione carburante troppo alta', 'Debimetro o sensore temperatura acqua sbagliati', 'Filtro aria intasato'],
    'Miscela grassa: arriva troppo carburante. Aumenta i consumi e sporca le candele.'],
  [c => tra(c, 'P', 0x420, 0x43F), 'bassa', ['Catalizzatore esaurito', 'Sonda lambda posteriore guasta', 'Perdite dallo scarico', 'Mancate accensioni passate'],
    'Il catalizzatore lavora poco. Non è urgente, ma alla revisione le emissioni potrebbero non passare.'],
  [c => tra(c, 'P', 0x130, 0x167), 'bassa', ['Sonda lambda guasta o vecchia', 'Cavi o connettore della sonda', 'Fusibile del riscaldatore', 'Perdite dallo scarico prima della sonda'],
    'Problema a una sonda lambda: i consumi possono salire. Di solito si sostituisce la sonda.'],
  [c => tra(c, 'P', 0x100, 0x104) || c === 'P0101', 'media', ['Debimetro (MAF) sporco o guasto', 'Filtro aria sporco o montato male', 'Perdite d\'aria dopo il debimetro', 'Connettore ossidato'],
    'Il sensore che misura l\'aria dà valori strani: l\'auto può perdere potenza. Prova a pulirlo con lo spray specifico.'],
  [c => tra(c, 'P', 0x105, 0x109), 'media', ['Sensore di pressione collettore (MAP)', 'Tubicino del sensore staccato o crepato', 'Perdite d\'aria'],
    'Il sensore di pressione nel collettore dà valori strani: possibili strappi e consumi alti.'],
  [c => tra(c, 'P', 0x110, 0x114), 'bassa', ['Sensore temperatura aria aspirata', 'Cavi o connettore'], 'Sensore poco importante per la sicurezza: si può guidare.'],
  [c => tra(c, 'P', 0x115, 0x119), 'media', ['Sensore temperatura acqua', 'Connettore ossidato', 'Livello liquido basso'],
    'La centralina non sa bene quanto è caldo il motore: controlla il livello del liquido di raffreddamento e la lancetta della temperatura.'],
  [c => c === 'P0128' || c === 'P0125', 'bassa', ['Termostato bloccato aperto', 'Sensore temperatura acqua'],
    'Il motore si scalda troppo lentamente: consumi più alti e riscaldamento debole. Di solito si cambia il termostato.'],
  [c => tra(c, 'P', 0x120, 0x124) || tra(c, 'P', 0x220, 0x229) || tra(c, 'P', 0x2135, 0x2138) || tra(c, 'P', 0x638, 0x638), 'alta', ['Corpo farfallato sporco o guasto', 'Sensore del pedale acceleratore', 'Cavi o connettore'],
    'Problema all\'acceleratore o alla farfalla: l\'auto può andare in modalità di emergenza (poca potenza). Guida con molta prudenza.'],
  [c => tra(c, 'P', 0x200, 0x20C) || tra(c, 'P', 0x261, 0x296), 'alta', ['Iniettore guasto', 'Cavi o connettore dell\'iniettore', 'Centralina'],
    'Problema a un iniettore: il motore può girare male e rovinarsi. Fai controllare presto.'],
  [c => c === 'P0087' || c === 'P0093' || tra(c, 'P', 0x190, 0x194), 'alta', ['Filtro carburante intasato', 'Pompa carburante debole', 'Regolatore o sensore pressione rail', 'Perdita di carburante'],
    'Pressione del carburante sbagliata: il motore può spegnersi o perdere potenza. Se senti odore di carburante fermati subito.'],
  [c => c === 'P0299', 'media', ['Manicotto del turbo staccato o forato', 'Valvola wastegate / geometria variabile bloccata', 'Turbina usurata', 'Intercooler forato'],
    'Il turbo soffia meno del previsto: poca potenza. Controlla i manicotti; evita di tirare le marce.'],
  [c => c === 'P0234' || c === 'P0235' || tra(c, 'P', 0x236, 0x23A) || tra(c, 'P', 0x2262, 0x2263), 'alta', ['Wastegate o attuatore bloccati', 'Sensore pressione turbo', 'Elettrovalvola del turbo'],
    'Pressione del turbo fuori controllo: rischio di danni al motore. Guida piano fino all\'officina.'],
  [c => tra(c, 'P', 0x325, 0x334), 'media', ['Sensore di battito', 'Benzina con pochi ottani', 'Cavi o connettore'],
    'La centralina riduce l\'anticipo per sicurezza: un po\' meno potenza. Usa benzina di buona qualità.'],
  [c => tra(c, 'P', 0x335, 0x349) || tra(c, 'P', 0x365, 0x369) || tra(c, 'P', 0x16, 0x19), 'alta', ['Sensore giri (albero motore) o asse a camme', 'Cinghia o catena di distribuzione allungata o saltata', 'Ruota fonica danneggiata'],
    'Problema ai sensori di giri o fasatura: il motore può spegnersi o non ripartire. Se è un problema di distribuzione il motore rischia danni gravi.'],
  [c => tra(c, 'P', 0x10, 0x15) || tra(c, 'P', 0x20, 0x25), 'media', ['Livello o qualità olio (olio vecchio o sbagliato)', 'Elettrovalvola della fasatura variabile', 'Catena di distribuzione allungata'],
    'Fasatura variabile fuori regola. Controlla subito il livello dell\'olio.'],
  [c => tra(c, 'P', 0x400, 0x409) || tra(c, 'P', 0x2413, 0x2413) || tra(c, 'P', 0x2457, 0x2457), 'media', ['Valvola EGR sporca o bloccata', 'Condotti EGR incrostati', 'Sensore di posizione EGR'],
    'Problema al ricircolo dei gas di scarico (EGR): possibili strappi, fumo e minimo irregolare.'],
  [c => tra(c, 'P', 0x440, 0x45F) || tra(c, 'P', 0x496, 0x499), 'bassa', ['Tappo del serbatoio chiuso male o guarnizione rovinata', 'Elettrovalvola di spurgo dei vapori', 'Tubi dei vapori crepati'],
    'Perdita nel circuito dei vapori di benzina. Prima di tutto controlla che il tappo del serbatoio sia chiuso bene (fino al clic).'],
  [c => tra(c, 'P', 0x2002, 0x2002) || tra(c, 'P', 0x2452, 0x2463) || tra(c, 'P', 0x244A, 0x244B) || c === 'P1490', 'media', ['Filtro antiparticolato (DPF) intasato', 'Troppi tragitti brevi in città', 'Sensore di pressione differenziale', 'Problemi di rigenerazione'],
    'Il filtro antiparticolato è pieno o non si pulisce. Spesso basta 20–30 minuti di strada extraurbana a velocità costante (2.500 giri). Se resta, va in officina.'],
  [c => tra(c, 'P', 0x380, 0x384) || tra(c, 'P', 0x670, 0x684), 'bassa', ['Candelette di preriscaldamento', 'Centralina delle candelette'],
    'Candelette del diesel: l\'avviamento a freddo può essere difficile. Non è urgente d\'estate.'],
  [c => tra(c, 'P', 0x500, 0x503), 'media', ['Sensore velocità veicolo', 'Sensore ABS (su molte auto la velocità arriva dall\'ABS)'],
    'La centralina non legge la velocità: tachimetro, cruise control o cambio possono funzionare male.'],
  [c => tra(c, 'P', 0x505, 0x509), 'bassa', ['Corpo farfallato o valvola del minimo sporchi', 'Perdite d\'aria'], 'Minimo irregolare: spesso basta pulire il corpo farfallato.'],
  [c => tra(c, 'P', 0x560, 0x563) || tra(c, 'P', 0x620, 0x625), 'media', ['Batteria debole', 'Alternatore o regolatore', 'Morsetti ossidati o allentati'],
    'Tensione di bordo fuori norma. Fai controllare batteria e alternatore (puoi usare il test della batteria nella scheda Auto).'],
  [c => tra(c, 'P', 0x600, 0x61F) || tra(c, 'P', 0x630, 0x637), 'alta', ['Centralina motore', 'Alimentazione o massa della centralina', 'Software'],
    'Errore interno della centralina: va controllata in officina.'],
  [c => tra(c, 'P', 0x217, 0x218) || c === 'P0217', 'alta', ['Liquido di raffreddamento basso', 'Ventola o termostato guasti', 'Pompa dell\'acqua'],
    'Motore surriscaldato: fermati e spegni. Non aprire il tappo del radiatore a motore caldo.'],
  [c => tra(c, 'P', 0x520, 0x524), 'alta', ['Livello olio basso', 'Sensore pressione olio', 'Pompa olio'],
    'Possibile pressione dell\'olio bassa: fermati e controlla il livello. Senza olio il motore si rompe in pochi minuti.'],
  [c => tra(c, 'P', 0x700, 0x7FF) || tra(c, 'P', 0x900, 0x9FF), 'media', ['Olio del cambio basso o vecchio', 'Elettrovalvole del cambio automatico', 'Sensori del cambio'],
    'Problema al cambio (automatico o robotizzato): possibili cambiate brusche o modalità di emergenza. Evita sforzi e fai controllare.'],
  [c => tra(c, 'P', 0x460, 0x464), 'bassa', ['Galleggiante del serbatoio', 'Cavi o connettore'], 'L\'indicatore del carburante può sbagliare: tieni conto dei km fatti.'],
  [c => c[0] === 'U', 'media', ['Una centralina non comunica (batteria debole, fusibile, connettore)', 'Cavi della rete CAN danneggiati'],
    'Le centraline non riescono a parlarsi. Spesso compare dopo una batteria scarica: se resta, va controllato.'],
  [c => c[0] === 'C', 'media', ['Sensore ABS di una ruota sporco o guasto', 'Anello dentato del mozzo', 'Cavi del sensore'],
    'Problema a ABS o controllo di stabilità: i freni funzionano, ma senza ABS. Frena con più anticipo, soprattutto sul bagnato.'],
  [c => c[0] === 'B', 'media', ['Airbag, cinture, clima o centralina carrozzeria', 'Connettori sotto i sedili'],
    'Errore della carrozzeria. Se riguarda gli airbag (spia airbag accesa) fallo controllare presto: in un incidente potrebbero non aprirsi.']
];

export function consiglioDTC(codice) {
  for (const [cond, urgenza, cause, cosaFare] of REGOLE) {
    if (cond(codice)) return { urgenza, guida: GUIDA[urgenza], cause, cosaFare };
  }
  const urgenza = 'media';
  return { urgenza, guida: GUIDA[urgenza], cause: ['Cerca il codice insieme alla marca e al modello dell\'auto'], cosaFare: 'Codice meno comune: fallo leggere in officina con lo strumento della casa.' };
}

export const NOMI_URGENZA = { alta: 'Urgenza alta', media: 'Urgenza media', bassa: 'Urgenza bassa' };
