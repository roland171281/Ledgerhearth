# Kanonisches Dokumentformat, Suche & MCP-Knowledge-Tools

Status: Phase A und B umgesetzt (2026-12-22) — Block-AST v1, Dokument-Service,
Seiten-API/OCC, permission-aware Suchindex mit Migration `019_search_documents`,
`/api/search` und MCP-`search_knowledge`.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist
auffindbar, mit Quelle“) wahr; die Bausteine folgen der Reihenfolge, die dieser
Nutzen braucht.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H0/H1; technische
Leitplanken 1 „Eine Wahrheit“, 2 „Rechte zentral“, 5 „Suche und KI sind
berechtigungsgefiltert“).
Architektur-Entscheidung:
[ADR 0001: Canonical Block-AST document format](../docs/adr/0001-canonical-document-format.md).
Abhängigkeit: [Workspace- & Policy-Grundlage](2026-12-18-workspace-policy-foundation.md)
(Policy kann für Phase 1 über bestehende Projektrollen laufen; Suchindex-
Felder für Workspace sind vorbereitet, aber nicht blockierend).

## Umsetzungsreihenfolge (Vision 2026-12-18, angepasst)

Der Wunsch, dass KI Dokumentationen **so früh wie möglich selbst schreiben
kann**, zieht die Format- und MCP-Schreibbausteine vor die Volltextsuche:

1. **Phase A – Kanonisches Format & MCP-Write (umgesetzt):** Block-AST v1 mit
   stabilen Block-IDs, `content_doc`/`content_format`/`revision` auf
   `project_pages`, Dokument-Service inkl. `markdownToDoc`/`docToMarkdown`,
   ein zentraler Write-Path, `expectedRevision`/OCC, MCP-Tools für Projekte,
   Seiten, Projekt-Kontext und sicheres Schreiben/Anhängen.
2. **Phase B – Wiederfinden (umgesetzt):** Permission-aware Volltextsuche über
   bestehende Inhalte (HTML/Plaintext), `search_documents`-Index + Backfill,
   `/api/search`, Snippets, MCP-`search_knowledge`.
3. **Phase C – Komfort & Kontext-Ausbau (offen):** MCP-Resources
   (`mytodos://projects/{id}/pages/{pageId}`), optionale Such-UI, weitere
   Kontext-Bundles, später Block-Editor/Historie/Embeddings.

## Problem

- Projektseiten (`project_pages`) speicherten nur einen HTML-String: keine
  stabilen Block-IDs, kein kanonisches Format, keine deterministische
  Markdown-/Plaintext-Ableitung. Das blockiert Suche, KI-Zitate, Export,
  blockgenaue Kommentare, spätere Kollaboration und einen Editorwechsel.
- Es gibt keine projektübergreifende Suche: MCP filtert `list_tasks` nur mit
  `toLowerCase()` über Titel/Notiz; UI-Suche ist listenlokal. Projektseiten,
  Kommentare, Tagesnotizen und Projektbeschreibungen sind nicht durchsuchbar.
- Der MCP-Server exponierte nur Tasks/Days/Tags. Projekte, Seiten, Suche und
  ein Projekt-Kontext-Bundle fehlten; KI-Clients konnten Dokumentation weder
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
   Projektbeschreibungen und Projektseiten (SQL-FTS, später hybrid mit
   Embeddings aufrüstbar), nutzbar über REST und MCP.
3. **MCP-Knowledge-Tools** + Projekt-Kontext-Bundle: `search_knowledge`,
   `list_projects`, `get_project_context`, Seiten lesen (Markdown) und
   schreiben (mit Revisionsschutz), plus optionale MCP-Resources.

## Entscheidungen

1. **Kein paralleles Dokument-System.** `project_pages` bleibt Tabelle für
   Projektseiten; die kanonische Dokumentlogik lebt in
   `server/services/documents/` (`schema.js`, `html.js`, `markdown.js`,
   `index.js`) und ist später für andere Scopes wiederverwendbar. Kein
   Table-Rename in diesem Ticket.
2. **Zwei Formate während der Übergangszeit:** `content_format`
   (`'html'` | `'blocks'`). Bestandsseiten bleiben `'html'`; sobald eine Seite
   strukturiert gespeichert wird, ist `content_doc` (JSONB) kanonisch und
   `content` wird daraus als HTML gerendert (Kompatibilität für bestehende UI,
   SSE, `/api/state`). Bei `'html'` ist `content` die Wahrheit; `content_doc`
   bleibt `NULL`. Invariante: `content` ist bei `'blocks'` nie direkt
   editierbar/überschreibbar, sondern immer abgeleitet.
