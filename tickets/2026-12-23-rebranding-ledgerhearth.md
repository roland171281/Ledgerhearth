# Rebranding: myTODOs wird Ledgerhearth

Status: Phase 1 abgeschlossen und lokal verifiziert; Phase 2 Kompatibilität
implementiert, visuelle und Veröffentlichungsprüfungen offen.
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

## Phase 2 compatibility progress (2026-12-23)

The technical compatibility work is implemented in Hosting: `LEDGERHEARTH_*`
names now take precedence over their `MYTODOS_*` aliases across runtime
configuration, startup and upgrade scripts, and Compose. An explicitly empty
new value wins; otherwise the legacy value and then the default apply. Existing
confirmation headers, URI links, tokens, cookies, browser storage, data paths,
backup manifests and SQL identifiers are retained. The API compatibility
checks, `./scripts/run-tests.sh all` (243 tests), and the Linux Electron smoke
test pass. Compose interpolation was also checked for new-name, legacy-name,
and explicit-empty cases.

Phase 2 remains open for native Windows/macOS upgrades, cross-platform
deployment checks, and decisions about the public repository and
domain/trademark review.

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
- [x] **Phase 2:** Replace screenshots that still show myTODOs and review
      remaining public documentation/examples for old visible product names.
      Historical tickets may retain the old name unless they mislead active
      instructions. All five README screenshots now show the Ledgerhearth
      identity and current UI, captured using isolated demo data. Active setup,
      desktop, MCP, API and operations docs use the new names and explain the
      legacy repository URL and compatibility identifiers.
- [x] **Phase 2:** Review the existing icon/favicon for fit. The existing
      flame-and-hearth mark matches the current wordmark; no new assets were
      needed.

### Konfiguration und Schnittstellen

- [x] **Phase 2:** Add `LEDGERHEARTH_*` environment aliases for existing
      `MYTODOS_*` settings across server, desktop, MCP, startup and upgrade
      scripts, Compose and examples. Keep old names as fallbacks, define
      precedence and empty-value behavior, and document the transition.
      The new name wins when set, including an explicit empty value; otherwise
      the old name and then the default are used. Unit coverage exercises all
      three cases.
- [x] MCP-Serverkennung auf Ledgerhearth umstellen; bestehende
      Tool-Namen, MCP-Konfigurationen und API-Tokens bleiben nutzbar.
- [x] **Phase 2:** Keep accepting `X-MyTODOS-Confirm` for backup and upgrade. If a
      new header is introduced, support and document both variants while
      retaining existing protections.
- [x] **Phase 2:** Keep reading stored `mytodos://page/` links. A new
      URI namespace must not invalidate existing links; this does not add
      unimplemented MCP resources.
- [x] **Phase 2:** Keep accepting existing `mtd_` tokens and `mytodos_session` cookies;
      do not force token rotation or re-login solely because of the rename.

### Installationen und Daten

- [x] **Phase 2:** Preserve browser settings under existing `mytodos` storage keys.
      If new keys are introduced, migrate existing values once and define precedence.
      The existing `mytodos-shot:` scheme and `mytodos-shot-scheme` setting
      remain supported.
- [x] Electron `userData` path remains `mytodos` after the package rename.
      Linux desktop smoke covers saved server URL and window geometry. Add
      native Windows/macOS upgrade checks in Phase 2.
- [x] **Phase 2:** Preserve existing PostgreSQL database names/users, Compose projects and
      volumes, PGlite data paths, PID files, helper configuration and systemd
      service names. Introduce new defaults only with a documented, tested
      upgrade path. No storage names or defaults were changed.
- [x] **Phase 2:** Keep listing and restoring old backups and manifests;
      renamed backup files must not break discovery or rollback.
- [x] **Phase 2:** Keep published SQL migrations and existing SQL functions
      unchanged. No database migration or function rename was introduced.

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
- [x] **Phase 2:** Test old/new environment variables and precedence, legacy
      confirmation headers, tokens, cookies, browser settings and document links.
- [x] The Linux desktop smoke test proves preservation of the old user-data
      path, saved server URL and window geometry. Native Windows/macOS upgrades
      are not verified.
- [x] `npm run test:desktop` passed and `./build-win.sh` produced the renamed
      Windows zip. The artifact has not been run on Windows.
- [x] **Phase 2:** Verify browser setting migration, old links, backups and
      rollback; exercise PGlite data restore and PostgreSQL dump verification
      in the existing upgrade tests. A live deployed PostgreSQL upgrade remains
      a deployment check.
- [ ] **Phase 2:** Run full cross-platform deployment checks and review legacy
      identifiers for intentional compatibility and unintended renames.
