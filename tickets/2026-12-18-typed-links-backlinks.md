# Typisierte Links & Backlinks

Status: ENTWURF (2026-12-18) — H1, nach Capture/Suche/Doku; zuerst einfache manuelle Links/Backlinks, kein Graph.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist auffindbar, mit Quelle“) durch nachvollziehbare Beziehungen und Herkunft wahr.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H1 leichte Verknüpfungen; Guardrail 2, 4, 8).
Abhängigkeit: [Workspace- & Policy-Grundlage](2026-12-18-workspace-policy-foundation.md),
[Event-Envelopes & Outbox](2026-12-18-event-envelopes-outbox.md) (optional für Cleanup/Activity),
[Kanonisches Dokumentformat](2026-12-18-document-format-search-mcp-knowledge.md) (für Block-Anker).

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

## Entscheidungen (Vorschlag)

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

## Datenmodell (Vorschlag)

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

## API / Services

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

## Akzeptanzkriterien

- [ ] Links sind typisiert, ACL-geprüft und bidirektional abfragbar.
- [ ] Backlinks leaken keine nicht sichtbaren Objekte.
- [ ] Dokument-Block-Anker und unaufgelöste Wikilinks sind vorgesehen.
- [ ] Lösch-/Cleanup-Pfade sind getestet.
