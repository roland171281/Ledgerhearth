# Project Description Outline Navigation

Status: DONE

## Goal

Show a compact, useful outline beside project descriptions that contain
headings. Reuse the project page rail so pages and headings stay in one place.

## Scope

- Show H1–H3 headings from the description or currently selected project page.
- Keep the page list at its natural content height when short and cap it at
  half the rail when long; the outline uses the remaining room. Both sections
  scroll internally when their content exceeds their available height.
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
- Outline levels now have clearer typography and indentation: H1 uses a strong
  section treatment, H2 is indented, and H3 is smaller, muted and indented
  further. E2E assertions verify increasing indentation and descending type size.
- The page list now grows to its natural height and only reaches the 50% cap
  when its content needs it; the E2E test covers both short and long lists.
- A one-line flexible gap separates the page list and outline when space is
  available; it shrinks when the rail is constrained.
- Removed the redundant file icon before each page title; the shared rail now
  relies on clear title text and the selected-row styling. Collapsed rails show
  a short visible title prefix and preserve each full tab's accessible name.
- Final rail header: the left side is a subtle „＋ Neue Seite“ action, with the
  collapse control at the outer right edge. Read-only users retain the „Seiten“
  label. The collapsed rail keeps a plus-only create button with an accessible
  name; `aria-expanded` tracks collapse state, and the page list regains full
  height when the outline is hidden.
- Verification: `node --test tests/ui.project-outline.e2e.test.js` (1/1),
  `node --test tests/architecture.test.js` (7/7), plus syntax checks and
  `git diff --check`.
