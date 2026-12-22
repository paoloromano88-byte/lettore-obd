# Lettore OBD

App web che legge i dati dell'auto da un adattatore **ELM327** inserito nella presa OBD-II:
Bluetooth LE (su iPhone con l'app **Bluefy**, su Android/computer con Chrome o Edge) oppure USB (Chrome/Edge sul computer).

## Funzioni
- **Cruscotto personalizzabile**: oltre 80 grandezze standard più valori calcolati (consumo istantaneo e medio, pressione turbo, coppia e potenza se disponibili, autonomia, costo del viaggio), ognuna con mini grafico.
- **Mappa e navigatore**: posizione dal vivo con direzione e strada fatta, viste Strade / Satellite / Notte, ricerca della destinazione, percorso con ora di arrivo e costo del carburante, indicazioni a voce in italiano con ricalcolo, modalità guida a schermo intero con i dati dell'auto, distributori / officine / parcheggi vicini, destinazioni recenti, apertura in Apple Mappe o Google Maps.
- **Grafici** in tempo reale fino a 4 grandezze, finestra da 30 s a 10 min.
- **Errori**: memorizzati, in osservazione e permanenti, con descrizione in italiano, **urgenza, se si può guidare, cause probabili e cosa fare**, fermo immagine, ricerca online, condivisione e cancellazione.
- **Tutte le centraline** (auto con CAN, per esempio Mercedes Classe A W176): cerca le centraline che rispondono (cambio, ABS, airbag, quadro, clima…) e ne legge nome, codici ricambio, versioni e codici di errore con i servizi standard UDS e KWP2000. Solo lettura: nessuna cancellazione, codifica o comando.
- **Pronta per la revisione?**: spia, errori, test di autodiagnosi, km dalla cancellazione dei codici e batteria, con un verdetto (pronta, quasi, non ancora).
- **Storico delle diagnosi**: ogni lettura degli errori resta salvata e l'app segnala gli errori nuovi o spariti rispetto alla volta prima.
- **Filtro antiparticolato (diesel)**: avviso a schermo e a voce quando parte la rigenerazione e quando finisce, rigenerazioni interrotte, km medi tra due (serve la temperatura del filtro o dei gas di scarico).
- **Andamento della batteria**: tensione a riposo salvata a ogni collegamento a motore spento, grafico nelle settimane e avviso se cala.
- **Salute di motore e batteria**: batteria a riposo, ricarica dell'alternatore, miscela, termostato, minimo; **test della batteria all'avviamento**.
- **Auto**: telaio (VIN) decodificato, test di autodiagnosi per la revisione, contatori (km dalla cancellazione codici, contachilometri), dati della centralina.
- **Tutti i dati** che la centralina fornisce.
- **Prestazioni**: 0-50, 0-100, 60-100, 80-120, 400 m, frenata 100-0, **confronto prima/dopo** tra configurazioni e **registrazione veloce per il preparatore** (CSV).
- **Viaggi** salvati nel telefono, con consumo, costo e CO₂, GPS facoltativo, **mappa del percorso** colorata per velocità, consumo o giri (OpenStreetMap), esportazione CSV/GPX, **punteggio di guida** con consigli e **dove ho parcheggiato**.
- **Pieni e spese**: registro dei rifornimenti, consumo reale tra due pieni, correzione automatica della stima, **statistiche** del mese e dell'anno (km, carburante, manutenzione, CO₂).
- **Più auto**: ogni auto ha viaggi, pieni, manutenzione, prove e impostazioni suoi; riconoscimento dal numero di telaio.
- **Copia e ripristino** di tutti i dati in un file (per passare da iPhone a iPad o non perderli).
- **Referto PDF** per il meccanico: veicolo, codici di errore, fermo immagine, test di autodiagnosi, valori del motore, contatori e manutenzione.
- **Libretto di manutenzione**: scadenze a data e/o a km (tagliando, revisione, bollo, assicurazione, gomme…), storico con costi, avviso all'apertura, **scadenze nel Calendario dell'iPhone** (file .ics con promemoria); km dal contachilometri dell'auto o inseriti a mano.
- **Allarmi** (acqua, olio, giri, batteria, velocità) con suono e voce.
- **HUD** da riflettere sul parabrezza, **Terminale** per i comandi diretti.
- **Esploratore della centralina motore** (nel Terminale): cerca i dati «della casa» con la sola lettura UDS 22, osserva quali cambiano, li confronta con i dati noti, foto A/B e file da condividere.
- Lettura veloce (più PID per richiesta su CAN, con ripiego automatico), ricollegamento automatico, tema chiaro/scuro, funzionamento offline.
- **Prova senza auto**: simulatore completo.

## Struttura
`index.html`, `stile.css`, `sw.js` (offline) e i moduli in `js/`:
`app.js` (interfaccia e logica), `elm.js` (dialogo ELM327 e servizi OBD), `pid.js` (tabella PID), `dtc.js` (codici errore),
`vin.js` (telaio), `trasporti.js` (Bluetooth e USB), `demo.js` (simulatore), `archivio.js` (viaggi in IndexedDB), `grafico.js`, `registro.js`,
`mappa.js` (mappa dei viaggi), `referto.js` (PDF), `manutenzione.js` (libretto), `profili.js` (più auto), `rifornimenti.js`, `statistiche.js`,
`salute.js` (controlli e test batteria), `guida.js` (punteggio), `consigli.js` (consigli sui codici), `preparatore.js` (registrazione e confronto), `navigatore.js` (mappa dal vivo e navigatore), `centraline.js` (ricerca e lettura di tutte le centraline), `controlli.js` (revisione, storico diagnosi, batteria, calendario), `dpf.js` (rigenerazione del filtro antiparticolato), `esploratore.js` (dati della casa della centralina motore).
Librerie incluse in `lib/` (con le loro licenze): Leaflet 1.9.4 e jsPDF 2.5.2.

Servizi esterni usati solo dalla mappa: tessere OpenStreetMap, Esri (satellite) e CARTO (notte), ricerca Nominatim, percorsi OSRM, luoghi Overpass.

Nessun server proprio e nessuna compilazione: si pubblica così com'è (GitHub Pages). La pagina va aperta da `https://`.

L'app legge soltanto: non modifica le centraline, non le codifica e non comanda luci, clima o altri dispositivi.

Non usare il telefono mentre si guida.
