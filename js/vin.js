// Decodifica del numero di telaio (VIN, 17 caratteri).

const COSTRUTTORI = {
  ZFA: 'Fiat', ZFC: 'Fiat (veicoli commerciali)', ZAR: 'Alfa Romeo', ZLA: 'Lancia', ZFF: 'Ferrari',
  ZAM: 'Maserati', ZHW: 'Lamborghini', ZCF: 'Iveco', ZDM: 'Ducati', ZAP: 'Piaggio', ZD4: 'Aprilia',
  ZGU: 'Moto Guzzi', ZJN: 'Jeep (prodotta in Italia)', ZAC: 'Jeep / Fiat (prodotta in Italia)',
  WVW: 'Volkswagen', WV1: 'Volkswagen veicoli commerciali', WV2: 'Volkswagen veicoli commerciali',
  WAU: 'Audi', WUA: 'Audi Sport', TRU: 'Audi (Ungheria)', WBA: 'BMW', WBS: 'BMW M', WBY: 'BMW i',
  WMW: 'Mini', WDB: 'Mercedes-Benz', WDD: 'Mercedes-Benz', W1K: 'Mercedes-Benz', W1N: 'Mercedes-Benz (SUV)',
  WDC: 'Mercedes-Benz (SUV)', W1V: 'Mercedes-Benz veicoli commerciali', WME: 'smart', WP0: 'Porsche',
  WP1: 'Porsche (SUV)', WF0: 'Ford (Germania)', W0L: 'Opel', W0V: 'Opel', VF1: 'Renault', VF3: 'Peugeot',
  VF7: 'Citroën', VR3: 'Peugeot', VR7: 'Citroën', VR1: 'DS Automobiles', VXK: 'Opel / DS (Stellantis)',
  UU1: 'Dacia', VSS: 'SEAT', VSX: 'Opel (Spagna)', TMB: 'Škoda', SAL: 'Land Rover', SAJ: 'Jaguar',
  SCC: 'Lotus', SJN: 'Nissan (Regno Unito)', SB1: 'Toyota (Regno Unito)', VNK: 'Toyota (Francia)',
  JTD: 'Toyota', JTE: 'Toyota', JTN: 'Toyota', JTH: 'Lexus', JN1: 'Nissan', JMZ: 'Mazda', JHM: 'Honda',
  JSA: 'Suzuki', TSM: 'Suzuki (Ungheria)', JMB: 'Mitsubishi', JF1: 'Subaru', KMH: 'Hyundai',
  TMA: 'Hyundai (Repubblica Ceca)', NLH: 'Hyundai (Turchia)', KNA: 'Kia', KNE: 'Kia', U5Y: 'Kia (Slovacchia)',
  YV1: 'Volvo', YS3: 'Saab', LRW: 'Tesla (Cina)', '5YJ': 'Tesla', XP7: 'Tesla (Germania)',
  '1FA': 'Ford (USA)', '1G1': 'Chevrolet', '1C4': 'Chrysler / Jeep', LSJ: 'MG (Cina)', LGX: 'BYD',
  VSK: 'Nissan (Spagna)', NM0: 'Ford (Turchia)', VF8: 'Matra', SUU: 'Solaris', TK9: 'SOR'
};

const PAESI = [
  ['A', 'H', 'Africa'], ['J', 'J', 'Giappone'], ['K', 'K', 'Corea del Sud'], ['L', 'L', 'Cina'],
  ['M', 'M', 'India / Asia'], ['N', 'N', 'Turchia / Asia'], ['P', 'R', 'Asia'], ['S', 'S', 'Regno Unito'],
  ['T', 'T', 'Europa centrale'], ['U', 'U', 'Europa (Romania, Slovacchia…)'], ['V', 'V', 'Francia / Spagna'],
  ['W', 'W', 'Germania'], ['X', 'X', 'Russia / Europa orientale'], ['Y', 'Y', 'Svezia / Finlandia'],
  ['Z', 'Z', 'Italia'], ['1', '5', 'Stati Uniti'], ['2', '2', 'Canada'], ['3', '3', 'Messico'],
  ['6', '6', 'Australia'], ['7', '7', 'Nuova Zelanda'], ['8', '9', 'Sud America']
];

const ANNI = 'ABCDEFGHJKLMNPRSTVWXY123456789';

// Mercedes-Benz: le cifre 4–6 sono la serie; la 10ª cifra NON è l'anno modello sulle auto europee.
const SERIE_MERCEDES = {
  '176': 'Classe A (W176, 2012–2018)', '177': 'Classe A (W177, dal 2018)', '246': 'Classe B (W246, 2011–2018)',
  '247': 'Classe B (W247, dal 2019)', '117': 'CLA (C117, 2013–2019)', '118': 'CLA (C118, dal 2019)',
  '156': 'GLA (X156, 2014–2020)', '204': 'Classe C (W204, 2007–2014)', '205': 'Classe C (W205, 2014–2021)',
  '212': 'Classe E (W212, 2009–2016)', '213': 'Classe E (W213, 2016–2023)', '169': 'Classe A (W169, 2004–2012)',
  '245': 'Classe B (W245, 2005–2011)'
};

export function decodificaVIN(vin) {
  if (!vin || vin.length !== 17) return null;
  const wmi = vin.slice(0, 3);
  const p = vin[0];
  const paese = (PAESI.find(([a, b]) => p >= a && p <= b) || [, , 'sconosciuto'])[2];
  const costruttore = COSTRUTTORI[wmi] || COSTRUTTORI[wmi.slice(0, 2) + vin[2]] || 'non in elenco (' + wmi + ')';
  // Anno modello: il codice si ripete ogni 30 anni; si sceglie l'anno più recente non oltre l'anno prossimo.
  let anno = null;
  const i = ANNI.indexOf(vin[9]);
  if (i >= 0) {
    const limite = new Date().getFullYear() + 1;
    for (let a = 1980 + i; a <= limite; a += 30) anno = a;
  }
  let modello = '';
  if (/Mercedes/.test(costruttore)) { modello = SERIE_MERCEDES[vin.slice(3, 6)] || ''; anno = null; }
  return { wmi, paese, costruttore, anno, modello, seriale: vin.slice(11) };
}
