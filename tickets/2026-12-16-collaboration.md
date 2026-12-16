# Kollaboration (Projekt-Sharing & Task-Handoff)

Status: PROJEKT-SHARING PHASE 1 UMGESETZT (Migration 012, Rollen owner/editor/viewer, expliziter Task-Owner-Transfer). Task-Handoff bleibt Phase 2.


## Umsetzungsstand 2026-12-16 (Phase 1 Projekt-Sharing)

Implementiert:

- Migration `012_project_sharing`:
  - `project_members` mit `owner/editor/viewer`, mehrere Owner möglich
  - bestehende Projekt-Owner als Owner-Mitglieder backfilled
  - `tasks.owner_id` (Creator bleibt `tasks.user_id`, expliziter Owner-Transfer)
- Zentrale `project-access`-Policy.
- Sharing-API und UI (Owner kann per Username hinzufügen, Rolle ändern/entfernen).
- Shared State: Mitglieder sehen Projekte + alle Projektaufgaben; Aufgaben bleiben Eigentum des Erstellers.
- Editoren können Projektaufgaben bearbeiten, Checkbox/Priorität/Kommentare/Subtasks nutzen und den Task-Owner explizit übertragen.
- Owner-only: Projekt-Metadaten, Mitglieder, Abschließen/Archivieren/Löschen.
- Task-Comments/Subtasks für berechtigte Mitglieder.
- Viewer-Sperren serverseitig + UI.
- SSE-Empfang aktuell als All-Client-Signal (jeder Client lädt nur seinen autorisierten State); gezielter Fan-out bleibt Folgearbeit.
- Noch nicht umgesetzt: projekt-scoped Attachments, gemeinsame Worklog-Sicht, Task-Handoff, Ownership-Transfer des Projekts (stattdessen mehrere Owner).

## Problem

- myTODOs ist aktuell strikt mandantengetrennt: Jede Ressource gehört einem `user_id` (`tasks`, `projects`, `days`, `tags`, `attachments`, `task_history` usw.), alle Repo-Queries filtern auf `user_id`, `/api/state` liefert nur eigene Daten, SSE broadcastet nur an Clients des gleichen Users.
- Es gibt kein Sharing, keine gemeinsame Sicht auf Projekte/Tasks und keine Zuweisung/Handoff zwischen Nutzern.
- Die vorhandene Rollenlogik (`admin`/`member`) ist reine Administration, kein Datenzugriffsmodell.
- Gleichzeitig gibt es bereits passende fachliche Anker: Projekte (`projects`, `tasks.project_id`, Projekt-Kommentare/History), Task-Kommentare, History, Attachments, Worklogs, SSE-Live-Sync.

## Ziel

- Zusammenarbeit ermöglichen, ohne die bestehende GTD-Privatstruktur unnötig aufzubrechen.
- Kleinstes nutzbares Inkrement zuerst: klare Berechtigungen, serverseitige Durchsetzung, Live-Updates, nachvollziehbare Historie.
- Persönliche Bereiche (eigene Inbox/Listen/Diary/Tag-Registry/Account) bleiben standardmäßig privat.

## Ist-Analyse (Codebasis)

- **Daten/Isolation:** `001_init.sql` + Folge-Migrationen modellieren alles user-scoped; `store.getState()` lädt nur den eigenen Nutzer.
- **AuthZ:** `createAuthManager` liefert `{user, authType}`; Admin-Routen prüfen Rolle, aber Datenrouten prüfen nur Besitz über `userId`.
- **API/Mutationen:** Task-/Projekt-Routen mutieren und rufen `ctx.notify(reason)`; `sse-hub` hält `clientsByUser` (nur gleicher User).
- **UI:** Single-User-Annahme im Frontend-State (`data.tasks/days/tags/projects` des aktuellen Users), kein Mitglieder-/Freigabe-UI.
- **MCP:** Bearer-Token ist user-scoped (`/mcp`), Tools laufen über REST/Store mit demselben Nutzerkontext.
- **Risiko:** Kollaboration ist ein Querschnitt (Schema, AuthZ-Service, Repos, State, SSE, Routes, UI, MCP, Doku, Tests).

## Externe Muster (Web-Recherche)

Kurzrecherche zu Self-hosted/Team-Todo-Patterns (u. a. OpenTodo Sharing-Doku, Kwilio/Taskade/Plana-Berechtigungsmodelle, B2B-Collaboration-Best-Practices):

