// Più auto: ogni auto ha i suoi dati (impostazioni, manutenzione, prove, pieni, parcheggio e viaggi).
const CHIAVE = 'obd-profili';
// Dati salvati per auto in localStorage. La prima auto usa le chiavi di sempre,
// così i dati delle versioni precedenti restano suoi.
export const BASI = ['obd-impostazioni', 'obd-manutenzione', 'obd-prestazioni', 'obd-rifornimenti', 'obd-parcheggio', 'obd-diagnosi', 'obd-batteria', 'obd-dpf', 'obd-esploratore', 'obd-nomi-centraline'];

function leggi() {
  try {
    const d = JSON.parse(localStorage.getItem(CHIAVE));
    if (d && Array.isArray(d.elenco) && d.elenco.length) return d;
  } catch (e) { /* dati rovinati */ }
  return { attivo: 'p1', elenco: [{ id: 'p1', nome: 'La mia auto', vin: '' }] };
}
let profili = leggi();
if (!profili.elenco.some(p => p.id === profili.attivo)) profili.attivo = profili.elenco[0].id;

function salva() { try { localStorage.setItem(CHIAVE, JSON.stringify(profili)); } catch (e) { /* spazio esaurito */ } }

export const elencoAuto = () => profili.elenco;
export const autoAttiva = () => profili.elenco.find(p => p.id === profili.attivo);
export const chiaveAuto = (base, id = profili.attivo) => (id === 'p1' ? base : base + '-' + id);
// I viaggi delle versioni precedenti (senza campo «auto») sono della prima auto.
export const viaggioDellAuto = (v, id = profili.attivo) => (v.auto || 'p1') === id;

export function aggiungiAuto(nome) {
  const id = 'p' + Date.now().toString(36);
  profili.elenco.push({ id, nome, vin: '' });
  salva();
  return id;
}
export function rinominaAuto(id, nome) {
  const p = profili.elenco.find(x => x.id === id);
  if (p) { p.nome = nome; salva(); }
}
export function eliminaAuto(id) {
  if (profili.elenco.length < 2) return false;
  profili.elenco = profili.elenco.filter(p => p.id !== id);
  BASI.forEach(b => localStorage.removeItem(chiaveAuto(b, id)));
  if (profili.attivo === id) profili.attivo = profili.elenco[0].id;
  salva();
  return true;
}
export function scegliAuto(id) {
  if (!profili.elenco.some(p => p.id === id)) return;
  profili.attivo = id;
  salva();
}
export function impostaVin(id, vin) {
  const p = profili.elenco.find(x => x.id === id);
  if (p && vin) { p.vin = vin; salva(); }
}
export const autoDaVin = vin => (vin ? profili.elenco.find(p => p.vin === vin) : null);

// Per il backup: tutte le auto con i loro dati.
export function datiProfili() {
  const dati = {};
  for (const p of profili.elenco) {
    dati[p.id] = {};
    for (const b of BASI) {
      const v = localStorage.getItem(chiaveAuto(b, p.id));
      if (v != null) { try { dati[p.id][b] = JSON.parse(v); } catch (e) { /* ignora */ } }
    }
  }
  return { profili: JSON.parse(JSON.stringify(profili)), dati };
}
export function importaProfili(backup) {
  if (!backup || !backup.profili || !Array.isArray(backup.profili.elenco)) return;
  for (const p of backup.profili.elenco) {
    if (!profili.elenco.some(x => x.id === p.id)) profili.elenco.push({ id: p.id, nome: p.nome || 'Auto', vin: p.vin || '' });
    else if (p.vin) impostaVin(p.id, p.vin);
    const d = (backup.dati || {})[p.id] || {};
    for (const b of BASI) if (d[b] != null) localStorage.setItem(chiaveAuto(b, p.id), JSON.stringify(d[b]));
  }
  salva();
}
