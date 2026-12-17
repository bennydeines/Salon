/* ==========================================================================
   blackjack-engine.js – Casino-Blackjack
   Regeln (einstellbar): 6-Deck-Shoe mit Schneidekarte, Dealer steht auf
   Soft 17 (oder H17), Blackjack 3:2, Peek bei Ass/10, Versicherung 2:1,
   Double auf beliebige 2 Karten, Double nach Split, Split bis 4 Hände,
   Split-Asse erhalten je 1 Karte, Late Surrender.
   io: emit, wait, humanBet, humanInsurance, humanAction, speedMul
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = (root.NC = root.NC || {});
  const { Cards, Rng, Bots } = NC;
  const { bjValue, bjCardValue, isBlackjack } = Cards;

  class StopSignal extends Error { constructor() { super('stopped'); this.stop = true; } }

  /* ---------- Basisstrategie (Multi-Deck, DAS, Late Surrender) ---------- */
  function basicStrategy(cards, up, o, h17) {
    const d = bjCardValue(up); // 2..11
    const { total, soft } = bjValue(cards);
    const two = cards.length === 2;
    if (two && o.canSplit && bjCardValue(cards[0]) === bjCardValue(cards[1])) {
      const v = bjCardValue(cards[0]);
      const split =
        v === 11 || v === 8 ||
        (v === 9 && d !== 7 && d !== 10 && d !== 11) ||
        (v === 7 && d <= 7) || (v === 6 && d <= 6) ||
        (v === 4 && (d === 5 || d === 6)) || ((v === 3 || v === 2) && d <= 7);
      if (split) return 'split';
    }
    if (two && o.canSurrender && !soft) {
      if (total === 16 && d >= 9) return 'surrender';
      if (total === 15 && d === 10) return 'surrender';
    }
    const dbl = a => (o.canDouble ? 'double' : a);
    if (soft) {
      if (total >= 20) return 'stand';
      if (total === 19) return (h17 && d === 6) ? dbl('stand') : 'stand';
      if (total === 18) { if (d >= 3 && d <= 6) return dbl('stand'); if (d === 2) return h17 ? dbl('stand') : 'stand'; if (d <= 8) return 'stand'; return 'hit'; }
      if (total === 17) return (d >= 3 && d <= 6) ? dbl('hit') : 'hit';
      if (total >= 15) return (d >= 4 && d <= 6) ? dbl('hit') : 'hit';
      return (d >= 5 && d <= 6) ? dbl('hit') : 'hit';
    }
    if (total >= 17) return 'stand';
    if (total >= 13) return d <= 6 ? 'stand' : 'hit';
    if (total === 12) return (d >= 4 && d <= 6) ? 'stand' : 'hit';
    if (total === 11) return (d === 11 && !h17) ? 'hit' : dbl('hit');
    if (total === 10) return d <= 9 ? dbl('hit') : 'hit';
    if (total === 9) return (d >= 3 && d <= 6) ? dbl('hit') : 'hit';
    return 'hit';
  }

  class BlackjackEngine {
    constructor(cfg, io) {
      this.cfg = cfg; this.io = io;
      this.shoe = new Cards.Shoe(cfg.decks || 6, 0.75);
      this.runningCount = 0;
      this.seats = cfg.players.map((p, i) => this.makeSeat(p, i));
      this.dealer = { cards: [] };
      this.round = 0; this.stopped = false;
      this.taken = new Set(this.seats.map(s => s.name));
      this.goalReached = false;
    }

    makeSeat(p, i) {
      const s = {
        id: i, name: p.name, isHuman: !!p.isHuman, slot: p.slot ?? null, p: p.personality || null,
        bankroll: this.cfg.bankroll, hands: [], insurance: 0, out: false, empty: false,
        lastBet: 0, streak: 0, lastNet: 0, startBankroll: this.cfg.bankroll, peak: this.cfg.bankroll
      };
      if (s.p) s.baseBet = this.cfg.minBet * Rng.pick([1, 1, 2, 2, 3, 5]);
      return s;
    }

    stop() { this.stopped = true; }
    check() { if (this.stopped) throw new StopSignal(); }
    async wait(ms) { this.check(); await this.io.wait(ms); this.check(); }

    trueCount() {
      const decksLeft = Math.max(0.5, (this.shoe.cards.length - this.shoe.pos) / 52);
      return this.runningCount / decksLeft;
    }
    see(c) { const v = bjCardValue(c); if (v >= 10) this.runningCount--; else if (v <= 6) this.runningCount++; }

    draw(faceDown) { const c = this.shoe.draw(); if (!faceDown) this.see(c); return c; }

    async run() {
      try {
        while (!this.stopped) {
          const humans = this.seats.filter(s => s.isHuman);
          if (humans.length && humans.every(s => s.bankroll < this.cfg.minBet)) {
            this.io.emit('gameOver', { result: 'lose', seats: this.seats, rounds: this.round });
            return 'lose';
          }
          await this.playRound();
        }
      } catch (e) { if (!e.stop) throw e; }
      return null;
    }

    active() { return this.seats.filter(s => !s.out && !s.empty && s.hands.length); }

    async playRound() {
      this.round++;
      if (this.shoe.needsShuffle()) {
        this.shoe.shuffle(); this.runningCount = 0;
        this.io.emit('shuffle', {});
        await this.wait(1600);
      }
      this.dealer.cards = []; this.dealer.holeHidden = true;
      for (const s of this.seats) { s.hands = []; s.insurance = 0; s.roundNet = 0; }
      this.io.emit('roundStart', { round: this.round, shoeLeft: this.shoe.remainingRatio(), cutAt: this.shoe.cutAt / this.shoe.cards.length });

      // ---- Bots kommen und gehen ----
      for (const s of this.seats) {
        if (s.isHuman) { s.out = s.bankroll < this.cfg.minBet; continue; }
        if (s.empty && this.cfg.refillBots && Rng.chance(0.5)) {
          const b = Bots.make('blackjack', this.taken); this.taken.add(b.name);
          Object.assign(s, this.makeSeat({ name: b.name, personality: b.personality }, s.id));
          this.io.emit('seatJoin', { seat: s.id });
        }
      }

      // ---- Einsätze ----
      const humanBets = [];
      for (const s of this.seats) {
        if (s.empty || s.out) continue;
        if (s.isHuman) {
          humanBets.push(this.io.humanBet(s, { min: this.cfg.minBet, max: Math.min(this.cfg.maxBet, s.bankroll), last: s.lastBet }).then(amount => {
            this.placeBet(s, amount);
          }));
        }
      }
      this.io.emit('betting', {});
      // Bots setzen nacheinander mit kleinen Pausen, während Menschen wählen
      for (const s of this.seats) {
        if (s.isHuman || s.empty || s.out) continue;
        await this.wait(Bots.thinkTime(s.p, 0.2, this.io.speedMul) * 0.5);
        this.placeBet(s, this.botBet(s));
      }
      await Promise.all(humanBets);
      this.check();
      const players = this.active();
      if (!players.length) { await this.wait(300); return; }
      await this.wait(300);

      // ---- Austeilen ----
      for (let r = 0; r < 2; r++) {
        for (const s of players) {
          const c = this.draw(false); s.hands[0].cards.push(c);
          this.io.emit('deal', { seat: s.id, hand: 0, card: c });
          await this.wait(220);
        }
        const faceDown = r === 1;
        const c = this.draw(faceDown); this.dealer.cards.push(c);
        this.io.emit('dealerDeal', { card: c, faceDown });
        await this.wait(260);
      }
      const up = this.dealer.cards[0];
      const upV = bjCardValue(up);
      const dealerBJ = isBlackjack(this.dealer.cards);

      // ---- Versicherung ----
      if (upV === 11) {
        this.io.emit('insuranceOffer', {});
        const asks = [];
        for (const s of players) {
          const cost = Math.floor(s.hands[0].bet / 2);
          if (cost <= 0 || s.bankroll < cost) continue;
          if (s.isHuman) asks.push(this.io.humanInsurance(s, { cost }).then(yes => { if (yes) this.takeInsurance(s, cost); }));
        }
        for (const s of players) {
          if (s.isHuman) continue;
          const cost = Math.floor(s.hands[0].bet / 2);
          if (cost <= 0 || s.bankroll < cost) continue;
          await this.wait(Bots.thinkTime(s.p, 0.3, this.io.speedMul) * 0.6);
          const take = s.p.betStyle === 'counter' ? this.trueCount() >= 3 : Rng.chance(s.p.insurance);
          if (take) this.takeInsurance(s, cost);
        }
        await Promise.all(asks);
        this.check();
        await this.wait(400);
      }

      // ---- Peek ----
      if (upV >= 10) {
        this.io.emit('peek', {});
        await this.wait(900);
        if (dealerBJ) {
          this.revealHole();
          this.io.emit('dealerBlackjack', {});
          await this.wait(900);
          for (const s of players) {
            if (s.insurance) { const pay = s.insurance * 3; s.bankroll += pay; s.roundNet += pay; this.io.emit('insurancePaid', { seat: s.id, amount: pay }); }
            const h = s.hands[0];
            if (isBlackjack(h.cards)) this.settleHand(s, h, 'push');
            else this.settleHand(s, h, 'lose');
          }
          await this.endRound(players);
          return;
        } else if (upV === 11) {
          this.io.emit('noBlackjack', {});
          for (const s of players) if (s.insurance) this.io.emit('insuranceLost', { seat: s.id });
          await this.wait(600);
        }
      }

      // ---- Spieler-Blackjacks sofort auszahlen ----
      for (const s of players) {
        const h = s.hands[0];
        if (isBlackjack(h.cards)) { h.done = true; this.settleHand(s, h, 'blackjack'); await this.wait(350); }
      }

      // ---- Spielerzüge ----
      for (const s of players) {
        for (let hi = 0; hi < s.hands.length; hi++) {
          await this.playHand(s, hi, up);
        }
      }

      // ---- Dealer ----
      this.revealHole();
      await this.wait(700);
      const live = players.some(s => s.hands.some(h => !h.settled));
      if (live) {
        while (true) {
          const v = bjValue(this.dealer.cards);
          if (v.total > 21) break;
          if (v.total > 17 || (v.total === 17 && !(this.cfg.h17 && v.soft))) break;
          const c = this.draw(false); this.dealer.cards.push(c);
          this.io.emit('dealerDeal', { card: c, faceDown: false });
          await this.wait(650);
        }
      }
      const dv = bjValue(this.dealer.cards).total;
      this.io.emit('dealerDone', { total: dv, bust: dv > 21 });
      await this.wait(500);
      for (const s of players) for (const h of s.hands) {
        if (h.settled) continue;
        const v = bjValue(h.cards).total;
        if (dv > 21 || v > dv) this.settleHand(s, h, 'win');
        else if (v === dv) this.settleHand(s, h, 'push');
        else this.settleHand(s, h, 'lose');
      }
      await this.endRound(players);
    }

    revealHole() {
      if (!this.dealer.holeHidden) return;
      this.dealer.holeHidden = false; this.see(this.dealer.cards[1]);
      this.io.emit('dealerReveal', { cards: this.dealer.cards.slice() });
    }

    placeBet(s, amount) {
      amount = Math.round(amount);
      amount = Math.max(this.cfg.minBet, Math.min(amount, this.cfg.maxBet, s.bankroll));
      if (s.bankroll < this.cfg.minBet || amount <= 0) { s.hands = []; return; }
      s.bankroll -= amount; s.lastBet = amount;
      s.hands = [{ cards: [], bet: amount, done: false, settled: false, fromSplit: false, splitAces: false, result: null }];
      this.io.emit('bet', { seat: s.id, amount, bankroll: s.bankroll });
    }

    takeInsurance(s, cost) {
      s.bankroll -= cost; s.insurance = cost; s.roundNet -= cost;
      this.io.emit('insurance', { seat: s.id, amount: cost });
    }

    botBet(s) {
      const P = s.p, min = this.cfg.minBet;
      let b = s.baseBet;
      switch (P.betStyle) {
        case 'martingale': b = s.lastNet < 0 ? s.lastBet * 2 : s.baseBet; break;
        case 'parlay': b = s.lastNet > 0 && s.streak > 0 && s.streak < 4 ? s.lastBet * Rng.range(1.5, 2) : s.baseBet; break;
        case 'gut': b = s.baseBet * Rng.pick([0.5, 1, 1, 1.5, 2, 3]); break;
        case 'counter': b = s.baseBet * Math.max(1, Math.min(8, Math.floor(this.trueCount()))); break;
      }
      b = Math.max(min, Math.round(b / min) * min);
      return Math.min(b, this.cfg.maxBet, s.bankroll);
    }

    handOptions(s, h) {
      const two = h.cards.length === 2;
      const v = bjValue(h.cards).total;
      return {
        canHit: v < 21 && !h.splitAces,
        canDouble: two && !h.splitAces && s.bankroll >= h.bet,
        canSplit: two && s.hands.length < 4 && !h.splitAces && bjCardValue(h.cards[0]) === bjCardValue(h.cards[1]) && s.bankroll >= h.bet &&
          !(h.fromSplit && Cards.rankOf(h.cards[0]) === 12),
        canSurrender: two && !h.fromSplit && s.hands.length === 1
      };
    }

    async playHand(s, hi, up) {
      const h = s.hands[hi];
      if (h.done || h.settled) return;
      while (!h.done) {
        const v = bjValue(h.cards).total;
        if (v >= 21 || h.splitAces) { h.done = true; break; }
        const o = this.handOptions(s, h);
        this.io.emit('turn', { seat: s.id, hand: hi, options: o });
        let action;
        if (s.isHuman) action = await this.io.humanAction(s, hi, o, { up, hint: basicStrategy(h.cards, up, o, this.cfg.h17) });
        else action = await this.botAction(s, h, o, up);
        this.check();
        if (action === 'double' && !o.canDouble) action = 'hit';
        if (action === 'split' && !o.canSplit) action = 'hit';
        if (action === 'surrender' && !o.canSurrender) action = 'stand';
        this.io.emit('action', { seat: s.id, hand: hi, action });
        if (action === 'stand') { h.done = true; }
        else if (action === 'hit') {
          const c = this.draw(false); h.cards.push(c);
          this.io.emit('deal', { seat: s.id, hand: hi, card: c });
          await this.wait(300);
        } else if (action === 'double') {
          s.bankroll -= h.bet; h.bet *= 2; h.doubled = true;
          this.io.emit('double', { seat: s.id, hand: hi, bet: h.bet, bankroll: s.bankroll });
          const c = this.draw(false); h.cards.push(c);
          this.io.emit('deal', { seat: s.id, hand: hi, card: c, sideways: true });
          await this.wait(450);
          h.done = true;
        } else if (action === 'split') {
          const aces = Cards.rankOf(h.cards[0]) === 12;
          s.bankroll -= h.bet;
          const nh = { cards: [h.cards.pop()], bet: h.bet, done: false, settled: false, fromSplit: true, splitAces: aces, result: null };
          h.fromSplit = true; h.splitAces = aces;
          s.hands.splice(hi + 1, 0, nh);
          this.io.emit('split', { seat: s.id, hand: hi, bankroll: s.bankroll });
          await this.wait(350);
          for (const hand of [h, nh]) {
            const c = this.draw(false); hand.cards.push(c);
            this.io.emit('deal', { seat: s.id, hand: s.hands.indexOf(hand), card: c });
            await this.wait(300);
          }
          if (aces) { h.done = true; nh.done = true; }
        } else if (action === 'surrender') {
          h.done = true; h.surrendered = true;
          this.settleHand(s, h, 'surrender');
        }
      }
      const v = bjValue(h.cards).total;
      if (v > 21 && !h.settled) { this.settleHand(s, h, 'bust'); await this.wait(350); }
    }

    async botAction(s, h, o, up) {
      const P = s.p;
      let a = basicStrategy(h.cards, up, o, this.cfg.h17);
      const { total, soft } = bjValue(h.cards);
      if (!soft && total >= 12 && total <= 16 && a === 'hit' && Rng.chance(P.timid)) a = 'stand';
      if (!Rng.chance(P.accuracy)) {
        // menschlicher Fehler: plausible Alternative, keine völlig absurde
        const alts = ['hit', 'stand'];
        if (o.canDouble && total >= 9 && total <= 11) alts.push('double');
        if (total >= 18 && !soft) { a = 'stand'; }
        else a = Rng.pick(alts);
        if (P.id === 'zocker' && o.canDouble && total >= 8 && total <= 12 && Rng.chance(0.4)) a = 'double';
      }
      const difficulty = (total >= 12 && total <= 16) ? 0.9 : 0.3;
      await this.wait(Bots.thinkTime(P, difficulty, this.io.speedMul) * 0.8);
      return a;
    }

    settleHand(s, h, result) {
      let payout = 0;
      if (result === 'blackjack') payout = h.bet + Math.floor(h.bet * 1.5);
      else if (result === 'win') payout = h.bet * 2;
      else if (result === 'push') payout = h.bet;
      else if (result === 'surrender') payout = Math.floor(h.bet / 2);
      s.bankroll += payout;
      s.roundNet += payout - h.bet;
      h.settled = true; h.result = result; h.payout = payout;
      this.io.emit('settle', { seat: s.id, hand: s.hands.indexOf(h), result, payout, bet: h.bet, bankroll: s.bankroll });
    }

    async endRound(players) {
      for (const s of players) {
        const net = s.roundNet;
        s.lastNet = net;
        s.streak = net > 0 ? Math.max(1, s.streak + 1) : net < 0 ? Math.min(-1, s.streak - 1) : s.streak;
        s.peak = Math.max(s.peak, s.bankroll);
        if (s.p && Math.abs(net) >= s.lastBet * 1.5 && Rng.chance(0.35)) {
          const line = Bots.say(s.p, net > 0 ? 'win' : 'lose');
          if (line) this.io.emit('chat', { seat: s.id, text: line });
        }
      }
      this.io.emit('roundEnd', { seats: this.seats.map(s => ({ id: s.id, net: s.lastNet, bankroll: s.bankroll })) });
      const humans = this.seats.filter(s => s.isHuman);
      if (this.cfg.goal && !this.goalReached && humans.length) {
        const total = humans.reduce((a, s) => a + s.bankroll, 0);
        if (total >= this.cfg.goal) { this.goalReached = true; this.io.emit('goal', { total }); }
      }
      await this.wait(1700);
      // Pleite-Bots verlassen den Tisch
      for (const s of this.seats) {
        if (!s.isHuman && !s.empty && s.bankroll < this.cfg.minBet) {
          s.empty = true; s.hands = [];
          this.io.emit('seatLeave', { seat: s.id });
        }
      }
      this.io.emit('cleanup', {});
      await this.wait(350);
    }
  }

  NC.BlackjackEngine = BlackjackEngine;
  NC.basicStrategy = basicStrategy;

  // Testhaken für Node
  root.__bjTests = async function (ok) {
    console.log('# Blackjack');
    const C = NC.Cards;
    const card = s => { const r = '23456789TJQKA'.indexOf(s[0]); const su = 'shdc'.indexOf(s[1]); return r * 4 + su; };
    const H = str => str.split(' ').map(card);
    ok(C.bjValue(H('As Kd')).total === 21 && C.isBlackjack(H('As Kd')), 'BJ');
    ok(C.bjValue(H('As Ad 9c')).total === 21, 'A A 9 = 21');
    ok(C.bjValue(H('As 6d Tc')).total === 17 && !C.bjValue(H('As 6d Tc')).soft, 'A 6 T = hart 17');
    const o = { canSplit: true, canDouble: true, canSurrender: true };
    ok(basicStrategy(H('8s 8d'), card('Th'), o, false) === 'split', '8-8 split');
    ok(basicStrategy(H('Ts 6d'), card('Th'), o, false) === 'surrender', '16 vs 10 surrender');
    ok(basicStrategy(H('6s 5d'), card('6h'), o, false) === 'double', '11 vs 6 double');
    ok(basicStrategy(H('As 7d'), card('9h'), o, false) === 'hit', 'A7 vs 9 hit');
    ok(basicStrategy(H('Ts 2d'), card('4h'), o, false) === 'stand', '12 vs 4 stand');

    // Lange Simulation: Geldfluss & Hausvorteil
    let totalBet = 0, totalNet = 0, errors = 0, rounds = 0;
    for (let g = 0; g < 40; g++) {
      const players = [];
      const taken = new Set();
      for (let i = 0; i < 5; i++) { const b = Bots.make('blackjack', taken, 'profi'); taken.add(b.name); players.push({ name: b.name, personality: b.personality }); }
      const io = { speedMul: 0, wait: async () => {}, emit() {}, humanBet: async () => 10, humanInsurance: async () => false, humanAction: async () => 'stand' };
      const e = new BlackjackEngine({ players, bankroll: 1e9, decks: 6, minBet: 10, maxBet: 10, h17: false }, io);
      e.seats.forEach(s => { s.baseBet = 10; s.p.betStyle = 'flat'; s.p.accuracy = 1; s.p.timid = 0; s.p.insurance = 0; });
      for (let r = 0; r < 1000; r++) {
        const before = e.seats.map(s => s.bankroll);
        await e.playRound(); rounds++;
        e.seats.forEach((s, i) => { const d = s.bankroll - before[i]; totalNet += d; totalBet += 10; if (!Number.isFinite(d) || d < -90 || d > 170) errors++; });
      }
    }
    const edge = -totalNet / totalBet * 100;
    console.log('  Runden:', rounds, ' Hausvorteil Basisstrategie:', edge.toFixed(2) + '% (Theorie ~0,3 %, Streuung ±0,3)');
    ok(errors === 0, 'Gewinne/Verluste pro Runde plausibel');
    ok(edge > -0.6 && edge < 1.6, 'Hausvorteil realistisch');
  };
})(typeof window !== 'undefined' ? window : globalThis);
