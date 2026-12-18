# Weekly Digest: Verdichtung im Rhythmus

Status: ENTWURF (2026-12-18) — noch nicht entschieden/umgesetzt (H1).
Teil der Vision: [docs/vision.md](../docs/vision.md) (H1 „Kontext fließen lassen“).
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist
auffindbar, mit Quelle“) und 3 („Nichts geschieht ohne dich“) wahr.
Abhängigkeit: [Event-Envelopes & Outbox](2026-12-18-event-envelopes-outbox.md)
(oder zunächst bestehende History-/Aktivitätsdaten),
[Kanonisches Dokumentformat & Suche](2026-12-18-document-format-search-mcp-knowledge.md)
(Quellen/Deep Links), [Doku im Fluss](2026-12-18-docs-in-flow.md).

## Problem

- Veränderungen in einem Projekt sind über Aktivität, Seiten, Aufgaben und
  Kommentare verstreut; wer eine Woche nicht hinsieht, weiß nicht, was
  relevant ist.
- Das Leben ist zu schnell für manuelles Zusammenfassen; zugleich erzeugt ein
  Echtzeit-Feed nur Lärm und Aufmerksamkeitsdruck.
- Es fehlt ein verlässlicher, regelmäßiger Moment, in dem das System verdichtet
  und der Mensch in wenigen Minuten entscheidet, was gilt.

## Ziel

Ein **wöchentlicher Digest** (pro Projekt und/oder persönlich): eine kurze,
berechtigungsgefilterte Zusammenfassung dessen, was sich geändert hat, mit
Quellenlinks und klaren offenen Punkten. Zuerst deterministisch aus Daten
erzeugt; später optional mit KI-Formulierung als prüfbarer Entwurf. Der Digest
wird nie ungefragt als kanonische Seite veröffentlicht.

## Entscheidungen (Vorschlag)

1. **Periodischer Lauf, kein Echtzeit-Spam:** Standard wöchentlich (konfigurier-
   barer Tag/Uhrzeit, Zeitzone des Nutzers), plus „Jetzt erstellen“ per Button.
   Kein Push-Bombardement; In-App-Hinweis/Badge, optional E-Mail/Web-Push
   später (Policy/Opt-in).
2. **Scope & Rechte:** Digest-Run für `(user_id, project_id)` oder persönlich
   (`project_id` null). Inhalte werden zur Laufzeit/beim Abruf mit der Policy
   des Empfängers gefiltert; ein Digest-Lauf ist kein ACL-Bypass. Keine
   Projektinhalte für Nicht-Mitglieder, keine privaten Notizen in Team-Digests.
3. **Inhalte (deterministische Basis):**
   - Neue/geänderte Seiten, gelöschte/zurückgeholte Seiten (Titel + Deep Link)
   - Entscheidungen/Statusänderungen (sofern als Objekt/Typ vorhanden)
   - Aufgaben: neu erledigt, neu blockiert, überfällig
   - Kommentare/Mentions/Diskussionen mit offenen Fragen
   - Warnhinweise: prüffällige/stale Seiten, kaputte/unaufgelöste Links
   - „Seit deinem letzten Besuch/Digest“-Delta; dedupliziert über IDs/Revisions.
4. **Verdichtung optional KI:** Zuerst regelbasierte Zusammenfassung (Listen/
   Tops). Optional `ai_summary` als Entwurf mit Modell/Prompt-Version/Quelle;
   nur wenn AI-Gateway/Provider konfiguriert ist. KI erfindet keine Fakten und
   erzeugt keine Links außerhalb der Quellen.
5. **Quellen Pflicht:** Jede Aussage/Finding-Karte verlinkt auf `type/id/blockId/
   url`; fehlende Quelle → Eintrag wird nicht aufgenommen. Gelöschte Quelle
   zeigt einen neutralen Hinweis, bricht nicht.
6. **Human Review:** Digest wird als Vorschlag gespeichert (`status=pending`
   oder nur berechnet). Aktionen: „Als Seite speichern“ (im Projekt/Log, mit
   Quelle der Digest-Quellen), „Verwerfen“, „Später“. Keine Auto-Erstellung
   einer kanonischen Seite, kein Auto-Versand an Dritte.
7. **Aufbewahrung/Idempotenz:** Erneutes Erstellen für denselben Zeitraum
   liefert denselben Run oder aktualisiert einen Entwurf idempotent; alte
   Digests bleiben als Verlauf erhalten (Retention konfigurierbar).
8. **Aufwand begrenzen:** Obergrenze an Einträgen (z. B. 30–50 Karten) mit
   „+N weitere“-Verweis; große Projekte werden gruppiert/aggregiert, nicht
   unendlich lang.
9. **Keine stille Automatik:** Kein automatisches Anlegen von Aufgaben/Seiten
   aus Digest-Vorschlägen; der Nutzer entscheidet. Keine Bewertung von Personen
   (kein „Performance-Score“).