- **Kollaborationseinheit ist Projekt/Liste/Workspace**, nicht jede einzelne private Aufgabe.
- **Kleine Rollenmatrix:** Owner / Editor / Viewer (ggf. später Commenter). Rechte pro Aktion explizit (view, comment, edit, assign, share, delete/export).
- **Echtzeit:** Vorhandener Event-Sync reicht initial; wichtig ist Fan-out an alle Berechtigten und klares Refetch-Verhalten.
- **Konflikte pragmatisch:** Für MVP last-write-wins + Live-Refetch; später Optimistic Concurrency (`updated_at`/Version, `409 CONFLICT`).
- **Transparenz:** „Geteilt mit“, Actor/Anzeigename in Kommentaren/History, Audit für Share/Role-Änderungen.
- **Security:** Berechtigung zentral serverseitig, nie nur Client-Filter; least privilege.

## Optionen

### Option A — Projekt teilen (empfohlen als Hauptmodell)
- Projekt bekommt Mitglieder mit Rollen.
- Tasks im Projekt sind für Mitglieder sichtbar/bearbeitbar (je nach Rolle).
- Passt zum vorhandenen Projektmodell und zu GTD: private Listen bleiben privat, gemeinsame Arbeit liegt im Projekt.

### Option B — Einzelne Tasks teilen
- Feingranular, aber hoher Komplexitätszuwachs (jede Query/UI/SSE muss Task-ACLs kennen, Konflikte mit persönlicher Listenlogik).
- Eher Phase 2/3 oder nur als Sonderfall.

### Option C — Task senden / Handoff (vom Owner gewünscht)
- Ein normaler Task kann an einen anderen Nutzer gesendet werden.
- Empfänger sieht die Anfrage in der Inbox und kann **annehmen** oder **ablehnen**.
- Bei Annahme übernimmt der Empfänger den Task (bzw. erhält ihn in seiner Inbox).
- Bei Ablehnung geht der Task an den Sender zurück (Inbox), optional mit Ablehnungsnotiz.
- Gut für persönliche Delegation/Handoff ohne vollständiges Projekt-Sharing.

## Vorschlag Datenmodell (skizziert)

### Phase 1: Projekt-Sharing
- Neue Tabelle `project_members`:
  - `project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE`
  - `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE`
  - `role TEXT NOT NULL CHECK (role IN ('viewer','editor'))`
  - `added_by TEXT REFERENCES users(id)`
  - `created_at TEXT NOT NULL`
  - `PRIMARY KEY (project_id, user_id)`
  - Index `project_members_user_idx (user_id)`
- Owner bleibt implizit `projects.user_id` (Rolle `owner`).
- Optional später `project_invites` für Annahme-Flow/E-Mail; MVP direkt per Username für existierende aktive Nutzer.

### Phase 2: Task-Handoff
- Neue Tabelle `task_transfers` (Vorschlag):
  - `id TEXT PRIMARY KEY`
  - `task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE`
  - `from_user_id TEXT NOT NULL REFERENCES users(id)`
  - `to_user_id TEXT NOT NULL REFERENCES users(id)`
  - `status TEXT NOT NULL CHECK (status IN ('pending','accepted','rejected','cancelled'))`
  - `note TEXT NOT NULL DEFAULT ''`
  - `response_note TEXT NOT NULL DEFAULT ''`
  - `created_at TEXT NOT NULL`
  - `resolved_at TEXT`
- Invariante: maximal ein `pending` Transfer pro Task.
- **Eigentumsübergabe bei Annahme (zu entscheiden):**
  - Variante 1 (einfach, aber invasiv): `tasks.user_id` + alle task-bezogenen Rows (`subtasks`, `comments`, `task_tags`, `work_logs`, `task_history`, `attachments`-Referenzen) in einer Transaktion auf Empfänger umhängen. Tags müssen im Zielkonto gemappt/angelegt werden; History-Actor bleibt als Text erhalten.
  - Variante 2 (sicherer): Task als neue Aufgabe im Zielkonto kopieren, Original beim Sender als „übergeben“ markieren/verlinken; bei Ablehnung kein Rücktransfer nötig. Entspricht aber weniger dem gewünschten „kommt zurück“.
  - Variante 3 (empfohlen für MVP-Handoff): Während `pending` bleibt Eigentum beim Sender, Task ist für Empfänger read-only sichtbar; bei Annahme erfolgt atomarer Ownership-Transfer (Variante 1) in einer Transaktion; bei Ablehnung bleibt Task beim Sender und landet wieder in dessen Inbox.

