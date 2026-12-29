'use strict';

/**
 * Architecture guardrails without additional dependencies:
 * - File-size ratchet and hard limits by source type.
 * - No new generic sequential fragment names outside reviewed exceptions.
 * - Acyclic, reachable frontend imports and correct static module delivery.
 * - CSS layer boundaries and header/JSDoc checks for new source files.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');

const { startTestServer } = require('./helpers/test-server');

const root = path.join(__dirname, '..');
const baseline = require('./architecture.baseline.json');
const SOURCE_EXTS = new Set(['.js', '.css']);
const EXCLUDED_DIRS = new Set([
  'node_modules', 'vendor', 'locales', 'backups', 'coverage', 'data', 'dist', 'dist-win',
  '.git', '.github', 'test-env',
]);
const KNOWN_LAYERS = new Set(['tokens', 'base', 'layout', 'components', 'views', 'overlays']);

function toPosix(rel) {
  return rel.split(path.sep).join('/');
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function lineCount(text) {
  const parts = text.split(/\r?\n/);
  return text.endsWith('\n') ? parts.length - 1 : parts.length;
}

function hasGenericFragmentName(rel) {
  const name = path.posix.basename(rel);
  return /(?:^|-)(?:fn|init)-\d+(?:-main)?\.(?:js|css)$/.test(name)
    || /(?:^|-)(?:part|themes|definitions)-[a-z]\.(?:js|css)$/.test(name)
    || /(?:^|-)(?:utils|tool-cases)-\d+\.(?:js|css)$/.test(name);
}

function listSourceFiles(dir = '') {
  const out = [];
  const absDir = dir ? path.join(root, dir) : root;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name === '.' || entry.name === '..') continue;
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      out.push(...listSourceFiles(rel));
    } else if (SOURCE_EXTS.has(path.extname(entry.name))) {
      out.push(toPosix(rel));
    }
  }
  return out;
}

function hardLimit(rel) {
  if (rel.startsWith('tests/')) return 400;
  if (rel.startsWith('public/styles/')) return 400;
  if (rel.startsWith('public/js/views/')) return 350;
  if (rel.startsWith('public/js/')) return 300;
  if (rel.endsWith('.css')) return 400;
  return 300;
}

function hasModuleHeader(rel) {
  const lines = read(rel).split(/\r?\n/);
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i += 1;
  const first = lines[i]?.trim() ?? '';
  if (rel.endsWith('.js') && (first === "'use strict';" || first === '"use strict";')) {
    i += 1;
    while (i < lines.length && lines[i].trim() === '') i += 1;
  }
  const head = (lines[i] ?? '').trimStart();
  return head.startsWith('//') || head.startsWith('/*');
}

function exportedFnsWithoutJsDoc(rel) {
  const src = read(rel);
  const re = /^export\s+(?:async\s+)?function\s+([A-Za-z0-9_$]+)/gm;
  const missing = [];
  let match;
  while ((match = re.exec(src))) {
    const before = src.slice(0, match.index).trimEnd();
    if (!before.endsWith('*/')) missing.push(match[1]);
  }
  return missing;
}


function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent: false }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
  });
}

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

function scanLayerBlock(text) {
  const src = stripCssComments(text);
  const start = src.search(/\S/);
  if (start === -1) return { layer: null, violations: ['Datei enthält keinen @layer-Block'] };
  const match = src.slice(start).match(/^@layer\s+([A-Za-z0-9_-]+)\s*\{/);
  if (!match) {
    return { layer: null, violations: ['Regeln stehen außerhalb eines @layer-Blocks'] };
  }
  const openIndex = start + match[0].lastIndexOf('{');
  let depth = 0;
  let quote = null;
  let escaped = false;
  let closeIndex = -1;
  for (let i = openIndex; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        closeIndex = i;
        break;
      }
    }
  }
  if (closeIndex === -1) return { layer: match[1], violations: ['@layer-Block wird nicht geschlossen'] };
  const tail = src.slice(closeIndex + 1).trim();
  const violations = [];
  if (tail.length > 0) {
    violations.push(tail.includes('@layer')
      ? '@layer-Block wird nach dem Schließen erneut geöffnet oder Regeln folgen danach'
      : 'Regeln stehen nach dem Ende des @layer-Blocks (unlayered)');
  }
  return { layer: match[1], violations };
}