## Datenmodell (Vorschlag, Migration bei Umsetzung)

```sql
CREATE TABLE IF NOT EXISTS digest_runs (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id    TEXT REFERENCES projects(id) ON DELETE CASCADE,
  period_start  TIMESTAMPTZ NOT NULL,
  period_end    TIMESTAMPTZ NOT NULL,
  status        TEXT NOT NULL DEFAULT 'ready'
                CHECK (status IN ('pending','ready','accepted','dismissed')),
  content       JSONB NOT NULL DEFAULT '{}'::jsonb,  -- Karten, Quellen-IDs
  source_event_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ai_summary    JSONB,                               -- optionaler Entwurf
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at   TIMESTAMPTZ,
  page_id       TEXT REFERENCES project_pages(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS digest_runs_user_idx
  ON digest_runs (user_id, project_id, period_end DESC);
CREATE UNIQUE INDEX IF NOT EXISTS digest_runs_period_unique
  ON digest_runs (user_id, COALESCE(project_id,''), period_start, period_end);
```

Hinweise: `content` klein halten (IDs + kurze Texte), Quellen beim Rendern
gegen aktuelle Policy/Existenz prüfen; keine Secrets/privaten Inhalte.

## API

- `GET /api/digests?projectId=&before=&limit=` (eigene/berechtigte Runs)
- `POST /api/digests` `{ projectId?, periodStart?, periodEnd? }` → erzeugt/
  aktualisiert Digest (idempotent, Rate-Limit)
- `POST /api/digests/:id/accept` (erzeugt Seite/Log-Eintrag mit Quellen, nur mit
  Schreibrecht; `expectedRevision` falls Seite aktualisiert wird)
- `POST /api/digests/:id/dismiss`
- Optional `GET /api/digests/preview?projectId=` (ohne Speichern)
- MCP optional `create_digest`/`get_digest` mit denselben Rechten; keine
  automatische Zustellung an andere Nutzer.

## UI

- Projekt-/Startansicht: „Wochenrückblick“-Karte mit letztem Digest (Badge
  „Neu“), „Jetzt erstellen“, „Was hat sich geändert?“.
- Digest-Ansicht: kompakte Karten nach Kategorien, Quelle/Deep Link pro Karte,
  „+N weitere“, Hinweis „Vorschlag – noch nicht veröffentlicht“, Aktionen
  „Als Seite speichern“ (Zielprojekt/Log) / „Verwerfen“.
- Einstellungen: Rhythmus/Tag an/aus, Benachrichtigungskanal (In-App default;
  E-Mail/Push optional Opt-in, später).
- Leerer Zustand: „Keine relevanten Änderungen in diesem Zeitraum“ (kein
  künstlicher Inhalt).

## Tests

- Migration/Upgrade; Idempotenz für gleichen Zeitraum; Scope projectId null/nicht
  null; Pagination.
- Aggregation: Seiten/Aufgaben/Entscheidungen/Kommentare korrekt, dedupliziert,
  Zeitgrenzen/Zeitzonen korrekt, Limits/„+N“; gelöschte Quelle degradiert.
- ACL: fremde Projekte/private Notizen erscheinen nie im Digest; Rollenwechsel
  wirkt beim nächsten Abruf; Viewer kann lesen (sichtbarer Scope), nicht
  speichern; Editor/Owner kann speichern.
- Accept: legt Seite/Log mit Quellen an, erzeugt Revision/Event, Rechte geprüft;
  Dismiss ohne Nebenwirkung.
- Optional KI: Fake-Provider; nur Quellen aus dem Digest/erlaubtem Scope;
  Provenienz gespeichert; keine erfundenen Links; ohne Provider deaktiviert.
- E2E: Projekt mit Änderungen → „Jetzt erstellen“ → Karten/Links → „Als Seite
  speichern“ → Seite sichtbar; Reload; Verwerfen; Tastatur; kein Auto-Publish.

## Nicht-Ziele (dieses Ticket)

- Echtzeit-Newsfeed/Benachrichtigungszentrum (separates H1/H2-Ticket).
- Autonomes Anlegen/Ändern von Aufgaben/Seiten aus dem Digest.
- E-Mail-/Push-Versand in Phase 1 (Opt-in-Adapter später).
- Projektübergreifendes Management-Dashboard (später, eigener Scope).
- Personenbezogene Bewertung/Analytics.

## Akzeptanzkriterien

- [ ] Ein Projekt-Digest lässt sich wöchentlich oder auf Knopfdruck erstellen
      und zeigt die relevanten Änderungen mit Quellen.
- [ ] Kein Inhalt erscheint für Unberechtigte; Filterung ist serverseitig.
- [ ] Digest bleibt Vorschlag: Übernahme als Seite ist explizit und
      nachvollziehbar; nichts wird ungefragt veröffentlicht.
- [ ] Der Digest ist kurz, gruppiert und bei großen Projekten begrenzt.
