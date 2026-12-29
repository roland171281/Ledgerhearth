# Architecture: Improve Module Names and Responsibilities

Status: OPEN
References: [Architecture](../docs/architecture.md), [AGENTS.md](../AGENTS.md),
[previous refactoring ticket](2026-12-20-refactoring-monolithe.md).
Review baseline: commit `41d3f8e`. This is a brief assessment, not a complete
architecture or security audit.

## Progress (2026-12-29)

- The shared tracked-source inventory is created at
  [`docs/code-quality-inventory.md`](../docs/code-quality-inventory.md) from
  `git ls-files`. It records the base scope/status schema, explicit exclusions,
  and the current first-line header-marker baseline.
- The architecture test now rejects new generic sequential fragment names. Its
  no existing tracked matches remain in the removable-exception list;
  the name guardrail now checks every in-scope file directly.
  Domain numbers remain allowed. Header/JSDoc guardrails are implemented and
  covered by focused tests.
- The shared inventory now includes focused Project Overlay, Task Overlay,
  Task Repository, and Rich Editor responsibility/import/state-lifetime maps.
  The remaining explicit follow-up is the Rich Editor's persistent listener and
  disposer lifecycle. The header-marker scan is not a quality review of
  existing comments.
- The first low-risk pilot removed the rich-editor's two forwarding
  initializers: `init-03.js` → `init-03-main.js` and `init-06.js` →
  `init-06-main.js`. Each wrapper had one importer (`rich-editor.js`) and owned
  no state; the shared `__ctx` is created and owned by `rich-editor.js` for one
  editor instance. The calls remain initialization steps 3 and 6 at their
  original positions relative to surrounding installers. The pilot removed
  only forwarding layers and
  imports the existing implementations directly; it did not refactor the
  context, implementation bodies, or initialization order. Architecture and
  desktop smoke checks passed; the higher-risk editor context remains open.
- A shared fixture now exercises escaped pipes, left/right alignment, and a
  caption through both browser table paste and server Markdown parsing. The
  implementations remain separate because they serve browser ESM and server
  CommonJS contracts. The linked snippet report was reviewed: it leaves parser
  provenance unresolved and recommends checking development/session records
  and seeking legal advice if doubt remains; this slice makes no provenance or
  clearance claim and does not change either parser implementation.
- The pages editor's numbered fragments are now named by responsibility:
  `page-editor-session.js` owns per-widget page selection, save queues and
  revision-conflict handling; `page-collection-actions.js` owns set/create/
  delete actions; `page-editor-mount.js` creates the rail/editor DOM and wires
  its events. `pages-editor.js` is their only importer and owns one `__ctx` per
  factory call. The returned handle and installed listeners retain that state;
  the component has no explicit disposer. The three moved implementation
  bodies are unchanged; only names, exports, imports and module headers changed.
- The task overlay's `task-fn-04.js` is now `task-content-and-comments.js`.
  Its functions render main-task/subtask content, comments, and field values;
  the task-overlay composition root is its only importer. The module's
  implementation body is unchanged; only the filename, installer export,
  import, and module header changed.
- The task overlay's history renderer and revision-preview functions are now
  in `task-history-view.js`; `task-overlay.js` remains its only importer. The
  implementation body is unchanged; only its filename, installer export,
  import, and module header changed.
- The task overlay's build coordinator is now `task-overlay-builder.js`; it
  calls the three existing shell-build installers in the same order. The
  composition root remains its only importer, and its implementation body is
  unchanged apart from the module/export names and header.
- The mixed `task-fn-06.js` module is split by responsibility: `task-trash-modal.js`
  owns the trash listing and purge controls, while `task-overlay.js` owns the
  public `getOverlay`, `setOverlay`, and `addSubtaskToCurrent` callbacks. The
  root already owns overlay composition and initializes the overlay state
  before exposing those callbacks. The moved function bodies and behavior are
  unchanged.
