/* Headless-Tests: node tests/run-tests.js */
const path = require('path');
['rng','cards','bots','poker-engine','blackjack-engine'].forEach(f => {
  try { require(path.join(__dirname, '..', 'js', f + '.js')); } catch (e) { if (!/Cannot find module/.test(e.message)) throw e; }
});
const NC = globalThis.NC; const C = NC.Cards;
let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.log('  FAIL:', msg); } };
const card = s => { const r = '23456789TJQKA'.indexOf(s[0]); const su = 'shdc'.indexOf(s[1]); return r * 4 + su; };
const H = str => str.split(' ').map(card);
const ev = s => C.evaluate(H(s));

console.log('# Handbewertung');
ok(C.handName(ev('As Ks Qs Js Ts 2d 3c')) === 'Royal Flush', 'royal');
ok(C.handName(ev('5s 4s 3s 2s As Kd Kc')) === 'Straight Flush', 'steel wheel');
ok(C.handName(ev('9h 9d 9s 9c 2d 3c 4h')) === 'Vierling', 'quads');
ok(C.handName(ev('9h 9d 9s 2c 2d 3c 4h')) === 'Full House', 'FH');
ok(C.handName(ev('9h 9d 9s 2c 2d 2h 4h')) === 'Full House', 'FH two trips');
ok(ev('9h 9d 9s 2c 2d 2h 4h') > ev('8h 8d 8s Ac Ad 2h 4h'), 'FH trips compare');
ok(C.handName(ev('Ah 7h 5h 3h 2h Kd Qc')) === 'Flush', 'flush');
ok(C.handName(ev('Ah 2d 3c 4s 5h Kd Qc')) === 'Straße', 'wheel');
ok(ev('6h 2d 3c 4s 5h Kd Qc') > ev('Ah 2d 3c 4s 5h Kd Qc'), '6-high > wheel');
ok(C.handName(ev('Th Jd Qc Ks Ah 2d 2c')) === 'Straße', 'broadway over pair');
ok(C.handName(ev('Th Td Qc Ks Qh 2d 2c')) === 'Zwei Paare', 'two pair from three pairs');
ok(ev('Th Td Qc Ks Qh 2d 2c') > ev('Th Td Qc Js Qh 2d 2c'), 'kicker 3-pair');
ok(ev('Ah Ad Kc Qs Jh 3d 2c') > ev('Ah Ad Kc Qs Th 3d 2c'), 'pair kicker');
ok(ev('Ah Kd 9c 7s 5h 3d 2c') === ev('Ac Kh 9d 7c 5s 3h 2d'), 'tie equal');

console.log('# Equity-Plausibilität');
const rng = new NC.Rng.FastRng(42);
const eqAA = C.equity(H('As Ah'), [], 1, 20000, rng);
const eq72 = C.equity(H('7s 2h'), [], 1, 20000, rng);
console.log('  AA vs 1:', eqAA.toFixed(3), ' 72o vs 1:', eq72.toFixed(3));
ok(Math.abs(eqAA - 0.852) < 0.015, 'AA ~85%'); ok(Math.abs(eq72 - 0.346) < 0.015, '72o ~35%');

console.log('# Fairness: Shuffle-Gleichverteilung (Chi²)');
const N = 200000, counts = Array.from({length: 52}, () => new Array(52).fill(0));
for (let i = 0; i < N; i++) { const d = NC.Rng.secureShuffle([...Array(52).keys()]); for (let p = 0; p < 52; p++) counts[d[p]][p]++; }
let chi = 0; const exp = N / 52;
for (let c = 0; c < 52; c++) for (let p = 0; p < 52; p++) chi += (counts[c][p] - exp) ** 2 / exp;
// Freiheitsgrade 51*51=2601 -> Erwartung ~2601, sd ~72
console.log('  Chi² =', chi.toFixed(0), '(erwartet ~2652 ± 75)');
ok(chi > 2652 - 350 && chi < 2652 + 350, 'chi² im Erwartungsbereich');
const ints = new Array(7).fill(0); for (let i = 0; i < 700000; i++) ints[NC.Rng.secureInt(7)]++;
ok(ints.every(v => Math.abs(v - 100000) < 1500), 'secureInt ohne Bias ' + ints.join(','));

