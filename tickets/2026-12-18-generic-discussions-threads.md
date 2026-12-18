# Generische Diskussionen & Threads

Status: ENTWURF (2026-12-18) — H1, nach Capture/Suche/Doku; kein Kommentar-System vor dem Kern.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 1 („Nichts geht verloren“) für Diskussionen wahr und stützt Versprechen 3 über Rechte und Review.
Teil der Vision: [docs/vision.md](../docs/vision.md) (Guardrail 4, H1 Discussions, H2 Channels).
Abhängigkeit: [Workspace- & Policy-Grundlage](2026-12-18-workspace-policy-foundation.md),
[Event-Envelopes & Outbox](2026-12-18-event-envelopes-outbox.md),
[Typisierte Links & Backlinks](2026-12-18-typed-links-backlinks.md) (Mentions).

## Reihenfolge (Vision 2026-12-18)

Erst nach Capture, Suche und Doku im Fluss. Phase 1 ist leichtgewichtig:
Threads/Kommentare an Projektseiten/Blöcken und Projekten, plus Kompatibilität
zu bestehenden Task-/Projekt-Kommentaren. Keine neue Kommentar-Suite vor dem
Kernversprechen.

## Problem

- Diskussionen existieren in Silos: `comments` (Task), `project_comments`,
  Projekt-Journal, später Seiten-/Block-Kommentare. Jede neue Objektart würde
  eine weitere Kommentar-API/Tabelle duplizieren.
- Mentions, Reaktionen, Read-Cursors, Threads/Resolved und Berechtigungen
  fehlen; `@`-Benachrichtigungen sind ohne Event-/Notification-Grundlage nicht
  nachvollziehbar.
- Vision verlangt generische Threads/Messages mit `target_type/target_id` und
  späteren Channels als weiterem Container.

## Ziel

Ein generisches Diskussionsmodell für Objekte (Dokument/Seite, Block, Task,
Projekt, externe Referenz) mit Threads, Nachrichten, Mentions, Reaktionen,
Read-Cursors und Policy-basierten Rechten – bestehende Task-/Projekt-Kommentar-
APIs bleiben kompatibel.

## Entscheidungen (Vorschlag)

1. **Threads + Messages generisch:** `discussion_threads` (`target_type`,
   `target_id`, optional `project_id`, `block_id`, `title`, `resolved_at`,
   `created_by/at`, `updated_at`) und `discussion_messages` (`thread_id`,
   `author_type/id`, `body` als Plaintext/Markdown, `created_at`, `edited_at`,
   `deleted_at`, optional `meta`).
2. **Rich-Content-Grenze:** initial Markdown/Plaintext mit sicherem Rendering;
   kanonische Dokument-/Block-Referenzen für Zitate; keine beliebigen HTML-
   Fragmente. Später optional AST-Bodies.
3. **Blockgenaue Kommentare:** `target_type='project_page'` + `block_id` nutzt
   stabile Block-IDs aus dem Dokumentformat; gelöschter Block degradiert zu
   Seiten-Kommentar mit Hinweis.
4. **Mentions & Reaktionen:** `discussion_mentions` (message_id, user_id) und
   `discussion_reactions` (message_id, user_id, emoji) von Anfang an im Schema;
   Mentions nur für sichtbare Nutzer/Projektmitglieder auflösen, keine User-
   Enumeration über ACL-Grenzen.
5. **Read-Cursors:** `discussion_read_cursors` (user_id, thread_id, last_read_at/
   message_id); ungelesene Zähler pro Zielobjekt.
6. **Bestehende Kommentare migrieren/adaptieren:** Phase 1 neues Modell für
   Dokumente/Projekte; Task-/Projekt-Kommentar-Endpunkte werden auf den
   generischen Service umgestellt oder kompatibel weitergelesen. Keine zweite
   dauerhafte API-Familie; Migrationspfad/Backfill dokumentieren und testen.
7. **Threading:** Threads können mehrere Nachrichten enthalten (flache Threads);
   nested Replies optional später. Resolve/Reopen pro Thread.
8. **Rechte über Policy:** Lesen = Zielobjekt lesbar; Schreiben = Kommentarrecht
   (Rolle `commenter`/`editor`/`owner`, persönliche Tasks eigene); Löschen/
   Editieren eigener Nachrichten oder Admin gemäß Policy. `commenter`-Rolle
   stammt aus Workspace-Ticket.
