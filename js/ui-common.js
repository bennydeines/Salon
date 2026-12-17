/* ==========================================================================
   ui-common.js – Karten-DOM, Animationen, Sound, Effekte, Tastatur
   Performance: Animationen nur über transform/opacity (GPU), Web Animations
   API statt JS-Frame-Loops; Konfetti-Loop läuft nur, solange Partikel leben.
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = (root.NC = root.NC || {});
  const { Cards } = NC;

  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const fmt = n => Math.round(n).toLocaleString('de-DE');
  const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
  const reduceMotion = () => root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- Karten ---------------- */
  function fillFace(face, c) {
    const r = Cards.RANKS[Cards.rankOf(c)], s = Cards.SUITS[Cards.suitOf(c)];
    face.className = 'face' + (Cards.isRed(c) ? ' red' : '');
    const center = 'JQKA'.includes(r) && r !== 'A'
      ? `<div class="court">${{ J: 'B', Q: 'D', K: 'K' }[r]}</div>`
      : `<div class="pip">${s}</div>`;
    const rl = { J: 'B', Q: 'D', K: 'K', A: 'A' }[r] || r; // deutsche Bilder: Bube, Dame, König
    face.innerHTML = `<div class="corner tl">${rl}<span>${s}</span></div>${center}<div class="corner br">${rl}<span>${s}</span></div>`;
    face.setAttribute('aria-label', Cards.label(c));
  }

  /** Karte erzeugen. Verdeckte Karten enthalten KEINE Info im DOM, bis sie aufgedeckt werden. */
  function cardEl(c, faceDown, opts) {
    const w = el('div', 'cardwrap' + (faceDown ? ' down' : ''));
    const card = el('div', 'card');
    const face = el('div', 'face');
    const back = el('div', 'back');
    card.append(face, back); w.append(card);
    if (!faceDown && c != null) fillFace(face, c);
    w._face = face;
    if (!opts || opts.jitter !== false) jitter(w, opts && opts.jitterAmt);
    return w;
  }
  /** Karten landen nie perfekt gerade – wie echt gepitcht (rein optisch) */
  function jitter(w, amt) {
    const a = amt == null ? 1 : amt;
    w.style.setProperty('--rot', ((Math.random() - 0.5) * 5 * a).toFixed(2) + 'deg');
    w.style.setProperty('--dx', ((Math.random() - 0.5) * 4 * a).toFixed(1) + '%');
    w.style.setProperty('--dy', ((Math.random() - 0.5) * 4 * a).toFixed(1) + '%');
  }
  function reveal(w, c) {
    if (!w) return;
    fillFace(w._face, c);
    // Reflow erzwingen, damit die Flip-Transition sicher läuft
    void w.offsetWidth;
    w.classList.remove('down');
  }
  function hide(w) { if (w) w.classList.add('down'); }

  /** FLIP: Element ist bereits am Ziel im DOM – von fromEl aus einfliegen lassen */
  function flyFrom(w, fromEl, dur, delay) {
    if (!fromEl || reduceMotion()) return Promise.resolve();
    const to = w.getBoundingClientRect();
    const fr = fromEl.getBoundingClientRect();
    if (!to.width || !fr.width) return Promise.resolve();
    const dx = (fr.left + fr.width / 2) - (to.left + to.width / 2);
    const dy = (fr.top + fr.height / 2) - (to.top + to.height / 2);
    const end = getComputedStyle(w).transform;
    const rot = (Math.random() - 0.5) * 40;
    const anim = w.animate([
      { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(.7)`, opacity: 0.4 },
      { opacity: 1, offset: 0.25 },
      { transform: end === 'none' ? 'none' : end, opacity: 1 }
    ], { duration: dur || 380, delay: delay || 0, easing: 'cubic-bezier(.17,.84,.32,1.06)', fill: 'backwards' });
    return anim.finished.catch(() => {});
  }

  /* ---------------- Chips ---------------- */
  const DENOMS = [1000, 500, 100, 25, 5, 1];
  function chipStack(amount, maxDiscs) {
    const wrap = el('div', 'chips-stack');
    const discs = el('div', 'discs');
    let rest = amount, n = 0; const list = [];
    for (const d of DENOMS) { while (rest >= d && n < (maxDiscs || 5)) { list.push(d); rest -= d; n++; } }
    if (!list.length && amount > 0) list.push(1);
    list.reverse().forEach((d, i) => { const c = el('div', 'chip d' + d); c.style.transform = `translateY(${-i * 3}px)`; discs.append(c); });
    wrap.append(discs);
    return wrap;
  }
  function denomFor(amount) { for (const d of DENOMS) if (amount >= d * 2 || d === 1) return d; return 1; }
  /** Fliegende Chips (fixed positioniert, nur transform) */
  function flyChips(fromEl, toEl, amount, count) {
    if (!fromEl || !toEl || reduceMotion()) return Promise.resolve();
    const fr = fromEl.getBoundingClientRect(), to = toEl.getBoundingClientRect();
    if (!fr.width || !to.width) return Promise.resolve();
    const n = Math.max(1, Math.min(count || 3, 6));
    const proms = [];
    const d = denomFor(amount / n);
    for (let i = 0; i < n; i++) {
      const c = el('div', 'chip flychip d' + d);
      const size = 18;
      c.style.width = c.style.height = size + 'px';
      c.style.left = (fr.left + fr.width / 2 - size / 2) + 'px';
      c.style.top = (fr.top + fr.height / 2 - size / 2) + 'px';
      document.body.append(c);
      const dx = (to.left + to.width / 2) - (fr.left + fr.width / 2) + (Math.random() - 0.5) * 14;
      const dy = (to.top + to.height / 2) - (fr.top + fr.height / 2) + (Math.random() - 0.5) * 10;
      const a = c.animate([
        { transform: 'translate(0,0) scale(.9)', opacity: 0 },
        { opacity: 1, offset: 0.15 },
        { transform: `translate(${dx}px, ${dy}px) scale(1)`, opacity: 1, offset: 0.9 },
        { transform: `translate(${dx}px, ${dy}px) scale(1)`, opacity: 0 }
      ], { duration: 520, delay: i * 55, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' });
      proms.push(a.finished.catch(() => {}).then(() => c.remove()));
    }
    return Promise.all(proms);
  }

  /* ---------------- Sound (WebAudio-Synthese, keine Dateien) ---------------- */
  const Sound = {
    ctx: null, master: null, enabled: true, noiseBuf: null,
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.45; this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    },
    ok() { return this.enabled && this.ctx && this.ctx.state === 'running'; },
    noise(t, dur, freq, q, gain) {
      const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.02);
    },
    tone(t, freq, dur, type, gain) {
      const o = this.ctx.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
    },
    card() { if (!this.ok()) return; const t = this.ctx.currentTime; this.noise(t, 0.06, 2600 + Math.random() * 800, 0.9, 0.5); },
    flip() { if (!this.ok()) return; const t = this.ctx.currentTime; this.noise(t, 0.05, 4200, 1.2, 0.35); },
    chip() {
      if (!this.ok()) return; const t = this.ctx.currentTime;
      for (let i = 0; i < 3; i++) { const tt = t + i * 0.045 + Math.random() * 0.02; this.tone(tt, 2900 + Math.random() * 900, 0.05, 'triangle', 0.12); this.noise(tt, 0.03, 5000, 2, 0.15); }
    },
    knock() { if (!this.ok()) return; const t = this.ctx.currentTime; this.tone(t, 140, 0.09, 'sine', 0.5); this.tone(t + 0.11, 150, 0.08, 'sine', 0.4); },
    shuffle() { if (!this.ok()) return; const t = this.ctx.currentTime; for (let i = 0; i < 22; i++) this.noise(t + i * 0.03 + Math.random() * 0.01, 0.03, 3000 + Math.random() * 1500, 1, 0.25); },
    turn() { if (!this.ok()) return; const t = this.ctx.currentTime; this.tone(t, 988, 0.35, 'sine', 0.18); this.tone(t + 0.09, 1318, 0.4, 'sine', 0.12); },
    win() { if (!this.ok()) return; const t = this.ctx.currentTime;[523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * 0.09, f, 0.45, 'triangle', 0.16)); },
    lose() { if (!this.ok()) return; const t = this.ctx.currentTime; this.tone(t, 220, 0.3, 'sine', 0.2); this.tone(t + 0.16, 185, 0.4, 'sine', 0.18); }
  };

  /* ---------------- Konfetti ---------------- */
  const Fx = {
    canvas: null, ctx: null, parts: [], running: false,
    attach(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); },
    burst(x, y, n) {
      if (!this.canvas || reduceMotion()) return;
      const dpr = Math.min(2, root.devicePixelRatio || 1);
      const r = this.canvas.getBoundingClientRect();
      if (this.canvas.width !== Math.round(r.width * dpr)) { this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr); }
      const cols = ['#d9a944', '#f2d58a', '#f4ebdd', '#6cc3e0', '#c8323c'];
      for (let i = 0; i < (n || 90); i++) {
        const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 7;
        this.parts.push({ x: x * dpr, y: y * dpr, vx: Math.cos(a) * v * dpr, vy: (Math.sin(a) * v - 5) * dpr, w: (4 + Math.random() * 5) * dpr, h: (2 + Math.random() * 3) * dpr, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: cols[i % cols.length], life: 90 + Math.random() * 50 });
      }
      if (!this.running) { this.running = true; requestAnimationFrame(() => this.tick()); }
    },
    tick() {
      const c = this.ctx, W = this.canvas.width, H = this.canvas.height;
      c.clearRect(0, 0, W, H);
      this.parts = this.parts.filter(p => p.life > 0 && p.y < H + 40);
      for (const p of this.parts) {
        p.vy += 0.22; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life--;
        c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.globalAlpha = Math.min(1, p.life / 30); c.fillStyle = p.c; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2))); c.restore();
      }
      if (this.parts.length) requestAnimationFrame(() => this.tick());
      else { this.running = false; c.clearRect(0, 0, W, H); }
    }
  };

  /* ---------------- Tastatur (Splitscreen) ---------------- */
  const KEYMAPS = [
    { KeyA: 'a1', KeyS: 'a2', KeyD: 'a3', KeyF: 'a4', KeyG: 'a5', KeyQ: 'minus', KeyE: 'plus', KeyW: 'confirm' },
    { KeyJ: 'a1', KeyK: 'a2', KeyL: 'a3', Semicolon: 'a4', KeyH: 'a5', KeyU: 'minus', KeyO: 'plus', KeyI: 'confirm' }
  ];
  const KEYLABELS = [
    { a1: 'A', a2: 'S', a3: 'D', a4: 'F', a5: 'G', minus: 'Q', plus: 'E', confirm: 'W' },
    { a1: 'J', a2: 'K', a3: 'L', a4: 'Ö', a5: 'H', minus: 'U', plus: 'O', confirm: 'I' }
  ];
  const Keys = {
    handlers: [null, null],
    bound: false,
    bind() {
      if (this.bound) return; this.bound = true;
      const handle = (e, down) => {
        if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
        for (let slot = 0; slot < 2; slot++) {
          const act = KEYMAPS[slot][e.code];
          const h = this.handlers[slot];
          if (act && h) { e.preventDefault(); h(act, down, e.repeat); }
        }
      };
      root.addEventListener('keydown', e => handle(e, true));
      root.addEventListener('keyup', e => handle(e, false));
    },
    set(slot, fn) { this.handlers[slot] = fn; },
    clear() { this.handlers = [null, null]; }
  };

  function bubble(anchor, text, ms) {
    if (!anchor) return;
    let b = anchor.querySelector(':scope > .bubble');
    if (!b) { b = el('div', 'bubble'); anchor.append(b); }
    b.textContent = text;
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(b._t);
    b._t = setTimeout(() => b.classList.remove('show'), ms || 2600);
  }

  function initials(name) { return name.replace(/[^A-Za-zÄÖÜäöüß ]/g, '').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase() || '?'; }

  function avatar(name, color) {
    const a = el('div', 'avatar');
    a.style.setProperty('--tc', color || '#d9a944');
    a.innerHTML = `${initials(name)}<svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" pathLength="100"/></svg>`;
    return a;
  }
  function think(avatarEl, ms) {
    if (!avatarEl) return;
    avatarEl.classList.remove('thinking');
    void avatarEl.offsetWidth;
    avatarEl.style.setProperty('--think', Math.max(200, ms) + 'ms');
    avatarEl.classList.add('thinking');
  }
  function stopThink(avatarEl) { if (avatarEl) avatarEl.classList.remove('thinking'); }

  NC.UI = { el, fmt, sleep, cardEl, reveal, hide, jitter, flyFrom, chipStack, flyChips, Sound, Fx, Keys, KEYLABELS, bubble, avatar, think, stopThink, initials };
})(window);
