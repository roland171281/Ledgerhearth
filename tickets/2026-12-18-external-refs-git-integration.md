# Externe Referenzen & Git-Integration

Status: ENTWURF (2026-12-18) — Phase 1 (H1): manuelle Links/Referenzen; Webhooks/Ingestion folgen H2.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist auffindbar, mit Quelle“) für externe Referenzen wahr – zuerst manuell, Webhooks später.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H1 manuelle Referenzen; H2 Webhooks/Ingestion; Build-vs-buy).
Abhängigkeit: [Typisierte Links & Backlinks](2026-12-18-typed-links-backlinks.md),
[Event-Envelopes & Outbox](2026-12-18-event-envelopes-outbox.md),
Policy-Ticket.

## Scope-Anpassung (Vision 2026-12-18)

Phase 1 (H1) umfasst **manuelle externe Referenzen**: URL/Provider erkennen,
Ref anlegen, Projektzuordnung, typisierte Links/Backlinks und Anzeige im
Projektkontext. Webhook-Endpunkte, automatische Ingestion, Signatur-/Secret-
Handling und Provider-Sync sind H2 und werden erst umgesetzt, wenn der manuelle
Nutzen belegt ist. Die Abschnitte unten beschreiben den vollen Zielumfang;
Webhook-Teile sind entsprechend als H2 zu lesen.

## Problem

- Projektkontext umfasst heute Tasks, Notizen/Seiten und Kommentare, aber keine
  Commits, PRs/MRs, Issues oder Repo-Referenzen; Entscheidungen lassen sich
  nicht mit Code/Änderungen verbinden.
- Externe Links sind nur Freitext in HTML/Notizen, ohne Status, Backlinks oder
  Aktualität.
- Ein eigenes Code-Hosting nachzubauen widerspricht der Vision („integrate,
  don't rebuild“).

## Ziel

Externe Objekte (Git-Refs, PR/MR, Commit, Issue; später Meetings/Chat) als
leichte Referenzen mit Metadaten und typisierten Links an Projekte, Dokumente,
Entscheidungen und Tasks – manuell per URL und automatisch per Webhook.

## Entscheidungen (Vorschlag)

1. **`external_refs`-Tabelle** (Provider `github`/`gitlab`/`forgejo`/`manual`,
   `kind` `repo|pull_request|commit|issue|...`, `external_id`, `url`, `title`,
   `state`, `metadata` JSONB, `project_id`, `fetched_at`, `created_at`).
   Eindeutigkeit `(project_id, provider, kind, external_id)`; URL-Parsing als
   Fallback.
2. **Kein Code-Browser/Clone:** nur Metadaten und Deeplinks; Webhooks liefern
   Ereignisse/Status, optionale API-Abfrage nur für ausgewählte Refs.
3. **Webhook-Endpunkte pro Provider** (Signatur-/Secret-Prüfung, Replay-Schutz,
   Größenlimits), Zuordnung zum Projekt über konfigurierte Repo-URL/Ref oder
   explizite Projekt-Verknüpfung; unbekannte Repos → Quarantäne/Log, kein
   Auto-Create ohne Berechtigung.
4. **Ingestion über Outbox/Events:** Webhook verifiziert, normalisiert und
   schreibt Ref-Update + Event; Consumer/Feed/UI aktualisieren per Refetch.
5. **Typisierte Links:** `decision → PR`, `task → commit`, `doc → issue` über
   Link-Service; Backlinks erscheinen in Seite/Task/Projekt.
6. **Sichtbarkeit:** Externe Inhalte/Metadaten eines Projekts nur für
   Projektmitglieder; keine globale Suche über fremde/private Repos. Öffentli-
   ches Webhook-Geheimnis nie im Client-State.
7. **Manuelle Referenzen:** URL einfügen erkennt Provider/Typ und legt Ref an;
   ohne Token nur öffentliche/URL-Metadaten.
8. **Kein Sync von Issues → Tasks** in Phase 1 (nur Verlinkung/Kontext);
   Import/Automationen später.

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
CREATE TABLE IF NOT EXISTS external_refs (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider    TEXT NOT NULL,
  kind        TEXT NOT NULL,
  external_id TEXT NOT NULL,
  url         TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  state       TEXT NOT NULL DEFAULT '',
  metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at  TIMESTAMPTZ,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS external_refs_unique
  ON external_refs (project_id, provider, kind, external_id);

CREATE TABLE IF NOT EXISTS project_git_links (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider      TEXT NOT NULL,
  repo_url      TEXT NOT NULL,
  webhook_secret_ref TEXT,             -- Referenz/Name, Secret nicht in DB-Klartext
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Hinweise: Secrets über bestehende App-Konfiguration/Secret-Store, nicht in
`/api/state`; Webhook-Signaturprüfung provider-spezifisch.

## API

- `POST /api/projects/:id/external-refs` (URL/Provider, manuell)
- `GET /api/projects/:id/external-refs`, `PATCH/DELETE /api/external-refs/:id`
- `GET /api/external-refs/:id/backlinks` (Link-Service)
- `POST /api/webhooks/git/:provider/:projectId?` (raw body, Signaturprüfung;
  außerhalb Session-Auth, Rate-Limit/Secret)
- Projekt-Kontext/MCP `get_project_context` kann letzte Refs/PRs kompakt
  einbinden (Limit).

## UI

- Projektbereich „Referenzen/Code“: kompakte Ref-Liste (PR/MR/Commit/Issue,
  Status-Badge, Provider-Icon, letzte Aktualisierung), Link öffnet extern.
- In Dokumenten/Tasks: Ref-Chips/Backlinks; manuelles Einfügen per URL.
- Einstellungen (owner): Git-Repo verknüpfen/Webhook-URL kopieren; Secret nur
  einmal anzeigen/konfigurieren.
- Leerer Zustand unauffällig; keine Pflicht für Projekte ohne Git.

## Tests

- URL-Parser Provider/Typ/ID, Dedup/Upsert, manuelles Create/Delete.
- Webhook: gültige Signatur → Ref/Event, ungültige Signatur → 401/403,
  Replay/Duplikate idempotent, unbekanntes Repo → kein Auto-Anlegen.
- ACL: Refs nur für Projektmitglieder/MCP mit Recht; Secrets nie in State/API/
  Logs; Link-Backlinks respektieren Sichtbarkeit.
- Events/Outbox einmal pro Änderung; Projekt-Kontext-Limit.
- E2E: Ref hinzufügen/löschen, Anzeige im Projekt/Backlink, Webhook-Doku-/
  Settings-Sichtbarkeit (ohne echte externe Calls via Fixture).

## Nicht-Ziele

- Vollständiger Git-Browser, Code-Suche, Clone/Pull, CI/CD-Engine.
- Automatische Task-Erstellung aus Issues (später).
- OAuth-App-Installationen/Billing; nur Webhook/Token-light in Phase 1.
- Chat-/Meeting-Provider hier.

## Akzeptanzkriterien

- [ ] Externe Git-/URL-Referenzen lassen sich projektbezogen anlegen/anzeigen.
- [ ] Webhooks sind signaturgeprüft, idempotent und erzeugen Events.
- [ ] Refs sind mit Dokumenten/Entscheidungen/Tasks verlinkbar und backlinkbar.
- [ ] Keine Secrets/Private-Repo-Metadaten gelangen an Unberechtigte.
