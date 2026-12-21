// Registro dei rifornimenti: consumo reale tra due pieni e correzione della stima dell'app.
const $ = id => document.getElementById(id);
const formato = (v, d = 0) => v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const oggiISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const dataIT = t => new Date(t).toLocaleDateString('it-IT');

let lista = [];
let amb = {
  chiave: 'obd-rifornimenti', kmAttuali: () => null, prezzo: () => null, alPrezzo: () => {}, unita: () => 'L',
  viaggi: async () => [], taratura: () => 0, applicaTaratura: () => {}, alKm: () => {}, alCambio: () => {}
};

function carica() { try { const d = JSON.parse(localStorage.getItem(amb.chiave)); return Array.isArray(d) ? d : []; } catch (e) { return []; } }
function salva() { try { localStorage.setItem(amb.chiave, JSON.stringify(lista)); } catch (e) { /* spazio esaurito */ } amb.alCambio(); }
export const datiRifornimenti = () => lista;

export function inizializzaRifornimenti(opzioni) {
  amb = { ...amb, ...opzioni };
  lista = carica();
  const litri = $('rifLitri'), prezzo = $('rifPrezzo'), totale = $('rifTotale');
  $('rifUnita').textContent = amb.unita();
  let ultimoToccato = [];
  const tocca = id => { ultimoToccato = [id, ...ultimoToccato.filter(x => x !== id)].slice(0, 2); };
  // Due campi su tre bastano: il terzo si calcola da solo.
  const ricalcola = () => {
    const L = parseFloat(litri.value), P = parseFloat(prezzo.value), T = parseFloat(totale.value);
    const manca = ['rifLitri', 'rifPrezzo', 'rifTotale'].find(x => !ultimoToccato.includes(x));
    if (manca === 'rifTotale' && L > 0 && P > 0) totale.value = (L * P).toFixed(2);
    else if (manca === 'rifLitri' && T > 0 && P > 0) litri.value = (T / P).toFixed(2);
    else if (manca === 'rifPrezzo' && T > 0 && L > 0) prezzo.value = (T / L).toFixed(3);
  };
  [litri, prezzo, totale].forEach(el => el.addEventListener('input', () => { tocca(el.id); ricalcola(); }));
  $('btnRifSalva').addEventListener('click', () => {
    const L = parseFloat(litri.value), P = parseFloat(prezzo.value), T = parseFloat(totale.value), km = parseFloat($('rifKm').value);
    if (!(L > 0)) { alert('Scrivi quanti litri hai messo (oppure il totale e il prezzo).'); return; }
    const data = $('rifData').value || oggiISO();
    const t = data === oggiISO() ? Date.now() : new Date(data + 'T12:00:00').getTime();
    const r = { id: Date.now(), t, km: km > 0 ? Math.round(km) : null, litri: L, prezzo: P > 0 ? P : (T > 0 ? T / L : null),
      totale: T > 0 ? T : (P > 0 ? L * P : null), pieno: $('rifPieno').checked, note: $('rifNote').value.trim() };
    lista.push(r);
    salva();
    if (r.prezzo && Math.abs(r.prezzo - (amb.prezzo() || 0)) > 0.0005 && r.t > Date.now() - 7 * 86400000) amb.alPrezzo(Math.round(r.prezzo * 1000) / 1000);
    if (r.km) amb.alKm(r.km);
    ['rifLitri', 'rifTotale', 'rifNote', 'rifKm'].forEach(id => { $(id).value = ''; });
    ultimoToccato = [];
    disegnaRifornimenti();
  });
  preparaModulo();
}

function preparaModulo() {
  if (!$('rifData').value) $('rifData').value = oggiISO();
  const km = amb.kmAttuali();
  $('rifKm').placeholder = km != null ? 'circa ' + km : 'Km attuali';
  if (!$('rifPrezzo').value && amb.prezzo()) $('rifPrezzo').value = amb.prezzo();
}

// Tratti tra due pieni completi, in ordine di chilometri.
export function trattiConsumo(l = lista) {
  const conKm = l.filter(r => r.km != null).sort((a, b) => a.km - b.km || a.t - b.t);
  const tratti = [];
  let inizio = null, litri = 0, spesa = 0;
  for (const r of conKm) {
    if (inizio) { litri += r.litri; spesa += r.totale || 0; }
    if (r.pieno) {
      if (inizio && r.km > inizio.km) {
        const km = r.km - inizio.km;
        tratti.push({ da: inizio, a: r, km, litri, spesa, consumo: litri / km * 100, kmLitro: km / litri });
      }
      inizio = r; litri = 0; spesa = 0;
    }
  }
  return tratti;
}

// Confronto con la stima: litri «grezzi» dei viaggi registrati nello stesso periodo (senza correzione).
async function confrontoStima(tratti) {
  const viaggi = await amb.viaggi();
  const risultati = [];
  for (const tr of tratti.slice(-3)) {
    const dentro = viaggi.filter(v => v.inizio >= tr.da.t && v.inizio <= tr.a.t && v.litri > 0);
    const km = dentro.reduce((s, v) => s + v.km, 0);
    const grezzi = dentro.reduce((s, v) => s + v.litri / (1 + ((v.taratura != null ? v.taratura : amb.taratura()) || 0) / 100), 0);
    if (km >= Math.max(20, tr.km * 0.3) && grezzi > 0) risultati.push({ tratto: tr, km, stimaGrezza: grezzi / km * 100 });
  }
  if (!risultati.length) return null;
  const kmTot = risultati.reduce((s, r) => s + r.km, 0);
  const rapporto = risultati.reduce((s, r) => s + r.tratto.consumo / r.stimaGrezza * r.km, 0) / kmTot;
  const suggerita = Math.max(-50, Math.min(50, Math.round((rapporto - 1) * 100)));
  const stimaAttuale = risultati.reduce((s, r) => s + r.stimaGrezza * r.km, 0) / kmTot * (1 + amb.taratura() / 100);
  const reale = risultati.reduce((s, r) => s + r.tratto.consumo * r.km, 0) / kmTot;
  return { suggerita, stimaAttuale, reale, tratti: risultati.length };
}

