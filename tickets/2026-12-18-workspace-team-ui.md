# Workspace- & Team-UI

Status: GEPARKT (2026-12-18) — H2; Team-UI erst nach H0/H1-Vertrauensbeweis.
Beitrag zum Vertrauensvertrag: Dieses Ticket unterstützt Versprechen 3 („Nichts geschieht ohne dich“) durch sichtbare, kontrollierbare Sichtbarkeitsgrenzen – bewusst H2.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H2 Team & Skalierung; Guardrail 1).
Abhängigkeit: [Workspace- & Policy-Grundlage](2026-12-18-workspace-policy-foundation.md).

## Problem

- Das Workspace/Policy-Fundament führt Workspaces und Rollen ein, aber ohne
  UI können Nutzer keine Team-Workspaces anlegen, Mitglieder verwalten oder
  Projekte zwischen Workspaces verschieben.
- Bestandsprojekte landen im persönlichen Workspace des Erstellers; ohne
  Team-Workspace-UI bleibt Zusammenarbeit an Workspace-Grenzen hängen.
- Rollen/Rechte sind nur im Backend testbar, für Nutzer aber nicht sichtbar.

## Ziel

Sichtbare Workspace-Verwaltung: Team-Workspace anlegen/umbenennen, Mitglieder
mit Rollen verwalten, Projekte einem Workspace zuordnen und Workspace-Kontext
in der Navigation wählen – ohne die persönliche GTD-Ansicht zu verändern.

## Entscheidungen (Vorschlag)

1. **Workspace-Switcher** in der Sidebar (persönlicher Workspace + Team-Workspaces,
   denen der User angehört); Auswahl filtert sichtbare Projekte/Doku,
   persönliche GTD-Daten (Tasks/Days/Tags) bleiben unverändert user-scoped.
2. **Team-Workspace anlegen** (Name, Slug, Rolle `admin` automatisch) nur für
   berechtigte Nutzer; persönlicher Workspace ist nicht löschbar/übertragbar.
3. **Mitgliederverwaltung** wie Projekt-Sharing-Panel: User per Username
   einladen/hinzufügen, Rolle `admin`/`member`/`guest` setzen/entfernen;
   letzter Admin kann nicht entfernt werden.
4. **Projektzuordnung:** Projekte gehören zu genau einem Workspace; Owner kann
   ein Projekt in einen anderen Workspace verschieben, in dem er Mitglied mit
   passender Rolle ist (Bestätigung, Audit/Event, Mitglieder bleiben erhalten
   oder Policy-konforme Konfliktmeldung). Keine automatische Freigabe an neue
   Workspace-Mitglieder ohne Projektrolle.
5. **Guests/Project-Shares:** Workspace-`guest` sieht nur explizit geteilte
   Projekte/Ressourcen, keine pauschale Workspace-Sicht (Privacy by Default).
6. **UI-Rechte** kommen ausschließlich aus Policy-API (Capabilities), kein
   Rollenraten im Client.
7. **Bestehende UI** (Projekte-View, Projekt-Overlay) bleibt unverändert;
   Workspace-Filter/Indikatoren additiv.

## API (Erweiterung des Fundation-Tickets)

- `GET/POST /api/workspaces` (Liste mit eigener Rolle, Anlegen)
- `PATCH/DELETE /api/workspaces/:id` (Name/Slug; Löschen nur leer/owner-Regel)
- `GET/POST /api/workspaces/:id/members`,
  `PATCH/DELETE /api/workspaces/:id/members/:userId`
- `POST /api/projects/:id/move` `{ workspaceId }`
- `GET /api/workspaces/:id/projects` (gefiltert nach Projektrolle)
- Capabilities im Session-/Workspace-Response (`canManageWorkspace`, etc.).

## UI

- Sidebar-Workspace-Auswahl + „Team-Workspace erstellen“.
- Workspace-Einstellungsdialog: Mitgliederliste, Rolle-Dropdown, Entfernen,
  letzten Admin schützen.
- Projekt-Overlay/Projektliste: Workspace-Badge und (für Owner) „Verschieben“-
  Menü mit Bestätigung.
- Leere Zustände und Fehler (Slug vergeben, Rechte fehlen) verständlich;
  mobil/Electron-tauglich.

## Tests

- API: Workspace-CRUD, Mitgliederrollen, letzter Admin, Projekt-Move mit/ohne
  Rechte, Cross-Workspace-Leak (Projekte/Doku nur bei Projektmitgliedschaft),
  Guest-Sicht.
- Migration/Backfill: bestehende persönliche Workspaces/Projekte landen korrekt,
  bestehende Projekt-Shares bleiben funktionsfähig.
- E2E: Team-Workspace anlegen, Mitglied hinzufügen/Rolle ändern, Projekt
  verschieben, Switcher filtert Projekte, persönliche GTD-Ansicht unverändert,
  Viewer/Member sehen keine Admin-Aktionen.
- Bestehende Projekt-/Sharing-/Pages-E2E bleiben grün.

## Nicht-Ziele

- Billing/Abrechnung, SSO/SCIM, Gruppenverwaltung (später).
- Öffentliche Workspace-Beitrittslinks.
- Projektrolle automatisch aus Workspace-Rolle ableiten (Policy bleibt getrennt).
- Chat/Channels im Workspace-UI.

## Akzeptanzkriterien

- [ ] Team-Workspaces und Mitglieder sind für berechtigte Nutzer per UI
      verwaltbar.
- [ ] Projekte können kontrolliert einem Workspace zugeordnet werden.
- [ ] Workspace-Rollen/Guest-Sicht leaken keine Projektinhalte.
- [ ] Persönliche GTD-Flows bleiben unverändert.
