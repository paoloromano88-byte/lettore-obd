// Salute del motore e della batteria: controlli continui mentre l'auto è collegata,
// e valutazione del test di avviamento.

export class MonitorSalute {
  constructor() { this.azzera(); }
  azzera() {
    this.inizio = Date.now();
    this.riposo = [];        // tensioni a motore spento
    this.carica = [];        // tensioni a motore acceso (dopo 20 s)
    this.acceso = null;      // da quando il motore gira
    this.correzioni = [];    // correzione miscela totale a motore caldo
    this.minimo = [];        // giri al minimo a motore caldo
    this.acquaMax = null; this.olioMax = null;
    this.secondiGuida = 0;   // secondi oltre 30 km/h
    this.ultimo = null;
  }
  aggiorna(v, batteria) {
    const ora = Date.now();
    if (this.ultimo && ora - this.ultimo < 900) return;
    const dt = this.ultimo ? Math.min(5, (ora - this.ultimo) / 1000) : 0;
    this.ultimo = ora;
    const giri = v['0C'], vel = v['0D'], acqua = v['05'];
    const gira = giri != null && giri > 400;
    if (gira) { if (!this.acceso) this.acceso = ora; } else this.acceso = null;
    if (batteria != null) {
      if (giri === 0 || (giri == null && !this.acceso)) { if (this.riposo.length < 30) this.riposo.push(batteria); }
      else if (this.acceso && ora - this.acceso > 20000) { this.carica.push(batteria); if (this.carica.length > 600) this.carica.shift(); }
    }
    if (acqua != null) this.acquaMax = this.acquaMax == null ? acqua : Math.max(this.acquaMax, acqua);
    if (v['5C'] != null) this.olioMax = this.olioMax == null ? v['5C'] : Math.max(this.olioMax, v['5C']);
    if (vel != null && vel > 30) this.secondiGuida += dt;
    const caldo = acqua != null && acqua >= 75;
    if (caldo && gira && (v['06'] != null || v['07'] != null)) {
      this.correzioni.push((v['06'] || 0) + (v['07'] || 0));
      if (this.correzioni.length > 600) this.correzioni.shift();
    }
    if (caldo && gira && vel === 0) { this.minimo.push(giri); if (this.minimo.length > 120) this.minimo.shift(); }
  }

