// Dialogo con l'ELM327 e lettura dei servizi OBD-II.
import { registra } from './registro.js?v=3.5.5';
import { PID } from './pid.js?v=3.5.5';
import { decodificaDTC } from './dtc.js?v=3.5.5';
import { ricomponi } from './centraline.js?v=3.5.5';

export class ELM {
  constructor(trasporto) {
    this.tr = trasporto; this.buffer = ''; this.inAttesa = null; this.coda = Promise.resolve();
    this.intestazione = null; this.silenzioso = false;
    trasporto.onDati = t => this.ricevi(t);
  }
  ricevi(testo) {
    this.buffer += testo;
    const fine = this.buffer.indexOf('>');
    if (fine >= 0 && this.inAttesa) {
      const risposta = this.buffer.slice(0, fine);
      this.buffer = this.buffer.slice(fine + 1);
      const f = this.inAttesa; this.inAttesa = null; f(risposta);
    }
  }
  // Manda un comando e aspetta il prompt «>». I comandi vanno in fila uno alla volta.
  comando(cmd, attesaMs = 4000, sempreNelRegistro = false) {
    const p = this.coda.then(() => new Promise((ok, ko) => {
      this.buffer = '';
      const timer = setTimeout(() => { this.inAttesa = null; registra('→ ' + cmd + '   ← (nessuna risposta)'); ko(new Error('Nessuna risposta a ' + cmd)); }, attesaMs);
      this.inAttesa = r => {
        clearTimeout(timer);
        const pulita = pulisciRisposta(r, cmd);
        if (!this.silenzioso || sempreNelRegistro) registra('→ ' + cmd + '   ← ' + pulita.replace(/\n/g, ' | '));
        ok(pulita);
      };
      this.tr.invia(cmd + '\r').catch(e => { clearTimeout(timer); this.inAttesa = null; ko(e); });
    }));
    this.coda = p.catch(() => {});
    return p;
  }
  // Indirizzo dei messaggi CAN: «fisico» parla solo con la centralina motore, «funzionale» con tutte.
  async indirizza(tipo) {
    if (!this.indirizzi) return;
    const h = this.indirizzi[tipo];
    if (h && h !== this.intestazione) {
      await this.comando('ATSH' + h).catch(() => {});
      this.intestazione = h;
    }
  }
}

export function pulisciRisposta(r, cmd) {
  return r.split(/[\r\n]+/).map(x => x.trim())
    .filter(x => x && x.replace(/\s/g, '') !== cmd && !/^SEARCHING/i.test(x) && !/^BUS INIT/i.test(x))
    .join('\n');
}
export function senzaDati(r) {
  return !r || /NO DATA|UNABLE|ERROR|STOPPED|\?|BUS BUSY|NO RESPONSE|FB ERROR|DATA ERROR/i.test(r);
}
export const esadecimale = r => r.replace(/\s/g, '').toUpperCase();
export const byteDa = (h, da, n) => {
  const b = [];
  for (let j = da; j + 2 <= h.length && b.length < n; j += 2) b.push(parseInt(h.slice(j, j + 2), 16));
  return b;
};

// Unisce le righe di una risposta CAN su più messaggi (toglie la riga della lunghezza e «0:», «1:»…).
export function unisciRighe(r) {
  return r.split('\n').map(x => x.replace(/\s/g, '').toUpperCase())
    .filter(x => x && !/^[0-9A-F]{3}$/.test(x))
    .map(x => x.replace(/^[0-9A-F]:/, ''))
    .join('');
}

// Un PID alla volta: restituisce i byte di dati o null.
export async function leggiByte(elm, pid) {
  const r = await elm.comando('01' + pid);
  if (senzaDati(r)) return null;
  const h = unisciRighe(r);
  const i = h.indexOf('41' + pid);
  if (i < 0) return null;
  const b = byteDa(h, i + 4, PID[pid] ? PID[pid].n : 4);
  return b.length && !b.some(isNaN) ? b : null;
}

// Fino a 6 PID in una sola richiesta (solo CAN). Restituisce { pid: byte } o null se non capita.
export async function leggiByteMultipli(elm, pids) {
  const r = await elm.comando('01' + pids.join(''));
  if (senzaDati(r)) return null;
  const h = unisciRighe(r);
  const i = h.indexOf('41');
  if (i < 0) return null;
  const esito = {};
  let pos = i + 2;
  while (pos + 2 <= h.length) {
    const pid = h.slice(pos, pos + 2);
    if (!pids.includes(pid) || esito[pid]) break;
    const n = PID[pid].n;
    if (pos + 2 + n * 2 > h.length) break;
    esito[pid] = byteDa(h, pos + 2, n);
    pos += 2 + n * 2;
  }
  return Object.keys(esito).length ? esito : null;
}

