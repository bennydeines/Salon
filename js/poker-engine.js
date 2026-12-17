/* ==========================================================================
   poker-engine.js – No-Limit Texas Hold'em (Turnier/Sit&Go)
   Reine Spiellogik. Grafik/Eingabe laufen über das io-Objekt:
     io.emit(type, data)            – UI-Ereignis (synchron)
     io.wait(ms)                    – Pause für Animation (Promise)
     io.humanAction(player, opts)   – Promise<{type, amount}>
     io.speedMul                    – Bot-Tempo-Faktor
   Regeln: Heads-up-Blinds, Min-Raise, unvollständiger All-in-Raise öffnet
   die Action nicht neu, Side-Pots, Odd-Chip links vom Button, Burn-Cards.
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = (root.NC = root.NC || {});
  const { Cards, Rng, Bots } = NC;

  const BASE_LEVELS = [[5, 10], [10, 20], [15, 30], [25, 50], [40, 80], [50, 100], [75, 150], [100, 200],
    [150, 300], [200, 400], [300, 600], [400, 800], [500, 1000], [750, 1500], [1000, 2000], [1500, 3000], [2000, 4000]];

  class StopSignal extends Error { constructor() { super('stopped'); this.stop = true; } }

  class PokerEngine {
    constructor(cfg, io) {
      this.cfg = cfg; this.io = io;
      const scale = cfg.startStack / 1000;
      this.levels = BASE_LEVELS.map(([s, b]) => [Math.max(1, Math.round(s * scale)), Math.max(2, Math.round(b * scale))]);
      this.level = 0;
      this.players = cfg.players.map((p, i) => ({
        id: i, seat: i, name: p.name, isHuman: !!p.isHuman, slot: p.slot ?? null, p: p.personality || null,
        stack: cfg.startStack, hole: [], folded: false, allIn: false, bet: 0, total: 0,
        hasActed: false, raiseLocked: false, out: false, lastAction: '', handsWon: 0, startStack: 0
      }));
      this.dealer = Rng.secureInt(this.players.length); // Button zufällig ziehen
      this.handNo = 0; this.board = []; this.pot = 0; this.stopped = false;
      this.mcRng = new Rng.FastRng(Rng.secureInt(0x7fffffff));
      this.biggestPot = 0;
    }

    get sb() { return this.levels[Math.min(this.level, this.levels.length - 1)][0]; }
    get bb() { return this.levels[Math.min(this.level, this.levels.length - 1)][1]; }

    stop() { this.stopped = true; }
    check() { if (this.stopped) throw new StopSignal(); }
    async wait(ms) { this.check(); await this.io.wait(ms); this.check(); }

    nextIdx(i, pred) {
      const n = this.players.length;
      for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (pred(this.players[j])) return j; }
      return -1;
    }
    nextAlive(i) { return this.nextIdx(i, p => !p.out); }
    inHand() { return this.players.filter(p => !p.out && !p.folded); }
    ableToAct() { return this.players.filter(p => !p.out && !p.folded && !p.allIn); }
    potTotal() { return this.players.reduce((s, p) => s + p.total, 0); }

    async run() {
      try {
        while (!this.stopped) {
          const res = this.gameOverState();
          if (res) { this.io.emit('gameOver', res); return res; }
          await this.playHand();
        }
      } catch (e) { if (!e.stop) throw e; }
      return null;
    }

    gameOverState() {
      const alive = this.players.filter(p => !p.out);
      const humans = this.players.filter(p => p.isHuman);
      const aliveHumans = alive.filter(p => p.isHuman);
      if (humans.length && !aliveHumans.length) return { result: 'lose', players: this.players };
      if (alive.length <= 1) return { result: alive[0] && alive[0].isHuman ? 'win' : 'lose', winner: alive[0], players: this.players };
      if (humans.length && alive.every(p => p.isHuman)) return { result: 'win', team: humans.length > 1, players: this.players };
      if (this.cfg.maxHands && this.handNo >= this.cfg.maxHands) return { result: 'limit', players: this.players };
      return null;
    }

    put(p, amount) {
      const a = Math.min(amount, p.stack);
      p.stack -= a; p.bet += a; p.total += a;
      if (p.stack === 0) p.allIn = true;
      return a;
    }

    async playHand() {
      this.handNo++;
      if (this.cfg.handsPerLevel > 0 && this.handNo > 1 && (this.handNo - 1) % this.cfg.handsPerLevel === 0 && this.level < this.levels.length - 1) {
        this.level++;
        this.io.emit('blinds', { sb: this.sb, bb: this.bb, level: this.level + 1 });
      }
      for (const p of this.players) {
        p.hole = []; p.folded = p.out; p.allIn = false; p.bet = 0; p.total = 0;
        p.hasActed = false; p.raiseLocked = false; p.lastAction = ''; p.startStack = p.stack; p.bestCards = null; p.handLabel = '';
      }
      this.board = []; this.pot = 0; this.street = 0;
      this.dealer = this.nextAlive(this.dealer);
      const alive = this.players.filter(p => !p.out);
      let sbIdx, bbIdx;
      if (alive.length === 2) { sbIdx = this.dealer; bbIdx = this.nextAlive(this.dealer); }
      else { sbIdx = this.nextAlive(this.dealer); bbIdx = this.nextAlive(sbIdx); }
      this.sbIdx = sbIdx; this.bbIdx = bbIdx;
      this.deck = new Cards.Deck(); // frisch gemischt – kryptografischer Zufall
      this.io.emit('handStart', { handNo: this.handNo, dealer: this.dealer, sb: this.sb, bb: this.bb, level: this.level + 1 });
      await this.wait(500);

      const sbP = this.players[sbIdx], bbP = this.players[bbIdx];
      this.put(sbP, this.sb); sbP.lastAction = 'SB';
      this.put(bbP, this.bb); bbP.lastAction = 'BB';
      this.currentBet = this.bb; this.minRaise = this.bb; this.streetRaises = 0;
      this.io.emit('blindsPosted', { sb: sbIdx, bb: bbIdx });
      await this.wait(350);

      // Austeilen: 2 Runden, beginnend links vom Button
      for (let r = 0; r < 2; r++) {
        let i = sbIdx;
        for (let k = 0; k < alive.length; k++) {
          const p = this.players[i];
          p.hole.push(this.deck.draw());
          this.io.emit('dealHole', { player: p.id, index: r });
          await this.wait(120);
          i = this.nextAlive(i);
        }
      }
      await this.wait(250);

      // Preflop
      await this.bettingRound(this.nextAlive(bbIdx));
      const streets = [[3, 'Flop'], [1, 'Turn'], [1, 'River']];
      for (const [n, name] of streets) {
        if (this.inHand().length <= 1) break;
        this.collect();
        await this.wait(400);
        this.deck.burn();
        for (let i = 0; i < n; i++) this.board.push(this.deck.draw());
        this.street++;
        this.io.emit('board', { board: this.board.slice(), street: name, newCount: n });
        await this.wait(n === 3 ? 700 : 550);
        if (this.ableToAct().length >= 2) {
          for (const p of this.players) { p.bet = 0; p.hasActed = false; p.raiseLocked = false; if (!p.folded && !p.allIn) p.lastAction = ''; }
          this.currentBet = 0; this.minRaise = this.bb; this.streetRaises = 0;
          await this.bettingRound(this.nextIdx(this.dealer, p => !p.out && !p.folded && !p.allIn));
        } else {
          // Alle All-in: Karten werden mit Spannung ausgespielt
          if (this.street === 1) this.io.emit('allInRunout', { players: this.inHand().map(p => p.id) });
          await this.wait(900);
        }
      }
      this.collect();
      await this.wait(400);
      await this.award();
      this.afterHand();
      await this.wait(1200);
    }

    collect() {
      for (const p of this.players) p.bet = 0;
      this.pot = this.potTotal();
      this.io.emit('collect', { pot: this.pot });
    }

    needsAction(p) {
      if (p.out || p.folded || p.allIn) return false;
      return !p.hasActed || p.bet < this.currentBet;
    }

    async bettingRound(startIdx) {
      let idx = startIdx;
      if (idx < 0) return;
      let guard = 0;
      while (guard++ < 500) {
        if (this.inHand().length <= 1) return;
        const able = this.ableToAct();
        if (!able.length) return;
        if (able.length === 1 && able[0].bet >= this.currentBet) return; // niemand mehr zum Setzen da
        let found = -1;
        for (let k = 0; k < this.players.length; k++) {
          const j = (idx + k) % this.players.length;
          if (this.needsAction(this.players[j])) { found = j; break; }
        }
        if (found < 0) return;
        await this.act(this.players[found]);
        idx = (found + 1) % this.players.length;
      }
    }

    options(p) {
      const toCall = Math.min(this.currentBet - p.bet, p.stack);
      const maxTo = p.bet + p.stack;
      const minTo = Math.min(this.currentBet + this.minRaise, maxTo);
      const othersCanAct = this.players.some(o => o !== p && !o.out && !o.folded && !o.allIn);
      const canRaise = !p.raiseLocked && p.stack > toCall && othersCanAct;
      return {
        toCall, canCheck: toCall === 0, canRaise, minTo, maxTo,
        pot: this.potTotal(), currentBet: this.currentBet, bb: this.bb, sb: this.sb,
        stack: p.stack, bet: p.bet, street: this.street
      };
    }

    async act(p) {
      const o = this.options(p);
      this.io.emit('turn', { player: p.id, options: o });
      let d;
      if (p.isHuman) d = await this.io.humanAction(p, o);
      else d = await this.botDecide(p, o);
      this.check();
      this.apply(p, d, o);
    }

    apply(p, d, o) {
      let type = d.type;
      if (type === 'allin') {
        if (o.canRaise && o.maxTo > this.currentBet) { type = 'raise'; d.amount = o.maxTo; }
        else type = 'call';
      }
      if (type === 'check' && !o.canCheck) type = 'call';
      if (type === 'raise' && !o.canRaise) type = o.canCheck ? 'check' : 'call';
      if (type === 'call' && o.toCall === 0) type = 'check';
      let label = '', amount = 0;
      if (type === 'fold') { p.folded = true; label = 'Fold'; }
      else if (type === 'check') { label = 'Check'; }
      else if (type === 'call') { amount = this.put(p, o.toCall); label = p.allIn ? 'All-in' : 'Call'; }
      else if (type === 'raise') {
        let to = Math.round(d.amount);
        to = Math.max(o.minTo, Math.min(o.maxTo, to));
        amount = this.put(p, to - p.bet);
        const raiseSize = p.bet - this.currentBet;
        const wasBet = this.currentBet === 0;
        if (raiseSize >= this.minRaise) {
          this.minRaise = raiseSize;
          for (const q of this.players) if (q !== p) { q.hasActed = false; q.raiseLocked = false; }
        } else if (raiseSize > 0) {
          // unvollständiger All-in-Raise: wer schon gehandelt hat, darf nur callen/folden
          for (const q of this.players) if (q !== p && q.hasActed) { q.hasActed = false; q.raiseLocked = true; }
        }
        if (p.bet > this.currentBet) this.currentBet = p.bet;
        this.streetRaises++;
        label = p.allIn ? 'All-in' : (wasBet ? 'Bet ' : 'Raise ') + p.bet;
      }
      p.hasActed = true;
      p.lastAction = label;
      this.io.emit('action', { player: p.id, type, label, amount, bet: p.bet, stack: p.stack, pot: this.potTotal(), allIn: p.allIn });
    }

    /* ---------------------- Bot-KI ---------------------- */
    async botDecide(p, o) {
      const P = p.p;
      const opps = this.inHand().length - 1;
      const iters = Math.round(160 + P.skill * 260);
      const eqRaw = Cards.equity(p.hole, this.board, opps, iters, this.mcRng);
      const tilt = P.tiltLevel * P.tilt;
      // Gute Spieler berücksichtigen, dass Gegner, die setzen/erhöhen, stärker sind
      const rangeDiscount = o.toCall > 0 ? Math.min(3, this.streetRaises) * 0.07 * P.skill : 0;
      let eq = eqRaw * (1 - rangeDiscount) + Rng.gauss(0, (1 - P.skill) * 0.07) + tilt * 0.06;
      eq = Math.max(0, Math.min(1, eq));
      const fair = 1 / (opps + 1);
      const rel = eq / fair;
      const pot = o.pot;
      const potOdds = o.toCall > 0 ? o.toCall / (pot + o.toCall) : 0;
      const oppFactor = 0.5 + 0.5 * Math.min(opps, 5) / 5;
      const bb = o.bb;
      const spr = o.stack / Math.max(1, pot);
      let decision;

      const raiseTo = (target) => {
        let to = Math.max(o.minTo, Math.min(o.maxTo, target));
        to = Math.round(to / o.sb) * o.sb;
        if (to < o.minTo) to = o.minTo;
        if (to > o.maxTo) to = o.maxTo;
        if ((to - o.bet) >= o.stack * 0.6) to = o.maxTo; // Rest lohnt nicht -> All-in
        return { type: 'raise', amount: to };
      };
      const callOrFold = (margin) => {
        if (o.toCall === 0) return { type: 'check' };
        const need = potOdds * (1 + margin) * (1 - P.sticky * 0.4) - tilt * 0.05;
        if (eq >= need) return { type: 'call' };
        if (Rng.chance(P.sticky * 0.25) && o.toCall < o.stack * 0.15) return { type: 'call' }; // "Ich will's sehen"
        return { type: 'fold' };
      };

      if (o.street === 0) {
        // ---------- Preflop ----------
        const enterThr = 1 + (0.85 + P.tight * 0.75 - tilt * 0.35 - 1) * oppFactor;
        const facingRaise = this.currentBet > bb;
        const raiseThr = facingRaise ? enterThr + 0.3 + 0.35 * (1 - P.aggr) : enterThr;
        const shortStack = o.stack + o.bet <= bb * 12;
        if (shortStack && rel > enterThr * 0.95 && o.canRaise) decision = { type: 'allin' };
        else if (rel >= raiseThr && o.canRaise && Rng.chance(facingRaise ? 0.5 + P.aggr * 0.5 : 0.1 + P.aggr * 0.9)) {
          const target = facingRaise ? this.currentBet * Rng.range(2.6, 3.4) : bb * Rng.range(2.3, 3.3) + this.limpers() * bb;
          decision = raiseTo(rel > raiseThr * 1.5 && P.id === 'zocker' && Rng.chance(0.3) ? o.maxTo : target);
        } else if (rel >= enterThr) {
          decision = callOrFold(facingRaise ? 0.15 * P.skill : -0.2);
          if (decision.type === 'fold' && o.toCall <= bb && Rng.chance(0.5)) decision = { type: 'call' };
        } else {
          if (o.toCall === 0) decision = { type: 'check' };
          else if (o.canRaise && !facingRaise && this.isLatePosition(p) && Rng.chance(P.bluff * 0.5)) decision = raiseTo(bb * Rng.range(2.2, 3));
          else if (o.toCall <= o.sb && Rng.chance(0.3 + P.sticky * 0.5)) decision = { type: 'call' };
          else decision = { type: 'fold' };
        }
      } else {
        // ---------- Postflop ----------
        const valueThr = 1.35 - P.aggr * 0.25 - tilt * 0.2;
        const monster = rel > 2.1 || eq > 0.8;
        if (o.toCall === 0) {
          if (rel >= valueThr && o.canRaise) {
            if (monster && o.street < 3 && Rng.chance(P.trap)) decision = { type: 'check' }; // Falle
            else {
              let frac = Rng.range(0.45, 0.8) + (monster ? 0.15 : 0);
              if (P.id === 'zocker' && Rng.chance(0.25)) frac = Rng.range(1.1, 1.8);
              decision = raiseTo(pot * frac);
            }
          } else if (o.canRaise && Rng.chance(P.bluff * (opps === 1 ? 1.3 : 0.55) * (o.street === 3 ? 1.15 : 1))) {
            decision = raiseTo(pot * Rng.range(0.5, 0.8));
            this.maybeSay(p, 'bluff', 0.35);
          } else decision = { type: 'check' };
        } else {
          const raiseThr = 2.0 - P.aggr * 0.45 - tilt * 0.3;
          if (rel >= raiseThr && o.canRaise && !(monster && o.street < 3 && Rng.chance(P.trap * 0.6))) {
            decision = raiseTo(this.currentBet * Rng.range(2.4, 3.1) + pot * 0.2);
          } else if (o.canRaise && spr > 1.5 && Rng.chance(P.bluff * 0.18) && opps <= 2) {
            decision = raiseTo(this.currentBet * Rng.range(2.5, 3.2));
            this.maybeSay(p, 'bluff', 0.35);
          } else {
            decision = callOrFold(0.1 * this.streetRaises * P.skill);
          }
        }
      }
      // Bedenkzeit: knappe Entscheidungen dauern länger
      const closeness = o.toCall > 0 ? 1 - Math.min(1, Math.abs(eq - potOdds) * 4) : 0.3;
      const allinFactor = (decision.type === 'allin' || (decision.amount && decision.amount >= o.maxTo)) ? 0.4 : 0;
      const t = Bots.thinkTime(P, Math.min(1, closeness + allinFactor), this.io.speedMul);
      this.io.emit('thinking', { player: p.id, ms: t });
      await this.wait(t);
      return decision;
    }

    limpers() { return this.players.filter(q => !q.out && !q.folded && q.bet === this.bb && q.id !== this.bbIdx && q.hasActed).length; }
    isLatePosition(p) {
      const alive = this.players.filter(q => !q.out).length;
      let i = this.dealer, pos = 0;
      for (let k = 0; k < alive; k++) { if (i === p.id) break; i = this.nextAlive(i); pos++; }
      return pos === 0 || pos >= alive - 2;
    }
    maybeSay(p, key, prob) {
      if (!p.p || !Rng.chance(prob)) return;
      const line = Bots.say(p.p, key);
      if (line) this.io.emit('chat', { player: p.id, text: line });
    }

    /* ---------------------- Pots & Gewinner ---------------------- */
    buildPots() {
      const contenders = this.inHand();
      const levels = [...new Set(contenders.map(p => p.total))].filter(v => v > 0).sort((a, b) => a - b);
      const pots = [];
      let prev = 0;
      for (const L of levels) {
        let amount = 0;
        for (const p of this.players) amount += Math.max(0, Math.min(p.total, L) - Math.min(p.total, prev));
        const eligible = contenders.filter(p => p.total >= L);
        const last = pots[pots.length - 1];
        if (last && last.eligible.length === eligible.length && last.eligible.every((e, i) => e === eligible[i])) last.amount += amount;
        else pots.push({ amount, eligible });
        prev = L;
      }
      // Reste (z.B. von Spielern, die gefoldet haben und mehr gesetzt hatten) in den letzten Pot
      let rest = 0;
      for (const p of this.players) rest += Math.max(0, p.total - prev);
      if (rest > 0 && pots.length) pots[pots.length - 1].amount += rest;
      return pots;
    }

    async award() {
      const contenders = this.inHand();
      const total = this.potTotal();
      this.biggestPot = Math.max(this.biggestPot, total);
      if (contenders.length === 1) {
        const w = contenders[0];
        w.stack += total; w.handsWon++;
        this.io.emit('win', { pots: [{ amount: total, winners: [w.id], handName: null }], showdown: false });
        if (w.p && total > this.bb * 15) this.maybeSay(w, 'win', 0.3);
        return;
      }
      for (const p of contenders) {
        const seven = p.hole.concat(this.board);
        p.score = Cards.evaluate(seven);
        p.handLabel = Cards.handName(p.score);
        p.bestCards = Cards.bestFive(seven);
      }
      this.io.emit('showdown', { players: contenders.map(p => ({ id: p.id, hole: p.hole, handLabel: p.handLabel })) });
      await this.wait(1300);
      const pots = this.buildPots();
      const results = [];
      for (const pot of pots) {
        const best = Math.max(...pot.eligible.map(p => p.score));
        const winners = pot.eligible.filter(p => p.score === best);
        const share = Math.floor(pot.amount / winners.length);
        let odd = pot.amount - share * winners.length;
        // Odd Chips an den ersten Gewinner links vom Button
        const ordered = [];
        let i = this.dealer;
        for (let k = 0; k < this.players.length; k++) { i = (i + 1) % this.players.length; const w = winners.find(x => x.id === i); if (w) ordered.push(w); }
        for (const w of ordered) { w.stack += share + (odd > 0 ? 1 : 0); if (odd > 0) odd--; }
        results.push({ amount: pot.amount, winners: winners.map(w => w.id), handName: winners[0].handLabel, uncalled: pot.eligible.length === 1 });
      }
      const winnerSet = new Set(results.flatMap(r => r.winners));
      winnerSet.forEach(id => this.players[id].handsWon++);
      this.io.emit('win', { pots: results, showdown: true, best: [...winnerSet].map(id => ({ id, cards: this.players[id].bestCards })) });
      for (const id of winnerSet) if (this.players[id].p) this.maybeSay(this.players[id], 'win', 0.3);
    }

    afterHand() {
      for (const p of this.players) {
        if (p.out) continue;
        if (p.p) {
          const delta = p.stack - p.startStack;
          if (delta < -p.startStack * 0.25) p.p.tiltLevel = Math.min(1, p.p.tiltLevel + 0.55 * p.p.tilt);
          else if (delta > 0) p.p.tiltLevel = Math.max(0, p.p.tiltLevel - 0.3);
          else p.p.tiltLevel = Math.max(0, p.p.tiltLevel - 0.12);
        }
        if (p.stack <= 0) { p.out = true; p.place = this.players.filter(q => !q.out).length + 1; this.io.emit('bust', { player: p.id }); }
      }
    }
  }

  NC.PokerEngine = PokerEngine;
})(typeof window !== 'undefined' ? window : globalThis);
