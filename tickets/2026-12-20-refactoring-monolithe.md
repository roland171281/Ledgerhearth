# Refactoring: Monolithe aufteilen und Kommentare/JSDoc nachziehen

Status: UMGESETZT (2026-12-21) — Refactoring abgeschlossen; Guardrails aktiv, Legacy-Baseline leer, alle Suiten grün.
Beitrag zum Vertrauensvertrag: Änderbarkeit, Reviewbarkeit und
Regressionssicherheit der bestehenden Funktionen erhalten, ohne neue
Abhängigkeiten oder Verhaltensänderungen.
Teil der Vision: [docs/vision.md](../docs/vision.md) (Guardrails: eine Wahrheit,
keine unnötige Komplexität; Doku im Fluss).
Bezug: [docs/architecture.md](../docs/architecture.md), Stand Commit `45dd517`.

## Fortschritt (2026-12-21)

Umgesetzt und per Tests geprüft:

- **CSS (Phase 1 komplett):** `components.css`, `views.css`, `layout.css`,
  `tokens.css`, `overlays.css` in 24 fachliche Partials unter
  `public/styles/{tokens,layout,components,views,overlays}/` geschnitten,
  alle Regeln vollständig in ihren `@layer`-Blöcken; `main.css` importiert die
  neue Reihenfolge. CSS-Layer-Exempts in der Baseline sind leer.
- **Editor (Phase 2):** `rich-editor.js` auf 85 Z. Fassade reduziert; Paste,
  Mathe-DOM, Code-Sprache, Tabellen, Menüs, Bilder, Historie, Lists/Blocks,
  Math-Popover/Clipboard, Screenshot und Wiring in Module unter
  `public/js/components/rich-editor/` ausgelagert (alle ≤ 300 Z.).
- **Views/Komponenten (Phase 3 weitgehend):** `project-view.js` (Liste bleibt,
  Overlay in `project-overlay.js` + Module inkl. Build-Untermodulen),
  `task-overlay.js`, `account.js`, `day-view.js`, `pages-editor.js` in
  Fassaden + Feature-/Init-Module geschnitten. `week-view.js` auf 350 Z.
  bereinigt.
- **Server/Skripte (Phase 4 teilweise):** `documents/html.js`,
  `documents/markdown.js`, `documents/schema.js` in Parser-/Renderer-/
  Schema-Module mit Fassaden geschnitten (Roundtrip-Tests grün);
  `scripts/upgrade.js` in `scripts/upgrade/*.js` mit Fassade geschnitten
  (Upgrade-Unit-Tests grün).
- **Test-Fix:** Week-View-E2E wählt die Zusatzdaten jetzt unabhängig vom
  Wochentag außerhalb der aktuellen Woche (vorher datumsabhängig rot).
- **Guardrails:** `tests/architecture.test.js` + Baseline aktiv; `fast`
  112/112 grün, Editor-E2E 17/17, Projekt-Layout 3/3, Regressionen 19/19,
  Desktop-Smoke grün.

- **Restliche Produktion (2026-12-21):** `public/js/main.js` in
  `app/{data,shortcuts,init,constants,filter-state}.js` (Fassade 300 Z.),
  `mcp/tools.js` in Definitionen/Helpers/Case-Module (13 Z. Fassade),
  `admin-routes.js` und die 4 Repositories in CommonJS-Factory-Module
  geschnitten (alle ≤ 300 Z. bzw. ≤ 350 Z. für Views).
- **Tests (2026-12-21):** gemeinsame Browser-Helfer in
  `tests/helpers/e2e-ui.js`, `regressions-e2e.js`, `project-layout-e2e.js`;
  große E2E-, API-, Unit- und MCP-Testdateien in fachliche Dateien ≤ 400 Z.
  geschnitten und in `scripts/run-tests.sh` registriert; neue Testdateien in
  `architecture.baseline.json` nicht mehr nötig.
- **Baseline:** `maxLines` ist leer; alle 0 Legacy-Monolithen sind unter den
  harten Grenzen. `tests/architecture.test.js` prüft weiter Ratchet, Header/
  JSDoc, Importgraph, Static-Serving und CSS-Layer.
- **Testsuite:** `fast` 112/112 grün, E2E 74/74 (18 Dateien), Desktop-Smoke
  grün.

## Problem

Die Feature-Arbeit der letzten Tage wurde überwiegend an bestehende Dateien
angehängt. Besonders die Formeln-, Tabellen- und Editor-UI-Commits haben den
Editor und die Projektansicht stark aufgebläht; parallel sind ältere Views,
Account-Dialoge, Dokument-Konverter und Tests zu großen Dateien gewachsen.
Die Kommentardichte ist in den größten Dateien sehr niedrig, und die
CSS-Layer sind an zwei Stellen nicht mehr vollständig geschlossen.

### Befund (Stand `45dd517`, ohne Vendor/Node-Module)