console.log('# Side-Pots');
{
  const io = { emit(){}, wait: async()=>{}, humanAction: async()=>({type:'fold'}), speedMul: 0 };
  const e = new NC.PokerEngine({ startStack: 1000, handsPerLevel: 0, players: [{name:'A',personality:NC.Bots.make('poker').personality},{name:'B',personality:NC.Bots.make('poker').personality},{name:'C',personality:NC.Bots.make('poker').personality},{name:'D',personality:NC.Bots.make('poker').personality}] }, io);
  const [A,B,Cc,D] = e.players;
  A.total = 100; B.total = 300; Cc.total = 500; D.total = 200; D.folded = true;
  const pots = e.buildPots();
  ok(pots.length === 3, 'drei Pots ' + JSON.stringify(pots.map(p=>[p.amount,p.eligible.map(x=>x.name)])));
  ok(pots[0].amount === 400 && pots[0].eligible.length === 3, 'main pot 400');
  ok(pots[1].amount === 500 && pots[1].eligible.length === 2, 'side 1 = 500 (inkl. folded D)');
  ok(pots[2].amount === 200 && pots[2].eligible.length === 1, 'uncalled 200 zurück an C');
  ok(pots.reduce((s,p)=>s+p.amount,0) === 1100, 'Summe');
}

console.log('# Poker: 300 Bot-Turniere, Chip-Erhaltung & Regeln');
(async () => {
  let hands = 0, errors = 0, showdowns = 0, folds = 0, raises = 0, calls = 0, checks = 0;
  const typeWins = {};
  for (let g = 0; g < (process.env.QUICK?40:300); g++) {
    const n = 2 + (g % 8);
    const players = []; const taken = new Set();
    for (let i = 0; i < n; i++) { const b = NC.Bots.make('poker', taken); taken.add(b.name); players.push({ name: b.name, personality: b.personality }); }
    let total = 0;
    const io = {
      speedMul: 0,
      wait: async () => {},
      humanAction: async () => ({ type: 'fold' }),
      emit(type, d) {
        if (type === 'action') { if (d.type==='fold') folds++; else if (d.type==='raise') raises++; else if (d.type==='call') calls++; else checks++; }
        if (type === 'showdown') showdowns++;
        if (type === 'handStart') {
          const sum = e.players.reduce((s, p) => s + p.stack, 0);
          if (sum !== total) { errors++; console.log('  Chips nicht erhalten', sum, total); }
          if (e.players.some(p => p.stack < 0)) { errors++; console.log('  negativer Stack'); }
        }
      }
    };
    const e = new NC.PokerEngine({ startStack: 1000, handsPerLevel: 8, players, maxHands: 400 }, io);
    total = e.players.reduce((s, p) => s + p.stack, 0);
    const res = await e.run();
    hands += e.handNo;
    const sum = e.players.reduce((s, p) => s + p.stack, 0);
    if (sum !== total) { errors++; console.log('  Ende: Chips', sum, total); }
    if (res.winner) typeWins[res.winner.p.id] = (typeWins[res.winner.p.id] || 0) + 1;
  }
  const tot = folds + raises + calls + checks;
  console.log('  Hände:', hands, ' Showdowns:', showdowns, ' Fehler:', errors);
  console.log('  Aktionen: Fold', (folds/tot*100).toFixed(0)+'%', 'Raise', (raises/tot*100).toFixed(0)+'%', 'Call', (calls/tot*100).toFixed(0)+'%', 'Check', (checks/tot*100).toFixed(0)+'%');
  console.log('  Turniersiege nach Typ:', JSON.stringify(typeWins));
  ok(errors === 0, 'Chip-Erhaltung in allen Händen');

  if (NC.BlackjackEngine && globalThis.__bjTests) await globalThis.__bjTests(ok);
  console.log(`\n${passes} bestanden, ${fails} fehlgeschlagen`);
  process.exit(fails ? 1 : 0);
})();
