// Registrazione veloce per il preparatore: i dati importanti del motore il più spesso possibile,
// da esportare in CSV (pressione turbo, anticipo, miscela, temperature…).
import { PID } from './pid.js?v=3.5.4';

export const PID_PREPARATORE = ['0C', '0D', '0B', '11', '49', '04', '0E', '10', '0F', '06', '07', '44', '23', '22', '0A', '70', '73', '62', '63', '05', '5C', '33'];
export const PID_ESSENZIALI = ['0C', '0D', '0B', '11', '0E', '04', '10'];

export class Registrazione {
  constructor(supportati, essenziali) {
    this.pids = (essenziali ? PID_ESSENZIALI : PID_PREPARATORE).filter(p => supportati.has(p) && PID[p]);
    this.righe = [];
    this.inizio = Date.now();
    this.fine = null;
    this.attiva = true;
  }
  aggiungi(valori, aggiornato, extra) {
    if (!this.attiva) return;
    const t = Date.now();
    const r = { t };
    for (const p of this.pids) if (valori[p] != null && t - (aggiornato[p] || 0) < 2000) r[p] = valori[p];
    Object.assign(r, extra);
    this.righe.push(r);
    if (this.righe.length >= 60000) this.ferma();
  }
  ferma() { this.attiva = false; this.fine = Date.now(); }
  get durata() { return ((this.fine || Date.now()) - this.inizio) / 1000; }
  get frequenza() { return this.durata > 0 ? this.righe.length / this.durata : 0; }
  csv(intestazione) {
    const extra = [['turbo', 'Pressione turbo (bar)'], ['potenza', 'Potenza stimata (CV)'], ['batteria', 'Batteria (V)']]
      .filter(([k]) => this.righe.some(r => r[k] != null));
    const colonne = [...this.pids.filter(p => this.righe.some(r => r[p] != null)).map(p => [p, PID[p].nome + (PID[p].unita ? ' (' + PID[p].unita + ')' : '')]), ...extra];
    const out = [];
    if (intestazione) out.push('# ' + intestazione);
    out.push(['Tempo (s)', 'Ora', ...colonne.map(c => c[1])].join(';'));
    for (const r of this.righe) {
      out.push([((r.t - this.inizio) / 1000).toFixed(2).replace('.', ','), new Date(r.t).toLocaleTimeString('it-IT'),
        ...colonne.map(([k]) => (r[k] == null ? '' : String(Math.round(r[k] * 1000) / 1000).replace('.', ',')))].join(';'));
    }
    return '\ufeff' + out.join('\r\n');
  }
}

// Confronto prima/dopo: miglior tempo di ogni prova per ogni configurazione.
export function confrontoConfigurazioni(risultati, nomiTest) {
  const perTest = {};
  for (const r of risultati) {
    const conf = r.etichetta || 'senza nome';
    const t = perTest[r.test] || (perTest[r.test] = { primo: {}, migliori: {} });
    t.primo[conf] = Math.min(t.primo[conf] || Infinity, r.data);
    if (!t.migliori[conf] || r.secondi < t.migliori[conf].secondi) t.migliori[conf] = r;
  }
  const righe = [];
  for (const [test, t] of Object.entries(perTest)) {
    t.ordine = Object.keys(t.primo).sort((a, b) => t.primo[a] - t.primo[b]);
    if (t.ordine.length < 2) continue;
    // La prima configurazione provata fa da riferimento («prima»).
    const rif = t.migliori[t.ordine[0]];
    for (const conf of t.ordine) {
      const r = t.migliori[conf];
      const diff = r.secondi - rif.secondi;
      righe.push({ test: nomiTest[test] || test, conf, secondi: r.secondi, diff: conf === t.ordine[0] ? null : diff, perc: conf === t.ordine[0] ? null : diff / rif.secondi * 100 });
    }
  }
  return righe;
}
