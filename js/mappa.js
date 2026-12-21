// Mappa del percorso di un viaggio (Leaflet + OpenStreetMap), colorata per velocità, consumo o giri.

let caricamento = null;
export function caricaLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (caricamento) return caricamento;
  caricamento = new Promise((ok, ko) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'lib/leaflet/leaflet.css';
    document.head.append(css);
    const s = document.createElement('script');
    s.src = 'lib/leaflet/leaflet.js';
    s.onload = () => ok(window.L);
    s.onerror = () => { caricamento = null; ko(new Error('Libreria della mappa non caricata')); };
    document.head.append(s);
  });
  return caricamento;
}

const formato = (v, d = 0) => v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });

export const SCALE = {
  velocita: { nome: 'Velocità', valore: c => (c['0D'] != null ? c['0D'] : c.vgps), soglie: [50, 90, 130], unita: 'km/h' },
  consumo: { nome: 'Consumo', valore: c => (c.lh != null && c['0D'] >= 5 ? c.lh / c['0D'] * 100 : null), soglie: [5, 8, 12], unita: 'L/100 km' },
  giri: { nome: 'Giri motore', valore: c => c['0C'], soglie: [2000, 3000, 4500], unita: 'giri/min' }
};
const COLORI = ['#2fbf63', '#e3c21b', '#f08a24', '#e53935'];
const GRIGIO = '#8b95a3';
function colore(scala, v) {
  if (v == null || isNaN(v)) return GRIGIO;
  const s = SCALE[scala].soglie;
  return COLORI[v < s[0] ? 0 : v < s[1] ? 1 : v < s[2] ? 2 : 3];
}

export function legenda(scala) {
  const s = SCALE[scala].soglie, u = SCALE[scala].unita;
  const voci = [['< ' + formato(s[0]), COLORI[0]], [formato(s[0]) + '–' + formato(s[1]), COLORI[1]],
    [formato(s[1]) + '–' + formato(s[2]), COLORI[2]], ['> ' + formato(s[2]), COLORI[3]]];
  return voci.map(([t, c]) => '<span style="display:inline-flex;align-items:center;gap:4px;margin-right:10px">' +
    '<span style="width:14px;height:5px;border-radius:3px;background:' + c + '"></span>' + t + '</span>').join('') +
    '<span style="opacity:.7">' + u + '</span>';
}

function popup(c, inizio) {
  const righe = ['<b>' + new Date(c.t).toLocaleTimeString('it-IT') + '</b> (dopo ' + Math.round((c.t - inizio) / 60000) + ' min)'];
  const v = c['0D'] != null ? c['0D'] : c.vgps;
  if (v != null) righe.push('Velocità: ' + formato(v) + ' km/h');
  if (c['0C'] != null) righe.push('Giri: ' + formato(c['0C']) + ' giri/min');
  const cons = SCALE.consumo.valore(c);
  if (cons != null) righe.push('Consumo: ' + formato(cons, 1) + ' L/100 km');
  else if (c.lh != null) righe.push('Consumo: ' + formato(c.lh, 1) + ' L/h');
  if (c['05'] != null) righe.push('Acqua: ' + formato(c['05']) + ' °C');
  if (c['04'] != null) righe.push('Carico: ' + formato(c['04']) + ' %');
  return righe.join('<br>');
}

// Disegna (o ridisegna) la mappa del viaggio dentro «contenitore». Restituisce un oggetto per cambiare colore.
export async function mostraMappa(contenitore, viaggio, scala = 'velocita') {
  const L = await caricaLeaflet();
  const punti = viaggio.campioni.filter(c => c.lat != null && c.lon != null);
  if (punti.length < 2) return null;
  const mappa = L.map(contenitore, { zoomControl: true, attributionControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(mappa);
  const livello = L.layerGroup().addTo(mappa);

  function disegna(scalaScelta) {
    livello.clearLayers();
    // Tratti consecutivi dello stesso colore uniti in un'unica linea.
    let tratto = [[punti[0].lat, punti[0].lon]], coloreTratto = colore(scalaScelta, SCALE[scalaScelta].valore(punti[0]));
    const chiudi = () => { if (tratto.length > 1) L.polyline(tratto, { color: coloreTratto, weight: 6, opacity: 0.9 }).addTo(livello); };
    for (let i = 1; i < punti.length; i++) {
      const c = colore(scalaScelta, SCALE[scalaScelta].valore(punti[i]));
      const p = [punti[i].lat, punti[i].lon];
      if (c !== coloreTratto) { tratto.push(p); chiudi(); tratto = [tratto[tratto.length - 1]]; coloreTratto = c; }
      else tratto.push(p);
    }
    chiudi();
    const primo = punti[0], ultimo = punti[punti.length - 1];
    L.circleMarker([primo.lat, primo.lon], { radius: 8, color: '#fff', weight: 2, fillColor: '#2fbf63', fillOpacity: 1 })
      .bindPopup('<b>Partenza</b><br>' + popup(primo, viaggio.inizio)).addTo(livello);
    L.circleMarker([ultimo.lat, ultimo.lon], { radius: 8, color: '#fff', weight: 2, fillColor: '#e53935', fillOpacity: 1 })
      .bindPopup('<b>Arrivo</b><br>' + popup(ultimo, viaggio.inizio)).addTo(livello);
  }
  disegna(scala);
  mappa.fitBounds(L.latLngBounds(punti.map(p => [p.lat, p.lon])), { padding: [20, 20] });

  // Tocco sulla mappa: dati del punto del percorso più vicino.
  mappa.on('click', e => {
    let migliore = null, distanza = Infinity;
    for (const p of punti) {
      const d = mappa.latLngToLayerPoint([p.lat, p.lon]).distanceTo(mappa.latLngToLayerPoint(e.latlng));
      if (d < distanza) { distanza = d; migliore = p; }
    }
    if (migliore && distanza < 40) L.popup().setLatLng([migliore.lat, migliore.lon]).setContent(popup(migliore, viaggio.inizio)).openOn(mappa);
  });
  return { cambiaScala: disegna, mappa };
}

// Mappa piccola con un solo punto (dove hai parcheggiato).
export async function mappaPunto(contenitore, lat, lon, testo) {
  const L = await caricaLeaflet();
  if (contenitore._mappa) { contenitore._mappa.remove(); contenitore._mappa = null; }
  const mappa = L.map(contenitore, { attributionControl: true, zoomControl: true }).setView([lat, lon], 17);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mappa);
  L.circleMarker([lat, lon], { radius: 9, color: '#fff', weight: 3, fillColor: '#3fa7ff', fillOpacity: 1 }).addTo(mappa).bindPopup(testo).openPopup();
  contenitore._mappa = mappa;
  return mappa;
}
