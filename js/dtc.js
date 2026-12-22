// Codici di errore OBD-II (SAE J2012): decodifica e descrizioni in italiano.

export function decodificaDTC(h4) {
  const n = parseInt(h4, 16);
  return 'PCBU'[n >> 14] + ((n >> 12) & 3) + h4.slice(1).toUpperCase();
}

const D = {};
const metti = (codice, testo) => { D[codice] = testo; };
const hex = n => n.toString(16).toUpperCase().padStart(4, '0');

// Famiglie di sensori con i cinque codici classici.
const CINQUE = ['circuito guasto', 'valori fuori norma / prestazioni', 'segnale basso', 'segnale alto', 'segnale intermittente'];
[
  [0x100, 'Sensore flusso aria (MAF)'], [0x105, 'Sensore pressione collettore (MAP)'],
  [0x110, 'Sensore temperatura aria aspirata'], [0x115, 'Sensore temperatura acqua'],
  [0x120, 'Sensore posizione farfalla/pedale A'], [0x180, 'Sensore temperatura carburante A'],
  [0x190, 'Sensore pressione carburante rail'], [0x195, 'Sensore temperatura olio motore'],
  [0x220, 'Sensore posizione farfalla/pedale B'], [0x235, 'Sensore pressione turbo A'],
  [0x325, 'Sensore di battito 1 (banco 1)'], [0x330, 'Sensore di battito 2 (banco 2)'],
  [0x335, 'Sensore albero motore (giri)'], [0x340, 'Sensore asse a camme A (banco 1)'],
  [0x345, 'Sensore asse a camme A (banco 2)'], [0x460, 'Sensore livello carburante'],
  [0x470, 'Sensore pressione gas di scarico'], [0x520, 'Sensore/interruttore pressione olio']
].forEach(([base, nome]) => CINQUE.forEach((s, i) => metti('P' + hex(base + i), nome + ': ' + s)));

// Sonde lambda.
const LAMBDA = ['circuito guasto', 'tensione bassa', 'tensione alta', 'risposta lenta', 'nessuna attività', 'riscaldatore guasto'];
[[0x130, 'B1S1'], [0x136, 'B1S2'], [0x142, 'B1S3'], [0x150, 'B2S1'], [0x156, 'B2S2'], [0x162, 'B2S3']]
  .forEach(([base, s]) => LAMBDA.forEach((t, i) => metti('P' + hex(base + i), 'Sonda lambda ' + s + ': ' + t)));

for (let c = 1; c <= 12; c++) {
  metti('P' + hex(0x200 + c), 'Iniettore cilindro ' + c + ': circuito guasto');
  metti('P' + hex(0x300 + c), 'Mancata accensione nel cilindro ' + c);
  metti('P' + hex(0x350 + c), 'Bobina di accensione cilindro ' + c + ': circuito guasto');
}
for (let c = 1; c <= 8; c++) metti('P' + hex(0x670 + c), 'Candeletta cilindro ' + c + ': circuito guasto');

