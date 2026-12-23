// Tutte le centraline, SOLO LETTURA: cerca le centraline raggiungibili dalla presa OBD (CAN 11 e 29 bit)
// e ne legge identificazione e codici di errore con i servizi diagnostici standard
// UDS (ISO 14229: 3E «ci sei?», 22 «leggi dato», 19 «leggi errori») e KWP2000 (18, 1A).
// Non scrive, non codifica, non comanda attuatori e non cancella nulla.
import { decodificaDTC, descriviDTC } from './dtc.js?v=3.5.3';

const hex = (n, l = 2) => n.toString(16).toUpperCase().padStart(l, '0');
const attendi = ms => new Promise(r => setTimeout(r, ms));

// Con le intestazioni accese (ATH1) ogni riga è un messaggio CAN: «7E8 10 14 62 F1 90 …».
// Ricompone i messaggi ISO-TP (singoli o su più righe) per mittente.
export function ricomponi(testo) {
  const perId = new Map();
  for (const riga of String(testo).split(/[\r\n]+/)) {
    const h = riga.replace(/\s/g, '').toUpperCase();
    // Senza spazi: indirizzo da 3 cifre (11 bit) → lunghezza dispari, da 8 cifre (29 bit) → pari.
    const lid = h.length % 2 ? 3 : 8;
    if (!/^[0-9A-F]+$/.test(h) || h.length < lid + 2 || h.length > lid + 16) continue;
    const id = h.slice(0, lid);
    const b = [];
    for (let i = lid; i + 2 <= h.length; i += 2) b.push(parseInt(h.slice(i, i + 2), 16));
    if (!perId.has(id)) perId.set(id, { messaggi: [], corrente: null });
    const st = perId.get(id);
    const tipo = b[0] >> 4;
    if (tipo === 0) { const n = b[0] & 15; if (n && n <= b.length - 1) st.messaggi.push(b.slice(1, 1 + n)); }
    else if (tipo === 1 && b.length > 2) st.corrente = { n: ((b[0] & 15) << 8) | b[1], dati: b.slice(2) };
    else if (tipo === 2 && st.corrente) {
      st.corrente.dati.push(...b.slice(1));
      if (st.corrente.dati.length >= st.corrente.n) { st.messaggi.push(st.corrente.dati.slice(0, st.corrente.n)); st.corrente = null; }
    }
  }
  const out = [];
  for (const [id, st] of perId) {
    st.messaggi.forEach(m => out.push({ id, byte: m }));
    if (st.corrente && st.corrente.dati.length) out.push({ id, byte: st.corrente.dati, incompleto: true });
  }
  return out;
}

const DATI_UDS = [
  ['F197', 'Nome del sistema'], ['F18A', 'Fornitore'], ['F187', 'Codice ricambio'], ['F191', 'Codice hardware'],
  ['F194', 'Software del fornitore'], ['F195', 'Versione software'], ['F18C', 'Numero di serie'], ['F190', 'Numero di telaio (VIN)'],
  ['F111', 'Codice ricambio hardware (Mercedes)'], ['F121', 'Codici software (Mercedes)'], ['F150', 'Versione hardware (Mercedes)'], ['F151', 'Versioni software (Mercedes)']
];
const NOMI_NOTI = { '7E0': 'Motore', '7E1': 'Cambio' };
// Mercedes: abbinamenti verificati (stesso numero di serie letto da un altro programma di diagnosi).
const NOMI_MERCEDES = { '7E3': 'Pompa carburante' };
// Motori Mercedes riconoscibili dal primo gruppo del codice ricambio della centralina motore.
const MOTORI_MERCEDES = { '607': 'OM607, diesel 1.5', '651': 'OM651, diesel 1.8/2.2', '270': 'M270, benzina 1.6/2.0', '133': 'M133, benzina 2.0 AMG' };
export function motoreDaRicambio(testo) {
  const m = /A (\d{3}) 90[0-9] /.exec(testo || '');
  return m && MOTORI_MERCEDES[m[1]] ? MOTORI_MERCEDES[m[1]] : null;
}

