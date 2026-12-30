# Project Description Outline Navigation

Status: DONE

## Goal

Show a compact, useful outline beside project descriptions that contain
headings. Reuse the project page rail so pages and headings stay in one place.

## Scope

- Show H1–H3 headings from the description or currently selected project page.
- Keep the page list above the outline and cap its share at half the rail when
  both sections have content; each section scrolls within the rail.
- Hide the outline when the current content has no non-empty headings. For a
  single description, hide the rail entirely when the outline is empty.
- Selecting an outline entry scrolls the active editor to that heading and
  briefly highlights it. Do not change the app route or persist generated IDs.
- Keep navigation keyboard-accessible and label it for assistive technology.

## Acceptance criteria

- [x] A project description with headings shows one left outline rail; without
      headings it keeps the existing full-width editor layout.
- [x] Project pages show headings for the active page in the existing pages
      rail, with page navigation receiving at most half the rail height.
- [x] Long page and outline lists scroll internally without stretching the
      description card.
- [x] Selecting an outline entry scrolls inside the editor and highlights the
      heading briefly without losing content or changing the route.
- [x] Keyboard and screen-reader labels remain usable; no empty outline shell
      is left behind on page changes.
- [x] Targeted E2E coverage and architecture checks pass.

## Implementation progress

- [x] Add reusable project outline rendering/navigation and connect the single
      description and active project page.
- [x] Add focused UI tests for visibility, navigation, rail sizing and page
      switching.
- [x] Run targeted browser and architecture checks.

- Terra review findings resolved: transient heading emphasis now uses the Web
  Animations API without changing saved HTML; outline updates retain keyboard
  focus by heading identity when entries are inserted or removed; collapsing
  the pages rail hides the outline; maximizing the single description editor
  restores its existing uncapped height.
- Verification: `node --test tests/ui.project-layout.e2e.test.js` (6/6),
  `node --test tests/architecture.test.js` (7/7), plus syntax checks and
  `git diff --check`.
