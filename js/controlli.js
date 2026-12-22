// Controlli che si ripetono nel tempo: pronta per la revisione, storico delle diagnosi,
// andamento della batteria a riposo, scadenze per il calendario. Nessuna dipendenza dal DOM.

const GIORNO = 86400000;

/* ---------- Pronta per la revisione? ---------- */
// dati: { st (spia e test), memorizzati, inAttesa, permanenti, kmDaCancellazione, minutiDaCancellazione, batteria, motoreAcceso }
export function verdettoRevisione(d) {
  const voci = [];
  const add = (livello, titolo, testo) => voci.push({ livello, titolo, testo });
  if (!d.st) add('problema', 'Spia e test di autodiagnosi', 'La centralina non ha risposto alla richiesta: riprova con il quadro acceso.');
  else add(d.st.spia ? 'problema' : 'ok', 'Spia motore', d.st.spia ? 'ACCESA: con la spia accesa la revisione non si passa.' : 'Spenta.');
  const mem = d.memorizzati || [], att = d.inAttesa || [], perm = (d.permanenti || []).filter(c => !mem.includes(c));
  add(mem.length ? 'problema' : 'ok', 'Errori memorizzati', mem.length ? mem.join(', ') + ': vanno riparati prima della revisione.' : 'Nessuno.');
  if (perm.length) add('problema', 'Errori permanenti', perm.join(', ') + ': la centralina non ha ancora verificato che il guasto sia risolto. Guida qualche giorno, anche in extraurbano.');
  if (att.length) add('attenzione', 'Errori in osservazione', att.join(', ') + ': non accendono ancora la spia, ma potrebbero farlo. Meglio controllarli.');
  if (d.st && d.st.monitor.length) {
    const non = d.st.monitor.filter(m => !m.pronto);
    const livello = !non.length ? 'ok' : non.length === 1 ? 'attenzione' : 'problema';
    add(livello, 'Test di autodiagnosi', !non.length ? 'Tutti completati (' + d.st.monitor.length + ').'
      : 'Da completare: ' + non.map(m => m.nome).join(', ') + '. ' + (non.length === 1
        ? 'Di solito uno solo non completato è tollerato, ma è più sicuro guidare ancora un po\'.'
        : 'Succede dopo aver cancellato gli errori o staccato la batteria: guida 2–3 giorni (città ed extraurbano, motore ben caldo).'));
  }
  if (d.kmDaCancellazione != null && d.kmDaCancellazione < 200) {
    add('attenzione', 'Errori cancellati di recente', 'Solo ' + d.kmDaCancellazione + ' km dall\'ultima cancellazione: all\'officina della revisione si vede. Meglio arrivarci dopo qualche centinaio di km.');
  }
  if (d.batteria != null && !d.motoreAcceso) {
    if (d.batteria < 12.0) add('attenzione', 'Batteria', d.batteria.toFixed(1) + ' V a motore spento: è scarica. Ricaricala o falla controllare prima di andare.');
    else add('ok', 'Batteria', d.batteria.toFixed(1) + ' V a motore spento.');
  }
  const problemi = voci.filter(v => v.livello === 'problema').length, attenzioni = voci.filter(v => v.livello === 'attenzione').length;
  const esito = problemi ? 'non pronta' : attenzioni ? 'quasi' : 'pronta';
  const titolo = { pronta: '✅ Pronta per la revisione', quasi: '🟡 Quasi pronta', 'non pronta': '❌ Non ancora pronta' }[esito];
  return { esito, titolo, voci };
}

/* ---------- Storico delle diagnosi ---------- */
export const MAX_DIAGNOSI = 60;
export function riassuntoDiagnosi(r) {
  return {
    data: (r.data instanceof Date ? r.data : new Date(r.data)).getTime(),
    spia: r.spia ? !!r.spia.spia : null,
    memorizzati: r.memorizzati.slice(), inAttesa: r.inAttesa.slice(), permanenti: r.permanenti.slice(),
    km: r.km != null ? r.km : null
  };
}
const tuttiCodici = d => new Set([...d.memorizzati, ...d.inAttesa, ...d.permanenti]);
// Confronto con la diagnosi precedente: codici nuovi e codici spariti.
export function confrontaDiagnosi(prec, nuova) {
  if (!prec) return { nuovi: [], spariti: [], prima: true };
  const a = tuttiCodici(prec), b = tuttiCodici(nuova);
  return { nuovi: [...b].filter(c => !a.has(c)), spariti: [...a].filter(c => !b.has(c)), prima: false };
}
export function aggiungiDiagnosi(elenco, nuova) {
  const l = elenco.slice();
  const ultima = l[l.length - 1];
  // Letture ripetute a pochi minuti con lo stesso risultato: si tiene solo l'ultima.
  if (ultima && nuova.data - ultima.data < 30 * 60000 && JSON.stringify([...tuttiCodici(ultima)].sort()) === JSON.stringify([...tuttiCodici(nuova)].sort())) l.pop();
  l.push(nuova);
  return l.slice(-MAX_DIAGNOSI);
}