// Tipi di guasto (terzo byte dei codici UDS, ISO 15031-6).
const TIPI_GUASTO = {
  0x01: 'guasto elettrico', 0x11: 'cortocircuito a massa', 0x12: 'cortocircuito al positivo', 0x13: 'circuito interrotto',
  0x14: 'cortocircuito a massa o circuito interrotto', 0x15: 'cortocircuito al positivo o circuito interrotto',
  0x16: 'tensione sotto la soglia', 0x17: 'tensione sopra la soglia', 0x1C: 'tensione fuori intervallo', 0x29: 'segnale non valido',
  0x31: 'segnale assente', 0x4B: 'temperatura eccessiva', 0x54: 'taratura mancante', 0x55: 'non configurato',
  0x62: 'confronto dei segnali non riuscito', 0x64: 'segnale non plausibile', 0x68: 'evento registrato', 0x71: 'attuatore bloccato',
  0x72: 'attuatore bloccato aperto', 0x73: 'attuatore bloccato chiuso', 0x87: 'messaggio mancante', 0x88: 'rete CAN spenta (bus off)',
  0x8F: 'segnale irregolare', 0x92: 'funzionamento non corretto', 0x96: 'guasto interno del componente', 0x98: 'temperatura del componente eccessiva'
};

export function testoDato(b) {
  const pulito = b.filter(x => x !== 0x00 && x !== 0xFF);
  const stampabili = pulito.filter(x => x >= 0x20 && x < 0x7F).length;
  if (pulito.length && stampabili / pulito.length > 0.85) return String.fromCharCode(...pulito.filter(x => x >= 0x20 && x < 0x7F)).trim();
  return b.map(x => hex(x)).join(' ');
}

// Codici Mercedes: 10 cifre scritte come sui ricambi («A 000 901 21 00»); versioni a gruppi di 3 byte.
const ricambio = c => 'A ' + c.slice(0, 3) + ' ' + c.slice(3, 6) + ' ' + c.slice(6, 8) + ' ' + c.slice(8, 10);
export function formattaDato(did, b) {
  const v = testoDato(b);
  if ((did === 'F111' || did === 'F121' || did === 'F187') && /^(\d{10})+$/.test(v)) return v.match(/\d{10}/g).map(ricambio).join(' · ');
  if ((did === 'F150' || did === 'F151') && b.length && b.length % 3 === 0 && v === b.map(x => hex(x)).join(' ')) {
    const gruppi = [];
    for (let i = 0; i < b.length; i += 3) gruppi.push(hex(b[i]) + '/' + hex(b[i + 1]) + ' ' + hex(b[i + 2]));
    return gruppi.join(' · ');
  }
  return v;
}

export function statoDTC(s, uds) {
  if (!uds) return { attivo: !!(s & 0x40) || !!(s & 0x20), testo: (s & 0x20) || (s & 0x40) ? ['presente'] : ['memorizzato'] };
  const t = [];
  if (s & 0x01) t.push('attivo adesso');
  if (s & 0x08) t.push('confermato');
  if (s & 0x04) t.push('in osservazione');
  if (s & 0x80) t.push('accende una spia');
  if (!t.length) t.push('storico, non presente adesso');
  return { attivo: !!(s & 0x01), testo: t };
}
function codiceDTC(h, l, ftb) {
  const base = decodificaDTC(hex(h) + hex(l));
  return { codice: base + (ftb != null && ftb !== 0 ? '-' + hex(ftb) : ''), base, tipo: ftb ? TIPI_GUASTO[ftb] || null : null };
}

