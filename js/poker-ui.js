/* ==========================================================================
   poker-ui.js – Tisch, Sitzplätze, Splitscreen-Panels für Texas Hold'em
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = root.NC;
  const { UI, Cards } = NC;
  const { el, fmt, Sound } = UI;

  class PokerUI {
    constructor(app, cfg) {
      this.app = app; this.cfg = cfg;
      this.stage = app.stage; this.dock = app.dock;
      this.pending = new Map(); // slot -> {resolve, opts}
      this.peeking = [false, false];
    }

    /* ----------------------------- Aufbau ----------------------------- */
    build(engine) {
      this.engine = engine;
      const st = this.stage; st.innerHTML = '';
      const table = el('div', 'table'); this.table = table;
      table.append(el('div', 'felt-logo', 'Salon Nocturne'));
      this.deckOrigin = el('div', ''); Object.assign(this.deckOrigin.style, { position: 'absolute', left: '50%', top: '30%', width: '20px', height: '28px' });
      table.append(this.deckOrigin);
      this.potEl = el('div', 'pot', '<span class="lbl">Pot</span><span class="v num">0</span>');
      this.potEl.style.opacity = 0;
      this.boardEl = el('div', 'board');
      this.slots = [];
      for (let i = 0; i < 5; i++) { const s = el('div', 'slot'); this.slots.push(s); this.boardEl.append(s); }
      this.banner = el('div', 'handbanner');
      this.centerMsg = el('div', 'center-msg');
      this.dealerBtn = el('div', 'dealer-btn', 'D');
      table.append(this.potEl, this.boardEl, this.banner, this.centerMsg, this.dealerBtn);

      const n = engine.players.length;
      const coop = this.cfg.humans === 2;
      this.seatEls = []; this.betEls = []; this.seatPos = [];
      engine.players.forEach((p, i) => {
        const a = (90 + (i + (coop ? -0.5 : 0)) * 360 / n) * Math.PI / 180;
        const cx = Math.cos(a), cy = Math.sin(a);
        this.seatPos.push({ cx, cy });
        const seat = el('div', 'seat' + (p.isHuman ? ' human p' + (p.slot + 1) : ''));
        seat.style.left = (50 + cx * 44.5) + '%';
        seat.style.top = (50 + cy * 47) + '%';
        if (cy < -0.25) { seat.style.flexDirection = 'column-reverse'; }
        const hole = el('div', 'hole');
        if (cy < -0.25) { hole.style.marginBottom = '0'; hole.style.marginTop = '-2.2cqmin'; }
        const plaque = el('div', 'plaque');
        const color = p.isHuman ? (p.slot === 1 ? 'var(--azure)' : 'var(--brass)') : p.p.color;
        const av = UI.avatar(p.name, color);
        const who = el('div', 'who');
        who.innerHTML = `<div class="name"></div><div class="trait"></div><div class="stack num"></div>`;
        who.querySelector('.name').textContent = p.name;
        who.querySelector('.trait').textContent = p.isHuman ? (coop ? 'Spieler ' + (p.slot + 1) : 'Du') : p.p.label;
        if (!p.isHuman) plaque.title = p.p.label + ' – ' + p.p.trait;
        const badge = el('div', 'act-badge');
        plaque.append(av, who, badge);
        seat.append(hole, plaque);
        seat._hole = hole; seat._av = av; seat._stack = who.querySelector('.stack'); seat._badge = badge; seat._plaque = plaque;
        table.append(seat);
        this.seatEls.push(seat);
        const bet = el('div', 'bet');
        bet.style.left = (50 + cx * 31) + '%'; bet.style.top = (50 + cy * 27) + '%';
        if (Math.abs(cy) > 0.85) bet.style.left = (50 + cx * 31 + (cx >= 0 ? 6 : -6)) + '%';
        table.append(bet); this.betEls.push(bet);
      });
      st.append(table);
      this.updateStacks();
      this.buildDock();
      this.setInfo();
    }

    buildDock() {
      const d = this.dock; d.innerHTML = '';
      const humans = this.engine.players.filter(p => p.isHuman).sort((a, b) => a.slot - b.slot);
      d.className = 'dock' + (humans.length === 2 ? ' split' : '');
      this.panels = [];
      humans.forEach(p => {
        const slot = p.slot; const K = UI.KEYLABELS[slot];
        const pp = el('section', 'pp p' + (slot + 1));
        pp.setAttribute('aria-label', 'Steuerung ' + p.name);
        pp.innerHTML = `
          <div class="head"><span class="pname"></span><span class="pstack num"></span><span class="status" aria-live="polite"></span></div>
          <div class="mycards" title="Gedrückt halten zum Ansehen"></div>
          <div class="controls">
            <div class="row main">
              <button type="button" class="act danger" data-a="a1">Fold <kbd>${K.a1}</kbd></button>
              <button type="button" class="act" data-a="a2"><span class="lab">Check</span> <kbd>${K.a2}</kbd></button>
              <button type="button" class="act primary" data-a="a3"><span class="lab">Raise</span> <kbd>${K.a3}</kbd></button>
              <button type="button" class="act" data-a="a4">All-in <kbd>${K.a4}</kbd></button>
            </div>
            <div class="row raise-row">
              <button type="button" class="act mini" data-a="minus" aria-label="Weniger">− <kbd>${K.minus}</kbd></button>
              <input type="range" min="0" max="100" step="1" aria-label="Raise-Betrag">
              <button type="button" class="act mini" data-a="plus" aria-label="Mehr">+ <kbd>${K.plus}</kbd></button>
              <span class="amt num">0</span>
              <button type="button" class="act mini" data-q="0.5">½ Pot</button>
              <button type="button" class="act mini" data-q="1">Pot</button>
            </div>
          </div>`;
        pp.querySelector('.pname').textContent = p.name;
        const panel = {
          slot, p, root: pp, cardsEl: pp.querySelector('.mycards'), status: pp.querySelector('.status'), stack: pp.querySelector('.pstack'),
          btn: k => pp.querySelector(`[data-a="${k}"]`), range: pp.querySelector('input[type=range]'), amt: pp.querySelector('.amt'),
          cards: []
        };
        pp.addEventListener('click', e => {
          const b = e.target.closest('button'); if (!b || b.disabled) return;
          UI.Sound.init();
          if (b.dataset.a) this.onPanelAction(panel, b.dataset.a);
          if (b.dataset.q) this.setRaiseFraction(panel, +b.dataset.q);
        });
        panel.range.addEventListener('input', () => this.showRaise(panel));
        // Karten ansehen (Halten) – wichtig im Koop, damit der Partner nicht mitliest
        const peekOn = e => { e.preventDefault(); this.peek(panel, true); };
        const peekOff = () => this.peek(panel, false);
        panel.cardsEl.addEventListener('pointerdown', peekOn);
        panel.cardsEl.addEventListener('pointerup', peekOff);
        panel.cardsEl.addEventListener('pointerleave', peekOff);
        panel.cardsEl.addEventListener('pointercancel', peekOff);
        d.append(pp);
        this.panels[slot] = panel;
        UI.Keys.set(slot, (act, down, repeat) => {
          if (act === 'confirm') { this.peek(panel, down); return; }
          if (!down) return;
          if (repeat && act !== 'minus' && act !== 'plus') return;
          this.onPanelAction(panel, act, true);
        });
        this.setPanelIdle(panel);
      });
    }

    get hideOwnCards() { return this.cfg.humans === 2; }

    peek(panel, on) {
      if (!this.hideOwnCards) return;
      panel.peekOn = on;
      panel.cards.forEach((w, i) => { if (on) UI.reveal(w, panel.p.hole[i]); else if (!panel.revealed) UI.hide(w); });
      const h = panel.cardsEl.querySelector('.peek-hint'); if (h) h.style.opacity = on ? 0 : 1;
    }

    setInfo(extra) {
      const e = this.engine;
      this.app.setInfo(`Hand <b>${e.handNo || 1}</b> · Blinds <b class="num">${fmt(e.sb)}/${fmt(e.bb)}</b> · Level <b>${e.level + 1}</b>`);
    }

    updateStacks() {
      this.engine.players.forEach((p, i) => {
        const s = this.seatEls[i];
        s._stack.textContent = p.out ? 'raus' : fmt(p.stack);
        s.classList.toggle('out', p.out);
      });
      (this.panels || []).forEach(pn => { if (pn) pn.stack.textContent = fmt(pn.p.stack); });
    }

    setBet(i, amount) {
      const b = this.betEls[i]; b.innerHTML = '';
      if (amount > 0) { b.append(UI.chipStack(amount, 4)); b.append(el('span', 'num', fmt(amount))); }
    }

    badge(i, text, cls) {
      const b = this.seatEls[i]._badge;
      b.className = 'act-badge' + (cls ? ' ' + cls : '');
      b.textContent = text || '';
      if (text) { void b.offsetWidth; b.classList.add('show'); }
    }

    msg(text, ms) {
      this.centerMsg.textContent = text; this.centerMsg.classList.add('show');
      clearTimeout(this._msgT); this._msgT = setTimeout(() => this.centerMsg.classList.remove('show'), ms || 1600);
    }

    moveDealer(i) {
      const { cx, cy } = this.seatPos[i];
      const ang = Math.atan2(cy, cx) + 0.32;
      this.dealerBtn.style.left = (50 + Math.cos(ang) * 37) + '%';
      this.dealerBtn.style.top = (50 + Math.sin(ang) * 34) + '%';
    }

    /* ----------------------------- Engine-Events ----------------------------- */
    io() {
      const self = this;
      return {
        get speedMul() { return self.app.speedMul; },
        emit: (t, d) => self.on(t, d),
        wait: ms => UI.sleep(ms * self.app.animMul),
        humanAction: (p, o) => self.askHuman(p, o)
      };
    }

    on(type, d) {
      const e = this.engine;
      switch (type) {
        case 'handStart': {
          this.slots.forEach(s => s.innerHTML = '');
          this.potEl.style.opacity = 0;
          this.banner.classList.remove('show');
          e.players.forEach((p, i) => {
            const s = this.seatEls[i];
            s._hole.innerHTML = ''; s._holeCards = [];
            s.classList.remove('folded', 'turn');
            this.setBet(i, 0); this.badge(i, '');
            UI.stopThink(s._av);
          });
          (this.panels || []).forEach(pn => { if (!pn) return; pn.cardsEl.innerHTML = ''; pn.cards = []; pn.revealed = false; this.setPanelIdle(pn); });
          this.moveDealer(d.dealer);
          this.setInfo();
          this.updateStacks();
          Sound.shuffle();
          break;
        }
        case 'blinds':
          this.msg(`Blinds steigen: ${fmt(d.sb)} / ${fmt(d.bb)}`, 2200);
          this.app.ticker(`<b>Level ${d.level}</b> – Blinds jetzt ${fmt(d.sb)}/${fmt(d.bb)}`);
          break;
        case 'blindsPosted':
          [d.sb, d.bb].forEach(i => { this.setBet(i, e.players[i].bet); this.badge(i, e.players[i].lastAction); });
          this.updateStacks(); Sound.chip();
          break;
        case 'dealHole': {
          const p = e.players[d.player], s = this.seatEls[d.player];
          const faceUp = p.isHuman && !this.hideOwnCards;
          const w = UI.cardEl(p.hole[d.index], !faceUp);
          s._hole.append(w); s._holeCards.push(w);
          UI.flyFrom(w, this.deckOrigin, 360);
          Sound.card();
          if (p.isHuman) {
            const pn = this.panels[p.slot];
            const big = UI.cardEl(p.hole[d.index], this.hideOwnCards, { jitterAmt: 0.4 });
            pn.cardsEl.append(big); pn.cards.push(big);
            if (this.hideOwnCards && d.index === 1) {
              const h = el('div', 'peek-hint', `Halten · <kbd>${UI.KEYLABELS[p.slot].confirm}</kbd>`);
              pn.cardsEl.append(h);
            }
            UI.flyFrom(big, this.deckOrigin, 420);
          }
          break;
        }
        case 'turn': {
          this.seatEls.forEach((s, i) => s.classList.toggle('turn', i === d.player));
          const p = e.players[d.player];
          if (!p.isHuman) (this.panels || []).forEach(pn => pn && !pn.p.folded && !pn.p.out && (pn.status.textContent = `${p.name} ist dran …`));
          break;
        }
        case 'thinking': UI.think(this.seatEls[d.player]._av, d.ms / this.app.animMul * this.app.animMul); break;
        case 'action': {
          const p = e.players[d.player], s = this.seatEls[d.player];
          UI.stopThink(s._av);
          s.classList.remove('turn');
          const cls = d.type === 'fold' ? 'fold' : d.allIn ? 'allin' : d.type === 'raise' ? 'raise' : '';
          this.badge(d.player, d.label, cls);
          this.setBet(d.player, d.bet);
          this.updateStacks();
          if (d.type === 'fold') {
            s.classList.add('folded');
            s._holeCards.forEach(w => w.animate([{ transform: getComputedStyle(w).transform, opacity: 1 }, { transform: 'translateY(-30%) scale(.8)', opacity: .35 }], { duration: 300, fill: 'forwards' }));
          }
          if (d.amount > 0) { Sound.chip(); UI.flyChips(s._plaque, this.betEls[d.player], d.amount, 2); }
          else if (d.type === 'check') Sound.knock();
          const verb = { fold: 'foldet', check: 'checkt', call: d.allIn ? 'geht All-in mit' : 'callt', raise: d.allIn ? 'geht All-in:' : (d.label.startsWith('Bet') ? 'setzt' : 'erhöht auf') }[d.type];
          const amt = d.type === 'call' ? ' ' + fmt(d.amount) : d.type === 'raise' ? ' ' + fmt(d.bet) : '';
          this.app.ticker(`<b>${esc(p.name)}</b> ${verb}${amt}`);
          if (p.isHuman) this.setPanelIdle(this.panels[p.slot]);
          break;
        }
        case 'collect': {
          const proms = [];
          this.betEls.forEach((b, i) => { if (b.childElementCount) { proms.push(UI.flyChips(b, this.potEl, e.players[i].total, 2)); this.setBet(i, 0); } });
          if (proms.length) Sound.chip();
          this.potEl.style.opacity = d.pot > 0 ? 1 : 0;
          this.potEl.querySelector('.v').textContent = fmt(d.pot);
          break;
        }
        case 'board': {
          const start = d.board.length - d.newCount;
          for (let k = start; k < d.board.length; k++) {
            const w = UI.cardEl(d.board[k], true, { jitterAmt: 0.5 });
            this.slots[k].append(w);
            const delay = (k - start) * 130;
            UI.flyFrom(w, this.deckOrigin, 320, delay).then(() => { UI.reveal(w, d.board[k]); Sound.flip(); });
          }
          Sound.card();
          this.app.ticker(`<b>${d.street}</b>: ${d.board.map(Cards.label).join(' ')}`);
          e.players.forEach((p, i) => { if (!p.folded && !p.allIn) this.badge(i, ''); });
          break;
        }
        case 'allInRunout':
          this.msg('All-in! Karten auf den Tisch', 1800);
          d.players.forEach(id => this.revealSeat(id));
          break;
        case 'showdown':
          d.players.forEach(pl => { this.revealSeat(pl.id); this.badge(pl.id, pl.handLabel); });
          this.app.ticker('<b>Showdown</b>');
          break;
        case 'win': this.onWin(d); break;
        case 'bust': {
          const p = e.players[d.player];
          this.badge(d.player, 'Ausgeschieden', 'fold');
          this.seatEls[d.player].classList.add('out');
          this.app.ticker(`<b>${esc(p.name)}</b> ist ausgeschieden`);
          if (p.isHuman) { const pn = this.panels[p.slot]; pn.status.textContent = 'Ausgeschieden – du schaust zu'; Sound.lose(); }
          break;
        }
        case 'chat': UI.bubble(this.seatEls[d.player], d.text); break;
        case 'gameOver': this.app.gameOver(this.resultModel(d)); break;
      }
    }

    revealSeat(id) {
      const p = this.engine.players[id];
      const s = this.seatEls[id];
      s._holeCards.forEach((w, k) => UI.reveal(w, p.hole[k]));
      if (p.isHuman) { const pn = this.panels[p.slot]; pn.revealed = true; pn.cards.forEach((w, k) => UI.reveal(w, p.hole[k])); }
      Sound.flip();
    }

    onWin(d) {
      const e = this.engine;
      let humanWon = false, bigWin = false;
      const names = [];
      d.pots.forEach((pot, pi) => {
        const share = Math.floor(pot.amount / pot.winners.length);
        pot.winners.forEach(id => {
          setTimeout(() => UI.flyChips(this.potEl, this.seatEls[id]._plaque, share, 5), pi * 450);
          this.badge(id, pot.uncalled && d.showdown ? 'zurück' : '+' + fmt(share), 'win');
          if (e.players[id].isHuman && !pot.uncalled) { humanWon = true; if (pot.amount >= e.bb * 20) bigWin = true; }
          names.push(e.players[id].name);
        });
      });
      Sound.chip();
      if (d.showdown && d.best) {
        // Gewinnkarten hervorheben, Rest abdunkeln
        const bestSet = new Set(d.best.flatMap(b => b.cards));
        const allSlots = this.slots.map(s => s.firstChild).filter(Boolean);
        allSlots.forEach((w, k) => w.classList.toggle(bestSet.has(e.board[k]) ? 'win' : 'dim', true));
        d.best.forEach(b => this.seatEls[b.id]._holeCards.forEach((w, k) => { if (bestSet.has(e.players[b.id].hole[k])) w.classList.add('win'); }));
      }
      const main = d.pots.find(p => !p.uncalled) || d.pots[0];
      const winnerNames = [...new Set(main.winners.map(id => e.players[id].name))];
      this.banner.innerHTML = `${esc(winnerNames.join(' & '))} ${winnerNames.length > 1 ? 'teilen' : 'gewinnt'}${main.handName ? `<small>${main.handName} · ${fmt(main.amount)}</small>` : `<small>${fmt(main.amount)} – alle anderen haben gefoldet</small>`}`;
      this.banner.classList.add('show');
      this.potEl.style.opacity = 0;
      this.updateStacks();
      this.app.ticker(`<b>${esc(winnerNames.join(' & '))}</b> gewinnt ${fmt(main.amount)}${main.handName ? ' (' + main.handName + ')' : ''}`);
      if (humanWon) {
        Sound.win();
        if (bigWin || d.showdown) {
          const r = this.banner.getBoundingClientRect();
          UI.Fx.burst(r.left + r.width / 2, r.top + r.height / 2, bigWin ? 120 : 50);
        }
      }
    }

    resultModel(d) {
      const ps = this.engine.players.slice().sort((a, b) => (b.out ? 0 : 1) - (a.out ? 0 : 1) || b.stack - a.stack || (a.place || 99) - (b.place || 99));
      let title, sub;
      if (d.result === 'win') { title = d.team ? 'Team-<b>Sieg</b>' : 'Turnier<b>sieg</b>'; sub = d.team ? 'Alle Bots sind raus – ihr habt den Tisch leergeräumt.' : 'Du hast alle Chips am Tisch gewonnen.'; }
      else { title = 'Aus<b>geschieden</b>'; sub = d.winner ? `${d.winner.name} gewinnt das Turnier.` : 'Die Bots waren diesmal stärker.'; }
      return {
        title, sub, win: d.result === 'win',
        rows: ps.map((p, i) => [`${i + 1}. ${p.name}`, p.isHuman ? (this.cfg.humans === 2 ? 'Spieler ' + (p.slot + 1) : 'Du') : p.p.label, p.out ? 'raus' : fmt(p.stack)]),
        stats: `${this.engine.handNo} Hände · größter Pot ${fmt(this.engine.biggestPot)}`
      };
    }

    /* ----------------------------- Menschliche Züge ----------------------------- */
    setPanelIdle(pn) {
      if (!pn) return;
      pn.root.classList.remove('myturn');
      pn.root.querySelectorAll('button').forEach(b => b.disabled = true);
      pn.range.disabled = true;
      pn.btn('a2').querySelector('.lab').textContent = 'Call';
      pn.btn('a3').querySelector('.lab').textContent = 'Raise';
      pn.amt.textContent = '–';
      if (pn.p.out) pn.status.textContent = 'Ausgeschieden – du schaust zu';
      else if (pn.p.folded) pn.status.textContent = 'Gefoldet';
      else if (pn.p.allIn) pn.status.textContent = 'All-in';
      else pn.status.textContent = 'Warte …';
      pn.opts = null;
    }

    askHuman(p, o) {
      const pn = this.panels[p.slot];
      pn.opts = o;
      pn.root.classList.add('myturn');
      pn.status.textContent = 'Du bist dran';
      Sound.turn();
      pn.btn('a1').disabled = false;
      const call = pn.btn('a2');
      call.disabled = false;
      call.querySelector('.lab').textContent = o.canCheck ? 'Check' : (o.toCall >= o.stack ? `Call All-in ${fmt(o.toCall)}` : `Call ${fmt(o.toCall)}`);
      const raise = pn.btn('a3');
      raise.disabled = !o.canRaise;
      pn.btn('a4').disabled = !(o.canRaise || o.toCall > 0) || o.stack <= 0;
      ['minus', 'plus'].forEach(k => pn.btn(k).disabled = !o.canRaise);
      pn.root.querySelectorAll('[data-q]').forEach(b => b.disabled = !o.canRaise);
      pn.range.disabled = !o.canRaise;
      if (o.canRaise) {
        pn.range.min = o.minTo; pn.range.max = o.maxTo; pn.range.step = o.sb;
        // sinnvoller Startwert: Preflop 3×BB, sonst ~⅔ Pot
        const start = o.currentBet === 0 ? Math.round(o.pot * 0.66) : (o.street === 0 && o.currentBet === o.bb ? o.bb * 3 : o.minTo);
        pn.range.value = Math.max(o.minTo, Math.min(o.maxTo, start));
      }
      this.showRaise(pn);
      return new Promise(resolve => { this.pending.set(p.slot, resolve); });
    }

    showRaise(pn) {
      const o = pn.opts; if (!o) return;
      const v = +pn.range.value;
      pn.amt.textContent = o.canRaise ? fmt(v) : '–';
      const lab = pn.btn('a3').querySelector('.lab');
      if (!o.canRaise) lab.textContent = 'Raise';
      else if (v >= o.maxTo) lab.textContent = `All-in ${fmt(v)}`;
      else lab.textContent = (o.currentBet === 0 ? 'Bet ' : 'Raise ') + fmt(v);
    }

    setRaiseFraction(pn, f) {
      const o = pn.opts; if (!o || !o.canRaise) return;
      // Pot-Raise: callen + f × (Pot nach dem Call)
      const target = o.currentBet + f * (o.pot + o.toCall);
      pn.range.value = Math.max(o.minTo, Math.min(o.maxTo, Math.round(target / o.sb) * o.sb));
      this.showRaise(pn);
    }

    onPanelAction(pn, a, fromKey) {
      const o = pn.opts;
      if (!o) return;
      if (a === 'minus' || a === 'plus') {
        if (!o.canRaise) return;
        const step = o.bb;
        pn.range.value = Math.max(o.minTo, Math.min(o.maxTo, +pn.range.value + (a === 'plus' ? step : -step)));
        this.showRaise(pn); return;
      }
      let d = null;
      if (a === 'a1') d = { type: 'fold' };
      if (a === 'a2') d = { type: o.canCheck ? 'check' : 'call' };
      if (a === 'a3' && o.canRaise) d = { type: 'raise', amount: +pn.range.value };
      if (a === 'a4' && !pn.btn('a4').disabled) d = { type: 'allin' };
      if (!d) return;
      if (fromKey) { const b = pn.btn(a); b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
      const res = this.pending.get(pn.slot);
      if (res) { this.pending.delete(pn.slot); this.setPanelIdle(pn); res(d); }
    }

    destroy() {
      for (const [, r] of this.pending) r({ type: 'fold' });
      this.pending.clear();
      UI.Keys.clear();
    }
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  NC.esc = esc;
  NC.PokerUI = PokerUI;
})(window);