| Bereich | Datei | Zeilen | Kommentarzeilen ca. | Hauptproblem |
| --- | --- | ---: | ---: | --- |
| Editor | `public/js/components/rich-editor.js` | 4511 | 113 (2,7 %) | `buildEditor` ca. Z. 510–4439 (~3900 Z., >100 innere Funktionen); Paste, Mathe, Tabellen, Code, Bilder, Menüs und Wiring in einer Closure |
| Projektansicht | `public/js/views/project-view.js` | 1304 | 26 (2,1 %) | Listenansicht + Overlay + Beschreibung/Pages + Tasks + Kommentare + Historie + Share in einer Datei; `build()` ca. 554 Z. |
| Task-Overlay | `public/js/views/task-overlay.js` | 1104 | 38 (3,7 %) | `buildOverlay()` 462 Z.; Felder, Rail/Subtasks, Editor, Kommentare, Historie und Trash gemischt |
| Account | `public/js/components/account.js` | 755 | 2 (0,3 %) | `openSettingsModal()` 589 Z. mit allen Tabs (Konto, Darstellung, Sicherheit, Admin, System) in einer Funktion |
| Tagesansicht | `public/js/views/day-view.js` | 718 | 23 (3,5 %) | `renderDay()` 690 Z. inkl. Tasks, Kommentare, Extras, Projektzeit, Picker und Notizen |
| App-Einstieg | `public/js/main.js` | 652 | 13 (2,2 %) | State, Render-Wiring, Tag-Registry, Shortcuts/Palette und Start in einer Datei |
| Dokument-HTML | `server/services/documents/html.js` | 794 | 22 (3,0 %) | Parser und Renderer in einer Datei |
| Dokument-Markdown | `server/services/documents/markdown.js` | 700 | 15 (2,4 %) | Inline-/Blockparser und Renderer in einer Datei |
| Upgrade | `scripts/upgrade.js` | 782 | 25 (3,6 %) | CLI, Backup, Service-Steuerung, Lock, Apply und Rollback in einer Datei |
| Repositories | `server/repositories/task-repo.js` / `project-repo.js` | 465 / 420 | 12 / 8 | Große Closure-Repositories mit Mischung aus SQL, Mapping, Restore und Zugriffsregeln |
| CSS Components | `public/styles/components.css` | 1230 | 34 (2,9 %) | `@layer components` endet bei Z. 1001; ca. 229 Z. (Table Picker, Callouts, Editor-Tabellenfarben, Code-Bar) sind unlayered |
| CSS Views | `public/styles/views.css` | 1281 | 53 (4,5 %) | `@layer views` endet bei Z. 580; ca. 701 Z. Projekt-CSS sind unlayered und umgehen damit die Layer-Präzedenz |
| CSS Layout | `public/styles/layout.css` | 462 | 20 (4,3 %) | `@layer layout` endet bei Z. 458; 4 Z. (`due-slot`) sind unlayered |
| E2E-Tests | `tests/ui.e2e.test.js` / `ui.editor.e2e.test.js` / `regressions.e2e.test.js` | 2333 / 1373 / 907 | 157 / 83 / 30 | 35 / 17 / 19 Tests plus duplizierte Helfer (`withPage`, `setupAlice`, `login`, Editor-Helfer) pro Datei |

Weitere Beobachtungen:

- **Kein einheitliches Kommentar-/Doku-Niveau:** Exports wie `buildEditor`,
  `createTaskOverlay` oder `createProjectOverlay` haben kaum JSDoc; schwierige
  Stellen (Selection-Restore, Undo-Historie, Tabellen-Resize, Mathe-Hydration,
  Image-Frame, Overlay-Geometrie) sind nur punktuell mit „why“-Kommentaren
  erklärt.
- **Keine Größen-Guardrail:** Neue Features wurden ohne Datei-/Funktionsbudget
  ergänzt; ein weiterer Editor-Commit würde den Monolithen erneut vergrößern.
  Inzwischen liegt `tests/architecture.test.js` mit Baseline-Ratchet als
  Schutznetz bereit; die Altlasten dürfen nur noch schrumpfen.
- **Tests koppeln an Monolithen:** `tests/ui.static.test.js` liest einzelne
  Dateien als String und prüft Inhalte von `rich-editor.js`,
  `project-view.js`, `components.css` usw. Ein Split muss diese
  Contracts bewusst mitführen, sonst brechen sie oder decken die falsche Datei ab.
- **Duplizierte Browser-Test-Helfer:** `withPage`, `setupAlice`, `login` und
  Editor-/Projekt-Helfer existieren mehrfach in den E2E-Dateien; Fehlerhygiene
  (`pageerror`, `console.error`, 404/5xx) ist leicht unterschiedlich.

### Ursache

- Features wurden funktional korrekt, aber direkt in die vorhandenen
  View-/Editor-Dateien integriert (Formeln +2950 Z., Tabellen +579 Z.,
  UI-Fixes +461 Z. in `rich-editor.js`; Projekt-Overlay +178 Z.).
- Die Layer-Struktur der Stylesheets wurde beim Anhängen neuer Regeln nicht
  durchgehalten; Regeln landeten außerhalb des Jeweiligen `@layer`-Blocks.
- Es gab kein Modul-Budget, keine JSDoc-Konvention und keine
  Architektur-Guardrail, die ein weiteres Anhängen verhindert hätte.

## Ziel