export class Scanner {
  constructor(elm, protocollo = '6') { this.elm = elm; this.annullato = false; this.protocollo = protocollo; this.bit29 = false; }
  async cmd(c, ms = 3000) {
    const r = await this.elm.comando(c, ms).catch(() => '');
    return { r, ok: !!r && !/\?|ERROR/i.test(r) };
  }
  async prepara() {
    await this.cmd('ATH1');
    await this.cmd('ATS0');
    await this.cmd('ATCAF1');
    // Si accettano le risposte da 400 a 7FF (alcune case usano indirizzi sotto il 700).
    const f = await this.cmd('ATCF400'), m = await this.cmd('ATCM400');
    if (!f.ok || !m.ok) throw new Error('Questo adattatore non accetta i comandi per parlare con le singole centraline (ATCF/ATCM).');
    // Controllo di flusso manuale, per ricevere le risposte lunghe da centraline fuori dal gruppo 7E0–7E7.
    this.fcManuale = (await this.cmd('ATFCSH7E0')).ok && (await this.cmd('ATFCSD300000')).ok && (await this.cmd('ATFCSM1')).ok;
    this.fc = '7E0';
  }
  // Passa agli indirizzi lunghi (29 bit, «18 DA xx F1») o torna a quelli corti (11 bit).
  async modo(bit29) {
    if (bit29 === this.bit29) return true;
    if (bit29) {
      const ok = (await this.cmd('ATSP7')).ok && (await this.cmd('ATCP18')).ok && (await this.cmd('ATCF18DAF100')).ok && (await this.cmd('ATCM1FFFFF00')).ok;
      if (!ok) { await this.modo(false); return false; }
    } else {
      await this.cmd('ATSP' + this.protocollo);
      await this.cmd('ATCF400'); await this.cmd('ATCM400');
    }
    this.bit29 = bit29; this.elm.intestazione = null; this.fc = null;
    return true;
  }
  async verso(id, flusso = false) {
    if (this.elm.intestazione !== id) { await this.cmd('ATSH' + id); this.elm.intestazione = id; }
    if (flusso && this.fcManuale && this.fc !== id) { await this.cmd('ATFCSH' + (id.length === 6 ? '18' + id : id)); this.fc = id; }
  }
  async chiedi(id, servizio, ms = 2500) {
    await this.verso(id, !servizio.startsWith('3E'));
    const { r } = await this.cmd(servizio, ms);
    return ricomponi(r);
  }
  // Risposta di una certa centralina a un servizio; ripete se la centralina chiede tempo (7F xx 78).
  async risposta(ecu, servizio) {
    const sid = parseInt(servizio.slice(0, 2), 16);
    for (let tentativo = 0; tentativo < 3; tentativo++) {
      const m = (await this.chiedi(ecu.richiesta, servizio, 4000)).find(x => x.id === ecu.risposta && !x.incompleto &&
        (x.byte[0] === sid + 0x40 || (x.byte[0] === 0x7F && x.byte[1] === sid)));
      if (!m) return null;
      if (m.byte[0] === 0x7F && m.byte[2] === 0x78) { await this.cmd('ATSTFF'); await attendi(300); continue; }
      return m.byte;
    }
    return null;
  }

  // Trova le centraline: prima quelle OBD (7DF), poi ogni indirizzo 400–7E7 con «ci sei?» (3E 00),
  // infine gli indirizzi lunghi a 29 bit (18 DA xx F1).
  async cerca(avanzamento = () => {}) {
    const trovate = new Map();
    const aggiungi = (risposta, richiesta, bit29 = false) => { if (!trovate.has(risposta)) trovate.set(risposta, { richiesta, risposta, bit29 }); };
    await this.cmd('ATST19');
    for (const m of await this.chiedi('7DF', '0100', 4000)) if (m.byte[0] === 0x41) aggiungi(m.id, hex(parseInt(m.id, 16) - 8, 3));
    const da = 0x400, a = 0x7E7, totale = (a - da + 1) + 255;
    const ciSei = m => m.byte[0] === 0x7E || (m.byte[0] === 0x7F && m.byte[1] === 0x3E);
    for (let id = da; id <= a && !this.annullato; id++) {
      avanzamento((id - da) / totale, trovate.size);
      if (id === 0x7DF) continue;  // indirizzo «a tutte»: non è una centralina
      const mittenti = [...new Set((await this.chiedi(hex(id, 3), '3E00', 1500)).filter(ciSei).map(m => m.id))];
      if (mittenti.length === 1) aggiungi(mittenti[0], hex(id, 3));
    }
    if (!this.annullato && await this.modo(true)) {
      for (let x = 0; x <= 0xFF && !this.annullato; x++) {
        avanzamento((a - da + 1 + x) / totale, trovate.size);
        if (x === 0xF1) continue;  // F1 è l'indirizzo dell'attrezzo di diagnosi
        const attesa = '18DAF1' + hex(x);
        if ((await this.chiedi('DA' + hex(x) + 'F1', '3E00', 1500)).some(m => m.id === attesa && ciSei(m))) aggiungi(attesa, 'DA' + hex(x) + 'F1', true);
      }
      await this.modo(false);
    }
    // Le risposte 7E8–7EF vengono sempre dalle richieste 7E0–7E7.
    for (const e of trovate.values()) { const r = parseInt(e.risposta, 16); if (r >= 0x7E8 && r <= 0x7EF) e.richiesta = hex(r - 8, 3); }
    avanzamento(1, trovate.size);
    return [...trovate.values()].sort((x, y) => (x.bit29 - y.bit29) || x.richiesta.localeCompare(y.richiesta));
  }

