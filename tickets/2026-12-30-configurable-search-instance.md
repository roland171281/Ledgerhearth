# One Configurable Search Instance

Status: DONE
Related: [Search-Feel](2026-12-18-search-feel.md),
[Document Format, Search & MCP](2026-12-18-document-format-search-mcp-knowledge.md),
[Project Description Outline](2026-12-30-project-description-outline.md).

## Problem

The app already has a central content-search path: the command palette calls
`api.searchContent` with optional type and project filters. The inline project
description search now uses that API too, but its debounce, request lifecycle,
result-state handling, rendering adapter, and navigation are still separate
from the command-palette implementation. Without a shared configurable search
controller, future entry points can drift in cancellation, errors, counts,
keyboard behavior, and result semantics.

## Goal

Provide one reusable, configurable content-search instance for app search
entry points. A caller supplies its scope, allowed content types, result
presentation, and navigation callback; query execution and result semantics
remain shared. The project description toolbar is one configured entry point,
not a separate search implementation.

## Scope

- Inspect the current command-palette search controller, `api.searchContent`,
  project scoping, indexed project descriptions/pages, snippets, and result
  navigation before changing boundaries.
- Reuse a central search controller backed by `api.searchContent` for the
  command palette and inline description search. Configure the inline entry
  for the open project and project-description/page content types.
- Keep the requested toolbar input and grouped result list beneath it. The
  inline presentation may differ from the command palette, but it must consume
  the same query results and shared search behavior.
- Clicking a page result opens/selects that page. Preserve a clear route to the
  existing project-wide command-palette search and its supported result types.
- Define shared behavior for debounce, stale requests, clearing, no results,
  keyboard interaction, focus, accessible result counts, and request errors.
- Keep project permission filtering server-side. Do not perform a full
  client-side scan of project state as a substitute for the search endpoint.
- Avoid introducing a generic search framework. Extract only the shared
  controller/state that has concrete reuse between the palette and inline
  entry points; keep each view's rendering and navigation adapter explicit.

## Acceptance criteria

- [x] Search entry points use one shared query/controller contract and the
      central `api.searchContent` path; no parallel query lifecycle or
      description-only matching algorithm remains.
- [x] The project description search is configured to search the current
      project's description and every project page, with results grouped by
      source page and navigable to that page.
- [x] The command palette continues to support its global and project-scoped
      search modes, filters, counts, keyboard navigation, and result actions.
- [x] Search scope, allowed content types, and result navigation are explicit
      configuration, not hidden global state or duplicated per-view logic.
- [x] Empty query, no results, errors, rapid query changes, page switching,
      clear, Escape, and keyboard result activation have focused tests.
- [x] Private projects and pages remain absent from results for users without
      access; result counts reveal no inaccessible content.
- [x] Existing project-scoped search E2E coverage and new inline-search E2E
      coverage pass, along with targeted architecture checks.

## Completed implementation

- Added one shared debounced request controller for the command palette and
  project-description search. Both cancel stale work and use the same result
  and error callbacks.
- The inline adapter scopes requests to the open project and both project and
  project-page content. Results distinguish title-only matches, group by source
  page, and load additional batches when more than 50 matches exist.
- Mixed title/body queries keep a matching body snippet; keyboard focus stays
  on the load-more action during loading and moves to the first newly loaded
  result when the final batch completes.
- Kept the project-wide palette action in the project menu.

## Verification

- [x] Unit tests for shared query lifecycle and configuration.
- [x] E2E tests for command-palette and inline project-description entry
      points, including grouped results across multiple pages and pagination.
- [x] API/search authorization regression tests for project scope.
- [x] Architecture checks verify one shared search implementation and no
      unnecessary abstraction layer.

Executed checks: `node --test tests/content-search-controller.unit.test.js`,
`node --test tests/api.search.test.js`, `node --test tests/ui.project-outline.e2e.test.js`,
`node --test tests/ui.search.e2e.test.js`, and `node --test tests/architecture.test.js`.
