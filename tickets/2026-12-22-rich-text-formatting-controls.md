# Rich-Text-Formatierungsoptionen

Status: UMGESETZT (2026-12-22) — Text- und Tabellenzellenausrichtung,
Einzüge, Textfarbe, Hervorhebung, Hoch-/Tiefstellung und zuverlässiges
Formatierung-Löschen im gemeinsamen Rich-Text-Editor.

## Umfang

- Textfarben und Markerfarben als Kachelpaletten im Auswahlmenü.
- Hoch- und Tiefstellung sowie Durchstreichen für ausgewählten Text.
- Absatz-Ausrichtung und Einzug; Textausrichtung innerhalb von Tabellenzellen.
- „Formatierung löschen“ entfernt Inline- und Blockformatierung. Überschriften
  werden zu Absätzen; leere H1-Blöcke hinterlassen keine Trennlinie.
- Die Dokumentkonverter erhalten die unterstützten Formatierungen beim
  HTML-/Markdown-Roundtrip. Textfarben bleiben HTML-spezifisch.

## Akzeptanz

- [x] Formatierungen lassen sich anwenden, entfernen und rückgängig machen.
- [x] Dokumentformat und Konverter validieren und erhalten die unterstützten
      Inline-Marks, Ausrichtung und Einzüge.
- [x] Regressionstests decken Formatierung, H1-Löschen und Roundtrips ab.