/* ---------- Andamento della batteria a riposo ---------- */
export const MAX_MISURE = 400;
// Una misura ogni 6 ore al massimo (la prima a quadro acceso e motore spento).
// tipo: 'quadro' = quadro acceso e motore spento (la tensione è un po' più bassa per i consumi dell'auto),
// 'spento' = quadro spento (misura vera a riposo, con il solo adattatore).
export const SOGLIE_BATTERIA = { spento: { ok: 12.4, bassa: 12.1 }, quadro: { ok: 12.2, bassa: 11.9 } };
const tipoDi = p => p.tipo || 'quadro';
export function aggiungiMisuraBatteria(elenco, v, t = Date.now(), tipo = 'quadro') {
  if (!(v > 8 && v < 16)) return elenco;
  const ultima = [...elenco].reverse().find(p => tipoDi(p) === tipo);
  if (ultima && t - ultima.t < (tipo === 'spento' ? 1800000 : 6 * 3600000)) return elenco;
  return elenco.concat({ t, v: Math.round(v * 100) / 100, tipo }).sort((a, b) => a.t - b.t).slice(-MAX_MISURE);
}
// Retta dei minimi quadrati: volt al giorno.
function pendenza(punti) {
  const n = punti.length;
  if (n < 2) return 0;
  const mx = punti.reduce((a, p) => a + p.t, 0) / n, my = punti.reduce((a, p) => a + p.v, 0) / n;
  let num = 0, den = 0;
  for (const p of punti) { num += (p.t - mx) * (p.v - my); den += (p.t - mx) ** 2; }
  return den ? num / den * GIORNO : 0;
}
export function analisiBatteria(elenco, ora = Date.now()) {
  if (!elenco.length) return { livello: 'attesa', testo: 'Nessuna misura ancora: la prima si salva da sola quando colleghi l\'adattatore a motore spento.' };
  const tipo = tipoDi(elenco[elenco.length - 1]), tutte = elenco;
  elenco = elenco.filter(p => tipoDi(p) === tipo);
  const S = SOGLIE_BATTERIA[tipo], come = tipo === 'spento' ? 'a quadro spento' : 'a quadro acceso';
  const recenti = elenco.filter(p => p.t >= ora - 60 * GIORNO);
  const ultime = elenco.slice(-3);
  const media = ultime.reduce((a, p) => a + p.v, 0) / ultime.length;
  const giorni = recenti.length >= 2 ? (recenti[recenti.length - 1].t - recenti[0].t) / GIORNO : 0;
  const k = recenti.length >= 4 && giorni >= 7 ? pendenza(recenti) * 30 : null;  // volt in 30 giorni
  const ultimo = elenco[elenco.length - 1].v;
  let livello = 'ok', testo;
  const vv = x => x.toFixed(2).replace('.', ',') + ' V';
  if (media < S.bassa) { livello = 'problema'; testo = 'Batteria scarica (' + vv(media) + ' ' + come + '). Ricaricala e falla controllare: potrebbe non avviare l\'auto.'; }
  else if (media < S.ok) { livello = 'attenzione'; testo = 'Tensione un po\' bassa (' + vv(media) + ' ' + come + '). Può essere un periodo di tragitti brevi o una batteria che invecchia.'; }
  else testo = 'Tensione buona (' + vv(ultimo) + ' ' + come + ').';
  if (tipo === 'quadro') testo += ' Per una misura più precisa collega l\'adattatore con il quadro spento (chiave tolta).';
  if (k != null) {
    if (k <= -0.15) { if (livello === 'ok') livello = 'attenzione'; testo += ' Sta calando di circa ' + Math.abs(k).toFixed(2).replace('.', ',') + ' V al mese: tienila d\'occhio, d\'inverno può lasciarti a piedi.'; }
    else testo += ' Andamento stabile negli ultimi ' + Math.round(giorni) + ' giorni.';
  } else testo += ' L\'andamento si vede dopo almeno una settimana di misure.';
  return { livello, testo, media, tendenza30: k, misure: tutte.length, tipo };
}

/* ---------- Scadenze nel calendario (file .ics) ---------- */
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const piega = riga => { const out = []; let r = riga; while (r.length > 74) { out.push(r.slice(0, 74)); r = ' ' + r.slice(74); } out.push(r); return out.join('\r\n'); };
const dataICS = iso => iso.replace(/-/g, '');
// eventi: [{ id, data: 'AAAA-MM-GG', titolo, descrizione }]
export function creaICS(eventi, adesso = new Date()) {
  const stamp = adesso.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const righe = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Lettore OBD//Scadenze//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of eventi) {
    const fine = new Date(e.data + 'T12:00:00Z'); fine.setUTCDate(fine.getUTCDate() + 1);
    righe.push('BEGIN:VEVENT', 'UID:' + e.id + '@lettore-obd', 'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + dataICS(e.data), 'DTEND;VALUE=DATE:' + dataICS(fine.toISOString().slice(0, 10)),
      'SUMMARY:' + esc(e.titolo), 'DESCRIPTION:' + esc(e.descrizione || ''),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(e.titolo), 'TRIGGER:-P7D', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(e.titolo), 'TRIGGER:PT9H', 'END:VALARM',
      'END:VEVENT');
  }
  righe.push('END:VCALENDAR');
  return righe.map(piega).join('\r\n') + '\r\n';
}
