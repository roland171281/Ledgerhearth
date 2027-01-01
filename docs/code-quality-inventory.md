# Code Quality Source Inventory

Status: Phase 1 baseline inventory; per-file factual and usefulness review is pending.

Snapshot: reconciled against the 2026-12-31 merge candidate, including the new project-card layout E2E file in this change. Refresh it whenever a slice adds, removes, or renames a tracked candidate. This inventory is the shared scope ledger for the [module-boundaries ticket](../tickets/2026-12-25-architektur-modulgrenzen.md) and [documentation ticket](../tickets/2026-12-25-code-documentation-standards.md). It records tracked source/config candidates only; new tracked candidates must be added when introduced.

## Scope decisions

- The 456 tracked JavaScript/CSS files in the current architecture checker scope, 22 SQL files, 13 shell files, and 4 YAML files are maintained source/config candidates and in scope for the appropriate documentation review. SQL, shell, and YAML do not gain file-size caps from this inventory.
- `.github/workflows/ci.yml` and all tracked `test-env/*.sh` files are explicitly included: they are maintained CI/test-environment configuration or scripts and support comments.
- The five other tracked JSON files (`.c8-authorization.json`, `.c8rc.json`, `package.json`, `scripts/authorization-coverage-manifest.json`, and `tests/architecture.baseline.json`) are maintained but JSON does not support comments; their relevant contracts need adjacent documentation review, not file headers or new size caps.
- Exclude four `public/vendor/` files as vendored assets, two `public/locales/` files as data dictionaries, two `docs/audits/*/*.json` files as audit sample data, and `package-lock.json` as generated dependency metadata. Vendor exclusion does not permit removing or rewriting upstream license/copyright notices; preserve them, and keep `LICENSE` and `THIRD_PARTY_NOTICES.md` in packaged distributions as `build-win.sh` does. Keep the linked audit report and package manifest as the adjacent human-readable sources where applicable.
- Header-marker status below is a mechanical first-line scan after a shebang and, for JavaScript, `use strict`. It does not certify that a header is factual or useful. The automated JSDoc shape check currently covers named ESM `export function` and `export async function` declarations; other export forms remain explicitly pending manual per-file review. Excluded locale and vendor files are not part of that review.

Counts: 509 tracked candidates; 500 maintained/in-scope files when commentless JSON is included for adjacent-document review; 9 explicit exclusions. Among source formats, the architecture checker currently covers 456 JavaScript/CSS paths. Counts were cross-checked against the full merge candidate and the architecture checker scope.

## Tracked candidates