## Berechtigungsmatrix (Vorschlag)

| Aktion | Owner | Editor | Viewer | Nicht-Mitglied |
|---|---:|---:|---:|---:|
| Projekt/Tasks lesen | ja | ja | ja | nein |
| Kommentare lesen | ja | ja | ja | nein |
| Task/Subtask/Worklog/Kommentar bearbeiten | ja | ja | nein | nein |
| Task im Projekt anlegen/verschieben | ja | ja | nein | nein |
| Projekt-Metadaten bearbeiten | ja | eingeschränkt (Name/Farbe nein, Beschreibung optional) | nein | nein |
| Mitglieder/Rollen verwalten | ja | nein | nein | nein |
| Projekt löschen/archivieren/abschließen | ja | nein | nein | nein |

Immer privat (auch bei Kollaboration): Passwort/Session/Tokens, Diary/Day-Extras, Admin-UI, persönliche Nicht-Projekt-Tasks (außer expliziter Handoff).

## API-/Backend-Skizze

- Zentrale AuthZ-Helfer (`canReadProject`, `canEditProject`, `canManageProjectMembers`, `canReadTask`, `canEditTask`) im Store/Service-Layer; Routen nutzen nur diese.
- Projekt-Routen:
  - `GET /api/projects` inkl. eigener + geteilter Projekte mit `role`/`owner`.
  - `GET/POST /api/projects/:id/members`
  - `PATCH/DELETE /api/projects/:id/members/:userId`
- Task-Routen/Repos: Besitzprüfung auf „owner oder Projektmitglied mit passender Rolle“ erweitern.
- `/api/state`: eigene Daten + geteilte Projekte + Tasks dieser Projekte; keine fremden privaten Tasks/Diary-Einträge.
- SSE: `notifyChange` muss Empfänger auflösen (`broadcastToUsers`). Bei projektgebundenem Task: Owner + Mitglieder; bei privatem Task nur Owner.
- Attachments: Download/Einbettung nur erlauben, wenn der Nutzer den referenzierenden Task/Projekt lesen darf.
- History/Kommentare: Actor-Anzeigename serverseitig mitgeben; `user_id` nicht unnötig exponieren.
- Task-Handoff (Phase 2):
  - `POST /api/tasks/:id/send` `{ toUsername, note? }`
  - `GET /api/inbox/transfers` (pending für aktuellen Nutzer)
  - `POST /api/transfers/:id/accept`
  - `POST /api/transfers/:id/reject` `{ note? }`
  - `POST /api/transfers/:id/cancel` (Sender)

## UI-Skizze

- Projektkopf: Badge „Geteilt“, Mitgliederliste/Initialen, Rolle.
- Projektfenster: Bereich „Teilen“ (Username suchen, Rolle wählen, entfernen).
- Task-Detail: bei geteiltem Projekt Hinweis „Gemeinsames Projekt“ + Read-only Zustand für Viewer.
- Kommentare/History: Anzeigename/„du“, Zeitstempel.
- Inbox: neuer Block „Anfragen“ für eingehende Task-Handoffs mit Aktionen **Annehmen** / **Ablehnen**.
- Task-Aktion (normaler Task): „An jemanden senden…“ (Dialog: Nutzername, optionale Notiz).
- Nach Ablehnung: Task erscheint wieder in der Inbox des Senders, mit sichtbarer Ablehnungsnotiz.

## Phasenplan

### Phase 0 — Entscheidungen (vor Umsetzung)
- Kollaborationseinheit final: Projekt-Sharing ja/nein als Primärmodell.
- Rollen-MVP: `owner/editor/viewer`.
- Task-Handoff Semantik: echter Ownership-Transfer vs. Kopie.
- Umgang mit Tags/Worklogs in geteilten Kontexten.

### Phase 1 — MVP Projekt-Sharing
- Migration `project_members`.
- Zentrale AuthZ + Repo-Anpassungen + State/SSE-Fan-out.
- Projekt teilen per Username (existierende aktive Nutzer).
- UI für Teilen/Anzeigen/Bearbeiten nach Rolle.
- Doku + Tests.

