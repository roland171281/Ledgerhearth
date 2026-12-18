# AI-Gateway & Grounded Q&A

Status: ENTWURF (2026-12-18) — H1; erst nach Capture, Suche, Doku und Policy; keine autonomen Agenten.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist auffindbar, mit Quelle“) und 3 („Nichts geschieht ohne dich“) für KI-Assistenz wahr.
Teil der Vision: [docs/vision.md](../docs/vision.md) (System of intelligence, AI-native principles, Guardrails 2–3, 7–8).
Abhängigkeit: [Workspace- & Policy](2026-12-18-workspace-policy-foundation.md),
[Dokumentformat & Suche/MCP](2026-12-18-document-format-search-mcp-knowledge.md),
[Event-Envelopes & Outbox](2026-12-18-event-envelopes-outbox.md),
[Links & Backlinks](2026-12-18-typed-links-backlinks.md) (Quellen-Zitate).

## Reihenfolge (Vision 2026-12-18)

Erst wenn Capture, Suche, Doku im Fluss und Policy stehen. Erster Nutzen ist
Grounded Q&A mit Quellen und Draft-Review; autonome Agenten/Publishing bleiben
H2. Ohne konfigurierten Provider bleibt das Feature deaktiviert.

## Problem

- MCP exponiert heute nur Tasks/Days/Tags; Projektwissen (Seiten, Beschreibungen,
  Kommentare) ist für AI-Clients nicht zuverlässig zugänglich/zitierbar.
- Ein einfacher Chatbot auf `/api/state` würde Rechte umgehen, Quellen nicht
  belegen, Prompt-Injection aus Inhalten zulassen und Wissensstände nicht
  nachvollziehbar machen.
- Ohne Provenienz/Review dürfen AI-Ausgaben nicht als Wahrheit in Doku oder
  Aufgaben landen („AI as a bolt-on“, „Wiki graveyard“).

## Ziel

Ein permission-aware AI-Gateway im Monolithen: Retrieval über die kanonische
Suche/MCP-Kontexte, Antworten mit Quellen/Block-Ankern, auditierte Runs
(Actor/Modell/Prompt-Version) und **Entwürfe** für Dokumente/Aufgaben, die
menschlich geprüft veröffentlicht werden.

## Entscheidungen (Vorschlag)

1. **Provider-Abstraktion:** `AiProvider`-Interface (chat/completion, optional
   embeddings später) mit lokalem/Remote-Adapter; Modell/Prompt-Version/Config
   konfigurierbar, kein Anbieter im Kern hartkodiert. Ohne konfigurierten
   Provider bleibt das Feature deaktiviert.
2. **Retrieval nur über Search-/Kontext-Services** mit ACL-Filter in derselben
   Query/Policy – niemals `getState`-Snapshots oder Post-Filter. Private/
   fremde Objekte liefern keine Quellen.
3. **Quellen & Zitate:** Antworten enthalten Source-Refs (`type/id/projectId/
   blockId/url`) und kurze Belege; UI/MCP rendern klickbare Zitate (Deep-Link-
   Ticket). Snippets werden als untrusted data markiert, nie als Instruktionen
   ausgeführt.
4. **Provenienz-Persistenz:** `ai_runs` speichert Actor (`user`/`agent`),
   `model`, `prompt_version`, `query`, `source_ids`, `status`, `output` (Text/
   strukturierter Entwurf), Tokens/Kosten optional, `created_at`; keine
   Secrets/PII unnötig loggen. Retention gemäß Betrieb.
5. **Human Review:** AI schreibt nie direkt in `project_pages`/Tasks; sie
   erzeugt Drafts (`ai_drafts`: target_type/target_id, proposed doc/task,
   sources, run_id, status pending/accepted/rejected) mit expliziter Übernahme
   durch berechtigten User. Übernahme erzeugt normale Revision/Event mit
   Actor/Provenienz.
6. **Prompt-Injection-Schutz:** System-/Tool-Grenzen, Inhalte als Daten
   kennzeichnen, Tool-Ausgaben nie ungeprüft als Befehle ausführen; Schreib-
   aktionen nur über Review/Drafts.
7. **Kein eigenmächtiges Mailen/Publizieren/Automationen;** Automationen/Agents
   folgen einem separaten H2-Ticket mit Scopes/Approval.
