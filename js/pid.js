// Tabella dei PID OBD-II del modo 01 (SAE J1979).
// Ogni voce: nome, unità, n = byte di dati, f(b) = valore numerico, dec = decimali mostrati,
// testo(b) = descrizione per i PID che non sono un numero.

const pct = b => b[0] * 100 / 255;
const temp = b => b[0] - 40;
const trim = b => (b[0] - 128) * 100 / 128;
const w = b => b[0] * 256 + b[1];
const s16 = v => (v >= 32768 ? v - 65536 : v);

export const PID = {};
function def(pid, nome, unita, n, f, dec = 0, extra = {}) {
  PID[pid] = { pid, nome, unita, n, f, dec, ...extra };
}

const STATO_CARBURANTE = {
  1: 'Anello aperto (motore freddo)', 2: 'Anello chiuso (sonda lambda)',
  4: 'Anello aperto (carico o rilascio)', 8: 'Anello aperto (guasto)', 16: 'Anello chiuso con guasto sonda'
};
const STANDARD_OBD = {
  1: 'OBD-II (California)', 2: 'OBD (EPA)', 3: 'OBD e OBD-II', 4: 'OBD-I', 5: 'Nessuno standard OBD',
  6: 'EOBD (Europa)', 7: 'EOBD e OBD-II', 8: 'EOBD e OBD', 9: 'EOBD, OBD e OBD-II', 10: 'JOBD (Giappone)',
  11: 'JOBD e OBD-II', 12: 'JOBD e EOBD', 13: 'JOBD, EOBD e OBD-II', 17: 'EMD', 18: 'EMD+',
  19: 'HD OBD-C', 20: 'HD OBD', 21: 'WWH OBD', 23: 'HD EOBD-I', 24: 'HD EOBD-I N', 25: 'HD EOBD-II',
  26: 'HD EOBD-II N', 28: 'OBDBr-1', 29: 'OBDBr-2', 30: 'KOBD (Corea)', 31: 'IOBD I (India)',
  32: 'IOBD II (India)', 33: 'HD EOBD-IV'
};
export const TIPO_CARBURANTE = {
  0: 'Non indicato', 1: 'Benzina', 2: 'Metanolo', 3: 'Etanolo', 4: 'Diesel', 5: 'GPL', 6: 'Metano',
  7: 'Propano', 8: 'Elettrico', 9: 'Bifuel benzina', 10: 'Bifuel metanolo', 11: 'Bifuel etanolo',
  12: 'Bifuel GPL', 13: 'Bifuel metano', 14: 'Bifuel propano', 15: 'Bifuel elettrico',
  16: 'Bifuel benzina/elettrico', 17: 'Ibrido benzina', 18: 'Ibrido etanolo', 19: 'Ibrido diesel',
  20: 'Ibrido elettrico', 21: 'Ibrido misto', 22: 'Ibrido rigenerativo', 23: 'Bifuel diesel'
};