- The task overlay's subtask drag behavior and incremental view synchronization
  are now separate modules, `task-subtask-reordering.js` and
  `task-overlay-sync.js`. `task-overlay.js` installs the reordering helper
  before the synchronizer, preserving the existing dependency through `__ctx`;
  both functions keep their existing bodies.
- The task overlay's open/close/render flow and subtask draft cleanup now live
  in `task-overlay-lifecycle.js`. `task-overlay.js` remains its only importer;
  the moved lifecycle functions are unchanged apart from module/export naming
  and the module header.
- `task-init-01.js` is now `task-overlay-initial-state.js`; its initializer
  initializes the overlay state and history field labels once per factory
  instance. The composition root remains its only caller, with the same call
  position after feature installation.
- The remaining task-overlay builder sequence is mapped before renaming or
  extracting it. `task-overlay-builder.js` creates one local `__lc = { t }`
  per overlay build and calls the three build modules in order. The first
  creates the root/title/list markup and list selector, then records due-field
  elements. The second installs due, priority, project, and owner field
  behavior. The third wires completion/wait controls, tags and the comments,
  history, and backlinks panels, then publishes `overlayDom`. The later steps
  depend on the root and field references established earlier. Callbacks saved
  in `overlayDom` close over `__lc`, so that local state lives as long as the
  built overlay. A future boundary should follow these responsibilities and
  preserve their dependency order rather than preserve three numbered chunks.
- The first mapped builder step is now `task-overlay-shell-and-list-field.js`;
  its exported function creates the root/title/list shell and establishes the
  base list and due-field references for later build steps. The builder calls
  it first as before; its implementation body is unchanged.
- The second build step is now `task-overlay-metadata-fields.js`; it installs
  due, priority, project, and owner controls after the shell/list references
  are available. The builder keeps the same second call position and the
  implementation body is unchanged.
- The third build step is now `task-overlay-status-and-panels.js`; it wires
  completion/wait controls, tags, auxiliary panels, and the final `overlayDom`
  record after the earlier root/field setup. The builder keeps the third call
  position and the implementation body is unchanged.
- The pages repository setup module is now `pages-repo-setup.js` and exports
  `configurePagesRepoContext`. It validates trusted identifiers and the
  required shared authorization methods before repository methods are exposed;
  `pages-repo.js` remains its only caller at the same setup point.
- The pages repository's two operation modules now name their responsibilities:
  `pages-repo-read-and-create.js` owns row projection, shared lookup/access
  helpers, reads, and creation; `pages-repo-mutations.js` owns update, delete,
  and reorder. The bulk current-member owner query moved into the read/create
  module because it projects visible rows. Both installers receive the single
  `__ctx` built by `pages-repo.js`; the mutation installer depends on its query,
  projection, locking, and access helpers. Installer order is unchanged.
- The project repository's lifecycle operations (`reopen`, `archive`, and
  `delete`) now live in `project-lifecycle.js`; member listing, membership
  changes, and share-candidate lookup live in `project-membership.js`. Both
  installers receive the single context from `project-repo.js`, after the
  existing project-operation installer. Authorization helpers and lock order
  are unchanged.
- Project task assignment checks and restore fallback now live in
  `project-task-assignment.js`; project record reads, creation, updates, and
  completion live in `project-records.js`. The assignment installer follows
  the record installer, then lifecycle and membership installers consume the
  shared helpers from that context. All four use one `__ctx`; project/member
  lock order is preserved.
- User persistence methods now have separate account-removal, API-token, and
  preference installers. The user repository composition root installs them
  after the shared account/authentication methods; their transaction and
  membership-lock behavior is unchanged.
- First-user and first-admin creation now live in `user-initial-setup.js`;
  the setup installer runs first so the other account modules can use its
  count and administrator-lock helpers.
- User lookup and credential verification now live in `user-authentication.js`;
  role, active-status, password-reset, and session administration remain in
  `user-account-administration.js`. The administration installer runs first
  because the other account modules consume its shared lock helpers.
- Admin API handling now composes a route dispatcher with focused user and
  system handlers. The outer admin check still runs before either handler, and
  user-route order, backup authorization, request parsing, and audit calls keep
  their prior order.