1. **Monolithen in fachlich geschnittene Module aufteilen**, ohne Verhalten,
   DOM-Selektoren, `data-testid`/`data-el`, URLs, HTML-/Markdown-Roundtrip,
   API-Verträge oder Persistenz zu ändern.
2. **Dateigröße und Verantwortlichkeiten begrenzen:** Ziel 150–250 Zeilen pro
   neuem Modul; Funktionen kurz und mit klarer Verantwortung; öffentliche
   Exports mit JSDoc; „why“-Kommentare an nicht offensichtlichen Stellen.
3. **CSS-Layer wiederherstellen:** jede Regel liegt in der richtigen
   `@layer`-Datei; keine unlayered Tail-Regeln mehr.
4. **Testbarkeit und Reviewbarkeit verbessern:** gemeinsame E2E-Helfer,
   fachliche Testdateien, aktualisierte Static-Contracts und ein Guardrail-Test
   gegen neue Monolithen.
5. **Schrittweise, jederzeit grüne Commits:** pro Schnitt nur Verschieben und
   Kommentieren, keine Logikänderung; bestehende Test-Suiten bleiben grün.

### Nicht-Ziele

- Keine neue Bibliothek, kein Bundler/Build-Step, keine TypeScript-Migration.
- Keine Umstellung des Server-CommonJS auf ESM in diesem Ticket.
- Keine Änderung der Editor-Bedienung, des Block-AST-/HTML-/Markdown-Formats,
  der Datenbank oder der MCP/API-Verträge.
- Kein neuer Block-Editor, kein Rewrite von `rich-editor` auf ein Framework.
- Keine rein kosmetische Umformatierung großer unberührter Bereiche.

## Leitplanken für die Umsetzung

- **Ein Schnitt = ein Commit:** erst verschieben/extrahieren, dann (separat)
  Kommentare/JSDoc ergänzen, dann Static-Tests anpassen. Keine
  Verhaltensänderung im selben Commit wie ein reiner Split.
- **Öffentliche Einstiegspunkte stabil halten:** bestehende Importe aus
  `main.js`, Views und Tests funktionieren weiter; Restdateien dürfen als
  dünne Fassade/Re-Export dienen (z. B. `rich-editor.js`,
  `project-view.js`, `html.js`, `markdown.js`, `scripts/upgrade.js`).
- **Kein neuer Abstraktionsrahmen:** keine generische Plugin-/DI-Bibliothek;
  kleine Factory-Module mit explizit injizierten Abhängigkeiten/Context-Objekt
  statt globaler Zustände.
- **Fehlende Importe serverseitig:** alle neuen relativen ESM-Imports müssen
  über den bestehenden Static-Server erreichbar sein; Import-Graph-Test in
  `tests/ui.static.test.js` mitziehen.
- **DOM-Verträge unverändert lassen:** Selektoren, `data-testid`, `data-el`,
  `data-nav`, ARIA-Attribute und Event-Namen bleiben gleich; E2E-Tests
  validieren weiter Reflow/Geometrie/Fokus/Undo.
- **Kommentarregel:** kein Kommentar-Flooding; exported Funktionen und
  komplexe Datenstrukturen bekommen JSDoc (`@param`, `@returns`, `@throws`),
  schwierige Workarounds erklären das *Warum* (Selection, Historie,
  Mathe-Hydration, Tabellen-Resize, Image-Drag, Overlay-Geometrie,
  Paste-Sicherheit).
- **Move-Commits sind byte-identisch:** Funktionskörper beim Verschieben nicht
  umbenennen oder umformatieren; nur Import-/Export-Verdrahtung und der
  Modulkopf dürfen sich ändern, damit Blame und Diff reviewbar bleiben.
  Kommentare/JSDoc folgen in einem separaten Commit.
- **Kein Gott-Context:** Der gemeinsame Editor-Context bekommt einen
  dokumentierten Vertrag (Felder, Owner, Lifecycle). Feature-Module greifen
  nicht per eigenem `document.querySelector` außerhalb dieses Contexts auf
  Editor-DOM zu; `wiring` besitzt die Komposition und injiziert Aktions-Callbacks.
- **Import-Graph azyklisch:** Neue ESM-Module dürfen keinen Zyklus bilden
  (sonst TDZ-Fehler im Browser); Zyklusfreiheit wird per DFS im
  Static-Contract geprüft.

## Refactoring-Plan

### Phase 0 — Baseline, Guardrails und Test-Vorbereitung

- **Guardrails angelegt (2026-12-20):** `tests/architecture.test.js` +
  `tests/architecture.baseline.json`, registriert in `FAST_TESTS` und
  `STATIC_TESTS` (`scripts/run-tests.sh`). Enthalten:
  - Größen-Ratchet mit harten Grenzen: pure JS 300 Z., UI-Views 350 Z.,
    CSS/Tests 400 Z. (Daten-Dictionaries wie Locales ausgenommen), 30 bestehende
    Monolithen als Baseline, die nur schrumpfen darf; jede Schrumpfung muss die
    Baseline senken, unter dem Limit wird der Eintrag entfernt.
  - Modulkopf-Pflicht und JSDoc vor exportierten Funktionen für neue Dateien;
    bestehende Dateien stehen in `existingFiles`, damit Altlasten nicht
    nachträglich blockieren.
  - ESM-Importgraph ab `public/js/main.js` plus Script-Einstiegen: Auflösung,
    DFS-Zyklusprüfung, Erreichbarkeit aller Frontend-Module und statische
    Auslieferung (HTTP 200, JavaScript/CSS-Content-Type).
  - CSS-Layer-Vertrag: jede Regel im `@layer`, kein Wiederöffnen nach dem
    Schließen, keine Regeln nach Layer-Ende; `main.css` muss alle Partials
    importieren. Die drei bekannten Altlasten (`components.css`, `views.css`,
    `layout.css`) sind temporär exempt und müssen beim Phase-1-Split entfernt
    werden.
