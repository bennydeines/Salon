/* ==========================================================================
   blackjack-ui.js – Tisch, Shoe, Sitzplätze, Splitscreen-Panels
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = root.NC;
  const { UI, Cards } = NC;
  const { el, fmt, Sound } = UI;
  const esc = s => NC.esc(s);

  const ACTION_LABEL = { hit: 'Karte', stand: 'Steht', double: 'Verdoppelt', split: 'Split', surrender: 'Aufgabe' };
  const RESULT_LABEL = { win: 'Gewonnen', blackjack: 'Blackjack!', push: 'Push', lose: 'Verloren', bust: 'Bust', surrender: 'Aufgegeben' };

  class BlackjackUI {
    constructor(app, cfg) {
      this.app = app; this.cfg = cfg;
      this.stage = app.stage; this.dock = app.dock;
      this.pending = new Map();
    }

    build(engine) {
      this.engine = engine;
      const st = this.stage; st.innerHTML = '';
      const table = el('div', 'table bj'); this.table = table;
      const rule = this.cfg.h17 ? 'Dealer zieht auf Soft 17' : 'Dealer steht auf 17';
      table.insertAdjacentHTML('beforeend', `
        <div class="felt-print"><svg viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <path id="arc1" d="M 160 160 Q 500 430 840 160"/>
            <path id="arc2" d="M 250 110 Q 500 270 750 110"/>
          </defs>
          <text font-size="26" fill="currentColor" text-anchor="middle"><textPath href="#arc1" startOffset="50%">BLACKJACK ZAHLT 3 ZU 2</textPath></text>
          <text font-size="14" fill="currentColor" opacity=".8" text-anchor="middle" letter-spacing="2"><textPath href="#arc2" startOffset="50%">${rule.toUpperCase()} · VERSICHERUNG 2 ZU 1</textPath></text>
        </svg></div>`);
      this.shoeEl = el('div', 'shoe', '<div class="fill"></div><div class="cut"></div>');
      this.discardEl = el('div', 'discard', '<div class="pile" style="height:0"></div>');
      this.dealerEl = el('div', 'bj-dealer', '<div class="cards"></div><div class="total-tag"></div>');
      this.centerMsg = el('div', 'center-msg');
      table.append(this.shoeEl, this.discardEl, this.dealerEl, this.centerMsg);
      this.dealerCards = this.dealerEl.querySelector('.cards');
      this.dealerTotal = this.dealerEl.querySelector('.total-tag');

      this.seatEls = [];
      engine.seats.forEach((s, i) => {
        const seat = el('div', 'bj-seat');
        table.append(seat);
        this.seatEls.push(seat);
        this.buildSeat(i);
      });
      this.positionSeats();
      this._onResize = () => this.positionSeats();
      root.addEventListener('resize', this._onResize);
      st.append(table);
      this.updateShoe();
      this.buildDock();
      this.setInfo();
    }

    /** Plätze auf einem Bogen verteilen; im Hochformat weiter gespreizt */
    positionSeats() {
      const n = this.seatEls.length;
      const portrait = this.stage.clientHeight > this.stage.clientWidth;
      const [t0, t1, ry, cy] = portrait ? [6, 174, 50, 46] : [22, 158, 47, 50];
      this.seatEls.forEach((seat, i) => {
        const t = n === 1 ? 90 : t0 + i * ((t1 - t0) / (n - 1)); // i=0 rechts (First Base)
        const a = t * Math.PI / 180;
        // Ankerpunkt = Unterkante des Namensschilds; Karten wachsen Richtung Dealer
        seat.style.left = (50 + Math.cos(a) * (portrait ? 37 : 41)) + '%';
        seat.style.top = (cy + Math.sin(a) * ry) + '%';
      });
    }

    buildSeat(i) {
      const s = this.engine.seats[i];
      const seat = this.seatEls[i];
      seat.className = 'bj-seat' + (s.isHuman ? ' human p' + (s.slot + 1) : '');
      seat.innerHTML = '';
      const hands = el('div', 'hands');
      const circle = el('div', 'bet-circle', '<div class="stackslot"></div><div class="amt num"></div>');
      const plaque = el('div', 'plaque');
      if (s.empty) {
        plaque.innerHTML = '<div class="empty-seat">Platz frei</div>';
        plaque.style.justifyContent = 'center';
      } else {
        const color = s.isHuman ? (s.slot === 1 ? 'var(--azure)' : 'var(--brass)') : s.p.color;
        const av = UI.avatar(s.name, color);
        const who = el('div', 'who', '<div class="name"></div><div class="trait"></div><div class="stack num"></div>');
        who.querySelector('.name').textContent = s.name;
        who.querySelector('.trait').textContent = s.isHuman ? (this.cfg.humans === 2 ? 'Spieler ' + (s.slot + 1) : 'Du') : s.p.label;
        if (!s.isHuman) plaque.title = s.p.label + ' – ' + s.p.trait;
        plaque.append(av, who, el('div', 'act-badge'));
        seat._av = av; seat._stack = who.querySelector('.stack');
      }
      seat.append(hands, circle, plaque);
      seat._hands = hands; seat._circle = circle; seat._plaque = plaque; seat._badge = plaque.querySelector('.act-badge');
      seat._handEls = [];
      if (seat._stack) seat._stack.textContent = fmt(s.bankroll);
    }

    buildDock() {
      const d = this.dock; d.innerHTML = '';
      const humans = this.engine.seats.filter(s => s.isHuman).sort((a, b) => a.slot - b.slot);
      d.className = 'dock' + (humans.length === 2 ? ' split' : '');
      this.panels = [];
      humans.forEach(s => {
        const slot = s.slot, K = UI.KEYLABELS[slot];
        const pp = el('section', 'pp p' + (slot + 1));
        pp.style.gridTemplateColumns = '1fr';
        pp.innerHTML = `
          <div class="head"><span class="pname"></span><span class="pstack num"></span><span class="status" aria-live="polite"></span></div>
          <div class="controls">
            <div class="row mode-bet">
              <span class="betview num">0</span>
              ${[5, 25, 100, 500].map(v => `<button type="button" class="chip-btn" data-chip="${v}" aria-label="${v} setzen"><div class="chip d${v}"><span>${v}</span></div></button>`).join('')}
              <button type="button" class="act mini" data-a="minus">− <kbd>${K.minus}</kbd></button>
              <button type="button" class="act mini" data-a="plus">+ <kbd>${K.plus}</kbd></button>
              <button type="button" class="act mini" data-a="clear">Löschen</button>
              <button type="button" class="act primary" data-a="confirm">Setzen <kbd>${K.confirm}</kbd></button>
            </div>
            <div class="row mode-ins hidden">
              <span class="ins-q"></span>
              <button type="button" class="act primary" data-a="a1">Ja <kbd>${K.a1}</kbd></button>
              <button type="button" class="act" data-a="a2">Nein <kbd>${K.a2}</kbd></button>
            </div>
            <div class="row mode-play hidden">
              <button type="button" class="act primary" data-a="a1">Karte <kbd>${K.a1}</kbd></button>
              <button type="button" class="act" data-a="a2">Stehen <kbd>${K.a2}</kbd></button>
              <button type="button" class="act" data-a="a3">Verdoppeln <kbd>${K.a3}</kbd></button>
              <button type="button" class="act" data-a="a4">Split <kbd>${K.a4}</kbd></button>
              <button type="button" class="act danger" data-a="a5">Aufgeben <kbd>${K.a5}</kbd></button>
            </div>
            <div class="hint-line"></div>
          </div>`;
        pp.querySelector('.pname').textContent = s.name;
        const panel = {
          slot, s, root: pp, status: pp.querySelector('.status'), stack: pp.querySelector('.pstack'), hint: pp.querySelector('.hint-line'),
          modes: { bet: pp.querySelector('.mode-bet'), ins: pp.querySelector('.mode-ins'), play: pp.querySelector('.mode-play') },
          betview: pp.querySelector('.betview'), mode: null, bet: 0
        };
        pp.addEventListener('click', e => {
          const b = e.target.closest('button'); if (!b || b.disabled) return;
          UI.Sound.init();
          if (b.dataset.chip) this.addChip(panel, +b.dataset.chip);
          else if (b.dataset.a) this.onPanelAction(panel, b.dataset.a);
        });
        d.append(pp);
        this.panels[slot] = panel;
        UI.Keys.set(slot, (act, down, repeat) => {
          if (!down) return;
          if (repeat && act !== 'minus' && act !== 'plus') return;
          this.onPanelAction(panel, act, true);
        });
        this.setMode(panel, null);
      });
      this.updateBankrolls();
    }

    setInfo() {
      const e = this.engine;
      this.app.setInfo(`Runde <b>${e.round || 1}</b> · <b>${e.cfg.decks}</b> Decks · Einsatz <b class="num">${fmt(e.cfg.minBet)}–${fmt(e.cfg.maxBet)}</b>`);
    }

    updateShoe() {
      const sh = this.engine.shoe;
      const left = 1 - sh.pos / sh.cards.length;
      this.shoeEl.querySelector('.fill').style.transform = `scaleX(${left.toFixed(3)})`;
      this.shoeEl.querySelector('.cut').style.left = (6 + 88 * (1 - sh.cutAt / sh.cards.length)) + '%';
      this.discardEl.querySelector('.pile').style.height = Math.min(100, (sh.pos / sh.cards.length) * 130) + '%';
    }

    updateBankrolls() {
      this.engine.seats.forEach((s, i) => { const se = this.seatEls[i]; if (se._stack) se._stack.textContent = fmt(s.bankroll); });
      (this.panels || []).forEach(pn => { if (pn) pn.stack.textContent = fmt(pn.s.bankroll); });
      const humans = this.engine.seats.filter(s => s.isHuman);
      if (humans.length === 2 && this.cfg.goal) {
        const tot = humans.reduce((a, s) => a + s.bankroll + s.hands.reduce((x, h) => x + (h.settled ? 0 : h.bet), 0), 0);
        this.app.setInfo(`Runde <b>${this.engine.round}</b> · Team <b class="num">${fmt(tot)}</b> / Ziel <b class="num">${fmt(this.cfg.goal)}</b>`);
      }
    }

    badge(i, text, cls) {
      const b = this.seatEls[i]._badge; if (!b) return;
      b.className = 'act-badge' + (cls ? ' ' + cls : '');
      b.textContent = text || '';
      if (text) { void b.offsetWidth; b.classList.add('show'); }
    }

    msg(text, ms) {
      this.centerMsg.textContent = text; this.centerMsg.classList.add('show');
      clearTimeout(this._msgT); this._msgT = setTimeout(() => this.centerMsg.classList.remove('show'), ms || 1500);
    }

    setCircle(i, amount) {
      const c = this.seatEls[i]._circle;
      const slot = c.querySelector('.stackslot'); slot.innerHTML = '';
      if (amount > 0) slot.append(UI.chipStack(amount, 5));
      c.querySelector('.amt').textContent = amount > 0 ? fmt(amount) : '';
    }

    /** Hände eines Sitzes neu aufbauen (nach Split) */
    renderHands(i) {
      const s = this.engine.seats[i], seat = this.seatEls[i];
      seat._hands.innerHTML = ''; seat._handEls = [];
      s.hands.forEach((h, hi) => {
        const he = this.makeHandEl(s.hands.length > 1);
        seat._hands.append(he); seat._handEls.push(he);
        h.cards.forEach((c, k) => this.placeCard(he, UI.cardEl(c, false, { jitterAmt: 0.5 }), k, h.doubled && k === 2));
        this.setTotal(he, h);
      });
    }

    makeHandEl(small) {
      const he = el('div', 'bj-hand' + (small ? ' small' : ''), '<div class="cards"></div><div class="total-tag"></div>');
      he._cards = he.querySelector('.cards'); he._total = he.querySelector('.total-tag'); he._n = 0;
      return he;
    }

    placeCard(he, w, k, sideways) {
      // Kaskade: jede Karte leicht nach oben/rechts versetzt – wie am echten Tisch
      const small = he.classList.contains('small');
      w.style.left = `calc(${k} * ${small ? 1.2 : 1.5}cqmin)`;
      w.style.bottom = `calc(${k} * ${small ? 1 : 1.2}cqmin)`;
      if (sideways) w.classList.add('sideways');
      he._cards.append(w); he._n = k + 1;
    }

    setTotal(he, h) {
      const v = Cards.bjValue(h.cards);
      const t = he._total;
      t.className = 'total-tag';
      if (!h.cards.length) { t.textContent = ''; return; }
      if (Cards.isBlackjack(h.cards) && !h.fromSplit) { t.textContent = 'BJ'; t.classList.add('bj'); }
      else if (v.total > 21) { t.textContent = v.total; t.classList.add('bust'); }
      else t.textContent = v.soft && v.total < 21 ? `${v.total - 10}/${v.total}` : v.total;
    }

    dealerTotalText() {
      const dc = this.engine.dealer.cards;
      if (!dc.length) { this.dealerTotal.textContent = ''; return; }
      const vis = this.engine.dealer.holeHidden ? [dc[0]] : dc;
      const v = Cards.bjValue(vis);
      this.dealerTotal.className = 'total-tag' + (v.total > 21 ? ' bust' : (!this.engine.dealer.holeHidden && Cards.isBlackjack(dc) ? ' bj' : ''));
      this.dealerTotal.textContent = !this.engine.dealer.holeHidden && Cards.isBlackjack(dc) ? 'Blackjack' : (v.soft && v.total < 21 && !this.engine.dealer.holeHidden && dc.length > 1 ? `${v.total}` : v.total);
    }

    io() {
      const self = this;
      return {
        get speedMul() { return self.app.speedMul; },
        emit: (t, d) => self.on(t, d),
        wait: ms => UI.sleep(ms * self.app.animMul),
        humanBet: (s, o) => self.askBet(s, o),
        humanInsurance: (s, o) => self.askInsurance(s, o),
        humanAction: (s, hi, o, x) => self.askAction(s, hi, o, x)
      };
    }

    on(type, d) {
      const e = this.engine;
      switch (type) {
        case 'roundStart':
          this.setInfo(); this.updateShoe(); this.updateBankrolls();
          break;
        case 'shuffle':
          this.msg('Neuer Shoe wird gemischt …', 1700); Sound.shuffle();
          this.app.ticker('Der Dealer mischt einen <b>neuen Shoe</b>');
          setTimeout(() => this.updateShoe(), 400);
          break;
        case 'seatJoin': this.buildSeat(d.seat); this.app.ticker(`<b>${esc(e.seats[d.seat].name)}</b> setzt sich an den Tisch (${e.seats[d.seat].p.label})`); break;
        case 'seatLeave': this.buildSeat(d.seat); this.app.ticker('Ein Spieler ist pleite und verlässt den Tisch'); break;
        case 'betting':
          this.msg('Einsätze bitte', 1300);
          break;
        case 'bet':
          this.setCircle(d.seat, d.amount);
          UI.flyChips(this.seatEls[d.seat]._plaque, this.seatEls[d.seat]._circle, d.amount, 2);
          Sound.chip(); this.updateBankrolls();
          break;
        case 'deal': {
          const seat = this.seatEls[d.seat];
          const s = e.seats[d.seat];
          if (!seat._handEls[d.hand]) { const he = this.makeHandEl(s.hands.length > 1); seat._hands.append(he); seat._handEls[d.hand] = he; }
          const he = seat._handEls[d.hand];
          const w = UI.cardEl(d.card, false, { jitterAmt: 0.5 });
          this.placeCard(he, w, he._n, d.sideways);
          UI.flyFrom(w, this.shoeEl, 360);
          Sound.card();
          this.setTotal(he, s.hands[d.hand]);
          this.updateShoe();
          break;
        }
        case 'dealerDeal': {
          const w = UI.cardEl(d.card, d.faceDown, { jitterAmt: 0.4 });
          this.dealerCards.append(w);
          UI.flyFrom(w, this.shoeEl, 380).then(() => { if (!d.faceDown && this.dealerCards.childElementCount > 2) Sound.flip(); });
          Sound.card();
          this.dealerTotalText();
          this.updateShoe();
          break;
        }
        case 'insuranceOffer': this.msg('Versicherung?', 1600); break;
        case 'insurance':
          this.badge(d.seat, 'Versichert ' + fmt(d.amount));
          Sound.chip(); this.updateBankrolls();
          break;
        case 'peek': {
          this.msg('Dealer prüft auf Blackjack …', 1000);
          const hole = this.dealerCards.children[1];
          if (hole) hole.animate([{ transform: getComputedStyle(hole).transform }, { transform: 'translateY(-12%) rotate(-4deg)' }, { transform: getComputedStyle(hole).transform }], { duration: 700, easing: 'ease-in-out' });
          break;
        }
        case 'dealerBlackjack': this.msg('Dealer hat Blackjack', 1600); break;
        case 'noBlackjack': this.msg('Kein Blackjack – weiter geht\'s', 1200); break;
        case 'insurancePaid': this.badge(d.seat, 'Versicherung +' + fmt(d.amount), 'win'); this.updateBankrolls(); break;
        case 'insuranceLost': this.badge(d.seat, 'Versicherung verloren', 'fold'); break;
        case 'dealerReveal': {
          const hole = this.dealerCards.children[1];
          UI.reveal(hole, d.cards[1]); Sound.flip();
          this.dealerTotalText();
          break;
        }
        case 'turn': {
          this.seatEls.forEach((se, i) => se._handEls.forEach((he, hi) => he.classList.toggle('active', i === d.seat && hi === d.hand)));
          const s = e.seats[d.seat];
          if (!s.isHuman) {
            this.app.ticker(`<b>${esc(s.name)}</b> ist dran (${s.p.label})`);
            UI.think(this.seatEls[d.seat]._av, s.p.think[0] * this.app.speedMul);
          }
          break;
        }
        case 'action': {
          const s = e.seats[d.seat];
          UI.stopThink(this.seatEls[d.seat]._av);
          this.badge(d.seat, ACTION_LABEL[d.action], d.action === 'double' || d.action === 'split' ? 'raise' : d.action === 'surrender' ? 'fold' : '');
          if (d.action === 'stand') Sound.knock();
          const he = this.seatEls[d.seat]._handEls[d.hand];
          const tot = he ? he._total.textContent : '';
          this.app.ticker(`<b>${esc(s.name)}</b>: ${ACTION_LABEL[d.action]}${d.action === 'stand' ? ' bei ' + tot : ''}`);
          break;
        }
        case 'double':
          this.setCircle(d.seat, e.seats[d.seat].hands.reduce((a, h) => a + h.bet, 0));
          UI.flyChips(this.seatEls[d.seat]._plaque, this.seatEls[d.seat]._circle, d.bet, 2);
          Sound.chip(); this.updateBankrolls();
          break;
        case 'split':
          this.renderHands(d.seat);
          this.setCircle(d.seat, e.seats[d.seat].hands.reduce((a, h) => a + h.bet, 0));
          Sound.chip(); this.updateBankrolls();
          break;
        case 'settle': this.onSettle(d); break;
        case 'dealerDone':
          this.seatEls.forEach(se => se._handEls.forEach(he => he.classList.remove('active')));
          this.dealerTotalText();
          if (d.bust) this.msg('Dealer überkauft!', 1300);
          break;
        case 'roundEnd': {
          this.updateBankrolls();
          d.seats.forEach(r => {
            const s = e.seats[r.id];
            if (s.isHuman && r.net !== 0) this.app.ticker(`<b>${esc(s.name)}</b> ${r.net > 0 ? 'gewinnt' : 'verliert'} diese Runde ${fmt(Math.abs(r.net))}`);
          });
          break;
        }
        case 'cleanup': this.cleanup(); break;
        case 'chat': if (this.seatEls[d.seat]) UI.bubble(this.seatEls[d.seat], d.text); break;
        case 'goal': this.app.goalReached(d.total); break;
        case 'gameOver': this.app.gameOver(this.resultModel()); break;
      }
    }

    onSettle(d) {
      const e = this.engine, s = e.seats[d.seat], seat = this.seatEls[d.seat];
      const he = seat._handEls[d.hand];
      if (he) {
        const old = he.querySelector('.result-tag'); if (old) old.remove();
        he.append(el('div', 'result-tag ' + d.result, RESULT_LABEL[d.result] + (d.payout > d.bet ? ' +' + fmt(d.payout - d.bet) : '')));
      }
      if (d.payout > d.bet) { UI.flyChips(this.dealerEl, seat._circle, d.payout - d.bet, 3); Sound.chip(); }
      else if (d.payout < d.bet) UI.flyChips(seat._circle, this.dealerEl, d.bet - d.payout, 2);
      if (s.isHuman) {
        if (d.result === 'blackjack' || d.result === 'win') {
          Sound.win();
          if (d.result === 'blackjack' || d.bet >= e.cfg.minBet * 10) { const r = (he || seat).getBoundingClientRect(); UI.Fx.burst(r.left + r.width / 2, r.top, d.result === 'blackjack' ? 90 : 50); }
        } else if (d.result === 'bust' || d.result === 'lose') Sound.lose();
      }
      this.updateBankrolls();
    }

    cleanup() {
      // Karten wandern in den Ablagestapel. Nur die JETZT vorhandenen Elemente werden entfernt –
      // so kann die nächste Runde (Einsätze der Bots) sofort beginnen, ohne dass etwas gelöscht wird.
      const oldHands = [...this.stage.querySelectorAll('.bj-hand')];
      const oldDealer = [...this.dealerCards.children];
      const all = [...this.stage.querySelectorAll('.bj-hand .cardwrap')].concat(oldDealer);
      const dr = this.discardEl.getBoundingClientRect();
      all.forEach((w, i) => {
        const r = w.getBoundingClientRect();
        w.animate([{ opacity: 1 }, { transform: `translate(${dr.left - r.left}px, ${dr.top - r.top}px) rotate(80deg) scale(.6)`, opacity: 0 }], { duration: 380, delay: i * 12, easing: 'ease-in', fill: 'forwards' });
      });
      oldHands.forEach(h => { const t = h.querySelector('.total-tag'); if (t) t.style.visibility = 'hidden'; const rt = h.querySelector('.result-tag'); if (rt) rt.remove(); });
      this.seatEls.forEach((se, i) => { se._handEls = []; this.setCircle(i, 0); this.badge(i, ''); });
      this.dealerTotal.textContent = '';
      setTimeout(() => {
        oldHands.forEach(h => h.remove());
        oldDealer.forEach(c => c.remove());
        this.updateShoe();
      }, 400 + all.length * 12);
    }

    resultModel() {
      const e = this.engine;
      const humans = e.seats.filter(s => s.isHuman);
      return {
        title: 'Bank<b>rott</b>', win: false,
        sub: humans.length > 1 ? 'Euer Budget ist aufgebraucht. Das Haus gewinnt – diesmal.' : 'Dein Budget ist aufgebraucht. Das Haus gewinnt – diesmal.',
        rows: e.seats.filter(s => !s.empty).map(s => [s.name, s.isHuman ? (humans.length > 1 ? 'Spieler ' + (s.slot + 1) : 'Du') : s.p.label, fmt(s.bankroll)]),
        stats: `${e.round} Runden gespielt · Höchststand ${fmt(Math.max(...humans.map(s => s.peak)))}`
      };
    }

    /* ----------------------------- Menschliche Eingaben ----------------------------- */
    setMode(pn, mode) {
      pn.mode = mode;
      Object.entries(pn.modes).forEach(([k, m]) => m.classList.toggle('hidden', k !== (mode || 'play')));
      pn.root.querySelectorAll('button').forEach(b => b.disabled = !mode);
      pn.root.classList.toggle('myturn', !!mode);
      if (!mode) { pn.status.textContent = pn.s.bankroll < this.engine.cfg.minBet && !pn.s.hands.length ? 'Kein Budget mehr' : 'Warte …'; pn.hint.textContent = ''; }
    }

    askBet(s, o) {
      const pn = this.panels[s.slot];
      pn.betOpts = o;
      pn.bet = Math.max(o.min, Math.min(o.max, o.last || o.min));
      pn._fresh = true;
      this.setMode(pn, 'bet');
      pn.status.textContent = 'Einsatz wählen';
      pn.root.querySelectorAll('[data-chip]').forEach(b => b.disabled = +b.dataset.chip > o.max);
      this.showBet(pn);
      Sound.turn();
      return new Promise(r => this.pending.set(s.slot, r));
    }
    showBet(pn) {
      pn.betview.textContent = fmt(pn.bet);
      pn.hint.innerHTML = `Min ${fmt(pn.betOpts.min)} · Max ${fmt(pn.betOpts.max)}`;
    }
    addChip(pn, v) {
      if (pn.mode !== 'bet') return;
      // erster Chip-Klick ersetzt den Vorschlag, weitere Klicks addieren
      const base = pn._fresh ? 0 : pn.bet;
      pn.bet = Math.max(pn.betOpts.min, Math.min(pn.betOpts.max, base + v));
      pn._fresh = false;
      Sound.chip(); this.showBet(pn);
    }

    askInsurance(s, o) {
      const pn = this.panels[s.slot];
      this.setMode(pn, 'ins');
      pn.modes.ins.querySelector('.ins-q').textContent = `Versicherung für ${fmt(o.cost)}?`;
      pn.status.textContent = 'Dealer zeigt ein Ass';
      pn.hint.innerHTML = this.cfg.hints ? 'Tipp: Laut Basisstrategie <b>keine</b> Versicherung nehmen.' : '';
      Sound.turn();
      return new Promise(r => this.pending.set(s.slot, r));
    }

    askAction(s, hi, o, x) {
      const pn = this.panels[s.slot];
      pn.opts = o;
      this.setMode(pn, 'play');
      const b = k => pn.root.querySelector(`.mode-play [data-a="${k}"]`);
      b('a1').disabled = !o.canHit; b('a2').disabled = false;
      b('a3').disabled = !o.canDouble; b('a4').disabled = !o.canSplit; b('a5').disabled = !o.canSurrender;
      pn.status.textContent = s.hands.length > 1 ? `Du bist dran – Hand ${hi + 1}` : 'Du bist dran';
      pn.hint.innerHTML = this.cfg.hints ? `Basisstrategie: <b>${ACTION_LABEL[x.hint]}</b>` : '';
      Sound.turn();
      return new Promise(r => this.pending.set(s.slot, r));
    }

    resolve(pn, value) {
      const r = this.pending.get(pn.slot);
      if (!r) return;
      this.pending.delete(pn.slot);
      this.setMode(pn, null);
      r(value);
    }

    onPanelAction(pn, a, fromKey) {
      if (!pn.mode) return;
      if (fromKey) {
        const b = pn.modes[pn.mode].querySelector(`[data-a="${a}"]`);
        if (b) { if (b.disabled) return; b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
      }
      if (pn.mode === 'bet') {
        const o = pn.betOpts, step = o.min;
        if (a === 'plus') { pn.bet = Math.min(o.max, pn.bet + step); pn._fresh = false; this.showBet(pn); }
        else if (a === 'minus') { pn.bet = Math.max(o.min, pn.bet - step); pn._fresh = false; this.showBet(pn); }
        else if (a === 'clear') { pn.bet = o.min; pn._fresh = true; this.showBet(pn); }
        else if (a === 'confirm') { pn._fresh = true; this.resolve(pn, pn.bet); }
      } else if (pn.mode === 'ins') {
        if (a === 'a1') this.resolve(pn, true);
        if (a === 'a2') this.resolve(pn, false);
      } else if (pn.mode === 'play') {
        const o = pn.opts;
        const map = { a1: o.canHit && 'hit', a2: 'stand', a3: o.canDouble && 'double', a4: o.canSplit && 'split', a5: o.canSurrender && 'surrender' };
        if (map[a]) this.resolve(pn, map[a]);
      }
    }

    destroy() {
      if (this._onResize) root.removeEventListener('resize', this._onResize);
      for (const [, r] of this.pending) r(false);
      this.pending.clear();
      UI.Keys.clear();
    }
  }

  NC.BlackjackUI = BlackjackUI;
})(window);
