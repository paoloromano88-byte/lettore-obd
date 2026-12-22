// Statistiche del mese e dell'anno: km, carburante, spese, CO2, dai viaggi, dai pieni e dalla manutenzione.
import { graficoBarre, coloreTema } from './grafico.js?v=3.4.2';

const $ = id => document.getElementById(id);
const formato = (v, d = 0) => v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const chiaveMese = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const CO2 = { benzina: 2392, diesel: 2640, gpl: 1665, metano: 2750, etanolo: 1610 };

export function calcolaStatistiche({ viaggi, rifornimenti, manutenzione }) {
  const mesi = {};
  const m = k => mesi[k] || (mesi[k] = { km: 0, viaggi: 0, ore: 0, litriStimati: 0, costoStimato: 0, co2: 0, litriPieni: 0, spesaPieni: 0, manutenzione: 0, punteggi: [] });
  for (const v of viaggi) {
    const x = m(chiaveMese(v.inizio));
    x.km += v.km; x.viaggi++; x.ore += (v.fine - v.inizio) / 3600000;
    if (v.litri > 0) { x.litriStimati += v.litri; x.costoStimato += v.litri * (v.prezzo || 0); x.co2 += v.litri * (CO2[v.carburante] || CO2.benzina) / 1000; }
    if (v.punteggio != null) x.punteggi.push(v.punteggio);
  }
  for (const r of rifornimenti) { const x = m(chiaveMese(r.t)); x.litriPieni += r.litri; x.spesaPieni += r.totale || 0; }
  for (const voce of (manutenzione && manutenzione.voci) || []) {
    for (const h of voce.storico || []) if (h.costo) m(chiaveMese(new Date(h.data + 'T12:00:00').getTime())).manutenzione += h.costo;
  }
  const conPieni = rifornimenti.length > 0;
  for (const x of Object.values(mesi)) {
    x.carburante = conPieni ? x.spesaPieni : x.costoStimato;
    x.totale = x.carburante + x.manutenzione;
    x.punteggio = x.punteggi.length ? Math.round(x.punteggi.reduce((s, p) => s + p, 0) / x.punteggi.length) : null;
  }
  return { mesi, conPieni };
}

function somma(lista) {
  const s = { km: 0, viaggi: 0, ore: 0, litriStimati: 0, co2: 0, litriPieni: 0, carburante: 0, manutenzione: 0, totale: 0, punteggi: [] };
  for (const x of lista) { for (const k of Object.keys(s)) if (k !== 'punteggi') s[k] += x[k] || 0; s.punteggi.push(...x.punteggi); }
  s.punteggio = s.punteggi.length ? Math.round(s.punteggi.reduce((a, b) => a + b, 0) / s.punteggi.length) : null;
  return s;
}

export function disegnaStatistiche(dati) {
  const box = $('statistiche');
  if (!box) return;
  const { mesi, conPieni } = calcolaStatistiche(dati);
  box.textContent = '';
  if (!Object.keys(mesi).length) { box.innerHTML = '<div class="vuoto">Ancora nessun dato: le statistiche si riempiono con i viaggi registrati, i pieni e gli interventi di manutenzione.</div>'; return; }
  const ora = new Date();
  const questoMese = chiaveMese(ora);
  const anno = String(ora.getFullYear());
  const tabella = (titolo, s) => {
    const h = document.createElement('h3'); h.textContent = titolo; h.style.cssText = 'font-size:15px;margin:12px 0 4px';
    const tab = document.createElement('table'); tab.className = 'tabella';
    const righe = [
      ['Km percorsi (registrati)', formato(s.km, 0) + ' km in ' + s.viaggi + ' viaggi'],
      ['Tempo alla guida', formato(s.ore, 1) + ' h'],
      [conPieni ? 'Carburante (dai pieni)' : 'Carburante (stima dai viaggi)', formato(conPieni ? s.litriPieni : s.litriStimati, 1) + ' L — ' + formato(s.carburante, 2) + ' €'],
      ['Manutenzione', formato(s.manutenzione, 2) + ' €'],
      ['Spesa totale', formato(s.totale, 2) + ' €'],
      ['CO₂ emessa (stima)', formato(s.co2, 1) + ' kg'],
      ['Punteggio di guida medio', s.punteggio != null ? s.punteggio + '/100' : '–']
    ];
    for (const [a, b] of righe) { const tr = document.createElement('tr'); tr.innerHTML = '<td class="sx"></td><td></td>'; tr.firstChild.textContent = a; tr.lastChild.textContent = b; tab.append(tr); }
    box.append(h, tab);
  };
  tabella('Questo mese', somma(mesi[questoMese] ? [mesi[questoMese]] : []));
  tabella('Anno ' + anno, somma(Object.entries(mesi).filter(([k]) => k.startsWith(anno)).map(([, x]) => x)));

  // Ultimi 12 mesi.
  const chiavi = [], etichette = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(ora.getFullYear(), ora.getMonth() - i, 1);
    chiavi.push(chiaveMese(d)); etichette.push(MESI[d.getMonth()]);
  }
  const h = document.createElement('h3'); h.textContent = 'Ultimi 12 mesi'; h.style.cssText = 'font-size:15px;margin:16px 0 4px';
  const c1 = document.createElement('canvas'); c1.style.cssText = 'width:100%;height:150px;display:block';
  const c2 = document.createElement('canvas'); c2.style.cssText = 'width:100%;height:150px;display:block;margin-top:8px';
  box.append(h, c1, c2);
  requestAnimationFrame(() => {
    graficoBarre(c1, etichette, [{ nome: 'km', valori: chiavi.map(k => (mesi[k] ? mesi[k].km : 0)), colore: coloreTema('--accento') }]);
    graficoBarre(c2, etichette, [
      { nome: 'Carburante €', valori: chiavi.map(k => (mesi[k] ? mesi[k].carburante : 0)), colore: coloreTema('--attenzione') },
      { nome: 'Manutenzione €', valori: chiavi.map(k => (mesi[k] ? mesi[k].manutenzione : 0)), colore: coloreTema('--errore') }
    ]);
  });
  const tab = document.createElement('table'); tab.className = 'tabella'; tab.style.marginTop = '10px';
  tab.innerHTML = '<tr><td class="sx"><b>Mese</b></td><td><b>km</b></td><td><b>Spesa</b></td></tr>';
  chiavi.slice().reverse().filter(k => mesi[k]).forEach(k => {
    const x = mesi[k], [a, mm] = k.split('-');
    const tr = document.createElement('tr'); tr.innerHTML = '<td class="sx"></td><td></td><td></td>';
    tr.children[0].textContent = MESI[Number(mm) - 1] + ' ' + a;
    tr.children[1].textContent = formato(x.km, 0);
    tr.children[2].textContent = formato(x.totale, 2) + ' €';
    tab.append(tr);
  });
  box.append(tab);
}