3. **Block-Schema v1 (umgesetzt):**
   - Blöcke: `paragraph`, `heading` (level 1–3), `list` (unordered/ordered,
     items mit Inline-Content und optional verschachtelten Listen – **nested
     lists sind in Schema, Konvertern und HTML/Markdown-Renderer unterstützt**,
     bis Tiefe 10), `checklist_item` (checked), `code` (language), `quote`,
     `divider`, `image` (attachmentId/src, alt, title, width), `unknown`
     (Original-Payload erhalten); `table` inzwischen umgesetzt (siehe
     [Tabellen](2026-12-20-tabellen.md)), `align`/`caption`/`header`-Erweiterung.
   - Inline-Marks: `bold`, `italic`, `underline`, `code`, `strike`, `link`,
     `linebreak` (Linebreak als eigenes Inline-Element).
   - **Strukturierte Link-Referenzen** statt nur `href`:
     `{ type: 'link', kind: 'url', href }`,
     `{ type: 'link', kind: 'page', pageId }`,
     `{ type: 'link', kind: 'asset', attachmentId?, src? }`.
     Unsichere Schemes (`javascript:`, `data:`, `vbscript:`, `file:`) werden
     verworfen. HTML rendert Page-Links als `#page-...`, Markdown als
     `#page-...`; Attachments als `/api/attachments/...`.
   - Jeder Block hat eine stabile `id` (`blk_` + `uid`), eindeutig pro
     Dokument, beim Normalisieren vergeben, beim Bearbeiten/Verschieben
     erhalten, nicht wiederverwendet. Unbekannte Blocktypen degradieren sicher
     zu `unknown` statt Fehler.
4. **Server ist die Normalisierungsinstanz.** Clients dürfen `doc`, `markdown`
   oder Legacy-HTML senden; der Server validiert/normalisiert, ergänzt fehlende
   Block-IDs und rendert abgeleitetes HTML/Markdown/Plaintext ohne DOM-
   Abhängigkeit. HTML-Rendering escaped alle Texte/Attribute und verwirft
   unsichere URLs.
5. **Optimistic Concurrency (einzige `revision`-Definition):**
   `project_pages.revision INTEGER NOT NULL DEFAULT 1` kommt aus Migration
   `017_project_document_format`. Jeder Write erhöht sie; optionales
   `expectedRevision` (HTTP) bzw. `expected_revision` (MCP) erzeugt bei
   Abweichung `409 REVISION_CONFLICT` mit `currentRevision`. Die doppelte
   `ALTER TABLE project_pages ADD COLUMN ... revision`-Zeile im Ticket
   `docs-in-flow` ist entfernt; dort wird auf Migration 017 verwiesen.
6. **Suche als eigener Index, nicht als Ad-hoc-ILIKE (Phase B, umgesetzt).**
   Einheitliche Suchtabelle (`search_documents`, Migration 019) mit
   FTS-`tsvector` + GIN, synchron per Datenbanktrigger gepflegt und beim
   Migrationslauf für Bestandsdaten befüllt. Embeddings/Vektoren sind explizit
   **nicht** Teil dieses Tickets, aber die Tabelle ist so geschnitten, dass
   Chunk-/Embedding-Tabellen andocken können.
7. **Permission-aware by design.** Suchabfragen filtern in SQL nach
   Policy/Projektmitgliedschaft bzw. `user_id` für private Daten; nicht
   zugängliche Objekte erscheinen nicht (keine Treffer, kein Existenz-Leak).
   API und MCP nutzen denselben Suchservice.
8. **MCP: Tools als Baseline, Resources additiv.** Antworten standardmäßig
   token-effizient als Markdown/Text, JSON auf Wunsch (`format=json`).
   Inhalte aus der Wissensbasis sind Daten, keine Instruktionen
   (Prompt-Injection-Hinweis in Tool-Beschreibungen/Doku).
9. **Tool-Namen generisch halten:** `search_knowledge` (Phase B),
   `list_projects`, `get_project_context`, `list_pages`, `get_page`,
   `create_page`, `update_page`, `append_to_page`; bestehende Task-Tools
   bleiben unverändert. Der MCP-Katalog umfasst 49 Tools inklusive Suche.
10. **Kein Deep-Link-/Routing-Umbau in diesem Ticket.** Treffer liefern
    Typ, ID, Projekt-ID, Titel, Snippet, `updatedAt` und Rang; menschenlesbare
    App-URLs und Block-Positionen folgen mit Routing-/Editor-Tickets.
