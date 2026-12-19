# Formeln im Dokument: KaTeX, LaTeX im AST, Erstellen & Bearbeiten

Status: UMGESETZT (2026-12-19) — H1; technische Dokumentation braucht sichere
Formeln (inline + Block), inklusive angenehmem Erstellen und Editieren.
Umgesetzt in `server/services/documents/{schema,html,markdown,index}.js`,
`public/js/components/rich-editor.js`, `public/vendor/katex/` und Tests;
Entscheidungen in [ADR 0002](../docs/adr/0002-formeln-katex-latex-im-ast.md).
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist
auffindbar, mit Quelle“) für technische Inhalte wahr; Formeln sind Quelltext
mit stabilem Block-Anker, kein gerendertes HTML.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H1 Doku im Fluss;
Guardrail 1 „Eine Wahrheit“, Guardrail 5 „Suche/KI berechtigungsgefiltert“).
Architektur-Entscheidung:
[ADR 0001: Canonical Block-AST document format](../docs/adr/0001-canonical-document-format.md)
(bei Umsetzung um ADR 0002 „Formeln: KaTeX, LaTeX im AST“ ergänzen).
Abhängigkeit:
[Dokumentformat, Suche & MCP](2026-12-18-document-format-search-mcp-knowledge.md)
(Phase A umgesetzt; Phase B Suche ist eigenes Ticket),
[Block-Editor auf kanonischem Format](2026-12-18-block-editor-canonical-docs.md)
(nicht blockierend — Formeln kommen zuerst in den bestehenden
`rich-editor`; der spätere Block-Editor übernimmt AST-Typen und Editor-UX).

## Problem

- Kein Formel-Support: `schema.js` kennt weder Math-Block noch Math-Mark;
  `markdown.js` escaped `$`; `extractText` liefert nur Text.
- `html.js` (`SKIP_TAGS`) und `rich-editor.js` (`PASTE_DROP_TAGS`) verwerfen
  `<math>`/`<svg>`: aus Wikipedia/Browser kopierte Formeln kommen als Textmüll
  oder gar nicht an.
- Technische Seiten (Protokolle, Algorithmen, Physik/Mathe, API-Doku mit
  Formeln) sind damit nicht schreibbar; Formeln in Code-Blöcken oder als
  ASCII-Notation sind weder lesbar noch durchsuchbar noch exportierbar.
- `rich-editor.js` wird von Projektseiten, Projektbeschreibung, Aufgaben-Notizen
  und Tagesnotizen geteilt: die Lösung muss diesen gemeinsamen Editor stärken,
  nicht eine Sonderlocke für Seiten bauen.

## Ziel

Formeln **erstellen, editieren, speichern, rendern, durchsuchen und
exportieren**:

1. **Eine Wahrheit:** LaTeX-Quelltext im Block-AST (`tex`). KaTeX-HTML und
   MathML sind ausschließlich abgeleitete Ansichten, nie gespeicherte Daten.
2. Inline- und Blockformeln (`$…$`, `$$…$$`, `\(…\)`, `\[…\]`).
3. Angenehmes Erstellen: Slash-/Toolbar-Befehl, Live-Vorschau, Fehleranzeige,
   Tastaturbedienung; Editieren per Klick/Doppelklick auf die gerenderte
   Formel mit derselben Vorschau.
4. Robust: ungültiges TeX speichert trotzdem (als Quelltext sichtbar),
   rendert aber nicht kaputt; kein XSS/DoS über TeX.
5. Self-hosted KaTeX (Offline/Electron/Desktop, kein CDN), Lizenzhinweis.

## Entscheidungen (Vorschlag)

1. **Renderer:** KaTeX, selbst gehostet in `public/vendor/katex/`
   (`katex.min.js`, `katex.min.css`, Fonts; Version gepinnt). Synchron,
   deterministisch, für technische Formeln ausreichend. MathJax v3 nur, falls
   Exoten (Chemie/`\require`, komplexe Makros) später wirklich gebraucht
   werden — dann als austauschbarer Renderer hinter demselben AST.
   License: MIT → Eintrag in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
2. **AST** (`server/services/documents/schema.js`):
   - Block `{ type: 'math', tex, display: true }` (Top-Level, mit `id`).
   - Inline-Run `{ type: 'math', tex }` (oder Mark `math`; Run ist einfacher,
     weil Formeln atomar sind und kein `bold`/`link`-Nesting brauchen).
   - Limits: `tex` max. 4096 Zeichen, Blocks max. 100 pro Dokument,
     Steuerzeichen außer `\n\t` verwerfen; `display` bool.
   - `BLOCK_TYPES`/`MARK_TYPES` entsprechend erweitern; `unknown`-Fallback
     bleibt, damit alte Clients neue Blöcke verlustfrei weiterreichen.
