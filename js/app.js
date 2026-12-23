// Lettore OBD — logica principale.
import { registra, righeRegistro, suRegistro, svuotaRegistro, testoErrore } from './registro.js?v=3.5.5';
import { PID, PID_SUPPORTO, pidNumerico, NOMI_PROTOCOLLO } from './pid.js?v=3.5.5';
import { descriviDTC } from './dtc.js?v=3.5.5';
import { decodificaVIN } from './vin.js?v=3.5.5';
import { TrasportoBLE, TrasportoSeriale } from './trasporti.js?v=3.5.5';
import { TrasportoDemo } from './demo.js?v=3.5.5';
import {
  ELM, senzaDati, leggiByte, leggiByteMultipli, pidSupportati, leggiDTC, leggiFermoImmagine,
  leggiTesto09, leggiCVN, leggiVIN, leggiStato
} from './elm.js?v=3.5.5';
import { salvaViaggio, eliminaViaggio, leggiViaggio, elencoViaggi } from './archivio.js?v=3.5.5';
import { miniGrafico, graficoCompleto, graficoTempo } from './grafico.js?v=3.5.5';
import { mostraMappa, legenda, SCALE, mappaPunto } from './mappa.js?v=3.5.5';
import { creaRefertoPDF, condividiPDF } from './referto.js?v=3.5.5';
import {
  inizializzaManutenzione, disegnaManutenzione, aggiornaKmDaAuto, aggiungiKmViaggio, scadenzeVicine,
  statoVoce, datiManutenzione, kmDaRifornimento
} from './manutenzione.js?v=3.5.5';
import {
  elencoAuto, autoAttiva, chiaveAuto, viaggioDellAuto, aggiungiAuto, rinominaAuto, eliminaAuto, scegliAuto,
  impostaVin, autoDaVin, datiProfili, importaProfili, BASI
} from './profili.js?v=3.5.5';
import { inizializzaRifornimenti, disegnaRifornimenti, datiRifornimenti, trattiConsumo } from './rifornimenti.js?v=3.5.5';
import { inizializzaNavigatore, apriMappa, chiudiMappa, puntoGPS, aggiornaNavigatore, navigazioneAttiva } from './navigatore.js?v=3.5.5';
import { disegnaStatistiche } from './statistiche.js?v=3.5.5';
import { MonitorSalute, valutaAvviamento } from './salute.js?v=3.5.5';
import { punteggioGuida } from './guida.js?v=3.5.5';
import { consiglioDTC, NOMI_URGENZA } from './consigli.js?v=3.5.5';
import { Registrazione, confrontoConfigurazioni } from './preparatore.js?v=3.5.5';
import { Scanner, ripristinaAdattatore } from './centraline.js?v=3.5.5';
import { MonitorDPF, fonteTemperatura, riepilogoDPF } from './dpf.js?v=3.5.5';
import {
  Esploratore, INTERVALLI, totaleIntervallo, numero as numeroDID, testoHex, testoLeggibile, testoNegativa, riassumiOsservazione,
  eElenco, SCALE_TEMPERATURA, leggiRisposta as rispostaDID
} from './esploratore.js?v=3.5.5';
import {
  verdettoRevisione, riassuntoDiagnosi, confrontaDiagnosi, aggiungiDiagnosi, aggiungiMisuraBatteria, analisiBatteria, creaICS
} from './controlli.js?v=3.5.5';

export const VERSIONE = '3.5.5';
const $ = id => document.getElementById(id);
const attendi = ms => new Promise(r => setTimeout(r, ms));
const formato = (v, dec = 0) => v.toLocaleString('it-IT', { minimumFractionDigits: dec, maximumFractionDigits: dec });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ================= Impostazioni ================= */
const PREDEFINITE = {
  carburante: 'benzina', cilindrata: 1.4, cilindri: 4, serbatoio: 50, prezzo: 1.85, taratura: 0,
  cruscotto: ['0D', '0C', '05', 'batteria', 'consumoIst', 'consumoMedio', '04', 'turbo'],
  grafici: ['0C', '0D', '05', 'consumoOra'], finestra: 60,
  soglie: { acqua: 108, olio: 135, giri: 0, batteria: 0, velocita: 0 },
  suoni: true, voce: false, protocollo: '0', veloce: true, riconnessione: true, baud: 38400,
  tema: 'scuro', gps: false, schermo: true, test: '0-100', etichetta: 'originale', strato: 'strade', voceNav: true
};
// Le impostazioni dello schermo e del collegamento valgono per tutte le auto; le altre sono di ogni auto.
const GLOBALI = ['tema', 'suoni', 'voce', 'schermo', 'gps', 'riconnessione', 'veloce', 'baud', 'strato', 'voceNav'];
const CHIAVE_IMP = chiaveAuto('obd-impostazioni');
let imp = carica(CHIAVE_IMP, {});
imp = { ...PREDEFINITE, ...imp, ...(carica('obd-globali', null) || {}), soglie: { ...PREDEFINITE.soglie, ...(imp.soglie || {}) } };
function carica(chiave, base) { try { return JSON.parse(localStorage.getItem(chiave)) || base; } catch (e) { return base; } }
function salvaImp() {
  try {
    localStorage.setItem(CHIAVE_IMP, JSON.stringify(imp));
    const g = {}; GLOBALI.forEach(k => { g[k] = imp[k]; });
    localStorage.setItem('obd-globali', JSON.stringify(g));
  } catch (e) { /* spazio esaurito */ }
}

const CARBURANTI = {
  benzina: { afr: 14.7, dens: 745, co2: 2392, unita: 'L' },
  diesel: { afr: 14.5, dens: 832, co2: 2640, unita: 'L' },
  gpl: { afr: 15.5, dens: 540, co2: 1665, unita: 'L' },
  metano: { afr: 17.2, dens: 1000, co2: 2750, unita: 'kg' },
  etanolo: { afr: 9.8, dens: 785, co2: 1610, unita: 'L' }
};

/* ================= Stato ================= */
const stato = {
  collegato: false, leggendo: false, inCiclo: false, pausa: false, manuale: false,
  supportati: new Set(), valori: {}, testi: {}, aggiornato: {}, batteria: null, baro: 101,
  can: true, multipla: false, multiOk: false, multiFallite: 0, mancantiMulti: {}, nulli: {},
  protocollo: '', versioneAdattatore: '', nome: '', giro: 0, letturaAuto: null, gps: null
};
let trasporto = null, elm = null;
const storia = {};           // id grandezza → [{t, v}]
const STORIA_MS = 10 * 60 * 1000;

/* ================= Grandezze (dati e valori calcolati) ================= */
function fonteCarburante() {
  const s = p => stato.supportati.has(p);
  if (s('5E')) return { tipo: 'centralina', pids: ['5E'] };
  if (s('A2') && s('0C')) return { tipo: 'iniezione', pids: ['A2', '0C'] };
  if (s('10')) return { tipo: 'flusso aria', pids: ['10', '0C'] };
  if (s('0B') && s('0C') && s('0F')) return { tipo: 'pressione collettore', pids: ['0B', '0C', '0F'] };
  return null;
}
function litriOra() {
  const v = stato.valori, c = CARBURANTI[imp.carburante], f = fonteCarburante();
  if (!f) return null;
  if (v['0C'] !== undefined && v['0C'] < 100 && f.tipo !== 'centralina') return 0;
  let lh = null;
  if (f.tipo === 'centralina') lh = v['5E'];
  else if (f.tipo === 'iniezione' && v.A2 != null && v['0C'] != null) lh = v.A2 * imp.cilindri * v['0C'] / 2 * 60 / 1000 / c.dens;
  else if (f.tipo === 'flusso aria' && v['10'] != null) lh = v['10'] * 3600 / c.afr / c.dens;
  else if (f.tipo === 'pressione collettore' && v['0B'] != null && v['0C'] != null && v['0F'] != null) {
    const maf = v['0B'] * imp.cilindrata * 0.85 * v['0C'] / 120 / (0.287 * (v['0F'] + 273.15));
    lh = maf * 3600 / c.afr / c.dens;
  }
  return lh == null ? null : lh * (1 + (imp.taratura || 0) / 100);
}

const CALCOLATI = {
  batteria: { nome: 'Batteria', unita: 'V', dec: 1, richiede: [], valore: () => stato.batteria, disp: () => true },
  consumoOra: { nome: 'Consumo istantaneo', unita: 'L/h', dec: 1, richiede: () => (fonteCarburante() || {}).pids || [],
    valore: litriOra, disp: () => !!fonteCarburante() },
  consumoIst: { nome: 'Consumo istantaneo', unita: 'L/100 km', dec: 1, richiede: () => [...((fonteCarburante() || {}).pids || []), '0D'],
    valore: () => { const lh = litriOra(), v = stato.valori['0D']; return lh != null && v >= 5 ? Math.min(99, lh / v * 100) : null; },
    alternativo: () => { const lh = litriOra(); return stato.valori['0D'] < 5 && lh != null ? [formato(lh, 1), 'L/h'] : null; }, disp: () => !!fonteCarburante() && stato.supportati.has('0D') },
  consumoMedio: { nome: 'Consumo medio viaggio', unita: 'L/100 km', dec: 1, richiede: [],
    valore: () => (viaggio && viaggio.km > 0.3 ? viaggio.litri / viaggio.km * 100 : null), disp: () => !!fonteCarburante() },
  kmLitro: { nome: 'Km con un litro (viaggio)', unita: 'km/L', dec: 1, richiede: [],
    valore: () => (viaggio && viaggio.litri > 0.05 ? viaggio.km / viaggio.litri : null), disp: () => !!fonteCarburante() },
  turbo: { nome: 'Pressione turbo', unita: 'bar', dec: 2, richiede: ['0B'],
    valore: () => (stato.valori['0B'] != null ? (stato.valori['0B'] - stato.baro) / 100 : null), disp: () => stato.supportati.has('0B'), min: -1, max: 2.5 },
  coppia: { nome: 'Coppia motore', unita: 'Nm', dec: 0, richiede: ['62', '63'],
    valore: () => (stato.valori['62'] != null && stato.valori['63'] != null ? Math.max(0, stato.valori['62']) / 100 * stato.valori['63'] : null),
    disp: () => stato.supportati.has('62') && stato.supportati.has('63') },
  potenza: { nome: 'Potenza (stimata)', unita: 'CV', dec: 0, richiede: ['62', '63', '0C'],
    valore: () => { const c = CALCOLATI.coppia.valore(), g = stato.valori['0C']; return c != null && g != null ? c * g / 9549 * 1.36 : null; },
    disp: () => stato.supportati.has('62') && stato.supportati.has('63') && stato.supportati.has('0C') },
  autonomia: { nome: 'Autonomia stimata', unita: 'km', dec: 0, richiede: ['2F'],
    valore: () => { const l = stato.valori['2F'], m = CALCOLATI.consumoMedio.valore(); return l != null && m ? l / 100 * imp.serbatoio / m * 100 : null; },
    disp: () => stato.supportati.has('2F') && !!fonteCarburante() },
  kmViaggio: { nome: 'Km del viaggio', unita: 'km', dec: 1, richiede: ['0D'], valore: () => (viaggio ? viaggio.km : null), disp: () => true },
  costoViaggio: { nome: 'Costo del viaggio', unita: '€', dec: 2, richiede: [], valore: () => (viaggio ? viaggio.litri * imp.prezzo : null), disp: () => !!fonteCarburante() },
  velGPS: { nome: 'Velocità GPS', unita: 'km/h', dec: 0, richiede: [], valore: () => (stato.gps && stato.gps.v != null ? stato.gps.v : null), disp: () => imp.gps }
};

function grandezza(id) {
  if (CALCOLATI[id]) return { id, ...CALCOLATI[id] };
  const p = PID[id];
  if (!p || !pidNumerico(id)) return null;
  return { id, nome: p.corto || p.nome, unita: p.unita, dec: p.dec, max: p.max, min: p.min, richiede: [id],
    valore: () => stato.valori[id], disp: () => stato.supportati.has(id) };
}
const richiesti = g => (typeof g.richiede === 'function' ? g.richiede() : g.richiede);
function tutteLeGrandezze() {
  const ids = [...Object.keys(CALCOLATI), ...Object.keys(PID).filter(pidNumerico)];
  return ids.map(grandezza).filter(Boolean);
}
const disponibile = g => !stato.collegato || g.disp();

/* ================= Interfaccia: stato e schede ================= */
function impostaStato(testo, tipo) {
  $('testoStato').textContent = testo;
  $('pallino').className = 'pallino' + (tipo ? ' ' + tipo : '');
}
function aggiornaPulsanti() {
  const c = stato.collegato;
  const occupato = c || !!trasporto;
  $('btnConnetti').hidden = occupato;
  $('btnConnetti').disabled = !navigator.bluetooth;
  $('btnUSB').hidden = occupato || !navigator.serial;
  $('btnDemo').hidden = occupato;
  $('btnDisconnetti').hidden = !occupato;
  $('btnDisconnetti').disabled = false;
  ['btnLeggiErrori', 'btnCancellaErrori', 'btnInfoAuto', 'btnInvia', 'btnNuovoViaggio', 'btnTestBatteria', 'btnCentraline', 'btnRevisione', 'btnEspCerca', 'btnEspOsserva'].forEach(id => { $(id).disabled = !c || (id === 'btnCentraline' && !!scansione); });
  $('btnPrepAvvia').disabled = !c && !(registrazione && registrazione.attiva);
}
let schedaAttiva = 'cruscotto';
function mostraScheda(nome) {
  if (schedaAttiva === 'mappa' && nome !== 'mappa') chiudiMappa();
  schedaAttiva = nome;
  document.querySelectorAll('#schede button').forEach(x => x.classList.toggle('attiva', x.dataset.scheda === nome));
  document.querySelectorAll('section.scheda').forEach(s => s.classList.toggle('attiva', s.id === nome));
  if (nome === 'terminale') disegnaRegistro();
  if (nome === 'viaggi') { disegnaViaggio(); disegnaElencoViaggi(); }
  if (nome === 'dati') preparaTabDati();
  if (nome === 'grafici') preparaGrafici();
  if (nome === 'prestazioni') disegnaPrestazioni();
  if (nome === 'manutenzione') disegnaManutenzione();
  if (nome === 'pieni') disegnaPieni();
  if (nome === 'viaggi') disegnaParcheggio();
  if (nome === 'auto') { disegnaSalute(); disegnaTrendBatteria(); disegnaDPF(); }
  if (nome === 'terminale') disegnaEsploratore();
  if (nome === 'mappa') apriMappa();
  disegna();
}

/* ================= Collegamento ================= */
async function collega(tipo) {
  sbloccaAudio();
  stato.manuale = false;
  trasporto = tipo === 'demo' ? new TrasportoDemo() : tipo === 'usb' ? new TrasportoSeriale(Number(imp.baud)) : new TrasportoBLE();
  const t = trasporto;
  t.onDisconnesso = () => connessionePersa(t);
  aggiornaPulsanti();
  try {
    impostaStato('Collegamento…', 'lavoro');
    stato.nome = await t.connetti();
    await inizializza();
    stato.collegato = true;
    aggiornaPulsanti();
    impostaStato('Collegato: ' + stato.nome, 'ok');
    if (imp.schermo) attivaSchermo(true);
    if (imp.gps && tipo !== 'demo') avviaGPS();
    salute.azzera(); avvisiSalute.clear();
    nuovoViaggio();
    preparaCruscotto();
    if (schedaAttiva === 'dati') preparaTabDati();
    if (schedaAttiva === 'grafici') preparaGrafici();
    avviaLettura();
    setTimeout(() => leggiInfoAuto(true), 1500);
  } catch (e) {
    if (e && e.soloBatteria) {
      chiudi('Quadro spento: misurata la batteria', '');
      const prima = misureBatteria(), dopo = aggiungiMisuraBatteria(prima, e.soloBatteria, Date.now(), 'spento');
      if (dopo !== prima) localStorage.setItem(CHIAVE_BATTERIA, JSON.stringify(dopo));
      registra('Batteria a quadro spento: ' + e.soloBatteria.toFixed(2) + ' V');
      const a = analisiBatteria(dopo);
      if (schedaAttiva === 'auto') disegnaTrendBatteria();
      alert('🔋 Il quadro è spento: ho misurato solo la batteria.\n\n' + e.soloBatteria.toFixed(2).replace('.', ',') + ' V a riposo. ' + a.testo +
        '\n\nPer leggere i dati dell\'auto accendi il quadro e premi di nuovo «Collega».');
      return;
    }
    const passo = t && t.passo ? ' (durante: ' + t.passo + ')' : '';
    registra('Errore' + passo + ': ' + testoErrore(e));
    const annullato = e && e.name === 'NotFoundError' && /cancel|annull|chooser/i.test(e.message || '');
    chiudi(annullato ? 'Non collegato' : 'Errore', annullato ? '' : 'errore');
    if (!annullato) alert('Collegamento non riuscito' + passo + ':\n' + testoErrore(e) + '\n\nApri la scheda Terminale e premi «Copia registro».');
  }
}

async function inizializza() {
  elm = new ELM(trasporto);
  impostaStato('Inizializzo ' + stato.nome + '…', 'lavoro');
  await elm.comando('ATZ', 5000).catch(() => {});
  await attendi(300);
  for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1']) await elm.comando(c).catch(() => {});
  await elm.comando('ATSP' + imp.protocollo).catch(() => {});
  stato.versioneAdattatore = await elm.comando('ATI').catch(() => '');
  const rv0 = parseFloat((await elm.comando('ATRV').catch(() => '')).replace(',', '.'));
  impostaStato('Cerco la centralina…', 'lavoro');
  stato.supportati = await pidSupportati(elm);
  stato.misuraRiposo = false; stato.inizioCollegamento = Date.now();
  if (!stato.supportati.size && rv0 > 8 && rv0 < 16 && trasporto.tipo !== 'demo') {
    const e = new Error('Quadro spento'); e.soloBatteria = rv0; throw e;
  }
  if (!stato.supportati.size) throw new Error("L'auto non risponde. Il quadro è acceso? L'adattatore è inserito bene? Prova a scegliere il protocollo a mano in Impostazioni.");
  const prot = await elm.comando('ATDPN').catch(() => '');
  const p = parseInt(prot.replace(/^A/i, '').trim(), 16);
  stato.can = isNaN(p) || (p >= 6 && p <= 9);
  stato.numeroProtocollo = isNaN(p) ? imp.protocollo : p.toString(16).toUpperCase();
  stato.protocollo = (await elm.comando('ATDP').catch(() => '')).replace(/^AUTO,\s*/i, '');
  registra('Protocollo ' + stato.protocollo + ' (' + prot + ') — dati disponibili: ' + [...stato.supportati].join(' '));
  // Con CAN, le letture continue vanno solo alla centralina motore: più veloci e senza risposte doppie.
  elm.indirizzi = null;
  if (stato.can && !isNaN(p)) {
    const indirizzi = (p === 6 || p === 8) ? { fisico: '7E0', funzionale: '7DF' } : { fisico: 'DA10F1', funzionale: 'DB33F1' };
    elm.indirizzi = indirizzi;
    elm.intestazione = indirizzi.funzionale;
    await elm.indirizza('fisico');
    const prova = await elm.comando('0100').catch(() => '');
    if (senzaDati(prova)) {
      registra('La centralina motore non risponde all\'indirizzo diretto: uso quello generale');
      await elm.indirizza('funzionale');
      elm.indirizzi = null;
    }
  }
  stato.multipla = stato.can && imp.veloce;
  stato.multiOk = false; stato.multiFallite = 0; stato.mancantiMulti = {}; stato.nulli = {};
  stato.valori = {}; stato.testi = {};
  if (stato.supportati.has('33')) {
    const b = await leggiByte(elm, '33').catch(() => null);
    if (b) stato.baro = b[0];
  }
}

