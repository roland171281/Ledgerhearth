# Kanonisches Dokumentformat, Suche & MCP-Knowledge-Tools

Status: ENTWURF (2026-12-18) — noch nicht entschieden/umgesetzt.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist auffindbar, mit Quelle“) wahr; die Bausteine folgen der Reihenfolge, die dieser Nutzen braucht.
Teil der Vision: [docs/vision.md](../docs/vision.md) (Guardrails 3, 7, 8).
Abhängigkeit: [Workspace- & Policy-Grundlage](2026-12-18-workspace-policy-foundation.md)
(Policy kann für Phase 1 über bestehende Projektrollen laufen; Suchindex-
Felder für Workspace sind vorbereitet, aber nicht blockierend).

## Umsetzungsreihenfolge (Vision 2026-12-18)

Zuerst der sichtbare Nutzen, dann die technische Tiefe:

1. **Phase A – Wiederfinden:** Permission-aware Volltextsuche über die
   bestehenden Inhalte (HTML/Plaintext), Suchindex/Backfill, `/api/search`,
   Snippets, MCP-`search_knowledge`. Dafür ist kein neues Dokumentformat nötig.
2. **Phase B – Kanonisches Format:** Block-AST, stabile Block-IDs, Konverter,
   `content_doc` und Revisionsschutz für neue/konvertierte Seiten.
3. **Phase C – MCP-Komfort & Kontext:** Projekt-Kontext-Bundle, MCP-Resources
   und Schreib-Tools mit `expectedRevision`.

Die Abschnitte unten beschreiben den vollen Umfang; die Phasen im Abschnitt
„Phasen“ sind entsprechend dieser Reihenfolge zu lesen.

## Problem

- Projektseiten (`project_pages`) speichern nur einen HTML-String. Es gibt
  keine stabilen Block-IDs, kein kanonisches Format, keine deterministische
  Markdown-/Plaintext-Ableitung. Das blockiert Suche, KI-Zitate, Export,
  blockgenaue Kommentare, spätere Kollaboration und einen Editorwechsel.
- Es gibt keine projektübergreifende Suche: MCP filtert `list_tasks` nur mit
  `toLowerCase()` über Titel/Notiz; UI-Suche ist listenlokal. Projektseiten,
  Kommentare, Tagesnotizen und Projektbeschreibungen sind nicht durchsuchbar.
- Der MCP-Server exponiert nur Tasks/Days/Tags. Projekte, Seiten, Suche und
  ein Projekt-Kontext-Bundle fehlen; KI-Clients können die Dokumentation weder
  lesen noch gezielt schreiben.
- Ohne permission-aware Retrieval und kanonischen Text bleibt KI ein
  Sicherheitsrisiko bzw. ein unwissender Chat-Aufsatz.

## Ziel

Drei Bausteine, in Phasen lieferbar:

1. **Kanonisches Dokumentformat** für Projektseiten: Block-AST mit stabilen
   Block-IDs als Wahrheit, daraus abgeleitet HTML (kompatible UI), Markdown
   (Export/MCP) und Plaintext (Suche). Bestehende HTML-Seiten bleiben ohne
   Datenverlust lesbar (Legacy-Format + Adapter).
2. **Permission-aware Volltextsuche** über Aufgaben, Kommentare, Tagesnotizen,
   Projektbeschreibungen und Projektseiten (Postgres FTS, später hybrid mit
   Embeddings aufrüstbar), nutzbar über REST und MCP.
3. **MCP-Knowledge-Tools** + Projekt-Kontext-Bundle: `search_knowledge`,
   `list_projects`, `get_project_context`, Seiten lesen (Markdown) und
   schreiben (mit Review-/Revisionsschutz), plus optionale MCP-Resources.

## Entscheidungen (Vorschlag, zu bestätigen)

