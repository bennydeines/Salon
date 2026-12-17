# AGENTS.md
Quelle der Wahrheit: docs/gameplan.md, docs/tech.md, docs/architectural-decisions/.
Regeln:
- Kein Build-Schritt einführen; klassische Script-Tags beibehalten (file:// muss funktionieren).
- Engines (js/*-engine.js) dürfen kein DOM anfassen; alles über `io`.
- Zufall nur über NC.Rng.secure* für Karten. Niemals Ergebnisse steuern.
- Nach Änderungen: `node tests/run-tests.js` muss grün sein.
- Animationen nur transform/opacity.