// Elenco dei PID disponibili (modo 01 o, con modo «02», del fermo immagine).
export async function pidSupportati(elm, modo = '01') {
  const supportati = new Set();
  const coda = modo === '02' ? '00' : '';
  const risposta = modo === '02' ? '42' : '41';
  for (let base = 0; base <= 0xC0; base += 0x20) {
    const cmd = base.toString(16).toUpperCase().padStart(2, '0');
    const r = await elm.comando(modo + cmd + coda, 8000).catch(() => '');
    if (senzaDati(r)) break;
    const h = unisciRighe(r);
    // Con più centraline le risposte si sommano.
    let trovato = false;
    let i = h.indexOf(risposta + cmd + coda);
    while (i >= 0) {
      const maschera = parseInt(h.slice(i + 4 + coda.length, i + 12 + coda.length), 16);
      if (!isNaN(maschera)) {
        trovato = true;
        for (let n = 1; n <= 32; n++) {
          if (maschera & (2 ** (32 - n))) supportati.add((base + n).toString(16).toUpperCase().padStart(2, '0'));
        }
      }
      i = h.indexOf(risposta + cmd + coda, i + 4);
    }
    if (!trovato) break;
    const prossimo = (base + 0x20).toString(16).toUpperCase().padStart(2, '0');
    if (!supportati.has(prossimo)) break;
  }
  return supportati;
}

// Codici di errore: modo 03 (memorizzati), 07 (in osservazione), 0A (permanenti).
export async function leggiDTC(elm, modo, can) {
  const r = await elm.comando(modo, 8000);
  if (senzaDati(r)) return [];
  const intestazione = (parseInt(modo, 16) + 0x40).toString(16).toUpperCase();
  let righe = r.split('\n').map(x => x.replace(/\s/g, '').toUpperCase()).filter(Boolean);
  const codici = [];
  if (can) {
    righe = righe.filter(x => !/^[0-9A-F]{3}$/.test(x)).map(x => x.replace(/^[0-9A-F]:/, ''));
    const blocchi = [];
    for (const x of righe) {
      if (x.startsWith(intestazione)) blocchi.push(x);
      else if (blocchi.length) blocchi[blocchi.length - 1] += x;
    }
    for (const b of blocchi) {
      const quanti = parseInt(b.slice(2, 4), 16) || 0;
      const dati = b.slice(4);
      for (let i = 0; i < quanti; i++) {
        const c = dati.slice(i * 4, i * 4 + 4);
        if (c.length === 4 && c !== '0000') codici.push(decodificaDTC(c));
      }
    }
  } else {
    for (const x of righe) {
      if (!x.startsWith(intestazione)) continue;
      const dati = x.slice(2);
      for (let i = 0; i + 4 <= dati.length; i += 4) {
        const c = dati.slice(i, i + 4);
        if (c !== '0000') codici.push(decodificaDTC(c));
      }
    }
  }
  return [...new Set(codici)];
}

// Fermo immagine (modo 02, quadro 0): codice che l'ha fatto scattare e valori di quel momento.
export async function leggiFermoImmagine(elm) {
  const r = await elm.comando('020200', 6000).catch(() => '');
  if (senzaDati(r)) return null;
  const h = unisciRighe(r);
  const i = h.indexOf('420200');
  if (i < 0) return null;
  const c = h.slice(i + 6, i + 10);
  if (c.length < 4 || c === '0000') return null;
  const codice = decodificaDTC(c);
  const supportati = await pidSupportati(elm, '02');
  const valori = [];
  for (const pid of supportati) {
    if (!PID[pid] || (!PID[pid].f && !PID[pid].testo) || pid === '01' || pid === '02') continue;
    const rr = await elm.comando('02' + pid + '00').catch(() => '');
    if (senzaDati(rr)) continue;
    const hh = unisciRighe(rr);
    const j = hh.indexOf('42' + pid + '00');
    if (j < 0) continue;
    const b = byteDa(hh, j + 6, PID[pid].n);
    if (!b.length) continue;
    valori.push({ pid, b });
  }
  return { codice, valori };
}

