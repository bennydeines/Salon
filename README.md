# Salon Nocturne – Poker & Blackjack im Browser

Texas Hold'em (No-Limit-Turnier) und Blackjack. Allein oder **zu zweit im Splitscreen** an einem
Bildschirm, gegen 0–8 Bots mit eigener Persönlichkeit. Reines HTML/CSS/JavaScript – **keine
Installation, kein Build, keine Abhängigkeiten.**

## Sofort spielen (lokal)
`index.html` doppelklicken. Fertig. (Funktioniert auch offline; dann wird nur eine Ersatzschrift verwendet.)

## Auf GitHub Pages veröffentlichen (ca. 3 Minuten)
1. Auf github.com → **New repository** → Name z. B. `salon-nocturne` → **Public** → *Create*.
2. Im neuen Repo: **Add file → Upload files** → den **Inhalt** dieses Ordners hineinziehen
   (also `index.html`, `css/`, `js/` … – nicht den Ordner selbst) → *Commit changes*.
3. **Settings → Pages** → *Source*: „Deploy from a branch“ → Branch `main`, Ordner `/ (root)` → *Save*.
4. Nach ~1 Minute erscheint oben die Adresse: `https://<dein-name>.github.io/salon-nocturne/`.
   Diesen Link kannst du einfach teilen – läuft auf PC, Tablet und Handy.

Updates: geänderte Dateien wieder hochladen → Seite aktualisiert sich automatisch.

## Steuerung
| Aktion | Spieler 1 | Spieler 2 |
|---|---|---|
| Poker: Fold / Check-Call / Raise / All-in | A S D F | J K L Ö |
| Poker: Raise − / + | Q E | U O |
| Poker (Koop): Karten ansehen (halten) | W | I |
| Blackjack: Karte / Stehen / Verdoppeln / Split / Aufgeben | A S D F G | J K L Ö H |
| Blackjack: Einsatz − / + / Setzen | Q E W | U O I |

Alles geht auch per Maus/Touch. `Esc` öffnet das Menü.

## Fairness – wie der Zufall funktioniert
- Mischen per **Web Crypto** (`crypto.getRandomValues`) mit Rejection Sampling (kein Modulo-Bias)
  und **Fisher-Yates** → jede Kartenreihenfolge ist exakt gleich wahrscheinlich.
- Das Deck wird **vor** dem Austeilen komplett gemischt und danach nur noch von oben gezogen.
  Es gibt **keinen** Code, der Karten abhängig von Kontostand, Spieler oder Spielverlauf wählt.
- Blackjack nutzt einen echten Shoe (1–8 Decks) mit Schneidekarte bei ~75 % – wie im Casino.
- Bot-„Denken“ (Monte-Carlo-Simulation) nutzt einen separaten, schnellen Zufallsgenerator, der
  das echte Deck nie berührt.

## Regeln
**Poker:** No-Limit Hold'em, Sit&Go. Button wird zufällig gezogen, Heads-up-Blindregel, Min-Raise,
unvollständige All-in-Raises öffnen die Action nicht neu, Side-Pots, Odd-Chip links vom Button,
Burn-Cards, steigende Blinds (einstellbar).
**Blackjack:** 3:2, Dealer steht (oder zieht) auf Soft 17, Peek bei Ass/10, Versicherung 2:1,
Double auf beliebige 2 Karten, Double nach Split, bis zu 4 Hände, Split-Asse je 1 Karte, Late Surrender.

## Bots
| Poker | Stil | Blackjack | Stil |
|---|---|---|---|
| Der Fels | spielt nur Premiumhände, langsam | Die Profi | perfekte Basisstrategie, zählt Karten (Hi-Lo) |
| Der Hai | tight-aggressiv, liest Setzmuster | Der Zocker | Martingale – verdoppelt nach Verlust |
| Der Zocker | leichtsinnig, blufft viel, schnell | Der Vorsichtige | hat Angst vorm Überkaufen |
| Die Neugierige | geht fast immer mit | Das Glückskind | erhöht bei Siegesserie |
| Der Grübler | denkt sehr lange nach | Der Bauchspieler | entscheidet nach Gefühl |
| Der Anfänger | überschätzt jedes Paar | Der Tourist | erstes Mal im Casino |
| Der Hitzkopf | tiltet nach Verlusten | | |
| Der Fuchs | Slowplay & Fallen | | |

Gemessen über tausende simulierte Hände (6er-Tisch): Fels ~16 % gespielte Hände, Hai ~22 %,
Zocker ~51 % – vergleichbar mit echten Spielertypen. Pleite-Bots verlassen den Blackjack-Tisch,
neue setzen sich.

## Tests
`node tests/run-tests.js` (Node 18+): Handbewertung, Side-Pots, Chip-Erhaltung über
tausende Bot-Turniere, Shuffle-Gleichverteilung (Chi²), Blackjack-Basisstrategie und Hausvorteil.
`QUICK=1 node tests/run-tests.js` für einen schnellen Durchlauf.

## Projektstruktur
```
index.html          Seite + Menü
css/style.css       komplettes Design
js/rng.js           fairer Zufall
js/cards.js         Karten, Shoe, Handbewertung, Equity
js/bots.js          Bot-Persönlichkeiten
js/poker-engine.js  Poker-Regeln + Bot-KI (ohne Grafik)
js/blackjack-engine.js  Blackjack-Regeln + Bot-KI (ohne Grafik)
js/ui-common.js     Karten-Animationen, Sound, Konfetti, Tastatur
js/poker-ui.js / js/blackjack-ui.js   Tisch-Darstellung + Splitscreen
js/main.js          Menü & Spielsteuerung
docs/               Spielplan, Technik, Entscheidungen, Backlog
```