- Baseline festhalten: bestehende Unit-/API-/Static-/E2E-Suiten vor dem ersten
  Schnitt ausführen (Fast-Suite für schnelle Runden, E2E separat) plus
  Desktop-Smoke (`npm run test:desktop`) als Referenz für die Electron-Pfade.
- Gemeinsame E2E-Helfer nach `tests/helpers/e2e-ui.js` extrahieren
  (`withPage`, `setupAlice`, `login`, `openTask`, Editor-Selektor,
  Clipboard-/Bild-Helfer). Noch keine Testdateien fachlich aufteilen, nur
  Duplikate entfernen und Fehlerhygiene vereinheitlichen. Die Helfer sind vor
  Phase 1 fertig, damit der CSS-Commit bereits mit ihnen und der vollen Suite
  läuft.
- Static-Contract-Helfer vorbereiten: Modulgruppen statt Einzeldatei lesen
  (z. B. alle `public/js/components/rich-editor/**` + Fassade, alle importierten
  CSS-Dateien einer Layergruppe), damit spätere Splits die Contracts nicht
  still leer laufen lassen.

### Phase 1 — CSS-Layer reparieren und Stylesheets schneiden (P0, isoliert)

Zuerst den Layer-Bug isoliert beheben, weil er die Kaskade bereits heute
verändert: In `components.css` endet `@layer components` bei Z. 1001 (229 Z.
unlayered), in `views.css` endet `@layer views` bei Z. 580 (701 Z. unlayered).
Zielorganisation:

- `public/styles/components/` (jeweils in `@layer components`):
  `detail.css`, `tags.css`, `editor.css`, `editor-tables.css`,
  `callouts.css`, `dialogs.css`, `help.css` (ca. 150–250 Z./Datei).
- `public/styles/views/` (jeweils in `@layer views`):
  `sidebar-main.css`, `day-diary.css`, `day-tasks.css`, `overview.css`,
  `tags-view.css`, `filters.css`, `projects.css`, `project-overlay.css`.
- `public/styles/overlays/` (jeweils in `@layer overlays`):
  `account.css`, `history.css`, `trash.css`, `week.css`.
- `public/styles/main.css` importiert die neuen Partial-Dateien in stabiler
  Reihenfolge; `tokens.css` kann als reine Token-/Theme-Datei vorerst bleiben
  oder in einem Folgeschritt in `tokens/base.css`, `tokens/themes.css`,
  `tokens/icons.css` geteilt werden.
- Contract-Test ergänzen: jede Regel einer Layer-Datei liegt innerhalb ihres
  `@layer`-Blocks, kein `@layer`-Block wird nach dem ersten Schließen
  wiedergeöffnet, und nach Layer-Ende stehen keine Regeln mehr;
  `main.css` importiert weiter alle Layer-Gruppen.
- Abnahme Phase 1: Die volle Suite (nicht nur gezielte Editor-Tests) läuft mit
  den neuen E2E-Helfern; insbesondere `ui.project-layout` für 20px-Inset und
  Overlay-Geometrie, Task-Overlay-Z-Indizes sowie Screenshot-/Sichtprüfung
  Light/Dark. Keine JS-Änderung im selben Commit.

Risiko: Das Einsortieren der bisher unlayered Regeln ändert die
Kaskadenpräzedenz (gewollt). Deshalb eigener Commit mit voller
Editor-/Projekt-/Layout-E2E-Prüfung, kein Misch-Commit mit JS-Splits.

### Phase 2 — Editor-Monolith `rich-editor.js` (P1, höchste Priorität)

`rich-editor.js` bleibt zunächst als Fassade erhalten und exportiert weiter
`buildEditor`. Der interne Aufbau wird in `public/js/components/rich-editor/`
verschoben; die Feature-Module bekommen einen schlanken gemeinsamen Context
(`ed`, `wrap`, History-/Label-/Selection-Helfer) bzw. injizierte Callbacks
statt einer einzigen 3900-Zeilen-Closure. Der Context-Vertrag wird zu Beginn
von Phase 2 dokumentiert (Felder, Owner, Lifecycle); Feature-Module machen
kein eigenes `document.querySelector` auf Editor-DOM außerhalb des Contexts.
`menu`, `bubble`, `formatting`, `keyboard` und `wiring` referenzieren sich
nicht gegenseitig: `wiring` komponiert und injiziert Aktions-Callbacks, damit
keine ESM-Zyklen/TDZ-Fehler entstehen.

