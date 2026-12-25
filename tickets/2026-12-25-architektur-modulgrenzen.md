# Architektur: Modulnamen und Verantwortlichkeiten verbessern

Status: OFFEN
Bezug: [Architektur](../docs/architecture.md), [AGENTS.md](../AGENTS.md),
[bisheriges Refactoring-Ticket](2026-12-20-refactoring-monolithe.md).
Sichtung: Commit `41d3f8e`; dies ist eine kurze Bestandsaufnahme, kein
vollständiges Architektur- oder Sicherheitsaudit.

## Problem und Befunde

Bei der Zerlegung großer Dateien sind teilweise nummerierte oder alphabetische
Fragmente entstanden. Die Namen zeigen ihre Verantwortung nicht und erschweren
Navigation und Änderungen. Eine grobe Suche nach diesen Namensmustern fand
rund 60 JavaScript- und CSS-Dateien; die Zahl ist keine vollständige Inventur.

- **Unklare Modulnamen:** Beispiele sind
  `public/js/components/pages-editor/pages-fn-01.js`,
  `public/js/views/task-overlay/task-fn-04.js`,
  `server/repositories/task-repo/task-repo-fn-01.js` und
  `public/styles/tokens/themes-a.css` / `themes-b.css`. Prüfen, welche
  Verantwortlichkeiten die Dateien tatsächlich enthalten; nicht nur umbenennen.
- **Weiterleitungen ohne erkennbare eigene Verantwortung:**
  `public/js/components/rich-editor/init-03.js` und `init-06.js` reichen jeweils
  an ein `*-main.js` weiter. Prüfen, ob ein direkter Import möglich ist oder
  eine dokumentierte Schnittstelle den zusätzlichen Schritt rechtfertigt.
- **Breiter gemeinsamer Kontext und Reihenfolgeabhängigkeit:**
  `public/js/components/rich-editor.js` registriert zahlreiche Feature-Module
  per `Object.assign` auf `__ctx` und führt danach nummerierte Init-Schritte
  aus. Funktionen, DOM-Referenzen und veränderlicher Zustand teilen denselben
  Kontext. Besitz, benötigte Felder, Lebensdauer, mögliche Namenskollisionen und
  die erforderliche Reihenfolge sind dadurch schwer nachzuvollziehen. Ähnliche
  Verdrahtung existiert in `server/repositories/task-repo.js`.
- **Getrennte Tabellenparser:** Browser-Paste in
  `public/js/components/rich-editor/fn-tables-actions.js` und Server-Parsing
  in `server/services/documents/markdown/parse-table.js` implementieren die
  Aufteilung von Markdown-Tabellenzeilen getrennt. Ihre Verträge und Randfälle
  vergleichen; Abweichungen sind nicht automatisch Fehler, können aber bei
  Änderungen zu unterschiedlichen Ergebnissen führen. Auch die Herkunft der
  Browser-Implementierung im Rahmen des bestehenden
  [Snippet-Berichts](../docs/audits/2026-12-25-snippet-scan/REPORT.md) gesondert
  prüfen; daraus folgt noch keine Aussage über eine Rechtsverletzung.
- **Guardrails:** `tests/architecture.test.js` erzwingt Dateigrößen, aber keine
  fachlich verständlichen Namen oder Verantwortlichkeiten. Prüfen, wie sich
  generische neue Fragmentnamen erkennen lassen, ohne fachlich sinnvolle Zahlen
  wie Versions- und Migrationsnummern zu verbieten. Die Größenprüfung darf
  keine künstliche Zerlegung begünstigen; Änderungen daran begründen und testen.

## Vorgehen

1. Betroffene Module inventarisieren und für jeden Bereich tatsächliche
   Verantwortlichkeiten, öffentliche Importe, Zustand, Lebensdauer und
   Abhängigkeiten dokumentieren. Eine kleine priorisierte Zielstruktur mit
   nachvollziehbaren Dateinamen vor dem Umbau festlegen.
2. In kleinen, unabhängig überprüfbaren Schritten nach Verantwortung ordnen.
   Bestehende öffentliche Importe und Verhalten erhalten; reine Umbenennungen,
   Extraktionen, Verhaltensänderungen und CSS-Layer-Anpassungen getrennt halten.
   Kompatibilitätsfassaden nur beibehalten, wenn sie einen konkreten Zweck haben.
3. Für Tabellenparser zunächst Verhalten und Anforderungen anhand gemeinsamer
   Beispiele vergleichen. Browser-ESM und Server-CommonJS ohne Build-Schritt
   berücksichtigen; eine gemeinsame Implementierung nur wählen, wenn sie die
   bestehenden Modulgrenzen und Laufzeitumgebungen tatsächlich unterstützt.
4. Architekturchecks und Dokumentation gezielt nachziehen. Ausnahmen für
   bestehende Namen transparent und abbaubar halten; keine pauschale
   Freigabe beliebiger neuer nummerierter Fragmente.

## Abnahme

- Für die bearbeiteten Bereiche sind Dateinamen und Zuständigkeiten verständlich;
  verbleibende Ausnahmen und Kontextfelder sind begründet und dokumentiert.
- Öffentliche Importe sowie Browser-, Electron-, API- und MCP-Verhalten bleiben
  erhalten. Keine unangeforderten Änderungen an UI oder Datenformaten.
- Neue Guardrails haben positive und negative Tests, einschließlich erlaubter
  fachlicher Nummern und bestehender Ausnahmen; sie fördern keine Zerlegung
  allein zur Einhaltung von Zeilenlimits.
- Parser- und Converter-Änderungen sind mit Randfällen und Golden-Assertions
  für HTML/Markdown abgesichert. Browser-Änderungen werden mit gezielten E2E-
  Tests und `npm run test:desktop` geprüft; CSS-Änderungen zusätzlich auf Layer,
  Geometrie, Stapelung und helle/dunkle Themes.
- Nach jeder Refactoring-Phase laufen die betroffenen Tests und `npm test`;
  Importgraph, Dateigrößen-Ratchet und verbleibende Risiken sind geprüft und
  dokumentiert.