function chiudi(testo, tipo) {
  stato.leggendo = false;
  stato.collegato = false;
  const t = trasporto; trasporto = null; elm = null;
  if (t) { try { t.disconnetti(); } catch (e) { /* già chiuso */ } }
  chiudiViaggio();
  fermaGPS();
  if (dpf.scollegato()) salvaDPF('interrotta');
  if (registrazione && registrazione.attiva) { registrazione.ferma(); aggiornaVistaRegistrazione(); }
  aggiornaPulsanti();
  impostaStato(testo || 'Non collegato', tipo || '');
}

async function connessionePersa(t) {
  if (t !== trasporto || stato.manuale) return;
  registra('Il collegamento con l\'adattatore si è interrotto');
  if (!imp.riconnessione || !t.riconnetti) { chiudi('Adattatore scollegato', 'errore'); return; }
  stato.leggendo = false;
  stato.collegato = false;
  aggiornaPulsanti();
  for (let i = 1; i <= 20 && trasporto === t && !stato.manuale; i++) {
    impostaStato('Ricollego… (tentativo ' + i + ')', 'lavoro');
    await attendi(i === 1 ? 1000 : 3000);
    if (trasporto !== t || stato.manuale) return;
    try {
      await t.riconnetti();
      const vecchiSupportati = stato.supportati;
      await inizializza();
      if (!stato.supportati.size) stato.supportati = vecchiSupportati;
      stato.collegato = true;
      aggiornaPulsanti();
      impostaStato('Collegato: ' + stato.nome, 'ok');
      registra('Ricollegato');
      avviaLettura();
      return;
    } catch (e) { registra('Tentativo ' + i + ' non riuscito: ' + testoErrore(e)); }
  }
  if (trasporto === t) chiudi('Adattatore scollegato', 'errore');
}

/* ================= Lettura continua ================= */
// Ferma la lettura continua il tempo di un'operazione (errori, informazioni…).
// Le operazioni speciali (errori, centraline, informazioni, esploratore…) si mettono in fila:
// due insieme manderebbero comandi mescolati all'adattatore.
let filaSospensioni = Promise.resolve();
function sospendi(f) {
  const turno = filaSospensioni.then(async () => {
    stato.pausa = true;
    while (stato.inCiclo) await attendi(30);
    try { return await f(); } finally { stato.pausa = false; }
  });
  filaSospensioni = turno.catch(() => {});
  return turno;
}

function pidDaLeggere() {
  const ids = new Set(['0D', '0C']);
  imp.cruscotto.forEach(id => ids.add(id));
  if (schedaAttiva === 'grafici' || graficiAttivi) imp.grafici.forEach(id => ids.add(id));
  if (imp.soglie.acqua) ids.add('05');
  if (imp.soglie.olio) ids.add('5C');
  ['consumoOra', 'consumoIst', 'autonomia'].forEach(id => ids.add(id));
  if (hudAperto) ['05', 'consumoIst'].forEach(id => ids.add(id));
  ['06', '07', '05'].forEach(id => ids.add(id));  // salute del motore
  const fonteDPF = fonteTemperatura(stato.supportati);
  if (fonteDPF) ids.add(fonteDPF.pid);
  if (stato.supportati.has('7A')) ids.add('7A');
  if (registrazione && registrazione.attiva) registrazione.pids.forEach(id => ids.add(id));
  const pids = [];
  for (const id of ids) {
    const g = grandezza(id);
    if (!g) continue;
    for (const p of richiesti(g)) if (stato.supportati.has(p) && PID[p] && !pids.includes(p)) pids.push(p);
  }
  return pids.filter(p => !(stato.nulli[p] >= 5 && stato.giro % 20));
}

function salvaValore(pid, b) {
  if (!b) {
    stato.nulli[pid] = (stato.nulli[pid] || 0) + 1;
    return;
  }
  stato.nulli[pid] = 0;
  const p = PID[pid];
  if (p.testo) stato.testi[pid] = p.testo(b);
  if (p.f) {
    const v = p.f(b);
    if (v == null || isNaN(v)) return;
    stato.valori[pid] = v;
    stato.aggiornato[pid] = Date.now();
    aggiungiStoria(pid, v);
    if (pid === '0D') aggiornaPrestazione(Date.now(), v);
  }
}

async function leggiGruppo(pids) {
  const singoli = [];
  const veloci = stato.multipla ? pids.filter(p => PID[p].n <= 4 && !(stato.mancantiMulti[p] >= 3)) : [];
  for (let i = 0; i < veloci.length; i += 6) {
    const gruppo = veloci.slice(i, i + 6);
    const esito = gruppo.length > 1 ? await leggiByteMultipli(elm, gruppo).catch(() => null) : null;
    if (!esito) {
      if (gruppo.length > 1 && !stato.multiOk && ++stato.multiFallite >= 2) {
        stato.multipla = false;
        registra("L'auto non accetta più dati per richiesta: passo alla lettura uno alla volta");
      }
      singoli.push(...gruppo);
      continue;
    }
    stato.multiOk = true;
    for (const p of gruppo) {
      if (esito[p]) { salvaValore(p, esito[p]); stato.mancantiMulti[p] = 0; }
      else { stato.mancantiMulti[p] = (stato.mancantiMulti[p] || 0) + 1; singoli.push(p); }
    }
  }
  for (const p of pids) if (!veloci.includes(p)) singoli.push(p);
  for (const p of singoli) salvaValore(p, await leggiByte(elm, p).catch(() => null));
}

let fallimentiDiFila = 0;
async function avviaLettura() {
  if (stato.leggendo) return;
  stato.leggendo = true;
  const mio = elm;
  while (stato.leggendo && elm === mio) {
    if (stato.pausa) { await attendi(100); continue; }
    stato.inCiclo = true;
    elm.silenzioso = !$('registroLetture').checked;
    try {
      const pids = pidDaLeggere();
      await leggiGruppo(pids);
      // A rotazione, un dato in più per la scheda «Tutti i dati» (più spesso se è aperta).
      const altri = [...stato.supportati].filter(p => PID[p] && (PID[p].f || PID[p].testo) && p !== '01' && !pids.includes(p) && !PID_SUPPORTO.includes(p));
      const registrando = registrazione && registrazione.attiva;
      if (altri.length && !registrando && (schedaAttiva === 'dati' || stato.giro % 4 === 0)) {
        const p = altri[stato.giro % altri.length];
        salvaValore(p, await leggiByte(elm, p).catch(() => null));
      }
      const filtroMB = stato.can && !fonteTemperatura(stato.supportati) ? datiEsp().dpf : null;
      if (filtroMB && stato.giro % 3 === 0) {
        const r = rispostaDID(await elm.comando('22' + filtroMB.did, 1500).catch(() => ''), filtroMB.did);
        if (r && r.byte && r.byte.length) { stato.valori.filtroMB = SCALE_TEMPERATURA[filtroMB.scala].f(numeroDID(r.byte)); stato.aggiornato.filtroMB = Date.now(); }
      }
      if (stato.giro % (registrando ? 20 : 5) === 0) {
        const r = await elm.comando('ATRV').catch(() => '');
        const v = parseFloat(r.replace(',', '.'));
        if (!isNaN(v)) { stato.batteria = v; aggiungiStoria('batteria', v); misuraBatteriaRiposo(v); }
      }
      fallimentiDiFila = 0;
      if (stato.collegato) impostaStato('Collegato: ' + stato.nome, 'ok');
    } catch (e) {
      fallimentiDiFila++;
      registra('Lettura non riuscita: ' + testoErrore(e));
      if (fallimentiDiFila >= 3) impostaStato("L'auto non risponde…", 'lavoro');
      await attendi(500);
    } finally {
      if (elm) elm.silenzioso = false;
      stato.inCiclo = false;
    }
    dopoLettura();
    stato.giro++;
    await attendi(30);
  }
}

function aggiungiStoria(id, v) {
  const a = storia[id] || (storia[id] = []);
  const t = Date.now();
  a.push({ t, v });
  while (a.length && a[0].t < t - STORIA_MS) a.shift();
}

// In «Prova senza auto» con il GPS attivo, la posizione è simulata seguendo la velocità.
let gpsFinto = null;
function simulaGPS() {
  const ora = Date.now(), v = stato.valori['0D'] || 0;
  if (!gpsFinto) gpsFinto = { lat: 45.4642, lon: 9.19, rotta: 40, t: ora };
  const dt = (ora - gpsFinto.t) / 1000;
  gpsFinto.t = ora;
  if (dt <= 0 || dt > 5) return;
  gpsFinto.rotta += (Math.sin(ora / 9000) * 25 + (v < 40 ? 15 : 0) * Math.sin(ora / 2500)) * dt / 4;
  const metri = v / 3.6 * dt, r = gpsFinto.rotta * Math.PI / 180;
  gpsFinto.lat += metri * Math.cos(r) / 111320;
  gpsFinto.lon += metri * Math.sin(r) / (111320 * Math.cos(gpsFinto.lat * Math.PI / 180));
  const nuovo = { lat: Math.round(gpsFinto.lat * 1e6) / 1e6, lon: Math.round(gpsFinto.lon * 1e6) / 1e6, v, acc: 5, t: ora };
  if (stato.gps && viaggio) viaggio.kmGPS += distanzaKm(stato.gps, nuovo);
  stato.gps = nuovo;
  puntoGPS(nuovo, true);
}

function dopoLettura() {
  if (trasporto && trasporto.tipo === 'demo' && imp.gps) simulaGPS();
  for (const id of Object.keys(CALCOLATI)) {
    if (id === 'batteria') continue;
    const v = CALCOLATI[id].valore();
    if (v != null && !isNaN(v)) aggiungiStoria(id, v);
  }
  aggiornaViaggio();
  controllaAllarmi();
  salute.aggiorna(stato.valori, stato.batteria);
  controllaSalute();
  controllaDPF();
  if (registrazione && registrazione.attiva) {
    registrazione.aggiungi(stato.valori, stato.aggiornato, {
      turbo: CALCOLATI.turbo.valore(), potenza: CALCOLATI.potenza.valore(), batteria: stato.batteria
    });
  }
}

/* ================= Cruscotto ================= */
function preparaCruscotto() {
  const griglia = $('griglia');
  griglia.textContent = '';
  imp.cruscotto.forEach((id, i) => {
    const g = grandezza(id);
    if (!g) return;
    const r = document.createElement('div');
    r.className = 'riquadro' + (i === 0 ? ' grande' : '');
    r.dataset.id = id;
    r.innerHTML = '<canvas class="mini"></canvas><div class="etichetta"></div><div class="valore"><span class="num">–</span><span class="unita"></span></div>' +
      (g.max ? '<div class="barra"><div></div></div>' : '');
    r.querySelector('.etichetta').textContent = g.nome;
    r.querySelector('.unita').textContent = g.unita;
    if (stato.collegato && !g.disp()) r.querySelector('.num').textContent = 'n.d.';
    r.addEventListener('click', () => {
      imp.grafici = [id, ...imp.grafici.filter(x => x !== id)].slice(0, 4);
      salvaImp();
      mostraScheda('grafici');
    });
    griglia.append(r);
  });
}
function disegnaCruscotto() {
  document.querySelectorAll('#griglia .riquadro').forEach(r => {
    const g = grandezza(r.dataset.id);
    if (!g) return;
    const v = g.valore();
    const num = r.querySelector('.num');
    const alt = (v == null || isNaN(v)) && g.alternativo ? g.alternativo() : null;
    if (stato.collegato && !g.disp()) num.textContent = 'n.d.';
    else num.textContent = alt ? alt[0] : v == null || isNaN(v) ? '–' : formato(v, g.dec);
    r.querySelector('.unita').textContent = alt ? alt[1] : g.unita;
    const barra = r.querySelector('.barra > div');
    if (barra && v != null) {
      const min = g.min || 0;
      barra.style.width = Math.max(0, Math.min(100, (v - min) / (g.max - min) * 100)) + '%';
      barra.classList.toggle('alta', r.dataset.id === '0C' && imp.soglie.giri ? v > imp.soglie.giri : v / g.max > 0.85 && r.dataset.id === '0C');
    }
    r.classList.toggle('allarme', allarmiAttivi.has(r.dataset.id));
    if (storia[r.dataset.id]) miniGrafico(r.querySelector('canvas'), storia[r.dataset.id], 60);
  });
}
function disegnaEditor() {
  const ed = $('editorCruscotto');
  ed.textContent = '';
  const scelti = imp.cruscotto.map(grandezza).filter(Boolean);
  const altri = tutteLeGrandezze().filter(g => !imp.cruscotto.includes(g.id))
    .sort((a, b) => (disponibile(b) - disponibile(a)) || a.nome.localeCompare(b.nome));
  const voce = (g, scelto, i) => {
    const d = document.createElement('div');
    d.className = 'voce' + (disponibile(g) ? '' : ' non-disp');
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = scelto;
    cb.addEventListener('change', () => {
      imp.cruscotto = scelto ? imp.cruscotto.filter(x => x !== g.id) : [...imp.cruscotto, g.id];
      salvaImp(); preparaCruscotto(); disegnaEditor();
    });
    const s = document.createElement('span');
    s.textContent = g.nome + (g.unita ? ' (' + g.unita + ')' : '') + (disponibile(g) ? '' : ' — non disponibile su questa auto');
    d.append(cb, s);
    if (scelto) {
      const su = document.createElement('button'); su.className = 'piccolo'; su.textContent = '↑'; su.disabled = i === 0;
      su.addEventListener('click', () => { const a = imp.cruscotto; [a[i - 1], a[i]] = [a[i], a[i - 1]]; salvaImp(); preparaCruscotto(); disegnaEditor(); });
      const giu = document.createElement('button'); giu.className = 'piccolo'; giu.textContent = '↓'; giu.disabled = i === imp.cruscotto.length - 1;
      giu.addEventListener('click', () => { const a = imp.cruscotto; [a[i + 1], a[i]] = [a[i], a[i + 1]]; salvaImp(); preparaCruscotto(); disegnaEditor(); });
      d.append(su, giu);
    }
    ed.append(d);
  };
  const t1 = document.createElement('div'); t1.className = 'nota'; t1.textContent = 'Nel cruscotto (il primo è il riquadro grande):';
  ed.append(t1);
  scelti.forEach((g, i) => voce(g, true, i));
  const t2 = document.createElement('div'); t2.className = 'nota'; t2.style.marginTop = '10px'; t2.textContent = 'Da aggiungere:';
  ed.append(t2);
  altri.forEach(g => voce(g, false));
}

/* ================= Grafici ================= */
let graficiInPausa = false, graficiAttivi = false;
function preparaGrafici() {
  const cont = $('pannelliGrafici');
  cont.textContent = '';
  const tutte = tutteLeGrandezze().filter(disponibile);
  for (let i = 0; i < 4; i++) {
    const p = document.createElement('div');
    p.className = 'pannello-grafico';
    const testa = document.createElement('div'); testa.className = 'testa';
    const sel = document.createElement('select');
    sel.innerHTML = '<option value="">— nessuno —</option>' +
      tutte.map(g => '<option value="' + g.id + '">' + esc(g.nome + (g.unita ? ' (' + g.unita + ')' : '')) + '</option>').join('');
    sel.value = imp.grafici[i] || '';
    sel.addEventListener('change', () => { imp.grafici[i] = sel.value; imp.grafici = imp.grafici.slice(0, 4); salvaImp(); disegnaGrafici(); });
    const att = document.createElement('span'); att.className = 'attuale';
    testa.append(sel, att);
    const c = document.createElement('canvas');
    p.append(testa, c);
    cont.append(p);
  }
  $('finestraGrafico').value = String(imp.finestra);
  disegnaGrafici();
}
function disegnaGrafici() {
  if (graficiInPausa) return;
  document.querySelectorAll('#pannelliGrafici .pannello-grafico').forEach((p, i) => {
    const id = imp.grafici[i];
    const c = p.querySelector('canvas');
    p.querySelector('canvas').style.display = id ? '' : 'none';
    const g = id && grandezza(id);
    if (!g) { p.querySelector('.attuale').textContent = ''; return; }
    const v = g.valore();
    p.querySelector('.attuale').textContent = v == null || isNaN(v) ? '–' : formato(v, g.dec) + ' ' + g.unita;
    graficoCompleto(c, storia[id] || [], Number(imp.finestra), { colore: ['#3fa7ff', '#3ccf7a', '#f5b83d', '#ff7ab6'][i] });
  });
}

/* ================= Tutti i dati ================= */
function preparaTabDati() {
  const tab = $('tabDati');
  tab.textContent = '';
  const pids = [...stato.supportati].filter(p => PID[p] && (PID[p].f || PID[p].testo) && p !== '01' && !PID_SUPPORTO.includes(p)).sort();
  if (!pids.length) { tab.innerHTML = '<tr><td class="vuoto">Collega l\'adattatore.</td></tr>'; return; }
  for (const p of pids) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td class="sx"></td><td></td>';
    tr.firstChild.textContent = PID[p].nome;
    tr.firstChild.title = 'PID ' + p;
    tr.lastChild.id = 'dato_' + p;
    tab.append(tr);
  }
  disegnaTabDati();
}
function disegnaTabDati() {
  for (const p of stato.supportati) {
    const el = $('dato_' + p);
    if (!el) continue;
    if (PID[p].testo && stato.testi[p]) el.textContent = stato.testi[p];
    else if (stato.valori[p] != null) el.textContent = formato(stato.valori[p], PID[p].dec) + ' ' + PID[p].unita;
  }
}