### Phase 2 — Task-Handoff (Owner-Wunsch)
- „Task an jemanden senden“ für normale Tasks.
- Inbox-Block für eingehende Anfragen.
- Annehmen/Ablehnen inkl. Rückfall in Sender-Inbox bei Ablehnung.
- Optional: Notiz beim Senden/Ablehnen, Audit-Eintrag, SSE-Event für beide Nutzer.

### Phase 3 — Ausbau
- Einladung mit Annahme-Link/Status.
- `assigned_to` für Projekt-Tasks.
- @Mentions/Benachrichtigungen.
- Optimistic Concurrency / Konfliktanzeige.
- Presence nur falls wirklich nötig.

## Risiken / offene Fragen

- **Tenant-Isolation neu definieren:** größtes Risiko; ohne zentrale AuthZ drohen Datenlecks.
- **SSE-Empfängerauflösung:** bisher 1 User -> neu N User; muss effizient und korrekt sein.
- **Attachments:** Ownership vs. Leserecht sauber trennen (kein fremder Direktzugriff, aber gültige Projekt-Assets laden).
- **Tags:** global pro User; Shared-Tasks dürfen fremde Tag-Registry nicht stillschweigend mutieren.
- **Worklogs:** pro User und Task gespeichert; in Shared-Tasks muss klar sein, ob Summen personenbezogen oder gemeinsam sind.
- **Task-Handoff Transfer:** Ownership-Wechsel berührt viele Tabellen/FKs; muss atomar, auditierbar und rückabwickelbar sein.
- **Gelöschte/deaktivierte Nutzer:** Mitgliedschaften/Transfers brauchen definiertes Verhalten.
- **MCP/Desktop:** beide Clients müssen neue 403/Transfer-States korrekt darstellen.

## Abnahmekriterien (für spätere Umsetzung)

- [ ] Migrationen laufen auf PGlite und PostgreSQL; bestehende Installationen bleiben kompatibel.
- [ ] Ohne Shares verhält sich die App identisch zum Ist-Zustand.
- [ ] Projekt-Sharing: Owner kann Mitglied per Username hinzufügen/entfernen/Rolle ändern.
- [ ] Zugriff nur gemäß Rolle; direkte API-Aufrufe ohne Recht liefern 403/404 wie vorgesehen.
- [ ] `/api/state` enthält geteilte Projekte/Tasks nur für berechtigte Nutzer; keine privaten Fremddaten.
- [ ] SSE verteilt relevante Änderungen an Owner+Mitglieder, nicht an Unbeteiligte.
- [ ] Kommentare/History zeigen nachvollziehbaren Actor/Anzeigenamen.
- [ ] Task-Handoff: Sender kann normalen Task an existierenden Nutzer senden.
- [ ] Empfänger sieht pending Anfrage in Inbox und kann annehmen oder ablehnen.
- [ ] Bei Annahme wechselt der Task korrekt/atomar in den Besitz/Inbox-Kontext des Empfängers.
- [ ] Bei Ablehnung geht der Task an den Sender zurück (Inbox) und der Transferstatus ist nachvollziehbar.
- [ ] Tests: Unit/Repo (AuthZ-Matrix), API, Migration, E2E (2 Sessions), SSE, MCP-Smoketest.

## Empfehlung (Schluss)

1. **Primärmodell:** Kollaboration über **geteilte Projekte** (Option A) einführen, nicht über globale Freigabe aller privaten Listen.
2. **MVP klein schneiden:** Rollen `owner/editor/viewer`, Mitgliederverwaltung per Username (nur aktive existierende Nutzer), zentrale serverseitige AuthZ, SSE-Fan-out auf berechtigte Nutzer.
3. **Persönliches privat lassen:** Diary, persönliche Inbox/Listenlogik, Account/Admin, persönliche Tag-Registry bleiben standardmäßig privat; nur explizit geteilte Projektinhalte sind gemeinsam.
4. **Owner-Wunsch explizit einplanen (Task-Handoff):** Bei normalen Tasks die Möglichkeit ergänzen, einen Task an jemanden zu senden. Der Empfänger sieht ihn als Anfrage in der Inbox und kann ihn **annehmen** oder **ablehnen**. Bei Annahme übernimmt er den Task; bei **Ablehnung kommt er wieder zurück** zum Sender (Inbox), idealerweise mit optionaler Ablehnungsnotiz und nachvollziehbarem Transferstatus.
5. **Technische Leitplanke:** erst AuthZ + Datenmodell + Tests sauber, dann UI/MCP ausbauen; keine Client-only-Sicherheit, keine Big-Bang-Umstellung.
