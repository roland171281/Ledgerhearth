# Projekt-Wissenskonventionen, Templates & Verifikation

Status: ENTWURF (2026-12-18) — H1, leichtgewichtig; Owner/Review sind Angebot, keine Pflicht.
Beitrag zum Vertrauensvertrag: Dieses Ticket schützt Versprechen 2 („Alles ist auffindbar, mit Quelle“) und 3 („Nichts geschieht ohne dich“) durch leichte Pflegeangebote.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H1; leichte Pflegeangebote, Anti-Pattern „Wiki graveyard 2.0“).
Abhängigkeit: [Dokumentformat](2026-12-18-document-format-search-mcp-knowledge.md),
[Doku im Fluss](2026-12-18-docs-in-flow.md),
[Links & Backlinks](2026-12-18-typed-links-backlinks.md).

## Leichtgewicht (Vision 2026-12-18)

Owner, Review-Intervall, Verifiziert-Status und Lint sind **Angebote**, keine
Pflichtfelder und keine Schreibblockade. Das System markiert Veraltetes und
schlägt Templates/Prüfung vor; der Mensch bestätigt beiläufig beim Lesen. Keine
Freigabe-Workflows, keine erzwungene Pflege-Zeremonie. Die Abschnitte unten
beschreiben den möglichen Umfang; Pflicht-/Workflow-Elemente daraus sind
bewusst zu streichen oder optional zu halten.

## Problem

- Dokumentation veraltet still: Seiten haben keinen verantwortlichen Owner,
  kein Prüfintervall, keinen „verifiziert“-Status und keinen Einstieg für
  wiederkehrende Inhalte.
- Ohne Konventionen (Templates, Index/Log, Struktur) entsteht ein Wiki-Archiv,
  das niemand pflegt und das AI nicht zuverlässig als aktuell einstufen kann.
- Ad-hoc-Templates nur im Frontend wären nicht wiederverwendbar/versionierbar.

## Ziel

Leichte, schemakonforme Projekt-Doku: wiederverwendbare Templates, eine
sichtbare Konvention/Index-Log-Struktur, Verifikations-/Stale-Marker und
einfache Lint-Hinweise – ohne starres Datenbankschema für Inhalte.

## Entscheidungen (Vorschlag)

1. **Templates als Dokument-AST**, benannte Vorlagen mit Beschreibung; initial
   eingebaut (Leere Seite, Meeting-Protokoll, Entscheidungslog, Anforderung,
   Daily/Retro, Link-Sammlung), optional pro Projekt speicherbar
   (`project_doc_templates`: id, project_id, name, description, doc JSONB,
   created_by/at, updated_at, version).
2. **Projekt-Konvention** als normale Seite (z. B. feste Kennung/Titel
   `Konventionen`/`AGENTS`) oder kompakte `project_doc_settings` (JSONB:
   default_review_interval_days, required_sections, conventions_page_id,
   index_page_id, log_page_id). Keine freie Code-Ausführung; Konventionen sind
   Daten/Text.
3. **Index & Log:** optionale, vom System erkannte Seitenrollen (Index/Log),
   die per Template/Link gepflegt werden; Auto-Append von Ereignissen ins Log
   nur als Vorschlag/explizite Aktion, nicht ungefragt (später Agenten-Ticket).
4. **Governance-Felder pro Seite:** `doc_owner_id` (nullable User),
   `verified_at`, `verified_by`, `review_interval_days` (nullable),
   `next_review_at` (abgeleitet/gespeichert). „Verifiziert“ nur durch
   berechtigte Person (owner/editor oder benannter Doku-Owner).
5. **Stale-Erkennung:** Seite gilt als prüffällig, wenn `next_review_at`
   überschritten, verlinkte Quelle fehlt oder ein manueller Stale-Marker
   gesetzt ist. Keine automatische Inhaltsänderung.
