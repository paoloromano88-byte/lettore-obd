// Punteggio di guida di un viaggio, calcolato dalle letture salvate (circa una al secondo).

export function punteggioGuida(campioni, carburante) {
  const punti = campioni.filter(c => c['0D'] != null);
  if (punti.length < 30) return null;
  let km = 0, secondi = 0, mossi = 0, giriAlti = 0, minimo = 0, oltre130 = 0, sostaLunga = 0;
  let accelerazioni = 0, frenate = 0, ultimaAcc = 0, ultimaFren = 0, inizioSosta = null;
  const sogliaGiri = carburante === 'diesel' ? 2800 : 3500;
  for (let i = 1; i < punti.length; i++) {
    const a = punti[i - 1], b = punti[i];
    const dt = (b.t - a.t) / 1000;
    if (dt <= 0 || dt > 5) { inizioSosta = null; continue; }
    const v = b['0D'];
    km += (a['0D'] + v) / 2 / 3600 * dt;
    secondi += dt;
    const dv = (v - a['0D']) / dt;  // km/h al secondo
    if (dv > 10 && b.t - ultimaAcc > 3000) { accelerazioni++; ultimaAcc = b.t; }
    if (dv < -13 && b.t - ultimaFren > 3000) { frenate++; ultimaFren = b.t; }
    if (v > 2) {
      mossi += dt;
      if (b['0C'] != null && b['0C'] > sogliaGiri) giriAlti += dt;
      if (v > 130) oltre130 += dt;
      inizioSosta = null;
    } else if (b['0C'] != null && b['0C'] > 300) {
      minimo += dt;
      if (inizioSosta == null) inizioSosta = b.t;
      else if (b.t - inizioSosta > 60000) sostaLunga += dt;
    }
  }
  if (km < 1 || secondi < 60) return null;
  const per10 = x => x / km * 10;
  const pct = (x, tot) => (tot > 0 ? x / tot * 100 : 0);
  const voci = [
    { id: 'acc', nome: 'Accelerazioni brusche', valore: accelerazioni + ' (' + fmt(per10(accelerazioni), 1) + ' ogni 10 km)', pen: Math.min(25, per10(accelerazioni) * 4),
      consiglio: 'Accelera in modo più progressivo: risparmi carburante e consumi meno gomme e frizione.' },
    { id: 'fren', nome: 'Frenate brusche', valore: frenate + ' (' + fmt(per10(frenate), 1) + ' ogni 10 km)', pen: Math.min(25, per10(frenate) * 5),
      consiglio: 'Guarda più lontano e lascia il gas prima: usi meno i freni e risparmi carburante.' },
    { id: 'giri', nome: 'Tempo a giri alti (oltre ' + sogliaGiri + ')', valore: fmt(pct(giriAlti, mossi), 0) + ' %', pen: Math.min(20, pct(giriAlti, mossi) * 0.8),
      consiglio: 'Cambia marcia prima: tra 2.000 e 2.500 giri il motore consuma meno.' },
    { id: 'minimo', nome: 'Tempo fermo con il motore acceso', valore: fmt(pct(minimo, secondi), 0) + ' %', pen: Math.min(15, pct(sostaLunga, secondi) * 1 + Math.max(0, pct(minimo, secondi) - 15) * 0.3),
      consiglio: 'Nelle soste di più di un minuto spegni il motore.' },
    { id: 'vel', nome: 'Tempo oltre 130 km/h', valore: fmt(pct(oltre130, mossi), 0) + ' %', pen: Math.min(15, pct(oltre130, mossi) * 1),
      consiglio: 'Sopra i 130 km/h i consumi salgono molto (e non è consentito in Italia).' }
  ];
  const punteggio = Math.max(0, Math.round(100 - voci.reduce((s, x) => s + x.pen, 0)));
  const consigli = voci.filter(x => x.pen >= 3).sort((a, b) => b.pen - a.pen).map(x => x.consiglio);
  return {
    punteggio, voci, consigli: consigli.length ? consigli : ['Guida fluida e attenta ai consumi: continua così!'],
    giudizio: punteggio >= 85 ? 'Ottima' : punteggio >= 70 ? 'Buona' : punteggio >= 50 ? 'Da migliorare' : 'Aggressiva'
  };
}
const fmt = (v, d = 0) => v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
