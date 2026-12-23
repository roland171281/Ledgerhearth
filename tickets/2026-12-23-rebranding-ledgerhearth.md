# Rebranding: myTODOs wird Ledgerhearth

Status: Phase 1 umgesetzt; technische Migration und neue Screenshots offen.
Der Produktname **Ledgerhearth** ist gewählt. Dieses Ticket
erfasst die Umstellung und die Kompatibilität bestehender Installationen.

## Ziel

Die Anwendung tritt in Web, Desktop, MCP, Dokumentation und Releases als
Ledgerhearth auf. Bestehende Daten, Konfigurationen und Integrationen bleiben
beim Upgrade nutzbar. Es werden keine neuen Abhängigkeiten benötigt.

## Umfang

### Sichtbarer Auftritt

- [x] Browser-Titel, Markenname, Versionszeile, Ersteinrichtung und
      Wartungsseite umbenennen (`public/index.html`, `public/maintenance.html`,
      `public/js/app/data.js`, Account-Komponenten und `public/locales/`).
- [x] Fenstertitel und Verbindungsdialog des Electron-Clients sowie sichtbare
      Server-, MCP- und Skriptmeldungen aktualisieren (`desktop/`, `server/`,
      `mcp/`, `scripts/`, Startskripte).
- [x] Paketname und Beschreibung in `package.json` und `package-lock.json`
      sowie den Namen des Windows-Pakets und dessen Verzeichnis anpassen.
- [ ] README, aktive Dokumentation, Beispiele, Screenshots mit sichtbarem Namen
      und Referenzen auf den alten Produktnamen aktualisieren. Historische
      Tickets nur ändern, wenn sie sonst irreführende aktive Anweisungen geben.
- [ ] Vorhandenes Icon und Favicon auf Passung prüfen; ein neues Logo oder
      zusätzliche Markenassets sind eine separate Gestaltungsentscheidung.

### Konfiguration und Schnittstellen

- [ ] Neue `LEDGERHEARTH_*`-Umgebungsvariablen für bestehende
      `MYTODOS_*`-Einstellungen in Server, Desktop, MCP, Start- und
      Upgrade-Skripten sowie Compose und Beispielen unterstützen. Bisherige
      Namen bleiben als Fallback erhalten; bei beiden gesetzten Werten hat der
      neue Name Vorrang. Fehlende und leere Werte konsistent behandeln und die
      Übergangsregel dokumentieren.
- [x] MCP-Serverkennung auf Ledgerhearth umstellen; bestehende
      Tool-Namen, MCP-Konfigurationen und API-Tokens bleiben nutzbar.
- [ ] `X-MyTODOS-Confirm` für Backup und Upgrade weiter akzeptieren. Falls ein
      neuer Header eingeführt wird, beide Varianten einschließlich Prüfung und
      Dokumentation abdecken; bestehende Schutzmechanismen bleiben bestehen.
- [ ] Alte gespeicherte `mytodos://page/`-Links weiterhin lesen. Ein neuer
      URI-Namensraum darf die bestehenden Links nicht ungültig machen; noch
      nicht implementierte MCP-Resources werden dadurch nicht eingeführt.
- [ ] Bestehende `mtd_`-Tokens und `mytodos_session`-Cookies weiter akzeptieren;
      keine Token-Erneuerung oder erneute Anmeldung allein wegen des Namens
      erzwingen.

### Installationen und Daten

- [ ] Browser-Einstellungen mit bisherigen `mytodos`-Storage-Schlüsseln
      erhalten; bei neuen Schlüsseln Bestandswerte einmalig übernehmen und
      Vorrang sowie Wiederholung der Migration festlegen. Screenshot-Schema
      `mytodos-shot:` und zugehörige Einstellung berücksichtigen.
- [x] Electron-`userData`-Pfad bei Änderung des Paketnamens prüfen. Bestehende
      Server- und Fensterkonfiguration übernehmen oder bisherigen Pfad gezielt
      beibehalten; Migration für unterstützte Plattformen testen.
- [ ] Bestehende PostgreSQL-Datenbanknamen und -Benutzer, Compose-Projekte und
      Volumes, PGlite-Datenpfade, PID-Dateien, Helper-Konfiguration und
      Systemd-Service nicht stillschweigend umbenennen. Neue Defaults nur mit
      dokumentiertem, getestetem Upgradepfad einführen.
- [ ] Alte Backups und Manifeste weiterhin anzeigen und wiederherstellen;
      umbenannte Backup-Dateien dürfen Erkennung und Rollback nicht brechen.
- [ ] Bereits veröffentlichte SQL-Migrationen und bestehende SQL-Funktionen
      nicht nachträglich umbenennen. Neue Migrationen nur bei nachgewiesenem
      Bedarf und mit Upgrade-Test für Bestandsdatenbanken hinzufügen.

### Repository und Veröffentlichung

- [ ] Zieladresse des öffentlichen Repositorys festlegen und erst nach dessen
      Umstellung Clone-URLs, CI-Badge und den Standard des Update-Checks
      (`server/update-check.js`, Compose, `.env.example`, Dokumentation)
      anpassen. Explizite bestehende Repo-Konfigurationen bleiben wirksam.
- [ ] Verfügbarkeit der gewünschten Domains beim Registrar prüfen und vor
      öffentlicher Markenverwendung eine Ähnlichkeits- und Markenprüfung für
      die relevanten Länder und Waren-/Dienstleistungsklassen abschließen.
      Die bisherige Recherche stellt keine Markenfreigabe dar.

## Verifikation und Abnahme

- [ ] Web- und Desktop-Oberflächen zeigen Ledgerhearth konsistent in Deutsch
      und Englisch; Wartungsseite und Versionsanzeige sind berücksichtigt.
- [ ] Tests decken alte und neue Umgebungsvariablen samt Vorrang ab; bestehende
      MCP-Clients, Bestätigungsheader, Tokens und Sitzungen funktionieren.
- [ ] Tests belegen den Erhalt bisheriger Browser- und Desktop-Einstellungen,
      das Lesen alter Dokumentlinks sowie Backup-Erkennung und Rollback.
- [ ] Upgrade einer bestehenden PGlite- und PostgreSQL-Installation prüfen:
      Daten, Benutzer, Konfiguration und Zugriffe bleiben erhalten.
- [ ] Passende Unit-, API- und UI-Tests sowie `npm test` und
      `npm run test:desktop` ausführen; ausstehende manuelle Deploy- und
      Plattformprüfungen im Ergebnis ausdrücklich nennen.
- [ ] Abschließend nach alten sichtbaren Namen und technischen Kennungen suchen;
      bewusst erhaltene Kompatibilitätsnamen dokumentieren und den finalen Diff
      auf unbeabsichtigte Umbenennungen prüfen.