- Admin policy checks, self-action validation, audit writes, and backup/update
  request validation now live in `admin-route-guards.js`, installed before the
  route dispatcher and operation handlers.
- The selected rich-editor context map is now explicit: `rich-editor.js`
  exports `buildEditor` to `pages-editor.js`, `project-view.js`,
  `project-overlay.js`, `day-view.js`, and `task-overlay.js`. It creates one
  `__ctx` object per editor instance and returns methods that close over it;
  event listeners retain it. Persistent document/window listeners are installed
  by `editor-image-movement.js`, `editor-selection-history.js`,
  `editor-table-resizing.js`, `editor-input-handlers.js`, `fn-highlight.js`, and
  `fn-text-color.js`; there is no editor disposer to remove them. The context
  can therefore outlive its editor DOM, which remains an explicit lifecycle
  issue for follow-up. Core feature installers are merged before initialization;
  Mermaid clipboard/keyboard and code-keyboard installers run after step 3 and
  before step 4. The ordered initialization responsibilities are: step 1,
  editor DOM/refs/serialization/image state; step 2, image movement; step 3,
  selection/history state and table-resize behavior; then the Mermaid/code
  keyboard installers; step 4, menu/command/popup state; step 5, table toolbar
  actions; step 6, table/list/code/menu keyboard handling; step 7, input,
  beforeinput and clipboard-image handling. Current shared-state overlap is
  recorded for follow-up: step 3 initializes history fields used by
  `fn-core-history.js`; table resize state, handle detection, and event
  listeners are now owned together by `editor-table-resizing.js`.
- The editor input initializer is now `editor-input-handlers.js`; it owns
  beforeinput/input, clipboard, paste, and drop handling at the existing
  final initialization step.
- The editor keyboard initializer is now `editor-keyboard-interactions.js`;
  it retains the table, list, code, and menu key handling at initialization
  step 6 after the toolbar actions.
- The editor table and code-language toolbar behavior is now
  `editor-toolbar-actions.js`; it remains in initialization step 5 after
  popup state and before the keyboard interaction module.
- The rich-editor step-4 initializer is now
  `editor-command-and-popup-state.js`; it owns command/menu definitions,
  paste and table popup state, and their handlers. The runtime keeps it
  after the preceding initialization and feature installers.
- The rich-editor image movement initializer is now
  `editor-image-movement.js`; it owns the drag ghost, candidate lifecycle,
  and image-layer repositioning observers. It remains at initialization
  step 2 after the DOM and image state are created.
- The former `init-03-main.js` now has two named responsibilities:
  `editor-selection-history.js` initializes selection/history and editor
  input state, while `editor-table-resizing.js` owns resize state, handle
  detection, and pointer listeners. The runtime installs them consecutively
  after feature methods are composed; history remains installed before resize
  handlers can call it. Their per-editor state remains on the existing
  `__ctx`, and the generic-name exception was removed.
- The single `search_knowledge` MCP definition formerly in
  `definitions-d.js` now lives in `search-tool-definition.js`. The registry
  appends the same definition array in the same position; the legacy generic
  filename exception was removed.
- The task, work-log, diary, and task-comment definitions formerly grouped in
  `definitions-a.js` now live in `task-diary-tool-definitions.js`; the registry
  keeps the same array in the same position and the generic-name exception is
  removed.
- Project and project-page definitions formerly in `definitions-b.js` now live
  in `project-page-tool-definitions.js`; the registry preserves their position
  after task/diary definitions and the legacy generic-name exception is
  removed.
- Project transitions, journal/comment, membership, sharing, and page-order
  definitions formerly grouped in `definitions-c.js` now live in
  `project-workflow-tool-definitions.js`; their registry position is preserved
  and the generic-name exception is removed.
- Task and work-log dispatch formerly named `tool-cases-1.js` is now handled by
  `task-tool-handlers.js` / `handleTaskTool`. Its call remains first in the
  dispatcher chain, before diary and project operations.
