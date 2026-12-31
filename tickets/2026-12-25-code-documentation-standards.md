# Establish Consistent and Useful Code Documentation

Status: OPEN
References: [AGENTS.md](../AGENTS.md), [Architecture](../docs/architecture.md),
[Module boundaries ticket](2026-12-25-architektur-modulgrenzen.md).

## Problem and Goal

Code documentation and file headers are inconsistent. The architecture check
currently counts every physical line against file-size limits and checks only
whether new files have a leading comment, not whether that comment is useful.
Document every in-scope, maintained code file consistently and accurately, and
exclude comment-only lines from file-size limits without hiding code.

## Coordination and Scope

This ticket is the documentation and size-accounting track of the code-quality
work. The related
[module-boundaries ticket](2026-12-25-architektur-modulgrenzen.md) owns module
names, boundaries, and refactoring. Keep both tracks separately reviewable and
closable, using the shared finite tracked-source inventory this ticket produces
in Phase 1 at `docs/code-quality-inventory.md`. Every base row records the
tracked path, source root/format, maintained and in-scope decision,
documentation status, and any exception/reason. The architecture ticket adds
responsibility/importer/shared-state/target details only for areas selected for
architecture review or refactoring. Use `git ls-files` so ignored build output
cannot silently expand scope. Inventory tracked `.github/workflows/ci.yml` and
`test-env/*.sh` explicitly and decide/document their inclusion rather than
assuming the current architecture check's directory exclusions settle it.
Generated/vendor content, locale/data dictionaries, and commentless formats
need an explicit exclusion or adjacent-documentation entry. Preserve license
notices and required interpreter/strict-mode directives.

## Progress (2026-12-29)

- Phase 1's shared inventory exists at
  [`docs/code-quality-inventory.md`](../docs/code-quality-inventory.md): 494
  tracked candidates, 485 maintained/in-scope entries including five
  commentless JSON configurations for adjacent-document review, and nine
  explicit vendor/locale/audit-data/lockfile exclusions. The 441 JavaScript/CSS
  files in the current architecture checker scope are identified.
- Header-marker presence is only a mechanical baseline. Factual/usefulness and
  JSDoc/API review remain pending; inventory creation does not claim their
  completion.
- A separate line-count prototype uses pinned development-only Espree and
  PostCSS parsers with focused fixtures. Terra and Research_OpenCode reviewed
  the prototype; a CSS comment-range boundary issue was fixed with an adjacent
  code regression fixture. Production limits and the architecture baseline
  still use the existing metric pending a separate integration change.
- The prototype adds two development-only parser dependencies: Espree 10.4.0
  (BSD-2-Clause, Node `^18.18.0 || ^20.9.0 || >=21.1.0`) and PostCSS 8.5.35
  (MIT). This adds two packages to dependency maintenance and install time, but
  no production runtime dependency. Neither parser was already installed, and
  a regex or hand-written scanner cannot reliably distinguish comment markers
  from strings, template literals, regex literals, and CSS values without
  recreating language lexers; the focused parser prototype establishes that
  existing tooling was insufficient for the required semantics.
- The bounded header/JSDoc checker now handles shebangs, `use strict`, leading
  license/comment blocks, and named ESM `export function` / `export async
  function` declarations. Other ESM/CJS export forms remain explicitly pending
  manual review in the shared inventory; shape checks do not certify content.
- The comment-aware size metric is integrated in the architecture ratchet and
  documented in `AGENTS.md` and `docs/architecture.md`; the empty legacy size
  baseline was re-evaluated with the new metric.

## Progress (2026-12-31)

- The shared inventory was reconciled with the pending merge candidate and the
  new project-card layout test. It now includes all 507 candidates, 498
  maintained/in-scope entries, nine explicit exclusions, and 454 JavaScript/CSS
  paths in the architecture checker scope.
- The ticket remains open: factual/usefulness and manual JSDoc/API review are
  still pending for the documented inventory entries.

## Scope and Standards

- Inventory maintained JavaScript, CSS, SQL, shell, and relevant configuration
  files. Explicitly document exclusions for third-party or vendored material,
  generated files, data dictionaries, and formats that do not support comments;
  preserve all existing license notices. Use suitable adjacent documentation
  where a format cannot carry comments.
- Establish a concise header format appropriate to each file type. Document its
  purpose, where it is used or how it is invoked, key behavior, and relevant
  constraints or side effects. Include fields only when applicable and describe
  the actual file; do not invent facts, authors, or dates. Account for shebangs,
  `use strict`, and required license headers.
- Use English for documentation, tickets, file headers, JSDoc, and code
  comments. UI source strings remain German with translations in `public/locales/`.
- Document exported functions with applicable parameters, returns, and thrown
  errors. Describe owners, interfaces, and lifetimes of complex shared state.
  Inline comments should explain business rules, edge cases, and why a non-obvious
  decision exists. Thorough means sufficient to understand the file, not a quota
  of comments or repetition of obvious code.

## Line Counting and Guardrails

- Change file-size checks so comment-only lines do not count. A line containing
  code and a comment still counts. Keep blank lines counted as before unless a
  separate change explicitly revises that policy.