11. **Konverter-Verluste warnen/loggen, nie still speichern.** Legacy-HTML-
    Konvertierung ist Best-Effort und Opt-in pro Seite; Conversion-Logging
    (`console.warn`) beim Umstellen einer Seite auf `blocks`. Unbekannte
    Blöcke behalten ihre Original-Payload.

## Datenmodell (Stand)

### Migration 017 (umgesetzt)

```sql
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS content_format TEXT NOT NULL DEFAULT 'html'
  CHECK (content_format IN ('html', 'blocks'));
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS content_doc JSONB;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1
  CHECK (revision >= 1);
```

Hinweis: `content_format`, `content_doc` und `revision` sind nur einmal auf
`project_pages` definiert. `project_page_revisions` (Ticket `docs-in-flow`)
verweist für `revision`/`content_format`/`doc` auf diese Felder.

### Migration 019 (umgesetzt, Phase B)

```sql
CREATE TABLE IF NOT EXISTS search_documents (
  source_type  TEXT NOT NULL,      -- task|comment|day_note|project|project_page|project_comment
  source_id    TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  project_id   TEXT,
  title        TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL DEFAULT '',
  search_vector TSVECTOR NOT NULL,
  changed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (source_type, source_id)
);
CREATE INDEX IF NOT EXISTS search_documents_vector_idx ON search_documents USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS search_documents_project_idx ON search_documents (project_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS search_documents_user_idx ON search_documents (user_id, changed_at DESC);
```

Hinweise:
- FTS-Konfiguration: PostgreSQL/PGlite `simple`, ohne Extension-Abhängigkeit.
- Die Migration entfernt HTML-Tags und Script-/Style-Inhalte vor dem Indexieren.
- Synchronisation: Migration 019 backfilled bei gesperrten Quelltabellen und
  installiert danach Trigger, die Änderungen und Löschungen in derselben
  Transaktion spiegeln. Task-/Projektänderungen aktualisieren auch die
  abgeleiteten Kommentarüberschriften und -Scopes.
- `/api/search` prüft aktuelle Task-/Projektberechtigungen in SQL vor Ranking
  und Pagination; MCP delegiert an diesen REST-Endpunkt.
- `search_documents` ist jederzeit aus den Quellen neu aufbaubar.
  aus den Quellen neu aufbaubar.

## Dokument-Service & Konverter (umgesetzt)

`server/services/documents/`:
- `schema.js`: Block-/Inline-Typen, Validierung, ID-Vergabe/Erhalt,
  strukturierte Links, Unknown-Degradation.
- `html.js`: `htmlToDoc(html)` (toleranter, dependency-freier Legacy-Parser)
  und `renderHtml(doc)`; immutable Escaping, sichere URLs, stabile
  `data-block-id`-Attribute.
- `markdown.js`: `markdownToDoc(md)` / `docToMarkdown(doc, { blockIds })` für
  MCP-Eingaben/Export (Überschriften bis h3, Absätze, genestete Listen,
  Checklists, Code-Fences, Blockquotes, Divider, Bilder, Inline-Marks,
  Markdown-Hard-Breaks, `#page-...`/`/api/attachments/...`-Links; Anker als
  `<!-- blk_... -->`). Unbekannte Markdown-Konstrukte landen als Paragraph/
  Code, kein Fehler.
- `index.js`: Fassade + `extractText(doc)`/`htmlToText(html)`.

Kein Browser-DOM serverseitig nötig; kein Frontend-Build-Schritt.
Legacy `'html'` bleibt unangetastet; Konvertierung passiert nur bewusst (beim
ersten strukturierten Speichern, per `contentFormat: 'blocks'` oder per
Opt-in-Skript).

## API (umgesetzt)

- **Seiten (erweitert, abwärtskompatibel):**
  - `GET /api/projects/:id/pages`, `GET /api/project-pages/:id`,
    `PATCH /api/project-pages/:id` liefern weiter `content` (HTML) plus
    `contentFormat`, `doc` (bei `blocks`), `revision`, `position`,
    `updatedAt`, `updatedBy`, `createdBy`.
  - Schreiben akzeptiert `content` (Legacy-HTML) **oder**
    `doc`/`markdown`; bei `blocks` ist `content` als direkter Write ungültig
    (`400 VALIDATION_ERROR`). Der Server normalisiert und antwortet mit
    vollständigem Objekt. `expectedRevision` optional → 409
    `REVISION_CONFLICT` inkl. `currentRevision`.
  - `contentFormat: 'blocks'` auf einer HTML-Seite konvertiert opt-in.
  - Schreiberecht aktuell: owner (editor/viewer read-only); Erweiterung auf
    owner+editor gehört zum Workspace-/Policy-Ticket.
  - `/api/state` nimmt pro Seite weiter `content` mit und ergänzt
    `contentFormat`, `revision`, `updatedBy`.