  // Elenco dei controlli: livello ok | attenzione | problema | attesa.
  esito(supportati) {
    const media = a => a.reduce((s, x) => s + x, 0) / a.length;
    const out = [];
    // Batteria a riposo.
    if (this.riposo.length >= 2) {
      const r = media(this.riposo.slice(-5));
      const perc = Math.max(0, Math.min(100, Math.round((r - 11.9) / 0.7 * 100)));
      out.push(r >= 12.4 ? voce('batteria', 'ok', 'Batteria a motore spento', fmt(r) + ' V: carica circa al ' + perc + ' %.')
        : r >= 12.1 ? voce('batteria', 'attenzione', 'Batteria a motore spento', fmt(r) + ' V: carica circa al ' + perc + ' %. Se l\'auto fa poca strada, ricaricala o falle fare un giro lungo.')
          : voce('batteria', 'problema', 'Batteria a motore spento', fmt(r) + ' V: batteria scarica. Rischi di non ripartire: ricaricala o falla controllare.'));
    } else out.push(voce('batteria', 'attesa', 'Batteria a motore spento', 'Collega l\'adattatore con il quadro acceso e il motore spento per misurarla.'));
    // Ricarica.
    if (this.carica.length >= 10) {
      const c = media(this.carica);
      out.push(c > 15.0 ? voce('ricarica', 'problema', 'Ricarica dell\'alternatore', fmt(c) + ' V: tensione troppo alta, il regolatore potrebbe essere guasto e rovinare la batteria.')
        : c >= 13.2 ? voce('ricarica', 'ok', 'Ricarica dell\'alternatore', fmt(c) + ' V in media: l\'alternatore carica bene.')
          : c >= 12.8 ? voce('ricarica', 'attenzione', 'Ricarica dell\'alternatore', fmt(c) + ' V in media: un po\' bassa. Molte auto recenti caricano poco apposta (ricarica intelligente); se la batteria si scarica spesso, fai controllare l\'alternatore.')
            : voce('ricarica', 'problema', 'Ricarica dell\'alternatore', fmt(c) + ' V in media: l\'alternatore non sembra caricare. Fai controllare alternatore e cinghia.'));
    } else out.push(voce('ricarica', 'attesa', 'Ricarica dell\'alternatore', 'Si misura dopo qualche secondo a motore acceso.'));
    // Miscela.
    if (supportati.has('06') || supportati.has('07')) {
      if (this.correzioni.length >= 30) {
        const m = media(this.correzioni), a = Math.abs(m);
        const verso = m > 0 ? 'magra (entra troppa aria o arriva poco carburante: perdite d\'aria, debimetro sporco, pompa debole)'
          : 'grassa (arriva troppo carburante: iniettori, pressione alta, filtro aria intasato)';
        out.push(a < 10 ? voce('miscela', 'ok', 'Miscela aria/carburante', 'Correzione media ' + segno(m) + ' %: nella norma.')
          : a < 20 ? voce('miscela', 'attenzione', 'Miscela aria/carburante', 'Correzione media ' + segno(m) + ' %: miscela un po\' ' + verso + '.')
            : voce('miscela', 'problema', 'Miscela aria/carburante', 'Correzione media ' + segno(m) + ' %: miscela molto ' + verso + '. Presto potrebbe accendersi la spia.'));
      } else out.push(voce('miscela', 'attesa', 'Miscela aria/carburante', 'Si valuta a motore caldo (acqua sopra 75 °C) dopo un minuto di funzionamento.'));
    }
    // Temperature e termostato.
    if (this.acquaMax != null) {
      if (this.acquaMax >= 108) out.push(voce('acqua', 'problema', 'Temperatura del motore', 'L\'acqua ha raggiunto ' + fmt(this.acquaMax, 0) + ' °C: troppo. Controlla liquido di raffreddamento e ventola.'));
      else if (this.secondiGuida > 600 && this.acquaMax < 70) out.push(voce('acqua', 'attenzione', 'Temperatura del motore', 'Dopo più di 10 minuti di strada l\'acqua non ha superato ' + fmt(this.acquaMax, 0) + ' °C: il termostato potrebbe restare aperto (consumi più alti, riscaldamento debole).'));
      else if (this.acquaMax >= 75) out.push(voce('acqua', 'ok', 'Temperatura del motore', 'Massima ' + fmt(this.acquaMax, 0) + ' °C: nella norma.'));
      else out.push(voce('acqua', 'attesa', 'Temperatura del motore', 'Il motore si sta scaldando (' + fmt(this.acquaMax, 0) + ' °C).'));
    }
    if (this.olioMax != null && this.olioMax >= 130) out.push(voce('olio', 'problema', 'Temperatura dell\'olio', 'L\'olio ha raggiunto ' + fmt(this.olioMax, 0) + ' °C: troppo. Evita sforzi e controlla il livello.'));
    // Minimo.
    if (this.minimo.length >= 20) {
      const m = media(this.minimo);
      const sd = Math.sqrt(media(this.minimo.map(x => (x - m) ** 2)));
      out.push(sd > 80 ? voce('minimo', 'attenzione', 'Regolarità del minimo', 'Al minimo i giri oscillano di ±' + fmt(sd, 0) + ': minimo irregolare (corpo farfallato sporco, perdite d\'aria, candele).')
        : voce('minimo', 'ok', 'Regolarità del minimo', 'Minimo stabile a circa ' + fmt(m, 0) + ' giri (±' + fmt(sd, 0) + ').'));
    }
    return out;
  }
}

function voce(id, livello, titolo, testo) { return { id, livello, titolo, testo }; }
const fmt = (v, d = 1) => v.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const segno = v => (v > 0 ? '+' : '') + fmt(v, 1);

// Valuta il test di avviamento: tensione a riposo, minima durante l'avviamento e dopo.
export function valutaAvviamento(campioni) {
  if (campioni.length < 5) return { esito: 'nessuno', testo: 'Troppe poche letture: riprova.' };
  const primi = campioni.slice(0, Math.min(5, campioni.length)).map(c => c.v).sort((a, b) => a - b);
  const riposo = primi[Math.floor(primi.length / 2)];
  let minimo = Infinity, iMin = 0;
  campioni.forEach((c, i) => { if (c.v < minimo) { minimo = c.v; iMin = i; } });
  const dopo = campioni.slice(-5).reduce((s, c) => s + c.v, 0) / Math.min(5, campioni.length);
  if (riposo - minimo < 0.6) return { riposo, minimo, dopo, esito: 'nessuno', testo: 'Non ho visto l\'avviamento: avvia il motore dopo aver premuto «Avvia test».' };
  const valuta = minimo >= 10.0 ? ['ok', 'Batteria in buona salute: durante l\'avviamento è scesa solo a ' + fmt(minimo) + ' V.']
    : minimo >= 9.6 ? ['attenzione', 'Batteria sufficiente ma non al massimo: è scesa a ' + fmt(minimo) + ' V. Con il freddo potrebbe faticare.']
      : ['problema', 'Batteria debole: è scesa a ' + fmt(minimo) + ' V. Falla controllare o sostituire prima che ti lasci a piedi.'];
  const ricarica = dopo >= 13.2 ? ' Dopo l\'avviamento l\'alternatore carica (' + fmt(dopo) + ' V).' : dopo > riposo ? '' : ' Dopo l\'avviamento la tensione non sale (' + fmt(dopo) + ' V): controlla l\'alternatore.';
  return { riposo, minimo, dopo, durataMs: campioni[iMin].t - campioni[0].t, esito: valuta[0], testo: valuta[1] + ricarica };
}
