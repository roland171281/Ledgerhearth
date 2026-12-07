'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('UI contract: index.html contains central app mountpoints and loads scripts in correct order', () => {
  // Der Refactor darf die grundlegende Seitenstruktur nicht brechen:
  // app.js erwartet diese IDs/Container. Wenn sie fehlen, startet die UI nicht.
  const html = read('public/index.html');

  // Zentrale Mountpoints, die app.js per querySelector/getElementById nutzt.
  for (const id of ['sidebar', 'main', 'theme-btn', 'new-task-btn', 'nav', 'account-bar']) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html muss #${id} enthalten`);
  }

  // Script order is critical: locales -> i18n -> api bridge -> app.
  const localesIdx = html.indexOf('src="locales/en.js"');
  const i18nIdx = html.indexOf('src="js/core/i18n.js"');
  const webApiIdx = html.indexOf('src="web-api.js"');
  const appIdx = html.indexOf('src="app.js"');
  assert.ok(localesIdx !== -1, 'locales/en.js muss eingebunden sein');
  assert.ok(i18nIdx !== -1, 'js/core/i18n.js muss eingebunden sein');
  assert.ok(webApiIdx !== -1, 'web-api.js muss eingebunden sein');
  assert.ok(appIdx !== -1, 'app.js muss eingebunden sein');
  assert.ok(localesIdx < i18nIdx, 'locales müssen vor i18n geladen werden');
  assert.ok(i18nIdx < webApiIdx, 'i18n muss vor web-api.js geladen werden');
  assert.ok(webApiIdx < appIdx, 'web-api.js muss vor app.js geladen werden');
  assert.match(html, /href="styles\/main\.css"/, 'index.html muss das Layer-Stylesheet laden');
});

test('UI contract: web-api.js exposes the API surface used by the frontend', () => {
  // app.js ruft diese Methoden direkt auf. Fehlende Namen = Laufzeitfehler im Browser.
  const api = read('public/web-api.js');

  const requiredMethods = [
    'getSession', 'setupFirstUser', 'login', 'logout', 'changePassword', 'updatePreferences',
    'listTokens', 'createToken', 'deleteToken',
    'load', 'save',
    'createTask', 'patchTask', 'deleteTask',
    'addSubtask', 'patchSubtask', 'deleteSubtask', 'reorderSubtasks',
    'addComment', 'deleteComment',
    'setWork', 'deleteWork',
    'setDayNotes', 'addExtra', 'patchExtra', 'deleteExtra',
    'renameTag', 'deleteTag',
    'getTaskHistory', 'restoreTask', 'listTrash',
    'saveImage', 'readClipboardImage',
    'connectEvents', 'disconnectEvents', 'onDataChanged',
  ];

  for (const name of requiredMethods) {
    // Erlaubt sowohl `name: ...` als auch `async name(...) { ... }` Shorthand-Methoden.
    const re = new RegExp(`\\b${name}\\s*[:(]`);
    assert.match(api, re, `window.api.${name} fehlt in web-api.js`);
  }

  // Sicherheits-/Sync-relevant: Client-ID Header und same-origin Credentials.
  assert.match(api, /X-Client-Id/);
  // Server error codes must reach the i18n layer (err.code = json.code).
  assert.match(api, /err\.code\s*=\s*json\.code/);
  assert.match(api, /credentials:\s*'same-origin'/);
  assert.match(api, /new EventSource\(/);
});

test('UI contract: app.js contains the central render/interaction functions', () => {
  // Coarse structural contract for the refactor: these functions are the load-bearing pillars.
  // Wenn sie verschwinden/umbenannt werden, muss das bewusst passieren (und Tests folgen).
  const app = read('public/app.js');

  const requiredFns = [
    'function render(',
    'function renderList(',
    'function renderDiary(',
    'function renderDay(',
    'function renderWeek(',
    'function renderOverview(',
    'function renderTags(',
    'function renderOverlay(',
    'function buildOverlay(',
    'function openTask(',
    'function closeOverlay(',
    'function addTask(',
    'function showAuthGate(',
    'function openAccountModal(',
    'function renderTagFilter(',
    'function buildSortPills(',
    'function sortTasks(',
    'function startWork(',
    'function completeTask(',
    'function reopenTask(',
    'async function loadAllData(',
  ];

  for (const sig of requiredFns) {
    assert.ok(app.includes(sig), `app.js muss ${sig} enthalten`);
  }
});

test('UI-Contract: app.js verdrahtet die wichtigsten UI-IDs/Events', () => {
  // Diese Selektoren koppeln HTML, Rendering und Event-Wiring. Ein Refactor soll sie bewusst pflegen.
  const app = read('public/app.js');
  const ids = [
    '#new-task-btn',
    '#theme-btn',
    '#auth-user',
    '#auth-pass',
    '#qa',
    '#list-search',
    '#filter-btn',
    '#filter-pop',
    '#sort-pills',
    '#detail-title',
    '#ov-close',
    '#ov-del',
  ];
  for (const sel of ids) {
    assert.ok(app.includes(sel), `app.js referenziert erwarteten Selektor ${sel}`);
  }
});

test('UI contract: layered stylesheet entry imports all partials', () => {
  // The CSS split must stay wired up; missing imports would silently drop whole views.
  const main = read('public/styles/main.css');
  const partials = ['tokens', 'base', 'layout', 'components', 'views', 'overlays'];

  assert.match(main, /@layer tokens, base, layout, components, views, overlays;/);
  for (const name of partials) {
    assert.ok(main.includes(`@import './${name}.css';`), `main.css muss ${name}.css importieren`);
    const css = read(`public/styles/${name}.css`);
    assert.ok(css.includes(`@layer ${name} {`), `${name}.css muss in @layer ${name} liegen`);
  }
});