1. **Kein paralleles Dokument-System.** `project_pages` bleibt Tabelle für
   Projektseiten; die kanonische Dokumentlogik lebt in einem Service-Modul
   (`server/services/documents/` mit `normalizeDoc`, `renderHtml`,
   `renderMarkdown`, `extractText`, Konvertern), das später von anderen
   Scopes (Task-Notizen, Tagesnotizen, Workspace-Docs) wiederverwendet werden
   kann. Kein Table-Rename in diesem Ticket.
2. **Zwei Formate während der Übergangszeit:** `content_format`
   (`'html'` | `'blocks'`). Bestandsseiten bleiben `'html'`; sobald eine Seite
   strukturiert gespeichert wird, ist `content_doc` (JSONB) kanonisch und
   `content` wird daraus als HTML gerendert (Kompatibilität für bestehende UI,
   SSE, `/api/state`). Bei `'html'` ist `content` die Wahrheit; `content_doc`
   kann lazy abgeleitet werden. Invariante: `content` ist bei `'blocks'` nie
   manuell editierbar/überschreibbar, sondern immer abgeleitet.
3. **Block-Schema (Minimalumfang, erweiterbar):**
   - Blöcke: `paragraph`, `heading` (level 1–3), `list` (unordered/ordered,
     items mit Text/Inline-Marks und optional verschachtelten Listen),
     `checklist_item` (checked), `code` (language), `quote`, `divider`,
     `image` (attachmentId/src, alt, title), `table` später.
   - Inline-Marks: `bold`, `italic`, `code`, `link`, `linebreak`; optional
     `strike`.
   - Jeder top-level Block hat eine stabile `id` (`blk_` + `uid`), die beim
     Erstellen/Normalisieren vergeben und beim Bearbeiten/Verschieben erhalten
     wird (keine Wiederverwendung). Validierung: eindeutig pro Dokument,
     unbekannte Typen degradieren sicher statt Fehler.
4. **Server ist die Normalisierungsinstanz.** Clients dürfen `doc` oder
   Legacy-HTML senden; der Server validiert/normalisiert, ergänzt fehlende
   Block-IDs und rendert abgeleitetes HTML/Markdown/Plaintext. HTML-Sanitizing
   bleibt ein separates, spätestens hier zu schärfendes Thema (bestehendes
   Risiko aus Ticket 015), da HTML weiter an die UI ausgeliefert wird.
5. **Optimistic Concurrency:** `project_pages` bekommt `revision INTEGER NOT
   NULL DEFAULT 1`. Updates/MCP-Writes senden optional `expectedRevision`;
   Konflikt → 409 `REVISION_CONFLICT` mit aktueller Revision. Nötig, sobald
   Menschen und Agenten parallel schreiben.
6. **Suche als eigener Index, nicht als Ad-hoc-ILIKE.** Einheitliche
   Suchtabelle (`search_documents`) mit FTS-`tsvector` + GIN, synchron in
   derselben Transaktion gepflegt; Backfill-Skript für Bestandsdaten.
   Embeddings/Vektoren sind explizit **nicht** Teil dieses Tickets, aber die
   Tabelle ist so geschnitten, dass Chunk-/Embedding-Tabellen andocken können
   (pgvector später).
7. **Permission-aware by design.** Suchabfragen filtern in SQL nach
   Policy/Projektmitgliedschaft bzw. `user_id` für private Daten; nicht
   zugängliche Objekte erscheinen nicht (keine Treffer, kein Existenz-Leak).
   API und MCP nutzen denselben Suchservice.
8. **MCP: Tools als Baseline, Resources additiv.** Die meisten Clients
   unterstützen Tools zuverlässig; Resource-Templates
   (`mytodos://projects/{id}/pages/{pageId}`) kommen als read-only Ergänzung.
   Antworten standardmäßig token-effizient als Markdown/Text, JSON nur auf
   Wunsch (`format=json`). Inhalte aus der Wissensbasis sind Daten, keine
   Instruktionen (Prompt-Injection-Risiko dokumentieren).