| Modul | Inhalt aus heutigem `rich-editor.js` | Zielgröße |
| --- | --- | ---: |
| `rich-editor.js` | Fassade + `buildEditor`-Komposition | ~100–150 |
| `paste-sanitizer.js` | Paste-Allowlists, `sanitizePastedHtml`, `structureOnly`, `htmlToPlain`, Inline-Cleanup (heute Z. 7–246) | ~230 |
| `paste-bar.js` | Paste-Bar, Positionierung, Modi, Demo-Paste (heute Z. 1395–1495) | ~120 |
| `math-dom.js` | KaTeX laden/rendern/hydrieren/kanonisieren, Offsets (heute Z. 248–453) | ~200 |
| `code-language.js` | Sprachliste, Labels, `setCodeBlockLanguage` (heute Z. 458–509) | ~60 |
| `selection-history.js` | Selection-Offsets, Snapshots, Undo/Redo (heute Z. 949–1069) | ~150 |
| `formatting.js` | Inline-Formatierung, Clear-Formatting, Link-/Bubble-nahe Formatlogik (heute Z. 1155–1394 sowie 3775–? gezielt schneiden) | ~220 |
| `lists.js` | Listen-Konvertierung, Ein-/Ausrücken, Code-Tab, Exit (heute Z. 2271–2612) | ~250 |
| `blocks.js` | Block-Kommandos, Checkboxen, Callout, HR, Slash-Cleanup, `applyBlock` (heute Z. 2249–2747) | ~250 |
| `tables/model.js` | Tabellen-Selektion, Zeilen-/Zell-Helfer, Spaltenbreiten | ~200 |
| `tables/actions.js` | Einfügen/Zeile/Spalte löschen/bewegen, Markdown-Tabelle zu HTML | ~230 |
| `tables/ui.js` | Table-Bar, Picker, Resize-Griffe (heute Z. 1068–1143, 1496–1943) | ~240 |
| `code-block.js` | Code-Sprachleiste/Menü (heute Z. 1944–2052) | ~110 |
| `links.js` | Link-Bar, URL-Normalisierung, Link anwenden/entfernen | ~180 |
| `image-frame.js` | Bild-Auswahlrahmen, Handle, Drag/Resize, Sichtbarkeit | ~220 |
| `image-actions.js` | Alt-Text, Bild-Picker, Clipboard-/Screenshot-Insert | ~150 |
| `screenshot.js` | Screenshot-Poll/Scheme/Upload-Helfer (heute Z. 4442–4510) | ~70 |
| `math-popover.js` | Mathe-Bar, Einfügen/Anwenden/Öffnen | ~240 |
| `math-typing.js` | Typing-Shortcuts, Konvertierung, Nachbar-/Caretnavigation | ~250 (ggf. weiter in Typing/Conversion teilen) |
| `math-clipboard.js` | Mathe-Clipboard/Cut/Paste (heute Z. 4276–4441) | ~170 |
| `menu.js` | Toolbar-/Slash-Menü, Rendering, Positionierung, Execute | ~230 |
| `bubble.js` | Bubble-Menü, Sichtbarkeit, Format-Aktionen | ~120 |
| `keyboard.js` / `clipboard.js` / `wiring.js` | Tastatur-/Paste-/Toolbar-/Drag-Listener statt eines Wiring-Blocks (heute Z. 3803–4441) | je ~200–250 |

Reihenfolge innerhalb Phase 2: zuerst reine/blattnahe Module
(`paste-sanitizer`, `math-dom`, `code-language`, `screenshot`) mit Unit-Tests;
danach `selection-history`, `tables/*`, `lists`/`blocks`; dann Mathe, Bilder,
Menüs/Wiring. Nach jedem Schnitt: Static-Contracts auf Modulgruppe umstellen,
Fast-Suite + gezielte Editor-E2E, keine Selektoränderungen.

### Phase 3 — Views und Komponenten (P1/P2)

**`project-view.js`** (Fassade/Re-Export, Ziel ~30 Z.):

Overlay-Closure-State (`openId`, `pendingDesc`, `descCollapsed`,
`showAllTaskComments` usw.) bleibt eindeutig im Shell-/Overlay-Modul, nicht in
den Feature-Modulen; Feature-Module erhalten ihn über den Context/das Shell.

- `views/projects/projects-view.js`: Projektliste (`createProjectsView`,
  heute Z. 21–139) ~120 Z.
- `views/projects/overlay-shell.js`: Overlay öffnen/schließen/synchronisieren/
  `build()`-Rahmen (`createProjectOverlay`-Setup, Z. 140–226, 694–830,
  1279–1304) ~220 Z.
- `views/projects/description.js`: Beschreibungskarte, Collapse/Maximize,
  Pages-Einbindung, Autosave/Flush (heute Z. 831–1110) ~250 Z.
- `views/projects/tasks.js`: Aufgabenliste, Mini-Rows, Owner-Menü,
  Aufgaben-Kommentare/Picker (heute Z. 227–425, 1108–1278) ggf. in
  `tasks-picker.js` und `task-comments.js` teilen (~180 + ~160).
