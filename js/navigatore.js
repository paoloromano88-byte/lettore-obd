// Mappa dal vivo e navigatore: posizione con direzione, strada fatta, viste Strade / Satellite / Notte,
// ricerca della destinazione, percorso con indicazioni a voce e ricalcolo, distributori, officine e parcheggi vicini.
import { caricaLeaflet } from './mappa.js?v=3.4.0';

const $ = id => document.getElementById(id);
const fmt = (v, d = 0) => v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const SERVIZI = {
  cerca: 'https://nominatim.openstreetmap.org/search',
  percorso: 'https://router.project-osrm.org/route/v1/driving/',
  vicino: 'https://overpass-api.de/api/interpreter'
};
const STRATI = {
  strade: { nome: 'Strade', icona: '🗺️', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', att: '© OpenStreetMap', max: 19 },
  satellite: { nome: 'Satellite', icona: '🛰️', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    att: 'Immagini © Esri, Maxar, Earthstar Geographics', max: 19, nativo: 18,
    etichette: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}' },
  notte: { nome: 'Notte', icona: '🌙', url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', att: '© OpenStreetMap © CARTO', max: 20, sub: 'abcd' }
};
const ORDINE_STRATI = ['strade', 'satellite', 'notte'];
const VICINI = {
  fuel: { nome: 'Distributori', icona: '⛽', filtro: '["amenity"="fuel"]' },
  car_repair: { nome: 'Officine', icona: '🔧', filtro: '["shop"="car_repair"]' },
  parking: { nome: 'Parcheggi', icona: '🅿️', filtro: '["amenity"="parking"]["access"!="private"]' }
};

let amb = {
  demo: () => false, dati: () => ({}), consumo: () => null, prezzo: () => null, carburante: () => null, unita: () => 'L',
  alPunto: () => {}, schermo: () => {}, registra: () => {}, strato: 'strade', salvaStrato: () => {}
};
let L = null, mappa = null, livello = null, livelloEtichette = null, nomeStrato = 'strade';
let marcatore = null, cerchio = null, traccia = null, lineaPercorso = null, segnoDest = null, gruppoVicini = null;
let pos = null, ultimaPerRotta = null, rotta = 0, segui = true, idWatch = null, aperta = false, ultimoDemo = 0;
let nav = null, anteprima = null, voce = true, ultimoAggiornamento = 0, inCalcolo = false;
const puntiTraccia = [];

/* ---------- geometria ---------- */
const RAGGIO = 6371000, RAD = Math.PI / 180;
export function distM(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * RAGGIO * Math.asin(Math.sqrt(x));
}
function direzione(a, b) {
  const y = Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
// Distanza in metri dal punto p al segmento a-b ([lat, lon]) e posizione t (0..1) sul segmento.
function proietta(p, a, b) {
  const kx = Math.cos(p.lat * RAD) * RAGGIO * RAD, ky = RAGGIO * RAD;
  const ax = (a[1] - p.lon) * kx, ay = (a[0] - p.lat) * ky, bx = (b[1] - p.lon) * kx, by = (b[0] - p.lat) * ky;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return { d: Math.hypot(ax + t * dx, ay + t * dy), t };
}

/* ---------- testi delle manovre ---------- */
const MOD = {
  uturn: ['fai inversione', '↶'], 'sharp right': ['gira tutto a destra', '↘'], right: ['gira a destra', '→'],
  'slight right': ['tieni la destra', '↗'], straight: ['prosegui dritto', '↑'], 'slight left': ['tieni la sinistra', '↖'],
  left: ['gira a sinistra', '←'], 'sharp left': ['gira tutto a sinistra', '↙']
};
const ORDINALI = ['', 'prima', 'seconda', 'terza', 'quarta', 'quinta', 'sesta', 'settima', 'ottava'];
export function testoManovra(passo) {
  const m = passo.maneuver || {};
  const strada = passo.name || passo.ref || '';
  const [azione, freccia] = MOD[m.modifier] || ['prosegui', '↑'];
  const verso = passo.destinations ? ' verso ' + passo.destinations.split(',')[0] : '';
  const su = strada ? ' in ' + strada : '';
  switch (m.type) {
    case 'depart': return { testo: 'Parti' + (strada ? ' su ' + strada : ''), icona: '↑' };
    case 'arrive': { const lato = m.modifier === 'right' ? ', sulla destra' : m.modifier === 'left' ? ', sulla sinistra' : ''; return { testo: 'Destinazione' + lato, icona: '🏁', lato }; }
    case 'roundabout': case 'rotary': case 'roundabout turn':
      return { testo: 'Alla rotonda prendi la ' + (ORDINALI[m.exit] || (m.exit ? m.exit + 'ª' : '')) + ' uscita' + (strada ? ' verso ' + strada : verso), icona: '⟳' };
    case 'exit roundabout': case 'exit rotary': return { testo: 'Esci dalla rotonda' + su, icona: freccia };
    case 'on ramp': return { testo: 'Prendi lo svincolo' + (m.modifier && m.modifier.includes('left') ? ' a sinistra' : m.modifier && m.modifier.includes('right') ? ' a destra' : '') + (strada ? ' per ' + strada : verso), icona: freccia };
    case 'off ramp': return { testo: 'Prendi l\'uscita' + (verso || (strada ? ' per ' + strada : '')), icona: freccia };
    case 'fork': return { testo: 'Al bivio ' + (m.modifier && m.modifier.includes('left') ? 'tieni la sinistra' : 'tieni la destra') + (strada ? ' per ' + strada : verso), icona: freccia };
    case 'merge': return { testo: 'Immettiti' + (strada ? ' su ' + strada : ''), icona: freccia };
    case 'end of road': return { testo: 'In fondo alla strada ' + azione + su, icona: freccia };
    case 'new name': case 'continue': case 'notification':
      return m.modifier && m.modifier !== 'straight' ? { testo: azione[0].toUpperCase() + azione.slice(1) + su, icona: freccia } : { testo: 'Prosegui' + (strada ? ' su ' + strada : ''), icona: '↑' };
    default: return { testo: azione[0].toUpperCase() + azione.slice(1) + su, icona: freccia };
  }
}
const scriviDistanza = m => (m < 1000 ? fmt(Math.max(10, Math.round(m / 10) * 10)) + ' m' : fmt(m / 1000, m < 10000 ? 1 : 0) + ' km');
const diciDistanza = m => (m < 1000 ? Math.max(50, Math.round(m / 50) * 50) + ' metri' : m < 1500 ? 'un chilometro' : fmt(Math.round(m / 500) / 2, 1).replace(',0', '') + ' chilometri');
const minuscola = s => s[0].toLowerCase() + s.slice(1);

function parla(testo, urgente) {
  amb.registra('Navigatore: ' + testo);
  if (!voce || !window.speechSynthesis) return;
  try {
    if (urgente) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(testo); u.lang = 'it-IT'; u.rate = 1.02;
    speechSynthesis.speak(u);
  } catch (e) { /* voce non disponibile */ }
}

/* ---------- avvio ---------- */
export function inizializzaNavigatore(opzioni) {
  amb = { ...amb, ...opzioni };
  nomeStrato = STRATI[amb.strato] ? amb.strato : 'strade';
  voce = amb.voce !== false;
  $('btnNavCerca').addEventListener('click', cerca);
  $('navCerca').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); cerca(); } });
  $('btnStrato').addEventListener('click', () => cambiaStrato(ORDINE_STRATI[(ORDINE_STRATI.indexOf(nomeStrato) + 1) % ORDINE_STRATI.length]));
  $('btnSegui').addEventListener('click', () => { segui = true; centra(); aggiornaBottoni(); });
  $('btnGuida').addEventListener('click', () => modalitaGuida(!$('contenitoreMappa').classList.contains('guida')));
  $('btnNavFerma').addEventListener('click', fermaNavigazione);
  $('btnNavAvvia').addEventListener('click', avviaNavigazione);
  $('btnNavVoce').addEventListener('click', () => { voce = !voce; amb.salvaVoce && amb.salvaVoce(voce); if (!voce && window.speechSynthesis) speechSynthesis.cancel(); else parla('Indicazioni a voce attive'); aggiornaBottoni(); });
  document.querySelectorAll('[data-vicino]').forEach(b => b.addEventListener('click', () => cercaVicino(b.dataset.vicino)));
  disegnaRecenti();
  aggiornaBottoni();
}

