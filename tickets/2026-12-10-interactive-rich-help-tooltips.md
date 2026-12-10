# Interactive rich help tooltips

## Problem
- Current mouseover texts/tooltips are limited to plain text and cannot contain interactive elements or rich content.
- Some UI controls need more explanation than a short tooltip can provide (e.g. multi-step behavior, context, screenshots).

## Goal
- Provide a way to show a short hint on hover/focus and let users open a clear, richer explanation when they need more detail.

## Proposed solution
- Introduce an enhanced help tooltip/popover component for UI controls.
- On hover/focus, show a short hint (similar to existing tooltips).
- The hint provides a clickable action (e.g. a "Learn more" button/link). Activating it opens a clean explanation view (popover, side panel, or modal — to be decided) with formatted text and optional images.
- The detailed explanation is easy to dismiss (close button, Esc, click outside) and does not block normal use.

## UX/accessibility considerations
- Pure hover tooltips cannot reliably contain clickable controls (they disappear on pointer movement and do not work on touch). Define the exact trigger/behavior (e.g. hover/focus for short hint, click/press for the rich explanation; or a dedicated help icon).
- Keyboard accessible: focusable trigger, Tab to the action, Enter/Space to activate, Esc to close.
- Screen reader support: `aria-describedby`/labeling for the short hint and appropriate dialog/popover semantics for the detailed view; focus management on open/close.
- Works on touch devices (no hover-only interaction for the interactive action).
- Consistent visual style with the existing UI; content localizable (DE/EN).
- Content should support basic rich formatting and images (e.g. Markdown/HTML subset or structured content), with a simple way to author/register help content.

## Acceptance criteria
- [ ] Controls that need extra help can show a short hover/focus hint.
- [ ] The hint provides a clickable action that opens a detailed explanation.
- [ ] The detailed explanation supports formatted text and optional images.
- [ ] Works with mouse, keyboard, and touch; dismissible via close button, Esc, and click outside.
- [ ] Accessible semantics and focus management are in place.
- [ ] Help content is localizable (DE/EN).
- [ ] Covered by automated tests for open/close, keyboard/touch interaction, and content rendering.

## Scope/notes
- Frontend UI component + styling + content wiring (`public/js/...`, styles, locales).
- No backend change expected unless help content is loaded dynamically.