3. **HTML-Adapter** (`html.js`):
   - Kanonische Serialisierung (verlustfrei, editierbar):
     - inline: `<span data-math="inline" data-tex="…">…</span>`
     - block: `<div data-math="block" data-tex="…">…</div>`
     (Textinhalt = TeX als Fallback ohne JS, `data-tex` = Wahrheit).
   - `renderHtml`/`htmlToDoc` round-trippen exakt; fremdes MathML wird
     weiterhin verworfen (kein HTML/JS über `math`, `annotation`, `semantics`).
   - Lesbarkeit ohne JS (Export/Viewer-Fallback): TeX-Text bleibt sichtbar.
4. **Rendering:** KaTeX rendert **clientseitig** aus `data-tex`
   (`renderToString`, `throwOnError:false`, `output:'htmlAndMathml'`,
   `trust:false`, `strict:'ignore'`, `maxExpand` begrenzen, `maxSize` setzen).
   Serverseitig wird kein KaTeX-HTML gespeichert; optional rendert ein
   Exportpfad KaTeX-HTML statisch (mit CSS/Fonts).
5. **Markdown** (`markdown.js`): `$…$` inline, `$$…$$` blockweise;
   `\(...\)`/`\[...\]` als Eingabe-Aliase (Ausgabe normalisiert auf `$`).
   `$$`-Block erlaubt mehrzeiliges TeX. Kein `$` nach Leerzeichen/am Wortende
   als Inline-Start (Preise wie „5 $“ bleiben Text). Roundtrip getestet.
6. **Suche/Plaintext:** `extractText` nimmt `tex` (mit `$`/`$$`-Rahmen),
   damit Formeln als Quelltext gefunden werden; optionale spätere „lesbare“
   Normalisierung nicht in diesem Ticket.
7. **MCP:** `get_page` liefert Markdown mit `$`/`$$`; `update_page`/
   `append_to_page` akzeptieren Markdown mit Formeln (und `doc`-Blöcke);
   Ergebnis im AST sichtbar. Toolsbeschreibung: ungültiges TeX ist erlaubt,
   wird als Quelltext gespeichert.
8. **Rechte/Trust:** unverändert Server-zentral; keine neuen Endpunkte.
   Formeln sind untrusted Inhalt wie jeder Text.

## Erstellen & Bearbeiten — was dafür notwendig ist

Der eigentliche Aufwand liegt nicht in KaTeX, sondern in **Autoring-UX und
Atom-Nodes im `contenteditable`**. Nötig ist:

### A. Einfügewege

- **Slash-Menü** `/` → „Formel“ (Inline) und „Formelblock“ (Block).
- **Toolbar:** „Einfügen“-Menü um „Formel“ ergänzen; bestehende
  Slash-/Menü-Mechanik (`menuState`, `data-cmd`) wiederverwenden.
- **Tippen:** `$…$` (Inline) wandelt beim schließenden `$` oder bei
  Leerzeichen/Enter/Pfeil um; `$$` + Enter (oder `$$…$$` in leerer Zeile)
  erzeugt Block; `\[…\]` als Alias.
- **Paste:** eingefügtes `$…$`/`$$…$$` wird erkannt und als Formel-Node
  eingesetzt; optional MathML aus Browser-Clipboard übernehmen (nur wenn ein
  sauberer Konverter vorhanden ist, sonst als Text). **Kein** Roh-HTML im
  Editor.
- **MCP/API:** Markdown-Import via `markdownToDoc` (siehe oben).

### B. Formel-Popover (Erstellen und Editieren)

- Öffnet bei neu eingefügter Formel sofort, bei bestehender Formel per
  **Doppelklick** (Inline auch Klick auf den Node + Enter/Leertaste) bzw.
  „Bearbeiten“ aus dem Kontextmenü.
- Inhalt: **Monospace-Textarea** mit TeX-Quelle, **Live-Vorschau** (KaTeX
  rendert bei jeder Eingabe, ohne Speichern; Debounce unnötig bei <10 ms),
  Fehlerzeile mit KaTeX-Meldung und Position („Parse error … at position n“),
  Buttons **Übernehmen** / **Abbrechen**, Toggle **Inline/Block**,
  optional Symbol-/Vorlagen-Palette (Phase 2: `\frac`, Wurzel, Summe, Matrix,
  griechische Buchstaben) und „Als LaTeX kopieren“.
- Tastatur: `Strg/Cmd+Enter` übernimmt, `Enter` übernimmt bei Inline (bzw.
  fügt im Block mehrzeiliges TeX ein), `Esc` bricht ab (Fokus zurück in
  Editor, analog Alt-Text-Popover).
- **Ungültiges TeX:** Übernehmen erlaubt, Vorschau zeigt Fehler deutlich; die
  Formel bleibt in der Seite als Quelltext-Badge/Code sichtbar (nicht als
  leere Lücke), damit nichts unsichtbar kaputt geht.
