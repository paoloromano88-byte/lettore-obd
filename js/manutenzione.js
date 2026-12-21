// Libretto di manutenzione: scadenze a data e/o a chilometri, storico degli interventi.
let CHIAVE = 'obd-manutenzione';
const $ = id => document.getElementById(id);
const formato = (v, d = 0) => v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const oggiISO = () => new Date().toISOString().slice(0, 10);
const dataIT = iso => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('it-IT') : '');

export const MODELLI = [
  { nome: 'Tagliando', mesi: 12, km: 15000 },
  { nome: 'Cambio olio e filtro', mesi: 12, km: 15000 },
  { nome: 'Revisione', mesi: 24, km: 0, nota: 'La prima revisione è 4 anni dopo l\'immatricolazione, poi ogni 2 anni.' },
  { nome: 'Bollo', mesi: 12, km: 0 },
  { nome: 'Assicurazione', mesi: 12, km: 0 },
  { nome: 'Cambio gomme invernali/estive', mesi: 6, km: 0, nota: 'In Italia le gomme invernali si montano dal 15 novembre e si tolgono entro il 15 aprile, dove previsto.' },
  { nome: 'Cinghia di distribuzione', mesi: 60, km: 120000 },
  { nome: 'Pastiglie dei freni', mesi: 0, km: 40000 },
  { nome: 'Filtro aria', mesi: 24, km: 30000 },
  { nome: 'Filtro abitacolo (antipolline)', mesi: 12, km: 15000 },
  { nome: 'Batteria', mesi: 60, km: 0 },
  { nome: 'Liquido freni', mesi: 24, km: 0 },
  { nome: 'Ricarica climatizzatore', mesi: 24, km: 0 }
];

let dati = { voci: [], km: null, kmData: null, kmFonte: '' };
let ambiente = { kmAuto: () => null, alCambio: () => {} };
let inModifica = null, inRegistrazione = null;

function carica() {
  try { const d = JSON.parse(localStorage.getItem(CHIAVE)); if (d && d.voci) return d; } catch (e) { /* dati rovinati */ }
  return { voci: [], km: null, kmData: null, kmFonte: '' };
}
function salva() {
  try { localStorage.setItem(CHIAVE, JSON.stringify(dati)); } catch (e) { /* spazio esaurito */ }
  ambiente.alCambio();
}
export const datiManutenzione = () => dati;
export function importaManutenzione(d) { if (d && d.voci) { dati = d; salva(); disegnaManutenzione(); } }

export function inizializzaManutenzione(opzioni) {
  ambiente = { ...ambiente, ...opzioni };
  if (opzioni.chiave) CHIAVE = opzioni.chiave;
  dati = carica();
  const sel = $('manModello');
  sel.innerHTML = MODELLI.map((m, i) => '<option value="' + i + '">' + m.nome + '</option>').join('') + '<option value="altro">Altro (scrivi tu)…</option>';
  $('btnManAggiungi').addEventListener('click', () => {
    const v = sel.value;
    const m = v === 'altro' ? { nome: '', mesi: 12, km: 0 } : MODELLI[Number(v)];
    const voce = { id: Date.now(), nome: m.nome, mesi: m.mesi, km: m.km, ultimaData: '', ultimiKm: null, scadenza: '', note: m.nota || '', storico: [] };
    dati.voci.push(voce);
    inModifica = voce.id;
    salva(); disegnaManutenzione();
  });
  $('btnManKm').addEventListener('click', () => {
    const v = Number($('manKm').value);
    if (!v || v < 0) { alert('Scrivi i km che segna il contachilometri.'); return; }
    impostaKm(v, 'inseriti a mano');
    disegnaManutenzione();
  });
  disegnaManutenzione();
}

