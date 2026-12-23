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

Phase 2 now has native Windows/macOS Electron smoke jobs in CI and uses the
chosen `roland171281/Ledgerhearth` repository URL for clone instructions, CI,
and the update-check default. The repository was renamed while still private;
the owner then approved making it public with the existing customer-specific
authorization example retained. `Hosting` was fast-forwarded into `main`, and
the package and lockfile now report version `2.0.0`. Native Windows and macOS
Electron smoke jobs passed after making the restore-position assertion tolerant
of macOS's one-pixel rounding. The full local `npm test` run passed (243 tests);
GitHub Actions for the merged `2.0.0` head are running.
The preliminary naming review is recorded below. It is not legal clearance;
official register and class-specific similarity review and domain registration
checks remain open.

## Preliminary naming review (2026-12-23)

The web search did not establish whether `Ledgerhearth` is available as a mark
or domain. It did surface nearby uses of “Hearth & Ledger” in bookkeeping and
“Hearth Ledger” for a Valheim guide app. These are leads for comparison, not a
finding of infringement or a substitute for searching official registers.

The product is distributed as software and a self-hosted web service, so Nice
Classes 9 (software) and 42 (software and SaaS services) are initial search
scopes to confirm with counsel. Search the exact and similar forms including
`Ledgerhearth`, `Ledger Hearth`, `Hearth Ledger`, and phonetic/visual variants
in Austria, Germany and EU-wide registers. The official Austrian Office offers
register search and professional similarity search ([see.ip](https://seeip.patentamt.at/en/markesuche),
[search options](https://www.patentamt.at/en/ip-search/trademark-searches));
the DPMA notes that its national register does not provide similarity search
and directs users to EUIPO/WIPO for complete Germany coverage
([DPMA guidance](https://www.dpma.de/recherchieren/schutzrechte-recherchieren/marken-recherchieren)).
EUIPO's search guidance says a no-result report is not exhaustive
([EUIPO availability](https://www.euipo.europa.eu/en/help-centre/tm/faq-search-availability)).

No authoritative registrar result was obtained for a particular TLD. Check
candidate domains such as `.com` and `.eu` directly before choosing or buying;
domain status is independent of trademark availability.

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

- [x] **Phase 2:** Make the existing `roland171281/myTODOs` repository public
      and rename it to `Ledgerhearth`. Clone URLs, CI badge, update-check
      default, Compose and `.env.example` use the new destination. Explicit
      repository configuration continues to take precedence. The owner
      confirmed that the authorization ticket example may remain in history.
- [ ] **Phase 2:** Check candidate domain availability and complete official
      similarity/trademark searches for Austria, Germany and the EU in the
      appropriate goods/services classes. Preliminary web results are not legal
      clearance or an availability finding.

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
- [x] **Phase 2:** Add native Windows/macOS Electron smoke jobs to CI; the
      Linux run still covers the headless path.
- [x] **Phase 2:** Verify browser setting migration, old links, backups and
      rollback; exercise PGlite data restore and PostgreSQL dump verification
      in the existing upgrade tests. A live deployed PostgreSQL upgrade remains
      a deployment check.
- [x] **Phase 2:** Native Windows and macOS Electron smoke jobs pass in GitHub
      Actions, alongside the Linux desktop smoke test.
- [x] **Phase 2:** Set `package.json` and `package-lock.json` to `2.0.0`,
      fast-forward `Hosting` into `main`, and push `main`.
- [ ] **Phase 2:** Complete cross-platform deployment/upgrade checks, including
      a real deployed PostgreSQL upgrade.