6. **Lint (Phase 1 klein, deterministisch):** leere Seiten, fehlende Titel,
   kaputte/unaufgelöste Links, verwaiste Seiten ohne Backlinks/Nav, überfällige
   Reviews, Seiten ohne Owner bei Team-Projekten; Ergebnisse als Liste/Filter,
   keine Bewertung/Blockade.
7. **Review-Status:** Draft / In Review / Verified (leichtgewichtig), sichtbar
   als Badge; Publishing/Verifikation bleibt Human Review (Vision-Prinzip).
8. **AI später:** Agenten dürfen Lint-Vorschläge/Entwürfe liefern; Verifikation
   und Publishing bleiben menschlich (eigenes AI-Ticket).

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS doc_owner_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS verified_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS review_interval_days INTEGER;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS next_review_at TIMESTAMPTZ;
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS doc_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE project_pages ADD COLUMN IF NOT EXISTS stale_reason TEXT;

CREATE TABLE IF NOT EXISTS project_doc_templates (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  doc         JSONB NOT NULL,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

## API

- `GET/POST /api/projects/:id/doc-templates`, `PATCH/DELETE /api/doc-templates/:id`
  (Schreibrecht gemäß Policy; Built-ins als Client-Konstanten oder read-only
  System-Templates).
- `POST /api/projects/:id/pages` akzeptiert `templateId`/`doc` (aus Template).
- `PATCH /api/project-pages/:id` akzeptiert Governance-Felder (`docOwnerId`,
  `reviewIntervalDays`, `docStatus`, `verified`); `GET` liefert abgeleitetes
  `nextReviewAt`, `stale`, `staleReasons`.
- `GET /api/projects/:id/wiki-lint` (oder `/doc-lint`) liefert deterministische
  Findings; Filter nach Typ/Schwere.
- Keine ungefragten Auto-Writes/Log-Appends im API-Pfad.

## UI

- `+`-Menü mit Templates („Leere Seite“/„Meeting“/…), Template-Auswahl im
  Dialog, Seite anlegen.
- Seitenkopf/-eigenschaften: Owner, Review-Intervall, Status-Badge
  (Draft/In Review/Verified), „Verifiziert“-Aktion, „Prüfung fällig“-Hinweis.
- Leistenfilter/Badge für prüffällige Seiten; Lint-Panel im Projekt
  („Doku prüfen“), Findings verlinken per Deep Link.
- Konventionen/Index/Log als normale Seiten mit Vorlage; keine spezielle
  Render-Engine nötig.

## Tests

- Migration/Upgrade, Template-CRUD/Rechte, Seite aus Template erzeugen.
- Governance: Statuswechsel/Verifizieren mit Rechten, Intervalle/nextReview,
  Owner-Wechsel, Stale bei überfälligem Review/kaputtem Link.
- Lint: deterministische Findings, keine Findings für gesunde Seiten,
  Rechtefilter (Viewer sieht nur sichtbare Seiten).
- E2E: Template anlegen, Seite erstellen, Review fällig → Badge/Filter,
  Verifizieren setzt nextReview, Lint-Panel-Navigation; Viewer read-only.
- Keine Inhaltsänderung durch Lint/Status (Invariante).

## Nicht-Ziele

- Starre Schema-Validierung/Workflow-Engine.
- Automatische LLM-Wartung/Publishing (AI-Ticket).
- Workspace-weite Templates über Projekte hinweg (später möglich).
- Pflichtfelder/Blockade beim Schreiben.

## Akzeptanzkriterien

- [ ] Templates sind wiederverwendbar und versionierbar gespeichert.
- [ ] Seiten haben Owner, Status, Verifizierung und Review-Intervall.
- [ ] Prüffällige/kaputte Seiten werden sichtbar, ohne Schreibvorgänge zu blockieren.
- [ ] Lint ist deterministisch und berechtigungsgefiltert.
- [ ] Verifikation bleibt explizit menschlich.
