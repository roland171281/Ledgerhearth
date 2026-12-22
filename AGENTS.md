# Working on myTODOs Hosting

myTODOs is a multi-user Getting Things Done app with tasks, shared projects and rich-text pages, a diary, and time tracking. The browser, Electron thin client, and MCP clients use the same Node.js HTTP backend. Production uses PostgreSQL. Local development uses embedded PGlite when `DATABASE_URL` is unset. See the [architecture guide](docs/architecture.md), [development guide](docs/development.md), and [setup and test instructions](docs/getting-started.md).

## Engineering rules

- Inspect the relevant code, tests, and `package.json` before editing. Outline the affected files and call out any proposed dependencies. Ask about ambiguity that materially changes the work.
- Solve the requested problem directly. Keep diffs focused and preserve existing behavior and public imports. Leave unrelated renames, formatting, and refactors for separate changes. Deliver runnable code without placeholders.
- Reuse existing project utilities, native APIs, and installed libraries. Use established implementations for date math, validation, cryptography, and retries. Add a maintained dependency only when existing options cannot meet the need.
- Give configuration, URLs, and thresholds descriptive names. Read secrets from the environment and keep them out of source control. Validate external input at module boundaries and handle missing values, empty collections, and timeouts with descriptive errors.
- Keep the browser frontend as native ES modules with browser- and Electron-compatible relative imports and no build step. Keep the server on CommonJS. Use modern JavaScript syntax, factory dependency injection, and explicit callbacks. Avoid new `window.*` globals.
- Keep SQL in repositories and domain rules in services. Use authenticated `ctx.userId` for tenant scoping, and use `HttpError` with stable error codes for expected API failures. Keep code comments in English and source UI strings in German, with translations in `public/locales/`.
- Add JSDoc to exported functions and complex data structures. Document parameters, returns, and thrown errors where applicable. Use inline comments to explain business rules, edge cases, and workarounds.

## Module boundaries and size

- Split files by feature or responsibility and keep facades thin. Let composition modules inject dependencies so imports stay acyclic. Give each piece of shared state one owner. Document the fields, owner, and lifecycle of a shared context, and access editor DOM through its agreed interface.
- Aim for 150–250 lines for pure helpers, services, and editor feature modules. The practical caps are 300 for pure JavaScript modules, 350 for views and overlays, 400 for CSS feature partials and tests, and 150 for thin facades and entry points. Data dictionaries such as locales are exempt.
- Keep the file-size ratchet in `tests/architecture.baseline.json` current. Oversized files may only shrink. Lower the baseline when an oversized file shrinks, and remove its entry once it meets the applicable cap. Keep new files within the caps.
- Keep functions focused and flat. Aim for fewer than 25 lines and use early returns. Reserve functions of up to about 40 lines for cohesive UI or lifecycle work.

## Refactors and verification

- Keep moved function bodies byte-identical during extraction. Limit the extraction diff to wiring, imports, exports, and module headers. Make renames, formatting, and JSDoc changes separately. Isolate CSS layer fixes from JavaScript module splits.
- Maintain the fast and static architecture checks for the file-size ratchet, acyclic browser imports, module reachability with HTTP 200 and JavaScript MIME type, and CSS layer boundaries. Keep CSS rules inside their declared layers and avoid reopening closed layers.
- Add or update the smallest regression test for behavior changes. Reuse shared E2E setup under `tests/helpers/`. Use golden assertions to verify byte-identical HTML and Markdown output when splitting converters.
- Run targeted tests between extraction steps and `npm test` at the end of each refactor phase. Run `npm run test:desktop` after a browser module split. Verify layout geometry, inset, stacking, and light and dark themes after CSS layer changes.
- Before reporting completion, check imports, error handling, and the final diff. Report the checks that ran and any gaps. When sharing changes as code snippets, show the directory layout for multi-file changes and identify each snippet by its path.

## Shared checkouts

- Check Git status before editing. Preserve existing changes and stage only files that belong to your task. Coordinate overlapping edits or conflicting use of a shared test environment.

## Hosting planning and implementation workflow

- For feature work or changes spanning several files, use a Terra planning session as the coordinator when Orca offers `gpt-6.1-terra`. Have it inspect the request, relevant code, and tests, then write a concrete implementation plan before editing.
- Run planned implementation with a Codex worker on `gpt-6-luna` in a child worktree. Give the worker this repository path, the approved plan, applicable acceptance criteria, and instructions to follow this file. Keep concurrent workers in separate worktrees when their edits could overlap.
- The Terra coordinator owns the overall task. It reads the worker's report and diff, checks that the implementation matches the plan, and reports tests and remaining gaps. The worker must not push or merge unless the user explicitly requests it.
- Use the planner/worker split for work that benefits from planning and delegated implementation. For a small, isolated change, an agent may implement it directly.
- Model IDs are Orca provider model IDs. If a requested model or worker workflow is unavailable in the current Orca session, state that clearly and continue with the best available workflow.
