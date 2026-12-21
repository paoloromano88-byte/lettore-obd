// Registro della conversazione con l'adattatore e degli eventi.

const righe = [];
const ascoltatori = [];

export function registra(testo) {
  const ora = new Date().toLocaleTimeString('it-IT');
  righe.push(ora + '  ' + testo);
  if (righe.length > 1500) righe.splice(0, righe.length - 1500);
  ascoltatori.forEach(f => f());
}
export const righeRegistro = () => righe;
export function suRegistro(f) { ascoltatori.push(f); }
export function svuotaRegistro() { righe.length = 0; ascoltatori.forEach(f => f()); }

// Testo leggibile di qualsiasi errore (alcuni browser non danno un oggetto Error).
export function testoErrore(e) {
  if (e == null) return 'errore senza descrizione';
  if (typeof e === 'string') return e;
  const parti = [e.name, e.message, e.code].filter(x => x !== undefined && x !== null && x !== '');
  if (parti.length) return parti.join(' — ');
  let j = '';
  try { j = JSON.stringify(e); } catch (x) { /* oggetto non serializzabile */ }
  return j && j !== '{}' ? j : 'errore senza descrizione (' + Object.prototype.toString.call(e) + ')';
}