- **Leeres TeX:** Übernehmen = Formel entfernen (Abbrechen behält alte).
- Positionierung wie `openAltBar`/`openLinkBar`; Fokus-Rückgabe, damit Undo
  sofort danach funktioniert; Schließen bei Seitenwechsel.

### C. Atom-Nodes im `contenteditable`-Editor (kritisch)

- Gerenderte Formel = **atomarer Node** (`contenteditable="false"`,
  `data-math`, `data-tex`), KaTeX-Inhalt nur Darstellung; Quelltext steht in
  `data-tex`. Kein Cursor/Split innerhalb der Formel.
- **Caret-Verhalten:** Pfeil rechts/links springt über die Formel hinweg;
  `Backspace`/`Delete` angrenzend löscht die **ganze** Formel (ein Undo-Schritt);
  `Enter` vor/nach Inline-Formel spaltet den Absatz außerhalb der Formel.
- **Selektion:** Klick setzt Node-Auswahl (kein Text-Caret hinein),
  `Shift`+Pfeile erweitern um die Formel; Kopieren/Ausschneiden nimmt den
  Node mit; Einfügen aus Editor-interner Zwischenablage behält `data-tex`
  (inkl. Kopieren in andere Seite/Notiz), Plaintext-Fallback `$…$`.
- **Undo/Redo:** jede Einfügung/Änderung/Entfernung ist genau ein
  `commitHistory()`-Schritt (bestehendes `undoStack`); `setHtml`/Serialisierung
  darf die Quelle nicht verlieren.
- **Sanitizer/Serializer:** `data-math`/`data-tex` müssen im Editor-eigenen
  Paste-/Clean-Pfad (`PASTE_ALLOWED_ATTRS` bzw. Nachfolger) erlaubt sein;
  KaTeXs `<span class="katex…">`, `<math>`, `<annotation>` dürfen **nicht**
  als Nutzer-HTML durchgereicht werden — nur der Editor rendert sie aus
  `data-tex`, gespeichert/gesendet wird nur der kanonische Node.
- **Speichern:** `setHtml(currentHtml())` erzeugt kanonisches HTML mit
  `data-tex`; Server `htmlToDoc` → `math`-Block/-Run; Reload rendert erneut.
  Konflikt-/Revisionslogik (409) bleibt unverändert.
- **Rendering-Hydrierung:** beim Laden von Seiten/Notizen alle
  `[data-math][data-tex]` finden und KaTeX einsetzen (auch read-only
  Projektbeschreibung/Tagesnotizen/Task-Overlay).
- **Dark Mode/Print:** KaTeX-Farben über `currentColor`; Formeln brechen nicht
  aus dem Container aus (horizontales Scrollen für breite Blöcke); Print-CSS
  lädt Fonts mit.

### D. Assets & Build

- KaTeX-Dateien versioniert in `public/vendor/katex/` (kein CDN, kein
  Runtime-npm-Zugriff in Electron), Fonts über relative `url()`.
- `THIRD_PARTY_NOTICES.md` ergänzen; Bundle-Größe (~280 KB JS + Fonts) per
  Lazy-Load beim ersten Formel-Vorkommen oder Import in `rich-editor.js`.
- Keine CSP-Blockade (aktuell keine globale CSP; Fonts self-hosted).

## Datenmodell (Vorschlag)

```json
{ "id": "blk_ab12", "type": "math", "display": true, "tex": "\\int_0^1 x^2\\,dx = \\frac{1}{3}" }
```

Inline-Run:

```json
{ "type": "math", "tex": "E = mc^2" }
```

HTML-Cache (kanonisch):

```html
<div data-math="block" data-tex="\int_0^1 x^2\,dx = \frac{1}{3}">\int_0^1 x^2\,dx = \frac{1}{3}</div>
<span data-math="inline" data-tex="E = mc^2">E = mc^2</span>
```

Markdown:

```markdown
Inline $E = mc^2$ im Text.

$$
\int_0^1 x^2\,dx = \frac{1}{3}
$$
```

## Tests

- **Unit `documents`:** Schema-Validierung (Limits, `display`, Steuerzeichen,
  `unknown`-Fallback); HTML-Roundtrip inline/Block inkl. Sonderzeichen (`<`,
  `&`, `"`, `\n`, `$`); Markdown-Roundtrip `$…$`/`$$…$$`/`\(...\)`/`\[...\]`,
  Preis-Fall „5 $“; `extractText`; XSS-Versuche in `tex` und `alt` (Script,
  `</span>`, `\href`, `<math>` aus Paste wird verworfen).
- **Rendering:** KaTeX-Erfolg/Fehlerpfad, `trust:false` (kein `\href`-Link
  aus TeX), `maxExpand`/`maxSize`-Grenzen, MathML im Output vorhanden.
