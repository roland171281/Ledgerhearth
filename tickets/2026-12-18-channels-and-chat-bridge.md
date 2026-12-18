# Channels & Chat-Bridge

Status: GEPARKT (2026-12-18) — H2; erst wenn Capture, Suche, Doku und Team-Kontext im Alltag genutzt werden.
Beitrag zum Vertrauensvertrag: Dieses Ticket würde später Versprechen 1 („Nichts geht verloren“) auf Chat-Quellen ausweiten – bewusst H2.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H2; zurückgestellt; Build-vs-buy Chat).
Abhängigkeit: [Workspace- & Policy](2026-12-18-workspace-policy-foundation.md),
[Generische Diskussionen](2026-12-18-generic-discussions-threads.md),
[Event-Envelopes & Outbox](2026-12-18-event-envelopes-outbox.md),
[Externe Referenzen](2026-12-18-external-refs-git-integration.md) (Provider-Muster).

## Problem

- Projektkommunikation läuft in Slack/Teams/Matrix; myTODOs sieht sie nicht,
  obwohl Entscheidungen/Begründungen dort entstehen.
- Ein eigenes Chat-System von Null zu bauen ist teuer und widerspricht
  „integrate, don't rebuild“; dennoch braucht die Vision später Channels, die
  dieselben Message-Primitiven nutzen.

## Ziel

Zuerst eine **Chat-Bridge** (Ingest aus Slack/Teams/Matrix in Projektkontext),
später optionale native Channels/Threads auf denselben Diskussions-Primitiven –
mit Berechtigungen, Quellenbindung und Schutz vor Prompt-Injection.

## Entscheidungen (Vorschlag)

1. **Bridge vor eigenem Chat:** Provider-Adapter normalisieren Nachrichten/
   Threads zu externen Referenzen + Diskussions-/Message-Primitiven; kein
   vollständiger Slack-Ersatz in Phase 1.
2. **Scope:** Nur explizit verknüpfte Channel/Threads→Projekt; Nachrichten
   werden als Rohquelle gespeichert/indexiert (Retention/Löschung gemäß
   Provider/Policy), inkl. Permalink, Autor, Zeit, Thread-ID.
3. **Berechtigungen:** Sichtbarkeit folgt Projektmitgliedschaft/Workspace;
   Bridge-Import ersetzt keine Provider-ACL pauschal – Zuordnung muss bewusst
   durch Admin/Projektowner erfolgen, Secrets serverseitig.
4. **Events/Outbox:** eingehende Nachrichten erzeugen normalisierte Events/
   Quellen für Activity/Suche/AI (als untrusted data); keine Auto-Task-
   Erstellung ohne Review (AI-Ticket).
5. **Native Channels später:** Workspace-/Projekt-Channels nutzen
   `discussion_threads/messages` mit Container `channel_id`, Mentions/Read-
   Cursors; Realtime über Presence-/CRDT-Transport, kein neues Nachrichtenformat.
6. **Kein E2E-Verschlüsselungs-/Voice-/Video-Scope;** keine Bots mit Vollmachten
   ohne Scopes/Approval.
7. **Datenschutz:** PII/Secrets in Nachrichten nicht ungefragt an AI senden;
   Retention/Lösch-Sync mit Provider soweit API es erlaubt, sonst dokumentieren.

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
CREATE TABLE IF NOT EXISTS chat_bridges (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT,
  project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider     TEXT NOT NULL,             -- slack|teams|matrix|...
  external_id  TEXT NOT NULL,             -- channel/thread/room id
  display_name TEXT NOT NULL DEFAULT '',
  config       JSONB NOT NULL DEFAULT '{}'::jsonb,
  secret_ref   TEXT,
  created_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, provider, external_id)
);

CREATE TABLE IF NOT EXISTS channel_messages (
  id                TEXT PRIMARY KEY,
  bridge_id         TEXT NOT NULL REFERENCES chat_bridges(id) ON DELETE CASCADE,
  provider          TEXT NOT NULL,
  external_message_id TEXT NOT NULL,
  external_thread_id  TEXT,
  author_display    TEXT NOT NULL DEFAULT '',
  body              TEXT NOT NULL,
  permalink         TEXT NOT NULL DEFAULT '',
  sent_at           TIMESTAMPTZ,
  ingested_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  raw_meta          JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (provider, external_message_id)
);
```

Native Channels können später `discussion_threads` mit Container-Feldern
erweitern oder auf `channel_messages` aufsetzen; keine parallele zweite
Message-Wahrheit ohne Migrationsentscheidung.

## API / Integration

- Webhook-/Event-Endpunkte pro Provider (Signaturprüfung, Dedupe per
  `external_message_id`), plus optional Polling-Adapter für Provider ohne
  Webhook.
- `GET/POST/DELETE /api/projects/:id/chat-bridges` (Project-Owner/Workspace-
  Admin je Policy); Secret-Eingabe nur schreiben, nie zurückgeben.
- `GET /api/projects/:id/chat-messages?bridgeId=&before=&limit=`
- Später native Channels: `GET/POST /api/channels`, Messages über Diskussions-
  Service.
- Search/Context: Bridge-Nachrichten als Quelle indexieren (ACL-gefüttert),
  `get_project_context` optional letzte relevanten Nachrichten (Limits).

## UI

- Projekt-Einstellungen: Bridge hinzufügen, Status/letzter Sync, Delete.
- Projektansicht: kompakte „Kommunikation“-Quelle/kürzliche Nachrichten mit
  Permalink („Im Chat öffnen“), optional Thread-Kontext; keine vollwertige
  Chat-Oberfläche in Phase 1.
- Später Workspace-Channels-Liste/Thread-Ansicht mit Mentions/Read-State.

## Tests

- Webhook-Signatur/Replay/Dedupe, Normalisierung verschiedener Provider-
  Payloads, unbekannter Bridge → kein Import.
- ACL: Nachrichten nur für Projektmitglieder/berechtigte Workspaces; keine
  Suche/AI-Leaks; Secrets nie in State/Logs.
- Löschen/Retention: Bridge löschen entfernt/archiviert Nachrichten policy-
  konform; Re-Import idempotent.
- Events/Outbox genau einmal; Kontext-/Suchlimits.
- E2E (Fixture/Mock-Provider): Bridge anlegen, Nachricht erscheint verlinkt,
  Projektfremder sieht nichts, Owner kann löschen.

## Nicht-Ziele

- Eigener Slack-/Teams-Ersatz mit Voice/Video/Screenshare.
- Automatische Übernahme aller Provider-Channels ohne explizite Zuordnung.
- Volltext-DM-Archiv außerhalb verknüpfter Channels.
- AI-Auto-Antworten/Bots in Phase 1.

## Akzeptanzkriterien

- [ ] Ausgewählte Chat-Channels/Threads können projektbezogen ingestiert und
      angezeigt werden.
- [ ] Inhalte bleiben berechtigungsgefiltert und sicher (Secrets/Signaturen).
- [ ] Nachrichten sind als Quellen für Activity/Suche/AI nutzbar (untrusted).
- [ ] Spätere native Channels können auf denselben Primitiven aufsetzen.