function impostaKm(km, fonte) {
  dati.km = Math.round(km);
  dati.kmData = Date.now();
  dati.kmFonte = fonte;
  salva();
}
// Chilometri letti dall'auto (PID A6): hanno la precedenza su quelli inseriti a mano.
export function aggiornaKmDaAuto(km) {
  if (km == null || isNaN(km) || km <= 0) return;
  impostaKm(km, 'letti dal contachilometri dell\'auto');
}
// Km scritti a un pieno: aggiornano il contachilometri del libretto se sono di più.
export function kmDaRifornimento(km) {
  if (km == null || isNaN(km) || km <= 0) return;
  if (dati.km == null || km > dati.km) impostaKm(km, 'scritti a un rifornimento');
}
// Se l'auto non dà il contachilometri, a fine viaggio si aggiungono i km percorsi.
export function aggiungiKmViaggio(km) {
  if (dati.km == null || !km || km <= 0 || (dati.kmFonte || '').startsWith('letti')) return;
  dati.km = Math.round(dati.km + km);
  dati.kmData = Date.now();
  if (!dati.kmFonte.includes('viaggi')) dati.kmFonte += ' + km dei viaggi registrati';
  salva();
}

function aggiungiMesi(iso, mesi) {
  const d = new Date(iso + 'T12:00:00');
  d.setMonth(d.getMonth() + mesi);
  return d.toISOString().slice(0, 10);
}
// Stato di una voce: prossima scadenza a data e/o km, e quanto manca.
export function statoVoce(v) {
  const dataProssima = v.scadenza || (v.ultimaData && v.mesi ? aggiungiMesi(v.ultimaData, v.mesi) : '');
  const kmProssimi = v.ultimiKm != null && v.km ? v.ultimiKm + v.km : null;
  const giorni = dataProssima ? Math.round((new Date(dataProssima + 'T12:00:00') - new Date(oggiISO() + 'T12:00:00')) / 86400000) : null;
  const kmMancanti = kmProssimi != null && dati.km != null ? kmProssimi - dati.km : null;
  let livello = 'ok';
  if ((giorni != null && giorni < 0) || (kmMancanti != null && kmMancanti < 0)) livello = 'scaduto';
  else if ((giorni != null && giorni <= 30) || (kmMancanti != null && kmMancanti <= 1000)) livello = 'presto';
  if (giorni == null && kmProssimi == null) livello = 'incompleto';
  const parti = [];
  if (giorni != null) parti.push(giorni < 0 ? 'scaduto da ' + -giorni + ' giorni' : giorni === 0 ? 'scade oggi' : 'tra ' + giorni + ' giorni');
  if (kmMancanti != null) parti.push(kmMancanti < 0 ? 'superato di ' + formato(-kmMancanti) + ' km' : 'tra ' + formato(kmMancanti) + ' km');
  return { dataProssima, kmProssimi, giorni, kmMancanti, livello, testo: parti.join(' o ') };
}
export function scadenzeVicine() {
  return dati.voci.map(v => ({ voce: v, s: statoVoce(v) })).filter(x => x.s.livello === 'scaduto' || x.s.livello === 'presto')
    .sort((a, b) => (a.s.livello === 'scaduto' ? 0 : 1) - (b.s.livello === 'scaduto' ? 0 : 1));
}

const ETICHETTE = { scaduto: ['SCADUTO', 'var(--errore)'], presto: ['IN SCADENZA', 'var(--attenzione)'], ok: ['in regola', 'var(--ok)'], incompleto: ['da completare', 'var(--tenue)'] };

export function disegnaManutenzione() {
  const box = $('manKmInfo');
  if (!box) return;
  const kmAuto = ambiente.kmAuto();
  box.textContent = dati.km != null
    ? formato(dati.km) + ' km — ' + dati.kmFonte + (dati.kmData ? ', aggiornati il ' + new Date(dati.kmData).toLocaleDateString('it-IT') : '')
    : 'Non ancora noti: scrivili qui sotto' + (kmAuto == null ? '' : '');
  if (dati.km != null && !$('manKm').value) $('manKm').placeholder = String(dati.km);

  const el = $('manElenco');
  el.textContent = '';
  if (!dati.voci.length) { el.innerHTML = '<div class="vuoto">Nessuna voce. Aggiungi tagliando, revisione, bollo… qui sotto.</div>'; return; }
  const ordinate = dati.voci.slice().sort((a, b) => {
    const o = { scaduto: 0, presto: 1, incompleto: 2, ok: 3 };
    return o[statoVoce(a).livello] - o[statoVoce(b).livello];
  });
  for (const v of ordinate) el.append(inModifica === v.id ? moduloModifica(v) : scheda(v));
}

