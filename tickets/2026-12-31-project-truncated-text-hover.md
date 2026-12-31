# Reveal Truncated Text in the Project Area

Status: OPEN

## Goal

Make the full text available on mouseover wherever text is visually truncated
in the project area and no equivalent disclosure already exists.

## Scope

- Audit the project list and project overlay, including project names, page
  tabs, search results, task and member labels, and time entries. Apply the
  behavior where text can be clipped and is not already revealed on hover.
- Reveal the actual complete text, including after updates or resizing. Reuse
  existing tooltip behavior where appropriate and avoid duplicate tooltips.
- Preserve existing layout, styling, actions and permissions. Handle text
  safely when setting tooltip content.
- Keep the full text accessible to keyboard and assistive technology users;
  do not rely solely on mouse interaction.

## Acceptance criteria

- [ ] Truncated text in the project area can be read in full on mouseover,
      including after text changes and viewport resizing.
- [ ] Existing equivalent disclosures remain usable without duplication, and
      untruncated text does not gain misleading or redundant information.
- [ ] Keyboard and assistive technology users can access the full text.
- [ ] Project interactions and layout remain unchanged.
- [ ] Focused tests cover representative truncated and untruncated labels,
      existing disclosures, and text or size changes.
