# Projektbeschreibung: optionale Seiten-Tabs

Status: UMGESETZT (2026-12-17, Migration 015, optionale Seiten-Tabs in der Projektbeschreibung)

## Problem

Die Projektbeschreibung ist ein einzelnes Rich-Text-Feld. Für größere Projekte
(Anforderungen, Entscheidungen, Links, Protokolle) wird das unübersichtlich, und
es gibt keinen Ort für strukturierte Unterseiten. Gleichzeitig sollen bestehende
Projekte exakt so bleiben, wie sie sind: kein Zwang, keine umgeschriebene
`projects.description`, kein neuer Pflicht-State.

## Ziel

Optionale, seitliche Seiten-Tabs **innerhalb** des Beschreibungs-Cards:

- links eine vertikale Seitenleiste, rechts Titel + Rich-Text
- Seiten werden nur angelegt, wenn der Nutzer sie bewusst anlegt (`+ Seite`)
- ohne Seiten: unverändert der heutige Einzeltext-Editor
- Löschen der letzten Seite führt zurück zum Einzeltext

## Entscheidungen (abgestimmt)

1. **Kein Feature-Flag.** `pages.length === 0` ist der Aus-Zustand. Ein Flag wäre
   ein zweiter State (`flag=true/pages=[]`, `flag=false/pages>=1`), der
   auseinanderlaufen kann.
2. **`projects.description` bleibt unangetastet.** Keine Migration von Text in
   Seite 1, keine Spiegelung (sonst zwei Wahrheiten: `getState`, Editor,
   `updateProject`, Journal).
3. **Schreibrechte = owner-only**, wie beim heutigen `description`. Editor/Viewer
   lesen Seiten, bekommen aber keinen editierbaren Editor.
4. **Migration 015** legt nur die Tabelle an, kein `UPDATE projects`.

## Datenmodell (Migration 015)

```sql
CREATE TABLE project_pages (
  id         TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '',
  content    TEXT NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX project_pages_project_idx ON project_pages (project_id, position, id);
```

Sortierung `position, id` (kein Unique-Constraint, Reorder in einer Transaktion).

## Abstraktion (Wiederverwendung)

Trotz erster Ausprägung „Projektseiten" wird der Mechanismus generisch gebaut:

- `server/repositories/pages-repo.js`: Factory
  `createPagesRepo(db, { table, ownerColumn, resolveAccess, onChange, notFoundMessage })`.
  Enthält List/Create/Update/Delete/Reorder + Bulk-Liste für `getState`.
  Tabellen-/Spaltennamen sind vertrauenswürdige Konstanten aus dem Aufrufer.
- `server/routes/pages-routes.js`: Factory für die HTTP-Endpunkte, konfigurierbar
  über `ownerBase`, `pageBase`, `methods`, `notifyPrefix`.
- `public/js/components/pages-editor.js`: UI-Widget (Seitenleiste, Titel,
  Rich-Text, Autosave, Flush, Read-only), unabhängig vom Projekt-Kontext.
  Wiederverwendbar z. B. für Aufgaben-Notizen oder Tagesnotizen.

Die Projekt-Anbindung bleibt dünn: Store-Wiring + ein Callback in
`project-view.js`.

## API

- `GET    /api/projects/:id/pages` → `{ pages: [...] }`
- `POST   /api/projects/:id/pages` → 201 Seite
- `PATCH  /api/project-pages/:id` → 200 Seite
- `DELETE /api/project-pages/:id` → 200 `{ ok: true }`
- `PATCH  /api/projects/:id/pages/order` `{ ids }` → `{ pages }`

Zugriff: Mitglied lesen, Owner schreiben. Nicht-Mitglied → 404 (kein Existenz-Leak),
Mitglied ohne Schreibrecht → 403 `PROJECT_FORBIDDEN`.

`GET /api/state` liefert `projects[].pages` mit, damit Reload/SSE nicht stale wird.
`/api/projects` bleibt unverändert (keine Seitenliste im Listen-Endpunkt).

## UI

- Beschreibungs-Card-Kopf bekommt für Owner ohne Seiten einen Button
  `+ Seite` („Beschreibung in Seiten aufteilen").
- Mit Seiten: Seitenleiste mit Seitentiteln, `+ Neue Seite`, Löschen pro Seite,
  Einklappen der Leiste (`«`/`»`), `Alt+←/→` wechselt Seiten.
- Aktive Seite: Titel-Input + bestehende Rich-Text-Toolbar/Editor-Instanz
  (Editor wird nicht pro Seite neu gebaut, nur `setValue`).
- Autosave pro Seite (600 ms), Pending **pro `pageId`**, Flush vor Seitenwechsel
  und beim Schließen; Schreibvorgänge pro Seite serialisiert (kein Out-of-Order).
- Read-only für Editor/Viewer: keine Toolbar, `contenteditable=false`, keine
  Add/Delete-Aktionen.
- Eingeklappte Karte zeigt `{aktive Seite} · {n} Seiten`.
- Verlauf: Seiten-Metadaten (`id`, `title`) landen im Projekt-Snapshot; Inhalte
  nicht (kein History-Bloat).

## Nicht-Ziele (bewusst)

- Keine Seiten für Aufgaben/Tagesnotizen in diesem Schritt (nur die Abstraktion).
- Kein Reorder-UI (API vorhanden, UI später).
- Keine Kollaborations-Live-Sync-Spezialbehandlung (bestehender `broadcastAll` +
  Refetch).
- Kein Rich-Text-Sanitizing-Ausbau (bestehendes Verhalten, XSS-Thema separat).

## Tests

API (`tests/api.projects.test.js`):

1. CRUD + `position`-Reihenfolge; fremde Projekt-ID → 404.
2. Viewer GET 200, POST/PATCH/DELETE 403; Nicht-Mitglied überall 404.
3. `DELETE /api/projects/:id` löscht Seiten per CASCADE.
4. **Opt-in-Garantie:** Seiten anlegen/ändern/löschen lässt
   `projects.description` unverändert; Description-Update lässt Seiten unverändert.
5. Migration 015 frisch + Upgrade von 014; Versionstests auf 015.

E2E (`tests/ui.e2e.test.js`):

6. Ohne Seiten exakt heutiger Editor, kein Seiten-Container.
7. `+ Seite` → Seitenleiste, Autosave, Seitenwechsel flusht Pending, Reload zeigt Inhalt.
8. Viewer: Seiten lesbar, Editor nicht editierbar, keine Add/Delete-Buttons.
9. Letzte Seite löschen → zurück zum Einzeltext-Editor, Text unverändert.

Nicht getestet: Pixel/CSS, jede Toolbar-Funktion pro Seite, alle
Reorder-Permutationen, Zwei-Browser-SSE für Seiten.

## Akzeptanzkriterien

- [ ] Bestehende Projekte verhalten sich ohne Seiten identisch.
- [ ] Seiten sind pro Projekt optional und owner-verwaltet.
- [ ] `description` und Seiten überschreiben sich nie gegenseitig.
- [ ] Reload/SSE zeigen keine veralteten oder verlorenen Seiteninhalte.
- [ ] Migration läuft auf PGlite und PostgreSQL; Version = 015.
- [ ] API- und E2E-Tests decken die Punkte oben ab.
