'use strict';

/** Regression tests for the authorization coverage inventory and gate. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  parseLcov,
  validateAuthorizationCoverage,
  validateExecutedSentinels,
  validateAuthorizationInventory,
  validateAuthorizationConfig,
  REVIEWED_AUTHORIZATION_SOURCES,
} = require('../scripts/authorization-coverage');

const root = path.resolve(__dirname, '..');
const manifest = { files: ['tests/authorization-coverage.unit.test.js'] };
test('LCOV parser normalizes CRLF and preserves one source record per file', () => {
  assert.deepEqual(parseLcov('SF:a.js\r\nLF:1\r\nLH:1\r\nend_of_record\r\nSF:b.js\nLF:2\nLH:2\n'), [
    'SF:a.js\nLF:1\nLH:1\nend_of_record\n',
    'SF:b.js\nLF:2\nLH:2\n',
  ]);
});

test('authorization coverage validator requires every listed source to be fully covered once', () => {
  const record = 'SF:tests/authorization-coverage.unit.test.js\nLF:2\nLH:2\n';
  assert.doesNotThrow(() => validateAuthorizationCoverage(manifest, [record], root));
  assert.throws(() => validateAuthorizationCoverage(manifest, [], root), /Expected one LCOV record/);
  assert.throws(() => validateAuthorizationCoverage(manifest, [record, record], root), /Expected one LCOV record/);
  assert.throws(() => validateAuthorizationCoverage(manifest, [record.replace('LH:2', 'LH:1')], root), /not fully covered/);
  assert.throws(() => validateAuthorizationCoverage(manifest, [record.replace('LF:2', 'LF:0')], root), /not fully covered/);
});

test('runtime coverage sentinels must have one executed LCOV record', () => {
  const record = 'SF:server/app.js\nLF:2\nLH:2\n';
  assert.doesNotThrow(() => validateExecutedSentinels([record], ['server/app.js']));
  assert.throws(() => validateExecutedSentinels([], ['server/app.js']), /Expected one coverage record/);
  assert.throws(() => validateExecutedSentinels([record, record], ['server/app.js']), /Expected one coverage record/);
  assert.throws(() => validateExecutedSentinels([record.replace('LH:2', 'LH:0')], ['server/app.js']), /no executed lines/);
});

test('production C8 gate rejects a manifest source with no V8 execution data', () => {
  const c8Config = JSON.parse(fs.readFileSync(path.join(root, '.c8-authorization.json'), 'utf8'));
  const current = JSON.parse(fs.readFileSync(path.join(root, 'scripts/authorization-coverage-manifest.json'), 'utf8'));
  assert.equal(c8Config.all, true);
  assert.throws(() => validateAuthorizationCoverage(current, [], root), /Expected one LCOV record/);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'authorization-production-c8-'));
  try {
    const rawDir = path.join(workDir, 'raw');
    fs.mkdirSync(rawDir);
    const configPath = path.join(workDir, 'c8.json');
    fs.writeFileSync(configPath, JSON.stringify({
      ...c8Config,
      'temp-directory': rawDir,
      'reports-dir': path.join(workDir, 'report'),
    }));
    const result = spawnSync(process.execPath, [
      path.join(root, 'node_modules/c8/bin/c8.js'), '--config', configPath,
      '--check-coverage', '--per-file', '--lines', '100', '--functions', '100',
      '--branches', '100', '--statements', '100', 'report',
    ], { cwd: root, encoding: 'utf8' });
    assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(`${result.stdout}\n${result.stderr}`, /ERROR: Coverage for (?:lines|statements)/);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('authorization coverage manifest rejects unsafe, missing, empty, and duplicate paths', () => {
  assert.throws(() => validateAuthorizationCoverage({}, [], root), /must contain files/);
  assert.throws(() => validateAuthorizationCoverage({ files: 'a.js' }, [], root), /must contain files/);
  assert.throws(() => validateAuthorizationCoverage({ files: [] }, [], root), /must contain files/);
  assert.throws(() => validateAuthorizationCoverage({ files: ['a.js', 'a.js'] }, [], root), /duplicate files/);
  assert.throws(() => validateAuthorizationCoverage({ files: ['../outside.js'] }, [], root), /Invalid authorization coverage path/);
  assert.throws(() => validateAuthorizationCoverage({ files: ['/outside.js'] }, [], root), /Invalid authorization coverage path/);
  assert.throws(() => validateAuthorizationCoverage({ files: ['missing.js'] }, [], root), /does not exist/);
  assert.throws(() => validateAuthorizationCoverage({ files: ['tests'] }, [], root), /does not exist as a file/);
});

test('semantic authorization inventory includes every reviewed decision source and its suites', () => {
  const current = JSON.parse(fs.readFileSync(path.join(root, 'scripts/authorization-coverage-manifest.json'), 'utf8'));
  assert.doesNotThrow(() => validateAuthorizationInventory(current, REVIEWED_AUTHORIZATION_SOURCES, root));
  const incomplete = { ...current, semanticChecks: current.semanticChecks.slice(1) };
  assert.throws(() => validateAuthorizationInventory(incomplete, REVIEWED_AUTHORIZATION_SOURCES, root), /does not match/);
  const duplicate = structuredClone(current);
  duplicate.semanticChecks.push(structuredClone(duplicate.semanticChecks[0]));
  assert.throws(() => validateAuthorizationInventory(duplicate, REVIEWED_AUTHORIZATION_SOURCES, root), /does not match/);
  const undocumented = structuredClone(current);
  undocumented.semanticChecks[0].rationale = '';
  assert.throws(() => validateAuthorizationInventory(undocumented, REVIEWED_AUTHORIZATION_SOURCES, root), /lacks tests or rationale/);
  for (const unsafeTest of ['tests/missing.test.js', '../outside.test.js', '/outside.test.js']) {
    const invalid = structuredClone(current);
    invalid.semanticChecks[0].tests = [unsafeTest];
    assert.throws(() => validateAuthorizationInventory(invalid, REVIEWED_AUTHORIZATION_SOURCES, root), /(?:does not exist|Invalid authorization inventory path)/);
  }
  const missingNamedCase = structuredClone(current);
  missingNamedCase.semanticChecks.find((entry) => entry.source === 'server/auth/middleware.js').cases[0].test = 'auth matrix: missing case';
  assert.throws(() => validateAuthorizationInventory(missingNamedCase, REVIEWED_AUTHORIZATION_SOURCES, root), /no matching test/);
  const nonDeclaration = structuredClone(current);
  nonDeclaration.semanticChecks.find((entry) => entry.source === 'server/auth/middleware.js').cases[0].test = 'makeAuth';
  assert.throws(() => validateAuthorizationInventory(nonDeclaration, REVIEWED_AUTHORIZATION_SOURCES, root), /no matching test/);
});

test('semantic inventory rejects suites mentioned only in comments or non-running arrays', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'authorization-inventory-'));
  try {
    fs.mkdirSync(path.join(workDir, 'scripts'));
    fs.mkdirSync(path.join(workDir, 'tests'));
    fs.mkdirSync(path.join(workDir, 'server'));
    fs.mkdirSync(path.join(workDir, '.github/workflows'), { recursive: true });
    fs.writeFileSync(path.join(workDir, 'server/policy.js'), 'module.exports = true;\n');
    fs.writeFileSync(path.join(workDir, 'server/extra-policy.js'), 'module.exports = true;\n');
    fs.writeFileSync(path.join(workDir, 'server/setup-policy.js'), 'module.exports = true;\n');
    fs.writeFileSync(path.join(workDir, 'tests/policy.test.js'), "require('../server/policy');\n");
    fs.writeFileSync(path.join(workDir, 'package.json'), JSON.stringify({ scripts: {} }));
    fs.writeFileSync(path.join(workDir, 'scripts/run-coverage.sh'), 'npm run test:coverage\n');
    fs.writeFileSync(path.join(workDir, '.github/workflows/ci.yml'), 'run: npm run test:coverage\n');
    const inventory = { semanticChecks: [{
      source: 'server/policy.js', tests: ['tests/policy.test.js'], rationale: 'Tests the policy boundary.',
    }] };
    fs.writeFileSync(path.join(workDir, 'scripts/run-tests.sh'), [
      '# tests/policy.test.js is mentioned here but not run',
      'FAST_TESTS=(',
      '  tests/policy.test.js',
      ')',
      'UNIT_TESTS=()',
      'API_TESTS=()',
      'STATIC_TESTS=()',
      'E2E_TESTS=()',
    ].join('\n'));
    assert.throws(() => validateAuthorizationInventory(inventory, ['server/policy.js'], workDir), /not executed/);
    fs.writeFileSync(path.join(workDir, 'scripts/run-tests.sh'), [
      'UNIT_TESTS=(',
      '  tests/policy.test.js',
      ')',
      'API_TESTS=()',
      'STATIC_TESTS=()',
      'E2E_TESTS=()',
    ].join('\n'));
    assert.doesNotThrow(() => validateAuthorizationInventory(inventory, ['server/policy.js'], workDir));

    fs.writeFileSync(path.join(workDir, 'tests/authorization-postgres.test.js'), "test('postgres', () => {});\n");
    fs.writeFileSync(path.join(workDir, 'tests/extra-postgres.test.js'), "test('extra postgres', () => {});\n");
    fs.writeFileSync(path.join(workDir, 'tests/setup-postgres.test.js'), "test('setup postgres', () => {});\n");
    fs.writeFileSync(path.join(workDir, 'package.json'), JSON.stringify({
      scripts: { 'test:authorization-postgres': './scripts/run-authorization-postgres.sh' },
    }));
    fs.writeFileSync(path.join(workDir, 'scripts/run-authorization-postgres.sh'),
      '"$NODE_BIN" --test-concurrency=1 --test tests/authorization-postgres.test.js tests/extra-postgres.test.js tests/setup-postgres.test.js\n');
    fs.writeFileSync(path.join(workDir, 'scripts/run-coverage.sh'),
      './scripts/run-tests.sh all && npm run test:authorization-postgres\n');
    const postgresInventory = { semanticChecks: [
      { source: 'server/policy.js', tests: ['tests/authorization-postgres.test.js'], rationale: 'Tests the real database race.' },
      { source: 'server/extra-policy.js', tests: ['tests/extra-postgres.test.js'], rationale: 'Tests an additional real database race.' },
      { source: 'server/setup-policy.js', tests: ['tests/setup-postgres.test.js'], rationale: 'Tests atomic initial setup.' },
    ] };
    fs.writeFileSync(path.join(workDir, '.github/workflows/ci.yml'), 'npm run test:coverage\n');
    assert.throws(() => validateAuthorizationInventory(postgresInventory,
      ['server/policy.js', 'server/extra-policy.js', 'server/setup-policy.js'], workDir), /not executed/);
    fs.writeFileSync(path.join(workDir, '.github/workflows/ci.yml'), [
      'npm run test:coverage', 'services:', '  postgres:', '    image: postgres:17',
      'AUTHORIZATION_DATABASE_URL: postgres://user:pass@localhost/db',
    ].join('\n'));
    assert.doesNotThrow(() => validateAuthorizationInventory(postgresInventory,
      ['server/policy.js', 'server/extra-policy.js', 'server/setup-policy.js'], workDir));
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('C8 configuration matches the metric manifest and excludes none of its sources', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, '.c8-authorization.json'), 'utf8'));
  const current = JSON.parse(fs.readFileSync(path.join(root, 'scripts/authorization-coverage-manifest.json'), 'utf8'));
  assert.doesNotThrow(() => validateAuthorizationConfig(config, current));
  assert.doesNotThrow(() => validateAuthorizationConfig({ ...config, include: [...config.include].reverse() }, current));
  assert.throws(() => validateAuthorizationConfig({ ...config, include: config.include.slice(1) }, current), /does not match/);
  assert.throws(() => validateAuthorizationConfig({ ...config, include: [...config.include, config.include[0]] }, current), /does not match/);
  assert.throws(() => validateAuthorizationConfig({ ...config, exclude: ['**/server/**'] }, current), /must not define file exclusions/);
  assert.throws(() => validateAuthorizationConfig({ ...config, extension: ['.mjs'] }, current), /unsupported scope options/);
  assert.throws(() => validateAuthorizationConfig({ ...config, allowExternal: true }, current), /unsupported scope options/);
  assert.throws(() => validateAuthorizationConfig({ ...config, include: undefined }, current), /include list must be an array/);
  assert.throws(() => validateAuthorizationConfig({ ...config, all: false }, current), /must retain/);
  assert.throws(() => validateAuthorizationConfig({ ...config, clean: true }, current), /must retain/);
  assert.throws(() => validateAuthorizationConfig({ ...config, 'temp-directory': 'coverage/old' }, current), /must retain/);
});

function runC8Gate(workDir, sourceFile, rawDir) {
  const c8Bin = path.join(root, 'node_modules/c8/bin/c8.js');
  const configPath = path.join(workDir, 'c8.json');
  fs.writeFileSync(configPath, JSON.stringify({
    all: true,
    clean: true,
    include: ['**/*.js'],
    exclude: [],
    allowExternal: true,
    'temp-directory': rawDir,
    'reports-dir': path.join(workDir, 'report'),
  }));
  fs.mkdirSync(rawDir, { recursive: true });
  return spawnSync(process.execPath, [
    c8Bin, '--config', configPath, '--reporter=text', '--check-coverage', '--per-file',
    '--lines', '100', '--functions', '100', '--branches', '100', '--statements', '100', 'report',
  ], {
    cwd: workDir,
    encoding: 'utf8',
  });
}