9. **Events:** Nachricht erstellt/editiert/gelöscht und Mention erzeugen
   Events/Outbox für Activity/Notifications; keine Zustellung an Unberechtigte.
10. **Chat ist ein anderer Container**, kein Ersatz für Threads; Channels
    können später dieselben Message-Primitiven nutzen.

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
CREATE TABLE IF NOT EXISTS discussion_threads (
  id          TEXT PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  block_id    TEXT,
  project_id  TEXT,
  title       TEXT NOT NULL DEFAULT '',
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS discussion_threads_target_idx
  ON discussion_threads (target_type, target_id, created_at);

CREATE TABLE IF NOT EXISTS discussion_messages (
  id          TEXT PRIMARY KEY,
  thread_id   TEXT NOT NULL REFERENCES discussion_threads(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL DEFAULT 'user' CHECK (author_type IN ('user','agent','system')),
  author_id   TEXT,
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edited_at   TIMESTAMPTZ,
  deleted_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS discussion_messages_thread_idx
  ON discussion_messages (thread_id, created_at, id);

CREATE TABLE IF NOT EXISTS discussion_mentions (
  message_id TEXT NOT NULL REFERENCES discussion_messages(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, user_id)
);
CREATE TABLE IF NOT EXISTS discussion_reactions (
  message_id TEXT NOT NULL REFERENCES discussion_messages(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id, emoji)
);
CREATE TABLE IF NOT EXISTS discussion_read_cursors (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_id    TEXT NOT NULL REFERENCES discussion_threads(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, thread_id)
);
```

## API

- `GET /api/threads?targetType=&targetId=&projectId=&includeResolved=`
- `POST /api/threads` `{ targetType, targetId, blockId?, body, title? }`
- `GET /api/threads/:id/messages?limit=&cursor=`
- `POST /api/threads/:id/messages` `{ body }`
- `PATCH/DELETE /api/threads/:id/messages/:messageId`
- `POST /api/threads/:id/resolve|reopen`; `POST /api/threads/:id/read`
- Reaktionen: `PUT/DELETE /api/messages/:id/reactions/:emoji`.
- Bestehende `/api/tasks/:id/comments` und Projekt-Kommentar-Routen bleiben in
  Phase 1 kompatibel (Adapter/Backfill), danach eine Service-Schicht.
- MCP (später): `list_threads`/`add_comment` über generischen Service.

## UI

- Generisches Thread-Panel für Dokumente/Blöcke („Kommentare“), bestehende
  Task-/Projekt-Kommentar-UI bleibt; Darstellung mit Avatar/Name, Zeit,
  Edit-Markierung, Resolve, Reaktionen, Mention-Vorschlägen (nur sichtbare
  Mitglieder).
- Ungelesen-Badge/Zähler; Block-Kommentare über Anker im Editor markieren.
- Viewer/Kommenter können je nach Policy kommentieren, aber nicht editieren.

## Tests

- CRUD/Thread-Lifecycle, Pagination, Soft-Delete, Edit-Rechte, Resolve.
- Policy: Fremde/private Ziele 404/403, Mentions nur sichtbare User, Reaktionen
  und Read-Cursor nur mit Lesezugriff; kein Leak über Zähler/Suche.
- Migration/Backfill bestehender Task-/Projekt-Kommentare; alte APIs liefern
  weiter korrekt; neue Threads erscheinen nicht in falschen Zielen.
- Block-Anker: ungültiger/gelöschter Block degradiert sauber.
- Events einmal pro Mutation, Mentions erzeugen nur berechtigte Empfänger.
- E2E: Dokument-Kommentar erstellen/mention/reagieren/auflösen; Viewer-Rechte;
  ungelesen; Task-Kommentar-Regression.

## Nicht-Ziele

- Channels/Chat-UI, Presence, Echtzeit-Tippen (H2).
- Rich-HTML/Dateianhänge in Kommentaren (Datei-Referenzen später).
- Push/E-Mail-Notifications (Event-Consumer-Folgearbeit).
- Nested-Reply-Bäume in Phase 1.

## Akzeptanzkriterien

- [ ] Threads funktionieren generisch für mehrere Zieltypen inkl. Block-Anker.
- [ ] Mentions, Reaktionen und Read-Cursors sind schema-/API-seitig vorhanden.
- [ ] Rechte werden zentral policy-basiert durchgesetzt, keine Leaks.
- [ ] Bestehende Kommentar-APIs bleiben kompatibel bzw. migrieren ohne Verlust.
