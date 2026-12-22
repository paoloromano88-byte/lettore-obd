// Collegamento fisico con l'adattatore: Bluetooth LE (Web Bluetooth) o USB (Web Serial).
import { registra, testoErrore } from './registro.js?v=3.4.1';

// Servizi usati dagli adattatori ELM327 BLE più diffusi (UUID completi: Bluefy non accetta le forme brevi).
const breve = n => '0000' + n + '-0000-1000-8000-00805f9b34fb';
export const SERVIZI_BLE = [breve('fff0'), breve('ffe0'), breve('18f0'), 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'];

export class TrasportoBLE {
  constructor() { this.tipo = 'bluetooth'; this.passo = ''; }

  async scegliDispositivo() {
    registra("Passo 1: apro l'elenco dei dispositivi Bluetooth");
    const inizio = Date.now();
    try {
      return await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVIZI_BLE });
    } catch (e) {
      registra('Elenco di tutti i dispositivi non riuscito: ' + testoErrore(e));
      // Se l'errore arriva subito non è stato l'utente ad annullare: riprovo filtrando per servizio.
      if ((e && e.name === 'NotFoundError') || Date.now() - inizio > 1500) throw e;
      registra('Passo 1 bis: riprovo cercando solo gli adattatori OBD');
      return await navigator.bluetooth.requestDevice({
        filters: SERVIZI_BLE.map(s => ({ services: [s] })), optionalServices: SERVIZI_BLE
      });
    }
  }

  async connetti() {
    this.passo = 'scelta del dispositivo';
    this.dispositivo = await this.scegliDispositivo();
    this.dispositivo.addEventListener('gattserverdisconnected', () => {
      if (!this.chiuso && this.onDisconnesso) this.onDisconnesso();
    });
    await this.apri();
    return this.dispositivo.name || 'Adattatore';
  }

  async apri() {
    registra('Passo 2: collegamento a «' + (this.dispositivo.name || 'senza nome') + '» (id ' + this.dispositivo.id + ')');
    this.passo = 'collegamento Bluetooth';
    const server = await this.dispositivo.gatt.connect();
    registra('Passo 3: collegato, cerco i servizi');
    this.passo = 'ricerca dei servizi';
    let servizi = [];
    try { servizi = await server.getPrimaryServices(); }
    catch (e) { registra('Elenco completo dei servizi non disponibile: ' + testoErrore(e)); }
    if (!servizi.length) {
      for (const s of SERVIZI_BLE) {
        try { servizi.push(await server.getPrimaryService(s)); }
        catch (e) { registra('Servizio ' + s.slice(0, 8) + ' assente'); }
      }
    }
    registra('Servizi trovati: ' + (servizi.map(s => s.uuid).join(', ') || 'nessuno'));
    this.passo = 'ricerca del canale dati';
    this.rx = null; this.tx = null;
    for (const s of servizi) {
      let caratteristiche;
      try { caratteristiche = await s.getCharacteristics(); }
      catch (e) { registra('Caratteristiche di ' + s.uuid + ' non leggibili: ' + testoErrore(e)); continue; }
      for (const c of caratteristiche) {
        const pr = c.properties;
        registra('  ' + c.uuid + ' [' + ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'].filter(k => pr[k]).join(' ') + ']');
      }
      const rx = caratteristiche.find(c => c.properties.notify || c.properties.indicate);
      const tx = caratteristiche.find(c => c.properties.write || c.properties.writeWithoutResponse);
      if (rx && tx) {
        this.rx = rx; this.tx = tx;
        registra('Uso il servizio ' + s.uuid + ' — ricezione ' + rx.uuid + ', invio ' + tx.uuid);
        break;
      }
    }
    if (!this.rx) throw new Error("Sull'adattatore non ho trovato il canale dei dati. Mandami il Registro.");
    const decodificatore = new TextDecoder();
    this.rx.addEventListener('characteristicvaluechanged', e => this.onDati && this.onDati(decodificatore.decode(e.target.value)));
    this.passo = 'attivazione delle notifiche';
    await this.rx.startNotifications();
    registra("Passo 4: notifiche attive, parlo con l'adattatore");
    this.passo = '';
  }

  // Riaggancia lo stesso adattatore senza mostrare di nuovo l'elenco.
  async riconnetti() { await this.apri(); }

  async invia(testo) {
    const byte = new TextEncoder().encode(testo);
    for (let i = 0; i < byte.length; i += 20) {
      const pezzo = byte.slice(i, i + 20);
      if (this.tx.properties.write) await this.tx.writeValue(pezzo);
      else await this.tx.writeValueWithoutResponse(pezzo);
    }
  }

  disconnetti() {
    this.chiuso = true;
    if (this.dispositivo && this.dispositivo.gatt.connected) this.dispositivo.gatt.disconnect();
  }
}

export class TrasportoSeriale {
  constructor(baud) { this.tipo = 'usb'; this.baud = baud || 38400; this.passo = ''; }
  async connetti() {
    this.passo = 'scelta della porta USB';
    this.porta = await navigator.serial.requestPort();
    this.passo = 'apertura della porta';
    await this.porta.open({ baudRate: this.baud });
    registra('Porta USB aperta a ' + this.baud + ' baud');
    this.scrittore = this.porta.writable.getWriter();
    this.leggi();
    this.passo = '';
    return 'Adattatore USB';
  }
  async leggi() {
    const lettore = this.porta.readable.getReader();
    this.lettore = lettore;
    const dec = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await lettore.read();
        if (done) break;
        if (this.onDati) this.onDati(dec.decode(value));
      }
    } catch (e) { registra('Lettura USB interrotta: ' + testoErrore(e)); }
    finally { try { lettore.releaseLock(); } catch (e) { /* già rilasciato */ } }
    if (!this.chiuso && this.onDisconnesso) this.onDisconnesso();
  }
  async invia(testo) { await this.scrittore.write(new TextEncoder().encode(testo)); }
  async disconnetti() {
    this.chiuso = true;
    try { await this.lettore.cancel(); } catch (e) { /* niente */ }
    try { this.scrittore.releaseLock(); } catch (e) { /* niente */ }
    try { await this.porta.close(); } catch (e) { /* niente */ }
  }
}
