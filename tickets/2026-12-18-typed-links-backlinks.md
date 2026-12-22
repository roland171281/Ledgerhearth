# Typisierte Links & Backlinks

Status: UMGESETZT (2026-12-22) — Phase 1 mit internen Links, Backlinks und Overlay-Stack in Migration 018; 210 Tests grün, zusätzlich 10/10 gegen PostgreSQL 17.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist auffindbar, mit Quelle“) durch nachvollziehbare Beziehungen und Herkunft wahr.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H1 leichte Verknüpfungen; Guardrail 2, 4, 8).
Abhängigkeit: [Workspace- & Policy-Grundlage](2026-12-18-workspace-policy-foundation.md),
[Event-Envelopes & Outbox](2026-12-18-event-envelopes-outbox.md) (optional für Cleanup/Activity),
[Kanonisches Dokumentformat](2026-12-18-document-format-search-mcp-knowledge.md) (für Block-Anker).

## Verbindliche Vorbereitung: Phase 1 „Interne Links im Rich-Text“ (2026-12-22)

Die folgende Phase-1-Festlegung ist für die nächste Umsetzung verbindlich. Sie
präzisiert und beschränkt die weiter unten beschriebene Gesamtvision. Bei
Abweichungen gilt für Phase 1 dieser Abschnitt.

### Bestandsaufnahme im Code

- Neuester Migrationsstand ist **017**. `project_pages` besitzt bereits
  `content_format`, `content_doc` und `revision`; Aufgaben-Notizen und die
  Projektbeschreibung sind weiterhin HTML.
- Das kanonische Dokumentformat kennt bereits strukturierte Inline-Links
  `url`, `page` und `asset`. Seitenlinks werden als `#page-<id>` in HTML und
  Markdown abgebildet. Es gibt aber noch keinen Editor-Picker, keine
  Klick-Navigation, keine Aufgaben-/Projekt-Linkart und keine Backlinks.
- `server/services/project-access.js` ist die vorhandene zentrale Quelle für
  Aufgaben-/Projektrollen. Persönliche Aufgaben, geteilte Projektaufgaben,
  Owner/Editor/Viewer müssen daher nicht mit einem zweiten Rechtesystem
  nachgebildet werden.

### Umfang von Phase 1

**Quellfelder für neue interne Links:**

| Quelltyp | Feld |
| --- | --- |
| `task` | Notiz der Hauptaufgabe (`tasks.note`) |
| `project` | Einzelbeschreibung (`projects.description`) |
| `project_page` | Inhalt einer Projektseite (`content` bzw. `content_doc`) |

**Linkziele:** sichtbare `task`, `project_page` und `project`.

- Der vorhandene Link-Dialog erhält eine Auswahl **„Interner Link“ /
  „Externe URL“**. Interne Ziele werden gruppiert nach Aufgabe, Projektseite
  und Projekt durchsucht; nur für den angemeldeten Benutzer lesbare Ziele
  erscheinen.
- Bei markiertem Text bleibt die Markierung als Linktext erhalten. Ohne
  Markierung wird der aktuelle Titel des Ziels eingefügt. Bestehende interne
  Links können über denselben Dialog geändert oder entfernt werden; beim
  Entfernen bleibt der Text erhalten.
- Ein Klick öffnet das passende Overlay: Aufgabe → Aufgaben-Overlay,
  Projekt → Projekt-Overlay, Projektseite → Projekt-Overlay mit aktiver Seite.
  Viewer dürfen vorhandene Links öffnen, aber keine erzeugen oder ändern.
  Das genaue Stack- und Zurück-Verhalten ist im nächsten Abschnitt verbindlich
  festgelegt.
- Aufgaben-Overlay sowie Projekt-/Seitenansicht erhalten ein einklappbares
  **Backlink-Panel** mit Quelltyp, Titel und kurzem Kontext. Ein Klick darauf
  öffnet die Quelle. Backlinks, Kommentare und Verlauf stehen nebeneinander in
  einer gemeinsamen horizontalen Leiste unterhalb des Inhalts; standardmäßig
  ist alles eingeklappt und höchstens ein Bereich gleichzeitig geöffnet. Der
  Backlink-Bereich erscheint nur bei vorhandenen Rückverweisen. Forward-Links
  bleiben die sichtbaren Inline-Links im Text.