const ELENCO = `
P0010|Attuatore fasatura variabile aspirazione (banco 1): circuito
P0011|Fasatura asse a camme aspirazione (banco 1): troppo anticipata o prestazioni
P0012|Fasatura asse a camme aspirazione (banco 1): troppo ritardata
P0013|Attuatore fasatura variabile scarico (banco 1): circuito
P0014|Fasatura asse a camme scarico (banco 1): troppo anticipata o prestazioni
P0015|Fasatura asse a camme scarico (banco 1): troppo ritardata
P0016|Correlazione albero motore / asse a camme (banco 1, sensore A): possibile cinghia o catena fuori fase
P0017|Correlazione albero motore / asse a camme (banco 1, sensore B)
P0018|Correlazione albero motore / asse a camme (banco 2, sensore A)
P0019|Correlazione albero motore / asse a camme (banco 2, sensore B)
P0020|Attuatore fasatura variabile aspirazione (banco 2): circuito
P0021|Fasatura asse a camme aspirazione (banco 2): troppo anticipata
P0022|Fasatura asse a camme aspirazione (banco 2): troppo ritardata
P0030|Riscaldatore sonda lambda B1S1: circuito di comando
P0031|Riscaldatore sonda lambda B1S1: circuito basso
P0032|Riscaldatore sonda lambda B1S1: circuito alto
P0036|Riscaldatore sonda lambda B1S2: circuito di comando
P0037|Riscaldatore sonda lambda B1S2: circuito basso
P0038|Riscaldatore sonda lambda B1S2: circuito alto
P0040|Sonde lambda scambiate tra banco 1 e banco 2
P0045|Attuatore del turbo: circuito guasto
P0046|Attuatore del turbo: prestazioni
P0047|Attuatore del turbo: circuito basso
P0048|Attuatore del turbo: circuito alto
P0068|Correlazione tra MAP, MAF e posizione farfalla
P0069|Correlazione tra pressione collettore e pressione atmosferica
P0087|Pressione carburante nel rail troppo bassa
P0088|Pressione carburante nel rail troppo alta
P0089|Regolatore pressione carburante: prestazioni
P0090|Regolatore pressione carburante: circuito guasto
P0093|Perdita di carburante rilevata (grande)
P0094|Perdita di carburante rilevata (piccola)
P0097|Sensore temperatura aria aspirata 2: segnale basso
P0098|Sensore temperatura aria aspirata 2: segnale alto
P0101|Sensore flusso aria (MAF): valori fuori norma (sensore sporco o presa d'aria)
P0106|Sensore pressione collettore (MAP): valori fuori norma
P0116|Sensore temperatura acqua: valori fuori norma
P0121|Sensore posizione farfalla A: valori fuori norma
P0125|Temperatura acqua insufficiente per il controllo della miscela
P0128|Termostato: il motore non raggiunge la temperatura (termostato bloccato aperto?)
P0170|Correzione carburante (banco 1): guasto
P0171|Miscela troppo magra (banco 1): possibile presa d'aria, sensore MAF sporco o pressione carburante bassa
P0172|Miscela troppo ricca (banco 1)
P0173|Correzione carburante (banco 2): guasto
P0174|Miscela troppo magra (banco 2)
P0175|Miscela troppo ricca (banco 2)
P0200|Iniettori: circuito guasto
P0217|Motore surriscaldato
P0218|Cambio surriscaldato
P0219|Fuorigiri del motore
P0230|Pompa carburante: circuito primario
P0234|Turbo: sovralimentazione eccessiva
P0243|Elettrovalvola wastegate turbo A: circuito
P0263|Cilindro 1: contributo/bilanciamento
P0299|Turbo: sovralimentazione insufficiente (perdita sul circuito aria, valvola o turbina)
P0300|Mancate accensioni su più cilindri o casuali
P0380|Candelette di preriscaldamento (circuito A): guasto
P0381|Spia candelette: circuito guasto
P0382|Candelette di preriscaldamento (circuito B): guasto
P0400|Ricircolo gas di scarico (EGR): flusso anomalo
P0401|Ricircolo gas di scarico (EGR): flusso insufficiente (valvola o condotti intasati)
P0402|Ricircolo gas di scarico (EGR): flusso eccessivo
P0403|Valvola EGR: circuito guasto
P0404|Valvola EGR: prestazioni
P0405|Sensore posizione valvola EGR: segnale basso
P0406|Sensore posizione valvola EGR: segnale alto
P0410|Sistema aria secondaria: guasto
P0411|Sistema aria secondaria: flusso errato
P0420|Catalizzatore (banco 1): efficienza sotto la soglia
P0421|Catalizzatore (banco 1): riscaldamento insufficiente
P0430|Catalizzatore (banco 2): efficienza sotto la soglia
P0431|Catalizzatore (banco 2): riscaldamento insufficiente
P0440|Sistema vapori carburante (EVAP): guasto
P0441|Sistema vapori carburante: flusso di spurgo errato
P0442|Sistema vapori carburante: piccola perdita (controlla il tappo del serbatoio)
P0443|Valvola di spurgo vapori: circuito guasto
P0446|Ventilazione sistema vapori: circuito guasto
P0449|Valvola di ventilazione vapori: circuito guasto
P0451|Sensore pressione serbatoio: prestazioni
P0452|Sensore pressione serbatoio: segnale basso
P0453|Sensore pressione serbatoio: segnale alto
P0455|Sistema vapori carburante: grande perdita (controlla il tappo del serbatoio)
P0456|Sistema vapori carburante: perdita molto piccola
P0457|Sistema vapori carburante: tappo serbatoio allentato o mancante
P0480|Ventola di raffreddamento 1: circuito guasto
P0481|Ventola di raffreddamento 2: circuito guasto
P0489|Valvola EGR: circuito di comando basso
P0490|Valvola EGR: circuito di comando alto
P0500|Sensore velocità veicolo: guasto
P0501|Sensore velocità veicolo: prestazioni
P0503|Sensore velocità veicolo: segnale intermittente
P0505|Controllo del minimo: guasto
P0506|Minimo più basso del previsto
P0507|Minimo più alto del previsto (possibile presa d'aria)
P0524|Pressione olio motore troppo bassa
P0530|Sensore pressione gas climatizzatore: circuito guasto
P0560|Tensione impianto elettrico: guasto
P0561|Tensione impianto elettrico instabile
P0562|Tensione impianto elettrico bassa (batteria o alternatore)
P0563|Tensione impianto elettrico alta
P0571|Interruttore pedale freno A: circuito
P0600|Comunicazione interna della centralina: guasto
P0601|Centralina: errore di memoria (checksum)
P0602|Centralina: errore di programmazione
P0603|Centralina: memoria permanente (KAM) guasta
P0604|Centralina: memoria RAM guasta
P0605|Centralina: memoria ROM guasta
P0606|Centralina: processore guasto
P0607|Centralina: prestazioni
P0615|Relè motorino di avviamento: circuito
P0620|Alternatore: circuito di comando
P0625|Alternatore: circuito di eccitazione basso
P0627|Pompa carburante: circuito di comando
P0641|Tensione di riferimento sensori A: circuito
P0650|Spia motore (MIL): circuito guasto
P0651|Tensione di riferimento sensori B: circuito
P0670|Centralina candelette: circuito guasto
P0700|Guasto al cambio automatico (leggere la centralina del cambio)
P0705|Sensore posizione leva del cambio: circuito
P0715|Sensore velocità turbina del cambio: circuito
P0720|Sensore velocità uscita del cambio: circuito
P0730|Cambio: rapporto errato
P0740|Frizione del convertitore di coppia: circuito
P0750|Elettrovalvola cambio A: guasto
P0755|Elettrovalvola cambio B: guasto
P0760|Elettrovalvola cambio C: guasto
P2002|Filtro antiparticolato DPF (banco 1): efficienza sotto la soglia
P2003|Filtro antiparticolato DPF (banco 2): efficienza sotto la soglia
P2031|Sensore temperatura gas di scarico (banco 1, sensore 2): circuito
P2032|Sensore temperatura gas di scarico (banco 1, sensore 2): segnale basso
P2033|Sensore temperatura gas di scarico (banco 1, sensore 2): segnale alto
P203F|Livello AdBlue troppo basso
P20B9|Riscaldatore AdBlue: circuito
P20E8|Pressione AdBlue troppo bassa
P20EE|Catalizzatore SCR (AdBlue): efficienza sotto la soglia
P2096|Correzione dopo il catalizzatore troppo magra (banco 1)
P2097|Correzione dopo il catalizzatore troppo ricca (banco 1)
P2100|Motorino farfalla: circuito aperto
P2101|Motorino farfalla: prestazioni
P2106|Farfalla in modalità di emergenza (potenza limitata)
P2111|Farfalla bloccata aperta
P2112|Farfalla bloccata chiusa
P2119|Corpo farfallato: prestazioni
P2122|Sensore pedale acceleratore D: segnale basso
P2123|Sensore pedale acceleratore D: segnale alto
P2127|Sensore pedale acceleratore E: segnale basso
P2128|Sensore pedale acceleratore E: segnale alto
P2135|Sensori posizione farfalla A/B: valori non coerenti
P2138|Sensori pedale acceleratore D/E: valori non coerenti
P2181|Sistema di raffreddamento: prestazioni
P2187|Miscela troppo magra al minimo (banco 1)
P2188|Miscela troppo ricca al minimo (banco 1)
P2195|Sonda lambda B1S1: segnale bloccato su magro
P2196|Sonda lambda B1S1: segnale bloccato su ricco
P2200|Sensore NOx (banco 1): circuito
P2263|Sistema di sovralimentazione turbo: prestazioni
P2279|Presa d'aria nel collettore di aspirazione
P2293|Regolatore pressione carburante 2: prestazioni
P2413|Sistema EGR: prestazioni
P242F|Filtro antiparticolato DPF: accumulo di cenere (da sostituire o pulire)
P2452|Sensore pressione differenziale DPF: circuito
P2453|Sensore pressione differenziale DPF: prestazioni
P2454|Sensore pressione differenziale DPF: segnale basso
P2455|Sensore pressione differenziale DPF: segnale alto
P2458|Rigenerazione DPF: durata eccessiva
P2459|Rigenerazione DPF: troppo frequente
P2463|Filtro antiparticolato DPF: troppa fuliggine accumulata (serve una rigenerazione)
P2563|Sensore posizione turbo: prestazioni
P2BAD|Emissioni NOx eccessive
U0001|Rete CAN ad alta velocità: guasto
U0073|Rete CAN delle centraline: bus spento
U0100|Comunicazione persa con la centralina motore
U0101|Comunicazione persa con la centralina del cambio
U0121|Comunicazione persa con la centralina ABS
U0140|Comunicazione persa con la centralina carrozzeria
U0151|Comunicazione persa con la centralina airbag
U0155|Comunicazione persa con il quadro strumenti
U0164|Comunicazione persa con la centralina del clima
U0401|Dati non validi dalla centralina motore
U0415|Dati non validi dalla centralina ABS
C0035|Sensore velocità ruota anteriore sinistra
C0040|Sensore velocità ruota anteriore destra
C0045|Sensore velocità ruota posteriore sinistra
C0050|Sensore velocità ruota posteriore destra
C0110|Motore pompa ABS: circuito
C0121|Relè elettrovalvole ABS: circuito
B0001|Airbag guidatore (stadio 1): circuito
B0002|Airbag guidatore (stadio 2): circuito
B0010|Airbag passeggero (stadio 1): circuito
P0196|Sensore temperatura olio motore: valori non plausibili
P0197|Sensore temperatura olio motore: segnale basso
P0198|Sensore temperatura olio motore: segnale alto
P0460|Sensore livello carburante: circuito guasto
P0461|Sensore livello carburante: valori non plausibili
P0462|Sensore livello carburante: segnale basso
P0463|Sensore livello carburante: segnale alto
P0520|Sensore pressione olio motore: circuito guasto
P0521|Sensore pressione olio motore: valori non plausibili
P0522|Sensore pressione olio motore: segnale basso
P0523|Sensore pressione olio motore: segnale alto
P2264|Sensore acqua nel gasolio: circuito guasto
P2269|Acqua nel gasolio: scaricare l'acqua dal filtro del gasolio
P250A|Sensore livello olio motore: circuito guasto
P250F|Livello olio motore troppo basso
P2560|Livello liquido di raffreddamento basso
`;
ELENCO.trim().split('\n').forEach(r => { const [c, t] = r.split('|'); metti(c.trim(), t.trim()); });

