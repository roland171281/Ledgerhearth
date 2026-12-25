# Architecture: Improve Module Names and Responsibilities

Status: OPEN
References: [Architecture](../docs/architecture.md), [AGENTS.md](../AGENTS.md),
[previous refactoring ticket](2026-12-20-refactoring-monolithe.md).
Review baseline: commit `41d3f8e`. This is a brief assessment, not a complete
architecture or security audit.

## Problem and Findings

Some large files were split into numbered or lettered fragments. Their names do
not identify their responsibilities and make navigation and changes harder. A
rough search found about 60 JavaScript and CSS files matching these patterns;
this is not a complete inventory.

- **Unclear module names:** Examples include
  `public/js/components/pages-editor/pages-fn-01.js`,
  `public/js/views/task-overlay/task-fn-04.js`,
  `server/repositories/task-repo/task-repo-fn-01.js`, and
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

1. Inventory affected modules and document actual responsibilities, public
   imports, state, lifetimes, and dependencies for each area. Define a small,
   prioritized target structure with meaningful file names before refactoring.
2. Reorganize by responsibility in small, independently reviewable steps.
   Preserve public imports and behavior; separate renames, extractions, behavior
   changes, and CSS layer adjustments. Retain compatibility facades only when
   they serve a concrete purpose.
3. Compare table parser requirements and behavior using shared examples first.
   Respect browser ESM and server CommonJS without a build step; use a shared
   implementation only if it supports the actual boundaries and runtimes.
4. Update architecture checks and documentation deliberately. Keep exceptions
   for existing names visible and removable; do not allow arbitrary new numbered
   fragments wholesale.

## Acceptance Criteria

- Names and responsibilities are clear in the areas addressed; remaining
  exceptions and context fields are justified and documented.
- Public imports and browser, Electron, API, and MCP behavior remain intact.
  There are no unsolicited UI or data-format changes.
- New guardrails have positive and negative tests, including permitted
  domain-specific numbers and existing exceptions, and do not encourage
  splitting solely to meet line limits.
- Parser and converter changes have edge-case tests and golden HTML/Markdown
  assertions. Browser changes receive targeted E2E tests and
  `npm run test:desktop`; CSS changes also verify layers, geometry, stacking,
  and light and dark themes.
- After each refactoring phase, run targeted tests and `npm test`; review the
  import graph, file-size ratchet, and remaining risks.