export async function disegnaRifornimenti() {
  if (!$('rifElenco')) return;
  preparaModulo();
  const u = amb.unita();
  const tratti = trattiConsumo();
  const box = $('rifRiepilogo');
  box.textContent = '';
  const tab = document.createElement('table'); tab.className = 'tabella';
  const riga = (a, b) => { const tr = document.createElement('tr'); tr.innerHTML = '<td class="sx"></td><td></td>'; tr.firstChild.textContent = a; tr.lastChild.textContent = b; tab.append(tr); };
  if (tratti.length) {
    const km = tratti.reduce((s, x) => s + x.km, 0), litri = tratti.reduce((s, x) => s + x.litri, 0);
    const ultimo = tratti[tratti.length - 1];
    riga('Consumo reale medio', formato(litri / km * 100, 1) + ' ' + u + '/100 km — ' + formato(km / litri, 1) + ' km/' + u);
    riga('Ultimo pieno', formato(ultimo.consumo, 1) + ' ' + u + '/100 km su ' + formato(ultimo.km) + ' km');
    const spesa = tratti.reduce((s, x) => s + x.spesa, 0);
    if (spesa > 0) riga('Costo al km', formato(spesa / km, 3) + ' €/km');
  } else riga('Consumo reale', 'Servono due pieni completi con i km del contachilometri');
  const spesaTot = lista.reduce((s, r) => s + (r.totale || 0), 0);
  if (lista.length) riga('Rifornimenti registrati', lista.length + (spesaTot ? ' — ' + formato(spesaTot, 2) + ' € in tutto' : ''));
  box.append(tab);

  const c = tratti.length ? await confrontoStima(tratti) : null;
  if (c) {
    const d = document.createElement('div'); d.className = 'riquadro'; d.style.cssText = 'min-height:0;margin-top:10px';
    const differenza = Math.abs(c.suggerita - amb.taratura());
    const p = document.createElement('p'); p.style.margin = '0';
    p.textContent = 'La stima dell\'app negli stessi giorni era ' + formato(c.stimaAttuale, 1) + ' ' + u + '/100 km, quella reale ' + formato(c.reale, 1) + '. ' +
      (differenza >= 2 ? 'Correzione consigliata: ' + (c.suggerita > 0 ? '+' : '') + c.suggerita + ' % (ora è ' + amb.taratura() + ' %).' : 'La stima è già precisa.');
    d.append(p);
    if (differenza >= 2) {
      const b = document.createElement('button'); b.className = 'primario piccolo'; b.style.marginTop = '8px';
      b.textContent = 'Applica la correzione ' + (c.suggerita > 0 ? '+' : '') + c.suggerita + ' %';
      b.addEventListener('click', () => { amb.applicaTaratura(c.suggerita); disegnaRifornimenti(); });
      d.append(b);
    }
    box.append(d);
  } else if (tratti.length) {
    const n = document.createElement('p'); n.className = 'nota';
    n.textContent = 'Per correggere la stima dell\'app, tra due pieni registra con l\'adattatore collegato la maggior parte dei km.';
    box.append(n);
  }

  const el = $('rifElenco');
  el.textContent = '';
  if (!lista.length) { el.innerHTML = '<div class="vuoto">Nessun rifornimento. Al prossimo pieno scrivi qui litri, prezzo e km.</div>'; return; }
  const perFine = new Map(tratti.map(t => [t.a.id, t]));
  for (const r of lista.slice().sort((a, b) => b.t - a.t)) {
    const d = document.createElement('div'); d.className = 'viaggio-voce'; d.style.cursor = 'default';
    const t = perFine.get(r.id);
    d.innerHTML = '<div class="titolo"></div><div class="dettagli"></div>';
    d.firstChild.textContent = dataIT(r.t) + ' — ' + formato(r.litri, 2) + ' ' + u + (r.totale ? ' — ' + formato(r.totale, 2) + ' €' : '');
    d.lastChild.textContent = [r.km != null ? formato(r.km) + ' km' : 'km non scritti', r.prezzo ? formato(r.prezzo, 3) + ' €/' + u : '',
      r.pieno ? 'pieno' : 'parziale', t ? 'consumo ' + formato(t.consumo, 1) + ' ' + u + '/100 km' : '', r.note].filter(Boolean).join(' · ');
    const x = document.createElement('button'); x.className = 'piccolo'; x.textContent = 'Elimina'; x.style.cssText = 'float:right;margin-left:8px';
    x.addEventListener('click', () => { if (confirm('Eliminare questo rifornimento?')) { lista = lista.filter(y => y !== r); salva(); disegnaRifornimenti(); } });
    d.prepend(x);
    el.append(d);
  }
}
