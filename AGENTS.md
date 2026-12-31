# Working on myTODOs Hosting

myTODOs is a multi-user Getting Things Done app with tasks, shared projects and rich-text pages, a diary, and time tracking. The browser, Electron thin client, and MCP clients use the same Node.js HTTP backend. Production uses PostgreSQL. Local development uses embedded PGlite when `DATABASE_URL` is unset. See the [architecture guide](docs/architecture.md), [development guide](docs/development.md), and [setup and test instructions](docs/getting-started.md).

## Engineering rules

- Before editing, inspect the relevant code, tests, and `package.json`; map each requested behavior to the current behavior and affected files. Call out proposed dependencies. If plausible interpretations would change user-visible behavior, ask which one the user intends.
- Solve the agreed problem directly. Keep diffs focused and preserve existing behavior and public imports. Do not remove or change an existing user action, shortcut, API behavior, or output unless requested or necessary for the agreed behavior; state the consequence before implementing a necessary change. Leave unrelated renames, formatting, and refactors for separate changes. Deliver runnable code without placeholders.
- Preserve existing visual styling, layout, theme palettes, interaction behavior, and visibility unless the user explicitly requests that specific change. If fulfilling a request appears to require an additional change in one of these areas, explain the exact consequence and ask before implementing it; do not infer permission from adjacent requests.
- Before choosing a complex solution, weigh its concrete benefit against the added concepts and maintenance cost. Prefer the simplest straightforward solution that meets the requirements and fits the architecture plan. Use abstractions when they clarify real responsibilities or useful reuse; avoid generic frameworks and speculative layers without a demonstrated need. Follow the architecture plan and explain trade-offs when it rules out the simplest local change.
- Reuse existing project utilities, native APIs, and installed libraries. Use established implementations for date math, validation, cryptography, and retries. Add a maintained dependency only when existing options cannot meet the need.
- Give configuration, URLs, and thresholds descriptive names. Read secrets from the environment and keep them out of source control. Validate external input at module boundaries and handle missing values, empty collections, and timeouts with descriptive errors.
- Keep the browser frontend as native ES modules with browser- and Electron-compatible relative imports and no build step. Keep the server on CommonJS. Use modern JavaScript syntax, factory dependency injection, and explicit callbacks. Avoid new `window.*` globals.
- Keep SQL in repositories and domain rules in services. Use authenticated `ctx.userId` for tenant scoping, and use `HttpError` with stable error codes for expected API failures. Keep code comments in English and source UI strings in German, with translations in `public/locales/`.
- Add JSDoc to exported functions and complex data structures. Document parameters, returns, and thrown errors where applicable. Use inline comments to explain business rules, edge cases, and workarounds.

## Module boundaries and size

- Split files by feature or responsibility and keep facades thin. Let composition modules inject dependencies so imports stay acyclic. Give each piece of shared state one owner. Document the fields, owner, and lifecycle of a shared context, and access editor DOM through its agreed interface.
- Design module boundaries around cohesive responsibilities, not line counts or arbitrary chunks. Before a substantial split, identify the purpose of each proposed module and explain how state and dependencies cross its boundary. Prefer a small number of cohesive modules over fragmented files or wrappers that only forward calls without a concrete compatibility or composition purpose.
- Give files and exports descriptive names that identify their responsibility. Do not introduce generic sequential split names such as `fn-01`, `init-03`, `part-b`, or `utils-2`, or rename existing files merely to disguise an arbitrary split. Numbers and letters are acceptable when they have a genuine domain meaning, such as a protocol version or migration number.
- Aim for 150–250 lines for pure helpers, services, and editor feature modules. The practical caps are 300 for pure JavaScript modules, 350 for views and overlays, 400 for CSS feature partials and tests, and 150 for thin facades and entry points. Data dictionaries such as locales are exempt.
- The architecture size check uses Espree for JavaScript and PostCSS for CSS. It excludes only lines wholly covered by comments; blank lines and lines containing code plus comments still count. These parsers are development-only dependencies.
- Treat size as a signal to examine cohesion, not as a reason to split code mechanically. The existing architecture tests still enforce their limits and ratchet; never satisfy them by creating arbitrary chunks, meaningless facades, or an overgrown shared context. If a cohesive design cannot meet the current checks, explain the trade-off and address the checks in a focused change consistent with the task scope instead of disguising the problem.
- Keep the file-size ratchet in `tests/architecture.baseline.json` current. Oversized files may only shrink. Lower the baseline when an oversized file shrinks, and remove its entry once it meets the applicable cap. Keep new files within the caps.
- Keep functions focused and flat. Aim for fewer than 25 lines and use early returns. Reserve functions of up to about 40 lines for cohesive UI or lifecycle work.

## Refactors and verification

- Keep moved function bodies byte-identical during extraction. Limit the extraction diff to wiring, imports, exports, and module headers. Make renames, formatting, and JSDoc changes separately. Isolate CSS layer fixes from JavaScript module splits.
- Temporary extraction steps must lead to a final structure with meaningful names and responsibilities. Do not leave numbered fragments or forwarding-only modules as the end state solely to meet size limits; verify the final structure and imports before reporting completion.
- Maintain the fast and static architecture checks for the file-size ratchet, acyclic browser imports, module reachability with HTTP 200 and JavaScript MIME type, and CSS layer boundaries. Keep CSS rules inside their declared layers and avoid reopening closed layers.
- Add or update the smallest regression test for behavior changes. Reuse shared E2E setup under `tests/helpers/`. Use golden assertions to verify byte-identical HTML and Markdown output when splitting converters.
- For each accepted review finding, verify its triggering scenario and adjacent interaction after the fix. Rerun the relevant tests; add a focused regression test when behavior changed, and record unresolved findings or verification gaps.
- Run targeted tests between extraction steps and `npm test` at the end of each refactor phase. Run `npm run test:desktop` after a browser module split. Verify layout geometry, inset, stacking, and light and dark themes after CSS layer changes.
- Before reporting completion, check imports, error handling, and the full diff against this short map: requirement → current behavior → change → check. Report the checks that ran and any gaps. When sharing changes as code snippets, show the directory layout for multi-file changes and identify each snippet by its path.

## Shared checkouts

- Check Git status before editing. Preserve existing changes and stage only files that belong to your task. Coordinate overlapping edits or conflicting use of a shared test environment.
