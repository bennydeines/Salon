/* ==========================================================================
   rng.js – Fairer Zufall
   - Dealing/Mischen: kryptografischer Zufall (crypto.getRandomValues)
     mit Rejection Sampling -> keine Modulo-Verzerrung.
   - Fisher-Yates-Shuffle: jede Permutation exakt gleich wahrscheinlich.
   - KEIN Rigging: Es gibt keinen Code, der Karten abhängig vom Spielstand,
     Kontostand oder Spieler auswählt. Das Deck wird VOR dem Austeilen
     komplett gemischt und dann nur noch von oben gezogen.
   - Bot-Simulationen (Monte-Carlo) nutzen einen schnellen PRNG – das
     beeinflusst NIE die echten Karten, nur das "Denken" der Bots.
   ========================================================================== */
(function (root) {
  'use strict';
  const NC = (root.NC = root.NC || {});

  const cryptoObj =
    (typeof root.crypto !== 'undefined' && root.crypto.getRandomValues) ? root.crypto :
    (typeof require === 'function' ? require('crypto').webcrypto : null);

  // Puffer, damit nicht für jede Zahl ein crypto-Call nötig ist (Performance)
  const BUF_SIZE = 1024;
  const buf = new Uint32Array(BUF_SIZE);
  let bufPos = BUF_SIZE;

  function nextUint32() {
    if (bufPos >= BUF_SIZE) {
      cryptoObj.getRandomValues(buf);
      bufPos = 0;
    }
    return buf[bufPos++];
  }

  /** Gleichverteilte Ganzzahl in [0, n) ohne Modulo-Bias */
  function secureInt(n) {
    if (n <= 0) return 0;
    const limit = Math.floor(0x100000000 / n) * n; // größtes Vielfaches von n
    let x;
    do { x = nextUint32(); } while (x >= limit);
    return x % n;
  }

  /** Fisher-Yates (Durstenfeld) mit kryptografischem Zufall – in place */
  function secureShuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = secureInt(i + 1);
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /** Float in [0,1) für Bot-Persönlichkeit (Kryptozufall, 53 bit) */
  function secureFloat() {
    const hi = nextUint32() >>> 5;  // 27 bit
    const lo = nextUint32() >>> 6;  // 26 bit
    return (hi * 67108864 + lo) / 9007199254740992;
  }

  /** Schneller PRNG (xorshift128+) nur für Monte-Carlo der Bots */
  function FastRng(seed) {
    let s0 = (seed >>> 0) || 0x9e3779b9, s1 = 0x243f6a88 ^ s0, s2 = 0xb7e15162, s3 = 0x7f4a7c15;
    this.next = function () { // [0,1)
      const t = s0 ^ (s0 << 11);
      s0 = s1; s1 = s2; s2 = s3;
      s3 = (s3 ^ (s3 >>> 19)) ^ (t ^ (t >>> 8));
      return (s3 >>> 0) / 4294967296;
    };
    this.int = function (n) { return Math.floor(this.next() * n); };
  }

  NC.Rng = {
    secureInt, secureShuffle, secureFloat, FastRng,
    pick(arr) { return arr[secureInt(arr.length)]; },
    range(a, b) { return a + secureFloat() * (b - a); },
    chance(p) { return secureFloat() < p; },
    /** normalverteilt (Box-Muller) für menschlich wirkende Bedenkzeiten */
    gauss(mean, sd) {
      let u = 0, v = 0;
      while (u === 0) u = secureFloat();
      while (v === 0) v = secureFloat();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