- `views/projects/comments.js`: Projektkommentare (heute Z. 426–515) ~100 Z.
- `views/projects/history.js`: Projekt-Historie (heute Z. 516–594) ~90 Z.
- `views/projects/share-dialog.js`: Share-Dialog + Mitglieder-Panel
  (heute Z. 169–181, 595–682) ~120 Z.

**`task-overlay.js`** (Fassade, Ziel ~30–50 Z.):

- `views/task-overlay/shell.js`: `openTask`/`closeOverlay`/`renderOverlay`/
  `syncOverlay`, Overlay-Fokus und Esc-/History-Verdrahtung ~220 Z.
- `views/task-overlay/header-fields.js`: Titel, Status, Felder, Done/Waiting,
  Subtitle/Editor-Toolbar-Zeile (aus `buildOverlay` Z. 114–575) ~240 Z.
- `views/task-overlay/subtasks.js`: Rail, Subtask-Drag/Reorder, Add/Empty
  (Z. 28–40, 576–640, 746–789) ~180 Z.
- `views/task-overlay/content.js`: Editor/Content + Kommentare (Z. 641–847)
  ~220 Z.
- `views/task-overlay/history.js`: Trac-Historie, Feldlabels, Revision-
  Vorschau (Z. 848–1037) ~190 Z.
- `views/task-overlay/trash.js`: Papierkorb-Modal (Z. 1038–1092) ~60 Z.

**`account.js`** (Fassade, Ziel ~30 Z.):

- `components/account/auth-ui.js`: Account-Bar, Auth-Gate, Passwortwechsel-
  Gate (heute Z. 17–160) ~150 Z.
- `components/account/settings-shell.js`: Modal, Tabs/Panes, Speichern-
  Verdrahtung (heute Z. 161–272 und übrige Shell) ~180 Z.
- `components/account/settings-account.js`, `settings-appearance.js`,
  `settings-security.js`, `settings-admin.js`, `settings-system.js`: je ein
  Tab-Pane (~80–150 Z.), Pane-Renderer aus `openSettingsModal` herausgelöst;
  Admin/System nutzen weiter `createAdminUsersUI`/`system`-Teile.

**`day-view.js`** (Fassade, Ziel ~100–150 Z.):

- `views/day/day-tasks.js`: Aufgaben-/Erledigt-Rows, Kommentar-Toggle/
  Inline-Kommentare, Stunden (aus `renderDay` Z. 28–280, 347–402) ~250 Z.
- `views/day/day-extras.js`: Extras, Tages-/Projektzeit (Z. 403–493) ~150 Z.
- `views/day/day-picker.js`: Aufgaben-/Projekt-Picker (Z. 494–630) ~170 Z.
- `views/day/day-notes.js`: Notizen-Editor/Maximize-Overlay (Z. 631–717) ~100 Z.

**`main.js`** (Kompositionswurzel, Ziel ~200 Z.):

- `core/app-shortcuts.js`: Shortcut-Handling, `g`-Sequenz, Command-Palette-
  Befehle/Gruppen (heute Z. 337–550) ~220 Z.
- `core/app-data.js`: `loadAllData`, Version-Zeile, Tag-Registry, SSE-
  Refresh-Verdrahtung (heute Z. 286–336, 612–652) ~150 Z.
- `main.js` behält State, View-Wiring und Render-Dispatch.

**`pages-editor.js`** (405 Z.): in `pages/list.js` (Pages-Rail/Rename/Add/
Delete), `pages/autosave.js` (Schedule/Flush/Konflikt/Reload) und
`pages/editor-mount.js` (Rich-Editor-Einbindung) trennen, Fassade bleibt
`pages-editor.js`.

### Phase 4 — Server, Dokument-Konverter und Skripte (P2)

- **Harte Vorgabe für Konverter:** Vor dem Split die bestehenden Roundtrips
  (HTML→Doc→HTML, Markdown↔HTML, inkl. Tabellen/Formeln/Code/Callouts)
  als byte-identische Renderausgabe festhalten und nach jedem Schnitt gegen
  dieselben Fixtures/Assertions prüfen; keine „vermutlich ok“-Abweichung.
- **`server/services/documents/html.js`**: Parser und Renderer trennen;
  gemeinsame Utilities (Escaping/Entities/Attribute) separat. Vorschlag:
  `documents/html/parse.js` (Tokenizer + `htmlToDoc`), `html/inline.js`
  (Inline-Segmente, Marks, Mathe/Image), `html/blocks.js` (Listen, Tabellen,
  Block-Elemente), `html/render.js` (nur `renderHtml` + Blockrenderer),
  `html/util.js`; `html.js` bleibt Re-Export-Fassade für bestehende Importe.
- **`server/services/documents/markdown.js`**: `markdown/parse-inline.js`,
  `markdown/parse-blocks.js`, `markdown/render.js`, `markdown/util.js`;
  `markdown.js` bleibt Fassade.
- **`server/services/documents/schema.js` (458 Z.)** optional in
  `schema/blocks.js`, `schema/tables.js`, `schema/inline.js` schneiden, falls
  beim Anfassen >250 Z. bleibt; Exporte aus `schema.js` unverändert.
