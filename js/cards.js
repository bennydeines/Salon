/* ==========================================================================
   cards.js – Kartenmodell, Decks/Shoe, Poker-Handbewertung, Equity
   Karte = Integer 0..51  ->  rank = c >> 2 (0 = 2 ... 12 = Ass), suit = c & 3
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = (root.NC = root.NC || {});
  const Rng = NC.Rng;

  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const SUITS = ['♠', '♥', '♦', '♣'];
  const SUIT_NAMES = ['spades', 'hearts', 'diamonds', 'clubs'];

  const rankOf = c => c >> 2;
  const suitOf = c => c & 3;
  const label = c => RANKS[rankOf(c)] + SUITS[suitOf(c)];
  const isRed = c => suitOf(c) === 1 || suitOf(c) === 2;

  function freshDeck() { const d = new Array(52); for (let i = 0; i < 52; i++) d[i] = i; return d; }

  /** Poker-Deck: 52 Karten, vor jeder Hand komplett neu & kryptografisch gemischt */
  class Deck {
    constructor() { this.cards = Rng.secureShuffle(freshDeck()); this.pos = 0; }
    draw() { return this.cards[this.pos++]; }
    burn() { this.pos++; }
  }

  /** Blackjack-Shoe mit n Decks und Schneidekarte (realistische Penetration) */
  class Shoe {
    constructor(decks, penetration) {
      this.decks = decks; this.penetration = penetration || 0.75;
      this.shuffle();
    }
    shuffle() {
      const all = [];
      for (let d = 0; d < this.decks; d++) for (let i = 0; i < 52; i++) all.push(i);
      this.cards = Rng.secureShuffle(all);
      this.pos = 0;
      // Schneidekarte leicht variierend platzieren – wie ein echter Dealer
      const pen = this.penetration + (Rng.secureFloat() - 0.5) * 0.06;
      this.cutAt = Math.floor(this.cards.length * pen);
      this.pos = 1; // erste Karte wird "verbrannt"
      this.justShuffled = true;
    }
    needsShuffle() { return this.pos >= this.cutAt; }
    draw() { if (this.pos >= this.cards.length) this.shuffle(); return this.cards[this.pos++]; }
    remainingRatio() { return 1 - this.pos / this.cards.length; }
  }

  /* -------------------- Poker-Bewertung (5–7 Karten) -------------------- */
  const HAND_NAMES = ['Höchste Karte', 'Paar', 'Zwei Paare', 'Drilling', 'Straße', 'Flush', 'Full House', 'Vierling', 'Straight Flush'];
  const rc = new Int8Array(13);
  const sMask = new Int32Array(4);
  const sCnt = new Int8Array(4);

  function straightHigh(mask) {
    const m = (mask << 1) | ((mask >> 12) & 1); // Ass zusätzlich als "1"
    for (let h = 13; h >= 4; h--) if (((m >> (h - 4)) & 31) === 31) return h - 1;
    return -1;
  }
  function topBits(mask, n) {
    const out = [];
    for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r);
    return out;
  }
  function enc(cat, k) {
    return (cat << 20) | ((k[0] || 0) << 16) | ((k[1] || 0) << 12) | ((k[2] || 0) << 8) | ((k[3] || 0) << 4) | (k[4] || 0);
  }

  /** Liefert eine Zahl – größer = besser. Funktioniert für 5, 6 oder 7 Karten. */
  function evaluate(cards) {
    rc.fill(0); sMask.fill(0); sCnt.fill(0);
    let rankMask = 0;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i], r = c >> 2, s = c & 3;
      rc[r]++; sMask[s] |= 1 << r; sCnt[s]++; rankMask |= 1 << r;
    }
    // Flush / Straight Flush (bei 7 Karten schließen Flush und Full House/Vierling sich aus)
    for (let s = 0; s < 4; s++) {
      if (sCnt[s] >= 5) {
        const sf = straightHigh(sMask[s]);
        if (sf >= 0) return enc(8, [sf]);
        return enc(5, topBits(sMask[s], 5));
      }
    }
    let quad = -1; const trips = [], pairs = [];
    for (let r = 12; r >= 0; r--) {
      if (rc[r] === 4) quad = r;
      else if (rc[r] === 3) trips.push(r);
      else if (rc[r] === 2) pairs.push(r);
    }
    if (quad >= 0) return enc(7, [quad, topBits(rankMask & ~(1 << quad), 1)[0]]);
    if (trips.length && (trips.length > 1 || pairs.length)) {
      const p = Math.max(trips.length > 1 ? trips[1] : -1, pairs.length ? pairs[0] : -1);
      return enc(6, [trips[0], p]);
    }
    const st = straightHigh(rankMask);
    if (st >= 0) return enc(4, [st]);
    if (trips.length) return enc(3, [trips[0]].concat(topBits(rankMask & ~(1 << trips[0]), 2)));
    if (pairs.length >= 2) {
      const k = topBits(rankMask & ~(1 << pairs[0]) & ~(1 << pairs[1]), 1);
      return enc(2, [pairs[0], pairs[1], k[0]]);
    }
    if (pairs.length === 1) return enc(1, [pairs[0]].concat(topBits(rankMask & ~(1 << pairs[0]), 3)));
    return enc(0, topBits(rankMask, 5));
  }

  function handName(score) {
    const cat = score >> 20;
    if (cat === 8 && ((score >> 16) & 15) === 12) return 'Royal Flush';
    return HAND_NAMES[cat];
  }

  /** Beste 5 aus 7 (nur für Showdown-Hervorhebung, daher Brute Force ok) */
  function bestFive(cards) {
    let best = -1, bestSet = null;
    const n = cards.length;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const five = cards.filter((_, i) => i !== a && i !== b);
      if (n === 7) { const s = evaluate(five); if (s > best) { best = s; bestSet = five; } }
    }
    if (n !== 7) return cards.slice(0, 5);
    return bestSet;
  }

  /**
   * Monte-Carlo-Equity: Gewinnwahrscheinlichkeit (Splits anteilig) gegen nOpp Zufallshände.
   * Nur für Bot-Entscheidungen. Nutzt FastRng – hat keinen Einfluss auf das echte Deck.
   */
  const _rem = new Int8Array(52);
  function equity(hole, board, nOpp, iters, rng) {
    nOpp = Math.max(1, nOpp);
    const known = hole.concat(board);
    const rest = [];
    for (let i = 0; i < 52; i++) _rem[i] = 1;
    for (const c of known) _rem[c] = 0;
    for (let i = 0; i < 52; i++) if (_rem[i]) rest.push(i);
    const needBoard = 5 - board.length;
    const need = needBoard + nOpp * 2;
    const deck = rest.slice();
    const mine = new Array(7), opp = new Array(7);
    let total = 0;
    for (let it = 0; it < iters; it++) {
      // partielles Fisher-Yates: nur so viele Karten mischen wie gebraucht
      for (let i = 0; i < need; i++) {
        const j = i + rng.int(deck.length - i);
        const t = deck[i]; deck[i] = deck[j]; deck[j] = t;
      }
      let k = 0;
      const fullBoard = board.slice();
      for (let i = 0; i < needBoard; i++) fullBoard.push(deck[k++]);
      mine.length = 0; mine.push(hole[0], hole[1], ...fullBoard);
      const myScore = evaluate(mine);
      let best = true, ties = 0;
      for (let o = 0; o < nOpp; o++) {
        opp.length = 0; opp.push(deck[k++], deck[k++], ...fullBoard);
        const s = evaluate(opp);
        if (s > myScore) { best = false; break; }
        if (s === myScore) ties++;
      }
      if (best) total += 1 / (ties + 1);
    }
    return total / iters;
  }

  /* -------------------- Blackjack-Werte -------------------- */
  function bjCardValue(c) { const r = rankOf(c); if (r === 12) return 11; if (r >= 8) return 10; return r + 2; }
  function bjValue(cards) {
    let total = 0, aces = 0;
    for (const c of cards) { const v = bjCardValue(c); total += v; if (v === 11) aces++; }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    return { total, soft: aces > 0 };
  }
  const isBlackjack = cards => cards.length === 2 && bjValue(cards).total === 21;

  NC.Cards = {
    RANKS, SUITS, SUIT_NAMES, rankOf, suitOf, label, isRed, Deck, Shoe,
    evaluate, handName, bestFive, equity, bjCardValue, bjValue, isBlackjack
  };
})(typeof window !== 'undefined' ? window : globalThis);