- Correctly identify language-specific comments, including multiline comments,
  without treating markers inside strings, template literals, regular-expression
  literals, or CSS values as comments. First prototype the counter and language
  fixtures independently from refactors. This changes counting only for formats
  already governed by `tests/architecture.test.js`'s size ratchet (currently
  JavaScript and CSS); the broader SQL, shell, and configuration inventory is
  for documentation status and exceptions, not new size limits. Inspect the
  existing toolchain; this repository currently has no dedicated source parser
  dependency. Do not use comment-marker regex stripping as a substitute for
  lexical handling. Add a maintained parser dependency only when a tested
  prototype shows it is needed and its runtime/license/maintenance cost is
  documented. If the agreed semantics cannot be implemented reliably for a
  ratcheted format, record that limitation and revise scope/rules explicitly
  rather than silently miscounting it.
- Recalculate and review the architecture baseline atomically with the new
  counting rule. Keep blank lines and mixed code/comment lines counted as
  specified. Document the changed metric in both `AGENTS.md` and
  `docs/architecture.md`. Size remains a cohesion signal and must not encourage
  arbitrary fragments or forwarding-only modules.
- Extend the header/JSDoc checker in bounded stages. Tests must cover shebangs,
  `use strict`, license headers, `export function`, `export async function`,
  and every additional ESM/CJS export form the checker claims to support. For
  forms it does not yet inspect (including `export const`, export lists,
  `module.exports`, or `exports.name`), keep an explicit per-file inventory
  status and review exported functions manually; never count an uninspected
  form as automatically covered. Use `git ls-files` plus the shared inventory
  for a finite scope. When a file's header has been reviewed and the automated
  check covers it, remove that path from
  `tests/architecture.baseline.json`'s `existingFiles` in the same batch so the
  check begins enforcing it. Keep any still-uncovered path explicitly marked
  with reason/status in the shared inventory; it cannot be claimed complete or
  hidden indefinitely by `existingFiles`. Shape/presence can be automated,
  while file-specific accuracy and usefulness remain review criteria.

## Phases

1. Produce `docs/code-quality-inventory.md`, the shared tracked-source inventory,
   with one base-schema row per tracked candidate: path, source root/format,
   maintained/in-scope decision, documentation status, and exception/reason.
   Explicitly decide whether `.github/workflows/ci.yml` and tracked
   `test-env/*.sh` are in scope. Record license and commentless-format notes.
   Validate the concise format on representative browser ESM, server CommonJS,
   CSS, SQL, shell, and comment-capable configuration files. Respect shebangs,
   `use strict`, and license headers.
2. Prototype source-aware line counting and positive/negative fixtures separately
   from structural edits for the ratcheted JavaScript and CSS formats. Cover
   comment-only and mixed lines, multiline comments, blanks, LF/CRLF, strings,
   template literals, regex literals, and CSS values. Decide whether existing
   capabilities suffice before considering a dependency. Do not add size caps
   for SQL, shell, or configuration as part of this ticket.
3. Implement and test the agreed header checks in a focused change. This and
   the module-naming guardrail are gates for the architecture ticket's first
   structural pilot; the size-counter prototype or metric change is not. Keep
   header shape checks separate from reviewer assessment of usefulness.
4. Implement the agreed counter and its fixtures in a separate focused change;
   update the baseline once, with the documented metric. Do not bundle this
   change with a module rename or extraction.
5. Migrate header/JSDoc debt in small batches as module names and responsibilities
   stabilize, starting with public interfaces and shared state. Remove verified
   paths from `architecture.baseline.json`'s `existingFiles` as their checks are
   enabled. Update `AGENTS.md` and `docs/architecture.md` with the settled
   code-size and structural rules; update `docs/development.md` with the
   workflow/check cadence. Keep both tickets separately open until their own
   finite inventory entries and acceptance evidence are complete.

## Acceptance Criteria

- The shared inventory lists every tracked in-scope file, the maintained roots,
  explicit exclusions, and header/JSDoc completion or a justified exception.
  No completion claim relies on the current `existingFiles` exemption alone.
- Every file in a completed inventory batch has an accurate, file-specific
  header or a documented adjacent-documentation exception; the ticket closes
  only when all in-scope entries are complete or an explicitly approved,
  documented exception remains.
- Exported functions and complex shared state have useful documentation;
  comments explain non-obvious behavior without quotas or filler.
- Tests cover comment-only lines, mixed code/comment lines, multiline comments,
  blank lines, LF/CRLF, and comment-like text in language constructs for the
  ratcheted JavaScript and CSS syntax. Shebang, strict-mode, and license-header
  handling is covered by header checks. SQL, shell, and configuration remain in
  the documentation inventory without new size limits. `AGENTS.md` and
  `docs/architecture.md` consistently state the size definition, while
  `docs/development.md` accurately describes the verification workflow.
- License notices, public imports, output, and runtime behavior are preserved.
  Each batch runs only the relevant documentation/architecture checks; `npm
  test` runs after each substantial documentation or refactoring phase rather
  than every mechanical batch. Any unsupported syntax or verification gap is
  documented before the relevant batch is considered complete.
