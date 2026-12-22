// Filtro antiparticolato (diesel): riconosce la rigenerazione dalla temperatura del filtro (PID 7C)
// o dei gas di scarico (PID 78). Nessuna dipendenza dal DOM.

export const SOGLIA_INIZIO = 450;   // °C tenuti per 20 s: rigenerazione in corso
export const SOGLIA_FINE = 380;     // °C tenuti per 60 s: rigenerazione finita
export const MAX_EVENTI = 100;

export function fonteTemperatura(supportati) {
  if (supportati.has('7C')) return { pid: '7C', nome: 'temperatura del filtro' };
  if (supportati.has('78')) return { pid: '78', nome: 'temperatura dei gas di scarico' };
  return null;
}

export class MonitorDPF {
  constructor(eventi = []) {
    this.eventi = eventi.slice();
    this.attiva = null;          // { inizio, tMax, km }
    this.sopraDa = null; this.sottoDa = null;
    this.ultimaTemp = null; this.ultimaPressione = null;
  }
  // valori: { temp, pressione, giri, km }. Restituisce 'inizio', 'fine', 'interrotta' o null.
  aggiorna({ temp, pressione, giri, km }, ora = Date.now()) {
    if (pressione != null) this.ultimaPressione = pressione;
    if (this.attiva && giri != null && giri < 300) return this.chiudi(ora, true);
    // Quadro spento: la centralina non risponde più. Dopo 30 s senza dati la rigenerazione è interrotta.
    if (temp == null) return this.attiva && this.ultimoDato && ora - this.ultimoDato > 30000 ? this.chiudi(this.ultimoDato, true) : null;
    this.ultimaTemp = temp; this.ultimoDato = ora;
    if (!this.attiva) {
      if (temp >= SOGLIA_INIZIO) {
        if (this.sopraDa == null) this.sopraDa = ora;
        if (ora - this.sopraDa >= 20000) { this.attiva = { inizio: this.sopraDa, tMax: temp, km: km != null ? km : null }; this.sottoDa = null; return 'inizio'; }
      } else this.sopraDa = null;
      return null;
    }
    this.attiva.tMax = Math.max(this.attiva.tMax, temp);
    if (temp < SOGLIA_FINE) {
      if (this.sottoDa == null) this.sottoDa = ora;
      if (ora - this.sottoDa >= 60000) return this.chiudi(this.sottoDa, false);
    } else this.sottoDa = null;
    return null;
  }
  chiudi(fine, interrotta) {
    const a = this.attiva;
    this.attiva = null; this.sopraDa = null; this.sottoDa = null;
    const ev = { inizio: a.inizio, fine, durataS: Math.round((fine - a.inizio) / 1000), tMax: Math.round(a.tMax), km: a.km, interrotta };
    this.eventi = this.eventi.concat(ev).slice(-MAX_EVENTI);
    this.ultimo = ev;
    return interrotta ? 'interrotta' : 'fine';
  }
  // Se il collegamento cade durante una rigenerazione, si salva come interrotta.
  scollegato(ora = Date.now()) { return this.attiva ? this.chiudi(ora, true) : null; }
}

// Riepilogo per la scheda Auto: ultima rigenerazione, km medi tra due, interrotte.
export function riepilogoDPF(eventi, ora = Date.now()) {
  if (!eventi.length) return { testo: 'Nessuna rigenerazione registrata finora.', livello: 'attesa' };
  const u = eventi[eventi.length - 1];
  const fa = Math.round((ora - u.fine) / 86400000);
  const parti = ['Ultima: ' + (fa <= 0 ? 'oggi' : fa === 1 ? 'ieri' : fa + ' giorni fa') + ', ' + Math.round(u.durataS / 60) + ' min' + (u.interrotta ? ' (interrotta)' : '') + '.'];
  const conKm = eventi.filter(e => e.km != null);
  if (conKm.length >= 2) {
    const dist = [];
    for (let i = 1; i < conKm.length; i++) dist.push(conKm[i].km - conKm[i - 1].km);
    const media = dist.reduce((a, b) => a + b, 0) / dist.length;
    if (media > 0) parti.push('In media ogni ' + Math.round(media) + ' km.');
  }
  const recenti = eventi.slice(-5), interrotte = recenti.filter(e => e.interrotta).length;
  let livello = 'ok';
  if (interrotte >= 2) {
    livello = 'attenzione';
    parti.push(interrotte + ' delle ultime ' + recenti.length + ' sono state interrotte: ogni tanto fai 15–20 minuti di strada scorrevole (tangenziale o extraurbana) per farla finire, altrimenti il filtro si intasa.');
  } else if (u.interrotta) parti.push('L\'ultima è stata interrotta: alla prossima occasione fai un tragitto di almeno 15 minuti a velocità costante.');
  return { testo: parti.join(' '), livello };
}
