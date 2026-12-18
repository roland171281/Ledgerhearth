# Knowledge-Graph-Ansicht

Status: GEPARKT (2026-12-18) — H2; erst wenn typisierte Links/Backlinks im Alltag genutzt werden.
Beitrag zum Vertrauensvertrag: Dieses Ticket würde Versprechen 2 („Alles ist auffindbar, mit Quelle“) später um explorative Zusammenhänge ergänzen – bewusst H2.
Teil der Vision: [docs/vision.md](../docs/vision.md) (H2; nur bei nachgewiesenem Bedarf).
Abhängigkeit: [Typisierte Links & Backlinks](2026-12-18-typed-links-backlinks.md),
[Deep Links/Routing](2026-12-18-app-routing-deep-links.md),
Policy-Ticket.

## Problem

- Backlinks sind einzeln abfragbar, aber Zusammenhänge zwischen Seiten,
  Entscheidungen, Aufgaben, Projekten und externen Refs sind nicht sichtbar.
- Ein „Wissensnetz“ hilft beim Einstieg und Finden von Lücken, darf aber keine
  Rechte umgehen oder bei großen Projekten unbedienbar werden.

## Ziel

Eine optionale, performante Graph-/Kartenansicht über typisierte Links mit
Filtern, Fokus-Nachbarschaft und sicherem Klick-Navigieren – ergänzend zu
Listen/Backlinks, kein Ersatz.

## Entscheidungen (Vorschlag)

1. **Datenquelle nur Link-/Policy-Service:** Graph-API liefert Knoten/Kanten
   bereits ACL-gefiltert (keine Existenz-Leaks, auch nicht über Kanten).
2. **Fokus-Graph statt „alles auf einmal“:** Start um ein Objekt/Projekt mit
   Tiefe 1–2, Filter nach Typ/Relation; optional Projekt-Übersicht mit Limits.
3. **Rendering clientseitig** (SVG/Canvas, leichte Bibliothek oder eigene
   Force-/Radial-Darstellung), keine neue Server-Render-Pipeline; bei großen
   Graphen Pagination/Aggregation „+N weitere“.
4. **Knoten:** Typ-Icon, Titel, Status-Badge (z. B. verified/stale), Klick
   öffnet Deep Link; Kanten mit Relation-Label, Hover/Fokus zeigt Beziehung.
5. **Barrierefreiheit:** Äquivalente Listen-/Tabellenansicht mit denselben
   Filtern/Sortierung; Tastaturnavigation; keine Information nur per Farbe.
6. **Layouts minimal:** Force (Standard), Radial um Fokus, optional Hierarchie
   für Seitenbaum; gespeicherte Ansicht nicht nötig Phase 1.
7. **Keine AI-Ableitung** (z. B. „ähnliche Seiten“) in Phase 1; Embedding-
   Kanten später als eigener Typ/Filter.

## API

- `GET /api/graph?projectId=&rootType=&rootId=&depth=1..3&types=&relations=&limit=`
  → `{ nodes: [{ type,id,title,projectId,badges,url }], edges: [{ from,to,
  relation }], truncated }`.
- Permissionsfilter serverseitig über Link-/Policy-Service; unberechtigte
  Knoten werden entfernt, nicht nur ausgeblendet.
- Graph-API wird auch von MCP/Export genutzt (optional).

## UI

- Projekt-/Doku-Werkzeug „Karte“ (Toggle zu Liste/Backlinks), Fokus auf
  aktuelle Seite/Objekt.
- Filterleiste (Typen, Relationen, Tiefe), Suche im Graphen, „+N weitere“-
  Hinweis, Legende; Klick/Enter öffnet Ziel per Routing.
- Mobile/kleine Fenster: vereinfachte Listenansicht als Default.

## Tests

- API: Kanten/Knoten korrekt aus Links, Depth/Dedup, Limits/`truncated`,
  Richtung/Relationenfilter; ACL-Tests: fremde/private Nachbarn fehlen komplett.
- Unit UI: Graph-Aufbau/Layout mit Fixtures, Filter, Fokus, truncated-Hinweis;
  Listen-Fallback identische Daten.
- E2E: Projekt mit verlinkten Seiten/Tasks öffnen, Karte anzeigen, Filter,
  Knoten öffnet richtige Seite, Viewer sieht nur erlaubte Knoten; leere/kleine
  Graphen ohne Fehler.
- Performance-Smoke mit synthetischem Graphen (Limit statt Freeze).

## Nicht-Ziele

- Globale Workspace-/Mandanten-Graphen in Phase 1.
- Automatische semantische Ähnlichkeitskanten/Embeddings.
- Editieren von Links direkt im Graphen (Backlinks-Panel/Link-Service bleibt).
- 3D/Animation-Spielereien.

## Akzeptanzkriterien

- [ ] Verlinkte Objekte sind als fokussierter, filterbarer Graph sichtbar.
- [ ] Graph-API respektiert ACL vollständig (keine indirekten Leaks).
- [ ] navigation per Klick/Tastatur führt zu stabilen Deep Links.
- [ ] Listen-Fallback und Limits halten das Feature auch groß bedienbar.