// Modo 09 con le intestazioni accese: le risposte di più centraline (motore 7E8, pompa carburante 7EB…)
// arrivano mescolate riga per riga, e senza intestazioni non si possono separare.
async function risposte09(elm, pid) {
  let r = '';
  try {
    await elm.comando('ATH1');
    r = await elm.comando('09' + pid, 8000).catch(() => '');
  } finally {
    await elm.comando('ATH0').catch(() => {});
  }
  const p = parseInt(pid, 16);
  return ricomponi(r).filter(m => !m.incompleto && m.byte[0] === 0x49 && m.byte[1] === p)
    .sort((a, b) => a.id.localeCompare(b.id)).map(m => ({ id: m.id, dati: m.byte.slice(3) }));
}
const ascii09 = b => b.map(c => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').replace(/\s+/g, ' ').trim();
// Testo per centralina, separato da « · » (prima il motore).
export async function leggiTesti09(elm, pid, pezzo = 0) {
  const out = [];
  for (const m of await risposte09(elm, pid)) {
    const parti = [];
    if (pezzo) for (let i = 0; i < m.dati.length; i += pezzo) parti.push(ascii09(m.dati.slice(i, i + pezzo)));
    else parti.push(ascii09(m.dati));
    const t = parti.filter(Boolean).join(' ');
    if (t) out.push(t);
  }
  return out;
}

// Informazioni del modo 09 come testo (VIN, calibrazione, nome centralina).
export async function leggiTesto09(elm, pid) {
  const separati = await leggiTesti09(elm, pid, pid === '04' ? 16 : 0).catch(() => []);
  if (separati.length) return separati.map(t => (pid === '0A' ? t.replace(/ -/g, '-') : t)).join(' · ');
  const r = await elm.comando('09' + pid, 8000).catch(() => '');
  if (senzaDati(r)) return '';
  const h = unisciRighe(r).replace(new RegExp('49' + pid + '[0-9A-F]{2}', 'g'), '');
  let testo = '';
  for (let i = 0; i + 2 <= h.length; i += 2) {
    const c = parseInt(h.slice(i, i + 2), 16);
    testo += c >= 32 && c < 127 ? String.fromCharCode(c) : (c === 0 ? ' ' : '');
  }
  return testo.replace(/\s+/g, ' ').trim();
}
export async function leggiCVN(elm) {
  const separati = await risposte09(elm, '06').catch(() => []);
  if (separati.length) return separati.map(m => (m.dati.map(x => x.toString(16).toUpperCase().padStart(2, '0')).join('').match(/.{8}/g) || []).join(' ')).filter(Boolean).join(' · ');
  const r = await elm.comando('0906', 8000).catch(() => '');
  if (senzaDati(r)) return '';
  const h = unisciRighe(r).replace(/4906[0-9A-F]{2}/g, '');
  return (h.match(/.{8}/g) || []).join(' ');
}
export async function leggiVIN(elm) {
  // Il primo VIN completo e valido tra quelli delle centraline.
  for (const t of await leggiTesti09(elm, '02').catch(() => [])) {
    const v = t.replace(/[^A-HJ-NPR-Z0-9]/g, '');
    if (v.length >= 17) return v.slice(-17);
  }
  const t = (await leggiTesto09(elm, '02')).replace(/[^A-HJ-NPR-Z0-9]/g, '');
  return t.length >= 17 ? t.slice(-17) : '';
}

// Stato della spia e dei test di autodiagnosi (PID 01).
const MONITOR_CONTINUI = ['Mancate accensioni', 'Sistema carburante', 'Componenti'];
const MONITOR_BENZINA = ['Catalizzatore', 'Catalizzatore riscaldato', 'Sistema vapori (EVAP)', 'Aria secondaria',
  'Gas climatizzatore', 'Sonde lambda', 'Riscaldatori sonde lambda', 'Valvola EGR / fasatura variabile'];
const MONITOR_DIESEL = ['Catalizzatore NMHC', 'Catalizzatore NOx / SCR', null, 'Pressione turbo', null,
  'Sensori gas di scarico', 'Filtro antiparticolato (DPF)', 'Valvola EGR / fasatura variabile'];

export function interpretaStato(b) {
  const [a, bb, c, d] = b;
  const diesel = (bb & 0x08) !== 0;
  const monitor = [];
  MONITOR_CONTINUI.forEach((nome, i) => {
    if (bb & (1 << i)) monitor.push({ nome, pronto: !(bb & (1 << (i + 4))) });
  });
  (diesel ? MONITOR_DIESEL : MONITOR_BENZINA).forEach((nome, i) => {
    if (nome && (c & (1 << i))) monitor.push({ nome, pronto: !(d & (1 << i)) });
  });
  return { spia: (a & 0x80) !== 0, quanti: a & 0x7f, diesel, monitor };
}
export async function leggiStato(elm) {
  const b = await leggiByte(elm, '01');
  return b && b.length >= 4 ? interpretaStato(b) : null;
}