function scheda(v) {
  const s = statoVoce(v);
  const d = document.createElement('div'); d.className = 'codice';
  const [et, col] = ETICHETTE[s.livello];
  const t = document.createElement('span'); t.className = 'tipo'; t.textContent = et; t.style.color = col;
  const b = document.createElement('b'); b.style.fontFamily = 'inherit'; b.style.fontSize = '18px'; b.textContent = v.nome || 'Senza nome';
  const p = document.createElement('p');
  const prossima = [s.dataProssima ? dataIT(s.dataProssima) : '', s.kmProssimi != null ? formato(s.kmProssimi) + ' km' : ''].filter(Boolean).join(' o a ');
  const ultima = [v.ultimaData ? dataIT(v.ultimaData) : '', v.ultimiKm != null ? formato(v.ultimiKm) + ' km' : ''].filter(Boolean).join(' a ');
  p.innerHTML = '';
  const righe = [];
  if (prossima) righe.push('Prossima: ' + prossima + (s.testo ? ' (' + s.testo + ')' : ''));
  if (ultima) righe.push('Ultima: ' + ultima);
  const ogni = [v.mesi ? 'ogni ' + v.mesi + ' mesi' : '', v.km ? 'ogni ' + formato(v.km) + ' km' : ''].filter(Boolean).join(' o ');
  if (ogni && !v.scadenza) righe.push('Si ripete ' + ogni);
  if (s.livello === 'incompleto') righe.push('Indica quando è stata fatta l\'ultima volta o la scadenza.');
  if (v.note) righe.push(v.note);
  righe.forEach((r, i) => { if (i) p.append(document.createElement('br')); p.append(r); });
  d.append(t, b, p);
  if (inRegistrazione === v.id) d.append(moduloFatto(v));
  else {
    const pul = document.createElement('div'); pul.className = 'pulsanti'; pul.style.margin = '10px 0 0';
    const btn = (testo, f, cl) => { const x = document.createElement('button'); x.className = 'piccolo' + (cl ? ' ' + cl : ''); x.textContent = testo; x.addEventListener('click', f); pul.append(x); };
    btn('✓ Fatto', () => { inRegistrazione = v.id; disegnaManutenzione(); }, 'primario');
    btn('Modifica', () => { inModifica = v.id; disegnaManutenzione(); });
    if (v.storico.length) btn('Storico (' + v.storico.length + ')', () => { v._apri = !v._apri; disegnaManutenzione(); });
    d.append(pul);
  }
  if (v._apri && v.storico.length) {
    const tab = document.createElement('table'); tab.className = 'tabella'; tab.style.marginTop = '8px';
    v.storico.slice().reverse().forEach(h => {
      const tr = document.createElement('tr'); tr.innerHTML = '<td class="sx"></td><td></td>';
      tr.firstChild.textContent = dataIT(h.data) + (h.km != null ? ' — ' + formato(h.km) + ' km' : '') + (h.note ? ' — ' + h.note : '');
      tr.lastChild.textContent = h.costo ? formato(h.costo, 2) + ' €' : '';
      tab.append(tr);
    });
    d.append(tab);
  }
  return d;
}

function campo(etichetta, tipo, valore, attr = {}) {
  const l = document.createElement('label'); l.textContent = etichetta;
  const i = document.createElement('input'); i.type = tipo; i.value = valore == null ? '' : valore;
  Object.assign(i, attr);
  return [l, i];
}

