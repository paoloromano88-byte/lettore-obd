// Esploratore della centralina motore, SOLO LETTURA.
// Usa soltanto il servizio UDS 0x22 «ReadDataByIdentifier» verso la centralina motore (7E0):
// niente scritture, niente cambi di sessione, niente accessi protetti.
// 1) Ricerca: prova i numeri di dato (DID) di un intervallo e annota quelli che rispondono.
// 2) Osservazione: rilegge i dati trovati e mostra quali cambiano, min/max e a quale dato noto somigliano.
import { senzaDati } from './elm.js?v=3.5.3';

const hex = (n, l = 2) => n.toString(16).toUpperCase().padStart(l, '0');
const attendi = ms => new Promise(r => setTimeout(r, ms));

export const INTERVALLI = {
  intelligente: { nome: 'Intelligente (segue gli elenchi della centralina, 3–6 minuti)', pezzi: [[0x0000, 0xEFFF]], intelligente: true },
  rapida: { nome: 'Rapida (0100–05FF, 2–4 minuti)', pezzi: [[0x0100, 0x05FF]] },
  media: { nome: 'Media (0000–1FFF, 10–20 minuti)', pezzi: [[0x0000, 0x1FFF]] },
  ampia: { nome: 'Ampia (0000–7FFF, circa 1 ora, si può riprendere)', pezzi: [[0x0000, 0x7FFF]] },
  completa: { nome: 'Completa (0000–EFFF, 1–2 ore, si può riprendere)', pezzi: [[0x0000, 0xEFFF]] }
};
export const totaleIntervallo = k => INTERVALLI[k].pezzi.reduce((a, [da, a2]) => a + a2 - da + 1, 0);
export function didAllaPosizione(k, i) {
  for (const [da, a] of INTERVALLI[k].pezzi) { if (i <= a - da) return da + i; i -= a - da + 1; }
  return null;
}

// Risposta dell'ELM327 con le intestazioni spente: «62 01 23 AA BB» oppure su più righe («00A», «0: …», «1: …»).
export function leggiRisposta(r, did) {
  const righe = String(r).split('\n').map(x => x.replace(/\s/g, '').toUpperCase()).filter(Boolean);
  let lunghezza = null, dati = '';
  for (const x of righe) {
    if (/^[0-9A-F]{3}$/.test(x)) { lunghezza = parseInt(x, 16); continue; }
    dati += x.replace(/^[0-9A-F]:/, '');
  }
  const neg = dati.indexOf('7F22');
  if (neg >= 0 && dati.indexOf('62' + did) < 0) return { negativa: parseInt(dati.slice(neg + 4, neg + 6), 16) };
  const i = dati.indexOf('62' + did);
  if (i < 0) return null;
  let h = dati.slice(i + 6);
  if (lunghezza != null) h = h.slice(0, Math.max(0, (lunghezza - 3) * 2));
  const byte = [];
  for (let j = 0; j + 2 <= h.length; j += 2) byte.push(parseInt(h.slice(j, j + 2), 16));
  return { byte };
}

export const numero = b => (b.length && b.length <= 4 ? b.reduce((a, x) => a * 256 + x, 0) : null);
export const testoHex = b => b.map(x => hex(x)).join(' ');
export function testoLeggibile(b) {
  const p = b.filter(x => x >= 0x20 && x < 0x7F).length;
  return b.length >= 4 && p / b.length > 0.85 ? String.fromCharCode(...b.filter(x => x >= 0x20 && x < 0x7F)).trim() : '';
}