- **`server/repositories/task-repo.js` / `project-repo.js`**: reine Helfer
  (Row-Mapping, Projekt-Guard, Restore-/History-Helfer) in eigene Module
  auslagern, SQL-Repo-Dateien auf ~250 Z. reduzieren; Store-Facade und
  Methodennamen dürfen sich nicht ändern.
- **`scripts/upgrade.js`**: CLI/Argumente, Backup/Restore, Service-Steuerung
  (lokal/Podman), Health/Version, Lock/Audit und Apply/Rollback in
  `scripts/upgrade/*.js` schneiden; `scripts/upgrade.js` bleibt Entry-Point und
  re-exportiert die von `tests/upgrade.unit.test.js` genutzten Funktionen.
  CommonJS-Stil beibehalten (kein Modulwechsel in diesem Ticket).

### Phase 5 — Tests aufteilen und absichern (P1/P2)

- E2E-Tests nach Fachbereichen teilen und in `scripts/run-tests.sh` unter
  `E2E_TESTS` registrieren, z. B.:
  `ui.tasks.e2e.test.js`, `ui.day.e2e.test.js`, `ui.projects.e2e.test.js`,
  `ui.account.e2e.test.js`, `ui.editor-text.e2e.test.js`,
  `ui.editor-tables.e2e.test.js`, `ui.editor-math.e2e.test.js`,
  `ui.editor-media.e2e.test.js`, `ui.regressions.e2e.test.js` (jeweils ~150–250
  Zeilen mit gemeinsamen Helfern).
- `tests/ui.editor.e2e.test.js` und `tests/ui.e2e.test.js` nur verschieben/
  umbenennen, keine Testfälle verlieren; Testnamen und Assertions bleiben
  inhaltlich erhalten, damit die Abdeckung nachvollziehbar bleibt.
- `tests/ui.static.test.js`: Contracts auf Modulgruppen umstellen (kleine
  Lesehilfsfunktion für alle Dateien einer Gruppe), CSS-Layer-Contract und
  Import-Auflösung für neue Module ergänzen; keine Contract-Prüfung ersatzlos
  streichen.
- `tests/architecture.test.js` beim Split aktuell halten (Baseline senken,
  CSS-Exempts entfernen); Unit-Tests für extrahierte pure Logik
  (z. B. `paste-sanitizer`, Tabellen-Helfer, Mathe-Offsets) ergänzen, wo der
  Aufwand klein und der Nutzen hoch ist.
- Import-Graph-Test: DFS-Zyklusprüfung und statische Erreichbarkeit jeder
  Frontend-Datei (200 + `text/javascript`); nach jedem Browser-ESM-Split auch
  `npm run test:desktop` (Electron-Smoke) ausführen.

## Kommentar- und Doku-Strategie

- Jedes neue Modul beginnt mit einem kurzen Kopfkommentar (Verantwortung,
  Grenzen, wichtige Invarianten).
- Jede exportierte Funktion/jede Factory und jede komplexe Datenstruktur
  bekommt JSDoc (`@param`, `@returns`, ggf. `@throws`).
- „Why“-Kommentare gezielt an den bekannten Stolpersteinen:
  Selection-Offsets/Restore, Undo/Redo-Historie, Tabellen-Resize/Colgroup,
  KaTeX-Hydration/Kanonisierung, Image-Frame/Drag, Paste-Sanitizer,
  Overlay-Geometrie/Flip, Projekt-Pages-Autosave/Konflikt, Upgrade-Safety-Reihenfolge.
- Keine „was macht dieser Code“-Kommentare auf trivialen Zeilen und keine
  veralteten Kommentare stehen lassen; beim Verschieben Kommentare an die
  neue Verantwortung anpassen.
- `docs/architecture.md` nach Abschluss um die neue Modul-/Layer-Struktur und
  die Größen-/JSDoc-Konvention ergänzen; Ticket-Status und ggf. ADR-Hinweis
  aktualisieren.

## Risiken und Gegenmaßnahmen

| Risiko | Gegenmaßnahme |
| --- | --- |
| CSS-Layer-Fix ändert Kaskade/Darstellung | Eigener erster Commit; volle Suite inkl. `ui.project-layout` (20px-Inset/Overlay-Geometrie), Task-Overlay-Z-Indizes, Light-/Dark-Screenshots; keine JS-Änderung im selben Commit |
| Editor-Split bricht Selection/Undo/Keyboard | Zuerst pure Module, dann Feature-Blöcke; `context`-Objekt mit klaren Grenzen; Editor-E2E nach jedem Schnitt (v. a. Undo/Redo, Paste, Tabellen, Mathe, Images) |
| Browser-ESM-Importfehler/Zyklen/TDZ nach Split | Relative Pfade prüfen; Import-Graph-Contract mit DFS-Zyklusprüfung und HTTP-Erreichbarkeit in `ui.static`; Fast-Suite + Browser-E2E; `wiring` komponiert zirkelfrei |
| Electron/Desktop lädt dieselben Dateien | Nach jedem Browser-ESM-Split `npm run test:desktop` (Desktop-Smoke); Akzeptanzkriterium explizit |
| DOM-/Test-ID-Verlust | Selektoren/`data-testid`/`data-el` unverändert; E2E als Regressionsnetz; keine „Umbenennung“ im Split-Commit |
| Static-Tests prüfen plötzlich alte/leere Dateien | Contracts pro Phase auf Modulgruppen umstellen; Test-Assertions nicht löschen |
| Server-/API-Verhalten ändert sich | Reine Extraktion; `index.js`/MCP/HTTP-Tests und Dokument-Roundtrips nach jedem Konverter-Schnitt; Fassaden-Exporte stabil halten |
| Zu viele kleine Dateien/Over-Engineering | Nur fachliche, klar benannte Module; keine generische Framework-Schicht; Zielgröße als Leitlinie, keine künstlichen Aufteilungen |
| Kommentar-Flut | JSDoc nur für Exports/komplexe Typen; Inline-Kommentare nur für „Warum“/Edge-Cases |

