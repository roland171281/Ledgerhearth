# Workspace- & Policy-Grundlage (Mandanten, Rollen, kollaborative Rechte)

Status: ENTWURF (2026-12-18) — noch nicht entschieden/umgesetzt.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 3 („Nichts geschieht ohne dich“) über zentrale Rechte und Datengrenzen wahr.
Teil der Vision: [docs/vision.md](../docs/vision.md) (Guardrails 1–2, 10).

## Schlankfassung (Vision 2026-12-18)

Ziel ist die kleinste verlässliche Grundlage: eine zentrale Policy für
Projekt-/Ressourcenrechte, `owner`/`editor`/`viewer` (plus optional
`commenter`), Editoren schreiben Projektseiten, Workspace-Tabelle/-Scope auf
neuen Tabellen vorbereiten, Bestandsprojekte backfillen. Team-/Workspace-UI,
Gruppen, Guests und Rollen-Feinschliff folgen in H2; sie blockieren Capture,
Suche und Doku im Fluss nicht. Die folgenden Abschnitte beschreiben den
Zielumfang, nicht alles davon ist H0.

## Problem

- Fast alle Daten sind `user_id`-scoped (`tasks`, `comments`, `days`,
  `attachments`, Projektseiten über Projektzugriff). Einziger geteilter
  Container ist ein Projekt (`project_members` mit owner/editor/viewer).
- Für einen Team-/Projektplace braucht es Workspaces (Mandant/Team) als
  Scope-Grenze: Projekte, Doku, später Channels und Automatisierungen gehören
  einem Workspace, nicht einem persönlichen User.
- Berechtigungen sind heute verstreut: `project-access.js` plus
  `resolveAccess`-Closures in `store.js` (z. B. `createPagesRepo`). Rollen
  sind projektbezogen, es gibt keine Workspace-Rollen, keine Gruppen und keine
  Actor-Typen für KI-Agenten.
- Projektseiten sind laut Ticket 015 **owner-only write**. Für eine
  Team-Doku müssen Editoren schreiben dürfen (Vorschlag unten), sonst ist jede
  Seite ein Single-Writer-Objekt.
- Würde man jetzt Features (Docs, Comments, Chat, AI) auf `user_id`-Scoping
  bauen, wird die spätere Workspace-Migration teuer.

## Ziel

Fundament-Ticket: **sichtbare UX ändert sich in Phase 1 kaum**, aber Daten-
und Rechtebasis werden zukunftsfähig. Persönliche GTD-Nutzung bleibt exakt
wie heute.

- Workspace als Mandanten-/Teamgrenze (`workspaces`,
  `workspace_members`), automatisch ein persönlicher Workspace pro User.
- Projekte gehören zu genau einem Workspace; Bestandsprojekte werden
  backfilled.
- Ein zentraler Policy-Service (`server/services/policy.js`) ist die einzige
  Quelle für Rechtechecks (lesen/schreiben/verwalten/kommentieren) und ersetzt
  Ad-hoc-Closures; `project-access.js` bleibt als dünner Wrapper.
- Kollaborative Doku-Rechte: owner + editor dürfen Projektseiten schreiben,
  viewer liest.
- KI-Akteure sind im Policy-Modell vorgesehen (`actor.type`), ohne jetzt
  Agenten-Identitäten oder Token-Scopes auszubauen.

## Entscheidungen (Vorschlag, mit Owner zu bestätigen)

1. **Workspace = Tenant-Grenze.** Neue Tabellen mit Scope tragen `workspace_id`.
   Bestehende personenbezogene Tabellen (`tasks`, `days`, `tags`, private
   `attachments`) bleiben in Phase 1 user-scoped; der persönliche Workspace
   ist ihre logische Heimat, ohne dass jede Query umgeschrieben wird.
2. **Persönliche GTD-Daten bleiben privat.** Nur Projekte (und künftige
   Projektinhalte wie Dokumente, Diskussionen) werden geteilt. Workspace-
   Mitgliedschaft allein gewährt **keinen** Lesezugriff auf fremde
   Projektinhalte.