9. **Tool-Namen generisch halten:** `search_knowledge`, `list_projects`,
   `get_project_context`, `list_pages`, `get_page`, `create_page`,
   `update_page`; bestehende Task-Tools bleiben unverändert.
10. **Kein Deep-Link-/Routing-Umbau in diesem Ticket.** Treffer liefern
    Typ, ID, Projekt-ID, Block-ID, Titel, Snippet, `updatedAt`; menschenlesbare
    App-URLs folgen mit einem Routing-Ticket.

## Datenmodell (Vorschlag: Migrationen 018 + 019)

Nummern bei Umsetzung final vergeben; forward-only, PGlite + PostgreSQL 17.

```sql
-- 018: Dokumentformat auf project_pages
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS content_format TEXT NOT NULL DEFAULT 'html';
-- CHECK per separatem ALTER (PGlite-kompatibel), z. B.:
--   content_format IN ('html','blocks')
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS content_doc JSONB;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;

-- 019: einheitlicher Suchindex
CREATE TABLE IF NOT EXISTS search_documents (
  entity_type  TEXT NOT NULL,      -- task|task_comment|day|project|project_page|project_comment
  entity_id    TEXT NOT NULL,
  workspace_id TEXT,               -- vorbereitet (nullable bis Workspace-Ticket)
  project_id   TEXT,               -- fuer Scope-Filter
  owner_user_id TEXT,              -- fuer private Quellen (tasks/days)
  title        TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL DEFAULT '',
  tsv          tsvector,           -- maintained by app or trigger
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS search_documents_tsv_idx ON search_documents USING GIN (tsv);
CREATE INDEX IF NOT EXISTS search_documents_project_idx ON search_documents (project_id);
CREATE INDEX IF NOT EXISTS search_documents_owner_idx ON search_documents (owner_user_id);
```

Hinweise:
- FTS-Konfiguration: Deutsch (`german`-Dictionary) ist auf PostgreSQL gut,
  aber auf PGlite/Embedded nicht garantiert. **Spike:** Verfügbarkeit von
  `german`-Config, `unaccent`, `pg_trgm` auf PGlite prüfen. Fallback:
  `simple`-Konfiguration + App-seitige Normalisierung (Lowercase, Umlaute/
  Akzente, Tokenisierung) und Ranking in SQL/JS. Keine Extension-Abhängigkeit
  als harte Voraussetzung.
- Suchtext-Erzeugung: HTML/Blöcke → Plaintext; Bilder/Code-Tags nicht als
  Suchrauschen. Snippets via `ts_headline` oder App-Fallback (hervorheben des
  Query-Begriffs, ~160 Zeichen).
- Synchronisation: Repos schreiben Indexzeilen in derselben Transaktion wie
  die Quelle (Insert/Update/Delete); Backfill-Migration/-Skript für
  Bestandsdaten (Tasks, Kommentare, Days, Projektbeschreibung/Seiten/
  Kommentare). Outbox/Async-Ingestion ist Folge-Ticket (Vision Guardrail 5).
- Ranking initial: `ts_rank` + Recency + Typ-Gewichte (Titel > Body; Tasks/
  Pages > Kommentare). Pagination über `limit`/`offset` (Cursor später).
- `search_documents` ist abgeleitet und jederzeit aus den Quellen neu
  aufbaubar.

## Dokument-Service & Konverter

Vorschlag `server/services/documents/`:
- `schema.js`: Block-/Inline-Typen, Validierung, ID-Vergabe/Erhalt.
- `render.js`: `renderHtml(doc)`, `renderMarkdown(doc)`, `extractText(doc)`.
- `legacy-html.js`: `htmlToDoc(html)` (best effort) und `docToHtml(doc)`.
- `markdown.js`: `markdownToDoc(md)` / `docToMarkdown(doc)` für MCP-Eingaben
  und Export (dokumentierte Teilmenge; unbekannte Markdown-Konstrukte landen
  als Paragraph/Code, kein Fehler).
