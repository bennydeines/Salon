/* ==========================================================================
   main.js – Menü, Einstellungen, Spielstart/-ende
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = root.NC;
  const { UI, Bots } = NC;
  const { el, fmt } = UI;
  const $ = s => document.querySelector(s);

  const SPEEDS = { real: { speed: 1, anim: 1, label: 'Realistisch' }, fast: { speed: 0.5, anim: 0.8, label: 'Flott' }, turbo: { speed: 0.18, anim: 0.55, label: 'Turbo' } };
  const DEFAULTS = {
    game: 'poker', mode: 'single', name1: 'Benny', name2: 'Sanni', botsPoker: 5, botsBj: 3, botType: 'mix', speed: 'real',
    stack: '1000', blindSpeed: '10', bankroll: '1000', minBet: '10', decks: '6', h17: 's17', hints: 'on', sound: true
  };
  let S = Object.assign({}, DEFAULTS);
  try { Object.assign(S, JSON.parse(localStorage.getItem('salon-nocturne') || '{}')); } catch (e) { /* ohne Speicher weiter */ }
  const save = () => { try { localStorage.setItem('salon-nocturne', JSON.stringify(S)); } catch (e) { /* egal */ } };

  const App = {
    stage: $('#stage'), dock: $('#dock'), engine: null, ui: null, runId: 0,
    get speedMul() { return SPEEDS[S.speed].speed; },
    get animMul() { return SPEEDS[S.speed].anim; },
    setInfo(html) { $('#info').innerHTML = html; },
    ticker(html) { $('#ticker').innerHTML = html; },

    start() {
      UI.Sound.init(); UI.Sound.enabled = S.sound;
      this.stop();
      const runId = ++this.runId;
      const coop = S.mode === 'coop';
      const humans = coop ? 2 : 1;
      const isPoker = S.game === 'poker';
      const nBots = clampBots(isPoker ? S.botsPoker : S.botsBj);
      const names = [S.name1.trim() || 'Spieler 1', S.name2.trim() || 'Spieler 2'];
      const taken = new Set(names);
      const bots = [];
      for (let i = 0; i < nBots; i++) {
        const b = Bots.make(isPoker ? 'poker' : 'blackjack', taken, S.botType === 'mix' ? null : S.botType);
        taken.add(b.name); bots.push({ name: b.name, personality: b.personality });
      }
      const hs = [0, 1].slice(0, humans).map(slot => ({ name: names[slot], isHuman: true, slot }));
      let players;
      if (isPoker) {
        // Koop: P2 sitzt unten rechts (Index 0), P1 unten links (Index 1) – passend zu den Panels
        players = coop ? [hs[1], hs[0], ...bots] : [hs[0], ...bots];
      } else {
        // Blackjack: Index 0 = First Base (rechts). Menschen in die Mitte.
        const n = humans + nBots;
        players = new Array(n);
        if (coop) { const mid = Math.floor((n - 1) / 2); players[mid] = hs[1]; players[mid + 1] = hs[0]; }
        else players[Math.floor((n - 1) / 2)] = hs[0];
        let bi = 0; for (let i = 0; i < n; i++) if (!players[i]) players[i] = bots[bi++];
      }
      const cfg = isPoker
        ? { players, startStack: +S.stack, handsPerLevel: +S.blindSpeed, humans }
        : { players, bankroll: +S.bankroll, decks: +S.decks, minBet: +S.minBet, maxBet: +S.minBet * 100, h17: S.h17 === 'h17', hints: S.hints === 'on', refillBots: true, humans, goal: coop ? +S.bankroll * humans * 2 : +S.bankroll * 2 };
      const ui = isPoker ? new NC.PokerUI(this, cfg) : new NC.BlackjackUI(this, cfg);
      const engine = isPoker ? new NC.PokerEngine(cfg, ui.io()) : new NC.BlackjackEngine(cfg, ui.io());
      this.ui = ui; this.engine = engine; this.cfg = cfg;
      $('#menu').classList.add('hidden'); $('#game').classList.remove('hidden');
      this.closeOverlay();
      this.ticker(isPoker ? `Turnier startet – <b>${nBots}</b> Bots am Tisch` : `Willkommen am Tisch – <b>${nBots}</b> Bots spielen mit`);
      UI.Fx.attach($('#fx'));
      requestAnimationFrame(() => {
        ui.build(engine);
        engine.run().catch(err => { console.error(err); if (runId === this.runId) this.ticker('Fehler: ' + NC.esc(err.message)); });
      });
      updateTopButtons();
    },

    stop() {
      if (this.engine) this.engine.stop();
      if (this.ui) this.ui.destroy();
      this.engine = null; this.ui = null;
    },

    toMenu() {
      this.stop();
      this.closeOverlay();
      $('#game').classList.add('hidden'); $('#menu').classList.remove('hidden');
      this.stage.innerHTML = ''; this.dock.innerHTML = '';
    },

    overlay(html, binds) {
      const o = el('div', 'overlay'); o.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
      $('#overlayRoot').innerHTML = ''; $('#overlayRoot').append(o);
      Object.entries(binds || {}).forEach(([sel, fn]) => { const b = o.querySelector(sel); if (b) b.addEventListener('click', fn); });
      const first = o.querySelector('button'); if (first) first.focus();
    },
    closeOverlay() { $('#overlayRoot').innerHTML = ''; },

    gameOver(m) {
      setTimeout(() => {
        if (m.win) { UI.Sound.win(); UI.Fx.burst(innerWidth / 2, innerHeight / 3, 160); } else UI.Sound.lose();
        this.overlay(`
          <h2>${m.title}</h2><p>${NC.esc(m.sub)}</p>
          <table>${m.rows.map(r => `<tr><td>${NC.esc(r[0])}</td><td style="color:var(--ivory-dim);font-size:12px">${NC.esc(r[1])}</td><td class="r">${r[2]}</td></tr>`).join('')}</table>
          <p style="font-size:12px">${m.stats}</p>
          <div class="btns"><button type="button" class="btn-start" id="again">Nochmal</button><button type="button" class="btn-ghost" id="tomenu">Menü</button></div>`,
        { '#again': () => this.start(), '#tomenu': () => this.toMenu() });
      }, 900);
    },

    goalReached(total) {
      UI.Sound.win(); UI.Fx.burst(innerWidth / 2, innerHeight / 3, 160);
      this.overlay(`<h2>Ziel <b>erreicht</b></h2><p>Budget verdoppelt: ${fmt(total)}. Aufhören, solange es am schönsten ist – oder weiter?</p>
        <div class="btns"><button type="button" class="btn-start" id="cont">Weiterspielen</button><button type="button" class="btn-ghost" id="tomenu">Mit Gewinn gehen</button></div>`,
      { '#cont': () => this.closeOverlay(), '#tomenu': () => this.toMenu() });
    },

    confirmMenu() {
      this.overlay(`<h2>Tisch <b>verlassen?</b></h2><p>Das laufende Spiel wird beendet.</p>
        <div class="btns"><button type="button" class="btn-ghost" id="stay">Weiterspielen</button><button type="button" class="btn-start" id="leave">Zum Menü</button></div>`,
      { '#stay': () => this.closeOverlay(), '#leave': () => this.toMenu() });
    }
  };
  NC.App = App;

  /* ---------------------------- Menü-Logik ---------------------------- */
  function botLimits() {
    const humans = S.mode === 'coop' ? 2 : 1;
    return S.game === 'poker' ? { min: 1, max: 9 - humans } : { min: 0, max: 7 - humans };
  }
  function clampBots(v) { const { min, max } = botLimits(); v = parseInt(v, 10); if (!Number.isFinite(v)) v = min; return Math.max(min, Math.min(max, v)); }
  const botKey = () => S.game === 'poker' ? 'botsPoker' : 'botsBj';

  function renderMenu() {
    document.querySelectorAll('.game-tile').forEach(t => t.setAttribute('aria-pressed', String(t.dataset.game === S.game)));
    document.querySelectorAll('.seg[data-setting]').forEach(seg => {
      const k = seg.dataset.setting;
      seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S[k])));
    });
    document.querySelectorAll('.coop-only').forEach(e => e.classList.toggle('hidden', S.mode !== 'coop'));
    document.querySelectorAll('.poker-only').forEach(e => e.classList.toggle('hidden', S.game !== 'poker'));
    document.querySelectorAll('.bj-only').forEach(e => e.classList.toggle('hidden', S.game !== 'blackjack'));
    const { min, max } = botLimits();
    const inp = $('#bots'); inp.min = min; inp.max = max;
    S[botKey()] = clampBots(S[botKey()]);
    inp.value = S[botKey()];
    $('#botsWarn').textContent = '';
    $('#botsWarn').classList.remove('warn'); $('#botsWarn').classList.add('hint');
    $('#botsWarn').textContent = `${min}–${max} Bots möglich (${S.game === 'poker' ? 'max. 9' : 'max. 7'} Plätze am Tisch)`;
    // Bot-Typen
    const types = S.game === 'poker' ? Bots.POKER_TYPES : Bots.BJ_TYPES;
    const sel = $('#botType');
    sel.innerHTML = `<option value="mix">Zufällig gemischt</option>` + types.map(t => `<option value="${t.id}">Nur „${t.label}“</option>`).join('');
    if (S.botType !== 'mix' && !types.some(t => t.id === S.botType)) S.botType = 'mix';
    sel.value = S.botType;
    const t = types.find(x => x.id === S.botType);
    $('#botTypeHint').textContent = t ? t.trait : types.map(x => x.label.replace(/^(Der|Die|Das) /, '')).join(' · ');
    $('#name1').value = S.name1; $('#name2').value = S.name2;
    ['stack', 'blindSpeed', 'bankroll', 'minBet', 'decks'].forEach(k => { $('#' + k).value = S[k]; });
    renderKeys();
    save();
  }

  function renderKeys() {
    const K = UI.KEYLABELS;
    const coop = S.mode === 'coop';
    const rows = S.game === 'poker'
      ? [['Fold', 'a1'], ['Check / Call', 'a2'], ['Bet / Raise', 'a3'], ['All-in', 'a4'], ['Raise − / +', 'minus', 'plus'], ['Karten ansehen (halten)', 'confirm']]
      : [['Karte', 'a1'], ['Stehen', 'a2'], ['Verdoppeln', 'a3'], ['Split', 'a4'], ['Aufgeben', 'a5'], ['Einsatz − / +', 'minus', 'plus'], ['Einsatz setzen', 'confirm']];
    const cell = (slot, r) => r.slice(1).map(k => `<kbd>${K[slot][k]}</kbd>`).join(' ');
    $('#keysTable').innerHTML = `<tr><td></td><td>${coop ? 'Spieler 1' : 'Taste'}</td>${coop ? '<td>Spieler 2</td>' : ''}</tr>` +
      rows.filter(r => !(r[1] === 'confirm' && S.game === 'poker' && !coop)).map(r => `<tr><td>${r[0]}</td><td>${cell(0, r)}</td>${coop ? `<td>${cell(1, r)}</td>` : ''}</tr>`).join('');
  }

  function buildFans() {
    const fans = { poker: [48, 49, 44, 40, 51], blackjack: [50, 37] };
    document.querySelectorAll('[data-fan]').forEach(f => {
      const cards = fans[f.dataset.fan];
      cards.forEach((c, i) => {
        const w = UI.cardEl(c, false, { jitter: false });
        const mid = (cards.length - 1) / 2;
        w.style.left = (20 + i * (f.dataset.fan === 'poker' ? 16 : 30)) + 'px';
        w.style.transform = `rotate(${(i - mid) * 9}deg) translateY(${Math.abs(i - mid) * 4}px)`;
        f.append(w);
      });
    });
  }

  function updateTopButtons() {
    $('#speedBtn').textContent = SPEEDS[S.speed].label;
    $('#soundBtn').textContent = S.sound ? 'Ton an' : 'Ton aus';
  }

  // Events
  document.querySelectorAll('.game-tile').forEach(t => t.addEventListener('click', () => { S.game = t.dataset.game; renderMenu(); }));
  document.querySelectorAll('.seg[data-setting]').forEach(seg => seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; S[seg.dataset.setting] = b.dataset.v; renderMenu();
  }));
  document.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { S[botKey()] = clampBots(S[botKey()] + +b.dataset.step); renderMenu(); }));
  $('#bots').addEventListener('change', e => {
    const raw = parseInt(e.target.value, 10);
    const v = clampBots(raw);
    S[botKey()] = v; renderMenu();
    if (!Number.isFinite(raw) || raw !== v) { const w = $('#botsWarn'); w.classList.add('warn'); w.textContent = `Auf ${v} angepasst – ${botLimits().min}–${botLimits().max} sind möglich.`; }
  });
  $('#botType').addEventListener('change', e => { S.botType = e.target.value; renderMenu(); });
  $('#name1').addEventListener('input', e => { S.name1 = e.target.value; save(); });
  $('#name2').addEventListener('input', e => { S.name2 = e.target.value; save(); });
  ['stack', 'blindSpeed', 'bankroll', 'minBet', 'decks'].forEach(k => $('#' + k).addEventListener('change', e => { S[k] = e.target.value; save(); }));
  $('#startBtn').addEventListener('click', () => App.start());
  $('#menuBtn').addEventListener('click', () => App.confirmMenu());
  $('#speedBtn').addEventListener('click', () => { const ks = Object.keys(SPEEDS); S.speed = ks[(ks.indexOf(S.speed) + 1) % ks.length]; save(); updateTopButtons(); });
  $('#soundBtn').addEventListener('click', () => { S.sound = !S.sound; UI.Sound.init(); UI.Sound.enabled = S.sound; save(); updateTopButtons(); });
  root.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#game').classList.contains('hidden')) { if ($('#overlayRoot').childElementCount) App.closeOverlay(); else App.confirmMenu(); } });

  UI.Keys.bind();
  buildFans();
  renderMenu();
  updateTopButtons();
})(window);