// Elenchi dei dati disponibili: il DID «base» (multiplo di 0x20) dice con 32 bit quali dei 32 successivi esistono,
// come i PID 00/20/40 dell'OBD. L'ultimo bit indica che c'è un altro elenco.
export const eElenco = (did, b) => b.length === 4 && (parseInt(did, 16) & 0x1F) === 0;
export function decodificaElenco(did, b) {
  const base = parseInt(did, 16), maschera = numero(b), out = [];
  for (let i = 1; i <= 32; i++) if (maschera & 2 ** (32 - i)) out.push(hex(base + i, 4));
  return out;
}
// Temperatura se il valore è in decimi di kelvin (scala usata da molte centraline).
export const daKelvin10 = v => v / 10 - 273.15;
export const SCALE_TEMPERATURA = {
  k10: { nome: 'decimi di kelvin (valore / 10 − 273)', f: v => v / 10 - 273.15 },
  c10: { nome: 'decimi di grado + 40 (valore / 10 − 40)', f: v => v / 10 - 40 },
  c40: { nome: 'gradi + 40 (valore − 40)', f: v => v - 40 }
};

// Correlazione di Pearson tra due serie della stessa lunghezza (null se una è costante).
export function correlazione(a, b) {
  const c = [];
  for (let i = 0; i < a.length; i++) if (a[i] != null && b[i] != null) c.push([a[i], b[i]]);
  if (c.length < 8) return null;
  const mx = c.reduce((s, p) => s + p[0], 0) / c.length, my = c.reduce((s, p) => s + p[1], 0) / c.length;
  let num = 0, dx = 0, dy = 0;
  for (const [x, y] of c) { num += (x - mx) * (y - my); dx += (x - mx) ** 2; dy += (y - my) ** 2; }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

const NEGATIVE = { 0x11: 'servizio non supportato', 0x12: 'non supportato', 0x13: 'richiesta non valida', 0x22: 'non disponibile adesso', 0x31: 'non esiste', 0x33: 'protetto', 0x7F: 'solo in un\'altra modalità' };
export const testoNegativa = c => NEGATIVE[c] || 'rifiutato (' + hex(c) + ')';

export class Esploratore {
  constructor(elm) { this.elm = elm; this.annullato = false; }
  async leggiDID(did, ms = 1500) {
    const r = await this.elm.comando('22' + did, ms).catch(() => '');
    if (!r || (senzaDati(r) && !/7F\s*22/i.test(r))) return null;
    return leggiRisposta(r, did);
  }
  // Ricerca intelligente: prova solo i DID base (ogni 0x20) e poi legge i dati che gli elenchi dicono disponibili.
  async cercaIntelligente(trovati, avanzamento = () => {}) {
    const basi = [];
    for (let d = 0x0000; d <= 0xEFE0; d += 0x20) basi.push(d);
    const candidati = new Set(), altri = {};
    let silenzi = 0, fatti = 0;
    await this.elm.comando('ATST19').catch(() => {});
    try {
      for (const n of basi) {
        if (this.annullato) break;
        const did = hex(n, 4);
        const r = await this.leggiDID(did);
        fatti++;
        if (fatti % 16 === 0) avanzamento(fatti, basi.length + candidati.size, 'Leggo gli elenchi');
        if (!r) { if (++silenzi >= 25) throw new Error('La centralina motore non risponde più: il quadro è acceso?'); continue; }
        silenzi = 0;
        if (r.negativa === 0x11) throw new Error('La centralina motore non accetta la lettura dei dati (servizio 22 non supportato).');
        if (!r.byte) { if (r.negativa !== 0x31 && r.negativa !== 0x12) altri[did] = r.negativa; continue; }
        trovati[did] = { byte: r.byte, visto: Date.now() };
        if (eElenco(did, r.byte)) decodificaElenco(did, r.byte).forEach(x => { if ((parseInt(x, 16) & 0x1F) !== 0) candidati.add(x); });
      }
      const elenco = [...candidati].filter(x => !trovati[x]);
      let i = 0;
      for (const did of elenco) {
        if (this.annullato) break;
        const r = await this.leggiDID(did);
        i++;
        if (i % 8 === 0) avanzamento(basi.length + i, basi.length + elenco.length, 'Leggo i dati');
        if (r && r.byte) trovati[did] = { byte: r.byte, visto: Date.now() };
        else if (r && r.negativa != null && r.negativa !== 0x31) altri[did] = r.negativa;
      }
    } finally {
      await this.elm.comando('ATST32').catch(() => {});
    }
    return { prossimo: this.annullato ? 0 : totaleIntervallo('intelligente'), altri };
  }
  // Ricerca nell'intervallo k a partire dalla posizione «da». trovati: { did: { byte, visto } }.
  async cerca(k, da, trovati, avanzamento = () => {}) {
    const totale = totaleIntervallo(k);
    const altri = {};
    let silenzi = 0, i = da;
    await this.elm.comando('ATST19').catch(() => {});
    try {
      for (; i < totale && !this.annullato; i++) {
        const did = hex(didAllaPosizione(k, i), 4);
        const r = await this.leggiDID(did);
        if (!r) { if (++silenzi >= 25) throw new Error('La centralina motore non risponde più: il quadro è acceso?'); continue; }
        silenzi = 0;
        if (r.byte) trovati[did] = { byte: r.byte, visto: Date.now() };
        else if (r.negativa === 0x11) throw new Error('La centralina motore non accetta la lettura dei dati (servizio 22 non supportato).');
        else if (r.negativa !== 0x31 && r.negativa !== 0x12) altri[did] = r.negativa;
        if (i % 16 === 0) avanzamento(i, totale);
      }
    } finally {
      await this.elm.comando('ATST32').catch(() => {});
    }
    avanzamento(i, totale);
    return { prossimo: i, altri };
  }
}

// Riepilogo di un'osservazione: per ogni DID valori, min, max, cambi e il dato noto a cui somiglia.
export function riassumiOsservazione(campioni, noti) {
  const out = {};
  const dids = new Set(campioni.flatMap(c => Object.keys(c.did)));
  for (const did of dids) {
    const serie = campioni.map(c => (c.did[did] ? numero(c.did[did]) : null));
    const valori = serie.filter(v => v != null);
    const hexDiversi = new Set(campioni.map(c => (c.did[did] ? testoHex(c.did[did]) : null)).filter(Boolean));
    const r = { cambi: hexDiversi.size - 1, min: valori.length ? Math.min(...valori) : null, max: valori.length ? Math.max(...valori) : null, somiglia: null, letture: valori.length };
    if (valori.length && r.min !== r.max) {
      let migliore = null;
      for (const [pid, nome] of noti) {
        const k = correlazione(serie, campioni.map(c => c.noti[pid] ?? null));
        if (k != null && (!migliore || Math.abs(k) > Math.abs(migliore.k))) migliore = { pid, nome, k };
      }
      if (migliore && Math.abs(migliore.k) >= 0.8) r.somiglia = migliore;
      // Candidato temperatura alta (scarico o filtro): 2 byte, in decimi di kelvin arriva sopra 150 °C senza superare 950 °C.
      const lunghezze = new Set(campioni.map(c => (c.did[did] ? c.did[did].length : null)).filter(Boolean));
      // Una somiglianza con una temperatura (acqua, aria) non esclude: lo scarico che si raffredda mentre
      // l'acqua si scalda dà una correlazione forte ma per caso. Esclude solo giri, velocità, carico, pressione.
      // (anche lo scarico segue giri e carico, quindi esclude solo una copia quasi perfetta, |r| ≥ 0,95).
      const somigliaMovimento = r.somiglia && !['05', '0F'].includes(r.somiglia.pid) && Math.abs(r.somiglia.k) >= 0.95;
      if (lunghezze.size === 1 && lunghezze.has(2) && !somigliaMovimento && r.cambi >= 2) {
        const tMin = daKelvin10(r.min), tMax = daKelvin10(r.max);
        if (tMin >= -40 && tMax >= 150 && tMax <= 950 && tMax - tMin >= 40) r.caldo = { tMin, tMax };
      }
    }
    out[did] = r;
  }
  return out;
}