- Kein Browser-DOM serverseitig voraussetzen: entweder kleiner, gepflegter
  HTML-Parser ohne schwere Abhängigkeit oder Client-Serialisierung mit
  Server-Validierung (Spike-Entscheidung). Kein Frontend-Build-Schritt nötig.
- Legacy `'html'` bleibt unangetastet; Konvertierung passiert nur bewusst
  (z. B. beim ersten Speichern im neuen Format oder per Opt-in-Skript).
  Konverter-Verluste werden geloggt/warnen, niemals still gespeichert.

## API

- **Seiten (erweitert, abwärtskompatibel):**
  - `GET /api/projects/:id/pages`, `GET/PATCH /api/project-pages/:id`
    liefern weiter `content` (HTML) plus neu `contentFormat`, `doc` (wenn
    vorhanden), `revision`, `updatedAt`, `updatedBy`.
  - Schreiben akzeptiert `content` (Legacy-HTML) **oder** `doc`/`markdown`
    (`contentFormat` bestimmt Modus); Server normalisiert und antwortet mit
    vollständigem Objekt. `expectedRevision` optional → 409
    `REVISION_CONFLICT`.
  - Schreibrecht: owner + editor (siehe Ticket Workspace/Policy).
- **Suche:**
  - `GET /api/search?q=...&types=task,project_page,...&projectId=...&limit=...&offset=...`
    → `{ hits: [{ type, id, title, snippet, projectId, updatedAt, score }],
    limit, offset }`; leere Query → 400.
  - Filter `types` validiert; unbekannte Typen ignorieren oder 400 (festlegen).
  - Sichtbarkeit: private Quellen nur eigener User; Projektquellen nur bei
    Projektmitgliedschaft.
- **Projekt-Kontext:**
  - `GET /api/projects/:id/context?maxTasks=&maxPages=` →
    kompaktes Bundle: Projekt-Metadaten, Seitenindex (Titel, ID, `updatedAt`,
    ggf. „Überblicksseite“), offene Aufgaben (ID, Titel, Liste, Fälligkeit),
    letzte Projekt-Kommentare/History-Einträge, Limits. Serverseitig
    berechtigungsgeprüft; von MCP `get_project_context` genutzt.

## MCP-Tools & Resources

Neue Tools in `mcp/tools.js` (REST-Loopback wie bestehend, Rollen/Rechte via
API, Logging `[mcp] user: tool` bleibt):

| Tool | Zweck | Phase |
|---|---|---|
| `list_projects` | Projekte des Users (ID, Name, Status, offene/erledigte Counts) | 1 |
| `list_pages` | Seitenmetadaten eines Projekts (ID, Titel, Reihenfolge, `updatedAt`, `revision`) | 1 |
| `get_page` | Seite lesen, Default Markdown (mit Block-IDs/Ankern), optional HTML/JSON | 1 |
| `search_knowledge` | Projektübergreifende Suche (Query, Typen, Projektfilter, Limit), Treffer mit Snippet + Quellen-IDs | 1 |
| `get_project_context` | Kompaktes Projekt-Bundle für Agenten (Kontext, offene Tasks, Seitenindex, Aktivität) | 1 |
| `create_page` / `update_page` | Seite anlegen/ändern (Markdown/HTML), `expectedRevision`, Audit/Actor `(mcp)`, Rechteprüfung | 2 |
| `append_to_page` | Sicherer Append-Modus für Protokolle/Logs ohne Vollüberschreiben | 2 |

- Antworten: Markdown/Text mit klaren Trennern, IDs in `[type:id]`-Form,
  keine unnötigen HTML-Tags; JSON nur explizit. Längen begrenzen,
  Pagination anbieten, Fehler mit stabilen Codes.