- Work-log, diary, comment, and history cases formerly named `tool-cases-2.js`
  now live in `diary-history-tool-handlers.js`; the dispatcher keeps them after
  task handling and before project handling.
- Project and project-page operations formerly named `tool-cases-3.js` now live
  in `project-page-tool-handlers.js` / `handleProjectPageTool`; their dispatch
  position after diary/history handling and before dedicated project mutations
  is unchanged.
- The three state defaults formerly in `day-init-01.js` now live in
  `day-view-initial-state.js` as `initializeDayViewState`; `day-view.js` calls
  it at the same point after composing the rendering functions.
- The `renderDay` factory formerly named `installDayFn01` now lives in
  `day-view-renderer.js` as `installDayViewRenderer`; its four nested render
  initializers still run in order, and the day factory now installs it directly.
- The nested functions formerly grouped in `render-fn-01.js` now live in
  `day-comment-panels.js` / `installDayCommentPanels`; it continues to install
  on the per-render `__lc` before the four ordered render steps.
- The final render step formerly named `render-init-04.js` now lives in
  `day-notes-overlay.js` / `installDayNotesOverlay`, which owns the day-note
  object and notes-overlay controls. It remains last in the render sequence.
- The second render step formerly named `render-init-02.js` now lives in
  `day-activity-sections.js` / `installDayActivitySections`; it still renders
  today's groups, worked-hour totals, and day extras before the picker step.
- The first render step formerly named `render-init-01.js` now lives in
  `day-view-layout.js` / `installDayViewLayout`, which creates the day's
  sections and task-row helpers before the activity-section installer runs.
- The project overlay's sharing dialog and its display synchronization formerly
  grouped in `overlay-fn-04.js` now live in `project-sharing-dialog.js` and
  `project-overlay-view-sync.js`. Their composition order is unchanged, and the
  generic-name exception is removed; member actions and overlay DOM updates
  remain owned by separate named responsibilities.
- The project overlay's description sizing, page-add, and description-mount
  behavior formerly grouped in `build-fn-01.js` now lives in
  `project-overlay-description.js`; the builder installs it at the same point
  before the three ordered DOM/event initialization modules. The generic-name
  exception is removed.
- The project overlay shell markup and its primary title/description/task
  controls formerly initialized in `build-init-01.js` now live in
  `project-overlay-shell.js`. The builder invokes it before the member and task
  picker event installers; its generic-name exception is removed.
- The project overlay's existing-task picker formerly crossed `build-init-02.js`
  and `build-init-03.js`; its task grouping and viewport controls now live in
  `project-overlay-task-picker.js`. The remaining initialization is named
  `project-overlay-actions.js` and `project-overlay-panels.js`, installed in
  their prior order. Both generic-name exceptions are removed.
- The remaining project overlay helper module is now split by responsibility:
  `project-overlay-session.js` owns open/close state and description persistence,
  `project-overlay-members.js` renders member identity/panel content, and
  `project-task-comments.js` owns task-comment counts and inline panels. The
  factory composes these before consumers; the last project-overlay generic
  name exception is removed.
- The rich editor's initial setup formerly grouped in `init-01.js` now separates
  editor DOM/content initialization into `editor-surface.js` and image
  selection/resize overlay setup into `editor-image-selection.js`. Runtime
  invokes them in the original sequence before image movement and selection
  history installers; the final generic-name exception is removed.
- The shared inventory now records the Project Overlay composition root, its
  factory-level `__ctx`, per-build `__lc`, public DOM handle and installer
  dependencies. It also records the Rich Editor public handle/runtime context
  and the remaining listener/disposer lifecycle follow-up.
- The Task Overlay and Task Repository context maps now record their roots,
  factory-level state owners/lifetimes, public boundaries, and ordered installer
  dependencies in the shared inventory. Their current named module structure
  needs no additional split in this slice.
- The tracked generic-name exception list is empty; module-name guardrails,
  selected-area maps, parser contract fixtures, and the reviewed behavior-
  preserving structural slices are complete for this ticket's scope.