- Unteraufgaben-Notizen, Tagesnotizen und Kommentare bekommen in Phase 1
  keine interne Link-Bearbeitung. Externe HTTP(S)-/Mailto-Links und
  Attachment-Links bleiben unverändert und erzeugen keine Backlinks.

### Verbindliches Klick-, Stack- und Zurück-Verhalten

Interne Links ersetzen das aktuelle Overlay **nicht**. Sie öffnen eine neue
Overlay-Ebene über dem Ursprung:

1. **Push statt Replace:** Vor dem Öffnen wird der Ursprung als Stack-Eintrag
   gemerkt. Das Ziel erscheint als oberste, aktive Ebene über dem weiterhin
   vorhandenen Ursprung. Das gilt für Aufgabe → Aufgabe, Projekt → Aufgabe,
   Seite → Aufgabe und alle anderen erlaubten Kombinationen ebenfalls. Auch
   eine Kette `A → B → C` und ein zyklischer Sprung `A → B → A` bilden
   nachvollziehbare Stack-Einträge.
2. **Nur die oberste Ebene ist aktiv:** Der Ursprung bleibt sichtbar, ist aber
   gedimmt und für Maus, Tastatur und globale Shortcuts inaktiv (`inert` bzw.
   gleichwertig). Fokus und `aria-modal` gehören ausschließlich zur obersten
   Ebene. Die Body-Scroll-Sperre bleibt bestehen, bis der gesamte Stack leer
   ist.
3. **Esc / Schließen = genau eine Ebene zurück:** Esc oder der Schließen-Button
   der obersten durch einen Link geöffneten Ebene entfernt nur diese Ebene.
   Darunter liegt wieder der unveränderte Ursprung und wird aktiv. Bei
   `A → B → C` führt das Schließen von C zu B, danach zu A. Niemals werden
   durch einen einzigen Esc-Druck gleichzeitig Ziel und Ursprung geschlossen.
   Ein Klick auf den Backdrop der obersten Ebene verhält sich wie ihr
   Schließen-Button; darunterliegende Backdrops sind nicht klickbar.
4. **Bestehende Esc-Hierarchie bleibt innerhalb der obersten Ebene:** Offene
   Dialoge, Popover, Link-Picker oder das Mermaid-Zoom-Modal schließen zuerst
   nur sich selbst. Die vorhandene Unteraufgaben-Logik (Esc verlässt zuerst
   eine geöffnete Unteraufgabe) bleibt ebenfalls erhalten. Erst wenn die
   oberste Overlay-Ebene selbst dran ist, führt Esc zum Ursprung zurück. Der
   Schließen-Button schließt dagegen immer die ganze oberste Overlay-Ebene.
5. **Ursprung bleibt erhalten:** Vor dem Push werden ausstehende Saves des
   Ursprungs geflusht; Save-Fehler werden sichtbar gemeldet und nicht still
   verworfen. Der Ursprung wird nicht destruktiv neu aufgebaut. Bei der
   Rückkehr bleiben aktive Projektseite, geöffnete Unteraufgabe,
   Scrollpositionen, Eingaben/Drafts und – soweit der DOM-Knoten noch existiert
   – Caret/Textselektion erhalten. Der Fokus landet bevorzugt wieder auf dem
   auslösenden Link, sonst auf einer logischen Überschrift des Ursprungs.
6. **Fehlende Ziele und ungültige Stack-Einträge:** Ist das Ziel gelöscht oder
   nicht mehr sichtbar, wird kein neuer Stack-Eintrag erzeugt; der Ursprung
   bleibt offen und zeigt einen neutralen „nicht verfügbar“-Hinweis ohne
   Existenz-Leak. Ist ein darunterliegender Ursprung zwischenzeitlich
   gelöscht worden, wird beim Zurückgehen der nächste noch gültige Eintrag
   aktiviert, sonst die normale Basisansicht.
7. **Technische Voraussetzung:** Die heutigen Singleton-States
   (`__ctx.overlay`/`overlayDom`, `projectOverlay.openId`/`dom`) und festen
   DOM-IDs dürfen nicht einfach für mehrere sichtbare Instanzen dupliziert
   werden. Phase 1 erhält deshalb eine zentrale Overlay-Stack-Steuerung mit
   eigenen Instanz-Kontexten, eindeutigen Overlay-Root-IDs und root-lokalen
   Selektoren, Z-index-/Fokusverwaltung und einer Esc-Routine, die zuerst den
   obersten Stack-Eintrag bedient. Die
   bestehenden normalen Öffnen-/Schließen-Pfade ohne Link-Navigation bleiben
   kompatibel.