  // Identificazione e codici di errore di una centralina.
  async leggi(ecu) {
    await this.modo(!!ecu.bit29);
    await this.cmd('ATST96');
    const out = { ...ecu, nome: NOMI_NOTI[ecu.richiesta] || '', protocollo: '', ident: [], dtc: [], note: [] };
    let rifiuti = 0;
    for (const [did, etichetta] of DATI_UDS) {
      if (this.annullato) break;
      const b = await this.risposta(ecu, '22' + did);
      if (b && b[0] === 0x62 && hex(b[1]) + hex(b[2]) === did) {
        out.protocollo = 'UDS';
        const v = formattaDato(did, b.slice(3));
        if (v) out.ident.push([etichetta, v]);
        if (did === 'F197' && v && !out.nome) out.nome = v;
      } else if (b && b[0] === 0x7F && (b[2] === 0x11 || b[2] === 0x7F)) { if (++rifiuti >= 3 && !out.protocollo) break; }
    }
    if (!out.protocollo) {
      // Centraline più vecchie (KWP2000): identificazione con 1A 86 / 1A 87.
      for (const s of ['1A86', '1A87']) {
        const b = await this.risposta(ecu, s);
        if (b && b[0] === 0x5A) {
          out.protocollo = 'KWP2000';
          const v = testoDato(b.slice(2));
          out.ident.push(['Identificazione (' + s + ')', v]);
          if (!out.nome && /[A-Z]{3}/i.test(v)) out.nome = v;
        }
      }
    }
    // Codici di errore: UDS 19 02 FF, altrimenti KWP 18 02 FF 00.
    let b = await this.risposta(ecu, '1902FF');
    if (b && b[0] === 0x59) {
      out.protocollo = out.protocollo || 'UDS';
      for (let i = 3; i + 3 < b.length; i += 4) {
        const c = codiceDTC(b[i], b[i + 1], b[i + 2]);
        if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 0) continue;
        out.dtc.push({ ...c, descrizione: descriviDTC(c.base), stato: statoDTC(b[i + 3], true) });
      }
    } else {
      b = await this.risposta(ecu, '1802FF00');
      if (b && b[0] === 0x58) {
        out.protocollo = out.protocollo || 'KWP2000';
        for (let i = 2; i + 2 < b.length; i += 3) {
          if (b[i] === 0 && b[i + 1] === 0) continue;
          const c = codiceDTC(b[i], b[i + 1], null);
          out.dtc.push({ ...c, descrizione: descriviDTC(c.base), stato: statoDTC(b[i + 2], false) });
        }
      } else out.note.push('Codici di errore non disponibili da questa centralina con comandi standard.');
    }
    const vin = (out.ident.find(([k]) => /VIN/.test(k)) || [])[1] || '';
    if (!out.nome && /^(WDD|WDB|WDC|W1K|W1N)/.test(vin) && NOMI_MERCEDES[ecu.richiesta]) out.nome = NOMI_MERCEDES[ecu.richiesta];
    if (!out.nome) out.nome = 'Centralina ' + (ecu.bit29 ? ecu.richiesta.slice(2, 4) + ' (29 bit)' : ecu.richiesta);
    if (out.richiesta === '7E0') {
      const mot = motoreDaRicambio((out.ident.find(([k]) => /hardware/i.test(k)) || [])[1]);
      if (mot) out.ident.unshift(['Motore (dal codice ricambio)', mot]);
    }
    return out;
  }
}

// Rimette l'adattatore come per le letture normali (riavvio leggero e impostazioni di base).
export async function ripristinaAdattatore(elm, protocollo) {
  await elm.comando('ATWS', 5000).catch(() => {});
  await attendi(400);
  for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP' + (protocollo || '0')]) await elm.comando(c).catch(() => {});
  elm.intestazione = null;
  await elm.indirizza('fisico');
}
