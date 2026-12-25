# ADR 0002: Formulas — KaTeX rendering, LaTeX in the AST

- Status: Accepted (2026-12-19)
- Scope: Block-AST inline/display math, canonical HTML and Markdown
  serialization, shared rich editor (`rich-editor.js`) and future editors
- Ticket: [`2026-12-19-formeln-katex-editor.md`](../../tickets/2026-12-19-formeln-katex-editor.md)
- Depends on: [ADR 0001](0001-canonical-document-format.md)

## Context

Technical documentation needs inline and display formulas that are authored,
edited, searched, exported and read by AI/MCP clients. Storing rendered
KaTeX/MathML HTML would make the derived renderer the source of truth, break
roundtrips and reopen XSS/sanitizer holes. Formula input also collides with
plain `$` (prices) and with `<math>`/KaTeX markup arriving through browser
clipboard HTML.

## Decision

### 1. LaTeX source is the single truth

The canonical Block-AST v1 gains:

- Top-level display block: `{ "id": "blk_…", "type": "math", "display": true, "tex": "…" }`
- Inline run inside paragraphs/headings/lists/quotes:
  `{ "type": "math", "tex": "…" }`

Only `tex` is stored. KaTeX HTML and MathML are derived views and are never
persisted. Limits: `tex` max. 4096 characters, max. 100 top-level math blocks
per document, control characters except `\n`/`\t` stripped, `tex` trimmed.
Unknown future block types still degrade to `unknown`.

### 2. Canonical HTML

Inline: `<span data-math="inline" data-tex="…">…</span>`;
display: `<div data-math="block" data-tex="…">…</div>`. The text content is the
LaTeX source (visible fallback without JavaScript); `data-tex` is the truth.
`htmlToDoc` reads math only from `data-math` + `data-tex`. Foreign KaTeX class
markup, `<math>`, `<annotation>` and similar MathML are not ingested.

### 3. Markdown and plaintext

- `$…$` inline; `$$…$$` display blocks (multi-line TeX allowed).
- `\(…\)` and `\[…\]` are accepted as input aliases; output normalizes to
  `$`/`$$`.
- Conservative inline rules keep prices like `5 $` as text; literal `$` in
  text is escaped as `\$` on output. Code blocks are unchanged.
- `extractText` keeps formula source framed as `$tex$`/`$$tex$$` so search
  and AI/MCP outputs see the same truth.

### 4. Client rendering and self-hosting

KaTeX 0.19.1 is vendored under `public/vendor/katex/` (MIT-licensed JS and CSS,
fonts with SIL OFL 1.1 notices; no CDN) and lazy-loaded on the first formula. Each
`[data-math][data-tex]` node is hydrated client-side with
`throwOnError: true`, `output: 'htmlAndMathml'`, `trust: false`,
`strict: 'ignore'`, `maxExpand: 1000`, `maxSize: 500`. Invalid TeX stays
visible as source with error styling; `\href`/`\url`-style commands never
become links. Hydration output is stripped again before every save (`setHtml`,
undo snapshots, copy), so only canonical `data-math`/`data-tex` leaves the
editor.

### 5. Editing model in `contenteditable`

Formula nodes are atoms (`contenteditable="false"`): arrow keys cross them,
Backspace/Delete remove the whole node, copy/cut emit canonical HTML plus a
`$tex$` plain-text fallback, and paste accepts canonical `data-math` HTML or
plain-text `$…$`/`$$…$$`. Pasted KaTeX/MathML markup is stripped to plain text.
The formula popover edits `tex` with live preview, error line, inline/block
toggle, apply/cancel, `Ctrl/Cmd+Enter`/`Enter` (inline) and `Esc`. Each
insert/change/removal is one history step (`commitHistory()`). Because the
editor is shared, project pages, project description, task notes and day
notes get formulas automatically.

## Consequences

- HTML cache, Markdown and MCP views remain rebuildable from the AST.
- Formula rendering failure never loses content; TeX is always editable and
  searchable as source.
- KaTeX remains replaceable behind the same AST and HTML contract if later
  extensions (for example `mhchem`) require another renderer.
- Async hydration must re-run after every `innerHTML` swap; tests guard
  persist/reload roundtrips and the no-KaTeX-in-storage invariant.