Browser-Zurück/Forward, Reload und teilbare URLs sind weiterhin **nicht**
Bestandteil dieser Stack-Navigation; sie bleiben beim separaten Routing-Ticket.

### Datenhoheit und Formate

**Der Rich-Text bzw. das kanonische Dokument ist die einzige schreibende
Wahrheit. Die `links`-Tabelle ist ein abgeleiteter Index für Abfragen und
Backlinks, kein zweites redaktionelles Link-Modell.**

Die vorhandenen Link-Marks werden erweitert, nicht ersetzt:

```json
{ "type": "link", "kind": "url", "href": "https://example.com" }
{ "type": "link", "kind": "page", "pageId": "pg_..." }
{ "type": "link", "kind": "task", "taskId": "..." }
{ "type": "link", "kind": "project", "projectId": "..." }
{ "type": "link", "kind": "asset", "attachmentId": "...", "src": "..." }
```

- HTML verwendet `#page-<id>` (Bestand), `#task-<id>` und `#project-<id>`;
  passende `data-page-id`-, `data-task-id`- und `data-project-id`-Attribute
  dienen der Editor-Darstellung. Markdown nutzt dieselben Fragmente.
- Schema, HTML-Parser/-Renderer und Markdown-Parser/-Renderer werden
  gemeinsam erweitert. IDs werden serverseitig validiert; ungültige interne
  Marks werden sicher zu Text degradiert. `javascript:`, `data:` und andere
  unsichere URLs bleiben unzulässig.
- Data-Attribute allein erzeugen niemals einen vertrauenswürdigen Link.
  Maßgeblich ist der validierte kanonische Mark. Beim Paste werden interne
  Attribute nur zusammen mit einem passenden, sicheren Fragment übernommen.
- HTML-, Markdown- und MCP-Lesen/Schreiben müssen dieselben internen Links
  roundtrip-fähig erhalten. Bestehende `url`-, `page`- und `asset`-Links
  dürfen nicht verändert oder verloren gehen.

### Abgeleiteter Index: Migration 018

Phase 1 braucht keine unaufgelösten Wikilinks, freien Metadaten oder
Block-Anker. Mehrere Vorkommen desselben Ziels in einer Quelle werden zu
einer Indexzeile zusammengeführt:

```sql
CREATE TABLE IF NOT EXISTS links (
  id         TEXT PRIMARY KEY,
  from_type  TEXT NOT NULL CHECK (from_type IN ('task', 'project', 'project_page')),
  from_id    TEXT NOT NULL,
  to_type    TEXT NOT NULL CHECK (to_type IN ('task', 'project', 'project_page')),
  to_id      TEXT NOT NULL,
  relation   TEXT NOT NULL DEFAULT 'references' CHECK (relation = 'references'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (from_type, from_id, to_type, to_id, relation)
);
CREATE INDEX IF NOT EXISTS links_from_idx ON links (from_type, from_id, relation);
CREATE INDEX IF NOT EXISTS links_to_idx ON links (to_type, to_id, relation);
```

- Polymorphe Ziele haben bewusst keine direkten Foreign Keys. Cleanup erfolgt
  transaktional über den Link-Service.
- Die Extraktion verwendet ausschließlich die vorhandenen Document-Services;
  es gibt keinen zweiten HTML-Parser. Für Block-Seiten wird `content_doc`
  gelesen, für Legacy-HTML `htmlToDoc`.
- Create/Update/Restore/Delete von Aufgabe, Projektbeschreibung und
  Projektseite synchronisieren die betroffenen Indexzeilen **in derselben
  Transaktion** wie die Fachdaten. Das gilt auch für MCP-Schreibzugriffe,
  weil diese dieselben Repositories verwenden.
- Migration 018 legt nur Tabelle und Indizes an. Ein separater idempotenter
  Backfill über denselben Extraktor übernimmt bestehende Inhalte und
  insbesondere vorhandene `#page-…`-Links. Wiederholte Backfills erzeugen
  keine Duplikate; SQL darf kein HTML parsen.