- Follow-ups remain explicit: Rich Editor document/window listener disposal has
  no owner/disposer yet and stays open for a separate lifecycle change; the
  browser table-parser provenance review remains unresolved, with no provenance
  or clearance claim and no parser-code change. Documentation/header/JSDoc debt
  remains owned by the separate code-documentation ticket.
- Final verification: `tests/architecture.test.js` (7/7), the relevant project
  overlay E2E suite (4/4), the relevant rich-editor E2E suite (6/6), and
  `npm run test:desktop` passed. `npm test` was attempted but stalled at
  `tests/project-owner-remediation.unit.test.js` (suite 18/44) and was stopped;
  that file passed when run alone under both Node and Electron. The complete
  suite result therefore remains unverified and blocks closing this ticket.
  Diagnose the full-run stall and obtain a successful complete `npm test` run
  before changing the status to DONE.
- The third render step formerly named `render-init-03.js` now lives in
  `day-view-controls.js` / `installDayViewControls`, which owns task/project
  pickers and day navigation between activity rendering and notes-overlay setup.
- Project-overlay context defaults and project-history labels formerly in
  `overlay-init-01.js` now live in `project-overlay-initial-state.js` as
  `initializeProjectOverlayState`, called at the same point after composing the
  overlay feature methods.
- The final project-overlay composition step formerly named `overlay-fn-06.js`
  now lives in `project-overlay-renderer.js` / `installProjectOverlayRenderer`,
  where `renderProjectOverlay` creates or removes the active overlay as before.
- The adjacent DOM-build step formerly named `overlay-fn-05.js` now lives in
  `project-overlay-builder.js` / `installProjectOverlayBuilder`; its nested
  build initializers remain composed before the overlay renderer is installed.
- Project task rows, owner menus, and grouped task rendering formerly named
  `overlay-fn-02.js` now live in `project-overlay-task-list.js` /
  `installProjectOverlayTaskList`, immediately after the shared overlay state
  and comment helpers.
- Project comments and history formerly named `overlay-fn-03.js` now live in
  `project-overlay-journal.js` / `installProjectOverlayJournal`, immediately
  after task-list behavior in the composed overlay context.
- `settings-init-03.js` is now split into tab navigation, appearance
  controls, and account actions modules. They install in the original order
  after the modal shell and system pane; the per-open `__lc` remains owned
  by `openSettingsModal`.
- `settings-init-01.js` is now `settings-modal-shell.js`; it creates the
  modal DOM, close handlers, tab and pane references, and render flags.
  The existing per-open `__lc` still owns those references.
- The account settings initializer for the system tab is now
  `system-settings-pane.js`; it owns lazy rendering and system pane actions.
  `account-modal-controls.js` calls it at the same initialization point.
- The one-line account admin-users initializer is now owned directly by
  `account.js` after the feature installers run. Its numbered forwarding
  module and generic-name exception were removed without changing order.
- Account and settings modal openers now share the cohesive
  `account-modal-controls.js` module. It installs `openSettingsModal`
  before `openAccountModal`, preserving their dependency and behavior.
- The account UI now has named `account-bar.js` and `account-auth-gates.js`
  modules for account-bar rendering and setup/sign-in/password-change gates.
  The public factory continues to compose both through the same per-instance
  context; the extracted function bodies and call order are unchanged.
- The low-coupling theme-token map is explicit: `main.css` is the only importer
  of `themes-a.css` and `themes-b.css`. The first file contains independent
  `warm`, `nord`, `ozean`, and `wald` selectors; the second contains
  `mitternacht`, `rose`, and `contrast`, followed by shared body accent-ring,
  reset, and icon rules. Each selector owns its theme's custom properties under
  `@layer tokens` and shares no mutable state. The split now has one
  `theme-<id>.css` module per selector, imported in the existing order; the
  shared non-theme rules are in the existing `tokens/base.css` module.
