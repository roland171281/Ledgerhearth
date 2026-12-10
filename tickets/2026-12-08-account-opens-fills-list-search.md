# Account modal autofills list search with username

## Problem
When viewing a list (e.g. WAITING) and opening **Account/Settings** ("Konto"), the list search filter suddenly contains the current username (e.g. `roland`), filtering the list unexpectedly.

## Reproduction
1. Open a list view (e.g. WAITING) that shows the task search field.
2. Type nothing into the search field (or note its current value).
3. Click **Konto** to open the account/settings modal.
4. Observe: the list search field is filled with the logged-in username and the list is filtered.

## Suspected cause
- The list/overview search input is a visible text field `#list-search` (`public/js/views/list-view.js`, `public/js/views/overview-view.js`) with `autocomplete="off"` but no `name`/`type="search"`.
- The account modal (`public/js/components/account.js`, `openSettingsModal`) contains password fields (`#pw-old` with `autocomplete="current-password"`, `#pw-new` with `autocomplete="new-password"`) but no username field.
- When the password fields appear, the browser/password manager looks for a matching username field on the page, wrongly picks `#list-search`, and fills in the username. `#list-search` has an `oninput` handler that updates `state.search` and re-renders, so the username becomes the active search filter.

## Proposed fix
1. **Address the root cause (important):** in the account settings password-change section, add a real but hidden username field before the password fields, e.g.
   `<input type="text" name="username" autocomplete="username" value="<current username>" hidden tabindex="-1" aria-hidden="true">`
   so the password manager has a correct target.
2. **Harden the search field:** mark `#list-search` in both list and overview views as `type="search"` with an explicit `name` (e.g. `task_search`) and keep `autocomplete="off"` (optionally `autocapitalize="off"`, `autocorrect="off"`).

Implement 1 + 2 together.

## Acceptance criteria
- [ ] Opening the Account/Settings modal no longer changes the list/overview search field value.
- [ ] Password manager still correctly associates the password-change fields with the current user.
- [ ] List/overview search continues to work (typing, clear button, Escape) as before.
- [ ] Covered by a regression test (e.g. Playwright E2E: open list, click Konto, assert search value unchanged).
