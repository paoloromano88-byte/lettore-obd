// Adattatore simulato per «Prova senza auto»: risponde come un ELM327 su CAN 11 bit.
import { registra } from './registro.js?v=3.5.5';
import { PID } from './pid.js?v=3.5.5';

const hx = (v, n = 1) => {
  v = Math.max(0, Math.round(v));
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(Math.floor(v / 2 ** (8 * i)) & 255);
  return out;
};
const testoHex = byte => byte.map(x => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const ascii = s => [...s].map(c => c.charCodeAt(0));

// Centraline inventate per provare «Tutte le centraline» senza auto (nomi e codici di fantasia).
const CENTRALINE_DEMO = {
  '7E0': { risposta: '7E8', dati: { F197: 'MOTORE DEMO', F18A: 'FORNITORE A', F187: '0000000001', F190: 'ZFA312000L1234567', F195: '1.2.3' },
    dtc: [[0x01, 0x71, 0x00, 0x09], [0x04, 0x20, 0x00, 0x08]] },
  '7E1': { risposta: '7E9', dati: { F197: 'CAMBIO DEMO', F18A: 'FORNITORE B', F187: '0000000002' }, dtc: [] },
  '740': { risposta: '748', dati: { F197: 'QUADRO DEMO', F187: '0000000003', F195: '4.5' },
    dtc: [[0x90, 0x12, 0x13, 0x08], [0xD1, 0x23, 0x87, 0x2F]] },
  '7E5': { risposta: '7ED', dati: {}, dtc: [[0xD1, 0xBE, 0x92, 0x08]] },
  '4B0': { risposta: '5B0', dati: { F18C: '246901050110', F190: 'ZFA312000L1234567' }, dtc: [[0x51, 0x23, 0x00, 0x08]] },
  'DA28F1': { risposta: '18DAF128', dati: { F18C: 'b3Ba', F190: 'ZFA312000L1234567' }, dtc: [] },
  '7A0': { risposta: '7A8', kwp: true, dati: { 86: 'CLIMA DEMO KWP', 87: 'HW 01 SW 02' }, dtc: [[0x91, 0x40, 0, 0x20]] }
};

export class TrasportoDemo {
  constructor() {
    this.tipo = 'demo';
    this.inizio = Date.now();
    this.errori = { '03': ['0171', '0420'], '07': ['0301'], '0A': ['0420'] };
    this.supportati = ['01', '03', '04', '05', '06', '07', '0B', '0C', '0D', '0E', '0F', '10', '11', '13', '14', '15',
      '1C', '1F', '21', '2F', '30', '31', '33', '3C', '42', '46', '49', '4D', '4E', '51', '5C', 'A6'];
    this.km = 87654.3;
    this.ultimo = Date.now();
    this.passo = '';
  }
  // Prova del filtro antiparticolato: temperatura che sale come in una rigenerazione e poi scende.
  simulaRigenerazione(durataMs = 40000) {
    ['7A', '7C'].forEach(p => { if (!this.supportati.includes(p)) this.supportati.push(p); });
    this.rigenerazione = { inizio: Date.now(), fine: Date.now() + durataMs };
  }
  tempDPF() {
    const r = this.rigenerazione;
    if (!r) return 260;
    const ora = Date.now();
    if (ora < r.fine) return Math.min(620, 260 + (ora - r.inizio) / 20);
    return Math.max(260, 620 - (ora - r.fine) / 15);
  }
  // Test della batteria: simula un avviamento 2,5 s dopo la richiesta.
  simulaAvviamento() { this.avvio = Date.now() + 2500; }
  tensione() {
    if (this.avvio) {
      const d = Date.now() - this.avvio;
      if (d < 0) return 12.45 + Math.random() * 0.04;
      if (d < 900) return 10.1 + 0.6 * Math.abs(Math.sin(d / 60)) + Math.random() * 0.1;
      if (d < 12000) return 14.0 + Math.random() * 0.2;
      this.avvio = null;
    }
    return 13.9 + Math.random() * 0.4;
  }
  async connetti() { registra('Modalità prova: dati simulati'); return 'Simulatore'; }
  disconnetti() { this.chiuso = true; }

  // Ciclo di guida di 70 secondi: fermo, scatto 0-120, crociera, frenata, città.
  stato() {
    const t = (Date.now() - this.inizio) / 1000;
    const c = t % 70;
    let v;
    if (c < 4) v = 0;
    else if (c < 16) v = 120 * Math.min(1, Math.pow((c - 4) / 12, 0.75));
    else if (c < 30) v = 118 + 3 * Math.sin(c);
    else if (c < 36) v = 120 * (1 - (c - 30) / 6);
    else if (c < 40) v = 0;
    else v = 25 + 22 * Math.sin((c - 40) / 4.7);
    v = Math.max(0, v);
    const marce = [0, 9.5, 17, 25, 33, 41];
    let marcia = 1;
    while (marcia < 5 && v > marcia * 26) marcia++;
    const giri = v < 1 ? 820 + 30 * Math.sin(t * 3) : Math.min(6500, 1000 + v * 1000 / marce[marcia] * 0.95);
    const accel = c >= 4 && c < 16 ? 1 : 0;
    const carico = v < 1 ? 22 : accel ? 85 : 30 + 15 * Math.sin(t / 3);
    const dt = (Date.now() - this.ultimo) / 3600000; this.ultimo = Date.now();
    this.km += v * dt;
    return { t, v, giri, carico, acqua: Math.min(90, 25 + t * 1.2), olio: Math.min(98, 22 + t), marcia };
  }

  byte(pid, s) {
    switch (pid) {
      case '01': { const n = this.errori['03'].length; return [n ? 0x80 | n : 0, 0x07, 0xE5, 0x20]; }
      case '03': return [2, 0];
      case '04': return hx(s.carico * 2.55);
      case '05': return hx(s.acqua + 40);
      case '06': return hx(128 + 4 * Math.sin(s.t));
      case '07': return hx(128 + 3);
      case '0B': return hx(30 + s.carico * 1.1);
      case '0C': return hx(s.giri * 4, 2);
      case '0D': return hx(s.v);
      case '0E': return hx((10 + 64) * 2);
      case '0F': return hx(26 + 40);
      case '10': return hx(s.giri * s.carico / 100 * 0.012 * 100, 2);
      case '11': return hx((12 + s.carico * 0.6) * 2.55);
      case '13': return [0x03];
      case '14': return [hx(90 + 80 * Math.sin(s.t * 5))[0], 0x80];
      case '15': return [0x60, 0xFF];
      case '1C': return [6];
      case '1F': return hx(s.t, 2);
      case '21': return hx(0, 2);
      case '2F': return hx(58 * 2.55);
      case '30': return [12];
      case '31': return hx(1432, 2);
      case '33': return [101];
      case '3C': return hx((450 + s.carico * 3 + 40) * 10, 2);
      case '42': return hx(14120, 2);
      case '46': return hx(12 + 40);
      case '49': return hx((s.carico * 0.8) * 2.55);
      case '4D': return hx(37, 2);
      case '4E': return hx(4321, 2);
      case '51': return [1];
      case '5C': return hx(s.olio + 40);
      case 'A6': return hx(this.km * 10, 4);
      case '7C': return [0x01, ...hx((this.tempDPF() + 40) * 10, 2), 0, 0, 0, 0, 0, 0];
      case '7A': return [0x01, ...hx((this.rigenerazione ? 0.9 : 1.6) * 100, 2), 0, 0, 0, 0];
      default: return null;
    }
  }

  maschera(base) {
    const b = [0, 0, 0, 0];
    for (let n = 1; n <= 32; n++) {
      const pid = (base + n).toString(16).toUpperCase().padStart(2, '0');
      const prossimo = n === 32 && this.supportati.some(p => parseInt(p, 16) > base + 32);
      if (this.supportati.includes(pid) || prossimo) b[(n - 1) >> 3] |= 0x80 >> ((n - 1) & 7);
    }
    return b;
  }

  // Formatta come l'ELM327 con ATS0/ATH0 spenti: una riga, o più righe numerate oltre 7 byte.
  risposta(byte) {
    if (byte.length <= 7) return testoHex(byte);
    const righe = [byte.length.toString(16).toUpperCase().padStart(3, '0')];
    righe.push('0: ' + testoHex(byte.slice(0, 6)));
    for (let i = 6, k = 1; i < byte.length; i += 7, k++) {
      const pezzo = byte.slice(i, i + 7);
      while (pezzo.length < 7) pezzo.push(0);
      righe.push((k % 16).toString(16).toUpperCase() + ': ' + testoHex(pezzo));
    }
    return righe.join('\n');
  }

  rispondi(cmd) {
    if (cmd === 'ATZ' || cmd === 'ATI') return 'ELM327 v1.5';
    if (cmd === 'AT@1') return 'OBDII to RS232 Interpreter';
    if (cmd === 'ATRV') return this.tensione().toFixed(1) + 'V';
    if (cmd === 'ATDPN') return 'A6';
    if (cmd === 'ATDP') return 'AUTO, ISO 15765-4 (CAN 11/500)';
    if (cmd === 'ATH1') { this.intestazioni = true; return 'OK'; }
    if (cmd === 'ATH0') { this.intestazioni = false; return 'OK'; }  // come l'ELM vero: l'indirizzo resta quello di prima
    if (cmd === 'ATZ' || cmd === 'ATWS' || cmd === 'ATD') { this.intestazioni = false; this.verso = '7E0'; return 'OK'; }
    if (cmd.startsWith('ATSH')) { this.verso = cmd.slice(4); return 'OK'; }
    if (cmd.startsWith('ATSP')) { this.protocollo = cmd.slice(4); return 'OK'; }
    if (cmd.startsWith('AT')) return 'OK';
    if (this.intestazioni) return this.rispondiCentralina(cmd);
    if (/^22[0-9A-F]{4}$/.test(cmd)) return this.datoMotore(cmd.slice(2));
    const s = this.stato();
    const modo = cmd.slice(0, 2);
    if (modo === '01') {
      const pids = cmd.slice(2).match(/.{2}/g) || [];
      const out = [0x41];
      for (const pid of pids) {
        const base = parseInt(pid, 16);
        let b = null;
        if (base % 0x20 === 0) b = this.maschera(base);
        else if (this.supportati.includes(pid)) b = this.byte(pid, s);
        if (b) out.push(parseInt(pid, 16), ...b);
      }
      return out.length > 1 ? this.risposta(out) : 'NO DATA';
    }
    if (modo === '02') {
      const pid = cmd.slice(2, 4);
      if (!this.errori['03'].length) return 'NO DATA';
      if (pid === '02') return '42 02 00 01 71';
      if (pid === '00') {
        const b = [0, 0, 0, 0];
        ['02', '04', '05', '0B', '0C', '0D', '0F', '11'].forEach(p => { const n = parseInt(p, 16); b[(n - 1) >> 3] |= 0x80 >> ((n - 1) & 7); });
        return '42 00 00 ' + testoHex(b);
      }
      const fermo = { giri: 2450, v: 63, carico: 41, acqua: 88, olio: 90, t: 1 };
      const b = this.byte(pid, fermo);
      return b ? '42 ' + pid + ' 00 ' + testoHex(b) : 'NO DATA';
    }
    if (modo === '03' || modo === '07' || modo === '0A') {
      const l = this.errori[modo];
      const byte = [parseInt(modo, 16) + 0x40, l.length];
      l.forEach(c => byte.push(parseInt(c.slice(0, 2), 16), parseInt(c.slice(2), 16)));
      return this.risposta(byte);
    }
    if (modo === '04') { this.errori = { '03': [], '07': [], '0A': this.errori['0A'] }; return '44'; }
    if (cmd === '0902') return this.risposta([0x49, 0x02, 0x01, ...ascii('ZFA312000L1234567')]);
    if (cmd === '0904') return this.risposta([0x49, 0x04, 0x01, ...ascii('55267543AB'), 0, 0, 0, 0, 0, 0]);
    if (cmd === '0906') return this.risposta([0x49, 0x06, 0x01, 0x1A, 0x2B, 0x3C, 0x4D]);
    if (cmd === '090A') return this.risposta([0x49, 0x0A, 0x01, ...ascii('ECM'), 0, ...ascii('-EngineControl'), 0, 0]);
    return 'NO DATA';
  }

  // Con le intestazioni accese: centraline di prova che rispondono ai servizi diagnostici UDS/KWP (solo lettura).
  rispondiCentralina(cmd) {
    const verso = this.verso || '7DF';
    if (verso === '7DF') {
      if (cmd === '0100') return ['7E8', '7E9'].map(id => this.messaggio(id, [0x41, 0x00, ...this.maschera(0)])).join('\n');
      if (cmd === '3E00') return this.messaggio('7ED', [0x7E, 0x00]);  // come sulle auto vere: risponde anche «a tutte»
      // Modo 09 da due centraline, con le righe mescolate come sulle auto vere.
      const m09 = {
        '0902': [[0x49, 0x02, 0x01, ...ascii('ZFA312000L1234567')], [0x49, 0x02, 0x01, ...ascii('ZFA312000L1234567')]],
        '0904': [[0x49, 0x04, 0x01, ...ascii('55267543AB'), 0, 0, 0, 0, 0, 0], [0x49, 0x04, 0x01, ...ascii('0090121000300'), 0, 0, 0]],
        '0906': [[0x49, 0x06, 0x01, 0x1A, 0x2B, 0x3C, 0x4D], [0x49, 0x06, 0x01, 0x42, 0xA1, 0x83, 0x90]],
        '090A': [[0x49, 0x0A, 0x01, ...ascii('ECM'), 0, ...ascii('-EngineControl'), 0, 0], [0x49, 0x0A, 0x01, ...ascii('FPCM'), 0, ...ascii('-FuelPumpCtrl'), 0, 0]]
      }[cmd];
      if (m09) {
        const a = this.messaggio('7E8', m09[0]).split('\n'), b = this.messaggio('7EB', m09[1]).split('\n'), out = [];
        for (let i = 0; i < Math.max(a.length, b.length); i++) { if (a[i]) out.push(a[i]); if (b[i]) out.push(b[i]); }
        return out.join('\n');
      }
      return 'NO DATA';
    }
    const c = CENTRALINE_DEMO[verso];
    if (!c || (verso.length === 6) !== (this.protocollo === '7')) return 'NO DATA';
    const sid = parseInt(cmd.slice(0, 2), 16);
    const no = codice => this.messaggio(c.risposta, [0x7F, sid, codice]);
    if (cmd === '3E00') return c.kwp ? no(0x11) : this.messaggio(c.risposta, [0x7E, 0x00]);
    if (sid === 0x22) {
      if (c.kwp) return no(0x11);
      const did = cmd.slice(2, 6), v = c.dati[did];
      return v ? this.messaggio(c.risposta, [0x62, parseInt(did.slice(0, 2), 16), parseInt(did.slice(2), 16), ...ascii(v)]) : no(0x31);
    }
    if (cmd === '1902FF') {
      if (c.kwp) return no(0x11);
      const b = [0x59, 0x02, 0xFF];
      c.dtc.forEach(([h, l, f, st]) => b.push(h, l, f, st));
      return this.messaggio(c.risposta, b);
    }
    if (cmd.startsWith('1A') && c.kwp) {
      const v = c.dati[cmd.slice(2)];
      return v ? this.messaggio(c.risposta, [0x5A, parseInt(cmd.slice(2), 16), ...ascii(v)]) : no(0x12);
    }
    if (cmd === '1802FF00' && c.kwp) {
      const b = [0x58, c.dtc.length];
      c.dtc.forEach(([h, l, , st]) => b.push(h, l, st));
      return this.messaggio(c.risposta, b);
    }
    return no(0x11);
  }
  // Dati «della casa» inventati della centralina motore (servizio 22), per provare l'esploratore.
  datoMotore(did) {
    const s = this.stato();
    const fuliggine = 12 + ((Date.now() - this.inizio) / 1000) * 0.02;   // grammi, sale piano
    const dati = {
      '0110': hx(s.giri, 2), '0112': hx(s.acqua + 40), '0118': hx(s.v), '0121': hx(fuliggine * 100, 2),
      '0122': hx((this.tempDPF() + 273.15) * 10, 2), '0130': hx(s.carico * 2.55), '0150': [0x00, 0x01],
      '0200': ascii('6079010100'), '0333': [0x12, 0x34, 0x56]
    };
    if (did === '0300') return '7F 22 33';
    const n = parseInt(did, 16);
    if ((n & 0x1F) === 0) {
      // Elenco dei dati disponibili, come fanno le centraline vere.
      const chiavi = Object.keys(dati).map(k => parseInt(k, 16));
      if (chiavi.some(k => k > n && k <= n + 32) || n === 0x0100) {
        let m = 0;
        for (let i = 1; i <= 31; i++) if (chiavi.includes(n + i)) m += 2 ** (32 - i);
        if (chiavi.some(k => k > n + 32)) m += 1;
        return this.risposta([0x62, n >> 8, n & 255, ...hx(m, 4)]);
      }
    }
    const b = dati[did];
    return b ? this.risposta([0x62, parseInt(did.slice(0, 2), 16), parseInt(did.slice(2), 16), ...b]) : '7F 22 31';
  }
  // Messaggio CAN come lo mostra l'ELM327 con ATH1: singolo oppure primo e successivi (ISO-TP).
  messaggio(id, byte) {
    if (byte.length <= 7) return id + ' ' + testoHex([byte.length, ...byte]);
    const righe = [id + ' ' + testoHex([0x10 | (byte.length >> 8), byte.length & 255, ...byte.slice(0, 6)])];
    for (let i = 6, k = 1; i < byte.length; i += 7, k++) {
      const pezzo = byte.slice(i, i + 7);
      while (pezzo.length < 7) pezzo.push(0xAA);
      righe.push(id + ' ' + testoHex([0x20 | (k & 15), ...pezzo]));
    }
    return righe.join('\n');
  }

  async invia(testo) {
    const cmd = testo.trim().toUpperCase().replace(/\s/g, '');
    setTimeout(() => {
      if (!this.chiuso && this.onDati) this.onDati(this.rispondi(cmd).replace(/\n/g, '\r') + '\r\r>');
    }, 15 + Math.random() * 20);
  }
}

export { PID };