| Path | Root | Format | Scope decision | Initial documentation status | JSDoc/API status |
| --- | --- | --- | --- | --- | --- |
| `.c8-authorization.json` | `repository root` | JSON | Maintained, commentless config/data; adjacent-doc review in scope | Commentless format; adjacent-doc review pending | Not applicable; adjacent-doc review pending |
| `.c8rc.json` | `repository root` | JSON | Maintained, commentless config/data; adjacent-doc review in scope | Commentless format; adjacent-doc review pending | Not applicable; adjacent-doc review pending |
| `.github/workflows/ci.yml` | `.github` | YAML | Maintained source; in scope | No leading comment marker; review pending | Not applicable |
| `build-win.sh` | `repository root` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `deploy/traefik-dynamic.example.yml` | `deploy` | YAML | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `desktop/config.js` | `desktop` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `desktop/ipc.js` | `desktop` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `desktop/main.js` | `desktop` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `desktop/preload.js` | `desktop` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `desktop/window.js` | `desktop` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `docs/audits/2026-12-25-snippet-scan/github-comparisons.json` | `docs` | JSON | Excluded: audit sample/data records; linked report is adjacent documentation | Not applicable; see exclusion reason | Not applicable |
| `docs/audits/2026-12-25-snippet-scan/github-samples.json` | `docs` | JSON | Excluded: audit sample/data records; linked report is adjacent documentation | Not applicable; see exclusion reason | Not applicable |
| `main.js` | `repository root` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `mcp-server.js` | `repository root` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/client.js` | `mcp` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `mcp/http.js` | `mcp` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `mcp/server.js` | `mcp` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `mcp/tools.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/task-diary-tool-definitions.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/project-page-tool-definitions.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/project-workflow-tool-definitions.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/search-tool-definition.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/handlers.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/helpers.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/project-handlers.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/search-handler.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/task-tool-handlers.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/diary-history-tool-handlers.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `mcp/tools/project-page-tool-handlers.js` | `mcp` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `package-lock.json` | `repository root` | JSON | Excluded: generated dependency lockfile | Not applicable; see exclusion reason | Not applicable |
| `package.json` | `repository root` | JSON | Maintained, commentless config/data; adjacent-doc review in scope | Commentless format; adjacent-doc review pending | Not applicable; adjacent-doc review pending |
| `podman-compose.yml` | `repository root` | YAML | Maintained source; in scope | No leading comment marker; review pending | Not applicable |
| `public/js/app/constants.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/app/data.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/app/filter-state.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/app/init.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/app/shortcuts.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/account-auth-gates.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/account-bar.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/account-modal-controls.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/settings/settings-modal-shell.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/settings/settings-account-actions.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/settings/settings-appearance-controls.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/settings/settings-tab-navigation.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/settings/system-settings-pane.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/account/settings/system-pane-html.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/admin-users.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/backlinks-panel.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/calendar-mode.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/command-palette-list.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/command-palette.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/comment-edit.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/content-search-filters.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/drag-drop.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/drag-state.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/due-badge.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/field-select.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/filter-bar.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/modals.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/overlay-section-tabs.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/pages-editor.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/pages-editor/page-collection-actions.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/pages-editor/page-editor-drag-events.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/pages-editor/page-editor-mount.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/pages-editor/page-editor-session.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/code-keyboard.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-image-selection.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-helpers.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-surface.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-runtime.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-apply-block.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-blocks.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-code-bar.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-core-history.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-formatting.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-highlight.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-images.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-inline-code.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-inline-format.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-internal-links.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-link-dialog.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-links.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-lists.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-math-bar.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-math-clipboard.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-math-core.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-math-typing.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-menu-bubble.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-paste-bar.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-tables-actions.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-tables-select.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-tables-structure.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-tables-ui.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/fn-text-color.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-image-movement.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-selection-history.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-table-resizing.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-command-and-popup-state.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-toolbar-actions.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-keyboard-interactions.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/editor-input-handlers.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/internal-links.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/link-target-tree.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/math-dom.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/menu-position.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/mermaid-clipboard.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/mermaid-config.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/mermaid-keyboard.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/mermaid-modal.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/mermaid-preview.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/mermaid-render.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/mermaid-selection.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/paste-sanitizer.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/screenshot.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/rich-editor/syntax-highlight.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/shortcut-help.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/sidebar.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/tag-editor.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/task-row.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/components/tooltip.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/api.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/core/dates.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/due-date.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/core/font-size.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/format.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/history-diff.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/i18n.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/core/icons.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/overlay-stack.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/core/prefs.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/sort.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/state.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/core/task-store.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/core/themes.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/core/today.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/main.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day-view.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day/day-view-renderer.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day/day-view-initial-state.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day/helpers.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day/render/day-comment-panels.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day/render/day-view-layout.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day/render/day-activity-sections.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day/render/day-view-controls.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/day/render/day-notes-overlay.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/list-view.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/views/overview-view.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-task-list.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-journal.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-view-sync.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-description.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-shell.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-actions.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-session.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-members.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-panels.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-task-picker.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-task-comments.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-sharing-dialog.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-builder.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-renderer.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-overlay-initial-state.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-view.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/views/tags-view.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/build/task-overlay-shell-and-list-field.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/build/task-overlay-metadata-fields.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/build/task-overlay-status-and-panels.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/task-content-and-comments.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/task-history-view.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/task-overlay-builder.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/task-overlay-initial-state.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/task-overlay-lifecycle.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/task-overlay-sync.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/task-subtask-reordering.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/task-overlay/task-trash-modal.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/week-view.js` | `public` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `public/locales/de.js` | `public` | JavaScript | Excluded: locale data dictionaries | Not applicable; see exclusion reason | Not applicable |
| `public/locales/en.js` | `public` | JavaScript | Excluded: locale data dictionaries | Not applicable; see exclusion reason | Not applicable |
| `public/styles/base.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/code-highlight.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/detail.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/editor-math.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/editor.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/links.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/mermaid.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/palette-help.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/tables-callouts.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/components/tags.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/layout/main.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/layout/sidebar-meta.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/layout/sidebar.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/main.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/overlays/account.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/overlays/admin.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/overlays/history.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/overlays/week.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/tokens/base.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/tokens/theme-contrast.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/tokens/theme-mitternacht.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/tokens/theme-nord.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/tokens/theme-ozean.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/tokens/theme-rose.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/tokens/theme-wald.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/tokens/theme-warm.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/views/day-notes.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/views/day.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/views/diary-controls.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/views/diary.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/views/project-base.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/views/project-description.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/views/project-sharing.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/styles/views/project-tasks.css` | `public` | CSS | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `public/vendor/katex/katex.min.css` | `public` | CSS | Excluded: vendored third-party assets | Not applicable; see exclusion reason | Not applicable |
| `public/vendor/katex/katex.min.js` | `public` | JavaScript | Excluded: vendored third-party assets | Not applicable; see exclusion reason | Not applicable |
| `public/vendor/mermaid/mermaid.min.js` | `public` | JavaScript | Excluded: vendored third-party assets | Not applicable; see exclusion reason | Not applicable |
| `public/vendor/svg-pan-zoom/svg-pan-zoom.min.js` | `public` | JavaScript | Excluded: vendored third-party assets | Not applicable; see exclusion reason | Not applicable |
| `scripts/authorization-coverage-manifest.json` | `scripts` | JSON | Maintained, commentless config/data; adjacent-doc review in scope | Commentless format; adjacent-doc review pending | Not applicable; adjacent-doc review pending |
| `scripts/authorization-coverage.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/backfill-links.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/check-coverage.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/comment-aware-line-count.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/create-user.js` | `scripts` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `scripts/install-upgrade-helper.sh` | `scripts` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `scripts/migrate-json-to-pg.js` | `scripts` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `scripts/project-owner-remediation.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/remediate-project-owners.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/run-authorization-postgres.sh` | `scripts` | Shell | Maintained source; in scope | No leading comment marker; review pending | Not applicable |
| `scripts/run-coverage.sh` | `scripts` | Shell | Maintained source; in scope | No leading comment marker; review pending | Not applicable |
| `scripts/run-tests.sh` | `scripts` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `scripts/seed-test-data.js` | `scripts` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `scripts/source-documentation-checks.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/upgrade-helper.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/upgrade.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/upgrade.sh` | `scripts` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `scripts/upgrade/apply.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/upgrade/backup.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/upgrade/cli.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/upgrade/service.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `scripts/upgrade/shared.js` | `scripts` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/app.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/auth.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/auth/middleware.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/auth/password.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/auth/rate-limit.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/auth/session.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/config/env.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/db.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/db/client.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/db/migrations/001_init.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/002_priority_invert.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/003_user_locale.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/004_user_prefs.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/005_theme_unset.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/006_user_admin.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/007_user_font_size.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/008_app_meta.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/009_projects.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/010_project_description.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/011_project_journal.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/012_project_sharing.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/013_worklog_history.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/014_project_time.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/015_project_pages.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/016_project_attachments.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/017_project_document_format.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/018_typed_links.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/019_search_documents.sql` | `server` | SQL | Maintained source; in scope | No leading comment marker; review pending | Not applicable |
| `server/db/migrations/020_task_history_order.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/021_task_attachment_lifecycle.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/022_attachment_url_rotation.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/db/migrations/023_task_scoped_labels.sql` | `server` | SQL | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `server/db/migrations/024_project_description_attachments.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/db/migrator.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/domain.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/errors.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/http.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/index.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/attachment-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/audit-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/comment-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/diary-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/history-document-projection.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/history-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/membership-lock.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/pages-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/pages-repo/pages-repo-mutations.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/pages-repo/pages-repo-read-and-create.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/pages-repo/pages-repo-setup.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/project-journal-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/project-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/project-repo/project-records.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/project-repo/project-lifecycle.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/project-repo/project-membership.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/project-repo/project-task-assignment.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/search-repo.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/subtask-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/tag-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/task-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/task-repo/task-state-projection.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/task-repo/task-mutations.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/task-repo/task-lifecycle.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/user-repo.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/repositories/user-repo/user-account-administration.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/user-repo/user-account-removal.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/user-repo/user-api-tokens.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/user-repo/user-authentication.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/user-repo/user-initial-setup.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/repositories/user-repo/user-preferences.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/router.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/admin-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/admin/admin-route-dispatcher.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/routes/admin/admin-route-guards.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/routes/admin/admin-system-routes.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/routes/admin/admin-user-routes.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/routes/attachment-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/auth-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/diary-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/history-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/link-routes.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/routes/pages-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/project-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/search-routes.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/routes/state-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/tag-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/routes/task-routes.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/services/document-preservation.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/html.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/services/documents/html/blocks.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/html/inline.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/html/render.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/html/util.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/index.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/services/documents/internal-links.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/markdown.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/services/documents/markdown/inline.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/markdown/parse-block-core.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/markdown/parse-table.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/markdown/render.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/schema.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/schema/blocks.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/schema/inline.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/schema/tables.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/documents/schema/util.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/history-service.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/link-service.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/link-service/link-service-core.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/link-service/link-service-queries.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/project-access.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/sse-hub.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/settings.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/sse.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/store.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/system-status.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/update-check.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/upgrade-client.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `server/version.js` | `server` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `start-server.sh` | `repository root` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `start.sh` | `repository root` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `test-env/compose.postgres.yml` | `test-env` | YAML | Maintained source; in scope | No leading comment marker; review pending | Not applicable |
| `test-env/reset.sh` | `test-env` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `test-env/start-pglite.sh` | `test-env` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `test-env/start-postgres.sh` | `test-env` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `test-env/status.sh` | `test-env` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `test-env/stop.sh` | `test-env` | Shell | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable |
| `tests/admin-policy.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.admin.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.attachments.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.auth.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.day-extras.authorization.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.document-format.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.document-link-projection.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.history.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.links.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.misc.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.project-comments.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.project-lifecycle-authorization.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.project-management-authorization.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.project-page-order-authorization.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.project-page-read-policy.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.project-sharing.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.projects.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.search.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.setup-race.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.system.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.tags.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.task-assignment.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.task-capabilities.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.task-owner-capabilities.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.task-restore-ownership.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/api.tasks.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.version.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/api.work-log-authorization.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/architecture.baseline.json` | `tests` | JSON | Maintained, commentless config/data; adjacent-doc review in scope | Commentless format; adjacent-doc review pending | Not applicable; adjacent-doc review pending |
| `tests/architecture.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/attachment-repository.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/auth-boundary.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/auth.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/authorization-account-owner-postgres.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/authorization-coverage.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/authorization-postgres.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/authorization-setup-postgres.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/browser-coverage.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/comment-aware-line-count.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/config-env.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/db.migrator.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/desktop.smoke.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/diary-authorization.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/document-preservation.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/documents.blocks.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/documents.links.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/documents.markdown-tables.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/documents.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/due-date.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/font-size.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/fixtures/markdown-table-contract.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Not applicable; fixture data |
| `tests/helpers/authorization-postgres-attachment-races.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/authorization-postgres-deactivation-project-races.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/authorization-postgres-deactivation-race-utils.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/authorization-postgres-deactivation-races.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/authorization-postgres-deactivation-task-races.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/authorization-postgres-project-races.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/authorization-postgres-resource-races.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/browser-coverage.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/e2e-ui.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/project-layout-e2e.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/regressions-e2e.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/helpers/test-server.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/history-repository-policy.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/i18n.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/link-service-policy.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/mcp.authorization-matrix.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/mcp.http.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/mcp.projects.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/mcp.search.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/mcp.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/migration.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/pages-policy.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/pages-task-authorization.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/policy-dependency-validation.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/project-access-matrix.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/project-access.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/project-journal-authorization.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/project-lifecycle-authorization.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/project-owner-remediation.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/project-repo-assignment.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/regressions.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/regressions.hours-media.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/regressions.keyboard-due.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/repository-authorization.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/server-startup.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/settings.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/source-documentation-checks.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/sse.api.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/sse.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/store.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/system-status.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/task-assignment-policy.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/task-owner-policy.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/task-routes-worklog-policy.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/themes.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/today.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/ui.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-block-cleanup.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-callouts.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-code-highlight.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-formatting.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-inline-code.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-integration.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-math-pages.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-math.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-menu-overlay.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-mermaid.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor-tables.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.editor.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.heute-projects.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.interactions.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.links.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.pages.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.project-comments.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.project-layout.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.project-picker.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.projects.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.search.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.static.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/ui.views.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.week.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/update-check.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/upgrade-client.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/upgrade-helper.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/upgrade.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | No leading comment marker; review pending | Export/JSDoc review pending |
| `tests/user-account-policy.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |

## Candidates added in the 2026-12-31 merge candidate

| Path | Root | Format | Scope decision | Initial documentation status | JSDoc/API status |
| --- | --- | --- | --- | --- | --- |
| `public/js/components/content-search-controller.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/pages-editor/page-drag-diagnostics.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/components/pages-editor/page-order-actions.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-description-outline.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `public/js/views/project-overlay/project-description-search.js` | `public` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/db/migrations/025_attachment_image_dimensions.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `server/services/image-dimensions.js` | `server` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/content-search-controller.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/image-dimensions-migration.unit.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.image-layout.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.project-card-layout.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.project-outline.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.project-page-creation.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |
| `tests/ui.project-page-reorder.e2e.test.js` | `tests` | JavaScript | Maintained source; in scope | Leading comment marker found; factual/usefulness review pending | Export/JSDoc review pending |

## Existing generic-name exceptions

No tracked path currently matches the guardrail patterns; `tests/architecture.baseline.json` records an empty exception list.

## Per-area architecture detail

The base table above intentionally does not claim a whole-application architecture audit. For each area selected by the module-boundaries ticket, add a focused subsection recording its responsibility, current importers/public contract, shared-state owner and lifetime, initialization dependencies, target names/boundaries, and remaining exceptions. Mark that subsection complete only after the relevant review and checks.

### Project overlay

- `project-view.js` re-exports `createProjectOverlay`; `main.js` is its caller.
  `project-overlay.js` owns composition and the public overlay API, and registers
  the base project overlay with `overlay-stack.js`.
- `createProjectOverlay` creates one `__ctx` per factory instance. The root
  composition owns that object and its shared state, and the returned API and
  installer closures retain it. `project-overlay-initial-state.js` initializes
  `openId`, the current DOM handle, description save queue/timer, collapsed
  flags, task-comment visibility, owner colors, and project-history labels.
- `project-overlay-builder.js` creates one `__lc` per rendered project overlay.
  It owns the root and element references, description editor, page editor,
  task picker state and backlinks. The published `dom` handle exposes page
  flushing/switching, description sync, active-page lookup, and backlinks; the
  renderer removes the DOM root and clears `__ctx.dom` when the overlay closes.
  The factory context remains alive for the lifetime of the factory instance.
- The named installers divide session/description persistence, member panel
  rendering, task comments, task-list behavior, project journal, sharing dialog,
  display synchronization, description/page editor behavior, shell controls,
  overlay actions, task picker, auxiliary panels, and rendering. Their order in
  `project-overlay.js` and `project-overlay-builder.js` supplies methods before
  their consumers use them. The generic-name exception list is empty.

### Rich editor

- `rich-editor.js` owns the public `buildEditor` handle and imports the runtime.
  The five current host importers are `pages-editor.js`, `project-view.js`,
  `project-overlay.js`, `day-view.js`, and `task-overlay.js`.
- `editor-runtime.js` creates one `__ctx` per editor instance, merges feature
  installers, and owns initialization order. `editor-surface.js` creates the
  DOM, refs, canonical HTML helpers, and initial content; then
  `editor-image-selection.js` installs image-selection/resize state, before
  image movement and selection/history installers. Later popup, toolbar,
  keyboard, and input modules keep their documented runtime order.
- The returned editor handle and installed callbacks retain `__ctx`. The
  project has no editor disposer; persistent document/window listeners and
  context lifetime beyond removed editor DOM remain an explicit follow-up.

### Task overlay

- `main.js` is the current caller of `createTaskOverlay` in
  `task-overlay.js`. The root owns the public overlay API, installer order, and
  registration of the base task overlay with `overlay-stack.js`.
- The factory creates one `__ctx` and `initializeTaskOverlayState` owns the
  overlay selection and current DOM handle. Installer closures retain that
  context for the factory lifetime. `task-overlay-builder.js` creates one
  `__lc` per build; it owns the root/element refs and exposes the DOM callbacks
  consumed by the renderer. The renderer removes the root and clears the DOM
  handle when the overlay closes.
- The named modules own lifecycle, shell/fields, subtask reordering, incremental
  sync, task content/comments, history view, and trash modal behavior. The root
  installs them in that dependency order before initializing state. No generic
  sequential fragment exceptions remain in this area.

### Task repository

- `server/store.js` is the only production constructor caller of `createTaskRepo`
  in `server/repositories/task-repo.js`; unit tests also instantiate it directly
  for isolated repository checks. The factory owns one `__ctx` for the
  store's lifetime and exposes task state, mutations, revision restore/purge,
  and `lockTaskAccessTx`; `store.js` passes the lock method to subtask, comment,
  diary, and attachment repositories.
- Context inputs are grouped by responsibility: database and history/tag/page/
  link/preservation collaborators; project assignment guards and shared access
  predicates/locks; domain constants and normalizers; history projection and
  error helpers. The factory owns the two project-guard adapters and the
  `projectNote` projection callback.
- `installTaskStateProjection` runs first and publishes `getState`;
  `installTaskMutations` then publishes task reads/writes and uses the projection
  helper; `installTaskLifecycle` runs last and publishes restore/purge plus the
  access-lock method. The context is shared across these installers and is not
  exported. The public method object is the boundary; no task-repository
  numbered fragments remain.

## Inventory maintenance

- Add a tracked candidate when it enters a maintained source root; classify generated/vendor/data/commentless formats explicitly rather than silently omitting them.
- When a header is reviewed and enforced, remove the path from `tests/architecture.baseline.json` `existingFiles` in the same batch. Record any path still exempted from automated enforcement with a reason and status; do not mark it complete until its header/API is manually reviewed or an approved adjacent-documentation exception is documented.
- When a selected architecture area changes, update only its detailed subsection and keep the base scope/status fields synchronized.