export async function apriMappa() {
  aperta = true;
  avviaPosizione();
  if (!mappa) {
    try { await creaMappa(); } catch (e) { $('mappaViva').textContent = 'Mappa non disponibile: ' + (e.message || e); return; }
  }
  setTimeout(() => { mappa.invalidateSize(); if (pos && segui) centra(); }, 50);
}
export function chiudiMappa() {
  aperta = false;
  if (!nav) fermaPosizione();
}
export const navigazioneAttiva = () => !!nav;

async function creaMappa() {
  L = await caricaLeaflet();
  mappa = L.map('mappaViva', { zoomControl: false, attributionControl: true }).setView([41.9, 12.5], 6);
  L.control.zoom({ position: 'bottomright' }).addTo(mappa);
  cambiaStrato(nomeStrato);
  traccia = L.polyline([], { color: '#3fa7ff', weight: 4, opacity: 0.6 }).addTo(mappa);
  gruppoVicini = L.layerGroup().addTo(mappa);
  mappa.on('dragstart', () => { segui = false; aggiornaBottoni(); });
  // Tieni premuto (o clic destro) per scegliere la destinazione.
  mappa.on('contextmenu', e => proponiDestinazione({ lat: e.latlng.lat, lon: e.latlng.lng, nome: 'Punto scelto sulla mappa' }));
  if (pos) mostraPosizione();
}

