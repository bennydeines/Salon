# Tech
- Vanilla HTML/CSS/JS, klassische `<script>`-Tags (funktioniert per Doppelklick via file:// und auf GitHub Pages). Kein Build, keine npm-Abhängigkeiten.
- Logik (engines) strikt getrennt von Darstellung (ui) über ein `io`-Interface (`emit`, `wait`, `human*`) → Engines laufen headless in Node-Tests.
- Animation: CSS-Transitions + Web Animations API, nur `transform`/`opacity`; Konfetti-Canvas läuft nur bei aktiven Partikeln.
- Sound: WebAudio-Synthese (keine Audiodateien).
- Layout: CSS Container Queries (`cqmin`) skalieren den Tisch; Hochformat → senkrechter Pokertisch.
- Schriften: Bodoni Moda / Karla / IBM Plex Mono via Google Fonts, mit System-Fallbacks.
- Persistenz: Menü-Einstellungen in localStorage (optional, fehlertolerant).
