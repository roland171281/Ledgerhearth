'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('UI contract: index.html contains central app mountpoints and loads scripts in correct order', () => {
  // The refactor must not break the basic page structure:
  // app.js expects these IDs/containers. If they are missing, the UI does not start.
  const html = read('public/index.html');

  // Central mount points used by app.js via querySelector/getElementById.
  for (const id of ['sidebar', 'main', 'theme-btn', 'new-task-btn', 'nav', 'account-bar']) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html muss #${id} enthalten`);
  }

  // Script order is critical: locales -> i18n -> ES module entry.
  const localesIdx = html.indexOf('src="locales/en.js"');
  const i18nIdx = html.indexOf('src="js/core/i18n.js"');
  const mainIdx = html.indexOf('type="module" src="js/main.js"');
  assert.ok(localesIdx !== -1, 'locales/en.js muss eingebunden sein');
  assert.ok(i18nIdx !== -1, 'js/core/i18n.js muss eingebunden sein');
  assert.ok(mainIdx !== -1, 'js/main.js muss als Modul eingebunden sein');
  assert.ok(localesIdx < i18nIdx, 'locales müssen vor i18n geladen werden');
  assert.ok(i18nIdx < mainIdx, 'i18n muss vor dem Modul-Entry geladen werden');
  assert.doesNotMatch(html, /src="web-api\.js"/, 'web-api.js darf nicht mehr geladen werden');
  assert.doesNotMatch(html, /src="app\.js"/, 'app.js darf nicht mehr geladen werden');
  assert.match(html, /href="styles\/main\.css"/, 'index.html muss das Layer-Stylesheet laden');
});

test('UI contract: core/api.js exposes the API surface used by the frontend', () => {
  // app.js calls these methods directly. Missing names = runtime errors in the browser.
  const api = read('public/js/core/api.js');

  const requiredMethods = [
    'getVersion',
    'getSession', 'setupFirstUser', 'login', 'logout', 'logoutAll', 'changePassword', 'updatePreferences',
    'listTokens', 'createToken', 'deleteToken',
    'listUsers', 'createUser', 'updateUser', 'resetUserPassword', 'revokeUserSessions',
    'listUserTokens', 'revokeUserTokens', 'deleteUser', 'listAudit',
    'getSystem', 'checkUpdates', 'startUpgrade', 'getUpgradeStatus',
    'updateSystemSettings', 'startBackup', 'getBackupStatus',
    'load', 'save',
    'createTask', 'patchTask', 'deleteTask',
    'addSubtask', 'patchSubtask', 'deleteSubtask', 'reorderSubtasks',
    'addComment', 'updateComment', 'deleteComment',
    'setWork', 'deleteWork',
    'setDayNotes', 'addExtra', 'patchExtra', 'deleteExtra',
    'renameTag', 'deleteTag',
    'getTaskHistory', 'restoreTask', 'listTrash',
    'saveImage', 'readClipboardImage',
    'connectEvents', 'disconnectEvents', 'onDataChanged',
  ];

  for (const name of requiredMethods) {
    // Allows both `name: ...` and `async name(...) { ... }` shorthand methods.
    const re = new RegExp(`\\b${name}\\s*[:(]`);
    assert.match(api, re, `api.${name} fehlt in core/api.js`);
  }

  // Security/sync relevant: client-ID header and same-origin credentials.
  assert.match(api, /X-Client-Id/);
  // Server error codes must reach the i18n layer (err.code = json.code).
  assert.match(api, /err\.code\s*=\s*json\.code/);

  // ES module entry must import existing, resolvable modules.
  const main = read('public/js/main.js');
  const importRe = /from\s+'([^']+)'/g;
  let m;
  while ((m = importRe.exec(main))) {
    const rel = m[1];
    if (!rel.startsWith('.')) continue;
    const target = path.resolve(root, 'public/js', rel);
    assert.ok(fs.existsSync(target), `main.js importiert fehlende Datei: ${rel}`);
  }
  assert.match(api, /credentials:\s*'same-origin'/);
  assert.match(api, /new EventSource\(/);
});

test('UI contract: UI modules contain the central render/interaction functions', () => {
  // Coarse structural contract for the refactor: these functions are the load-bearing pillars.
  // If they disappear or are renamed, that must happen deliberately (and tests follow).
  const files = [read('public/js/main.js')];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir + '/' + entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith('.js')) files.push(read(rel));
    }
  };
  walk('public/js/components');
  walk('public/js/views');
  walk('public/js/core');
  const app = files.join('\n');

  const requiredFns = [
    'function render(',
    'function renderList(',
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
    'function showPasswordChangeGate(',
    'function openSettingsModal(',
    'function openAccountModal(',
    'function renderInto(',
    'function renderTagFilter(',
    'function buildSortPills(',
    'function sortTasks(',
    'function selectToday(',
    'function startWork(',
    'function completeTask(',
    'function reopenTask(',
    'async function loadAllData(',
  ];

  for (const sig of requiredFns) {
    assert.ok(app.includes(sig), `UI-Module müssen ${sig} enthalten`);
  }
});

test('UI-Contract: main.js verdrahtet die wichtigsten UI-IDs/Events', () => {
  // These selectors couple HTML, rendering and event wiring. A refactor must maintain them deliberately.
  const files = [read('public/js/main.js')];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir + '/' + entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith('.js')) files.push(read(rel));
    }
  };
  walk('public/js/components');
  walk('public/js/views');
  const app = files.join('\n');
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
    assert.ok(app.includes(sel), `main.js referenziert erwarteten Selektor ${sel}`);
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


test('UI contract: maintenance page is self-contained and bilingual', () => {
  const html = read('public/maintenance.html');
  assert.match(html, /Wartung|aktualisiert/i);
  assert.match(html, /being updated/i);
  assert.match(html, /lang="en"/);
  assert.doesNotMatch(html, /https?:\/\//, 'maintenance page must not depend on external assets');
});