function expectedLayer(rel) {
  const after = rel.replace(/^public\/styles\//, '');
  const parts = after.split('/');
  const candidate = parts.length === 1
    ? parts[0].replace(/\.css$/, '')
    : parts[0];
  return KNOWN_LAYERS.has(candidate) ? candidate : null;
}

function extractFrontendImports(rel) {
  const specs = [];
  for (const rawLine of read(rel).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')) continue;
    const match = line.match(/^import\s+(?:.*?\s+from\s+)?['"]([^'"]+)['"]/)
      || line.match(/^export\s+(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/)
      || line.match(/^import\s*\(\s*['"]([^'"]+)['"]\s*\)/);
    if (match) specs.push(match[1]);
  }
  return specs;
}

test('Architecture: Dateigrößen halten Ratchet und harte Grenzen ein', () => {
  const actual = new Map(listSourceFiles().map((rel) => [rel, lineCount(read(rel))]));
  const failures = [];

  for (const [rel, expected] of Object.entries(baseline.maxLines)) {
    const count = actual.get(rel);
    if (count === undefined) {
      failures.push(`${rel}: Baseline-Eintrag existiert nicht mehr – bitte entfernen.`);
      continue;
    }
    const limit = hardLimit(rel);
    if (expected <= limit) {
      failures.push(`${rel}: Baseline (${expected}) liegt unter dem harten Limit (${limit}) – Eintrag entfernen.`);
    }
    if (count > expected) {
      failures.push(`${rel}: ${count} Zeilen > Baseline ${expected} – Legacy-Monolith darf nicht wachsen.`);
    } else if (count < expected) {
      failures.push(`${rel}: von ${expected} auf ${count} geschrumpft – ${count <= limit ? 'Baseline-Eintrag entfernen' : `Baseline auf ${count} senken`}.`);
    }
  }

  for (const [rel, count] of actual) {
    if (Object.hasOwn(baseline.maxLines, rel)) continue;
    const limit = hardLimit(rel);
    if (count > limit) {
      failures.push(`${rel}: ${count} Zeilen > hartes Limit ${limit} – in fachliche Module aufteilen (siehe tickets/2026-12-20-refactoring-monolithe.md).`);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('Architecture: generische Fragmentnamen bleiben auf Bestandsausnahmen beschränkt', () => {
  const actual = listSourceFiles().filter(hasGenericFragmentName).sort();
  const allowed = [...baseline.genericNameExceptions].sort();
  assert.deepEqual(actual, allowed, 'Neue generische Fragmentnamen oder veraltete Ausnahmen gefunden.');
});

test('Architecture: Namensschutz erlaubt fachliche Nummern und erkennt generische Fragmente', () => {
  for (const name of ['fn-07.js', 'panel-init-08.js', 'part-b.js', 'utils-2.js', 'themes-c.css', 'definitions-e.js', 'tool-cases-4.js']) {
    assert.equal(hasGenericFragmentName(name), true, `${name} muss als generisch erkannt werden`);
  }
  for (const name of ['migration-024.js', 'protocol-v2.js', 'project-page-order.js']) {
    assert.equal(hasGenericFragmentName(name), false, `${name} darf nicht als generisch gelten`);
  }
});

test('Architecture: neue Dateien haben Modulkopf und JSDoc für Exporte', () => {
  const existing = new Set(baseline.existingFiles);
  const failures = [];
  for (const rel of listSourceFiles()) {
    if (existing.has(rel)) continue;
    if (!hasModuleHeader(rel)) {
      failures.push(`${rel}: Modulkopf fehlt (kurzer Kommentar am Dateianfang).`);
    }
    if (rel.endsWith('.js')) {
      const missing = exportedFnsWithoutJsDoc(rel);
      if (missing.length > 0) {
        failures.push(`${rel}: JSDoc fehlt vor exportierter Funktion: ${missing.join(', ')}.`);
      }
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('Architecture: Frontend-Importgraph ist azyklisch und vollständig erreichbar', () => {
  const files = new Map();
  for (const rel of listSourceFiles('public/js')) {
    if (rel.endsWith('.js')) files.set(rel, null);
  }
  const graph = new Map();
  for (const rel of files.keys()) {
    const deps = [];
    for (const spec of extractFrontendImports(rel)) {
      if (!spec.startsWith('.')) continue;
      const resolved = toPosix(path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)));
      assert.ok(files.has(resolved), `${rel} importiert fehlende Datei ${spec}`);
      deps.push(resolved);
    }
    graph.set(rel, deps);
  }

  const roots = new Set(['public/js/main.js']);
  const html = read('public/index.html');
  for (const match of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
    if (match[1].startsWith('js/')) roots.add(`public/${match[1]}`);
  }
  for (const rootFile of roots) assert.ok(files.has(rootFile), `Script-Einstieg ${rootFile} fehlt`);

  const reached = new Set();
  const walk = (rel) => {
    if (reached.has(rel)) return;
    reached.add(rel);
    for (const dep of graph.get(rel) ?? []) walk(dep);
  };
  for (const rootFile of roots) walk(rootFile);
  const unreachable = [...files.keys()].filter((rel) => !reached.has(rel)).sort();

  const state = new Map();
  const cycles = [];
  const visit = (rel, trail) => {
    state.set(rel, 1);
    trail.push(rel);
    for (const dep of graph.get(rel) ?? []) {
      if (state.get(dep) === 1) {
        cycles.push([...trail.slice(trail.indexOf(dep)), dep].join(' -> '));
      } else if (!state.get(dep)) {
        visit(dep, trail);
      }
    }
    trail.pop();
    state.set(rel, 2);
  };
  for (const rel of graph.keys()) if (!state.get(rel)) visit(rel, []);

  assert.deepEqual(cycles, [], `ESM-Importzyklen gefunden:\n${cycles.join('\n')}`);
  assert.deepEqual(unreachable, [], `Nicht vom Einstieg erreichbare Module:\n${unreachable.join('\n')}`);
});

test('Architecture: Frontend-Module werden statisch als JavaScript/CSS ausgeliefert', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const rels = [
    ...listSourceFiles('public/js'),
    ...listSourceFiles('public/locales').filter((rel) => rel.endsWith('.js')),
    ...listSourceFiles('public/styles'),
  ];
  assert.ok(rels.length > 0);
  await Promise.all(rels.map(async (rel) => {
    const urlPath = rel.replace(/^public\//, '');
    const res = await httpGet(`${srv.baseUrl}/${urlPath}`);
    assert.equal(res.status, 200, `${rel} muss statisch erreichbar sein`);
    const contentType = res.headers['content-type'] || '';
    if (rel.endsWith('.css')) assert.match(contentType, /text\/css/i, `${rel}: falscher Content-Type ${contentType}`);
    else assert.match(contentType, /javascript/i, `${rel}: falscher Content-Type ${contentType}`);
  }));
});

test('Architecture: CSS-Dateien halten den @layer-Vertrag ein', () => {
  const main = stripCssComments(read('public/styles/main.css'));
  assert.match(main, /@layer\s+tokens,\s*base,\s*layout,\s*components,\s*views,\s*overlays\s*;/);
  const imported = new Set();
  for (const match of main.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)) {
    const target = toPosix(path.posix.normalize(path.posix.join('public/styles', match[1])));
    imported.add(target);
    assert.ok(fs.existsSync(path.join(root, target)), `main.css importiert fehlende Datei ${match[1]}`);
  }
  const allCss = listSourceFiles('public/styles').filter((rel) => rel.endsWith('.css'));
  const missingImports = allCss.filter((rel) => rel !== 'public/styles/main.css' && !imported.has(rel));
  assert.deepEqual(missingImports, [], `Nicht aus main.css importierte Stylesheets:\n${missingImports.join('\n')}`);

  const exempt = new Set(baseline.cssLayerExempt);
  const failures = [];
  for (const rel of allCss) {
    if (rel === 'public/styles/main.css') continue;
    const { layer, violations } = scanLayerBlock(read(rel));
    if (violations.length === 0) {
      if (exempt.has(rel)) failures.push(`${rel}: Layer-Vertrag jetzt erfüllt – aus cssLayerExempt entfernen.`);
      const expected = expectedLayer(rel);
      if (expected && layer !== expected) failures.push(`${rel}: @layer ${layer} statt ${expected}.`);
      continue;
    }
    if (!exempt.has(rel)) {
      failures.push(`${rel}: ${violations.join('; ')}.`);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});