- **E2E (Rich-Editor):** Slash-/Toolbar-Einfügen; Tippen von `$…$`/`$$…$$`;
  Popover Live-Preview + Fehleranzeige; Übernehmen/Abbrechen; Klick/
  Doppelklick-Editieren; Inline↔Block; Undo/Redo; Persistenz + Reload;
  Copy/Paste formelintern und als Plaintext; Backspace/Pfeile am Atom-Node;
  Speichern als Seite, Task-Notiz und Tagesnotiz; Konfliktfall; Dark Mode;
  Print-Smoke; keine Console-/Pageerror.
- **MCP/API:** `update_page`/`append_to_page` mit `$$…$$` → AST enthält
  `math`-Block; `get_page` liefert `$…$`; ungültiges TeX speichert als Quelle.
- **Bestandsregression:** alle bestehenden Editor-/E2E-Tests grün; Legacy-
  HTML mit `<math>` bleibt lesbar (wird geflattet, nicht zerstört).

## Akzeptanzkriterien

1. Formel inline und als Block via Slash, Toolbar, Tippen/Paste und MCP
   erstellbar.
2. Bestehende Formel per Doppelklick editierbar (Live-Vorschau, Fehler,
   Übernehmen/Abbrechen, Undo/Redo, Persistenz nach Reload).
3. LaTeX ist die gespeicherte Wahrheit; gespeichertes HTML enthält kein
   KaTeX-Markup, nur `data-math`/`data-tex`; `htmlToDoc`/`renderHtml` sind
   verlustfrei roundtrip-fähig.
4. Kein XSS/DoS über TeX; `\href`/`\url`/`\htmlClass` etc. bleiben wirkungslos.
5. Formeln erscheinen in Markdown, Plaintext/Suche und MCP-Ausgaben.
6. KaTeX self-hosted, offlinefähig, Lizenzhinweis eingetragen.
7. Alle Suiten grün (fast + E2E).

## Offene Fragen

- **Geltungsbereich:** gemeinsamer Editor → automatisch Projektseiten,
  Projektbeschreibung, Aufgaben-Notizen, Tagesnotizen. Gewünscht oder in
  Schritt 1 nur Seiten? (Vorschlag: überall, da geteilter Code und Tests
  günstig.)
- **Nummerierung/Querverweise** (`\label`/`\eqref`, „Gleichung (3)“):
  eigenes Folgeticket, nicht in diesem.
- **Chemie/Physik-Erweiterungen** (`mhchem`, `physics`): optional später,
  KaTeX unterstützt `mhchem` per Extension.
- **MathML-Paste** aus externen Quellen: direkt konvertieren oder erst als
  Text/LaTeX? (Vorschlag: Schritt 1 nur LaTeX-Paste; MathML als Text.)
- **Symbol-Palette** im Popover: Schritt 1 nur Textarea + Vorschau, Palette
  als Komfort-Follow-up.
- Soll `\(…\)`/`\[…\]` zusätzlich zu `$…$`/`$$…$$` akzeptiert werden?
  (Vorschlag: ja als Eingabe-Alias, Ausgabe normalisiert auf `$`.)

## Nicht-Ziele

- Vollständige LaTeX-Dokumente/Präambeln, Typst-Pipeline, Formelblöcke mit
  automatischer Nummerierung.
- Live-Kollaboration/CRDT-Formeln (eigenes Ticket).
- Diagramme (Mermaid) — separates Thema; Code-Blöcke bleiben unverändert.
- KI-Formel-Generierung (AI-Gateway-Ticket).
- Ersetzen des `contenteditable`-Editors durch ProseMirror/Tiptap.

## Risiken

- **Atom-Nodes in `contenteditable`** sind fusselig (Caret, Auswahl, Copy,
  Undo, IME) → früh fokussierte E2E-Tests, ggf. kleine Helper-Schicht im
  Editor; Hauptaufwand hier, nicht in KaTeX.
- **Sanitizer-Lücke:** gerendertes KaTeX-HTML darf nicht in den gespeicherten
  HTML-Pfad gelangen; sonst lassen sich darüber Klassen/Markup einschleusen.
- **TeX-DoS:** `\def`-Expansion/riesige Formeln → `maxExpand`, `maxSize`,
  Längenlimit, `throwOnError:false`.
- **`$`-Kollision** mit Preisen/Code → konservative Inline-Regeln, Code-Blöcke
  bleiben unangetastet, Tests mit „5 $“.
- **Fonts/FOUT & Dark Mode** → self-hosted, `currentColor`, Print-Check.
- **Editor-Migration:** späterer Block-Editor muss `math`-Block/-Run und
  Popover-Verhalten übernehmen; AST-Entscheidung früh festzurren (ADR 0002).