function cambiaStrato(nome) {
  nomeStrato = nome;
  amb.salvaStrato(nome);
  aggiornaBottoni();
  if (!mappa) return;
  const s = STRATI[nome];
  if (livello) mappa.removeLayer(livello);
  if (livelloEtichette) { mappa.removeLayer(livelloEtichette); livelloEtichette = null; }
  livello = L.tileLayer(s.url, { maxZoom: s.max, maxNativeZoom: s.nativo || s.max, attribution: s.att, subdomains: s.sub || 'abc', detectRetina: false }).addTo(mappa);
  livello.bringToBack();
  if (s.etichette) livelloEtichette = L.tileLayer(s.etichette, { maxZoom: s.max, maxNativeZoom: s.nativo || s.max }).addTo(mappa);
  $('contenitoreMappa').classList.toggle('scura', nome !== 'strade');
}

function aggiornaBottoni() {
  const s = STRATI[nomeStrato];
  $('btnStrato').textContent = s.icona;
  $('btnStrato').title = 'Vista: ' + s.nome + ' (tocca per cambiare)';
  $('btnSegui').classList.toggle('attivo', segui);
  $('btnNavVoce').textContent = voce ? '🔊 Voce' : '🔇 Voce';
}

/* ---------- posizione ---------- */
function avviaPosizione() {
  if (idWatch != null || !navigator.geolocation) return;
  idWatch = navigator.geolocation.watchPosition(p => {
    if (amb.demo()) return;  // in «Prova senza auto» la posizione è simulata dall'app
    const c = p.coords;
    puntoGPS({ lat: c.latitude, lon: c.longitude, v: c.speed != null && c.speed >= 0 ? c.speed * 3.6 : null, acc: c.accuracy, dir: c.heading, t: Date.now() });
  }, e => {
    amb.registra('Mappa: posizione non disponibile: ' + (e.message || e.code));
    if (aperta && !pos) $('navStato').textContent = 'Posizione non disponibile: consenti a Bluefy di usare la posizione (Impostazioni dell\'iPhone → Privacy → Localizzazione).';
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
}
function fermaPosizione() {
  if (idWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(idWatch);
  idWatch = null;
}

// Nuova posizione (dal GPS del telefono o simulata in prova).
export function puntoGPS(p, daDemo) {
  if (daDemo) { if (!aperta && !nav) return; ultimoDemo = Date.now(); }
  if (p.acc != null && p.acc > 150) return;
  const prec = pos;
  pos = p;
  if (p.dir != null && !isNaN(p.dir) && (p.v == null || p.v > 3)) rotta = p.dir;
  else if (ultimaPerRotta && distM(ultimaPerRotta, p) > 6) rotta = direzione(ultimaPerRotta, p);
  if (!ultimaPerRotta || distM(ultimaPerRotta, p) > 6) ultimaPerRotta = p;
  if (!daDemo) amb.alPunto({ lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6, v: p.v, acc: p.acc, t: p.t });
  if (!prec || distM(prec, p) > 3) { puntiTraccia.push([p.lat, p.lon]); if (puntiTraccia.length > 8000) puntiTraccia.shift(); }
  $('navStato').textContent = '';
  if (mappa) mostraPosizione();
  if (nav) seguiPercorso();
  else if (anteprima && anteprima.inAttesa) { anteprima.inAttesa = false; proponiDestinazione(anteprima.dest); }
}

function mostraPosizione() {
  const ll = [pos.lat, pos.lon];
  if (!marcatore) {
    const icona = L.divIcon({ className: 'pos-icona', html: '<div class="freccia-pos"></div>', iconSize: [34, 34], iconAnchor: [17, 17] });
    cerchio = L.circle(ll, { radius: pos.acc || 20, color: '#3fa7ff', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(mappa);
    marcatore = L.marker(ll, { icon: icona, interactive: false, zIndexOffset: 1000 }).addTo(mappa);
    segui = true;
    mappa.setView(ll, 16);
  } else {
    marcatore.setLatLng(ll);
    cerchio.setLatLng(ll).setRadius(pos.acc || 20);
  }
  const el = marcatore.getElement() && marcatore.getElement().querySelector('.freccia-pos');
  if (el) el.style.transform = 'rotate(' + Math.round(rotta) + 'deg)';
  traccia.setLatLngs(puntiTraccia);
  if (segui) centra();
}
function centra() {
  if (!mappa || !pos) return;
  const v = velocita() || 0;
  const zoom = nav ? (v > 90 ? 15 : v > 50 ? 16 : 17) : mappa.getZoom() < 13 ? 16 : mappa.getZoom();
  mappa.setView([pos.lat, pos.lon], zoom, { animate: true });
}
const velocita = () => { const d = amb.dati(); return d.vel != null ? d.vel : pos && pos.v != null ? pos.v : null; };

/* ---------- ricerca ---------- */
async function cerca() {
  const q = $('navCerca').value.trim();
  const box = $('navRisultati');
  if (!q) return;
  box.innerHTML = '<div class="vuoto">Cerco…</div>';
  const par = new URLSearchParams({ format: 'jsonv2', q, limit: '6', addressdetails: '0', 'accept-language': 'it' });
  if (pos) par.set('viewbox', [pos.lon - 1, pos.lat + 0.7, pos.lon + 1, pos.lat - 0.7].join(','));
  try {
    const r = await fetch(SERVIZI.cerca + '?' + par, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('servizio di ricerca non disponibile (' + r.status + ')');
    const lista = await r.json();
    box.textContent = '';
    if (!lista.length) { box.innerHTML = '<div class="vuoto">Nessun risultato. Prova ad aggiungere la città (es. «via Roma 10, Bari»).</div>'; return; }
    for (const x of lista) {
      const d = document.createElement('div'); d.className = 'viaggio-voce';
      const parti = x.display_name.split(', ');
      const dest = { lat: Number(x.lat), lon: Number(x.lon), nome: parti.slice(0, 3).join(', ') };
      d.innerHTML = '<div class="titolo"></div><div class="dettagli"></div>';
      d.firstChild.textContent = parti.slice(0, 2).join(', ');
      d.lastChild.textContent = parti.slice(2, 6).join(', ') + (pos ? ' · ' + scriviDistanza(distM(pos, dest)) + ' in linea d\'aria' : '');
      d.addEventListener('click', () => { box.textContent = ''; $('navCerca').blur(); proponiDestinazione(dest); });
      box.append(d);
    }
  } catch (e) {
    box.innerHTML = '<div class="vuoto">Ricerca non riuscita: ' + esc(e.message || e) + '. Serve la connessione a internet.</div>';
  }
}

const CHIAVE_RECENTI = 'obd-destinazioni';
function recenti() { try { return JSON.parse(localStorage.getItem(CHIAVE_RECENTI)) || []; } catch (e) { return []; } }
function ricorda(dest) {
  const l = recenti().filter(x => distM(x, dest) > 50);
  l.unshift({ lat: dest.lat, lon: dest.lon, nome: dest.nome });
  try { localStorage.setItem(CHIAVE_RECENTI, JSON.stringify(l.slice(0, 8))); } catch (e) { /* niente */ }
  disegnaRecenti();
}
function disegnaRecenti() {
  const box = $('navRecenti');
  box.textContent = '';
  for (const d of recenti()) {
    const b = document.createElement('button'); b.className = 'piccolo'; b.textContent = '🕘 ' + d.nome.split(',')[0];
    b.title = d.nome;
    b.addEventListener('click', () => proponiDestinazione(d));
    box.append(b);
  }
}

/* ---------- percorso ---------- */
async function calcolaPercorso(da, dest) {
  const url = SERVIZI.percorso + da.lon.toFixed(6) + ',' + da.lat.toFixed(6) + ';' + dest.lon.toFixed(6) + ',' + dest.lat.toFixed(6) +
    '?overview=full&geometries=geojson&steps=true&alternatives=false';
  const r = await fetch(url);
  if (!r.ok) throw new Error('servizio dei percorsi non disponibile (' + r.status + ')');
  const j = await r.json();
  if (j.code !== 'Ok' || !j.routes || !j.routes.length) throw new Error('nessun percorso in auto fino a lì');
  const route = j.routes[0];
  const coord = route.geometry.coordinates.map(c => [c[1], c[0]]);
  const cum = [0];
  for (let i = 1; i < coord.length; i++) cum.push(cum[i - 1] + distM({ lat: coord[i - 1][0], lon: coord[i - 1][1] }, { lat: coord[i][0], lon: coord[i][1] }));
  const passi = [];
  let da2 = 0;
  for (const s of route.legs[0].steps) {
    const loc = { lat: s.maneuver.location[1], lon: s.maneuver.location[0] };
    let migliore = da2, dmin = Infinity;
    for (let i = da2; i < coord.length; i++) {
      const d = distM(loc, { lat: coord[i][0], lon: coord[i][1] });
      if (d < dmin) { dmin = d; migliore = i; }
      if (d > dmin + 500 && dmin < 30) break;
    }
    da2 = migliore;
    passi.push({ ...testoManovra(s), lat: loc.lat, lon: loc.lon, s: cum[migliore], tipo: s.maneuver.type, annunci: new Set() });
  }
  return { dest, coord, cum, totale: cum[cum.length - 1], durata: route.duration, distanzaServizio: route.distance, passi, indice: 0, fuori: 0, ultimoRicalcolo: Date.now() };
}

async function proponiDestinazione(dest) {
  if (!mappa) await apriMappa();
  anteprima = { dest };
  if (segnoDest) mappa.removeLayer(segnoDest);
  segnoDest = L.marker([dest.lat, dest.lon], { icon: L.divIcon({ className: 'pos-icona', html: '<div class="segno-dest">📍</div>', iconSize: [30, 30], iconAnchor: [15, 28] }) }).addTo(mappa);
  $('navRiepilogo').hidden = false;
  $('navDestinazione').textContent = dest.nome;
  $('lnkNavApple').href = 'https://maps.apple.com/?daddr=' + dest.lat + ',' + dest.lon + '&dirflg=d';
  $('lnkNavGoogle').href = 'https://www.google.com/maps/dir/?api=1&destination=' + dest.lat + ',' + dest.lon + '&travelmode=driving';
  $('btnNavAvvia').hidden = !!nav;
  $('btnNavFerma').hidden = !nav;
  if (!pos) {
    anteprima.inAttesa = true;
    $('navInfo').textContent = 'Aspetto la tua posizione GPS per calcolare il percorso…';
    mappa.setView([dest.lat, dest.lon], 15);
    avviaPosizione();
    return;
  }
  $('navInfo').textContent = 'Calcolo il percorso…';
  try {
    anteprima.percorso = await calcolaPercorso(pos, dest);
    disegnaPercorso(anteprima.percorso);
    mappa.fitBounds(lineaPercorso.getBounds(), { padding: [30, 30] });
    segui = false; aggiornaBottoni();
    $('navInfo').textContent = testoRiepilogo(anteprima.percorso, anteprima.percorso.totale, anteprima.percorso.durata);
    avvisoCarburante(anteprima.percorso.totale);
  } catch (e) {
    $('navInfo').textContent = 'Percorso non calcolato: ' + (e.message || e) + '. Puoi aprire la destinazione in Mappe o Google Maps qui sotto.';
    $('btnNavAvvia').hidden = true;
  }
}

function disegnaPercorso(p) {
  if (lineaPercorso) mappa.removeLayer(lineaPercorso);
  lineaPercorso = L.featureGroup([
    L.polyline(p.coord, { color: '#0b3d91', weight: 10, opacity: 0.55 }),
    L.polyline(p.coord, { color: '#3fa7ff', weight: 6, opacity: 0.95 })
  ]).addTo(mappa);
}

function costoCarburante(metri) {
  const consumo = amb.consumo(), prezzo = amb.prezzo();
  const litri = metri / 1000 * (consumo || 7) / 100;
  return { litri, euro: prezzo ? litri * prezzo : null, stimato: !consumo };
}
function testoRiepilogo(p, restanti, secondi) {
  const arrivo = new Date(Date.now() + secondi * 1000).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const min = Math.round(secondi / 60);
  const c = costoCarburante(restanti);
  return 'Arrivo alle ' + arrivo + ' · ' + scriviDistanza(restanti) + ' · ' + (min >= 60 ? Math.floor(min / 60) + ' h ' + (min % 60) + ' min' : min + ' min') +
    ' · carburante circa ' + fmt(c.litri, 1) + ' ' + amb.unita() + (c.euro != null ? ' (' + fmt(c.euro, 2) + ' €)' : '') + (c.stimato ? ' con consumo medio 7 L/100 km' : '');
}
function avvisoCarburante(metri) {
  const rimasti = amb.carburante();
  const av = $('navCarburante');
  if (rimasti == null) { av.hidden = true; return; }
  const servono = costoCarburante(metri).litri;
  av.hidden = servono < rimasti * 0.85;
  av.textContent = servono > rimasti ? '⛽ Con il carburante rimasto (circa ' + fmt(rimasti, 0) + ' L) non ci arrivi: fai rifornimento prima.'
    : '⛽ Arrivi con poco carburante (te ne servono circa ' + fmt(servono, 1) + ' L su ' + fmt(rimasti, 0) + '): meglio fare rifornimento.';
}

function avviaNavigazione() {
  if (!anteprima || !anteprima.percorso) return;
  nav = anteprima.percorso;
  ricorda(nav.dest);
  segui = true;
  $('btnNavAvvia').hidden = true; $('btnNavFerma').hidden = false;
  $('navIndicazione').hidden = false;
  amb.schermo();
  modalitaGuida(true);
  const min = Math.round(nav.durata / 60);
  parla('Si parte. ' + diciDistanza(nav.totale) + ', circa ' + (min >= 60 ? Math.floor(min / 60) + ' ore e ' + (min % 60) + ' minuti' : min + ' minuti') + '.', true);
  seguiPercorso(true);
  centra();
  aggiornaBottoni();
}
function fermaNavigazione() {
  nav = null; anteprima = null;
  if (lineaPercorso) { mappa.removeLayer(lineaPercorso); lineaPercorso = null; }
  if (segnoDest) { mappa.removeLayer(segnoDest); segnoDest = null; }
  $('navRiepilogo').hidden = true; $('navIndicazione').hidden = true;
  if (window.speechSynthesis) speechSynthesis.cancel();
  modalitaGuida(false);
  if (!aperta) fermaPosizione();
}

// Avanzamento sul percorso: manovra successiva, annunci a voce, ricalcolo se fuori strada, arrivo.
function seguiPercorso(primo) {
  if (!nav || !pos) return;
  const c = nav.coord;
  let migliore = { d: Infinity, i: nav.indice, t: 0 };
  const cercaIn = (da, a) => {
    for (let i = Math.max(0, da); i < Math.min(c.length - 1, a); i++) {
      const pr = proietta(pos, c[i], c[i + 1]);
      if (pr.d < migliore.d) migliore = { d: pr.d, i, t: pr.t };
    }
  };
  cercaIn(nav.indice - 3, nav.indice + 300);
  if (migliore.d > 80) cercaIn(0, c.length - 1);
  const fuori = migliore.d > Math.max(45, Math.min(100, (pos.acc || 20) * 1.5));
  if (fuori) {
    nav.fuori++;
    if (nav.fuori >= 3 && Date.now() - nav.ultimoRicalcolo > 8000 && !inCalcolo) ricalcola();
  } else {
    nav.fuori = 0;
    nav.indice = migliore.i;
  }
  const fatto = nav.cum[migliore.i] + migliore.t * (nav.cum[migliore.i + 1] - nav.cum[migliore.i] || 0);
  const restanti = Math.max(0, nav.totale - fatto);
  if ((restanti < 30 && !fuori) || distM(pos, nav.dest) < 25) { arrivato(); return; }
  const prossimo = nav.passi.find(p => p.s > fatto + 8 && p.tipo !== 'depart') || nav.passi[nav.passi.length - 1];
  const distanza = Math.max(0, prossimo.s - fatto);
  $('navFreccia').textContent = prossimo.icona;
  $('navDist').textContent = scriviDistanza(distanza);
  $('navTesto').textContent = prossimo.testo;
  const dopo = nav.passi[nav.passi.indexOf(prossimo) + 1];
  $('navPoi').textContent = fuori ? '⚠️ Fuori percorso: ricalcolo tra poco…' : dopo && dopo.s - prossimo.s < 250 ? 'Poi ' + dopo.icona + ' ' + minuscola(dopo.testo) : '';
  const secondi = nav.durata * (restanti / nav.totale);
  $('navInfo').textContent = testoRiepilogo(nav, restanti, secondi);
  $('navArrivo').textContent = new Date(Date.now() + secondi * 1000).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) + ' · ' + scriviDistanza(restanti);
  if (fuori) return;
  // Annunci: più lontano se vai veloce.
  const v = velocita() || 50;
  const soglie = [v > 90 ? 2000 : null, v > 60 ? 1000 : null, 400, 150].filter(Boolean);
  const frase = prossimo.tipo === 'arrive' ? 'arrivi a destinazione' + (prossimo.lato || '') : minuscola(prossimo.testo);
  if (primo) { parla('Tra ' + diciDistanza(distanza) + ', ' + frase); soglie.filter(s => s >= distanza * 0.75).forEach(s => prossimo.annunci.add(s)); return; }
  if (distanza <= 35 && !prossimo.annunci.has('ora') && prossimo.tipo !== 'arrive') {
    prossimo.annunci.add('ora');
    parla('Adesso, ' + minuscola(prossimo.testo), true);
    return;
  }
  for (const s of soglie) {
    if (distanza <= s && distanza > s * 0.45 && !prossimo.annunci.has(s)) {
      soglie.filter(x => x >= s).forEach(x => prossimo.annunci.add(x));
      parla('Tra ' + diciDistanza(distanza) + ', ' + frase);
      break;
    }
  }
}
async function ricalcola() {
  inCalcolo = true;
  nav.ultimoRicalcolo = Date.now();
  parla('Ricalcolo il percorso', true);
  try {
    const nuovo = await calcolaPercorso(pos, nav.dest);
    if (!nav) return;
    nav = nuovo;
    disegnaPercorso(nav);
    seguiPercorso(true);
  } catch (e) {
    amb.registra('Navigatore: ricalcolo non riuscito: ' + (e.message || e));
  } finally { inCalcolo = false; }
}
function arrivato() {
  parla('Sei arrivato a destinazione', true);
  $('navFreccia').textContent = '🏁';
  $('navDist').textContent = 'Arrivato';
  $('navTesto').textContent = nav.dest.nome;
  $('navPoi').textContent = '';
  nav = null;
  $('btnNavFerma').hidden = true;
  $('navInfo').textContent = 'Sei arrivato a destinazione.';
  setTimeout(() => { if (!nav) { $('navIndicazione').hidden = true; } }, 15000);
}

/* ---------- modalità guida e dati ---------- */
function modalitaGuida(si) {
  const c = $('contenitoreMappa');
  c.classList.toggle('guida', si);
  document.body.classList.toggle('senza-scorrimento', si);
  $('btnGuida').textContent = si ? '✕' : '⛶';
  $('btnGuida').title = si ? 'Esci dalla modalità guida' : 'Modalità guida a schermo intero';
  if (mappa) setTimeout(() => { mappa.invalidateSize(); if (segui) centra(); }, 80);
}
export function aggiornaNavigatore() {
  if (Date.now() - ultimoAggiornamento < 500) return;
  ultimoAggiornamento = Date.now();
  const d = amb.dati();
  const v = velocita();
  $('navVel').textContent = v != null ? fmt(v) : '–';
  $('navVelFonte').textContent = d.vel != null ? 'km/h' : 'km/h GPS';
  $('navConsumo').textContent = d.consumo != null ? fmt(d.consumo, 1) : d.lh != null ? fmt(d.lh, 1) : '–';
  $('navConsumoU').textContent = d.consumo != null ? 'L/100' : 'L/h';
  $('navGiri').textContent = d.giri != null ? fmt(d.giri) : '–';
  $('navAcqua').textContent = d.acqua != null ? fmt(d.acqua) : '–';
  if (!nav && !(anteprima && anteprima.percorso)) $('navArrivo').textContent = pos ? '±' + fmt(pos.acc || 0) + ' m' : 'GPS…';
}

/* ---------- cerca vicino ---------- */
async function cercaVicino(tipo) {
  const T = VICINI[tipo];
  if (!mappa) await apriMappa();
  const centro = pos || { lat: mappa.getCenter().lat, lon: mappa.getCenter().lng };
  const stato = $('navStato');
  stato.textContent = 'Cerco ' + T.nome.toLowerCase() + ' vicino a te…';
  const q = '[out:json][timeout:20];nwr' + T.filtro + '(around:5000,' + centro.lat.toFixed(5) + ',' + centro.lon.toFixed(5) + ');out center 40;';
  try {
    const r = await fetch(SERVIZI.vicino, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (!r.ok) throw new Error('servizio non disponibile (' + r.status + ')');
    const j = await r.json();
    gruppoVicini.clearLayers();
    const punti = (j.elements || []).map(e => ({ lat: e.lat != null ? e.lat : e.center && e.center.lat, lon: e.lon != null ? e.lon : e.center && e.center.lon, t: e.tags || {} }))
      .filter(p => p.lat != null).map(p => ({ ...p, d: distM(centro, p) })).sort((a, b) => a.d - b.d).slice(0, 25);
    if (!punti.length) { stato.textContent = 'Nessun risultato entro 5 km.'; return; }
    for (const p of punti) {
      const nome = p.t.name || p.t.brand || p.t.operator || T.nome.replace(/i$/, 'o');
      const det = [p.t.brand && p.t.brand !== nome ? p.t.brand : '', p.t['addr:street'] ? p.t['addr:street'] + (p.t['addr:housenumber'] ? ' ' + p.t['addr:housenumber'] : '') : '',
        p.t.opening_hours === '24/7' ? 'aperto 24 ore' : p.t.opening_hours ? 'orari: ' + p.t.opening_hours : '', p.t.fee === 'no' ? 'gratuito' : p.t.fee === 'yes' ? 'a pagamento' : '',
        scriviDistanza(p.d) + ' in linea d\'aria'].filter(Boolean);
      const div = document.createElement('div');
      div.innerHTML = '<b></b><br><span></span><br>';
      div.querySelector('b').textContent = T.icona + ' ' + nome;
      div.querySelector('span').textContent = det.join(' · ');
      const b = document.createElement('button'); b.className = 'primario piccolo'; b.style.marginTop = '6px'; b.textContent = 'Portami qui';
      b.addEventListener('click', () => { mappa.closePopup(); proponiDestinazione({ lat: p.lat, lon: p.lon, nome }); });
      div.append(b);
      L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'pos-icona', html: '<div class="segno-vicino">' + T.icona + '</div>', iconSize: [30, 30], iconAnchor: [15, 15] }) })
        .bindPopup(div).addTo(gruppoVicini);
    }
    segui = false; aggiornaBottoni();
    mappa.fitBounds(L.latLngBounds([[centro.lat, centro.lon], ...punti.slice(0, 8).map(p => [p.lat, p.lon])]), { padding: [30, 30], maxZoom: 16 });
    stato.textContent = punti.length + ' ' + T.nome.toLowerCase() + ' trovati: tocca un simbolo sulla mappa per i dettagli.';
  } catch (e) {
    stato.textContent = 'Ricerca non riuscita: ' + (e.message || e) + '. Serve la connessione a internet.';
  }
}