- **Suche (Phase B, umgesetzt):**
  - `GET /api/search?q=...&types=task,project_page,...&projectId=...&limit=...&offset=...`
    → `{ results: [{ type, id, title, snippet, projectId, projectName, updatedAt, score }] }`;
    leere Query → 400.
  - Sichtbarkeit: private Quellen nur eigener User; Projektquellen nur bei
    Projektmitgliedschaft.
- **Projekt-Kontext:**
  - `get_project_context` (MCP) liefert aktuell kompaktes Bundle aus
    `/api/state`/Projektseiten: Metadaten, Seitenindex (Titel, ID, Format,
    Revision, `updatedAt`), offene Aufgaben (Limit), Prompt-Injection-Hinweis;
    optional später als eigener `/api/projects/:id/context`-Endpunkt.

## MCP-Tools & Resources

Neue Tools in `mcp/tools.js` (REST-Loopback wie bestehend, Rollen/Rechte via
API, Logging `[mcp] user: tool` bleibt):

| Tool | Zweck | Status |
|---|---|---|
| `list_projects` | Projekte des Users (ID, Name, Rolle, Status, offene/erledigte Counts) | umgesetzt |
| `list_pages` | Seitenmetadaten eines Projekts (ID, Titel, Format, Revision, Position, `updatedAt`) | umgesetzt |
| `get_page` | Seite lesen: Default Markdown inkl. Metadaten/Ankern, optional HTML/JSON | umgesetzt |
| `create_page` | Seite anlegen aus Markdown/`doc`/HTML; Server normalisiert und leitet HTML ab | umgesetzt |
| `update_page` | Seite ändern (Markdown/`doc`/HTML, Titel); `expected_revision` Pflicht außer `force=true` | umgesetzt |
| `append_to_page` | Sicherer Append-Modus (Markdown/`doc`/HTML) ohne Vollüberschreiben; nutzt geholte Revision bzw. `expected_revision` | umgesetzt |
| `get_project_context` | Kompaktes Projekt-Bundle (Metadaten, Seitenindex, offene Aufgaben, Hinweis auf untrusted Data) | umgesetzt |
| `search_knowledge` | Projektübergreifende Suche (Query, Typen, Projektfilter, Limit), Treffer mit Snippet + Quellen-IDs | umgesetzt |

- Antworten: Markdown/Text mit klaren Trennern, IDs in `[id]`-Form, JSON nur
  explizit. Seiteninhalte sind untrusted Data; Tool-Beschreibungen und
  `get_project_context` weisen darauf hin.
- Resources (Phase C, additiv): Template
  `mytodos://projects/{projectId}`, `mytodos://projects/{projectId}/pages/{pageId}`,
  `mytodos://projects/{projectId}/context`; Tools bleiben Baseline.
- Schreib-Tools nur mit Projektrolle owner (später owner/editor); keine
  KI-Sonderrechte. Konflikte werden als stabile Fehler gemeldet.

## Tests (Stand)

- `tests/documents.unit.test.js`: Schema/Normalisierung/IDs/Unknown-Blöcke,
  strukturierte Links, HTML→AST/HTML-Renderer (Escaping, stabile IDs über
  abgeleitetes HTML), Markdown-Subset-Roundtrip inkl. Anker/verschachtelter
  Listen/Checklisten/Links, `extractText`.
- `tests/api.document-format.test.js`: Legacy-HTML-Kompatibilität,
  Blocks-Anlage aus Markdown, abgeleiteter `content`, direkte `content`-Writes
  abgelehnt, Block-ID-Erhalt, `expectedRevision`→409 `REVISION_CONFLICT` +
  `currentRevision`, Opt-in-Konvertierung (explizit und via `doc`), Validierung,
  `/api/state`-Kompatibilität, Rechte (owner schreibt, Mitglieder lesen,
  Nicht-Mitglied 404).
- `tests/mcp.test.js`: 49 Tools, `list_projects`/`list_pages`/`get_page`
  (Markdown/JSON/HTML), `create_page`/`update_page`/`append_to_page` inkl.
  OCC-Konflikt und Legacy-HTML-Append, `get_project_context`; HTTP-MCP zählt
  49 Tools.
- `tests/db.migrator.test.js`/`tests/api.version.test.js`/`tests/api.system.test.js`/
  `tests/api.projects.test.js`: Schema-Version `019`, Migrationserwartungen.