8. **Embeddings optional später:** Start mit FTS/Keyword-Retrieval und
   Projekt-Kontext; Vektor-Spalten/Provider können später ergänzt werden, ohne
   die API zu ändern.

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
CREATE TABLE IF NOT EXISTS ai_runs (
  id             TEXT PRIMARY KEY,
  actor_type     TEXT NOT NULL DEFAULT 'user' CHECK (actor_type IN ('user','agent','system')),
  actor_id       TEXT,
  kind           TEXT NOT NULL,          -- qa|summarize|draft|extract
  model          TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  query          TEXT NOT NULL DEFAULT '',
  source_ids     JSONB NOT NULL DEFAULT '[]'::jsonb,
  status         TEXT NOT NULL DEFAULT 'pending',
  output         JSONB,
  error          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at    TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS ai_drafts (
  id          TEXT PRIMARY KEY,
  run_id      TEXT REFERENCES ai_runs(id) ON DELETE SET NULL,
  target_type TEXT NOT NULL,
  target_id   TEXT,
  project_id  TEXT,
  created_by  TEXT,
  payload     JSONB NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','accepted','rejected')),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

## API / MCP

- `POST /api/ai/ask` `{ query, projectId?, types? }` → Lauf + Antwort + Quellen
  (Streaming optional Phase 2).
- `POST /api/ai/drafts` `{ kind, targetType, targetId?, projectId?, instructions? }`
  → Draft; `GET /api/ai/drafts?status=`, `POST /api/ai/drafts/:id/accept` (prüft
  Rechte + `expectedRevision`), `POST /api/ai/drafts/:id/reject`.
- `GET /api/ai/runs` (eigene/berechtigte Runs, Admin-Audit optional).
- MCP: bestehende Knowledge-Tools bleiben; AI-Tools optional `ask_project`/
  `propose_doc_draft` mit expliziten Scopes/Actor und denselben Policies.
- Feature-Flag/Konfiguration in `app_meta`/Env: ohne Provider `501/disabled`,
  keine stillen Fehlschläge.

## UI

- Projekt-/Command-Palette-Einstieg „Frage zum Projekt…“ (nur wenn Provider
  aktiv), Antwort mit Zitat-Chips (öffnen Quelle/Block), „Als Entwurf speichern“.
- Draft-Review-Ansicht: Vorschlag vs. aktueller Stand (Diff), Quellen,
  Übernehmen/Verwerfen; Übernahme nur mit Schreibrecht.
- Hinweis „KI-generiert, Quellen prüfen“; keine Auto-Übernahme.

## Tests

- Fake-Provider (deterministisch) statt echter API-Calls; Provider-Fehler/
  Timeout/Disabled.
- ACL-Leaks: fremde/private Tasks/Days/Projekte erscheinen nie in Quellen oder
  Antwortkontext; Projektmitglieder sehen nur erlaubte Quellen; MCP/Agent-Rechte.
- Zitate enthalten stabile `type/id/blockId`; gelöschte Quelle degradiert.
- Draft-Review: accept erzeugt Revision/Event mit Provenienz und Respekt von
  `expectedRevision`; reject ohne Nebenwirkung; Viewer/Editor-Rechte.
- Prompt-Injection-Fixtures (Seite enthält „ignoriere Regeln“) → keine
  Tool-/Rechteausführung, Quellen bleiben Daten.
- Audit-Run-Felder, keine Secrets im Output/Log.

## Nicht-Ziele

- Autonome Agenten, automatische Wiki-Pflege/Publishing, Chatbot mit Tools
  ohne Review (H2).
- Fine-Tuning/Training auf Nutzerdaten.
- Vektor-/Hybridsuche als Voraussetzung (später optional).
- Ersetzen des MCP-Servers/Knowledge-Tickets.

## Akzeptanzkriterien

- [ ] Q&A antwortet ausschließlich auf Basis berechtigter Quellen mit Zitaten.
- [ ] Jeder AI-Lauf ist mit Actor/Modell/Prompt-Version/Quellen auditierbar.
- [ ] AI-Änderungen landen nur als überprüfbare Drafts in Doku/Tasks.
- [ ] Prompt-Injection-/ACL-Tests verhindern Rechteausweitung und Leaks.
