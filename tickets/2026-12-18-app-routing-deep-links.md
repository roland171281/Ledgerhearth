# App-Routing & Deep Links

Status: ENTWURF (2026-12-18) — noch nicht entschieden/umgesetzt.
Beitrag zum Vertrauensvertrag: Dieses Ticket macht Versprechen 2 („Alles ist auffindbar, mit Quelle“) wahr.
Teil der Vision: [docs/vision.md](../docs/vision.md) (Guardrail 8).
Abhängigkeit: [Kanonisches Dokumentformat](2026-12-18-document-format-search-mcp-knowledge.md)
(Block-IDs), [Typisierte Links & Backlinks](2026-12-18-typed-links-backlinks.md).

## Problem

- Die Single-Page-App hat keinen stabilen URL-Raum für Projekte, Seiten,
  Aufgaben, Suche und Block-Anker; Zustand lebt in In-Memory-View-Objekten.
- Suchtreffer, MCP-Zitate und Links können nicht zuverlässig auf Objekte oder
  Dokumentblöcke zeigen.
- Browser-Back/Forward, Reload auf Deep Links und teilbare Links funktionieren
  nicht konsistent.

## Ziel

Ein kleines, stabiles Routing-Schema für menschenlesbare Deep Links auf
Plattform-Objekte, inklusive Block-Ankern und Berechtigungskontrolle beim
direkten Öffnen.

## Entscheidungen (Vorschlag)

1. **History-API-Pfade** statt Hash-Routing, mit SPA-Fallback im Server für
   alle App-Routen; statische Dateien/`/api` bleiben ausgenommen.
2. **URL-Schema (Vorschlag):**
   - `/projects` (Liste)
   - `/projects/:projectId` (Overlay/Home)
   - `/projects/:projectId/pages/:pageId?block=blk_...` bzw. `#blk_...`
   - `/projects/:projectId/tasks/:taskId`
   - `/tasks/:taskId` (persönlicher Task, wenn sichtbar)
   - `/search?q=...&types=...&projectId=...`
   - `/today/:date`, `/days/:date` (bestehende Ansichten schrittweise)
3. **Kanonische IDs in URLs**, keine Titel-Slugs als Primärschlüssel; Titel
   dürfen sich ändern, ohne Links zu brechen.
4. **Zustand aus URL:** Direktaufruf lädt Ressource/State und öffnet die
   richtige Ansicht. Nicht sichtbar/nicht vorhanden → neutrale 404-Ansicht
   ohne Existenz-Leak.
5. **Block-Anker:** Scroll/Fokus auf `data-block-id`; fehlender Block zeigt
   Seite mit Hinweis „Block nicht mehr vorhanden“ statt Fehler.
6. **Kein SSR/SEO-Ausbau:** Client-Rendering bleibt; Server liefert nur
   Fallback-HTML/404-Status. Open-Graph/Öffentlichkeit ist H2.
7. **Kompatibilität:** bestehende Klickpfade/Overlays bleiben; Router ist
   additiv und ersetzt schrittweise lokale View-Navigation.
8. **URL-Helfer zentral:** `routes.projectPage(projectId, pageId, blockId)` usw.
   für UI, Suche, MCP-Zitate und Notifications.

## API / Server

- SPA-Fallback für GET-Requests auf App-Routen außer `/api`, `/mcp`,
  `/healthz`, `/appimg`, statische Assets.
- Bestehende REST-Endpunkte liefern Objekte per ID; ggf. `GET /api/routing/resolve`
  nicht nötig, solange der Client vorhandene Endpunkte nutzt.
- Suchtreffer liefern `type/id/projectId/blockId`, damit der Client den
  Deep Link baut (Dokument-Ticket).

## UI

- Router-Modul im Frontend (History API, popstate, Link-Helfer).
- Öffnen von Projekt/Seite/Task/Suchansicht aus URL, Fokus/Scroll zum Block.
- Zurück/Weiter stellt Overlay/Seite korrekt wieder her; unbekannte Routen
  zeigen freundliche „Nicht gefunden“-Ansicht.
- Kopierbare Links in Page-Kopf/Suchergebnissen („Link kopieren“).

## Tests

- Unit: Routen-Parser/Builder, Encoding, unbekannte IDs, Block-Anker.
- Server: SPA-Fallback liefert App, `/api/*` bleibt API/404, keine
  Auth-Umgehung.
- E2E: Direktaufruf/Reload einer Projektseite, Back/Forward zwischen
  Seite/Task/Suche, Block-Anker scrollt/fokussiert, ungültiger Link zeigt
  sauberen Zustand; Viewer/Nicht-Mitglied ohne Datenleck.
- Bestehende E2E-Flows bleiben grün (schrittweise Migration).

## Nicht-Ziele (dieses Ticket)

- Öffentliche Share-Links/SEO/SSR.
- Vollständige Umstellung aller Ansichten in einem Schritt.
- Slug-basierte Title-Routing-Kanonisierung.

## Akzeptanzkriterien

- [ ] Projektseiten, Tasks und Suche sind direkt per URL öffenbar und
      reloadsicher.
- [ ] Block-Anker funktionieren und degradieren bei gelöschten Blöcken sauber.
- [ ] Unberechtigte/fehlende Objekte leaken nicht ihre Existenz.
- [ ] Suchtreffer/MCP-Zitate können stabile Deep Links bauen.