- `tests/api.search.test.js`, `tests/mcp.search.test.js` und
  `tests/db.migrator.test.js`: Suche, Filter, Snippets, Rechte/Leak-Schutz,
  MCP-Text/JSON-Ausgabe und Migration/Backfill.

## Akzeptanzkriterien

- [x] Kanonisches Block-Format + Konverter (HTML/Markdown/Plaintext) mit
      stabilen Block-IDs und Tests existieren; Altseiten bleiben unverändert
      lesbar.
- [x] `project_pages` speichert Format/Doc/Revision; API ist abwärtskompatibel
      und schützt vor stillen Parallelüberschreibungen (OCC).
- [x] MCP exponiert Projekte, Seiten und Projekt-Kontext sowie Schreib-Tools
      mit Revisionsschutz, inkl. Tests und Doku in `docs/mcp.md`.
- [x] Einheitlicher Suchindex wird transaktional gepflegt und für Bestandsdaten
      backfilled; Suche liefert Snippets und respektiert Rechte in SQL
      (Phase B).
- [x] `search_knowledge` nutzt dieselbe REST-Suche und markiert Trefferinhalte
      als nicht vertrauenswürdige Daten (Phase B).
- [ ] MCP-Resources werden umgesetzt (Phase C).
- [x] Keine Workspace-/Realtime-/Embedding-Abhängigkeit in Phase A; Felder
      und Schnittstellen sind für diese Erweiterungen vorbereitet.
- [x] Migration `017` läuft auf PGlite (PostgreSQL-17-Kompatibilität
      berücksichtigt).

## Offene Fragen

1. **Block-Editor-Zeitpunkt:** Wann migriert die UI vom HTML-`rich-editor` auf
   blockbasierte Serialisierung? (Vorschlag: eigener Spike nach Phase B;
   solange bleibt HTML Eingabe- und Rendering-Pfad.)
2. **Suche: Volltext vs. nur Titel/Snippets?** Standard: Volltext mit Relevanz-
   Ranking; soll zusätzlich `pg_trgm`-Tippfehlertoleranz aktiv sein?
3. **Such-UI sofort oder erst nach Phase B?** (Vorschlag: API/MCP zuerst.)
4. **MCP-Schreibmodus:** `expected_revision` verpflichtend (außer `force=true`)
   ist umgesetzt; soll `append_to_page` zusätzlich als bevorzugter Modus in der
   Tool-Beschreibung/MCP-Doku hervorgehoben werden?
5. **Pinned/Overview-Seite:** Soll `get_project_context` eine explizit
   gepinnte „Überblicksseite“ priorisieren (Feld `pinned`/`is_overview`)?
   (Gehört zum Struktur-/Home-Ticket.)
6. **Snippet-Sprache:** Deutsch/Englisch gemischt — eine gemeinsame
   Normalisierung oder locale-abhängig?
7. **Berechtigungen:** Wann wird der Schreibzugriff von owner auf
   owner+editor erweitert (Workspace-Policy-Ticket) und wie werden
   MCP-Tokens/Rollen dabei auditiert?

## Nicht-Ziele (dieses Ticket)

- Vollständiger Block-Editor-Umbau, Realtime-Collab/CRDT.
- Historisierung von Seiteninhalten (Ticket `docs-in-flow`; dieses Ticket
  liefert nur `revision`/OCC).
- Embeddings/pgvector/hybrides Reranking (nur Schema vorbereiten).
- Workspace-weite Suche über mehrere Tenants, Chat-Nachrichten, E-Mail,
  Dateianhänge/PDF-Extraktion.
- Deep-Link-Routing/URL-Schema, Berechtigungs-UI, Benachrichtigungen.
- Automatische KI-Wartung/Lint/Ingest-Pipelines.

## Risiken

- Legacy-HTML-Konvertierung ist verlustbehaftet; deshalb Format-Flag,
  Opt-in-Konvertierung und Warnungen statt automatischer Massenmigration.
- Zwei Darstellungen (`doc` + abgeleitetes `content`) können driften, wenn
  Schreibpfade nicht zentral durch den Service laufen → nur ein Write-Path.
- PostgreSQL/PGlite-Fulltext-Kompatibilität ist über die PGlite-Migration und
  API-Tests geprüft; beide nutzen `simple` ohne Extension.
- Die Migration sperrt Quelltabellen während des Backfills, damit Writes nicht
  zwischen Backfill und Triggerinstallation verloren gehen.
- MCP-Schreibzugriffe durch Agenten erhöhen Konflikt-/Audit-Risiken →
  `revision` + Actor-Logging + Tests von Anfang an (umgesetzt).
