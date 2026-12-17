/* ==========================================================================
   bots.js – Bot-Charaktere
   Jeder Bot hat eine Persönlichkeit mit Zahlenwerten, die seine Entscheidungen
   und sein Tempo bestimmen. Die Persönlichkeit ändert NIE die Karten –
   nur, wie der Bot mit seinen Karten umgeht.
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = (root.NC = root.NC || {});
  const Rng = NC.Rng;

  const NAMES = ['Klaus', 'Mira', 'Jens', 'Svetlana', 'Ole', 'Fatma', 'Lorenzo', 'Greta', 'Hank', 'Yuki',
    'Bodo', 'Ines', 'Dragan', 'Lotte', 'Raúl', 'Henrike', 'Tobi', 'Aylin', 'Gustav', 'Noor', 'Wim', 'Carla',
    'Mats', 'Babette', 'Kemal', 'Frieda', 'Sergej', 'Romy', 'Pit', 'Dörte'];

  /* ----- Poker -----
     tight:  wie wählerisch bei Starthänden (0 locker – 1 sehr eng)
     aggr:   Neigung zu setzen/erhöhen statt mitzugehen
     bluff:  Bluff-Frequenz
     sticky: "Calling Station" – geht zu oft mit
     trap:   Slowplay mit Monsterhänden
     skill:  Genauigkeit der Einschätzung (Rauschen, Gegner-Range-Lesen)
     tilt:   wie stark Verluste die Spielweise verschlechtern
     think:  [Mittel, Streuung] Bedenkzeit in ms                          */
  const POKER_TYPES = [
    { id: 'fels', label: 'Der Fels', trait: 'Spielt nur Premiumhände', color: '#8a9aa6',
      tight: 0.85, aggr: 0.35, bluff: 0.03, sticky: 0.1, trap: 0.15, skill: 0.6, tilt: 0.1, think: [2300, 700],
      lines: { win: ['Geduld zahlt sich aus.', 'Hab ich doch gesagt.'], fold: ['Zu riskant.'], bluff: [] } },
    { id: 'hai', label: 'Der Hai', trait: 'Tight-aggressiv, liest Gegner', color: '#3fa7b5',
      tight: 0.62, aggr: 0.75, bluff: 0.14, sticky: 0.05, trap: 0.25, skill: 0.95, tilt: 0.05, think: [1700, 600],
      lines: { win: ['Danke für die Spende.', 'Gut gespielt – von mir.'], fold: ['Nice hand.'], bluff: ['Willst du das wirklich sehen?'] } },
    { id: 'zocker', label: 'Der Zocker', trait: 'Leichtsinnig, blufft ständig', color: '#e0623a',
      tight: 0.12, aggr: 0.9, bluff: 0.38, sticky: 0.3, trap: 0.05, skill: 0.45, tilt: 0.5, think: [700, 300],
      lines: { win: ['YES! Ganz oder gar nicht!', 'Wer nicht wagt…'], fold: ['Pff, nächste.'], bluff: ['All in, Baby!', 'Langweilig hier.'] } },
    { id: 'station', label: 'Die Neugierige', trait: 'Muss jede Karte sehen', color: '#c79b3b',
      tight: 0.3, aggr: 0.2, bluff: 0.05, sticky: 0.75, trap: 0.1, skill: 0.35, tilt: 0.2, think: [1300, 500],
      lines: { win: ['Ich wusste, du blufft!'], fold: ['Na gut…'], bluff: [] } },
    { id: 'gruebler', label: 'Der Grübler', trait: 'Denkt sehr lange nach', color: '#7d6bb5',
      tight: 0.55, aggr: 0.5, bluff: 0.1, sticky: 0.15, trap: 0.3, skill: 0.8, tilt: 0.15, think: [4200, 1600],
      lines: { win: ['Hmm. Wie berechnet.'], fold: ['Ich… nein. Fold.'], bluff: [] } },
    { id: 'anfaenger', label: 'Der Anfänger', trait: 'Überschätzt jedes Paar', color: '#6fae5b',
      tight: 0.25, aggr: 0.4, bluff: 0.12, sticky: 0.45, trap: 0.02, skill: 0.15, tilt: 0.35, think: [1100, 900],
      lines: { win: ['Echt jetzt? Ich hab gewonnen?', 'Anfängerglück!'], fold: ['Was war nochmal ein Flush?'], bluff: ['Ähm… erhöhen?'] } },
    { id: 'hitzkopf', label: 'Der Hitzkopf', trait: 'Tiltet nach Verlusten', color: '#c8323c',
      tight: 0.5, aggr: 0.65, bluff: 0.16, sticky: 0.25, trap: 0.1, skill: 0.6, tilt: 0.95, think: [1000, 400],
      lines: { win: ['Na endlich!'], fold: ['Immer diese Karten!'], bluff: ['Jetzt reicht\'s!'] } },
    { id: 'fuchs', label: 'Der Fuchs', trait: 'Slowplay & Fallen', color: '#d98a2b',
      tight: 0.5, aggr: 0.55, bluff: 0.2, sticky: 0.1, trap: 0.7, skill: 0.85, tilt: 0.1, think: [2000, 900],
      lines: { win: ['Überraschung.', 'Die Falle war gestellt.'], fold: ['Dieses Mal nicht.'], bluff: ['Check… oder doch nicht.'] } }
  ];

  /* ----- Blackjack -----
     accuracy: Wahrscheinlichkeit, der Basisstrategie zu folgen
     betStyle: flat | martingale | parlay | gut | kelly-ish(counter)
     insurance: Wahrscheinlichkeit, Versicherung zu nehmen
     timid:    steht schon bei harten 12–16 gegen alles (Angst vorm Bust)     */
  const BJ_TYPES = [
    { id: 'profi', label: 'Die Profi', trait: 'Perfekte Basisstrategie', color: '#3fa7b5',
      accuracy: 0.99, betStyle: 'counter', insurance: 0.0, timid: 0, think: [1300, 400],
      lines: { win: ['Mathe.'], lose: ['Varianz.'] } },
    { id: 'zocker', label: 'Der Zocker', trait: 'Verdoppelt nach Verlust', color: '#e0623a',
      accuracy: 0.7, betStyle: 'martingale', insurance: 0.5, timid: 0, think: [600, 250],
      lines: { win: ['Läuft!', 'Doppelt oder nichts!'], lose: ['Nächstes Mal verdoppel ich!'] } },
    { id: 'angsthase', label: 'Der Vorsichtige', trait: 'Hat Angst vorm Überkaufen', color: '#8a9aa6',
      accuracy: 0.55, betStyle: 'flat', insurance: 0.8, timid: 0.85, think: [2200, 700],
      lines: { win: ['Puh.'], lose: ['Ich hätte nicht…'] } },
    { id: 'glueck', label: 'Das Glückskind', trait: 'Erhöht bei Siegesserie', color: '#c79b3b',
      accuracy: 0.8, betStyle: 'parlay', insurance: 0.3, timid: 0.1, think: [1100, 400],
      lines: { win: ['Heute ist mein Tag!'], lose: ['Glück macht Pause.'] } },
    { id: 'bauch', label: 'Der Bauchspieler', trait: 'Entscheidet nach Gefühl', color: '#7d6bb5',
      accuracy: 0.45, betStyle: 'gut', insurance: 0.4, timid: 0.2, think: [1700, 1100],
      lines: { win: ['Hab ich im Gefühl gehabt!'], lose: ['Bauch sagt: weiter!'] } },
    { id: 'tourist', label: 'Der Tourist', trait: 'Erstes Mal im Casino', color: '#6fae5b',
      accuracy: 0.6, betStyle: 'flat', insurance: 0.6, timid: 0.3, think: [2500, 1200],
      lines: { win: ['Wie cool ist das denn!'], lose: ['Oh. Okay.'] } }
  ];

  let nameBag = [];
  function nextName(taken) {
    if (!nameBag.length) nameBag = Rng.secureShuffle(NAMES.slice());
    let n = nameBag.pop();
    let guard = 0;
    while (taken && taken.has(n) && guard++ < 40) { if (!nameBag.length) nameBag = Rng.secureShuffle(NAMES.slice()); n = nameBag.pop(); }
    return n;
  }

  /** Erzeugt einen Bot; leichte zufällige Abweichung, damit kein Bot exakt gleich spielt */
  function make(kind, taken, forcedTypeId) {
    const types = kind === 'poker' ? POKER_TYPES : BJ_TYPES;
    let type = forcedTypeId ? types.find(t => t.id === forcedTypeId) : null;
    if (!type) type = Rng.pick(types);
    const jitter = v => Math.min(1, Math.max(0, v + (Rng.secureFloat() - 0.5) * 0.12));
    const p = Object.assign({}, type);
    ['tight', 'aggr', 'bluff', 'sticky', 'trap', 'skill', 'tilt', 'accuracy'].forEach(k => { if (k in p) p[k] = jitter(p[k]); });
    p.tiltLevel = 0; // 0..1 aktueller Frust
    return { name: nextName(taken), personality: p };
  }

  /** Realistische Bedenkzeit: normalverteilt, schwere Entscheidungen dauern länger */
  function thinkTime(p, difficulty, speedMul) {
    const [mean, sd] = p.think;
    let t = Rng.gauss(mean, sd) * (0.6 + 0.8 * (difficulty || 0.5));
    if (p.tiltLevel > 0.5) t *= 0.6; // Frust = schnelle Entscheidungen
    t = Math.max(350, Math.min(t, 9000));
    return t * speedMul;
  }

  function say(p, key) {
    const arr = p.lines && p.lines[key];
    if (!arr || !arr.length) return null;
    return Rng.pick(arr);
  }

  NC.Bots = { POKER_TYPES, BJ_TYPES, make, thinkTime, say };
})(typeof window !== 'undefined' ? window : globalThis);