const GRUPPI_P = {
  P00: 'Aria, carburante ed emissioni', P01: 'Dosaggio aria e carburante', P02: 'Iniettori e dosaggio carburante',
  P03: 'Accensione e mancate accensioni', P04: 'Controllo emissioni', P05: 'Velocità, minimo e ingressi',
  P06: 'Centralina e uscite', P07: 'Cambio', P08: 'Cambio', P09: 'Cambio', P0A: 'Sistema ibrido',
  P2: 'Motore (codice generico)', P3: 'Motore (codice generico)', P1: 'Codice specifico della casa (motore)'
};

export function descriviDTC(codice) {
  if (D[codice]) return D[codice];
  const l = codice[0], casa = codice[1] === '1' || codice[1] === '3';
  if (l === 'P') return 'Motore/cambio — ' + (GRUPPI_P[codice.slice(0, 3)] || GRUPPI_P[codice.slice(0, 2)] || 'codice generico');
  if (l === 'C') return 'Telaio (freni, ABS, sterzo, sospensioni)' + (casa ? ' — codice specifico della casa' : '');
  if (l === 'B') return 'Carrozzeria (airbag, clima, luci, porte)' + (casa ? ' — codice specifico della casa' : '');
  return 'Rete di comunicazione tra le centraline' + (casa ? ' — codice specifico della casa' : '');
}

export function numeroDescrizioni() { return Object.keys(D).length; }
