# Gameplan – Salon Nocturne
**Kern:** Realistisches Poker (NL Hold'em Sit&Go) und Blackjack im Browser; allein oder lokal zu zweit (Splitscreen, Koop).
**Zielgruppe:** zwei Spieler an einem Laptop/Handy (Paar-Abend), Einzelspieler zum Üben.
**Gameplay-Loop Poker:** Hand → Setzrunden → Showdown → Chips wandern → Blinds steigen → bis einer (oder das Team) alle Chips hat.
**Gameplay-Loop Blackjack:** Einsatz → Austeilen → Entscheidungen → Dealer → Auszahlung → Shoe läuft bis zur Schneidekarte.
**Sieg/Niederlage:** Poker: letzter Spieler / alle Bots raus (Team-Sieg). Blackjack: Budget verdoppeln (Ziel-Dialog, Weiterspielen möglich), Bankrott = Ende.
**Koop:** gemeinsamer Tisch, getrennte Steuerpanels (links P1, rechts P2), getrennte Tasten. Poker-Karten nur sichtbar, solange gehalten.
**Fairness:** Kryptozufall + Fisher-Yates; keine Ergebnissteuerung (siehe ADR-0001).
**Bots:** Persönlichkeitswerte (tight/aggr/bluff/sticky/trap/skill/tilt bzw. accuracy/betStyle/insurance/timid) + realistische Bedenkzeiten.
**Art Style:** „Salon Nocturne“ – Ochsenblut-Filz, Walnuss, Messing, Elfenbein-Karten; Karten landen leicht schief wie echt gepitcht.