3. **Rollenmodell:** Workspace `admin` / `member` / `guest`; Projekt
   `owner` / `editor` / `commenter` / `viewer`. Phase 1 nutzt die bestehenden
   Projektrollen `owner`/`editor`/`viewer`; `commenter` (lesen + kommentieren,
   keine Inhaltsbearbeitung) ist eine additive CHECK-Erweiterung, die in
   Phase 1 optional mitgenommen oder als Phase 2 nachgezogen wird.
4. **Projektseiten-Rechte ändern:** owner und editor schreiben, viewer liest.
   Das ersetzt die owner-only-Entscheidung aus Ticket 015. Wer Projektmitglied
   ist, sieht die Seiten weiterhin; Nicht-Mitglieder bekommen 404.
5. **Policy zentralisieren:** Rechtechecks laufen über den Policy-Service und
   werden serverseitig (API, MCP, Store) durchgesetzt. Bestehende Methoden in
   `project-access.js` delegieren an die Policy, damit Routen/Tests nicht
   flächig angepasst werden müssen.
6. **Workspace-Admins haben keinen impliziten Lesezugriff auf Projektinhalte.**
   Sie verwalten Workspace-Mitglieder/Projekte, Projektinhalte bleiben an
   Projektrollen gebunden (Privacy by Default). Offene Frage unten.
7. **Backfill von Shared Projects:** Bestandsprojekte landen im persönlichen
   Workspace des Erstellers (`projects.user_id`). Das ist eine bewusst
   dokumentierte Übergangseinschränkung, bis Team-Workspaces im UI anlegbar
   sind.
8. **Actor-Typen von Anfang an:** Policy-Signaturen akzeptieren
   `{ userId, type: 'user' | 'agent' | 'system', via }`. Physisch bleiben
   Agenten in Phase 1 normale Bearer-Token-Nutzer; Scopes/AI-Identitäten folgen
   später.
9. **Kein Event-/Outbox-Umbau in diesem Ticket.** SSE und `/api/state` bleiben
   zunächst unverändert; Event-Envelopes sind ein Folge-Ticket.

## Datenmodell (Vorschlag: Migration 017)

Forward-only, muss auf PGlite und PostgreSQL 17 laufen (bestehender Stil,
deterministische Backfill-IDs ohne Extension-Abhängigkeit).

```sql
CREATE TABLE IF NOT EXISTS workspaces (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  slug       TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'team' CHECK (kind IN ('personal','team')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspaces_slug_lower_uidx
  ON workspaces (LOWER(slug));

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('admin','member','guest')),
  added_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS workspace_members_user_idx
  ON workspace_members (user_id);

-- Backfill: ein persönlicher Workspace pro User.
-- id = 'ws_' || user.id, slug = 'p-' || lower(user.id) (deterministisch,
-- kollisionsfrei, kein Extension/Sequence nötig). Name = display_name oder
-- username; UI-Bezeichnung kann später umbenannt werden.
INSERT INTO workspaces (id, name, slug, kind, created_by, created_at, updated_at)
SELECT 'ws_' || u.id,
       COALESCE(NULLIF(u.display_name, ''), u.username),
       'p-' || LOWER(u.id),
       'personal',
       u.id,
       COALESCE(u.created_at::timestamptz, NOW()),
       NOW()
FROM users u
WHERE u.deleted_at IS NULL
   OR EXISTS (SELECT 1 FROM projects p WHERE p.user_id = u.id)
ON CONFLICT (id) DO NOTHING;

INSERT INTO workspace_members (workspace_id, user_id, role, added_by, created_at)
SELECT 'ws_' || u.id, u.id, 'admin', u.id, NOW()
FROM users u
WHERE u.deleted_at IS NULL
   OR EXISTS (SELECT 1 FROM projects p WHERE p.user_id = u.id)
ON CONFLICT (workspace_id, user_id) DO NOTHING;

ALTER TABLE projects ADD COLUMN IF NOT EXISTS workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE;

UPDATE projects p
SET workspace_id = 'ws_' || p.user_id
WHERE p.workspace_id IS NULL
  AND EXISTS (SELECT 1 FROM workspaces w WHERE w.id = 'ws_' || p.user_id);

ALTER TABLE projects ALTER COLUMN workspace_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS projects_workspace_idx ON projects (workspace_id);
```

Hinweise:
- Soft-deleted User: Der Backfill legt auch für soft-deleted User einen
  Workspace an, wenn sie Projekte besitzen (siehe `EXISTS`-Bedingung), damit
  `projects.workspace_id` immer gesetzt werden kann.
