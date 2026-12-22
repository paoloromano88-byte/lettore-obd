// Grafici leggeri su canvas: linea con assi, e mini grafico per i riquadri.

function prepara(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return null;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}
const colore = nome => getComputedStyle(document.documentElement).getPropertyValue(nome).trim() || '#888';

function estremi(punti) {
  let min = Infinity, max = -Infinity;
  for (const p of punti) { if (p.v < min) min = p.v; if (p.v > max) max = p.v; }
  if (min === max) { min -= 1; max += 1; }
  const m = (max - min) * 0.08;
  return [min - m, max + m];
}

export function miniGrafico(canvas, punti, finestraS = 60) {
  const c = prepara(canvas);
  if (!c || punti.length < 2) return;
  const { ctx, w, h } = c;
  const ora = punti[punti.length - 1].t;
  const visibili = punti.filter(p => p.t >= ora - finestraS * 1000);
  if (visibili.length < 2) return;
  const [min, max] = estremi(visibili);
  ctx.strokeStyle = colore('--accento');
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  visibili.forEach((p, i) => {
    const x = w - (ora - p.t) / (finestraS * 1000) * w;
    const y = h - (p.v - min) / (max - min) * h;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.stroke();
}

export function graficoCompleto(canvas, punti, finestraS, opzioni = {}) {
  const c = prepara(canvas);
  if (!c) return;
  const { ctx, w, h } = c;
  const sx = 44, dx = 8, su = 8, giu = 20;
  const testo = colore('--tenue'), griglia = colore('--bordo');
  ctx.font = '11px -apple-system, sans-serif';
  ctx.fillStyle = testo;
  if (punti.length < 2) { ctx.fillText('In attesa di dati…', sx, h / 2); return; }
  const ora = punti[punti.length - 1].t;
  const visibili = punti.filter(p => p.t >= ora - finestraS * 1000);
  let [min, max] = estremi(visibili.length > 1 ? visibili : punti);
  if (opzioni.min !== undefined) min = Math.min(min, opzioni.min);
  const X = t => sx + (1 - (ora - t) / (finestraS * 1000)) * (w - sx - dx);
  const Y = v => su + (1 - (v - min) / (max - min)) * (h - su - giu);
  ctx.strokeStyle = griglia; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = min + (max - min) * i / 4, y = Y(v);
    ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(w - dx, y); ctx.stroke();
    ctx.fillText(Math.abs(max - min) < 10 ? v.toFixed(1) : Math.round(v), 2, y + 4);
  }
  for (let s = 0; s <= finestraS; s += finestraS / 4) {
    ctx.fillText('-' + Math.round(s) + 's', X(ora - s * 1000) - 12, h - 4);
  }
  ctx.save();
  ctx.beginPath(); ctx.rect(sx, 0, w - sx - dx, h); ctx.clip();
  ctx.strokeStyle = opzioni.colore || colore('--accento'); ctx.lineWidth = 2;
  ctx.beginPath();
  visibili.forEach((p, i) => (i ? ctx.lineTo(X(p.t), Y(p.v)) : ctx.moveTo(X(p.t), Y(p.v))));
  ctx.stroke();
  ctx.restore();
}

// Barre affiancate per più serie (es. km per mese). serie: [{ nome, valori, colore }]
export function graficoBarre(canvas, etichette, serie, opzioni = {}) {
  const c = prepara(canvas);
  if (!c) return;
  const { ctx, w, h } = c;
  const sx = 44, dx = 6, su = 16, giu = 20;
  const testo = colore('--tenue'), griglia = colore('--bordo');
  ctx.font = '11px -apple-system, sans-serif';
  ctx.fillStyle = testo;
  const max = Math.max(1, ...serie.flatMap(s => s.valori.map(v => v || 0)));
  const Y = v => su + (1 - v / max) * (h - su - giu);
  ctx.strokeStyle = griglia; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = max * i / 4, y = Y(v);
    ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(w - dx, y); ctx.stroke();
    ctx.fillText(v >= 100 ? Math.round(v) : v.toFixed(v >= 10 ? 0 : 1), 2, y + 4);
  }
  const larg = (w - sx - dx) / etichette.length;
  const barra = Math.max(2, larg * 0.75 / serie.length);
  etichette.forEach((et, i) => {
    const x0 = sx + i * larg + larg * 0.125;
    serie.forEach((s, k) => {
      const v = s.valori[i] || 0;
      ctx.fillStyle = s.colore || colore('--accento');
      ctx.fillRect(x0 + k * barra, Y(v), barra - 1, Y(0) - Y(v));
    });
    ctx.fillStyle = testo;
    if (etichette.length <= 12 || i % 2 === 0) ctx.fillText(et, x0, h - 5);
  });
  if (opzioni.legenda !== false && serie.length > 1) {
    let x = sx;
    serie.forEach(s => {
      ctx.fillStyle = s.colore || colore('--accento'); ctx.fillRect(x, 2, 10, 10);
      ctx.fillStyle = testo; ctx.fillText(s.nome, x + 14, 11);
      x += ctx.measureText(s.nome).width + 30;
    });
  }
}
export const coloreTema = colore;

// Andamento nel tempo (giorni/settimane): punti { t, v }, date sull'asse e linee di soglia facoltative.
export function graficoTempo(canvas, punti, opzioni = {}) {
  const c = prepara(canvas);
  if (!c) return;
  const { ctx, w, h } = c;
  const sx = 40, dx = 8, su = 8, giu = 20;
  const testo = colore('--tenue'), griglia = colore('--bordo');
  ctx.font = '11px -apple-system, sans-serif';
  ctx.fillStyle = testo;
  if (!punti.length) { ctx.fillText('Nessuna misura ancora.', sx, h / 2); return; }
  const valori = punti.map(p => p.v).concat((opzioni.soglie || []).map(s => s.v));
  let min = Math.min(...valori), max = Math.max(...valori);
  if (max - min < 0.6) { const m = (max + min) / 2; min = m - 0.3; max = m + 0.3; }
  const t0 = punti[0].t, t1 = Math.max(punti[punti.length - 1].t, t0 + 86400000);
  const X = t => sx + (t - t0) / (t1 - t0) * (w - sx - dx);
  const Y = v => su + (1 - (v - min) / (max - min)) * (h - su - giu);
  ctx.strokeStyle = griglia; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = min + (max - min) * i / 4, y = Y(v);
    ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(w - dx, y); ctx.stroke();
    ctx.fillText(v.toFixed(1), 2, y + 4);
  }
  for (let i = 0; i <= 3; i++) {
    const t = t0 + (t1 - t0) * i / 3;
    const et = new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
    ctx.fillText(et, Math.min(w - dx - ctx.measureText(et).width, Math.max(sx, X(t) - 14)), h - 4);
  }
  for (const s of opzioni.soglie || []) {
    ctx.strokeStyle = s.colore; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(sx, Y(s.v)); ctx.lineTo(w - dx, Y(s.v)); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = ctx.fillStyle = opzioni.colore || colore('--accento'); ctx.lineWidth = 2;
  ctx.beginPath();
  punti.forEach((p, i) => (i ? ctx.lineTo(X(p.t), Y(p.v)) : ctx.moveTo(X(p.t), Y(p.v))));
  ctx.stroke();
  punti.forEach(p => { ctx.beginPath(); ctx.arc(X(p.t), Y(p.v), 2.5, 0, 7); ctx.fill(); });
}