- The editor composition boundary now has two roles: `rich-editor.js` retains
  the public `buildEditor` handle API, while
  `rich-editor/editor-runtime.js` owns per-instance context construction,
  feature installation, and ordered initialization. The extracted wiring and
  initialization calls keep their existing order. The context still crosses
  feature installers, and persistent listeners still have no editor disposer;
  lifecycle ownership remains open for a separate follow-up.
- The task repository's former `task-repo-fn-01.js` contained only `getState`,
  which projects visible tasks, worker-owned diary entries, labels, project
  comments, and pages. It is now named `task-state-projection.js`; the only
  importer is the existing `task-repo.js` composition root. The 205-line
  implementation body is unchanged. The separate create/update/delete module,
  restore/purge lifecycle module, and project-assignment adapters are described
  by the subsequent task repository progress entries below.
- The task write module previously named `task-repo-fn-02.js` contains task
  creation, lookup, update, and deletion operations. It is now
  `task-mutations.js`, still installed by the `task-repo.js` composition root;
  its implementation body and task assignment/authorization order are
  unchanged. Restore, purge, and task lock operations are kept together in the
  separate `task-lifecycle.js` module.
- The task lifecycle file's `restoreTaskRevision`, `purgeTask`, and lock
  helpers are now named `task-lifecycle.js` / `installTaskLifecycle`; it remains
  installed by `task-repo.js`, with the same transaction and access-lock order.
- The two project-assignment adapters previously in `task-repo-init-01.js` are
  now fields of the existing `task-repo.js` composition context. This removes
  a forwarding-only init module while keeping `assertAssignable` and
  `assignableProjectId` delegation unchanged. A focused task create/trash-
  restore test exercises both adapter paths.

## Coordination and Scope

This ticket is the architecture track of the code-quality work. The related
[documentation ticket](2026-12-25-code-documentation-standards.md) owns headers,
JSDoc, inline-comment standards, and source-aware size accounting. Keep the
tracks separately reviewable and closable; use one shared, finite inventory so
file scope and exceptions cannot drift between them. Phase 1 of the
documentation ticket owns creation of `docs/code-quality-inventory.md`; this
ticket consumes it and adds architecture detail only for modules selected for
review or refactoring. Every inventory row records the tracked path, source
root/format, maintained and in-scope decision, documentation status, and any
exception/reason. For each selected architecture area, additionally record
responsibility, current importers, shared-state owner/lifetime where applicable,
and target name or boundary. Derive the inventory from `git ls-files`, not
untracked build output. Explicitly decide the scope of tracked
`.github/workflows/ci.yml` and `test-env/*.sh`; do not assume they are excluded
because the current architecture checker skips those directories. Do not treat
this ticket as a full audit of the whole application.

## Problem and Findings

Some large files were split into numbered or lettered fragments. Their names do
not identify their responsibilities and make navigation and changes harder. A
rough search found about 60 JavaScript and CSS files matching these patterns;
this is not a complete inventory.

- **Unclear module names:** Examples include
  `public/js/components/account/settings/settings-init-01.js`,
  `server/repositories/user-repo/user-account-administration.js`, and
  `public/styles/tokens/themes-a.css` / `themes-b.css`. Identify their actual
  responsibilities instead of merely renaming them.
- **Forwarders without an evident responsibility:**
  `public/js/components/rich-editor/init-03.js` and `init-06.js` each forward to
  a `*-main.js` module. Check whether direct imports work or whether a
  documented interface justifies the extra step.
- **Broad shared context and ordering dependencies:**
  `public/js/components/rich-editor.js` registers many feature modules on
  `__ctx` via `Object.assign` and then executes numbered initialization steps.
  Functions, DOM references, and mutable state share that context, making
  ownership, required fields, lifetime, possible name collisions, and ordering
  difficult to follow. Similar wiring exists in
  `server/repositories/task-repo.js`.
- **Separate table parsers:** Browser paste in
  `public/js/components/rich-editor/fn-tables-actions.js` and server parsing in
  `server/services/documents/markdown/parse-table.js` implement Markdown table
  row splitting separately. Compare contracts and edge cases; differences are
  not automatically bugs but can lead to divergent behavior. Separately review
  the origin of the browser implementation in the context of the existing
  [snippet report](../docs/audits/2026-12-25-snippet-scan/REPORT.md); this does
  not establish a copyright infringement.