function moduloFatto(v) {
  const f = document.createElement('div'); f.className = 'modulo'; f.style.marginTop = '10px';
  const [l1, data] = campo('Data', 'date', oggiISO());
  const [l2, km] = campo('Km', 'number', dati.km);
  const [l3, costo] = campo('Costo (€, facoltativo)', 'number', '', { step: '0.01', min: '0' });
  const [l4, note] = campo('Note (facoltative)', 'text', '', { maxLength: 120 });
  const pul = document.createElement('div'); pul.className = 'pulsanti'; pul.style.gridColumn = '1 / -1'; pul.style.margin = '0';
  const ok = document.createElement('button'); ok.className = 'primario piccolo'; ok.textContent = 'Registra';
  const no = document.createElement('button'); no.className = 'piccolo'; no.textContent = 'Annulla';
  ok.addEventListener('click', () => {
    const k = km.value === '' ? null : Math.round(Number(km.value));
    v.storico.push({ data: data.value || oggiISO(), km: k, costo: costo.value ? Number(costo.value) : null, note: note.value.trim() });
    v.ultimaData = data.value || oggiISO();
    if (k != null) { v.ultimiKm = k; if (dati.km == null || k > dati.km) impostaKm(k, 'inseriti a mano'); }
    if (v.scadenza && v.mesi) v.scadenza = aggiungiMesi(v.scadenza, v.mesi);
    inRegistrazione = null; salva(); disegnaManutenzione();
  });
  no.addEventListener('click', () => { inRegistrazione = null; disegnaManutenzione(); });
  pul.append(ok, no);
  f.append(l1, data, l2, km, l3, costo, l4, note, pul);
  return f;
}

function moduloModifica(v) {
  const d = document.createElement('div'); d.className = 'codice';
  const f = document.createElement('div'); f.className = 'modulo'; f.style.border = '0'; f.style.padding = '0';
  const [l1, nome] = campo('Nome', 'text', v.nome, { maxLength: 60 });
  const [l2, ultimaData] = campo('Ultima volta (data)', 'date', v.ultimaData);
  const [l3, ultimiKm] = campo('Ultima volta (km)', 'number', v.ultimiKm);
  const [l4, mesi] = campo('Si ripete ogni (mesi, 0 = no)', 'number', v.mesi, { min: '0', max: '240' });
  const [l5, km] = campo('Si ripete ogni (km, 0 = no)', 'number', v.km, { min: '0', step: '500' });
  const [l6, scadenza] = campo('Oppure scadenza precisa (data)', 'date', v.scadenza);
  const [l7, note] = campo('Note', 'text', v.note, { maxLength: 200 });
  [nome, note].forEach(x => { x.style.width = '100%'; });
  const pul = document.createElement('div'); pul.className = 'pulsanti'; pul.style.gridColumn = '1 / -1'; pul.style.margin = '0';
  const ok = document.createElement('button'); ok.className = 'primario piccolo'; ok.textContent = 'Salva';
  const no = document.createElement('button'); no.className = 'piccolo'; no.textContent = 'Annulla';
  const via = document.createElement('button'); via.className = 'pericolo piccolo'; via.textContent = 'Elimina';
  ok.addEventListener('click', () => {
    if (!nome.value.trim()) { alert('Scrivi un nome.'); return; }
    Object.assign(v, {
      nome: nome.value.trim(), ultimaData: ultimaData.value, ultimiKm: ultimiKm.value === '' ? null : Math.round(Number(ultimiKm.value)),
      mesi: Math.max(0, Number(mesi.value) || 0), km: Math.max(0, Number(km.value) || 0), scadenza: scadenza.value, note: note.value.trim()
    });
    inModifica = null; salva(); disegnaManutenzione();
  });
  no.addEventListener('click', () => {
    if (!v.nome) dati.voci = dati.voci.filter(x => x !== v);
    inModifica = null; salva(); disegnaManutenzione();
  });
  via.addEventListener('click', () => {
    if (!confirm('Eliminare «' + (v.nome || 'questa voce') + '» e il suo storico?')) return;
    dati.voci = dati.voci.filter(x => x !== v); inModifica = null; salva(); disegnaManutenzione();
  });
  pul.append(ok, no, via);
  f.append(l1, nome, l2, ultimaData, l3, ultimiKm, l4, mesi, l5, km, l6, scadenza, l7, note, pul);
  d.append(f);
  return d;
}
