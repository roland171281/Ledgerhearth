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
  literals, or CSS values as comments. Evaluate existing project capabilities;
  justify any maintained parser dependency if needed.
- Recalculate and review the architecture baseline under the new counting rule.
  Size limits remain a signal to examine cohesion and must not encourage
  arbitrary file fragments or meaningless forwarding modules.
- Add reliable automated checks for the agreed header structure and exceptions.
  Checks can verify presence and format; reviewers must assess factual accuracy
  and usefulness rather than accepting boilerplate as proof of quality.

## Phases

1. Inventory files and exclusions; validate the proposed format on representative
   server, browser, CSS, SQL, shell, and configuration examples.
2. Implement and test line-count and header checks, then migrate the baseline.
3. Document code in small, reviewable feature-based batches, starting with
   public interfaces and shared state. Preserve behavior and public imports.
4. Update `AGENTS.md` and development documentation with the final conventions.

## Acceptance Criteria

- Every in-scope file has a correct, file-specific header; exclusions and
  commentless formats are documented and accounted for.
- Exported functions and complex shared state have useful documentation;
  comments explain non-obvious behavior without quotas or filler.
- Tests cover comment-only lines, mixed code/comment lines, multiline comments,
  blank lines, line endings, and comment-like text in language constructs.
  Baseline and reported sizes consistently use the new definition.
- License notices, public imports, output, and runtime behavior are preserved.
  Targeted architecture checks pass and `npm test` passes after each substantial
  documentation or refactoring phase. Any gaps are documented.