### Berechtigungen und Fehlerfälle

- Das Schreibrecht erbt der Link vom Quellfeld: Aufgaben wie bisher
  Owner/Editor, Projektbeschreibung und Projektseiten wie bisher Owner.
  Zusätzlich muss der Actor das **neu hinzukommende Ziel lesen dürfen**.
  Ein nicht sichtbares oder nicht vorhandenes neues Ziel wird wie ein
  nicht gefundener Fachdatensatz behandelt; es gibt keinen Existenz-Leak.
- Forward-/Backlink-Abfragen und die Zielsuche filtern **Quelle und Ziel**
  über die vorhandene Policy. Nicht sichtbare Ziele liefern keine Titel,
  IDs, Snippets oder Zähler.
- Wird ein bestehendes Ziel später unsichtbar, bleibt der vom Nutzer
  geschriebene Text erhalten, aber Link-Metadaten und Backlinks werden nicht
  offengelegt. Das blockiert keine unabhängigen späteren Textänderungen.
  Bei wiederhergestelltem Leserecht kann der Link wieder erscheinen.
- Das Löschen von Quelle oder Ziel entfernt die zugehörigen Indexzeilen in
  derselben Transaktion. Restore baut die Zeilen aus dem wiederhergestellten
  Inhalt wieder auf. Ein reparierender, idempotenter Resync pro Quelle ist
  Teil des Services, nicht ein zusätzlicher Eventual-Consistency-Mechanismus.

### API für Phase 1

- `GET /api/link-targets?q=&types=task,project_page,project&limit=20`
  → ACL-gefilterte Ziele für den Picker.
- `GET /api/links?fromType=&fromId=` → sichtbare Forward-Links.
- `GET /api/links/backlinks?toType=&toId=` → sichtbare Backlinks inklusive
  Quelltitel und kurzem Kontext.
- **Kein generisches `POST /api/links` und `DELETE /api/links/:id` in Phase
  1.** Erzeugen, Ändern und Entfernen läuft ausschließlich über das
  jeweilige Quellfeld und dessen bestehender Save-API. So gibt es keinen
  zweiten Schreibpfad, der mit dem Dokumentinhalt auseinanderlaufen kann.
- Änderungen nutzen den vorhandenen SSE-Refetch. Der Client besitzt keinen
  eigenständigen autoritativen Link-Cache.

### Umsetzungsschritte

1. **Format:** Link-Marks, HTML/Markdown-Konverter und Paste-Sanitizer für
   `task`/`project` ergänzen; vorhandene `page`-/`url`-/`asset`-Pfade
   regressionstesten.
2. **Server:** Migration 018, Link-Extraktor, Repository/Service für
   Resync/Backfill/Cleanup und Einbindung in alle vorhandenen Schreibpfade.
3. **API:** Zielsuche sowie Forward-/Backlink-Endpunkte mit zentralen
   ACL-Filtern und SSE-Invalidierung.
4. **Editor:** Link-Kontext (`sourceType`, `sourceId`, `projectId`) an
   `buildEditor` durchreichen; Picker, Bearbeiten/Entfernen und interne
   Link-Klicks in `fn-links.js` bzw. einem eigenen Link-Picker-Modul.
5. **Overlay-Stack:** Zentrale Push/Pop-Steuerung für Aufgaben- und
   Projekt-Overlays inklusive Instanz-Kontexten, eindeutiger DOM-IDs,
   Fokus/Inert/Z-index, Save-Flush und der oben festgelegten Esc-Hierarchie.
6. **Backlinks:** Panels in Aufgaben- und Projekt-Overlay, CSS und
   deutsche/englische Texte; Read-only-Verhalten explizit testen.
7. **Doku:** ADR 0001 um die neuen Link-Marks ergänzen; dieses Ticket erst
   nach abgenommenen Tests auf `UMGESETZT` setzen.

### Tests und Akzeptanz Phase 1

- [x] Format-Unit-Tests: task/page/project/url/asset Roundtrips über
      HTML, Markdown und kanonisches JSON; ungültige IDs und unsichere URLs
      werden sicher behandelt.
- [x] Migration frisch und Upgrade 017 → 018 auf PGlite und PostgreSQL;
      Backfill ist idempotent und duplikatfrei.