def('01', 'Stato spia e test di autodiagnosi', '', 4, null);
def('03', 'Stato sistema carburante', '', 2, null, 0, { testo: b => STATO_CARBURANTE[b[0]] || '—' });
def('04', 'Carico motore', '%', 1, pct, 0, { max: 100 });
def('05', 'Temperatura liquido raffreddamento', '°C', 1, temp, 0, { min: -40, max: 130, corto: 'Temperatura acqua' });
def('06', 'Correzione miscela breve (banco 1)', '%', 1, trim, 1);
def('07', 'Correzione miscela lunga (banco 1)', '%', 1, trim, 1);
def('08', 'Correzione miscela breve (banco 2)', '%', 1, trim, 1);
def('09', 'Correzione miscela lunga (banco 2)', '%', 1, trim, 1);
def('0A', 'Pressione carburante', 'kPa', 1, b => b[0] * 3);
def('0B', 'Pressione collettore aspirazione', 'kPa', 1, b => b[0], 0, { max: 255 });
def('0C', 'Giri motore', 'giri/min', 2, b => w(b) / 4, 0, { max: 8000 });
def('0D', 'Velocità', 'km/h', 1, b => b[0], 0, { max: 240 });
def('0E', 'Anticipo accensione', '°', 1, b => b[0] / 2 - 64, 1);
def('0F', 'Temperatura aria aspirata', '°C', 1, temp);
def('10', 'Flusso aria (MAF)', 'g/s', 2, b => w(b) / 100, 1);
def('11', 'Posizione farfalla', '%', 1, pct, 0, { max: 100 });
def('13', 'Sonde lambda presenti', '', 1, null, 0, { testo: b => sondePresenti13(b[0]) });
const SONDE = ['B1S1', 'B1S2', 'B1S3', 'B1S4', 'B2S1', 'B2S2', 'B2S3', 'B2S4'];
SONDE.forEach((s, i) => {
  const pid = (0x14 + i).toString(16).toUpperCase();
  def(pid, 'Sonda lambda ' + s + ' (tensione)', 'V', 2, b => b[0] / 200, 3);
});
def('1C', 'Standard OBD', '', 1, null, 0, { testo: b => STANDARD_OBD[b[0]] || 'Codice ' + b[0] });
def('1F', "Tempo dall'avviamento", 's', 2, w);
def('21', 'Km percorsi con spia accesa', 'km', 2, w);
def('22', 'Pressione rail (rispetto al collettore)', 'kPa', 2, b => w(b) * 0.079, 1);
def('23', 'Pressione carburante rail', 'bar', 2, b => w(b) * 10 / 100, 0);
for (let i = 0; i < 8; i++) {
  def((0x24 + i).toString(16).toUpperCase(), 'Sonda lambda larga banda ' + (i + 1) + ' (lambda)', 'λ', 4, b => w(b) * 2 / 65536, 3);
  def((0x34 + i).toString(16).toUpperCase(), 'Sonda lambda larga banda ' + (i + 1) + ' (lambda, corrente)', 'λ', 4, b => w(b) * 2 / 65536, 3);
}
def('2C', 'Comando valvola EGR', '%', 1, pct);
def('2D', 'Errore valvola EGR', '%', 1, trim, 1);
def('2E', 'Comando spurgo vapori carburante', '%', 1, pct);
def('2F', 'Livello carburante', '%', 1, pct, 0, { max: 100 });
def('30', 'Avviamenti a caldo da cancellazione codici', '', 1, b => b[0]);
def('31', 'Km da cancellazione codici', 'km', 2, w);
def('32', 'Pressione vapori serbatoio', 'Pa', 2, b => s16(w(b)) / 4, 1);
def('33', 'Pressione atmosferica', 'kPa', 1, b => b[0]);
def('3C', 'Temperatura catalizzatore B1S1', '°C', 2, b => w(b) / 10 - 40);
def('3D', 'Temperatura catalizzatore B2S1', '°C', 2, b => w(b) / 10 - 40);
def('3E', 'Temperatura catalizzatore B1S2', '°C', 2, b => w(b) / 10 - 40);
def('3F', 'Temperatura catalizzatore B2S2', '°C', 2, b => w(b) / 10 - 40);
def('42', 'Tensione centralina', 'V', 2, b => w(b) / 1000, 1);
def('43', 'Carico motore assoluto', '%', 2, b => w(b) * 100 / 255);
def('44', 'Lambda richiesto', 'λ', 2, b => w(b) * 2 / 65536, 3);
def('45', 'Posizione farfalla relativa', '%', 1, pct);
def('46', 'Temperatura esterna', '°C', 1, temp);
def('47', 'Posizione farfalla B', '%', 1, pct);
def('48', 'Posizione farfalla C', '%', 1, pct);
def('49', 'Posizione pedale acceleratore D', '%', 1, pct, 0, { max: 100 });
def('4A', 'Posizione pedale acceleratore E', '%', 1, pct);
def('4B', 'Posizione pedale acceleratore F', '%', 1, pct);
def('4C', 'Comando attuatore farfalla', '%', 1, pct);
def('4D', 'Minuti con spia accesa', 'min', 2, w);
def('4E', 'Minuti da cancellazione codici', 'min', 2, w);
def('51', 'Tipo di carburante', '', 1, null, 0, { testo: b => TIPO_CARBURANTE[b[0]] || 'Codice ' + b[0] });
def('52', 'Percentuale etanolo', '%', 1, pct);
def('53', 'Pressione assoluta vapori', 'kPa', 2, b => w(b) / 200, 1);
def('54', 'Pressione vapori', 'Pa', 2, b => s16(w(b)));
def('55', 'Correzione breve sonda posteriore (banco 1)', '%', 2, trim, 1);
def('56', 'Correzione lunga sonda posteriore (banco 1)', '%', 2, trim, 1);
def('57', 'Correzione breve sonda posteriore (banco 2)', '%', 2, trim, 1);
def('58', 'Correzione lunga sonda posteriore (banco 2)', '%', 2, trim, 1);
def('59', 'Pressione assoluta rail', 'bar', 2, b => w(b) * 10 / 100, 0);
def('5A', 'Posizione relativa pedale', '%', 1, pct);
def('5B', 'Carica batteria ibrida', '%', 1, pct, 0, { max: 100 });
def('5C', 'Temperatura olio motore', '°C', 1, temp, 0, { max: 150, corto: 'Temperatura olio' });
def('5D', 'Anticipo iniezione', '°', 2, b => w(b) / 128 - 210, 1);
def('5E', 'Consumo carburante (centralina)', 'L/h', 2, b => w(b) / 20, 1);
def('61', 'Coppia richiesta dal guidatore', '%', 1, b => b[0] - 125);
def('62', 'Coppia erogata', '%', 1, b => b[0] - 125);
def('63', 'Coppia di riferimento', 'Nm', 2, w);
def('67', 'Temperatura acqua (sensore 1)', '°C', 3, b => b[1] - 40);
def('68', 'Temperatura aria aspirata (sensore 1)', '°C', 7, b => b[1] - 40);
def('6F', 'Pressione ingresso compressore turbo', 'kPa', 3, b => b[1]);
def('70', 'Pressione di sovralimentazione richiesta', 'kPa', 10, b => w(b.slice(1)) / 32, 0);
def('73', 'Pressione gas di scarico', 'kPa', 5, b => w(b.slice(1)) / 100, 1);
def('7C', 'Temperatura filtro antiparticolato', '°C', 9, b => w(b.slice(1)) / 10 - 40);
def('78', 'Temperatura gas di scarico (sensore 1)', '°C', 9, b => w(b.slice(1)) / 10 - 40);
def('7A', 'Pressione differenziale DPF (banco 1)', 'kPa', 7, b => s16(w(b.slice(1))) / 100, 2);
def('7F', 'Tempo motore acceso totale', 'h', 13, b => ((b[1] << 24 >>> 0) + (b[2] << 16) + (b[3] << 8) + b[4]) / 3600, 0);
def('8E', 'Coppia di attrito motore', '%', 1, b => b[0] - 125);
def('A2', 'Carburante per iniezione (cilindro)', 'mg', 2, b => w(b) / 32, 1);
def('A4', 'Marcia inserita', '', 4, b => (b[0] & 2) ? (b[1] >> 4) : null);
def('A6', 'Contachilometri', 'km', 4, b => ((b[0] << 24 >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3]) / 10, 0);

function sondePresenti13(a) {
  return SONDE.filter((s, i) => a & (1 << i)).join(', ') || 'nessuna';
}

// PID che indicano quali altri PID sono disponibili.
export const PID_SUPPORTO = ['00', '20', '40', '60', '80', 'A0', 'C0'];

// PID numerici utili come grandezze (esclusi quelli descrittivi o di servizio).
export function pidNumerico(pid) {
  return PID[pid] && typeof PID[pid].f === 'function';
}

export const NOMI_PROTOCOLLO = {
  '0': 'Automatico', '1': 'SAE J1850 PWM (Ford)', '2': 'SAE J1850 VPW (GM)', '3': 'ISO 9141-2',
  '4': 'ISO 14230-4 KWP (avvio lento)', '5': 'ISO 14230-4 KWP (avvio veloce)',
  '6': 'ISO 15765-4 CAN 11 bit 500 kbaud', '7': 'ISO 15765-4 CAN 29 bit 500 kbaud',
  '8': 'ISO 15765-4 CAN 11 bit 250 kbaud', '9': 'ISO 15765-4 CAN 29 bit 250 kbaud'
};
