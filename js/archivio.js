// Archivio dei viaggi nel telefono (IndexedDB), con ripiego in memoria se non disponibile.

let db = null;
const memoria = new Map();

function apri() {
  if (db) return Promise.resolve(db);
  return new Promise(ok => {
    try {
      const r = indexedDB.open('lettore-obd', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('viaggi', { keyPath: 'id' });
      r.onsuccess = () => { db = r.result; ok(db); };
      r.onerror = () => ok(null);
    } catch (e) { ok(null); }
  });
}
function operazione(modo, f) {
  return apri().then(d => new Promise((ok, ko) => {
    if (!d) { const r = f(null); ok(r && typeof r === 'object' && 'result' in r ? r.result : r); return; }
    const tr = d.transaction('viaggi', modo);
    const richiesta = f(tr.objectStore('viaggi'));
    tr.oncomplete = () => ok(richiesta && 'result' in richiesta ? richiesta.result : undefined);
    tr.onerror = () => ko(tr.error);
  }));
}

export async function salvaViaggio(v) {
  return operazione('readwrite', s => (s ? s.put(v) : memoria.set(v.id, v)));
}
export async function eliminaViaggio(id) {
  return operazione('readwrite', s => (s ? s.delete(id) : memoria.delete(id)));
}
export async function leggiViaggio(id) {
  const r = await operazione('readonly', s => (s ? s.get(id) : { result: memoria.get(id) }));
  return r;
}
// Elenco senza i campioni, dal più recente.
export async function elencoViaggi() {
  const tutti = await operazione('readonly', s => (s ? s.getAll() : { result: [...memoria.values()] }));
  return (tutti || []).map(v => ({ ...v, campioni: undefined, numeroCampioni: v.campioni ? v.campioni.length : 0 }))
    .sort((a, b) => b.id - a.id);
}
