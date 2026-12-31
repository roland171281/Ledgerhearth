'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const readLayerCss = (layer) => {
  const main = read('public/styles/main.css');
  const parts = [];
  for (const match of main.matchAll(/@import\s+'\.\/([^']+)';/g)) {
    const css = read(`public/styles/${match[1]}`);
    if (css.includes(`@layer ${layer} {`)) parts.push(css);
  }
  return parts.join('\n');
};
const readEditor = () => {
  const dir = 'public/js/components/rich-editor';
  const parts = [read('public/js/components/rich-editor.js')];
  for (const name of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.js')).sort()) {
    parts.push(read(`${dir}/${name}`));
  }
  return parts.join('\n');
};
const readSchema = () => {
  const parts = [read('server/services/documents/schema.js')];
  const dir = 'server/services/documents/schema';
  for (const name of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.js')).sort()) {
    parts.push(read(`${dir}/${name}`));
  }
  return parts.join('\n');
};
const readProjectView = () => {
  const parts = [read('public/js/views/project-view.js'), read('public/js/views/project-overlay.js')];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (entry.isDirectory()) walk(`${dir}/${entry.name}`);
      else if (entry.name.endsWith('.js')) parts.push(read(`${dir}/${entry.name}`));
    }
  };
  walk('public/js/views/project-overlay');
  return parts.join('\n');
};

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
    'getTaskHistory', 'restoreTask', 'listTrash', 'purgeTask',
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
  walk('public/js/app');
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
  walk('public/js/app');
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
  const layers = ['tokens', 'base', 'layout', 'components', 'views', 'overlays'];
  assert.match(main, /@layer tokens, base, layout, components, views, overlays;/);
  const imports = [...main.matchAll(/@import\s+'\.\/([^']+)';/g)].map((match) => match[1]);
  assert.ok(imports.length >= layers.length, 'main.css muss alle Layer-Partials importieren');
  const seen = new Set();
  for (const rel of imports) {
    assert.ok(fs.existsSync(path.join(root, 'public/styles', rel)), `main.css importiert fehlende Datei ${rel}`);
    const css = read(`public/styles/${rel}`);
    for (const layer of layers) {
      if (css.includes(`@layer ${layer} {`)) seen.add(layer);
    }
  }
  for (const layer of layers) {
    assert.ok(seen.has(layer), `Kein importiertes Partial liegt in @layer ${layer}`);
  }
});

