// Referto PDF per il meccanico (jsPDF, generato nel telefono).

let caricamento = null;
function caricaJsPDF() {
  if (window.jspdf) return Promise.resolve(window.jspdf);
  if (caricamento) return caricamento;
  caricamento = new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'lib/jspdf/jspdf.umd.min.js';
    s.onload = () => ok(window.jspdf);
    s.onerror = () => { caricamento = null; ko(new Error('Libreria PDF non caricata')); };
    document.head.append(s);
  });
  return caricamento;
}

// I caratteri standard del PDF coprono l'alfabeto latino: sostituisco i simboli che non hanno.
const pulisci = t => String(t == null ? '' : t)
  .replace(/[—–]/g, '-').replace(/…/g, '...').replace(/₂/g, '2').replace(/€/g, 'EUR')
  .replace(/[✓✅]/g, 'OK').replace(/[⏳⚠️🟠🟢⚪🏆]/gu, '').replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"')
  .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');

/*
  dati = {
    titolo, sottotitolo,
    sezioni: [{ titolo, righe: [[etichetta, valore]], testo, elenco: [{ codice, tipo, descrizione }] }]
  }
*/
export async function creaRefertoPDF(dati) {
  const { jsPDF } = await caricaJsPDF();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const L = 210, A = 297, M = 15, larghezza = L - 2 * M;
  let y = M;

  const spazio = h => { if (y + h > A - M - 8) { doc.addPage(); y = M; } };
  const testo = (t, { size = 10, bold = false, colore = [20, 24, 30], x = M, w = larghezza, interlinea = 1.35 } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...colore);
    const righe = doc.splitTextToSize(pulisci(t), w);
    const h = righe.length * size * 0.3528 * interlinea;
    spazio(h);
    doc.text(righe, x, y + size * 0.3528);
    y += h;
    return h;
  };

  // Intestazione.
  doc.setFillColor(15, 18, 22);
  doc.rect(0, 0, L, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(17);
  doc.text(pulisci(dati.titolo), M, 12);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(pulisci(dati.sottotitolo), M, 19.5);
  y = 34;

  for (const s of dati.sezioni) {
    spazio(16);
    y += 2;
    testo(s.titolo.toUpperCase(), { size: 11, bold: true, colore: [10, 116, 218] });
    doc.setDrawColor(10, 116, 218); doc.setLineWidth(0.4);
    doc.line(M, y + 0.5, L - M, y + 0.5);
    y += 3;
    if (s.testo) { testo(s.testo, { size: 10, colore: [70, 78, 90] }); y += 1; }
    if (s.elenco) {
      for (const e of s.elenco) {
        spazio(12);
        const inizio = y;
        testo(e.codice, { size: 12, bold: true, w: 30 });
        y = inizio;
        testo(e.tipo, { size: 8, colore: e.tipo === 'memorizzato' || e.tipo === 'permanente' ? [200, 40, 40] : [160, 110, 0], x: L - M - 35, w: 35 });
        y = inizio;
        testo(e.descrizione, { size: 10, x: M + 26, w: larghezza - 26 - 38 });
        y = Math.max(y, inizio + 6) + 2;
      }
    }
    if (s.righe) {
      for (const [a, b] of s.righe) {
        if (b === '' || b == null) continue;
        const inizio = y;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        const ra = doc.splitTextToSize(pulisci(a), larghezza * 0.55);
        doc.setFont('helvetica', 'bold');
        const rb = doc.splitTextToSize(pulisci(b), larghezza * 0.43);
        const h = Math.max(ra.length, rb.length) * 10 * 0.3528 * 1.35;
        spazio(h + 2);
        const yy = y;
        doc.setFont('helvetica', 'normal'); doc.setTextColor(70, 78, 90);
        doc.text(ra, M, yy + 3.5);
        doc.setFont('helvetica', 'bold'); doc.setTextColor(20, 24, 30);
        doc.text(rb, L - M, yy + 3.5, { align: 'right' });
        y = yy + h + 1;
        doc.setDrawColor(225, 229, 235); doc.setLineWidth(0.2);
        doc.line(M, y, L - M, y);
        y += 1.5;
        void inizio;
      }
    }
    y += 3;
  }

  // Piè di pagina su ogni pagina.
  const pagine = doc.getNumberOfPages();
  for (let i = 1; i <= pagine; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(130, 138, 150);
    doc.text(pulisci('Dati letti dalla centralina tramite presa OBD-II con il Lettore OBD. Valori indicativi, da verificare con la diagnosi della casa.'), M, A - 8);
    doc.text('Pagina ' + i + ' di ' + pagine, L - M, A - 8, { align: 'right' });
  }
  return doc.output('blob');
}

// Condivide il PDF (foglio di condivisione di iPhone/Android) o lo scarica.
export async function condividiPDF(blob, nome) {
  const file = new File([blob], nome, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: nome }); return 'condiviso'; }
    catch (e) { if (e && e.name === 'AbortError') return 'annullato'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return 'scaricato';
}
