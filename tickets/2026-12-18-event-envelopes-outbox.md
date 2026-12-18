# Event-Envelopes & Outbox

Status: ENTWURF (2026-12-18) — H1; erst wenn ein konkreter Consumer (Activity/Audit/SSE/Digest) existiert.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 1 („Nichts geht verloren“) und 3 („Nichts geschieht ohne dich“) über nachvollziehbare Verläufe wahr.
Teil der Vision: [docs/vision.md](../docs/vision.md) (Guardrails 5–6; Ausbau erst mit konkretem Consumer).
Abhängigkeit: [Workspace- & Policy-Grundlage](2026-12-18-workspace-policy-foundation.md).

## Reihenfolge (Vision 2026-12-18)

Zuerst nur die kleinste gemeinsame Basis: transaktionales Event-Insert bei
neuen Mutationen und ein lesbarer Activity-/SSE-Konsument. Vollständige
Outbox-Consumer (Suche, Webhooks, AI-Ingestion) folgen erst mit einem konkreten
Consumer; Historie-Repos bleiben bis dahin funktionsfähig. Kein Event-Bus-
Umbau im Voraus.

## Problem

- Historie entsteht heute in getrennten Repos (`task_history`, `project_history`);
  Activity-Feeds, Audit, Benachrichtigungen, SSE und künftige AI-Ingestion
  haben keine gemeinsame, append-only Quelle.
- SSE sendet grobe Signale (`data-changed`, per-user `broadcastAll`); Clients
  laden danach komplette Snapshots (`/api/state`). Das skaliert nicht für
  größere Workspaces, Diskussionen, Automatisierungen oder Realtime.
- Es gibt keine Outbox für zuverlässige asynchrone Consumer (Suche, Events,
  Webhooks, AI), ohne die Kernmutation zu blockieren.

## Ziel

Eine kleine, stabile Plattform-Primitive **Event + Outbox**, auf der Activity,
Notifications, Audit, SSE-Envelopes, Suche/Ingestion und AI aufsetzen können,
ohne bestehende Task-/Projekt-History oder UI zu brechen.

## Entscheidungen (Vorschlag)

1. **Append-only Events** in einer Tabelle `events`; fachliche Mutation und
   Event-Insert laufen in derselben Transaktion (transaktionale Outbox).
2. **Envelope statt Roh-Snapshot:** `id`, `type`, `object_type`, `object_id`,
   `project_id` (nullable), `workspace_id` (nullable bis Workspace-Migration),
   `actor_type` (`user`/`agent`/`system`), `actor_id`, `revision`, `payload`
   (minimaler JSONB-Diff/Referenzen), `created_at`.
3. **Consumer idempotent:** Outbox-/Consumer-Tabelle mit Cursor/Status;
   Zustellung at-least-once, Verarbeitung idempotent per Event-ID.
4. **SSE bleibt kompatibel:** neue Event-Envelopes (`event`, `objectType`,
   `objectId`, `projectId`, `revision`) zusätzlich zum bestehenden
   `data-changed`-Signal; Client kann schrittweise auf gezielte Refetches
   umgestellt werden.
5. **Kein Event-Bus-Dienst:** Postgres-Tabelle + In-Process-Worker/Poller im
   Monolithen; später skalierbar durch mehrere Worker.
6. **Retention/Purge:** Events sind Audit-/Feed-Daten; konfigurierbare
   Aufbewahrung, fachliche Historie bleibt in den bestehenden Tabellen.
7. **Keine fachliche Logik nur im Event:** Events sind Fakten, keine
   Steuerbefehle; Consumer dürfen keine Rechte umgehen.

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
CREATE TABLE IF NOT EXISTS events (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL,              -- z. B. task.created, page.updated
  object_type  TEXT NOT NULL,
  object_id    TEXT NOT NULL,
  project_id   TEXT,
  workspace_id TEXT,
  actor_type   TEXT NOT NULL DEFAULT 'user'
               CHECK (actor_type IN ('user','agent','system')),
  actor_id     TEXT,
  revision     INTEGER,
  payload      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS events_project_idx ON events (project_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS events_object_idx ON events (object_type, object_id, created_at DESC);

CREATE TABLE IF NOT EXISTS event_consumers (
  name        TEXT PRIMARY KEY,
  last_event_id TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Hinweise: IDs deterministisch/`uid`; `workspace_id` nullable bis Workspace-Ticket;
Payload klein halten (IDs, Feldnamen, keine großen Inhalte/HTML-Duplikate).

## API / Services

- Interner `events`-Service mit `emit(tx, event)` und `list({projectId, objectType,
  objectId, types, cursor, limit})`.
- `GET /api/activity?projectId=...&limit=...&cursor=...` (lesend, minimale
  Projekt-Activity; ACL-gefiltert). Bestehende History-Endpunkte bleiben.
- Optional Admin-/Debug-Sicht für letzte Events (nur Admin/System).
- SSE-Erweiterung: Event-Envelope senden, zusätzlich `data-changed`; Filterung
  nach Berechtigung serverseitig (Projektmitglieder/Agent-Scope).

## Consumer (Folgeausbaustufen)

- Activity-Feed/UI, Audit, Notification-Inbox (E-Mail/Web-Push später).
- Suche/Index-Refresh (bestehende synchrone Indexpflege kann bleiben, Events
  dienen Rebuild/Backfill/Ingestion).
- AI-Ingestion/Provenienz, Webhooks/Automationen.
- Realtime-Presence/Collaboration (eigenes H2-Ticket).

## Tests

- Migration + Upgrade auf PGlite und PostgreSQL 17 (`db.migrator.test.js`).
- Transaktional: Fehler in Fachmutation rollt Event zurück; Event ohne
  Fachmutation unmöglich.
- Envelope-Felder/Typen, Actor-Typen, Payload-Größe; Consumer-Cursor/Idempotenz.
- Activity-API: ACL-Filter (Projektmitglied vs. Nicht-Mitglied 404/keine
  Leaks), Pagination; bestehende Task-/Projekt-History-Tests bleiben grün.
- SSE-Kompatibilitätstest: alter Client reagiert weiter auf `data-changed`.

## Nicht-Ziele (dieses Ticket)

- Vollständige Umstellung aller Repos auf Events in einem Schritt.
- WebSocket-/CRDT-Realtime, Chat, Notification-Digests, AI-Pipelines.
- Event-Sourcing als alleinige Wahrheit (Fach-Tabellen bleiben Source of Truth).

## Akzeptanzkriterien

- [ ] `events` + Outbox-Consumer sind migrationsfähig und getestet.
- [ ] Neue Mutationen können Events transaktional emittieren; bestehende
      History-Repos bleiben funktionsfähig.
- [ ] SSE sendet permission-aware Envelopes, ohne bestehende Clients zu brechen.
- [ ] Activity-/Audit-Consumer können Events idempotent und paginiert lesen.