- [x] API-Tests: Owner/Editor/Viewer, persönliche und geteilte Aufgaben;
      Zielsuche sowie Forward-/Backlinks leaken keine fremden Objekte.
- [x] Neues nicht lesbares Ziel wird abgelehnt; ein durch Rechteentzug
      unsichtbar gewordenes Bestandsziel blockiert keine anderen Edits.
- [x] Löschen und Restore von Quelle/Ziel halten Fachinhalt und Index
      transaktional konsistent.
- [x] E2E: internen Link zu Aufgabe, Seite und Projekt erzeugen, ändern,
      entfernen, anklicken, nach Reload wiederfinden; Backlink öffnet die
      Quelle; Viewer können öffnen, aber nicht bearbeiten.
- [x] E2E Overlay-Stack: `A → B → C` öffnet sichtbare Ebenen übereinander;
      Esc, Schließen-Button und Backdrop entfernen jeweils nur die oberste
      Ebene. Ursprung, aktive Seite/Unteraufgabe, Scrollposition und Drafts
      bleiben erhalten; Pending Saves gehen nicht verloren. Gleichartige Links
      und `A → B → A` funktionieren; offene Dialoge/Popover haben bei Esc
      Vorrang und darunterliegende Overlays schließen nie versehentlich mit.
- [x] Bestehende Editor-, Dokument-, Projekt-, Aufgaben- und MCP-Suites
      bleiben grün.

### Bewusst nicht in Phase 1

- `[[Wikilinks]]`, unaufgelöste/Dangling-Links und automatische Link-
  Extraktion aus beliebigem Text.
- Block-Anker, weitere Relationstypen und manuell verwaltete Objekt-zu-
  Objekt-Beziehungen außerhalb des Rich-Textes.
- Interne Links in Unteraufgaben, Tagesnotizen oder Kommentaren.
- Graph-Visualisierung, externe Git-Referenzen und echte Deep Links /
  Router-Umbau (weiterhin eigene Tickets).
- Neue MCP-Werkzeuge zum direkten Manipulieren der abgeleiteten Link-Tabelle.

## Reihenfolge (Vision 2026-12-18)

Zuerst manuelle Verknüpfungen und Backlinks im Projektkontext (Seite ↔ Seite,
Aufgabe ↔ Seite, Entscheidung ↔ Quelle) inklusive sicherer ACL-Filter. Graph,
automatische Link-Extraktion und breite Relationstypen folgen später, wenn die
einfache Nutzung belegt ist.

## Problem

- Verknüpfungen zwischen Aufgaben, Dokumenten, Entscheidungen, Projekten und
  externen Referenzen existieren heute nur als Freitext/HTML-Links.
- Es gibt keine zentrale `Link`-Primitive mit stabilen Typen, Backlinks und
  Berechtigungsprüfung; `[[Wikilinks]]`, Backlink-Panels, Graph und
  „decision → PR“ sind ohne Datenmodell nicht möglich.
- Ad-hoc-Linktabellen pro Feature würden ACL- und Delete-Semantik duplizieren.

## Ziel

Generische, typisierte gerichtete Verknüpfung zwischen Plattform-Objekten
(`Object`-Primitive) mit Backlink-Abfragen, sicheren ACL-Filtern und stabilen
Block-Ankern für Dokumente.

## Langfristige Entscheidungen (Vorschlag)

Die folgenden Punkte beschreiben die Gesamtvision über Phase 1 hinaus. Für
die aktuelle Umsetzung gilt die oben stehende Phase-1-Festlegung.

1. **Polymorphe `links`-Tabelle** mit `from_type/from_id`, `to_type/to_id`,
   `relation`, `meta`. Typen sind validierte Whitelist (z. B. `project`,
   `page`, `task`, `decision`, `external_ref`, `message`), keine freien Strings
   aus Nutzereingaben ohne Mapping.
2. **Relationen Whitelist:** initial `references`, `mentions`, `derived_from`,
   `decided_by`, `implements`, `source_of`; Erweiterung per Code-Mapping.
3. **Richtung:** Forward- und Backlink-Abfrage über Indizes; Relation kann
   symmetrisch interpretiert werden (z. B. `references`), Tabelle bleibt
   gerichtet.