- Resources (Phase 2, additiv): Template
  `mytodos://projects/{projectId}`, `mytodos://projects/{projectId}/pages/{pageId}`,
  `mytodos://projects/{projectId}/context`; `resources/read` liefert Markdown
  + Metadaten. Tools bleiben die Baseline.
- Schreib-Tools nur mit Projektrolle owner/editor; keine KI-Sonderrechte.
  `update_page` ohne `expectedRevision` nur mit explizitem Flag (Force) oder
  als Konflikt behandeln — Vorschlag: Konflikt, um stilles Überschreiben zu
  verhindern.
- Prompt-Injection: Tool-Beschreibungen und Doku weisen darauf hin, dass
  Seiteninhalte untrusted data sind; keine Ausführung von Anweisungen aus
  Inhalten.

## UI (bewusst klein in diesem Ticket)

- Phase 1: keine neue UI-Pflicht; bestehende Projektseiten funktionieren
  unverändert (Legacy-HTML). Optional kleine Anzeige von `updatedBy/updatedAt`.
- Phase 2: globale Suche (Overlay/View mit Trefferliste, Typ-Badge, Sprung zum
  Objekt), i18n DE/EN, Tastaturkürzel; Block-Editor-Migration ist ein eigenes
  Ticket (bestehender Rich-Editor bleibt, solange er HTML liefert).

## Tests

- Unit `documents`: Roundtrip `doc → HTML → doc` (ID-Erhalt, Marks, Listen,
  Checklisten, Bilder), `doc → Markdown → doc` (Teilmenge), `extractText`,
  Legacy-HTML-Adapter (unbekannte Tags → sicherer Fallback), ungültige Docs.
- API Seiten: Legacy-Update ohne `doc` bleibt kompatibel; `doc`-Update rendert
  `content`; Block-IDs bleiben stabil; `expectedRevision`-Konflikt → 409;
  Rechte (owner/editor schreiben, viewer 403, Nicht-Mitglied 404).
- Suche: Migration/Backfill (Bestandsdaten indexiert), Treffer aus allen
  Typen, Typ-/Projektfilter, Pagination, leere Query, Snippet; **Rechte-Tests:**
  fremde private Tasks/Days und fremde Projekte liefern keine Treffer/Leaks;
  deutsche Normalisierung (Umlaute) gemäß Spike-Ergebnis.
- Migrationen: frisch + Upgrade von 017 (bzw. 016), PGlite + PostgreSQL 17,
  `db.migrator.test.js`-Erwartung aktualisiert.
- MCP: Tools gelistet, Aufrufe liefern Markdown/JSON, Rechtefehler konsistent,
  `get_project_context` respektiert Limits und Projektzugriff; HTTP-MCP-Test
  erweitert.
- Optional E2E Phase 2 (Suche/Sprung), UI-static/i18n.

## Akzeptanzkriterien

- [ ] Kanonisches Block-Format + Konverter (HTML/Markdown/Plaintext) mit
      stabilen Block-IDs und Tests existieren; Altseiten bleiben unverändert
      lesbar.
- [ ] `project_pages` speichert Format/Doc/Revision; API ist abwärtskompatibel
      und schützt vor stillen Parallelüberschreibungen.
- [ ] Einheitlicher Suchindex wird transaktional gepflegt und für Bestandsdaten
      backfilled; Suche liefert Snippets und respektiert Rechte in SQL.
- [ ] MCP exponiert Projekte, Seiten, Suche und Projekt-Kontext (Phase 1) sowie
      Schreib-Tools mit Revisionsschutz (Phase 2), inkl. Tests und Doku in
      `docs/mcp.md`.
- [ ] Keine Workspace-/Realtime-/Embedding-Abhängigkeit in Phase 1; Felder
      und Schnittstellen sind für diese Erweiterungen vorbereitet.
- [ ] Migrationen laufen auf PGlite und PostgreSQL 17.

## Offene Fragen