- **Guardrails:** `tests/architecture.test.js` enforces file sizes but does not
  check meaningful names or responsibilities. Explore detection of new generic
  fragment names without banning meaningful numbers such as versions and
  migration numbers. Size checks must not encourage artificial splitting;
  justify and test any changes to them.

## Approach

1. **Map before moving.** Consume the shared tracked-source inventory created
   by the documentation ticket. Prioritize small areas with clear
   responsibilities and low coupling. Record public imports, shared-state
   ownership/lifetime, initialization dependencies, and target names for each
   selected area before its refactor. Select a low-risk pilot from that map; do
   not start with the broad `rich-editor` or `task-repo` contexts.
2. **Add narrow guardrails.** After capturing current generic-name exceptions,
   reject new sequential fragment names such as `fn-07.js`, `part-b.js`, or
   `themes-c.css`, while allowing domain numbers such as migration IDs and
   protocol versions. Keep this independent of file-size thresholds and test
   both rejected and allowed names. The checker can identify naming patterns;
   reviewers still decide whether a name describes a real responsibility. Do
   not start a structural refactor until the shared inventory, name exceptions,
   header criteria, and corresponding naming/header guardrails are agreed and
   pass their focused checks. The documentation track's size-counter prototype
   may proceed independently; changing the size metric or baseline is not a
   prerequisite for the first behavior-preserving pilot.
3. **Compare parser contracts before parser edits.** Add shared examples for
   escaped pipes, alignment, captions, and other observed edge cases, then
   compare browser paste and server Markdown parsing. Review the browser
   implementation's provenance against the linked snippet report as a separate,
   read-only check. Aim for verified behavior, not mandatory code sharing:
   native browser ESM, server CommonJS, and the no-build constraint may require
   separate implementations.
4. **Refactor one cohesive area at a time.** Document the area's API/state
   boundary and initialization dependency graph first. Preserve public imports
   and behavior; retain compatibility facades only for a real contract. Remove
   forwarding modules only after checking every tracked importer and static
   module reachability. Keep extraction (moved function bodies byte-identical),
   renames/documentation, behavior changes, and CSS layer changes in separate
   reviewable commits. Do not create arbitrary forwarding modules or fragments
   to meet line limits. After the pilot is reviewed, address `rich-editor` and
   `task-repo` as separate, higher-risk areas.
5. **Keep the inventory current.** Record remaining legacy names, shared-context
   fields, and justified facades as explicit removable exceptions with status
   and reason. Update `AGENTS.md` and `docs/architecture.md` with the final
   naming and module-boundary rules in the same documentation phase.

## Acceptance Criteria

- The shared inventory has a common base schema for all tracked candidates and
  states its roots, exclusions, documentation status, and exceptions. Detailed
  responsibility/import/state-owner maps and target structures exist for each
  selected or completed architecture area, not as a full-application audit.
  Remaining areas are explicitly left open rather than implied done.
- Names and responsibilities are clear in completed areas; remaining legacy
  names, shared-context fields, and facades have an owner, reason, and status.
- Public imports and browser, Electron, API, and MCP behavior remain intact.
  There are no unsolicited UI or data-format changes.
- New guardrails have positive and negative tests, including permitted
  domain-specific numbers and inventoried existing exceptions, and do not
  encourage splitting solely to meet line limits.
- Parser edits, if any, preserve the agreed shared examples. Converter changes
  have edge-case tests and golden HTML/Markdown assertions. Browser changes get
  relevant targeted E2E coverage and `npm run test:desktop`; CSS behavior/layer
  changes also verify layers, geometry, stacking, and light/dark themes.
- Each batch runs only the relevant architecture/import and behavior checks;
  run `npm test` at the end of each substantial refactoring phase, not after
  every documentation-only or mechanical step. Review import reachability,
  static serving/MIME, file-size ratchet, and remaining risks where applicable.
