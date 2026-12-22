# Search-Feel: Wiederfinden mit Gefühl

Status: GUI-MVP umgesetzt (2026-12-22); Suchergebnisseite und Suchqualität bleiben offen (H0/H1).
Teil der Vision: [docs/vision.md](../docs/vision.md) (H0 „Vertrauen beweisen“).
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist
auffindbar, mit Quelle“) wahr.
Abhängigkeit: [Kanonisches Dokumentformat, Suche & MCP](2026-12-18-document-format-search-mcp-knowledge.md)
(Phase A: permission-aware FTS-Index/Suchschnittstelle),
[Deep Links/Routing](2026-12-18-app-routing-deep-links.md).

## Problem

- Ein Suchindex allein reicht nicht: Nutzer erinnern sich oft nur an die Hälfte
  eines Begriffs, einen Tippfehler, ein Synonym oder den Zusammenhang.
- Rohe Trefferlisten ohne Kontext/Snippet/zugeschnittene Filter fühlen sich
  nach Datenbank an; man weiß nicht, warum ein Treffer relevant ist.
- Suche ohne Sprung zur Stelle (Deep Link/Block) zwingt zum Nachscrollen; damit
  geht der Zeitgewinn verloren.
- Ohne messbare Suchqualität wird „auffindbar“ zur Behauptung.

## Ziel

Eine **eine** Suche über Aufgaben, Notizen, Projektseiten, Kommentare,
Projektbeschreibungen und (später) Diskussionen – schnell, verzeihend,
berechtigungsgefiltert und mit klaren Trefferkarten, die Kontext, Herkunft und
Sprung zur Quelle liefern.

## Entscheidungen (Vorschlag)

1. **Backend nicht duplizieren:** Dieses Ticket baut auf dem Suchservice/Index
   aus `document-format-search-mcp-knowledge` auf. Such-SQL/ACL bleiben dort;
   hier geht es um Query-Verarbeitung, Ranking-Feel, Snippets, Filter und UI.
2. **Verzeihende Queries:**
   - Normalisierung (Case, Umlaute/Akzente, Whitespace, Bindestriche) im Query-
     und Indexpfad.
   - Mehrwort: AND zuerst; fällt das unter eine Mindesttrefferzahl (z. B. 0/1),
     automatisch auf OR/Präfix-Suche zurück, sichtbar als „ähnliche Treffer“,
     nie als stiller Fehltreffer.
   - Tippfehler-/Teilwort-Toleranz: Prefix-Matching + Trigramm/Fuzzy-Fallback
     (z. B. `pg_trgm`, falls verfügbar; sonst App-seitiger Kandidaten-Fallback)
     für Begriffe ab ca. 3–4 Zeichen; keine unbegrenzte Fuzzy-Explosion.
   - Optional Synonym-/Lemma-Mapping klein und konfigurierbar (z. B. „Entscheidung/
     Decision“, „PR/Pull Request“); keine schwere NLP-Abhängigkeit.
3. **Ranking-Feel:** Treffer aus Titeln/Überschriften höher als Body; neuere
   Inhalte leicht bevorzugt; exakte Phrase > alle Begriffe > einige Begriffe;
   Typ-/Projektgewichte plausibel. Rangfolge deterministisch und testbar; kein
   ML-Ranking in Phase 1.
4. **Trefferkarte:** Typ-Icon, Titel, Snippet (~160 Zeichen) mit hervorgehobenen
   Suchbegriffen, Projektname, Typ, „zuletzt bearbeitet“, optional Autor; Klick
   öffnet Deep Link (Seite/Block/Aufgabe/Kommentar). Keine Treffer ohne
   sichtbaren Kontext.
5. **Filter & Scope:** Filter nach Typ (Aufgabe/Seite/Kommentar/Notiz/Projekt),
   Projekt, Zeitraum; „In diesem Projekt suchen“ aus dem Projektkontext; Filter
   sind in der URL abbildbar (teilbar, Back/Forward). Sichtbarkeits-Scope kommt
   ausschließlich aus der serverseitigen Policy.
6. **Zero-Result-Erlebnis:** Klare Meldung, Suchbegriff-Hervorhebung, Vorschläge
   (Rechtschreibung/ähnliche Begriffe, Filter entfernen, anderes Projekt),
   keine leere weiße Fläche; optional „Als Seite/Notiz anlegen“-Angebot.
7. **Command-Palette:** `Strg/Cmd+K` öffnet Suche von überall; Tastatur-
   navigation (Pfeile, Enter), letzte Suchen/letzte Objekte (nur sichtbare),
   Escape schließt. Mobile/PWA: Suchfeld in Kopfzeile.
8. **Performance-Budget:** Typische lokale Suche < 300 ms bis erste Treffer
   (Limit 20, Pagination/„mehr laden“); keine Volllast-Scans im Request;
   Backfill/Index-Health im Suchticket.
9. **Qualitätsmessung:** Fester Fixture-Korpus mit realistischen Fragen/
   Teilbegriffen/Tippfehlern; Ziel: definierter Anteil (z. B. ≥ 90 %) findet das
   erwartete Objekt in den Top 5. Ergebnisse werden als Test dokumentiert, nicht
   als Bauchgefühl.
