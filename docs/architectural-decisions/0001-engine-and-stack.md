# ADR-0001: Stack, Engine-Architektur, Zufall
**Status:** angenommen (2026-12-17)
**Entscheidung:** Kein Game-Framework (Phaser o. ä.), sondern Vanilla JS + DOM/CSS.
**Gründe:** Kartenspiele sind UI-lastig, nicht physik-/sprite-lastig; DOM-Karten sind gestochen scharf, barrierearm und per GPU-Transform flüssig. Kein Build-Schritt → Upload auf GitHub Pages ohne Werkzeugkette, Start per Doppelklick.
**Zufall:** Web Crypto + Rejection Sampling + Fisher-Yates. Bot-Monte-Carlo mit separatem xorshift-PRNG (berührt nie das echte Deck). Keine „Gummiband“-Mechanik.
**Konsequenzen:** Keine Online-Partien ohne Server (lokaler Koop only). Engines sind testbar ohne Browser.
