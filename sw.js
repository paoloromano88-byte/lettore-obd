// Funzionamento offline: prima la rete (così si vede sempre la versione nuova), poi la copia salvata.
const CACHE = 'lettore-obd-3.5.1';
const FILE = ['./', 'index.html', 'stile.css', 'manifest.webmanifest', 'icona.svg', 'icona-192.png', 'icona-512.png',
  'js/app.js', 'js/archivio.js', 'js/demo.js', 'js/dtc.js', 'js/elm.js', 'js/grafico.js', 'js/pid.js',
  'js/registro.js', 'js/trasporti.js', 'js/vin.js', 'js/mappa.js', 'js/referto.js', 'js/manutenzione.js', 'js/profili.js', 'js/rifornimenti.js', 'js/statistiche.js', 'js/salute.js', 'js/guida.js', 'js/consigli.js', 'js/preparatore.js', 'js/navigatore.js', 'js/centraline.js', 'js/controlli.js', 'js/dpf.js', 'js/esploratore.js',
  'lib/leaflet/leaflet.js', 'lib/leaflet/leaflet.css', 'lib/jspdf/jspdf.umd.min.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(r => { if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); } return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