- `projects.user_id` bleibt als Creator-Feld erhalten (Kompatibilität, wie
  heute).
- Neue Projekte: `createProject` ermittelt `workspace_id` (Default:
  persönlicher Workspace des Erstellers; optional `workspaceId`, wenn
  Mitgliedschaft + Rolle es erlauben).
- Bestehende Queries auf Projekte bleiben funktional; Workspace-Guards kommen
  dort dazu, wo Workspaces später sichtbar werden (Listen/Filter).
- PGlite/Postgres: keine neuen Extensions nötig.

## Policy-Service

Vorschlag `server/services/policy.js`:

```js
// Aktionen (Auszug)
// workspace.read, workspace.manageMembers, workspace.createProject
// project.read, project.edit, project.manage, project.manageMembers
// project.task.read/create/edit, project.comment.create
// project.page.read, project.page.write, project.page.delete
//
// can(q, actor, action, resource) -> boolean
// require(q, actor, action, resource) -> throws HttpError (403/404-Politik)
```

Rollenauflösung:
- Workspace-Rolle aus `workspace_members`.
- Projekt-Rolle aus `project_members`; Projekt-Owner-Mitgliedschaften sind die
  Quelle (wie heute; `projects.user_id` nur Creator-Metadatum).
- Regelmatrix (Vorschlag):
  - `project.page.write`: owner, editor (ersetzt owner-only).
  - `project.page.read`: owner, editor, commenter, viewer.
  - `project.edit` (Metadaten/Status): owner.
  - `project.manageMembers`: owner.
  - `project.task.create/edit`: owner, editor; Task-Owner-Regeln aus
    `project-access` bleiben unverändert.
  - `project.comment.create`: owner, editor, viewer; mit `commenter`-Rolle
    später auch commenter.
- `project-access.js` wird zum Wrapper:
  `roleFor`, `canReadProject`, `canEditProjectTasks`, `canManageProject`,
  `canReadTask`, `canEditTask`, `canDeleteTask`, `canTransferTask` delegieren
  an `policy` (gleiches Verhalten nach außen, außer Seiten-Schreibrecht).
- Fehlersemantik beibehalten: Nicht-Mitglied → 404 (kein Existenz-Leak),
  Mitglied ohne Recht → 403.

## API & Store

- Phase 1 minimal:
  - `GET /api/workspaces` → eigene Mitgliedschaften (id, name, slug, kind,
    role). Rein lesend, keine UI-Pflicht.
  - `projects[]` in `/api/state`, `GET /api/projects`, `GET /api/projects/:id`
    erhalten additiv `workspaceId` (alte Clients ignorieren das Feld).
  - `POST /api/projects` akzeptiert optional `workspaceId`; ohne Angabe
    persönlicher Workspace des Erstellers. Nur Mitglieder mit erlaubter Rolle
    (Vorschlag: `admin`/`member`, nicht `guest`) dürfen dort Projekte anlegen.
  - `GET /api/project-pages*` und `PATCH /api/project-pages/:id`: Schreibrecht
    über Policy (owner + editor).
- Kein Workspace-Switcher, keine Einladungen, keine neuen Projekt-Sichtbarkeits-
  modi in Phase 1.
- MCP: unverändert; Token-Actor wird als `{ userId, type: 'user', via: 'token' }`
  aufgelöst. Tool-Freigaben/Scopes sind Folgearbeit.

## Tests

- Migration 017: frisch + Upgrade von 016; Backfill legt für jeden User
  (inkl. soft-deleted mit Projekten) genau einen persönlichen Workspace +
  Admin-Mitgliedschaft an; jedes Projekt hat danach `workspace_id` NOT NULL;
  Migration ist auf PGlite und PostgreSQL 17 lauffähig; `tests/db.migrator.test.js`
  und Versionserwartung auf 017 aktualisiert.
- Policy-Unit-Tests: Rollenmatrix (workspace/project × Aktionen), 404-vs-403,
  Actor-Typen, `commenter` falls enthalten.
- API-Regression: bestehende Projekt-/Sharing-/Pages-Tests bleiben grün;
  neuer Test: Editor darf Projektseite anlegen/ändern/löschen, Viewer nicht
  (403), Nicht-Mitglied 404.