10. **Keine KI nötig:** Keine Embeddings, kein LLM-Reranking in Phase 1.
    Semantische Suche kann später additiv ergänzt werden, ohne diese UX zu
    brechen.

## API (Ergänzungen auf dem Suchservice)

- Bestehende Suchendpunkte (REST/MCP) liefern:
  `{ id, type, title, snippet, highlights?, projectId, projectName, blockId?,
  updatedAt, url }`.
- Query-Parameter: `q`, `types`, `projectId`, `from`, `to`, `limit`, `cursor`,
  optional `mode=auto|all|any` (Default `auto` = AND mit Fallback).
- Fehlende/unbekannte Filter validieren (400) oder ignorieren (dokumentiert);
  keine Fehlertreffer ohne Hinweis.
- Serverseitige ACL unverändert; `total`/Aggregationen dürfen keine versteckten
  Objekte zählen/leaken.

## UI

- Globale Command-Palette (`Strg/Cmd+K`) mit Suchfeld, Filter-Chips, Treffer-
  gruppen, Snippet-Highlights, Tastatursteuerung.
- Suchergebnisseite (Deep Link `/search?q=...`) mit gleichen Karten, Filtern
  und „mehr laden“; Filterzustand in URL.
- Projekt-Suchfeld in der Doku-/Projektansicht („In diesem Projekt suchen“).
- Leerer/kein-Treffer-Zustand mit Vorschlägen; Ladezustand/Skeleton nicht
  blockierend; Fehlerzustand („Suche derzeit nicht verfügbar“) mit Retry.
- Barrierefreiheit: Labels, Fokusführung, Ergebniszahl als Live-Region.

## Umsetzung Phase 1

- `Ctrl/Cmd+K` öffnet getrennte Reiter für Befehle und Inhaltssuche. Im
  Suchreiter filtern Badge-Schaltflächen nach Aufgaben, Projekten, Seiten,
  Kommentaren und Tagesnotizen; ihre Zahlen kommen aus ACL-gefilterten
  Gesamttreffern.
- Befehle und Inhaltstreffer erscheinen nie zusammen in derselben Liste.
  Inhalte zeigen Typgruppe, Titel und kurzes Snippet sowie Lade-, Fehler- und
  Leerzustand mit Tastaturauswahl.
- Die Projektbeschreibung bietet „In diesem Projekt suchen“ mit Projektfilter;
  der Filter kann in der Palette entfernt werden.
- Aufgaben/Kommentare öffnen ihre Aufgabe, Projekte/Projektkommentare ihr
  Projekt, Projektseiten die passende Seite und Tagesnotizen den richtigen Tag.
- Kommentar-Treffer liefern `taskId`, Tagesnotizen `workDate`.
- Wortanfänge finden passende Treffer; Kommentartreffer öffnen die Aufgabe,
  klappen den Kommentarbereich aus und markieren die passende Kommentarstelle.
- Eine eigene `/search`-Ergebnisseite, URL-Zustand, fuzzy Suche und Sprung zu
  einer genauen Blockstelle sind nicht Teil dieser Phase.

## Tests

- Unit: Normalisierung, AND/OR-Fallback, Prefix/Fuzzy-Grenzen, Ranking-
  Priorisierung, Snippet-Kürzung/Highlighting, deterministische Reihenfolge.
- API: Trefferfelder inkl. `blockId`/`url`; Filter/Scope; Pagination; ACL:
  private/fremde Objekte erscheinen nicht und zählen nicht in Aggregaten;
  Viewer/Nicht-Mitglied; leere Query; Sonderzeichen; große Ergebnismenge.
- Qualitäts-Fixtures: Teilwort/Tippfehler/Synonym/Umlaut/Mehrwort; Zielobjekt
  in Top 5 gemäß definiertem Satz.
- Performance-Smoke mit realistischem Korpus (Limit statt Volllast).
- E2E: Shortcut öffnet Suche, Tippen zeigt Treffer, Enter springt zur Seite/
  Block/Aufgabe; Filter setzen/entfernen; URL reload/teilen; Zero-State;
  Tastatur-only; Viewer sieht nur erlaubte Treffer.

## Nicht-Ziele (dieses Ticket)

- Semantische/Vektor-Suche, Embeddings, KI-Reranking.
- Graph-/Beziehungsansichten.
- Suche über nicht indexierte Rohquellen (Chat/Meetings) – kommt mit deren
  Ingestion.
- Neue Berechtigungslogik; Policy bleibt im Such-/Policy-Service.

## Akzeptanzkriterien

- [ ] Ein halb erinnerter Begriff/Tippfehler findet das Ziel mit hoher
      Wahrscheinlichkeit in den Top-Treffern.
- [ ] Trefferkarten zeigen Typ, Projekt, Snippet und Quelle; Klick springt per
      Deep Link an die richtige Stelle.
- [ ] Filter/Scope/Zero-State/Command-Palette funktionieren per Tastatur und
      respektieren die Policy serverseitig ohne Leaks.
- [ ] Suchqualität und Latenz sind über Fixtures/messbare Budgets belegt.