/* ================= Errori ================= */
let ultimoReferto = null;
async function leggiErrori() {
  if (!elm) return;
  const btn = $('btnLeggiErrori');
  btn.disabled = true; btn.textContent = 'Lettura…';
  try {
    await sospendi(async () => {
      await elm.indirizza('funzionale');
      const st = await leggiStato(elm).catch(() => null);
      mostraSpia(st);
      const memorizzati = await leggiDTC(elm, '03', stato.can);
      const inAttesa = (await leggiDTC(elm, '07', stato.can).catch(() => [])).filter(c => !memorizzati.includes(c));
      const permanenti = stato.can ? await leggiDTC(elm, '0A', true).catch(() => []) : [];
      await elm.indirizza('fisico');
      const fermo = memorizzati.length ? await leggiFermoImmagine(elm).catch(() => null) : null;
      ultimoReferto = { data: new Date(), memorizzati, inAttesa, permanenti, fermo, spia: st };
    });
    registraDiagnosi(ultimoReferto);
    disegnaErrori();
  } catch (e) {
    alert('Lettura degli errori non riuscita: ' + testoErrore(e));
  } finally {
    btn.disabled = !stato.collegato; btn.textContent = 'Leggi errori';
  }
}
function mostraSpia(st) {
  if (!st) return;
  $('iconaSpia').textContent = st.spia ? '🟠' : '🟢';
  $('testoSpia').textContent = 'Spia motore ' + (st.spia ? 'ACCESA' : 'spenta') + ' — errori memorizzati: ' + st.quanti;
}
function disegnaErrori() {
  const r = ultimoReferto;
  const elenco = $('elencoErrori');
  elenco.textContent = '';
  $('btnCondividiErrori').disabled = !r;
  if (!r) return;
  const tutti = [...r.memorizzati.map(c => [c, 'memorizzato']), ...r.inAttesa.map(c => [c, 'in osservazione']),
    ...r.permanenti.filter(c => !r.memorizzati.includes(c)).map(c => [c, 'permanente'])];
  if (r.confronto && !r.confronto.prima && (r.confronto.nuovi.length || r.confronto.spariti.length)) {
    const av = document.createElement('div'); av.className = 'codice confronto' + (r.confronto.nuovi.length ? ' nuovo' : '');
    const b = document.createElement('b');
    b.textContent = r.confronto.nuovi.length ? '🆕 Errori nuovi rispetto all\'ultima lettura: ' + r.confronto.nuovi.join(', ') : '✅ Rispetto all\'ultima lettura non ci sono errori nuovi';
    av.append(b);
    if (r.confronto.spariti.length) { const p = document.createElement('p'); p.textContent = 'Non ci sono più: ' + r.confronto.spariti.join(', ') + '.'; av.append(p); }
    elenco.append(av);
  }
  if (!tutti.length) {
    elenco.insertAdjacentHTML('beforeend', '<div class="codice"><b>Nessun errore</b><p>La centralina non ha codici di errore.</p></div>');
  }
  const marca = vinDecodificato ? vinDecodificato.costruttore.split(' (')[0] : '';
  for (const [codice, tipo] of tutti) {
    const d = document.createElement('div'); d.className = 'codice';
    const t = document.createElement('span');
    t.className = 'tipo' + (tipo === 'in osservazione' ? ' attesa' : tipo === 'permanente' ? ' permanente' : '');
    t.textContent = tipo;
    const b = document.createElement('b'); b.textContent = codice;
    const p = document.createElement('p'); p.textContent = descriviDTC(codice);
    const cons = consiglioDTC(codice);
    const urg = document.createElement('span'); urg.className = 'urgenza ' + cons.urgenza; urg.textContent = NOMI_URGENZA[cons.urgenza];
    const guida = document.createElement('p'); guida.textContent = cons.guida; guida.style.color = 'var(--testo)';
    const det = document.createElement('details'); det.className = 'consigli';
    det.innerHTML = '<summary>Cause probabili e cosa fare</summary><ul></ul><p></p>';
    cons.cause.forEach(c => { const li = document.createElement('li'); li.textContent = c; det.querySelector('ul').append(li); });
    det.querySelector('p').textContent = cons.cosaFare;
    const a = document.createElement('a');
    a.href = 'https://www.google.com/search?q=' + encodeURIComponent(codice + ' ' + marca + ' causa');
    a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Cerca cause e soluzioni ↗';
    d.append(t, b, p, urg, guida, det, a);
    elenco.append(d);
  }
  const fi = $('fermoImmagine');
  fi.textContent = '';
  if (r.fermo && r.fermo.valori.length) {
    const h = document.createElement('h2'); h.textContent = 'Fermo immagine — situazione quando è comparso ' + r.fermo.codice;
    const tab = document.createElement('table'); tab.className = 'tabella';
    for (const { pid, b } of r.fermo.valori) {
      const p = PID[pid];
      const tr = document.createElement('tr');
      tr.innerHTML = '<td class="sx"></td><td></td>';
      tr.firstChild.textContent = p.nome;
      tr.lastChild.textContent = p.testo ? p.testo(b) : formato(p.f(b), p.dec) + ' ' + p.unita;
      tab.append(tr);
    }
    fi.append(h, tab);
  }
}
function testoReferto() {
  const r = ultimoReferto;
  if (!r) return '';
  const righe = ['Diagnosi OBD — ' + r.data.toLocaleString('it-IT')];
  if (vinLetto) righe.push('Telaio: ' + vinLetto + (vinDecodificato ? ' (' + vinDecodificato.costruttore + (vinDecodificato.anno ? ', ' + vinDecodificato.anno : '') + ')' : ''));
  if (r.spia) righe.push('Spia motore: ' + (r.spia.spia ? 'accesa' : 'spenta'));
  const blocco = (titolo, l) => {
    if (!l.length) return;
    righe.push('', titolo + ':');
    l.forEach(c => { const k = consiglioDTC(c); righe.push('  ' + c + ' — ' + descriviDTC(c), '    ' + NOMI_URGENZA[k.urgenza] + '. ' + k.guida, '    Cause probabili: ' + k.cause.join('; ') + '.'); });
  };
  blocco('Errori memorizzati', r.memorizzati);
  blocco('Errori in osservazione', r.inAttesa);
  blocco('Errori permanenti', r.permanenti);
  if (!r.memorizzati.length && !r.inAttesa.length && !r.permanenti.length) righe.push('', 'Nessun errore.');
  if (r.fermo) {
    righe.push('', 'Fermo immagine (' + r.fermo.codice + '):');
    r.fermo.valori.forEach(({ pid, b }) => { const p = PID[pid]; righe.push('  ' + p.nome + ': ' + (p.testo ? p.testo(b) : formato(p.f(b), p.dec) + ' ' + p.unita)); });
  }
  righe.push(...righeCentraline());
  return righe.join('\n');
}
async function condividiErrori() {
  const testo = testoReferto();
  if (navigator.share) { try { await navigator.share({ title: 'Diagnosi OBD', text: testo }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(testo); alert('Diagnosi copiata: puoi incollarla in un messaggio.'); }
  catch (e) { scarica('diagnosi.txt', testo, 'text/plain'); }
}
/* ================= Storico delle diagnosi ================= */
const CHIAVE_DIAGNOSI = chiaveAuto('obd-diagnosi');
let diagnosiDemo = [];
function storicoDiagnosi() {
  if (trasporto && trasporto.tipo === 'demo') return diagnosiDemo;
  try { return JSON.parse(localStorage.getItem(CHIAVE_DIAGNOSI)) || []; } catch (e) { return []; }
}
function registraDiagnosi(r) {
  const demo = trasporto && trasporto.tipo === 'demo';
  const elenco = storicoDiagnosi();
  const nuova = riassuntoDiagnosi({ ...r, km: datiManutenzione().km });
  r.confronto = confrontaDiagnosi(elenco[elenco.length - 1], nuova);
  const agg = aggiungiDiagnosi(elenco, nuova);
  if (demo) diagnosiDemo = agg; else localStorage.setItem(CHIAVE_DIAGNOSI, JSON.stringify(agg));
  if (r.confronto.nuovi.length) { suona(660, 0.25); registra('Errori nuovi rispetto all\'ultima lettura: ' + r.confronto.nuovi.join(', ')); }
  disegnaStoricoDiagnosi();
}
function disegnaStoricoDiagnosi() {
  const el = $('storicoDiagnosi');
  const elenco = storicoDiagnosi();
  if (!elenco.length) return;
  el.textContent = '';
  for (let i = elenco.length - 1; i >= 0; i--) {
    const d = elenco[i], prec = elenco[i - 1];
    const conf = confrontaDiagnosi(prec, d);
    const riga = document.createElement('div'); riga.className = 'codice diagnosi';
    const t = document.createElement('span'); t.className = 'tipo' + (conf.nuovi.length && !conf.prima ? ' permanente' : '');
    const codici = [...new Set([...d.memorizzati, ...d.inAttesa, ...d.permanenti])];
    t.textContent = !codici.length ? 'nessun errore' : codici.length + (codici.length === 1 ? ' errore' : ' errori');
    const b = document.createElement('b'); b.textContent = new Date(d.data).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
    const p = document.createElement('p');
    const parti = [];
    if (d.spia != null) parti.push('spia ' + (d.spia ? 'accesa' : 'spenta'));
    if (d.km != null) parti.push(formato(d.km) + ' km');
    if (d.memorizzati.length) parti.push('memorizzati: ' + d.memorizzati.join(', '));
    if (d.inAttesa.length) parti.push('in osservazione: ' + d.inAttesa.join(', '));
    if (d.permanenti.length) parti.push('permanenti: ' + d.permanenti.join(', '));
    if (!conf.prima && conf.nuovi.length) parti.push('🆕 nuovi: ' + conf.nuovi.join(', '));
    if (!conf.prima && conf.spariti.length) parti.push('spariti: ' + conf.spariti.join(', '));
    p.textContent = parti.join(' · ');
    riga.append(t, b, p);
    el.append(riga);
  }
}

/* ================= Pronta per la revisione? ================= */
let ultimaRevisione = null;
async function controllaRevisione() {
  if (!elm) return;
  const btn = $('btnRevisione'), box = $('esitoRevisione');
  btn.disabled = true; box.innerHTML = '<p class="nota">Controllo in corso…</p>';
  try {
    const d = await sospendi(async () => {
      await elm.indirizza('funzionale');
      const st = await leggiStato(elm).catch(() => null);
      const memorizzati = await leggiDTC(elm, '03', stato.can).catch(() => []);
      const inAttesa = (await leggiDTC(elm, '07', stato.can).catch(() => [])).filter(c => !memorizzati.includes(c));
      const permanenti = stato.can ? await leggiDTC(elm, '0A', true).catch(() => []) : [];
      await elm.indirizza('fisico');
      const b31 = stato.supportati.has('31') ? await leggiByte(elm, '31').catch(() => null) : null;
      const rv = parseFloat((await elm.comando('ATRV').catch(() => '')).replace(',', '.'));
      return { st, memorizzati, inAttesa, permanenti, kmDaCancellazione: b31 ? b31[0] * 256 + b31[1] : null,
        batteria: isNaN(rv) ? null : rv, motoreAcceso: (stato.valori['0C'] || 0) > 300 };
    });
    ultimaRevisione = { data: new Date(), ...verdettoRevisione(d) };
    ultimoReferto = { data: new Date(), memorizzati: d.memorizzati, inAttesa: d.inAttesa, permanenti: d.permanenti, fermo: null, spia: d.st };
    registraDiagnosi(ultimoReferto);
    disegnaErrori();
    mostraSpia(d.st);
    disegnaRevisione();
  } catch (e) {
    box.innerHTML = ''; alert('Controllo non riuscito: ' + testoErrore(e));
  } finally { btn.disabled = !stato.collegato; }
}
function disegnaRevisione() {
  const box = $('esitoRevisione'), r = ultimaRevisione;
  box.textContent = '';
  if (!r) return;
  const tit = document.createElement('div'); tit.className = 'verdetto ' + r.esito.replace(' ', '-'); tit.textContent = r.titolo;
  box.append(tit);
  for (const v of r.voci) {
    const d = document.createElement('div'); d.className = 'codice salute';
    d.innerHTML = '<span class="icona"></span><div><b></b><p></p></div>';
    d.querySelector('.icona').textContent = ICONE_SALUTE[v.livello];
    d.querySelector('b').textContent = v.titolo;
    d.querySelector('p').textContent = v.testo;
    box.append(d);
  }
  const n = document.createElement('p'); n.className = 'nota';
  n.textContent = 'È un controllo indicativo fatto con gli stessi dati che legge l\'officina; la revisione controlla anche freni, luci, gomme, emissioni e tutto il resto.';
  box.append(n);
}

/* ================= Andamento della batteria ================= */
const CHIAVE_BATTERIA = chiaveAuto('obd-batteria');
function misureBatteria() { try { return JSON.parse(localStorage.getItem(CHIAVE_BATTERIA)) || []; } catch (e) { return []; } }
// La prima tensione letta dopo il collegamento, se il motore è spento (entro 3 minuti).
function misuraBatteriaRiposo(v) {
  if (stato.misuraRiposo || !trasporto || trasporto.tipo === 'demo') return;
  if (Date.now() - (stato.inizioCollegamento || 0) > 180000) { stato.misuraRiposo = true; return; }
  const giri = stato.valori['0C'];
  if (giri == null) return;
  stato.misuraRiposo = true;
  if (giri > 100) return;
  const prima = misureBatteria(), dopo = aggiungiMisuraBatteria(prima, v, Date.now(), 'quadro');
  if (dopo !== prima) {
    localStorage.setItem(CHIAVE_BATTERIA, JSON.stringify(dopo));
    registra('Batteria a riposo salvata: ' + v.toFixed(2) + ' V');
    const a = analisiBatteria(dopo);
    if (a.livello !== 'ok') {
      const b = $('bannerAllarme');
      b.textContent = '🔋 Batteria: ' + (a.livello === 'problema' ? 'scarica' : 'da tenere d\'occhio') + ' — guarda la scheda Auto';
      b.hidden = false; clearTimeout(b._timer); b._timer = setTimeout(() => { b.hidden = true; }, 8000);
    }
    if (schedaAttiva === 'auto') disegnaTrendBatteria();
  }
}
function disegnaTrendBatteria() {
  const misure = misureBatteria(), a = analisiBatteria(misure);
  const t = $('testoTrendBatteria');
  t.textContent = ICONE_SALUTE[a.livello] + ' ' + a.testo + (misure.length ? ' (' + misure.length + (misure.length === 1 ? ' misura)' : ' misure)') : '');
  t.style.color = a.livello === 'problema' ? 'var(--errore)' : a.livello === 'attenzione' ? 'var(--attenzione)' : '';
  requestAnimationFrame(() => graficoTempo($('graficoTrendBatteria'), misure,
    { colore: '#f5b83d', soglie: [{ v: 12.4, colore: coloreTemaSicuro('--ok') }, { v: 12.0, colore: coloreTemaSicuro('--errore') }] }));
}
const coloreTemaSicuro = nome => getComputedStyle(document.documentElement).getPropertyValue(nome).trim() || '#888';

/* ================= Filtro antiparticolato ================= */
const CHIAVE_DPF = chiaveAuto('obd-dpf');
let eventiDPFdemo = [];
function eventiDPF() {
  if (trasporto && trasporto.tipo === 'demo') return eventiDPFdemo;
  try { return JSON.parse(localStorage.getItem(CHIAVE_DPF)) || []; } catch (e) { return []; }
}
const dpf = new MonitorDPF(eventiDPF());
let dpfDemo = null;
function fonteFiltro() {
  const f = fonteTemperatura(stato.supportati);
  if (f) return f;
  const d = datiEsp().dpf;
  return d ? { pid: 'filtroMB', nome: 'temperatura del filtro (dato ' + d.did + ')' } : null;
}
function valoreFresco(pid) { return stato.valori[pid] != null && Date.now() - (stato.aggiornato[pid] || 0) < 6000 ? stato.valori[pid] : null; }
function controllaDPF() {
  const demo = trasporto && trasporto.tipo === 'demo';
  if (demo !== dpfDemo) { dpfDemo = demo; dpf.eventi = eventiDPF(); }
  const fonte = fonteFiltro();
  const esito = dpf.aggiorna({ temp: fonte ? valoreFresco(fonte.pid) : null, pressione: valoreFresco('7A'), giri: valoreFresco('0C'), km: datiManutenzione().km });
  if (esito) salvaDPF(esito);
  const av = $('avvisoDPF');
  if (dpf.attiva) {
    const min = Math.floor((Date.now() - dpf.attiva.inizio) / 60000);
    av.className = 'avviso'; av.hidden = false;
    av.textContent = '🔥 Rigenerazione del filtro antiparticolato in corso da ' + min + ' min (' + Math.round(dpf.ultimaTemp) + ' °C): se puoi, non spegnere il motore e continua a guidare.';
  } else if (!av.dataset.fine) av.hidden = true;
  if (schedaAttiva === 'auto' && stato.giro % 3 === 0) disegnaDPF();
}
function voceImportante(testo) {
  if (!(imp.voce || imp.voceNav) || !window.speechSynthesis) return;
  try { const u = new SpeechSynthesisUtterance(testo); u.lang = 'it-IT'; speechSynthesis.speak(u); } catch (e) { /* niente */ }
}
function salvaDPF(esito) {
  if (esito !== 'inizio') {
    if (trasporto && trasporto.tipo === 'demo') eventiDPFdemo = dpf.eventi; else localStorage.setItem(CHIAVE_DPF, JSON.stringify(dpf.eventi));
  }
  const av = $('avvisoDPF');
  registra('Filtro antiparticolato: rigenerazione ' + ({ inizio: 'iniziata', fine: 'finita', interrotta: 'interrotta' })[esito]);
  if (esito === 'inizio') {
    delete av.dataset.fine;
    suona(600, 0.3);
    voceImportante('Rigenerazione del filtro antiparticolato in corso. Se puoi, non spegnere il motore e continua a guidare per una decina di minuti.');
  } else {
    const u = dpf.ultimo, min = Math.max(1, Math.round(u.durataS / 60));
    av.dataset.fine = '1'; av.hidden = false;
    av.className = 'avviso ' + (esito === 'fine' ? 'blu' : 'rosso');
    av.textContent = esito === 'fine' ? '✅ Rigenerazione del filtro finita (' + min + ' min, massimo ' + u.tMax + ' °C). Ora puoi spegnere quando vuoi.'
      : '⚠️ Rigenerazione interrotta dopo ' + min + ' min: alla prossima occasione fai almeno 15 minuti di strada scorrevole.';
    if (esito === 'fine') voceImportante('Rigenerazione del filtro finita.');
    clearTimeout(av._timer); av._timer = setTimeout(() => { delete av.dataset.fine; if (!dpf.attiva) av.hidden = true; }, 20000);
  }
  if (schedaAttiva === 'auto') disegnaDPF();
}
function disegnaDPF() {
  const st = $('statoDPF'), el = $('elencoDPF');
  const fonte = stato.collegato ? fonteFiltro() : null;
  const righe = [];
  if (stato.collegato && !fonte) righe.push('❔ La tua auto non fornisce la temperatura del filtro con i comandi standard. Puoi cercarla con l\'Esploratore della centralina motore (scheda Terminale) e poi premere «Usa come temperatura del filtro».');
  if (fonte) {
    const t = valoreFresco(fonte.pid), pr = valoreFresco('7A');
    righe.push((dpf.attiva ? '🔥 Rigenerazione in corso' : '✅ Nessuna rigenerazione adesso') + (t != null ? ' — ' + fonte.nome + ' ' + Math.round(t) + ' °C' : '') +
      (pr != null ? ', pressione differenziale ' + formato(pr, 2) + ' kPa' : '') + '.');
  }
  const ev = eventiDPF(), r = riepilogoDPF(ev);
  righe.push((r.livello === 'attenzione' ? '⚠️ ' : '') + r.testo);
  st.textContent = righe.join(' ');
  st.style.color = r.livello === 'attenzione' ? 'var(--attenzione)' : '';
  el.textContent = '';
  for (const e of ev.slice(-8).reverse()) {
    const d = document.createElement('div'); d.className = 'codice diagnosi';
    const t = document.createElement('span'); t.className = 'tipo' + (e.interrotta ? ' permanente' : ' ok'); t.textContent = e.interrotta ? 'interrotta' : 'completata';
    const b = document.createElement('b'); b.textContent = new Date(e.inizio).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
    const p = document.createElement('p'); p.textContent = Math.max(1, Math.round(e.durataS / 60)) + ' min · massimo ' + e.tMax + ' °C' + (e.km != null ? ' · a ' + formato(e.km) + ' km' : '');
    d.append(t, b, p); el.append(d);
  }
}

/* ================= Scadenze nel Calendario ================= */
async function scadenzeCalendario() {
  const man = datiManutenzione(), nome = autoAttiva().nome;
  const eventi = man.voci.map(v => ({ v, s: statoVoce(v) })).filter(x => x.s.dataProssima).map(({ v, s }) => ({
    id: 'man-' + autoAttiva().id + '-' + v.id + '-' + s.dataProssima,
    data: s.dataProssima,
    titolo: '🚗 ' + v.nome + ' — ' + nome,
    descrizione: 'Scadenza dal libretto di manutenzione del Lettore OBD.' + (s.kmProssimi != null ? ' Oppure a ' + formato(s.kmProssimi) + ' km, se arrivano prima.' : '') + (v.note ? ' ' + v.note : '')
  }));
  if (!eventi.length) { alert('Nessuna scadenza con una data. Nel libretto indica quando hai fatto l\'ultimo intervento o la data di scadenza.'); return; }
  const testo = creaICS(eventi);
  const nomeFile = 'scadenze-' + nome.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.ics';
  const file = new File([testo], nomeFile, { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Scadenze ' + nome }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  scarica(nomeFile, testo, 'text/calendar');
  registra('Scadenze per il calendario: ' + eventi.length);
}

/* ================= Esploratore della centralina motore (solo lettura) ================= */
const CHIAVE_ESP = chiaveAuto('obd-esploratore');
const VUOTO_ESP = () => ({ trovati: {}, altri: {}, progresso: {}, etichette: {}, foto: {} });
let espDemo = null, esplorazione = null, campioniEsp = [], riassuntoEsp = {};
function datiEsp() {
  if (trasporto && trasporto.tipo === 'demo') return espDemo || (espDemo = VUOTO_ESP());
  try { return Object.assign(VUOTO_ESP(), JSON.parse(localStorage.getItem(CHIAVE_ESP)) || {}); } catch (e) { return VUOTO_ESP(); }
}
function salvaEsp(d) { if (trasporto && trasporto.tipo === 'demo') espDemo = d; else localStorage.setItem(CHIAVE_ESP, JSON.stringify(d)); }
const NOTI_ESP = [['0C', 'Giri motore'], ['0D', 'Velocità'], ['05', 'Temperatura acqua'], ['04', 'Carico motore'], ['0F', 'Temperatura aria aspirata'], ['0B', 'Pressione collettore'], ['5C', 'Temperatura olio']];
function preparaEsploratore() {
  const sel = $('espIntervallo');
  if (!sel.options.length) for (const [k, v] of Object.entries(INTERVALLI)) sel.add(new Option(v.nome, k));
  disegnaEsploratore();
}
function pulsantiEsp(attivo) {
  $('btnEspFerma').hidden = !attivo;
  $('btnEspCerca').disabled = attivo || !stato.collegato;
  $('btnEspOsserva').disabled = attivo || !stato.collegato;
}
async function cercaDatiMotore() {
  if (!elm || esplorazione) return;
  const k = $('espIntervallo').value, d = datiEsp(), totale = totaleIntervallo(k);
  let da = INTERVALLI[k].intelligente ? 0 : d.progresso[k] || 0;
  if (da >= totale) { if (!confirm('Questo intervallo è già stato cercato tutto. Ricominciare da capo?')) return; da = 0; }
  else if (da > 0 && !confirm('Riprendo la ricerca dal ' + Math.round(da / totale * 100) + ' % (dato ' + (INTERVALLI[k].pezzi[0][0] + da).toString(16).toUpperCase() + '). OK?')) da = 0;
  const esp = esplorazione = new Esploratore(elm);
  pulsantiEsp(true);
  const st = $('espStato');
  try {
    await sospendi(async () => {
      await elm.indirizza('fisico');
      const r = INTERVALLI[k].intelligente
        ? await esp.cercaIntelligente(d.trovati, (i, tot, fase) => {
          st.textContent = fase + '… ' + Math.min(100, Math.round(i / tot * 100)) + ' % — dati trovati: ' + Object.keys(d.trovati).length;
          if (i % 128 === 0) salvaEsp(d);
        })
        : await esp.cerca(k, da, d.trovati, (i, tot) => {
          st.textContent = 'Cerco… ' + Math.round(i / tot * 100) + ' % — dati trovati: ' + Object.keys(d.trovati).length;
          d.progresso[k] = i;
          if (i % 128 === 0) salvaEsp(d);
        });
      d.progresso[k] = r.prossimo;
      Object.assign(d.altri, r.altri);
    });
    salvaEsp(d);
    const protetti = Object.values(d.altri).filter(c => c === 0x33).length;
    st.textContent = (esp.annullato ? 'Ricerca fermata (puoi riprenderla). ' : 'Ricerca finita. ') + 'Dati trovati: ' + Object.keys(d.trovati).length +
      (protetti ? ' — protetti (non leggibili): ' + protetti : '') + '. Ora premi «Osserva» con il motore acceso.';
  } catch (e) {
    salvaEsp(d);
    st.textContent = 'Ricerca interrotta: ' + testoErrore(e);
  } finally {
    esplorazione = null; pulsantiEsp(false); disegnaEsploratore();
  }
}
async function osservaDatiMotore() {
  if (!elm || esplorazione) return;
  const d = datiEsp();
  // Tutti i dati brevi, tranne gli elenchi e i testi: quelli che cambiano si rileggono a ogni giro, gli altri a turno.
  const dids = Object.keys(d.trovati).filter(x => d.trovati[x].byte.length <= 8 && !testoLeggibile(d.trovati[x].byte) && !eElenco(x, d.trovati[x].byte)).sort();
  let turno = 0;
  const ultimaLetturaEsp = {};
  if (!dids.length) { alert('Prima premi «Cerca i dati»: non ho ancora trovato dati da osservare.'); return; }
  const esp = esplorazione = new Esploratore(elm);
  pulsantiEsp(true);
  campioniEsp = [];
  const st = $('espStato');
  const noti = NOTI_ESP.filter(([p]) => stato.supportati.has(p));
  try {
    await sospendi(async () => {
      await elm.indirizza('fisico');
      await elm.comando('ATST32').catch(() => {});
      while (!esp.annullato && stato.collegato) {
        const c = { t: Date.now(), noti: {}, did: {} };
        const multi = stato.can && imp.veloce ? await leggiByteMultipli(elm, noti.slice(0, 6).map(x => x[0])).catch(() => null) : null;
        for (const [p] of noti) {
          const b = multi && multi[p] ? multi[p] : (multi ? null : await leggiByte(elm, p).catch(() => null));
          if (b) c.noti[p] = PID[p].f(b);
        }
        // Sempre: il dato scelto per il filtro, quelli con un nome e i candidati 🔥. Poi i dati che cambiano,
        // a partire da quelli letti da più tempo (così nessuno resta indietro), infine gli altri a turno.
        const dEsp = datiEsp();
        const fissi = dids.filter(x => (dEsp.dpf && dEsp.dpf.did === x) || dEsp.etichette[x] || (riassuntoEsp[x] && riassuntoEsp[x].caldo));
        const mobili = dids.filter(x => !fissi.includes(x) && riassuntoEsp[x] && riassuntoEsp[x].cambi > 0)
          .sort((a, b) => (ultimaLetturaEsp[a] || 0) - (ultimaLetturaEsp[b] || 0)).slice(0, 40);
        const resto = dids.filter(x => !fissi.includes(x) && !mobili.includes(x));
        const giro = [...fissi.slice(0, 20), ...mobili];
        for (let j = 0; j < Math.min(30, resto.length); j++) giro.push(resto[(turno + j) % resto.length]);
        turno = resto.length ? (turno + 30) % resto.length : 0;
        for (const did of giro) {
          if (esp.annullato) break;
          const r = await esp.leggiDID(did);
          if (r && r.byte) { c.did[did] = r.byte; ultimaLetturaEsp[did] = Date.now(); }
        }
        campioniEsp.push(c);
        if (campioniEsp.length > 600) campioniEsp.shift();
        riassuntoEsp = riassumiOsservazione(campioniEsp, noti);
        const cambiano = Object.values(riassuntoEsp).filter(x => x.cambi > 0).length;
        st.textContent = '👁 Osservo ' + dids.length + ' dati — giri ' + (c.noti['0C'] != null ? Math.round(c.noti['0C']) : '–') + ' — letture: ' + campioniEsp.length + ' — dati che cambiano: ' + cambiano;
        disegnaEsploratore();
      }
    });
  } catch (e) {
    st.textContent = 'Osservazione interrotta: ' + testoErrore(e);
  } finally {
    esplorazione = null; pulsantiEsp(false); disegnaEsploratore();
  }
}
function valoriAttualiEsp() {
  const d = datiEsp(), out = {};
  for (const [did, x] of Object.entries(d.trovati)) out[did] = testoHex(x.byte);
  for (const c of campioniEsp) for (const [did, b] of Object.entries(c.did)) out[did] = testoHex(b);
  return out;
}
function fotoEsp(quale) {
  const d = datiEsp();
  if (!Object.keys(d.trovati).length) { alert('Prima premi «Cerca i dati».'); return; }
  d.foto[quale] = { t: Date.now(), valori: valoriAttualiEsp(), giri: stato.valori['0C'], acqua: stato.valori['05'] };
  salvaEsp(d);
  $('espStato').textContent = 'Foto ' + quale + ' salvata' + (campioniEsp.length ? '' : ' (con gli ultimi valori letti: per valori freschi premi prima «Osserva»)') + '.';
  disegnaEsploratore();
}
function disegnaEsploratore() {
  const d = datiEsp(), el = $('espElenco'), conf = $('espConfronto');
  el.textContent = ''; conf.textContent = '';
  const { A, B } = d.foto;
  if (A && B) {
    const diversi = Object.keys(B.valori).filter(k => A.valori[k] != null && A.valori[k] !== B.valori[k]).sort();
    const box = document.createElement('div'); box.className = 'codice diagnosi';
    const b = document.createElement('b'); b.textContent = 'Foto A → Foto B: ' + diversi.length + ' dati diversi';
    const p = document.createElement('p');
    p.textContent = 'A ' + new Date(A.t).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) + ', B ' + new Date(B.t).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
    box.append(b, p);
    const ul = document.createElement('ul'); ul.className = 'dtc-centralina';
    for (const k of diversi.slice(0, 60)) {
      const na = numeroDID(A.valori[k].split(' ').map(x => parseInt(x, 16))), nb = numeroDID(B.valori[k].split(' ').map(x => parseInt(x, 16)));
      const li = document.createElement('li');
      const c = document.createElement('b'); c.textContent = k + (d.etichette[k] ? ' ' + d.etichette[k] : '');
      li.append(c, document.createTextNode(': ' + A.valori[k] + (na != null ? ' (' + na + ')' : '') + ' → ' + B.valori[k] + (nb != null ? ' (' + nb + ')' : '')));
      ul.append(li);
    }
    box.append(ul); conf.append(box);
  }
  const voci = Object.entries(d.trovati);
  if (!voci.length) { el.innerHTML = '<div class="vuoto">Nessun dato ancora: collega l\'adattatore e premi «Cerca i dati».</div>'; return; }
  const ultimi = valoriAttualiEsp(), soloCambi = $('espSoloCambi').checked;
  voci.sort(([a], [b]) => ((riassuntoEsp[b]?.cambi || 0) > 0) - ((riassuntoEsp[a]?.cambi || 0) > 0) || a.localeCompare(b));
  let mostrati = 0;
  for (const [did, x] of voci) {
    const r = riassuntoEsp[did];
    if (soloCambi && !(r && r.cambi > 0)) continue;
    if (++mostrati > 200) break;
    const byte = (ultimi[did] || testoHex(x.byte)).split(' ').map(v => parseInt(v, 16));
    const card = document.createElement('div'); card.className = 'codice dato-esp' + (r && r.cambi > 0 ? ' cambia' : '');
    const t = document.createElement('span'); t.className = 'tipo' + (r && r.cambi > 0 ? ' attesa' : '');
    t.textContent = eElenco(did, byte) ? 'elenco dei dati' : r ? (r.cambi > 0 ? 'cambia (' + r.cambi + ')' : 'fermo') : byte.length + ' byte';
    const b = document.createElement('b'); b.textContent = 'DID ' + did;
    const p = document.createElement('p');
    const leggibile = testoLeggibile(byte), n = numeroDID(byte);
    const parti = [leggibile ? '«' + leggibile + '»' : testoHex(byte) + (n != null ? ' = ' + n : '')];
    if (r && r.cambi > 0 && r.min != null) parti.push('min ' + r.min + ', max ' + r.max);
    if (r && r.somiglia) parti.push('somiglia a ' + r.somiglia.nome + ' (' + r.somiglia.k.toFixed(2).replace('.', ',') + ')');
    else if (r && r.cambi > 0 && (r.letture || 0) >= 8) parti.push('⭐ non somiglia ai dati noti: da guardare');
    if (r && r.caldo) parti.push('🔥 se fosse in decimi di kelvin: da ' + Math.round(r.caldo.tMin) + ' a ' + Math.round(r.caldo.tMax) + ' °C — potrebbe essere una temperatura dello scarico o del filtro');
    if (d.dpf && d.dpf.did === did) parti.push('✅ usato come temperatura del filtro (' + SCALE_TEMPERATURA[d.dpf.scala].nome + ')');
    p.textContent = parti.join(' · ');
    const nome = document.createElement('input'); nome.type = 'text'; nome.placeholder = 'Nome (es. fuliggine)'; nome.value = d.etichette[did] || ''; nome.className = 'etichetta-esp';
    nome.addEventListener('change', () => { const dd = datiEsp(); if (nome.value.trim()) dd.etichette[did] = nome.value.trim(); else delete dd.etichette[did]; salvaEsp(dd); });
    card.append(t, b, p, nome);
    if (byte.length <= 2 && r && ((r.cambi > 0 && !r.somiglia && (r.letture || 0) >= 8) || r.caldo) || (d.dpf && d.dpf.did === did)) {
      const usa = document.createElement('button'); usa.className = 'piccolo';
      usa.textContent = d.dpf && d.dpf.did === did ? 'Non usare più per il filtro' : '🔥 Usa come temperatura del filtro';
      usa.addEventListener('click', () => usaPerFiltro(did, byte));
      card.append(usa);
    }
    el.append(card);
  }
  const altri = Object.entries(d.altri);
  if (altri.length) {
    const q = document.createElement('p'); q.className = 'nota';
    q.textContent = 'Altri dati che esistono ma non si leggono: ' + altri.slice(0, 30).map(([k, c]) => k + ' (' + testoNegativa(c) + ')').join(', ') + (altri.length > 30 ? '…' : '');
    el.append(q);
  }
}
// Un dato scoperto con l'esploratore diventa la temperatura del filtro per l'avviso di rigenerazione.
function usaPerFiltro(did, byte) {
  const d = datiEsp();
  if (d.dpf && d.dpf.did === did) { delete d.dpf; salvaEsp(d); disegnaEsploratore(); return; }
  const v = numeroDID(byte);
  for (const [scala, sc] of Object.entries(SCALE_TEMPERATURA)) {
    const t = sc.f(v);
    if (t < -40 || t > 1000) continue;
    if (confirm('Usare il dato ' + did + ' come temperatura del filtro antiparticolato?\n\nScala: ' + sc.nome + '.\nIl valore di adesso (' + v + ') sarebbe ' + Math.round(t) + ' °C.\n\nOK se ti sembra giusto (a motore freddo vicino alla temperatura esterna, dopo un giro qualche centinaio di gradi). Annulla per provare un\'altra scala.')) {
      d.dpf = { did, scala }; salvaEsp(d); disegnaEsploratore();
      alert('Fatto: l\'avviso di rigenerazione userà il dato ' + did + '. Controlla nella scheda Auto → Filtro antiparticolato che la temperatura sia sensata.');
      return;
    }
  }
}

async function condividiEsp() {
  const d = datiEsp();
  if (!Object.keys(d.trovati).length) { alert('Non ci sono ancora dati da condividere.'); return; }
  const contenuto = JSON.stringify({
    app: 'Lettore OBD', versione: VERSIONE, creato: new Date().toISOString(), auto: vinLetto || '', centralina: '7E0',
    trovati: Object.fromEntries(Object.entries(d.trovati).map(([k, v]) => [k, testoHex(v.byte)])),
    altri: Object.fromEntries(Object.entries(d.altri).map(([k, c]) => [k, testoNegativa(c)])),
    osservazione: Object.fromEntries(Object.entries(riassuntoEsp).map(([k, r]) => [k, { cambi: r.cambi, min: r.min, max: r.max, somiglia: r.somiglia ? r.somiglia.nome + ' ' + r.somiglia.k.toFixed(2) : null }])),
    campioni: campioniEsp.slice(-120).map(c => ({ t: c.t, noti: c.noti, did: Object.fromEntries(Object.entries(c.did).map(([k, b]) => [k, testoHex(b)])) })),
    etichette: d.etichette, foto: d.foto, filtro: d.dpf || null
  }, null, 1);
  const nome = 'esploratore-motore-' + new Date().toISOString().slice(0, 10) + '.json';
  const file = new File([contenuto], nome, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: nome }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  scarica(nome, contenuto, 'application/json');
}

/* ================= Tutte le centraline (solo lettura) ================= */
let scansione = null, ultimeCentraline = null;
async function cercaCentraline() {
  if (!elm || scansione) return;
  if (!stato.can) { alert('Questa funzione serve per le auto con CAN (protocollo 6–9). La tua auto usa un protocollo più vecchio.'); return; }
  const btn = $('btnCentraline'), ferma = $('btnFermaCentraline'), st = $('statoCentraline');
  btn.disabled = true; ferma.hidden = false;
  st.textContent = 'Preparo l\'adattatore…';
  $('elencoCentraline').textContent = '';
  const scanner = scansione = new Scanner(elm, stato.numeroProtocollo || '6');
  const risultati = [];
  try {
    await sospendi(async () => {
      try {
        await scanner.prepara();
        const trovate = await scanner.cerca((f, n) => { st.textContent = 'Cerco le centraline… ' + Math.round(f * 100) + '% — trovate: ' + n; });
        for (let i = 0; i < trovate.length && !scanner.annullato; i++) {
          st.textContent = 'Leggo la centralina ' + (i + 1) + ' di ' + trovate.length + ' (' + trovate[i].richiesta + ')…';
          risultati.push(await scanner.leggi(trovate[i]));
          ultimeCentraline = { data: new Date(), centraline: risultati.slice(), interrotta: false };
          disegnaCentraline();
        }
      } finally {
        st.textContent = 'Rimetto l\'adattatore come prima…';
        await ripristinaAdattatore(elm, stato.numeroProtocollo);
      }
    });
    ultimeCentraline = { data: new Date(), centraline: risultati, interrotta: scanner.annullato };
    disegnaCentraline();
    const errori = risultati.reduce((n, c) => n + c.dtc.length, 0);
    st.textContent = (scanner.annullato ? 'Ricerca fermata. ' : '') + 'Centraline trovate: ' + risultati.length + ' — codici di errore: ' + errori + '.';
  } catch (e) {
    st.textContent = 'Ricerca non riuscita: ' + testoErrore(e);
  } finally {
    scansione = null; ferma.hidden = true; btn.disabled = !stato.collegato;
  }
}
function disegnaCentraline() {
  const el = $('elencoCentraline');
  el.textContent = '';
  const r = ultimeCentraline;
  if (!r) return;
  if (!r.centraline.length) { el.innerHTML = '<div class="vuoto">Nessuna centralina ha risposto ai comandi diagnostici.</div>'; return; }
  for (const c of r.centraline) {
    const d = document.createElement('div'); d.className = 'codice centralina';
    const t = document.createElement('span'); t.className = 'tipo' + (c.dtc.length ? '' : ' ok');
    t.textContent = c.dtc.length ? c.dtc.length + (c.dtc.length === 1 ? ' errore' : ' errori') : 'nessun errore';
    const b = document.createElement('b'); b.textContent = nomeCentralina(c);
    const ren = document.createElement('button'); ren.className = 'piccolo rinomina'; ren.textContent = '✏️'; ren.title = 'Dai un nome a questa centralina';
    ren.addEventListener('click', () => rinominaCentralina(c));
    b.append(' ', ren);
    const p = document.createElement('p'); p.textContent = 'Indirizzo ' + c.richiesta + ' → ' + c.risposta + (c.bit29 ? ' (29 bit)' : '') + (c.protocollo ? ' · ' + c.protocollo : '');
    d.append(t, b, p);
    if (c.ident.length) {
      const tab = document.createElement('table'); tab.className = 'tabella';
      for (const [k, v] of c.ident) { const tr = tab.insertRow(); tr.insertCell().textContent = k; tr.cells[0].className = 'sx'; tr.insertCell().textContent = v; }
      d.append(tab);
    }
    if (c.dtc.length) {
      const ul = document.createElement('ul'); ul.className = 'dtc-centralina';
      for (const x of c.dtc) {
        const li = document.createElement('li');
        const cod = document.createElement('b'); cod.textContent = x.codice;
        li.append(cod, document.createTextNode(' — ' + x.descrizione + (x.tipo ? ' (' + x.tipo + ')' : '') + ' · ' + x.stato.testo.join(', ')));
        if (x.stato.attivo) li.className = 'attivo';
        const vinC = (c.ident.find(([k]) => /VIN/.test(k)) || [])[1] || vinLetto;
        const dv = vinC ? decodificaVIN(vinC) : null;
        const a = document.createElement('a');
        a.href = 'https://www.google.com/search?q=' + encodeURIComponent(x.base + ' ' + (dv ? dv.costruttore.split(' (')[0] : ''));
        a.target = '_blank'; a.rel = 'noopener'; a.textContent = ' Cerca ↗';
        li.append(a);
        ul.append(li);
      }
      d.append(ul);
    }
    c.note.forEach(n => { const q = document.createElement('p'); q.textContent = n; d.append(q); });
    el.append(d);
  }
}
// Nomi dati dall'utente alle centraline (per auto, per indirizzo).
const CHIAVE_NOMI_CENTRALINE = chiaveAuto('obd-nomi-centraline');
function nomiCentraline() { try { return JSON.parse(localStorage.getItem(CHIAVE_NOMI_CENTRALINE)) || {}; } catch (e) { return {}; } }
const nomeCentralina = c => nomiCentraline()[c.richiesta] || c.nome;
function rinominaCentralina(c) {
  const n = prompt('Nome per la centralina ' + c.richiesta + ' (per esempio «ABS» o «Sterzo»). Lascia vuoto per tornare al nome di prima.', nomiCentraline()[c.richiesta] || '');
  if (n === null) return;
  const nomi = nomiCentraline();
  if (n.trim()) nomi[c.richiesta] = n.trim().slice(0, 40); else delete nomi[c.richiesta];
  localStorage.setItem(CHIAVE_NOMI_CENTRALINE, JSON.stringify(nomi));
  disegnaCentraline();
}
function righeCentraline() {
  const r = ultimeCentraline;
  if (!r || !r.centraline.length) return [];
  const righe = ['', 'Tutte le centraline (' + r.data.toLocaleString('it-IT') + (r.interrotta ? ', ricerca interrotta' : '') + '):'];
  for (const c of r.centraline) {
    righe.push('  ' + nomeCentralina(c) + ' [' + c.richiesta + '] ' + (c.protocollo || ''));
    c.ident.forEach(([k, v]) => righe.push('    ' + k + ': ' + v));
    if (!c.dtc.length) righe.push('    Nessun errore.');
    c.dtc.forEach(x => righe.push('    ' + x.codice + ' — ' + x.descrizione + (x.tipo ? ' (' + x.tipo + ')' : '') + ' · ' + x.stato.testo.join(', ')));
  }
  return righe;
}

async function cancellaErrori() {
  if (!elm) return;
  if (!confirm('Cancellare i codici di errore e spegnere la spia motore?\n\nFallo solo a motore SPENTO e quadro acceso, e solo dopo aver annotato o condiviso i codici.')) return;
  try {
    await sospendi(async () => {
      await elm.indirizza('funzionale');
      const r = await elm.comando('04', 10000);
      await elm.indirizza('fisico');
      if (senzaDati(r) || !r.replace(/\s/g, '').includes('44')) throw new Error('La centralina ha rifiutato la richiesta (motore acceso?)');
    });
    alert('Errori cancellati.');
    ultimoReferto = null;
    $('elencoErrori').innerHTML = '<div class="vuoto">Errori cancellati. Premi «Leggi errori» per controllare.</div>';
    $('fermoImmagine').textContent = '';
    leggiErrori();
  } catch (e) {
    alert('Cancellazione non riuscita: ' + testoErrore(e));
  }
}

/* ================= Referto PDF ================= */
async function creaReferto() {
  const btn = $('btnReferto');
  btn.disabled = true; btn.textContent = 'Preparo il referto…';
  try {
    if (stato.collegato && !ultimoReferto) await leggiErrori();
    if (stato.collegato && !ultimeInfo) await leggiInfoAuto(true);
    if (!ultimoReferto && !ultimeInfo) { alert("Collega l'adattatore: il referto si crea dai dati letti dall'auto."); return; }
    const sezioni = [];
    const info = ultimeInfo ? righeInfo(ultimeInfo) : null;
    const man = datiManutenzione();
    if (info) {
      const veicolo = info.veicolo.slice();
      if (!ultimeInfo.valori.A6 && man.km != null) veicolo.splice(4, 0, ['Chilometri (dal libretto)', formato(man.km) + ' km']);
      sezioni.push({ titolo: 'Veicolo', righe: veicolo });
    }
    const r = ultimoReferto;
    if (r) {
      const elenco = [...r.memorizzati.map(c => ({ codice: c, tipo: 'memorizzato' })), ...r.inAttesa.map(c => ({ codice: c, tipo: 'in osservazione' })),
        ...r.permanenti.filter(c => !r.memorizzati.includes(c)).map(c => ({ codice: c, tipo: 'permanente' }))]
        .map(e => {
          const k = consiglioDTC(e.codice);
          return { ...e, descrizione: descriviDTC(e.codice) + '. ' + NOMI_URGENZA[k.urgenza] + ': ' + k.guida + ' Cause probabili: ' + k.cause.join('; ') + '.' };
        });
      sezioni.push({
        titolo: 'Codici di errore',
        testo: (r.spia ? 'Spia motore ' + (r.spia.spia ? 'ACCESA' : 'spenta') + '. ' : '') + (elenco.length ? 'Codici trovati: ' + elenco.length + '.' : 'Nessun codice di errore.') +
          ' Letti il ' + r.data.toLocaleString('it-IT') + '.',
        elenco
      });
      if (r.fermo && r.fermo.valori.length) {
        sezioni.push({ titolo: 'Fermo immagine (' + r.fermo.codice + ')', testo: 'Valori del motore nel momento in cui il guasto è stato registrato.',
          righe: r.fermo.valori.map(({ pid, b }) => { const p = PID[pid]; return [p.nome, p.testo ? p.testo(b) : formato(p.f(b), p.dec) + ' ' + p.unita]; }) });
      }
    }
    if (ultimaRevisione) sezioni.push({ titolo: 'Pronta per la revisione? ' + ultimaRevisione.titolo.replace(/^\S+\s/, ''),
      righe: ultimaRevisione.voci.map(v => [v.titolo, ({ ok: 'OK', attenzione: 'ATTENZIONE', problema: 'PROBLEMA' })[v.livello] + ' - ' + v.testo]) });
    { const ev = eventiDPF(); if (ev.length) sezioni.push({ titolo: 'Filtro antiparticolato', testo: riepilogoDPF(ev).testo + ' Rigenerazioni registrate: ' + ev.length + '.' }); }
    { const a = analisiBatteria(misureBatteria()); if (a.misure) sezioni.push({ titolo: 'Andamento della batteria a riposo', testo: a.testo + ' Misure salvate: ' + a.misure + '.' }); }
    if (ultimeCentraline && ultimeCentraline.centraline.length) {
      for (const c of ultimeCentraline.centraline) {
        sezioni.push({ titolo: 'Centralina: ' + nomeCentralina(c) + ' [' + c.richiesta + ']',
          testo: (c.dtc.length ? 'Codici di errore: ' + c.dtc.length + '.' : 'Nessun codice di errore.') + (c.protocollo ? ' Protocollo ' + c.protocollo + '.' : ''),
          righe: c.ident.length ? c.ident : undefined,
          elenco: c.dtc.length ? c.dtc.map(x => ({ codice: x.codice, tipo: x.stato.testo.join(', '), descrizione: x.descrizione + (x.tipo ? ' (' + x.tipo + ')' : '') })) : undefined });
      }
    }
    const st = (r && r.spia) || (ultimeInfo && ultimeInfo.st);
    if (st && st.monitor.length) {
      const nonPronti = st.monitor.filter(m => !m.pronto).length;
      sezioni.push({ titolo: 'Test di autodiagnosi', testo: nonPronti ? nonPronti + ' test non ancora completati.' : 'Tutti i test sono completati.',
        righe: st.monitor.map(m => [m.nome, m.pronto ? 'completato' : 'da completare']) });
    }
    if (stato.collegato) {
      const attuali = Object.keys(stato.valori).filter(p => PID[p] && PID[p].f && Date.now() - (stato.aggiornato[p] || 0) < 60000).sort()
        .map(p => [PID[p].nome, formato(stato.valori[p], PID[p].dec) + ' ' + PID[p].unita]);
      if (stato.batteria) attuali.unshift(['Tensione batteria (adattatore)', formato(stato.batteria, 1) + ' V']);
      if (attuali.length) sezioni.push({ titolo: 'Valori del motore adesso', righe: attuali });
    }
    if (stato.collegato) {
      const es = salute.esito(stato.supportati).filter(x => x.livello !== 'attesa');
      if (es.length) sezioni.push({ titolo: 'Salute di motore e batteria', righe: es.map(x => [x.titolo, ({ ok: 'OK', attenzione: 'ATTENZIONE', problema: 'PROBLEMA' })[x.livello] + ' - ' + x.testo]) });
    }
    if (ultimoTestBatteria) sezioni.push({ titolo: 'Test della batteria all\'avviamento', testo: ultimoTestBatteria.testo,
      righe: [['A riposo', formato(ultimoTestBatteria.riposo, 2) + ' V'], ['Minima durante l\'avviamento', formato(ultimoTestBatteria.minimo, 2) + ' V'], ['Dopo l\'avviamento', formato(ultimoTestBatteria.dopo, 2) + ' V']] });
    if (info) {
      sezioni.push({ titolo: 'Contatori', righe: info.contatori });
      sezioni.push({ titolo: 'Centralina motore', righe: info.centralina });
    }
    if (man.voci.length) {
      sezioni.push({ titolo: 'Manutenzione', righe: man.voci.map(v => {
        const s = statoVoce(v);
        const ultima = [v.ultimaData ? new Date(v.ultimaData + 'T12:00:00').toLocaleDateString('it-IT') : '', v.ultimiKm != null ? formato(v.ultimiKm) + ' km' : ''].filter(Boolean).join(' a ');
        return [v.nome, (ultima ? 'ultima: ' + ultima : 'mai registrata') + (s.testo ? ' - prossima ' + s.testo : '')];
      }) });
    }
    const auto = autoAttiva().nome + ' - ' + (vinDecodificato ? vinDecodificato.costruttore + (vinLetto ? ' - ' + vinLetto : '') : (vinLetto || 'telaio non letto'));
    const blob = await creaRefertoPDF({ titolo: 'Referto diagnosi OBD', sottotitolo: auto + ' - ' + new Date().toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' }), sezioni });
    const esito = await condividiPDF(blob, 'referto-obd-' + new Date().toISOString().slice(0, 10) + '.pdf');
    registra('Referto PDF ' + esito + ' (' + Math.round(blob.size / 1024) + ' KB)');
  } catch (e) {
    alert('Referto non creato: ' + testoErrore(e));
  } finally {
    btn.disabled = false; btn.textContent = '📄 Referto PDF';
  }
}

/* ================= Manutenzione ================= */
function aggiornaAvvisoManutenzione() {
  const l = scadenzeVicine();
  const av = $('avvisoManutenzione');
  av.hidden = !l.length;
  if (l.length) av.textContent = '🔧 ' + l.slice(0, 3).map(x => x.voce.nome + ' ' + x.s.testo).join(' · ') + (l.length > 3 ? ' · e altre ' + (l.length - 3) : '') + ' — tocca per aprire';
}

/* ================= Informazioni sull'auto ================= */
let vinLetto = '', vinDecodificato = null, ultimeInfo = null;
async function leggiInfoAuto(automatico) {
  if (!elm) return;
  const btn = $('btnInfoAuto');
  btn.disabled = true; btn.textContent = 'Lettura…';
  try {
    const info = await sospendi(async () => {
      const s = p => stato.supportati.has(p);
      const leggi = async p => (s(p) ? await leggiByte(elm, p).catch(() => null) : null);
      const st = await leggiStato(elm).catch(() => null);
      const valori = {};
      for (const p of ['1C', '51', '13', '21', '4D', '31', '4E', '30', 'A6', '7F']) {
        const b = await leggi(p);
        if (b) valori[p] = b;
      }
      await elm.indirizza('funzionale');
      const vin = await leggiVIN(elm).catch(() => '');
      const nome = await leggiTesto09(elm, '0A').catch(() => '');
      const cal = await leggiTesto09(elm, '04').catch(() => '');
      const cvn = await leggiCVN(elm).catch(() => '');
      await elm.indirizza('fisico');
      // Mercedes senza contachilometri standard (PID A6): la centralina motore lo dà nel dato 2006
      // (3 byte, km). Verificato su una Classe A W176 1.5 diesel: 213.769 km come sul cruscotto.
      let kmMB = null;
      if (!valori.A6 && stato.can && /^(WDD|WDB|WDC|W1K|W1N)/.test(vin)) {
        const r = rispostaDID(await elm.comando('222006', 2000).catch(() => ''), '2006');
        if (r && r.byte && r.byte.length === 3) { const km = numeroDID(r.byte); if (km > 0 && km < 3000000) kmMB = km; }
      }
      return { st, valori, vin, nome, cal, cvn, kmMB };
    });
    vinLetto = info.vin; vinDecodificato = decodificaVIN(info.vin);
    ultimeInfo = info;
    if (info.vin && trasporto && trasporto.tipo !== 'demo') controllaAutoDaVin(info.vin);
    if (info.valori.A6 && trasporto && trasporto.tipo !== 'demo') aggiornaKmDaAuto(PID.A6.f(info.valori.A6));
    else if (info.kmMB && trasporto && trasporto.tipo !== 'demo') aggiornaKmDaAuto(info.kmMB);
    mostraSpia(info.st);
    disegnaInfoAuto(info);
  } catch (e) {
    if (!automatico) alert('Lettura non riuscita: ' + testoErrore(e));
  } finally {
    btn.disabled = !stato.collegato; btn.textContent = 'Aggiorna informazioni';
  }
}
function righeTabella(id, righe) {
  const tab = $(id);
  tab.textContent = '';
  righe.filter(r => r[1] !== '' && r[1] != null).forEach(([a, b]) => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td class="sx"></td><td></td>';
    tr.firstChild.textContent = a; tr.lastChild.textContent = b;
    tab.append(tr);
  });
  if (!tab.children.length) tab.innerHTML = '<tr><td class="vuoto">Dati non disponibili su questa auto.</td></tr>';
}
function righeInfo(info) {
  const v = info.valori, val = p => (v[p] ? PID[p].f ? PID[p].f(v[p]) : null : null);
  const testo = p => (v[p] && PID[p].testo ? PID[p].testo(v[p]) : '');
  const d = vinDecodificato;
  const num = (p, suff) => (val(p) != null ? formato(val(p), 0) + suff : '');
  return {
    veicolo: [
    ['Numero di telaio (VIN)', info.vin || 'non fornito'],
    ['Costruttore', d ? d.costruttore : ''],
    ['Paese di produzione', d ? d.paese : ''],
    ['Modello (dal telaio)', d && d.modello ? d.modello : ''],
    ['Anno modello (se codificato)', d && d.anno ? String(d.anno) : ''],
    ['Carburante', testo('51')],
    ['Standard OBD', testo('1C')],
    ['Sonde lambda', testo('13')],
    ['Protocollo', stato.protocollo],
    ['Adattatore', stato.versioneAdattatore],
    ['Batteria', stato.batteria ? formato(stato.batteria, 1) + ' V' : '']
    ],
    contatori: [
    ['Contachilometri', num('A6', ' km') || (info.kmMB ? formato(info.kmMB, 0) + ' km (centralina motore)' : '')],
    ['Km da quando sono stati cancellati gli errori', num('31', ' km')],
    ['Tempo da quando sono stati cancellati gli errori', val('4E') != null ? durataLunga(val('4E')) : ''],
    ['Avviamenti a caldo da allora', num('30', '')],
    ['Km percorsi con la spia accesa', num('21', ' km')],
    ['Tempo con la spia accesa', val('4D') != null ? durataLunga(val('4D')) : ''],
    ['Ore di funzionamento del motore', num('7F', ' h')]
    ],
    centralina: [['Nome', info.nome], ['Calibrazione (software)', info.cal], ['Codice di verifica (CVN)', info.cvn]]
  };
}
function disegnaInfoAuto(info) {
  const r = righeInfo(info);
  righeTabella('tabVeicolo', r.veicolo);
  righeTabella('tabContatori', r.contatori);
  righeTabella('tabCentralina', r.centralina);
  const el = $('elencoMonitor');
  el.textContent = '';
  if (info.st) {
    const nonPronti = info.st.monitor.filter(m => !m.pronto);
    $('riepilogoMonitor').textContent = (info.st.diesel ? 'Motore diesel. ' : 'Motore a benzina. ') +
      (nonPronti.length ? 'Test non ancora completati: ' + nonPronti.length + '. Guida ancora (città ed extraurbano) prima della revisione.'
        : 'Tutti i test sono completati: pronto per il controllo emissioni.');
    for (const m of info.st.monitor) {
      const r = document.createElement('div'); r.className = 'monitor';
      r.innerHTML = '<span></span><span></span>';
      r.firstChild.textContent = m.nome;
      r.lastChild.textContent = m.pronto ? '✓ completato' : '⏳ da completare';
      r.lastChild.className = m.pronto ? 'ok' : 'no';
      el.append(r);
    }
  } else $('riepilogoMonitor').textContent = 'Dato non disponibile.';
}
function durataLunga(min) {
  const g = Math.floor(min / 1440), h = Math.floor(min % 1440 / 60), m = Math.round(min % 60);
  return (g ? g + ' g ' : '') + (g || h ? h + ' h ' : '') + m + ' min';
}
function durata(sec) {
  sec = Math.round(sec);
  const g = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  if (g) return g + ' g ' + h + ' h';
  if (h) return h + ' h ' + m + ' min';
  return m + ':' + String(s).padStart(2, '0');
}

/* ================= Viaggi ================= */
let viaggio = null, ultimoTempoViaggio = null, ultimoSalvataggio = 0, ultimoCampione = 0;
function nuovoViaggio() {
  viaggio = {
    id: Date.now(), inizio: Date.now(), fine: Date.now(), demo: trasporto && trasporto.tipo === 'demo',
    km: 0, kmGPS: 0, litri: 0, vmax: 0, gmax: 0, tmax: null, vSomma: 0, tempoMoto: 0,
    carburante: imp.carburante, prezzo: imp.prezzo, taratura: imp.taratura, auto: autoAttiva().id, campioni: []
  };
  ultimoTempoViaggio = null;
}
function aggiornaViaggio() {
  if (!viaggio) return;
  const ora = Date.now();
  const v = stato.valori['0D'], g = stato.valori['0C'], acqua = stato.valori['05'];
  if (ultimoTempoViaggio) {
    const dt = (ora - ultimoTempoViaggio) / 3600000;
    if (dt > 0 && dt < 5 / 3600) {
      if (v != null) { viaggio.km += v * dt; if (v > 2) viaggio.tempoMoto += dt; }
      const lh = litriOra();
      if (lh != null) viaggio.litri += lh * dt;
    }
  }
  ultimoTempoViaggio = ora;
  viaggio.fine = ora;
  if (v != null) viaggio.vmax = Math.max(viaggio.vmax, v);
  if (g != null) viaggio.gmax = Math.max(viaggio.gmax, g);
  if (acqua != null) viaggio.tmax = viaggio.tmax == null ? acqua : Math.max(viaggio.tmax, acqua);
  if (ora - ultimoCampione >= 1000) {
    ultimoCampione = ora;
    const c = { t: ora };
    for (const p of ['0D', '0C', '05', '04', '11', '0B', '10', '5C', '2F', '0F']) if (stato.valori[p] != null) c[p] = Math.round(stato.valori[p] * 100) / 100;
    if (stato.batteria != null) c.batteria = stato.batteria;
    const lh = litriOra(); if (lh != null) c.lh = Math.round(lh * 100) / 100;
    if (stato.gps && ora - stato.gps.t < 5000) { c.lat = stato.gps.lat; c.lon = stato.gps.lon; if (stato.gps.v != null) c.vgps = Math.round(stato.gps.v); }
    viaggio.campioni.push(c);
    if (viaggio.campioni.length > 30000) viaggio.campioni.shift();
  }
  if (ora - ultimoSalvataggio > 30000) { ultimoSalvataggio = ora; salvaViaggioCorrente(); }
}
function viaggioDaTenere(v) { return v && (v.km > 0.05 || v.fine - v.inizio > 60000); }
function salvaViaggioCorrente() {
  if (!viaggioDaTenere(viaggio)) return Promise.resolve();
  const pg = punteggioGuida(viaggio.campioni, viaggio.carburante);
  viaggio.punteggio = pg ? pg.punteggio : null;
  return salvaViaggio({ ...viaggio, campioni: viaggio.campioni.slice() }).catch(e => registra('Salvataggio viaggio non riuscito: ' + testoErrore(e)));
}
function chiudiViaggio() {
  if (!viaggio) return;
  const v = viaggio;
  viaggio = null;
  if (!v.demo) aggiungiKmViaggio(v.km);
  const pg = punteggioGuida(v.campioni, v.carburante);
  v.punteggio = pg ? pg.punteggio : null;
  salvaParcheggioDaViaggio(v);
  if (viaggioDaTenere(v)) salvaViaggio(v).then(() => { if (schedaAttiva === 'viaggi') disegnaElencoViaggi(); });
  else eliminaViaggio(v.id).catch(() => {});
}
function riepilogo(v) {
  const c = CARBURANTI[v.carburante] || CARBURANTI.benzina;
  const ore = (v.fine - v.inizio) / 3600000;
  return {
    durata: durata((v.fine - v.inizio) / 1000),
    km: formato(v.km, 1) + ' km' + (v.kmGPS > 0.05 ? ' (GPS ' + formato(v.kmGPS, 1) + ')' : ''),
    media: v.tempoMoto > 0 ? formato(v.km / v.tempoMoto, 0) + ' km/h' : '–',
    mediaTot: ore > 0 ? formato(v.km / ore, 0) + ' km/h' : '–',
    vmax: formato(v.vmax, 0) + ' km/h',
    gmax: formato(v.gmax, 0) + ' giri/min',
    tmax: v.tmax != null ? formato(v.tmax, 0) + ' °C' : '–',
    litri: v.litri > 0 ? formato(v.litri, 2) + ' ' + c.unita : '–',
    consumo: v.km > 0.3 && v.litri > 0 ? formato(v.litri / v.km * 100, 1) + ' ' + c.unita + '/100 km — ' + formato(v.km / v.litri, 1) + ' km/' + c.unita : '–',
    costo: v.litri > 0 ? formato(v.litri * v.prezzo, 2) + ' €' : '–',
    co2: v.litri > 0 && v.km > 0.3 ? formato(v.litri * c.co2 / 1000, 1) + ' kg (' + formato(v.litri * c.co2 / v.km, 0) + ' g/km)' : '–'
  };
}
function righeRiepilogo(r) {
  return [['Durata', r.durata], ['Distanza', r.km], ['Velocità media in movimento', r.media], ['Velocità media totale', r.mediaTot],
    ['Velocità massima', r.vmax], ['Giri massimi', r.gmax], ['Temperatura acqua massima', r.tmax],
    ['Carburante usato (stima)', r.litri], ['Consumo medio', r.consumo], ['Costo stimato', r.costo], ['CO₂ emessa', r.co2]];
}
let punteggioInCorso = null, ultimoPunteggio = 0;
function disegnaViaggio() {
  if (!viaggio) { righeTabella('tabViaggio', [['Stato', 'Nessun viaggio in corso: collega l\'adattatore']]); return; }
  const f = fonteCarburante();
  if (Date.now() - ultimoPunteggio > 5000) { ultimoPunteggio = Date.now(); punteggioInCorso = punteggioGuida(viaggio.campioni, viaggio.carburante); }
  righeTabella('tabViaggio', [...righeRiepilogo(riepilogo(viaggio)),
    ['Punteggio di guida', punteggioInCorso ? punteggioInCorso.punteggio + '/100 (' + punteggioInCorso.giudizio.toLowerCase() + ')' : 'dopo 1 km e 1 minuto'],
    ['Letture salvate', formato(viaggio.campioni.length)],
    ['Consumo calcolato da', f ? f.tipo : 'non disponibile su questa auto']]);
}
// Viaggi dell'auto attiva (senza i campioni).
async function viaggiAuto(anchePiProva) {
  const l = (await elencoViaggi().catch(() => [])).filter(v => viaggioDellAuto(v));
  return anchePiProva ? l : l.filter(v => !v.demo);
}
async function disegnaElencoViaggi() {
  const el = $('elencoViaggi');
  const lista = await viaggiAuto(true);
  el.textContent = '';
  if (!lista.length) { el.innerHTML = '<div class="vuoto">Nessun viaggio salvato per questa auto.</div>'; return; }
  for (const v of lista) {
    const r = riepilogo(v);
    const d = document.createElement('div'); d.className = 'viaggio-voce';
    d.innerHTML = '<div class="titolo"></div><div class="dettagli"></div>';
    d.firstChild.textContent = new Date(v.inizio).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
    if (v.demo) d.firstChild.insertAdjacentHTML('beforeend', '<span class="etichetta-demo">prova</span>');
    d.lastChild.textContent = r.km + ' · ' + r.durata + (r.consumo !== '–' ? ' · ' + r.consumo.split(' — ')[0] : '') + (r.costo !== '–' ? ' · ' + r.costo : '') +
      (v.punteggio != null ? ' · guida ' + v.punteggio + '/100' : '');
    d.addEventListener('click', () => apriViaggio(v.id));
    el.append(d);
  }
}
async function apriViaggio(id) {
  const v = await leggiViaggio(id);
  const box = $('dettaglioViaggio');
  box.textContent = '';
  if (!v) return;
  const h = document.createElement('h2');
  h.textContent = 'Viaggio del ' + new Date(v.inizio).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
  const tab = document.createElement('table'); tab.className = 'tabella'; tab.id = 'tabDettaglio';
  box.append(h, tab);
  righeTabella('tabDettaglio', righeRiepilogo(riepilogo(v)));
  const pg = punteggioGuida(v.campioni, v.carburante);
  if (pg) {
    const hp = document.createElement('h2'); hp.textContent = 'Punteggio di guida';
    const r = document.createElement('div'); r.className = 'riquadro'; r.style.minHeight = '0';
    const col = pg.punteggio >= 85 ? 'var(--ok)' : pg.punteggio >= 60 ? 'var(--attenzione)' : 'var(--errore)';
    r.innerHTML = '<div><span class="punteggio"></span><span class="unita">/100</span> <b class="giudizio"></b></div><table class="tabella"></table><ul class="nota" style="margin:8px 0 0;padding-left:18px"></ul>';
    r.querySelector('.punteggio').textContent = pg.punteggio; r.querySelector('.punteggio').style.color = col;
    r.querySelector('.giudizio').textContent = pg.giudizio;
    const tb = r.querySelector('table');
    pg.voci.forEach(x => { const tr = document.createElement('tr'); tr.innerHTML = '<td class="sx"></td><td></td>'; tr.firstChild.textContent = x.nome; tr.lastChild.textContent = x.valore; tb.append(tr); });
    pg.consigli.forEach(c => { const li = document.createElement('li'); li.textContent = c; r.querySelector('ul').append(li); });
    box.append(hp, r);
  }
  const conGPS = v.campioni.filter(c => c.lat != null).length >= 2;
  if (conGPS) {
    const sel = document.createElement('select');
    sel.style.marginTop = '12px';
    sel.innerHTML = Object.entries(SCALE).map(([k, x]) => '<option value="' + k + '">Colora il percorso per: ' + x.nome + '</option>').join('');
    const div = document.createElement('div'); div.className = 'mappa-viaggio';
    const leg = document.createElement('div'); leg.className = 'legenda'; leg.innerHTML = legenda('velocita');
    box.append(sel, div, leg);
    mostraMappa(div, v, 'velocita').then(m => {
      if (!m) return;
      sel.addEventListener('change', () => { m.cambiaScala(sel.value); leg.innerHTML = legenda(sel.value); });
    }).catch(e => { div.textContent = 'Mappa non disponibile: ' + testoErrore(e); });
  } else {
    const n = document.createElement('p'); n.className = 'nota';
    n.textContent = 'Per vedere il percorso sulla mappa attiva «Registra la posizione GPS nei viaggi» in Impostazioni prima di partire.';
    box.append(n);
  }
  const canvas = document.createElement('canvas'); canvas.style.cssText = 'width:100%;height:150px;margin-top:10px';
  box.append(canvas);
  const pul = document.createElement('div'); pul.className = 'pulsanti'; pul.style.marginTop = '10px';
  const bottone = (t, f, cl) => { const b = document.createElement('button'); b.textContent = t; if (cl) b.className = cl; b.addEventListener('click', f); pul.append(b); };
  bottone('Scarica CSV', () => scarica(nomeFile(v, 'csv'), csvViaggio(v), 'text/csv;charset=utf-8'));
  if (v.campioni.some(c => c.lat != null)) bottone('Scarica GPX (percorso)', () => scarica(nomeFile(v, 'gpx'), gpxViaggio(v), 'application/gpx+xml'));
  bottone('Elimina', async () => { if (confirm('Eliminare questo viaggio?')) { await eliminaViaggio(v.id); box.textContent = ''; disegnaElencoViaggi(); } }, 'pericolo');
  box.append(pul);
  const punti = v.campioni.filter(c => c['0D'] != null).map(c => ({ t: c.t, v: c['0D'] }));
  requestAnimationFrame(() => graficoCompleto(canvas, punti, Math.max(30, (v.fine - v.inizio) / 1000), { min: 0 }));
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const nomeFile = (v, est) => 'viaggio-' + new Date(v.inizio).toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.' + est;
function csvViaggio(v) {
  const colonne = [['0D', 'Velocità (km/h)'], ['0C', 'Giri (giri/min)'], ['05', 'Temperatura acqua (°C)'], ['5C', 'Temperatura olio (°C)'],
    ['04', 'Carico (%)'], ['11', 'Farfalla (%)'], ['0B', 'Pressione collettore (kPa)'], ['10', 'Flusso aria (g/s)'], ['0F', 'Aria aspirata (°C)'],
    ['2F', 'Livello carburante (%)'], ['lh', 'Consumo (L/h)'], ['batteria', 'Batteria (V)'], ['lat', 'Latitudine'], ['lon', 'Longitudine'], ['vgps', 'Velocità GPS (km/h)']]
    .filter(([k]) => v.campioni.some(c => c[k] != null));
  const righe = [['Data e ora', ...colonne.map(c => c[1])].join(';')];
  for (const c of v.campioni) {
    righe.push([new Date(c.t).toLocaleString('it-IT'), ...colonne.map(([k]) => (c[k] == null ? '' : String(c[k]).replace('.', ',')))].join(';'));
  }
  return '\ufeff' + righe.join('\r\n');
}
function gpxViaggio(v) {
  const pt = v.campioni.filter(c => c.lat != null)
    .map(c => '<trkpt lat="' + c.lat + '" lon="' + c.lon + '"><time>' + new Date(c.t).toISOString() + '</time></trkpt>').join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Lettore OBD" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>Viaggio ' +
    new Date(v.inizio).toLocaleString('it-IT') + '</name><trkseg>\n' + pt + '\n</trkseg></trk>\n</gpx>\n';
}
function scarica(nome, contenuto, tipo) {
  const blob = new Blob([contenuto], { type: tipo });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/* ================= GPS ================= */
let idGPS = null, ultimoPuntoGPS = null;
function avviaGPS() {
  if (!navigator.geolocation || idGPS != null) return;
  idGPS = navigator.geolocation.watchPosition(p => {
    const c = p.coords;
    stato.gps = { lat: Math.round(c.latitude * 1e6) / 1e6, lon: Math.round(c.longitude * 1e6) / 1e6, v: c.speed != null ? c.speed * 3.6 : null, acc: c.accuracy, t: Date.now() };
    if (c.accuracy < 50) {
      if (ultimoPuntoGPS && viaggio) {
        const d = distanzaKm(ultimoPuntoGPS, stato.gps);
        if (d > 0.005 && d < 1) viaggio.kmGPS += d;
      }
      ultimoPuntoGPS = stato.gps;
    }
  }, e => registra('GPS: ' + testoErrore(e)), { enableHighAccuracy: true, maximumAge: 1000 });
}
function fermaGPS() { if (idGPS != null) navigator.geolocation.clearWatch(idGPS); idGPS = null; ultimoPuntoGPS = null; }
function distanzaKm(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/* ================= Prestazioni ================= */
const TEST = {
  '0-50': { tipo: 'acc', da: 0, a: 50, nome: '0-50 km/h' },
  '0-100': { tipo: 'acc', da: 0, a: 100, nome: '0-100 km/h' },
  '60-100': { tipo: 'acc', da: 60, a: 100, nome: '60-100 km/h' },
  '80-120': { tipo: 'acc', da: 80, a: 120, nome: '80-120 km/h' },
  '0-400m': { tipo: 'dist', metri: 400, nome: '400 m da fermo' },
  '100-0': { tipo: 'fren', da: 100, nome: 'Frenata 100-0 km/h' }
};
let prova = { fase: 'attesa' }, ultimaVel = null;
const CHIAVE_PROVE = chiaveAuto('obd-prestazioni');
let risultati = carica(CHIAVE_PROVE, []);
function ricominciaProva() { prova = { fase: 'attesa' }; disegnaPrestazioni(); }
const incrocio = (t0, v0, t1, v1, soglia) => (v1 === v0 ? t1 : t0 + (soglia - v0) / (v1 - v0) * (t1 - t0));
function aggiornaPrestazione(t, v) {
  const prec = ultimaVel;
  ultimaVel = { t, v };
  const T = TEST[imp.test];
  if (!T || !prec) return;
  const dt = (t - prec.t) / 1000;
  if (prova.fase === 'attesa') {
    if ((T.tipo === 'acc' || T.tipo === 'dist') && (T.da || 0) === 0 ? v === 0 : T.tipo === 'acc' ? v < T.da - 3 : v >= T.da + 3) prova.fase = 'pronto';
  } else if (prova.fase === 'pronto') {
    if (T.tipo === 'acc' && v > T.da && prec.v <= T.da) {
      prova = { fase: 'misura', inizio: T.da === 0 ? prec.t : incrocio(prec.t, prec.v, t, v, T.da) };
    } else if (T.tipo === 'dist' && v > 0 && prec.v === 0) {
      prova = { fase: 'misura', inizio: prec.t, metri: (v / 3.6) * dt / 2 };
    } else if (T.tipo === 'fren' && v < T.da && prec.v >= T.da) {
      const inizio = incrocio(prec.t, prec.v, t, v, T.da);
      prova = { fase: 'misura', inizio, metri: (T.da + v) / 2 / 3.6 * (t - inizio) / 1000 };
    } else if (T.tipo === 'acc' && T.da > 0 && v > T.da + 3) prova.fase = 'attesa';
  } else if (prova.fase === 'misura') {
    if (T.tipo === 'acc') {
      if (v >= T.a) fineProva(incrocio(prec.t, prec.v, t, v, T.a) - prova.inizio, '');
      else if (v < (T.da === 0 ? 1 : T.da - 5) || t - prova.inizio > 60000) prova.fase = T.da === 0 && v === 0 ? 'pronto' : 'attesa';
    } else if (T.tipo === 'dist') {
      const tratto = (prec.v + v) / 2 / 3.6 * dt;
      if (prova.metri + tratto >= T.metri) {
        const frazione = (T.metri - prova.metri) / tratto;
        const vFine = prec.v + (v - prec.v) * frazione;
        fineProva(prec.t + frazione * (t - prec.t) - prova.inizio, 'uscita a ' + formato(vFine, 0) + ' km/h');
      } else prova.metri += tratto;
      if (v === 0) prova.fase = 'pronto';
    } else if (T.tipo === 'fren') {
      prova.metri += (prec.v + v) / 2 / 3.6 * dt;
      if (v === 0) fineProva(t - prova.inizio, 'spazio ' + formato(prova.metri, 1) + ' m');
      else if (v > T.da + 3) prova.fase = 'attesa';
    }
  }
}
function fineProva(ms, extra) {
  const r = { test: imp.test, secondi: Math.round(ms / 10) / 100, extra, data: Date.now(), demo: trasporto && trasporto.tipo === 'demo', etichetta: imp.etichetta || '' };
  risultati.unshift(r);
  risultati = risultati.slice(0, 200);
  try { localStorage.setItem(CHIAVE_PROVE, JSON.stringify(risultati)); } catch (e) { /* niente */ }
  prova = { fase: 'fatto', risultato: r };
  aggiornaVistaPrestazione();
  suona(880, 0.15); setTimeout(() => suona(1320, 0.25), 180);
  disegnaRisultati();
}
function disegnaPrestazioni() {
  const sel = $('selettoreTest');
  if (!sel.children.length) {
    for (const [k, T] of Object.entries(TEST)) {
      const b = document.createElement('button'); b.textContent = T.nome; b.dataset.test = k;
      b.addEventListener('click', () => { imp.test = k; salvaImp(); ricominciaProva(); });
      sel.append(b);
    }
  }
  sel.querySelectorAll('button').forEach(b => b.classList.toggle('attiva', b.dataset.test === imp.test));
  disegnaRisultati();
  aggiornaVistaPrestazione();
}
function aggiornaVistaPrestazione() {
  const T = TEST[imp.test], v = stato.valori['0D'];
  $('pVel').textContent = v == null ? '–' : formato(v, 0);
  let tempo = 0, fase = '';
  if (!stato.collegato) fase = "Collega l'adattatore";
  else if (prova.fase === 'attesa') fase = T.tipo === 'fren' ? 'Raggiungi più di ' + T.da + ' km/h' : T.da ? 'Rallenta sotto ' + T.da + ' km/h' : 'Fermati del tutto';
  else if (prova.fase === 'pronto') fase = T.tipo === 'fren' ? 'Pronto: frena fino a fermarti' : 'Pronto: parti quando vuoi';
  else if (prova.fase === 'misura') {
    tempo = (Date.now() - prova.inizio) / 1000;
    fase = 'Misura in corso…' + (prova.metri != null ? ' ' + formato(prova.metri, 0) + ' m' : '');
  } else if (prova.fase === 'fatto') {
    tempo = prova.risultato.secondi;
    fase = '✅ ' + T.nome + ' fatto' + (prova.risultato.extra ? ' — ' + prova.risultato.extra : '') + '. Premi Ricomincia per riprovare.';
  }
  $('pTempo').textContent = formato(tempo, 2) + ' s';
  $('pFase').textContent = fase;
}
function disegnaRisultati() {
  const tab = $('tabRisultati');
  tab.textContent = '';
  const migliori = {};
  risultati.forEach(r => { if (!r.demo && (!migliori[r.test] || r.secondi < migliori[r.test].secondi)) migliori[r.test] = r; });
  if (!risultati.length) { tab.innerHTML = '<tr><td class="vuoto">Nessuna prova ancora.</td></tr>'; return; }
  risultati.slice(0, 30).forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td class="sx"></td><td></td>';
    tr.firstChild.textContent = (TEST[r.test] ? TEST[r.test].nome : r.test) + ' — ' + new Date(r.data).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) +
      (r.etichetta ? ' — ' + r.etichetta : '') + (r.demo ? ' (prova)' : '') + (migliori[r.test] === r ? ' 🏆' : '');
    tr.lastChild.textContent = formato(r.secondi, 2) + ' s' + (r.extra ? ' · ' + r.extra : '');
    tab.append(tr);
  });
  disegnaConfronto();
}
function disegnaConfronto() {
  const tab = $('tabConfronto');
  tab.textContent = '';
  const nomi = {}; Object.entries(TEST).forEach(([k, T]) => { nomi[k] = T.nome; });
  const righe = confrontoConfigurazioni(risultati, nomi);
  if (!righe.length) { tab.innerHTML = '<tr><td class="vuoto">Serve la stessa prova fatta con almeno due configurazioni diverse.</td></tr>'; return; }
  for (const r of righe) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td class="sx"></td><td></td>';
    tr.firstChild.textContent = r.test + ' — ' + r.conf;
    tr.lastChild.textContent = formato(r.secondi, 2) + ' s' + (r.diff == null ? ' (riferimento)' :
      ' (' + (r.diff > 0 ? '+' : '') + formato(r.diff, 2) + ' s, ' + (r.perc > 0 ? '+' : '') + formato(r.perc, 1) + ' %)');
    if (r.diff != null) tr.lastChild.style.color = r.diff < 0 ? 'var(--ok)' : r.diff > 0 ? 'var(--errore)' : '';
    tab.append(tr);
  }
}

/* ================= Registrazione per il preparatore ================= */
let registrazione = null;
function avviaFermaRegistrazione() {
  if (registrazione && registrazione.attiva) {
    registrazione.ferma();
    registra('Registrazione per il preparatore fermata: ' + registrazione.righe.length + ' righe');
  } else {
    if (!stato.collegato) return;
    registrazione = new Registrazione(stato.supportati, $('prepEssenziali').checked);
    registra('Registrazione per il preparatore avviata: ' + registrazione.pids.join(' '));
  }
  aggiornaVistaRegistrazione();
}
function aggiornaVistaRegistrazione() {
  const r = registrazione;
  const btn = $('btnPrepAvvia');
  btn.textContent = r && r.attiva ? '■ Ferma registrazione' : '● Avvia registrazione';
  btn.classList.toggle('pericolo', !!(r && r.attiva));
  btn.classList.toggle('primario', !(r && r.attiva));
  btn.disabled = !stato.collegato && !(r && r.attiva);
  $('btnPrepScarica').disabled = !r || !r.righe.length;
  if (r) {
    $('statoPreparatore').textContent = (r.attiva ? '🔴 Registrazione in corso: ' : 'Registrazione finita: ') + durata(r.durata) + ' · ' +
      formato(r.righe.length) + ' righe · ' + formato(r.frequenza, 1) + ' letture al secondo · dati: ' +
      r.pids.map(p => PID[p].corto || PID[p].nome).join(', ');
  }
}
function scaricaRegistrazione() {
  const r = registrazione;
  if (!r) return;
  const nome = 'preparatore-' + new Date(r.inizio).toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.csv';
  const testa = autoAttiva().nome + (vinLetto ? ' - ' + vinLetto : '') + ' - ' + (imp.etichetta || '') + ' - ' + new Date(r.inizio).toLocaleString('it-IT');
  scarica(nome, r.csv(testa), 'text/csv;charset=utf-8');
}

/* ================= Allarmi ================= */
const allarmiAttivi = new Set();
const ultimoAllarme = {};
let contestoAudio = null;
function sbloccaAudio() {
  try {
    if (!contestoAudio) contestoAudio = new (window.AudioContext || window.webkitAudioContext)();
    if (contestoAudio.state === 'suspended') contestoAudio.resume();
  } catch (e) { /* audio non disponibile */ }
}
function suona(freq = 880, durataS = 0.25) {
  if (!imp.suoni || !contestoAudio) return;
  try {
    const o = contestoAudio.createOscillator(), g = contestoAudio.createGain();
    o.frequency.value = freq; o.type = 'square';
    g.gain.setValueAtTime(0.15, contestoAudio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, contestoAudio.currentTime + durataS);
    o.connect(g).connect(contestoAudio.destination);
    o.start(); o.stop(contestoAudio.currentTime + durataS);
  } catch (e) { /* niente */ }
}
function parla(testo) {
  if (!imp.voce || !window.speechSynthesis) return;
  try { const u = new SpeechSynthesisUtterance(testo); u.lang = 'it-IT'; speechSynthesis.speak(u); } catch (e) { /* niente */ }
}
function controllaAllarmi() {
  const s = imp.soglie, v = stato.valori;
  const regole = [
    ['05', s.acqua && v['05'] != null && v['05'] >= s.acqua, 'Temperatura acqua alta: ' + formato(v['05'] || 0) + ' gradi'],
    ['5C', s.olio && v['5C'] != null && v['5C'] >= s.olio, 'Temperatura olio alta: ' + formato(v['5C'] || 0) + ' gradi'],
    ['0C', s.giri && v['0C'] != null && v['0C'] >= s.giri, 'Giri motore oltre ' + s.giri],
    ['batteria', s.batteria && stato.batteria != null && stato.batteria < s.batteria, 'Tensione batteria bassa: ' + formato(stato.batteria || 0, 1) + ' volt'],
    ['0D', s.velocita && v['0D'] != null && v['0D'] > s.velocita, 'Velocità oltre ' + s.velocita + ' chilometri orari']
  ];
  for (const [id, attivo, testo] of regole) {
    if (attivo) {
      allarmiAttivi.add(id);
      if (!ultimoAllarme[id] || Date.now() - ultimoAllarme[id] > 60000) {
        ultimoAllarme[id] = Date.now();
        registra('ALLARME: ' + testo);
        const b = $('bannerAllarme');
        b.textContent = '⚠️ ' + testo;
        b.hidden = false;
        clearTimeout(b._timer); b._timer = setTimeout(() => { b.hidden = true; }, 6000);
        suona(1000, 0.3); setTimeout(() => suona(700, 0.3), 350);
        parla('Attenzione. ' + testo);
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
      }
    } else allarmiAttivi.delete(id);
  }
}

/* ================= HUD e schermo ================= */
let hudAperto = false;
function apriHUD(si) {
  hudAperto = si;
  $('hud').hidden = !si;
  if (si) { attivaSchermo(true); try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); } catch (e) { /* niente */ } }
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function disegnaHUD() {
  const v = stato.valori;
  $('hudVel').textContent = v['0D'] != null ? formato(v['0D']) : '–';
  $('hudGiri').textContent = v['0C'] != null ? formato(v['0C']) : '–';
  $('hudAcqua').textContent = v['05'] != null ? formato(v['05']) : '–';
  const ci = CALCOLATI.consumoIst.valore(), lh = litriOra();
  $('hudConsumo').textContent = ci != null ? formato(ci, 1) : lh != null ? formato(lh, 1) : '–';
  $('hudConsumoUnita').textContent = ci != null ? 'L/100' : 'L/h';
}
let bloccoSchermo = null, voglioSchermo = false;
async function attivaSchermo(si) {
  voglioSchermo = si;
  try {
    if (si && !bloccoSchermo && navigator.wakeLock) {
      bloccoSchermo = await navigator.wakeLock.request('screen');
      bloccoSchermo.addEventListener('release', () => { bloccoSchermo = null; aggiornaBtnSchermo(); });
    } else if (!si && bloccoSchermo) { await bloccoSchermo.release(); bloccoSchermo = null; }
  } catch (e) { registra('Schermo sempre acceso non disponibile: ' + testoErrore(e)); }
  aggiornaBtnSchermo();
}
function aggiornaBtnSchermo() { $('btnSchermo').textContent = bloccoSchermo ? '☀️ Acceso' : '☀️'; }

/* ================= Salute di motore e batteria ================= */
const salute = new MonitorSalute();
const avvisiSalute = new Set();
let ultimoDisegnoSalute = 0, ultimoTestBatteria = null;
const ICONE_SALUTE = { ok: '✅', attenzione: '⚠️', problema: '❌', attesa: '⏳' };
function disegnaSalute() {
  ultimoDisegnoSalute = Date.now();
  const el = $('elencoSalute');
  if (!stato.collegato) return;
  const es = salute.esito(stato.supportati);
  el.textContent = '';
  for (const x of es) {
    const d = document.createElement('div'); d.className = 'codice salute';
    d.innerHTML = '<span class="icona"></span><div><b></b><p></p></div>';
    d.querySelector('.icona').textContent = ICONE_SALUTE[x.livello];
    d.querySelector('b').textContent = x.titolo;
    d.querySelector('p').textContent = x.testo;
    el.append(d);
  }
}
// Un avviso in alto la prima volta che un controllo segnala un problema.
function controllaSalute() {
  if (!stato.collegato || stato.giro % 10) return;
  for (const x of salute.esito(stato.supportati)) {
    if (x.livello !== 'problema' || avvisiSalute.has(x.id)) continue;
    avvisiSalute.add(x.id);
    registra('SALUTE: ' + x.titolo + ' — ' + x.testo);
    const b = $('bannerAllarme');
    b.textContent = '⚠️ ' + x.titolo + ': guarda la scheda Auto';
    b.hidden = false;
    clearTimeout(b._timer); b._timer = setTimeout(() => { b.hidden = true; }, 6000);
    suona(700, 0.3);
  }
}

async function testBatteria() {
  if (!elm || !stato.collegato) return;
  const demo = trasporto.tipo === 'demo';
  if (!demo && stato.valori['0C'] > 300) { alert('Il motore è acceso: spegnilo, lascia il quadro acceso e riprova.'); return; }
  const btn = $('btnTestBatteria'), esito = $('esitoBatteria'), canvas = $('graficoBatteria');
  btn.disabled = true;
  esito.textContent = '🔑 Avvia il motore adesso (hai 30 secondi)…';
  esito.style.color = 'var(--testo)';
  suona(880, 0.2);
  const campioni = [];
  try {
    await sospendi(async () => {
      if (demo) trasporto.simulaAvviamento();
      const inizio = Date.now();
      let visto = null;
      while (Date.now() - inizio < 30000) {
        const r = await elm.comando('ATRV', 2000).catch(() => '');
        const v = parseFloat(r.replace(',', '.'));
        if (!isNaN(v)) campioni.push({ t: Date.now(), v });
        if (campioni.length >= 5) {
          const riposo = campioni.slice(0, 5).reduce((a, c) => a + c.v, 0) / 5;
          if (!visto && v < riposo - 1) visto = Date.now();
          if (visto && Date.now() - visto > 4000) break;
        }
      }
    });
    ultimoTestBatteria = valutaAvviamento(campioni);
  } catch (e) {
    ultimoTestBatteria = { esito: 'problema', testo: 'Collegamento perso durante l\'avviamento: succede quando la tensione scende molto (batteria debole) o con adattatori economici. ' + testoErrore(e) };
  } finally {
    btn.disabled = !stato.collegato;
  }
  const r = ultimoTestBatteria;
  esito.textContent = ICONE_SALUTE[r.esito === 'nessuno' ? 'attesa' : r.esito] + ' ' + r.testo +
    (r.riposo ? ' (a riposo ' + formato(r.riposo, 2) + ' V, minima ' + formato(r.minimo, 2) + ' V, dopo ' + formato(r.dopo, 2) + ' V)' : '');
  esito.style.color = r.esito === 'problema' ? 'var(--errore)' : r.esito === 'attenzione' ? 'var(--attenzione)' : '';
  registra('Test batteria: ' + esito.textContent);
  if (campioni.length > 2) {
    canvas.style.display = 'block';
    requestAnimationFrame(() => graficoCompleto(canvas, campioni, (campioni[campioni.length - 1].t - campioni[0].t) / 1000 || 1, { colore: '#f5b83d' }));
  }
}

/* ================= Dove ho parcheggiato ================= */
const CHIAVE_PARCHEGGIO = chiaveAuto('obd-parcheggio');
function salvaParcheggio(p) {
  try { localStorage.setItem(CHIAVE_PARCHEGGIO, JSON.stringify(p)); } catch (e) { /* niente */ }
  if (schedaAttiva === 'viaggi') disegnaParcheggio();
}
function salvaParcheggioDaViaggio(v) {
  const ultimo = [...v.campioni].reverse().find(c => c.lat != null);
  if (ultimo && v.fine - ultimo.t < 180000) salvaParcheggio({ lat: ultimo.lat, lon: ultimo.lon, t: v.fine, fonte: 'fine del viaggio', demo: v.demo });
}
function disegnaParcheggio() {
  const p = carica(CHIAVE_PARCHEGGIO, null);
  const testo = $('testoParcheggio'), div = $('mappaParcheggio');
  ['lnkApple', 'lnkGoogle'].forEach(id => { $(id).hidden = !p; });
  if (!p) {
    testo.textContent = 'Nessuna posizione salvata. Con il GPS attivo nei viaggi si salva da sola quando scolleghi l\'adattatore, oppure premi «Salva la posizione qui».';
    div.hidden = true;
    return;
  }
  const minuti = Math.round((Date.now() - p.t) / 60000);
  const fa = minuti < 60 ? minuti + ' min fa' : minuti < 1440 ? Math.round(minuti / 60) + ' ore fa' : new Date(p.t).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' });
  testo.textContent = 'Salvata ' + fa + ' (' + p.fonte + ')' + (p.demo ? ' — posizione di prova' : '') + '.';
  $('lnkApple').href = 'https://maps.apple.com/?ll=' + p.lat + ',' + p.lon + '&q=' + encodeURIComponent('La mia auto');
  $('lnkGoogle').href = 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lon;
  div.hidden = false;
  mappaPunto(div, p.lat, p.lon, 'La tua auto — ' + fa).catch(e => { div.hidden = true; registra('Mappa parcheggio: ' + testoErrore(e)); });
}
function parcheggioQui() {
  if (!navigator.geolocation) { alert('Questo dispositivo non dà la posizione.'); return; }
  const btn = $('btnParcheggioQui');
  btn.disabled = true; btn.textContent = 'Cerco la posizione…';
  navigator.geolocation.getCurrentPosition(pos => {
    btn.disabled = false; btn.textContent = '📍 Salva la posizione qui';
    salvaParcheggio({ lat: Math.round(pos.coords.latitude * 1e6) / 1e6, lon: Math.round(pos.coords.longitude * 1e6) / 1e6, t: Date.now(), fonte: 'salvata a mano' });
  }, e => {
    btn.disabled = false; btn.textContent = '📍 Salva la posizione qui';
    alert('Posizione non disponibile: ' + testoErrore(e) + '\nControlla che Bluefy possa usare la posizione (Impostazioni dell\'iPhone → Privacy → Localizzazione).');
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
}

/* ================= Pieni e spese ================= */
async function disegnaPieni() {
  await disegnaRifornimenti();
  disegnaStatistiche({ viaggi: await viaggiAuto(false), rifornimenti: datiRifornimenti(), manutenzione: datiManutenzione() });
}

/* ================= Le mie auto ================= */
function preparaAuto() {
  const sel = $('sceltaAuto');
  sel.innerHTML = '';
  for (const a of elencoAuto()) {
    const o = document.createElement('option'); o.value = a.id; o.textContent = a.nome + (a.vin ? ' (' + a.vin.slice(-6) + ')' : '');
    sel.append(o);
  }
  sel.value = autoAttiva().id;
  $('nomeAuto').textContent = '🚙 ' + autoAttiva().nome + ' ▾';
  $('btnAutoElimina').disabled = elencoAuto().length < 2;
}
// Cambiare auto ricarica la pagina: ogni parte dell'app riparte con i dati della nuova auto.
function passaAuto(id) {
  if (stato.collegato || trasporto) { stato.manuale = true; chiudi('Non collegato'); }
  scegliAuto(id);
  location.reload();
}
function controllaAutoDaVin(vin) {
  const attiva = autoAttiva(), altra = autoDaVin(vin);
  const av = $('avvisoAuto');
  const bottone = (testo, f) => { const b = document.createElement('button'); b.className = 'piccolo'; b.style.marginLeft = '8px'; b.textContent = testo; b.addEventListener('click', f); av.append(b); };
  if (altra && altra.id !== attiva.id) {
    av.textContent = 'Questa sembra «' + altra.nome + '», non «' + attiva.nome + '». ';
    bottone('Passa a ' + altra.nome, () => passaAuto(altra.id));
    bottone('No', () => { av.hidden = true; });
    av.hidden = false;
  } else if (!altra && !attiva.vin) {
    impostaVin(attiva.id, vin);
    preparaAuto();
  } else if (!altra && attiva.vin && attiva.vin !== vin) {
    av.textContent = 'Il telaio di questa auto è diverso da quello di «' + attiva.nome + '». ';
    bottone('Aggiungila come nuova auto', () => {
      const nome = prompt('Nome della nuova auto:', vinDecodificato ? vinDecodificato.costruttore.split(' (')[0] : 'Auto ' + (elencoAuto().length + 1));
      if (!nome) return;
      const id = aggiungiAuto(nome.trim());
      impostaVin(id, vin);
      passaAuto(id);
    });
    bottone('Ignora', () => { av.hidden = true; });
    av.hidden = false;
  }
}

/* ================= Copia e ripristino dei dati ================= */
async function esportaTutto() {
  const completi = [];
  for (const v of await elencoViaggi()) completi.push(await leggiViaggio(v.id));
  const copia = { app: 'lettore-obd', versione: VERSIONE, creato: new Date().toISOString(), globali: carica('obd-globali', null), ...datiProfili(), viaggi: completi };
  const nome = 'lettore-obd-copia-' + new Date().toISOString().slice(0, 10) + '.json';
  const blob = new Blob([JSON.stringify(copia)], { type: 'application/json' });
  const file = typeof File === 'function' ? new File([blob], nome, { type: 'application/json' }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Copia dati Lettore OBD' }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  scarica(nome, JSON.stringify(copia), 'application/json');
}
async function importaCopia(file) {
  let d;
  try { d = JSON.parse(await file.text()); } catch (e) { alert('Il file non è una copia valida del Lettore OBD.'); return; }
  const viaggi = Array.isArray(d.viaggi) ? d.viaggi.filter(v => v && v.id && Array.isArray(v.campioni)) : [];
  const nuovoFormato = d.profili && Array.isArray(d.profili.elenco);
  if (!nuovoFormato && !viaggi.length && !d.manutenzione && !d.prestazioni) { alert('Il file non contiene dati del Lettore OBD.'); return; }
  const auto = nuovoFormato ? d.profili.elenco.map(a => a.nome).join(', ') : autoAttiva().nome;
  if (!confirm('Ripristinare la copia' + (d.creato ? ' del ' + new Date(d.creato).toLocaleString('it-IT') : '') + '?\n\nAuto: ' + auto + '\nViaggi: ' + viaggi.length +
    '\n\nI viaggi si aggiungono a quelli presenti; manutenzione, pieni, prove e impostazioni delle auto nella copia prendono il posto di quelli attuali.')) return;
  try {
    if (nuovoFormato) {
      importaProfili(d);
      if (d.globali) localStorage.setItem('obd-globali', JSON.stringify(d.globali));
    } else {
      // Copia della versione 2: tutto va all'auto attiva.
      if (d.manutenzione) localStorage.setItem(chiaveAuto('obd-manutenzione'), JSON.stringify(d.manutenzione));
      if (Array.isArray(d.prestazioni)) localStorage.setItem(CHIAVE_PROVE, JSON.stringify(d.prestazioni));
    }
    for (const v of viaggi) await salvaViaggio(nuovoFormato ? v : { ...v, auto: v.auto || autoAttiva().id });
    alert('Copia ripristinata: ' + viaggi.length + ' viaggi.');
    location.reload();
  } catch (e) {
    alert('Ripristino non riuscito: ' + testoErrore(e));
  }
}

/* ================= Terminale ================= */
let registroDaRidisegnare = false;
function disegnaRegistro() {
  const el = $('registro');
  el.textContent = righeRegistro().slice(-600).join('\n');
  el.scrollTop = el.scrollHeight;
}
suRegistro(() => { registroDaRidisegnare = true; });
async function inviaComando(cmd) {
  cmd = (cmd || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!cmd || !elm) return;
  if (cmd === '04' && !confirm('Il comando 04 cancella gli errori. Continuare?')) return;
  await elm.comando(cmd, 8000, true).catch(e => registra('Errore: ' + testoErrore(e)));
}

/* ================= Impostazioni ================= */
function preparaImpostazioni() {
  const prot = $('impProtocollo');
  prot.innerHTML = Object.entries(NOMI_PROTOCOLLO).map(([k, v]) => '<option value="' + k + '">' + k + ' — ' + esc(v) + '</option>').join('');
  const campi = [
    ['impCarburante', 'carburante'], ['impCilindrata', 'cilindrata', Number], ['impCilindri', 'cilindri', Number],
    ['impSerbatoio', 'serbatoio', Number], ['impPrezzo', 'prezzo', Number], ['impTaratura', 'taratura', Number],
    ['impProtocollo', 'protocollo'], ['impBaud', 'baud', Number], ['impTema', 'tema']
  ];
  for (const [id, k, conv] of campi) {
    const el = $(id);
    el.value = String(imp[k]);
    el.addEventListener('change', () => {
      const v = conv ? conv(el.value) : el.value;
      if (conv && isNaN(v)) return;
      imp[k] = v; salvaImp();
      if (k === 'tema') document.documentElement.classList.toggle('chiaro', v === 'chiaro');
    });
  }
  const spunte = [['impSuoni', 'suoni'], ['impVoce', 'voce'], ['impVeloce', 'veloce'], ['impRiconnessione', 'riconnessione'], ['impGPS', 'gps'], ['impSchermo', 'schermo']];
  for (const [id, k] of spunte) {
    const el = $(id);
    el.checked = !!imp[k];
    el.addEventListener('change', () => {
      imp[k] = el.checked; salvaImp();
      if (k === 'gps') { if (el.checked && stato.collegato) avviaGPS(); if (!el.checked) fermaGPS(); }
      if (k === 'voce' && el.checked) parla('Avvisi a voce attivi');
      if (k === 'suoni' && el.checked) { sbloccaAudio(); suona(); }
    });
  }
  const soglie = [['sogliaAcqua', 'acqua'], ['sogliaOlio', 'olio'], ['sogliaGiri', 'giri'], ['sogliaBatteria', 'batteria'], ['sogliaVelocita', 'velocita']];
  for (const [id, k] of soglie) {
    const el = $(id);
    el.value = String(imp.soglie[k]);
    el.addEventListener('change', () => { const v = Number(el.value); if (!isNaN(v)) { imp.soglie[k] = v; salvaImp(); } });
  }
  $('infoVersione').textContent = 'Lettore OBD versione ' + VERSIONE + '.';
}

/* ================= Disegno periodico ================= */
function disegna() {
  if (schedaAttiva === 'cruscotto') disegnaCruscotto();
  else if (schedaAttiva === 'grafici') disegnaGrafici();
  else if (schedaAttiva === 'dati') disegnaTabDati();
  else if (schedaAttiva === 'prestazioni') { aggiornaVistaPrestazione(); if (registrazione) aggiornaVistaRegistrazione(); }
  else if (schedaAttiva === 'auto' && Date.now() - ultimoDisegnoSalute > 1500) disegnaSalute();
  else if (schedaAttiva === 'viaggi') disegnaViaggio();
  if (schedaAttiva === 'terminale' && registroDaRidisegnare) { registroDaRidisegnare = false; disegnaRegistro(); }
  if (hudAperto) disegnaHUD();
  if (schedaAttiva === 'mappa' || navigazioneAttiva()) aggiornaNavigatore();
}
setInterval(disegna, 250);

/* ================= Avvio ================= */
document.querySelectorAll('#schede button').forEach(b => b.addEventListener('click', () => mostraScheda(b.dataset.scheda)));
$('btnConnetti').addEventListener('click', () => collega('bluetooth'));
$('btnUSB').addEventListener('click', () => collega('usb'));
$('btnDemo').addEventListener('click', () => collega('demo'));
$('btnDisconnetti').addEventListener('click', () => { stato.manuale = true; chiudi('Non collegato'); });
$('btnHUD').addEventListener('click', () => apriHUD(true));
$('btnEsciHUD').addEventListener('click', () => apriHUD(false));
$('btnSpecchio').addEventListener('click', () => $('hud').classList.toggle('specchio'));
$('btnSchermo').addEventListener('click', () => attivaSchermo(!bloccoSchermo));
$('btnPersonalizza').addEventListener('click', () => { const ed = $('editorCruscotto'); ed.hidden = !ed.hidden; if (!ed.hidden) disegnaEditor(); });
$('finestraGrafico').addEventListener('change', e => { imp.finestra = Number(e.target.value); salvaImp(); disegnaGrafici(); });
$('btnPausaGrafici').addEventListener('click', e => { graficiInPausa = !graficiInPausa; e.target.textContent = graficiInPausa ? '▶️ Riprendi' : '⏸ Pausa'; });
$('btnLeggiErrori').addEventListener('click', leggiErrori);
$('btnCondividiErrori').addEventListener('click', condividiErrori);
$('btnReferto').addEventListener('click', creaReferto);
$('avvisoManutenzione').addEventListener('click', () => mostraScheda('manutenzione'));
$('btnCancellaErrori').addEventListener('click', cancellaErrori);
$('btnCentraline').addEventListener('click', cercaCentraline);
$('btnRevisione').addEventListener('click', controllaRevisione);
$('btnEspCerca').addEventListener('click', cercaDatiMotore);
$('btnEspOsserva').addEventListener('click', osservaDatiMotore);
$('btnEspFerma').addEventListener('click', () => { if (esplorazione) { esplorazione.annullato = true; $('espStato').textContent = 'Mi fermo…'; } });
$('btnEspFotoA').addEventListener('click', () => fotoEsp('A'));
$('btnEspFotoB').addEventListener('click', () => fotoEsp('B'));
$('btnEspCondividi').addEventListener('click', condividiEsp);
$('btnEspAzzera').addEventListener('click', () => { if (confirm('Cancellare i dati trovati, i nomi e le foto dell\'esploratore per questa auto?')) { salvaEsp(VUOTO_ESP()); campioniEsp = []; riassuntoEsp = {}; disegnaEsploratore(); } });
$('espSoloCambi').addEventListener('change', disegnaEsploratore);
preparaEsploratore();
$('btnCalendario').addEventListener('click', scadenzeCalendario);
disegnaStoricoDiagnosi();
$('btnFermaCentraline').addEventListener('click', () => { if (scansione) { scansione.annullato = true; $('statoCentraline').textContent = 'Mi fermo…'; } });
$('btnInfoAuto').addEventListener('click', () => leggiInfoAuto(false));
$('btnPrestazioneReset').addEventListener('click', ricominciaProva);
$('btnCancellaRisultati').addEventListener('click', () => { if (confirm('Cancellare tutti i risultati delle prove?')) { risultati = []; localStorage.removeItem('obd-prestazioni'); disegnaRisultati(); } });
$('btnNuovoViaggio').addEventListener('click', () => { chiudiViaggio(); nuovoViaggio(); disegnaViaggio(); });
$('btnInvia').addEventListener('click', () => { inviaComando($('comando').value); $('comando').value = ''; });
$('comando').addEventListener('keydown', e => { if (e.key === 'Enter') { inviaComando($('comando').value); $('comando').value = ''; } });
document.querySelectorAll('[data-cmd]').forEach(b => b.addEventListener('click', () => inviaComando(b.dataset.cmd)));
$('btnCopiaRegistro').addEventListener('click', () => navigator.clipboard.writeText(righeRegistro().join('\n')).then(() => alert('Registro copiato.'), () => scarica('registro-obd.txt', righeRegistro().join('\n'), 'text/plain')));
$('btnScaricaRegistro').addEventListener('click', () => scarica('registro-obd.txt', righeRegistro().join('\n'), 'text/plain'));
$('btnPulisciRegistro').addEventListener('click', () => { svuotaRegistro(); disegnaRegistro(); });
$('btnEsportaTutto').addEventListener('click', () => esportaTutto().catch(e => alert('Copia non riuscita: ' + testoErrore(e))));
$('btnImporta').addEventListener('click', () => $('fileImporta').click());
$('fileImporta').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importaCopia(f); });
$('btnAzzeraTutto').addEventListener('click', async () => {
  if (!confirm('Cancellare TUTTI i dati di TUTTE le auto (viaggi, pieni, manutenzione, prove, impostazioni)?\n\nSe non hai salvato una copia, non si potranno recuperare.')) return;
  for (const v of await elencoViaggi()) await eliminaViaggio(v.id);
  for (const a of elencoAuto()) BASI.forEach(b => localStorage.removeItem(chiaveAuto(b, a.id)));
  ['obd-profili', 'obd-globali'].forEach(k => localStorage.removeItem(k));
  location.reload();
});
$('nomeAuto').addEventListener('click', () => mostraScheda('impostazioni'));
$('sceltaAuto').addEventListener('change', e => passaAuto(e.target.value));
$('btnAutoNuova').addEventListener('click', () => {
  const nome = prompt('Nome della nuova auto (es. Panda di Maria):', 'Auto ' + (elencoAuto().length + 1));
  if (!nome || !nome.trim()) return;
  passaAuto(aggiungiAuto(nome.trim().slice(0, 40)));
});
$('btnAutoRinomina').addEventListener('click', () => {
  const nome = prompt('Nuovo nome per «' + autoAttiva().nome + '»:', autoAttiva().nome);
  if (!nome || !nome.trim()) return;
  rinominaAuto(autoAttiva().id, nome.trim().slice(0, 40));
  preparaAuto();
});
$('btnAutoElimina').addEventListener('click', async () => {
  const a = autoAttiva();
  if (elencoAuto().length < 2) return;
  if (!confirm('Eliminare «' + a.nome + '» con tutti i suoi viaggi, pieni, manutenzione e prove?')) return;
  for (const v of await elencoViaggi()) if (viaggioDellAuto(v, a.id)) await eliminaViaggio(v.id);
  eliminaAuto(a.id);
  passaAuto(autoAttiva().id);
});
$('btnTestBatteria').addEventListener('click', testBatteria);
$('btnParcheggioQui').addEventListener('click', parcheggioQui);
$('btnPrepAvvia').addEventListener('click', avviaFermaRegistrazione);
$('btnPrepScarica').addEventListener('click', scaricaRegistrazione);
$('etichettaProve').value = imp.etichetta || '';
$('etichettaProve').addEventListener('change', e => { imp.etichetta = e.target.value.trim(); salvaImp(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') salvaViaggioCorrente();
  else if (voglioSchermo && !bloccoSchermo) attivaSchermo(true);
});
window.addEventListener('pagehide', () => salvaViaggioCorrente());
window.addEventListener('error', e => registra('Errore della pagina: ' + testoErrore(e.error || e.message)));
window.addEventListener('unhandledrejection', e => registra('Errore non gestito: ' + testoErrore(e.reason)));

registra('Lettore OBD ' + VERSIONE + ' — ' + navigator.userAgent + ' — Bluetooth ' + (navigator.bluetooth ? 'disponibile' : 'assente'));
preparaImpostazioni();
preparaCruscotto();
inizializzaManutenzione({ chiave: chiaveAuto('obd-manutenzione'), kmAuto: () => (stato.valori.A6 != null ? stato.valori.A6 : null), alCambio: aggiornaAvvisoManutenzione });
inizializzaRifornimenti({
  chiave: chiaveAuto('obd-rifornimenti'),
  kmAttuali: () => datiManutenzione().km,
  prezzo: () => imp.prezzo,
  alPrezzo: p => { imp.prezzo = p; salvaImp(); $('impPrezzo').value = String(p); registra('Prezzo carburante aggiornato dal pieno: ' + p + ' €'); },
  unita: () => (CARBURANTI[imp.carburante] || CARBURANTI.benzina).unita,
  viaggi: () => viaggiAuto(false),
  taratura: () => imp.taratura || 0,
  applicaTaratura: t => { imp.taratura = t; salvaImp(); $('impTaratura').value = String(t); },
  alKm: km => kmDaRifornimento(km),
  alCambio: () => { if (schedaAttiva === 'pieni') viaggiAuto(false).then(v => disegnaStatistiche({ viaggi: v, rifornimenti: datiRifornimenti(), manutenzione: datiManutenzione() })); }
});
preparaAuto();
inizializzaNavigatore({
  demo: () => !!(trasporto && trasporto.tipo === 'demo'),
  dati: () => ({ vel: stato.collegato ? stato.valori['0D'] : null, giri: stato.collegato ? stato.valori['0C'] : null, acqua: stato.collegato ? stato.valori['05'] : null,
    consumo: stato.collegato ? CALCOLATI.consumoIst.valore() : null, lh: stato.collegato ? litriOra() : null }),
  // Consumo per il costo del percorso: quello reale dei pieni, se c'è, altrimenti quello medio del viaggio.
  consumo: () => {
    const t = trattiConsumo().slice(-3);
    if (t.length) return t.reduce((a, x) => a + x.litri, 0) / t.reduce((a, x) => a + x.km, 0) * 100;
    const m = CALCOLATI.consumoMedio.valore();
    return m && viaggio && viaggio.km > 5 ? m : null;
  },
  prezzo: () => imp.prezzo,
  carburante: () => (stato.collegato && stato.valori['2F'] != null && imp.serbatoio ? stato.valori['2F'] / 100 * imp.serbatoio : null),
  unita: () => (CARBURANTI[imp.carburante] || CARBURANTI.benzina).unita,
  // La posizione della mappa serve anche ai viaggi, se il GPS dei viaggi non è già acceso.
  alPunto: p => {
    if (!stato.collegato || idGPS != null || (trasporto && trasporto.tipo === 'demo')) return;
    if (stato.gps && viaggio && p.acc < 50) { const d = distanzaKm(stato.gps, p); if (d > 0.005 && d < 1) viaggio.kmGPS += d; }
    stato.gps = p;
  },
  schermo: () => attivaSchermo(true),
  registra,
  strato: imp.strato, salvaStrato: v => { imp.strato = v; salvaImp(); },
  voce: imp.voceNav, salvaVoce: v => { imp.voceNav = v; salvaImp(); }
});
aggiornaAvvisoManutenzione();
aggiornaPulsanti();
if (!navigator.bluetooth) {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const av = $('avvisoBrowser');
  av.hidden = false;
  av.textContent = ios
    ? "Safari non può usare il Bluetooth. Installa dall'App Store l'app gratuita «Bluefy – Web BLE Browser» e apri questa pagina da lì. Puoi comunque provare con «Prova senza auto»."
    : navigator.serial ? 'Questo browser non ha il Bluetooth, ma puoi usare un adattatore USB oppure «Prova senza auto».'
      : 'Questo browser non supporta il Bluetooth. Usa Chrome o Edge (computer o Android), oppure Bluefy su iPhone. Puoi comunque provare con «Prova senza auto».';
} else if (!window.isSecureContext) {
  const av = $('avvisoBrowser');
  av.hidden = false;
  av.textContent = 'Il Bluetooth funziona solo se la pagina è aperta da un indirizzo https://.';
}

// Funzionamento offline e aggiornamenti.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const nuovo = reg.installing;
      nuovo && nuovo.addEventListener('statechange', () => {
        if (nuovo.state === 'installed' && navigator.serviceWorker.controller) $('avvisoAggiornamento').hidden = false;
      });
    });
  }).catch(e => registra('Funzionamento offline non disponibile: ' + testoErrore(e)));
}
// Controllo della versione online (senza cache): GitHub Pages fa tenere i file 10 minuti e Bluefy li riusa.
let versioneOnline = null;
async function controllaAggiornamento() {
  if (location.protocol !== 'https:' || !navigator.onLine) return;
  try {
    const t = await (await fetch('js/app.js?controllo=' + Date.now(), { cache: 'no-store' })).text();
    const m = t.match(/VERSIONE = '([0-9.]+)'/);
    if (m && m[1] !== VERSIONE) { versioneOnline = m[1]; $('avvisoAggiornamento').hidden = false; registra('Versione nuova online: ' + m[1]); }
  } catch (e) { /* offline */ }
}
$('btnAggiorna').addEventListener('click', () => {
  location.replace(location.pathname + '?v=' + (versioneOnline || Date.now()) + location.hash);
});
controllaAggiornamento();
document.addEventListener('visibilitychange', () => { if (!document.hidden) controllaAggiornamento(); });

// Per le prove automatiche.
window.__obd = { get trasporto() { return trasporto; }, stato, imp, storia, get viaggio() { return viaggio; }, CALCOLATI, litriOra, risultati: () => risultati, get prova() { return prova; } };