## Akzeptanzkriterien

- [x] CSS: `components`- und `views`-Layer sind vollständig geschlossen; jede
      Regel liegt in ihrem `@layer`; kein Layer wird nach dem ersten Schließen
      wiedergeöffnet; Stylesheets sind in fachliche Partial-Dateien geschnitten
      und `main.css` importiert alle.
- [x] Editor: `rich-editor.js` ist eine dünne Fassade; Paste, Mathe, Tabellen,
      Code, Bilder, Links, Menüs und Wiring liegen in fokussierten Modulen
      (Ziel je ≤250 Z.); Verhalten und Persistenz unverändert.
- [x] Projekt-/Task-Overlay, Account, Tagesansicht und `main.js` sind in
      fachliche Module geschnitten (Ziel ≤250 Z./Modul, Fassaden klein).
- [x] Dokument-Konverter, große Repositories und `scripts/upgrade.js` sind
      aufgeteilt; bestehende Exporte/Fassaden bleiben kompatibel.
- [x] E2E-Helfer sind zentralisiert; große E2E-Dateien sind fachlich
      geschnitten und in `scripts/run-tests.sh` registriert; kein Testfall
      geht verloren.
- [x] Guardrails aus Phase 0 angelegt: `tests/architecture.test.js` +
      `tests/architecture.baseline.json` verhindern neue Monolithen (300/350/400
      Z. je Dateityp), Importzyklen, unerreichbare Module und neue
      Layer-Verstöße; Altlasten-Baseline nur schrumpfend.
- [x] Exporte haben JSDoc; die genannten heiklen Bereiche haben nachvollziehbare
      „Why“-Kommentare; `docs/architecture.md` ist aktualisiert.
- [x] Import-Graph ist azyklisch (DFS-Test); alle Frontend-Module werden
      statisch mit 200 und `text/javascript` ausgeliefert.
- [x] Electron-Desktop-Smoke (`npm run test:desktop`) ist nach jedem
      Browser-ESM-Split und am Ende grün.
- [x] Die volle Suite (Unit, API, Static, E2E) ist am Ende jeder Phase grün,
      nicht nur am Gesamtende; Konverter-Roundtrips sind byte-identisch;
      Overlay-Geometrie-Assertions bleiben unverändert bestehen.
- [x] Alle Move-Commits lassen Funktionskörper byte-identisch (keine
      Umbenennung/Reformatierung im selben Commit).
- [x] Keine neue Dependency, kein Build-Step, keine Änderung an
      API-/Datenverträgen.

## Gegencheck (Research_GLM)

Review am 2026-12-20 durch [Bot: Research_GLM](bot:5334cc30-f11e-4b10-88aa-458dd6a04431)
(`msg_8c40c05f199c`): **Gesamt passt** — Befund/Zeilenzahlen und
Layer-Befund bestätigt, Zuschnitte praktikabel, Reihenfolge sinnvoll.

Eingearbeitet:

1. Editor-Context-Vertrag dokumentieren; kein Gott-Context, kein direktes
   Editor-DOM-Querying außerhalb des Contexts; `wiring` komponiert und
   injiziert Aktions-Callbacks, damit `menu`/`bubble`/`formatting`/`keyboard`/
   `wiring` zirkelfrei bleiben (TDZ vermeiden).
2. Electron/Desktop-Pfad: `npm run test:desktop` nach jedem Browser-ESM-Split
   und als Akzeptanzkriterium; Desktop-Smoke in Baseline/Testphase ergänzt.
3. CSS-Kaskade: volle Suite am Phasenende inkl. 20px-Inset-/Overlay-Geometrie
   und Task-Overlay-Z-Indizes, Light-/Dark-Screenshots; Contract „kein Layer
   nach erstem Schließen wieder geöffnet / keine Regeln nach Layer-Ende“.
4. Import-Graph: DFS-Zyklusprüfung, statische Erreichbarkeit (200 +
   `text/javascript`), plus Hinweis auf ETag/Caching.
5. Konverter: Roundtrip-Ausgabe vor/nach Split byte-identisch als harte
   Akzeptanzbedingung.
6. Commits/Abnahme: Funktionskörper in Move-Commits byte-identisch lassen;
   volle Suite am Ende jeder Phase; Shared E2E-Helfer vor der CSS-Phase
   fertigstellen; Overlay-Closure-State bleibt im `project-view`-Shell-Modul.