test('real C8 per-file gate rejects an unvisited authorization source', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'authorization-c8-unvisited-'));
  try {
    const sourceFile = path.join(workDir, 'unvisited.js');
    fs.writeFileSync(sourceFile, 'module.exports = () => true;\n');
    const rawDir = path.join(workDir, 'raw');
    fs.mkdirSync(rawDir);
    const result = runC8Gate(workDir, sourceFile, rawDir);
    assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(`${result.stdout}\n${result.stderr}`, /ERROR: Coverage for (?:lines|statements)/);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('real C8 per-file gate rejects an executed source with an uncovered branch', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'authorization-c8-branch-'));
  try {
    const sourceFile = path.join(workDir, 'branch.js');
    const rawDir = path.join(workDir, 'raw');
    fs.writeFileSync(sourceFile, [
      'function choose(value) {',
      '  if (value === "hit") {',
      '    return "hit";',
      '  }',
      '  return "miss";',
      '}',
      'process.stdout.write(choose(process.argv[2]));',
      '',
    ].join('\n'));
    const execution = spawnSync(process.execPath, [sourceFile, 'hit'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_V8_COVERAGE: rawDir },
    });
    assert.equal(execution.status, 0, execution.stderr);
    const result = runC8Gate(workDir, sourceFile, rawDir);
    assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(`${result.stdout}\n${result.stderr}`, /ERROR: Coverage for (?:branches|statements)/);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('real C8 per-file gate accepts a source after every branch is executed', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'authorization-c8-covered-'));
  try {
    const sourceFile = path.join(workDir, 'covered.js');
    const rawDir = path.join(workDir, 'raw');
    fs.writeFileSync(sourceFile, [
      'function choose(value) {',
      '  if (value === "hit") return "hit";',
      '  return "miss";',
      '}',
      'process.stdout.write(choose("hit") + choose("miss"));',
      '',
    ].join('\n'));
    const execution = spawnSync(process.execPath, [sourceFile], {
      cwd: workDir,
      encoding: 'utf8',
      env: { ...process.env, NODE_V8_COVERAGE: rawDir },
    });
    assert.equal(execution.status, 0, execution.stderr);
    const result = runC8Gate(workDir, sourceFile, rawDir);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});