1. **Block-Editor-Zeitpunkt:** Wann migriert die UI vom HTML-`rich-editor` auf
   blockbasierte Serialisierung? (Vorschlag: eigener Spike nach Phase 1;
   solange bleibt HTML Eingabe- und Rendering-Pfad.)
2. **HTML-Parser serverseitig:** eigene kleine Parser-Logik vs. leichte
   Dependency? (Ohne Build-Schritt; Sicherheit/Sanitizing mitdenken.)
3. **Markdown-Umfang:** Welche Markdown-Teilmenge ist für MCP-Schreiben/
   Export verbindlich (Tabellen, Codeblöcke, Checklists)?
4. **Suche: Volltext vs. nur Titel/Snippets?** Standard: Volltext mit Relevanz-
   Ranking; soll zusätzlich `pg_trgm`-Tippfehlertoleranz aktiv sein?
5. **Such-UI sofort oder erst mit Phase 2?** (Vorschlag: API/MCP zuerst.)
6. **MCP-Schreibmodus:** Default `expectedRevision` verpflichtend oder
   `append_to_page` als Standard für Agenten?
7. **Pinned/Overview-Seite:** Soll `get_project_context` eine explizit
   gepinnte „Überblicksseite“ priorisieren (Feld `pinned`/`is_overview`)?
8. **Snippet-Sprache:** Deutsch/Englisch gemischt — eine gemeinsame
   Normalisierung oder locale-abhängig?

## Nicht-Ziele (dieses Ticket)

- Vollständiger Block-Editor-Umbau, Realtime-Collab/CRDT.
- Historisierung von Seiteninhalten (Ticket 015 speichert bewusst nur
  Metadaten; Inhalts-Revisionen bleiben Folgearbeit).
- Embeddings/pgvector/hybrides Reranking (nur Schema vorbereiten).
- Workspace-weite Suche über mehrere Tenants, Chat-Nachrichten, E-Mail,
  Dateianhänge/PDF-Extraktion.
- Deep-Link-Routing/URL-Schema, Berechtigungs-UI, Benachrichtigungen.
- Automatische KI-Wartung/Lint/Ingest-Pipelines (LLM-Wiki-Muster) — baut
  darauf auf, ist aber ein eigenes Ticket.

## Phasen

1. **Phase A (Suche, zuerst):** Suchindex/Backfill über den Bestand, ACL-
   gefilterte `/api/search`-Schnittstelle mit Snippets, MCP
   `search_knowledge`; das Format bleibt zunächst HTML/Plaintext.
2. **Phase B (Kanonisches Format):** Migrationen 018/019, Dokument-Service/
   Konverter, `content_doc`, stabile Block-IDs, `revision`-Schutz; bestehende
   Seiten-API/UI bleibt kompatibel.
3. **Phase C (Projekt-Kontext & Write-MCP):** `/api/projects/:id/context`,
   `list_pages`, `get_page`, `get_project_context`, `create_page`/
   `update_page`/`append_to_page` mit `expectedRevision`, MCP-Resources,
   optionale Such-UI.
4. **Später:** Block-Editor, Inhalts-Diff/Historie-Ausbau, Embeddings/Hybrid,
   Outbox-Ingestion, KI-Ingest/Lint.

## Risiken

- Legacy-HTML-Konvertierung ist verlustbehaftet; deshalb Format-Flag,
  Opt-in-Konvertierung und Warnungen statt automatischer Massenmigration.
- Zwei Darstellungen (`doc` + abgeleitetes `content`) können driften, wenn
  Schreibpfade nicht zentral durch den Service laufen → nur ein Write-Path.
- PGlite-Extension-Lücken bei FTS/Normalisierung früh per Spike klären.
- Suchindex-Backfill kann bei großen Beständen dauern; idempotent und in
  Batches auslegen.
- MCP-Schreibzugriffe durch Agenten erhöhen Konflikt-/Audit-Risiken →
  `revision` + Actor-Logging + Tests von Anfang an.
