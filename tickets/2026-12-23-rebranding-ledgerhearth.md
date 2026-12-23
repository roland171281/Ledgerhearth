# Rebranding: myTODOs wird Ledgerhearth

Status: Phase 1 abgeschlossen und lokal verifiziert; Phase 2 offen.
Der Produktname **Ledgerhearth** ist gewählt. Dieses Ticket
erfasst die Umstellung und die Kompatibilität bestehender Installationen.

## Phase 1 sign-off (2026-12-23)

The visible product identity, MCP server identity, package metadata and
Windows package naming are implemented. The desktop smoke test now seeds a
pre-rename `mytodos` user-data directory, verifies saved server settings and
window geometry are restored, and checks that geometry is persisted on close.
`npm run test:desktop` passed on Linux, and `./build-win.sh` produced
`dist-win/Ledgerhearth-windows.zip` with the renamed package files. The Windows
artifact was built but not executed on Windows. The existing MCP handshake and
tool/token integration test confirms the Ledgerhearth server identity and
continued token-based tool access.

Phase 1 is closed for the tested source/build scope. Updating old screenshots,
platform-specific installation checks, and broad legacy-interface migration
remain Phase 2 work.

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
- [ ] **Phase 2:** Replace screenshots that still show myTODOs and review
      remaining public documentation/examples for old visible product names.
      Historical tickets may retain the old name unless they mislead active
      instructions.
- [ ] **Phase 2:** Review the existing icon/favicon for fit. A new logo or
      additional brand assets require a separate design decision.

### Konfiguration und Schnittstellen

- [ ] **Phase 2:** Add `LEDGERHEARTH_*` environment aliases for existing
      `MYTODOS_*` settings across server, desktop, MCP, startup and upgrade
      scripts, Compose and examples. Keep old names as fallbacks, define
      precedence and empty-value behavior, and document the transition.
- [x] MCP-Serverkennung auf Ledgerhearth umstellen; bestehende
      Tool-Namen, MCP-Konfigurationen und API-Tokens bleiben nutzbar.
- [ ] **Phase 2:** Keep accepting `X-MyTODOS-Confirm` for backup and upgrade. If a
      new header is introduced, support and document both variants while
      retaining existing protections.
- [ ] **Phase 2:** Keep reading stored `mytodos://page/` links. A new
      URI namespace must not invalidate existing links; this does not add
      unimplemented MCP resources.
- [ ] **Phase 2:** Keep accepting existing `mtd_` tokens and `mytodos_session` cookies;
      do not force token rotation or re-login solely because of the rename.

### Installationen und Daten

- [ ] **Phase 2:** Preserve browser settings under existing `mytodos` storage keys.
      If new keys are introduced, migrate existing values once and define precedence.
      Consider the `mytodos-shot:` screenshot scheme and its related setting.
- [x] Electron `userData` path remains `mytodos` after the package rename.
      Linux desktop smoke covers saved server URL and window geometry. Add
      native Windows/macOS upgrade checks in Phase 2.
- [ ] **Phase 2:** Preserve existing PostgreSQL database names/users, Compose projects and
      volumes, PGlite data paths, PID files, helper configuration and systemd
      service names. Introduce new defaults only with a documented, tested
      upgrade path.
- [ ] **Phase 2:** Keep listing and restoring old backups and manifests;
      renamed backup files must not break discovery or rollback.
- [ ] **Phase 2:** Keep published SQL migrations and existing SQL functions
      unchanged. Add migrations only when needed and with an upgrade test for
      existing databases.

### Repository und Veröffentlichung

- [ ] **Phase 2:** Decide the public repository destination before changing
      clone URLs, CI badge and update-check default (`server/update-check.js`,
      Compose, `.env.example`, docs). Explicit repository configuration must
      continue to take precedence.
- [ ] **Phase 2:** Check domain availability and complete an appropriate
      similarity and trademark review for relevant countries and goods/services
      classes before public brand use. Existing research is not legal clearance.

## Verifikation und Abnahme

- [x] Browser and desktop show Ledgerhearth; the maintenance page and version
      display were reviewed. The desktop smoke test passes in the Linux runtime.
- [x] MCP handshake returns the Ledgerhearth identity; existing bearer-token
      access and tool discovery pass the MCP integration test.
- [ ] **Phase 2:** Test old/new environment variables and precedence, legacy
      confirmation headers, tokens, cookies, browser settings and document links.
- [x] The Linux desktop smoke test proves preservation of the old user-data
      path, saved server URL and window geometry. Native Windows/macOS upgrades
      are not verified.
- [x] `npm run test:desktop` passed and `./build-win.sh` produced the renamed
      Windows zip. The artifact has not been run on Windows.
- [ ] **Phase 2:** Verify browser setting migration, old links, backups and
      rollback; upgrade existing PGlite and PostgreSQL installations.
- [ ] **Phase 2:** Run full cross-platform deployment checks and review legacy
      identifiers for intentional compatibility and unintended renames.