test('UI contract: editor tables, compact typography and table background palette', () => {
  const components = readLayerCss('components');
  const editor = readEditor();
  const schema = readSchema();

  // Compact paragraph spacing from Enter and neutral header row.
  assert.match(components, /\.editor p \{ margin: 0 0 \.3em; \}/);
  assert.match(components, /\.editor th \{ background: transparent; font-weight: inherit; \}/);

  // Palette: 10 hues x 4 tones + legacy values, all theme-aware via color-mix.
  const hues = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'];
  for (const hue of hues) {
    assert.ok(components.includes(`--tbh-${hue}:`), `Palette-Farbe --tbh-${hue} fehlt`);
    assert.ok(editor.includes(`'${hue}'`), `Editor-Palette muss ${hue} enthalten`);
  }
  for (const tone of [1, 2, 3, 4]) {
    assert.ok(components.includes(`--tbm-${tone}:`), `Palette-Ton --tbm-${tone} fehlt`);
    for (const hue of hues) {
      const key = `${hue}-${tone}`;
      assert.ok(
        components.includes(`td[data-bg="${key}"]`)
          && components.includes(`th[data-bg="${key}"]`)
          && components.includes(`.table-bg-swatch[data-swatch="${key}"]`),
        `CSS-Selektor für Tabellenzelle ${key} fehlt`
      );
      assert.ok(schema.includes(`'${hue}'`), `Schema-Palette muss ${hue} enthalten`);
    }
  }
  for (const legacy of ['gray', 'yellow', 'green', 'red', 'blue']) {
    assert.ok(components.includes(`td[data-bg="${legacy}"]`), `Legacy-Zellfarbe ${legacy} muss weiter gestylt sein`);
    assert.ok(schema.includes(`'${legacy}'`), `Legacy-Zellfarbe ${legacy} muss im Schema gültig bleiben`);
  }
  assert.match(components, /color-mix\(in srgb, var\(--tbh, transparent\) var\(--tbm, 0%\), var\(--card\)\)/);
  assert.match(components, /body\.dark \.rich-editor-root \{[\s\S]*?--tbm-1:/);

  // Swatch grid and table/paragraph text alignment controls.
  assert.match(components, /\.table-bg-grid \{[\s\S]*?grid-template-columns:repeat\(10, 20px\);[\s\S]*?grid-template-rows:repeat\(4, 20px\);/);
  assert.match(editor, /const TABLE_BG_HUES = \[/);
  assert.match(editor, /const TABLE_BG_TONES = \[1, 2, 3, 4\]/);
  assert.match(editor, /data-table-bg="\$\{key\}"/);
  assert.match(editor, /class="table-bg-opt table-bg-none" data-table-bg=""/);
  assert.match(editor, /data-table-action="cell-align-left"/);
  assert.match(editor, /data-table-action="cell-align-center"/);
  assert.match(editor, /data-menu="paragraph"/);
  assert.match(editor, /indent-more/);
  assert.match(editor, /__ctx\.PICKER_MAX = 10;/);
});

test('UI contract: code block language picker', () => {
  const components = readLayerCss('components');
  const editor = readEditor();
  const en = read('public/locales/en.js');

  // The picker writes the canonical <pre><code class="language-xx"> form the
  // document format already supports, with safe language values only.
  assert.match(editor, /const CODE_LANGUAGE_VALUES = \[[\s\S]*?'javascript'[\s\S]*?'yaml'/);
  assert.match(editor, /function codeLanguageOf\(pre\)/);
  assert.match(editor, /function setCodeBlockLanguage\(pre, value\)/);
  assert.match(editor, /\/\^\[A-Za-z0-9_\+#\.-\]\{1,32\}\$\//);
  assert.match(editor, /class="code-bar" hidden/);
  assert.match(editor, /data-code-lang="\$\{__ctx\.escAttr\(value\)\}"/);
  assert.match(editor, /codeLanguageLabel\(__ctx\.codeLanguageOf\(pre\)\)/);
  assert.match(editor, /if \(__ctx\.codeLangMenuEl && !__ctx\.codeLangMenuEl\.hidden && e\.key === 'Escape'\)/);
  assert.match(editor, /\(tag === 'pre' \|\| tag === 'code'\) && name === 'class'/);
  assert.match(editor, /function ensureCodeElement\(pre\)/);
  assert.match(editor, /function highlightCodeBlocks\(root\)/);
  assert.match(components, /::highlight\(mytodos-code-keyword\)/);
  assert.match(components, /body\.dark ::highlight\(mytodos-code-keyword\)/);

  // Floating language menu is viewport-clamped/fixed and theme-aware.
  assert.match(components, /\.code-bar \{[\s\S]*?position:absolute; z-index:646;/);
  assert.match(components, /\.code-bar\[hidden\] \{ display:none !important; \}/);
  assert.match(components, /\.code-lang-menu \{[\s\S]*?position:fixed; z-index:670;[\s\S]*?max-height:min\(320px, calc\(100vh - 16px\)\);[\s\S]*?overflow-y:auto;/);
  assert.match(components, /\.code-bar \.code-lang-btn\[aria-expanded="true"\] \{[\s\S]*?var\(--accent\)/);
  assert.match(components, /\.code-lang-menu\[hidden\] \{ display:none !important; \}/);
  assert.match(components, /\.code-lang-opt\.active \.code-lang-check \{ visibility:visible; \}/);

  assert.match(en, /'Sprache': 'Language'/);
  assert.match(en, /'Klartext': 'Plain text'/);
  assert.match(en, /'Sprache des Code-Blocks': 'Code block language'/);
});

test('UI contract: project layout, collapsible/maximizable cards and overlay picker', () => {
  const views = readLayerCss('views');
  const project = readProjectView();
  const en = read('public/locales/en.js');

  // Pages rail header aligns with the formatting toolbar; divider spans the rail.
  assert.match(views, /\.pages-rail-head \{[\s\S]*?height: 45px; box-sizing: border-box;[\s\S]*?border-bottom: 1px solid var\(--dc-notes-border\);/);
  assert.match(views, /\.pages-editor \.toolbar \{[\s\S]*?border-bottom: 1px solid var\(--dc-notes-border\);/);

  // Description + tasks split the height for long descriptions; both scroll internally.
  assert.match(views, /\.project-scroll \{[\s\S]*?overflow-y: auto;[\s\S]*?display: flex; flex-direction: column;/);
  assert.match(views, /\.project-scroll > \.project-desc-card:not\(\.collapsed\):not\(\.maximized\)\.is-long\s*\{\s*flex: 1 1 0;/);
  assert.match(views, /\.project-desc-card:not\(\.collapsed\):not\(\.maximized\)\.is-long ~ \.project-tasks:not\(\.collapsed\) \{ flex: 1 1 0; \}/);
  assert.match(views, /\.project-scroll > \.project-tasks\.collapsed \{ flex: 0 0 auto; min-height: 0; \}/);
  assert.match(views, /\.project-tasks \.day-card-body > \[data-el="tasksBox"\] \{[\s\S]*?overflow-y: auto;/);
  assert.doesNotMatch(views, /scrollbar-width:\s*none/, 'Scrollbars dürfen nicht versteckt werden');

  // Tasks card is collapsible AND maximizable like the description card.
  assert.match(views, /\.project-tasks\.collapsed \.day-card-body \{ display: none; \}/);
  assert.match(views, /\.project-tasks\.maximized \{[\s\S]*?position: fixed; inset: 40px; z-index: 600;/);
  assert.match(project, /data-el="tasksMax"/);
  assert.match(project, /const maximized = [^\n]*tasksCard\.classList\.toggle\('maximized'\);/);
  assert.match(project, /'Aufgaben maximieren'/);
  assert.match(en, /'Aufgaben maximieren': 'Maximize tasks'/);
  assert.match(en, /'Aufgaben verkleinern': 'Minimize tasks'/);

  // Quick-add input and existing-task toggle sit side by side; picker overlays
  // fixed, repositions on group/search changes and closes on outside/Escape.
  assert.match(views, /\.project-tasks \.project-add-row \{[\s\S]*?display: flex; align-items: flex-start; gap: 8px;/);
  assert.match(views, /\.project-existing-picker \.add-panel \{[\s\S]*?position: fixed;[\s\S]*?max-height: calc\(100vh - 20px\);[\s\S]*?overflow-y: auto;/);
  assert.match(project, /if \([^\n]*existingPanel\.style\.display === 'none'\) return;/);
  assert.match(project, /getBoundingClientRect\(\)\.height/);
  assert.match(project, /const maxViewportHeight = vh - margin \* 2;/);
  assert.match(project, /positionExistingPanel\(\);/);
  assert.match(project, /e\.key === 'Escape'/);

  // Comments are collapsed by default (project + task overlay).
  assert.match(project, /class="comments-block overlay-comments collapsed"/);
  assert.match(project, /class="comments-block overlay-history collapsed"/);
});


test('UI contract: maintenance page is self-contained and bilingual', () => {
  const html = read('public/maintenance.html');
  assert.match(html, /Wartung|aktualisiert/i);
  assert.match(html, /being updated/i);
  assert.match(html, /lang="en"/);
  assert.doesNotMatch(html, /https?:\/\//, 'maintenance page must not depend on external assets');
});

test('UI contract: editor menus use fixed top-layer overlay with internal scroll', () => {
  const components = readLayerCss('components');
  const editor = readEditor();
  assert.match(components, /\.editor-menu \{[\s\S]*?position: fixed; inset: auto; margin: 0;[\s\S]*?max-height: calc\(100vh - 16px\);[\s\S]*?overflow-y: auto;/);
  assert.match(editor, /popover="manual"/);
  assert.match(editor, /openMenuPopover\(__ctx\.menuEl\)/);
  assert.match(editor, /positionMenuElement\(__ctx\.menuEl, anchorRect\)/);
  assert.doesNotMatch(editor, /data-menu="more"/);
  assert.doesNotMatch(editor, /pasteDemo|runDemoPaste|SAMPLE_HTML/);
});