- Cross-Workspace-/Cross-User-Isolation: Projekt in Workspace A ist für fremde
  Nutzer unsichtbar; `GET /api/workspaces` liefert nur eigene Mitgliedschaften.
- `createProject` setzt korrekte `workspace_id` (Default + explizit mit
  Berechtigung, 403 ohne).
- Keine UI-E2E-Pflicht in Phase 1 (UI unverändert), außer static/i18n falls
  Texte nötig.

## Akzeptanzkriterien

- [ ] Migration 017 läuft auf PGlite + PostgreSQL, Upgrade von 016 geprüft.
- [ ] Jeder aktive User hat einen persönlichen Workspace mit Admin-Rolle;
      jedes Projekt gehört zu einem Workspace.
- [ ] Ein zentraler Policy-Service ist die einzige Rechtequelle; bestehende
      `project-access`-Aufrufe delegieren.
- [ ] Projektseiten: owner + editor schreiben, viewer/commenter lesen,
      Nicht-Mitglied 404, Schreibfehler 403.
- [ ] Persönliche GTD-Daten bleiben wie heute privat und funktionieren
      unverändert.
- [ ] API liefert `workspaceId` additiv; alte Clients funktionieren.
- [ ] Tests decken Migration, Rollenmatrix, Seitenrechte und Isolation ab.

## Offene Fragen

1. **Projekt-Sichtbarkeit im Workspace:** Sollen Projekte standardmäßig nur
   für Mitglieder sichtbar bleiben (Vorschlag), oder später workspace-weit
   lesbar sein? (Modell für `visibility` jetzt vorsehen oder erst später?)
2. **Wer darf in Team-Workspaces Projekte anlegen?** Alle `member` oder nur
   `admin`? (Vorschlag: alle member, Admins verwalten.)
3. **Impliziter Admin-Zugriff:** Kein Lesezugriff für Workspace-Admins
   (Vorschlag) oder Admin darf alles lesen? Betrifft Support/Compliance.
4. **`commenter`-Rolle:** Schon in 017 aufnehmen oder erst mit Kommentar-
   Threads?
5. **Slug sichtbar machen:** Jetzt menschliche Slugs/URLs planen oder interne
   deterministische Slugs belassen, bis Web-Routing existiert?
6. **Persönliche Daten langfristig:** Bleiben private Tasks/Days für immer
   user-scoped (Vorschlag), oder sollen sie später in Workspace-Kontexte
   wandern (z. B. geteilte Tagesnotizen)?

## Nicht-Ziele (dieses Ticket)

- Workspace-Umschalter/Verwaltung-UI, Einladungen, Rollen-UI.
- Team-Workspace-Anlage (nur persönliche Workspaces backfilled; Team-Workspaces
  folgen mit UI).
- Gruppen/Teams, Gast-Links, SSO/OIDC, Billing.
- Event-Envelopes/Outbox, feingranulares SSE, ChatGPT-artige Chat-Features.
- KI-Agenten-Identitäten/Token-Scopes (nur Policy-Signatur vorbereitet).
- Suche, Dokumentformat, MCP-Knowledge-Tools (eigenes Ticket).

## Phasen

1. **Fundament (dieses Ticket):** Migration 017, Workspaces/Backfill,
   Policy-Service + Wrapper, Seiten-Schreibrecht für Editoren, minimale
   Workspace-Read-API, Tests.
2. **Team-Workspaces:** Anlage/Verwaltung, Mitglieder einladen, Rollen-UI,
   Workspace-Sichtbarkeit/Projektlisten, Audit.
3. **Ausbau:** Gruppen/Guests, Workspace-weite Suche, Actor-Scopes für
   Agenten/Tokens, Event-/Outbox-Schicht.

## Risiken

- Backfill-Sonderfälle (soft-deleted User, Shared Projects mit mehreren Ownern)
  müssen explizit getestet werden.
- Doppelte Rollenwahrheit während der Umstellung: Policy muss die Quelle sein,
  `project-access` nur delegieren.
- Bestehende Tests/Erwartungen (z. B. owner-only Pages aus Ticket 015) müssen
  bewusst angepasst und dokumentiert werden.
- `/api/state` bleibt vorerst groß; Workspace-Migration darf nicht als Anlass
  verstanden werden, jetzt Realtime/State umzubauen.