4. **Block-Anker:** optional `to_block_id` (stabile Block-ID aus dem
   Dokumentformat) und `from_block_id`; ohne gültigen Anker degradiert der Link
   auf Objektebene statt zu brechen.
5. **Permission-aware:** Link-Erstellung und -Auflösung prüft Leserecht auf
   Quelle und Ziel über die zentrale Policy; nicht sichtbare Ziele werden in
   Backlinks nicht offengelegt (keine Existenz-Leaks).
6. **Dangling Links erlaubt** (z. B. `[[Seitentitel]]` auf noch nicht
   existierende Seite) nur für `page`/`doc`-Wikilinks; Auflösung über
   Projekt-Scope. Andere Relationen validieren Ziel-Existenz.
7. **Cleanup:** Löschen eines Objekts entfernt/neutralisiert Links; primär über
   gleiche Transaktion/Service, zusätzlich Event-Consumer als Reparatur.
8. **Wikilinks sind UI-Konvention**, kein eigenes Datenmodell: `[[Titel]]` wird
   zu einem `references`-Link aufgelöst (oder als Entwurf markiert).

## Langfristiges Datenmodell (Vorschlag)

```sql
CREATE TABLE IF NOT EXISTS links (
  id            TEXT PRIMARY KEY,
  from_type     TEXT NOT NULL,
  from_id       TEXT NOT NULL,
  from_block_id TEXT,
  to_type       TEXT NOT NULL,
  to_id         TEXT,
  to_block_id   TEXT,
  to_title      TEXT,                 -- für unaufgelöste Wikilinks
  relation      TEXT NOT NULL,
  project_id    TEXT,                 -- Scope-Hinweis für ACL/Suche
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  meta          JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS links_from_idx ON links (from_type, from_id, relation);
CREATE INDEX IF NOT EXISTS links_to_idx ON links (to_type, to_id, relation);
CREATE INDEX IF NOT EXISTS links_project_idx ON links (project_id);
CREATE UNIQUE INDEX IF NOT EXISTS links_unique_ref
  ON links (from_type, from_id, COALESCE(from_block_id,''), relation,
            to_type, COALESCE(to_id,''), COALESCE(to_title,''), COALESCE(to_block_id,''));
```

## Langfristige API / Services

- `linkService.create/listForward/listBacklinks/delete`, ACL-geprüft.
- `GET /api/links?fromType=&fromId=` und
  `GET /api/links/backlinks?toType=&toId=&projectId=`.
- `POST /api/links` / `DELETE /api/links/:id`; Batch-Ersetzen von Block-Links
  bei Dokument-Save (`PATCH /api/project-pages/:id` kann Link-Diff mitpflegen).
- MCP: Links über `get_project_context`/`list_backlinks` (Folgeausbau).

## UI (Folgeausbau)

- Backlink-Panel unter Dokumenten („Was verlinkt hierher?“).
- `[[`-Picker im Block-Editor: Seite suchen, neue Seite anlegen, unaufgelöste
  Links markieren.
- Link-/Erwähnungs-Badges in Aufgaben/Dokumenten; Klick über Routing-Ticket.

## Tests

- CRUD, Relation-/Typ-Validierung, Duplikate, Symmetrie-Darstellung.
- ACL: Fremde/private Ziele werden weder in Forward- noch Backlinks geleakt;
  Erstellen ohne Ziel-Leserecht → 403/404 je Policy.
- Dangling Wikilink, Auflösung nach Seitenerstellung, Titeländerung.
- Löschen von Quelle/Ziel räumt Links auf; Event-Consumer-Reparatur.
- Block-Anker: ungültige Block-ID degradiert sicher.
- Migration + Upgrade (PGlite/PostgreSQL), Index-Nutzung stichprobenartig.

## Nicht-Ziele (dieses Ticket)

- Graph-Visualisierung (eigenes H2-Ticket).
- Volltextsuche/Embeddings.
- Automatische Link-Extraktion aus HTML/Markdown ohne Dokument-Service.
- Featurespezifische Linktabellen.

## Langfristige Akzeptanzkriterien

- [ ] Links sind typisiert, ACL-geprüft und bidirektional abfragbar.
- [ ] Backlinks leaken keine nicht sichtbaren Objekte.
- [ ] Dokument-Block-Anker und unaufgelöste Wikilinks sind vorgesehen.
- [ ] Lösch-/Cleanup-Pfade sind getestet.
