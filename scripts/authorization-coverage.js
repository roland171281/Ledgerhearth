'use strict';

/** Coverage manifest and LCOV validation for the authorization gate. */
const fs = require('node:fs');
const path = require('node:path');

const REVIEWED_AUTHORIZATION_SOURCES = Object.freeze([
  'server/app.js', 'server/auth/middleware.js', 'server/auth/session.js', 'server/store.js',
  'server/auth/rate-limit.js', 'server/repositories/user-repo.js',
  'server/repositories/user-repo/user-account-administration.js',
  'server/repositories/user-repo/user-authentication.js',
  'server/repositories/user-repo/user-initial-setup.js',
  'server/repositories/user-repo/user-account-removal.js',
  'server/repositories/user-repo/user-api-tokens.js',
  'server/repositories/user-repo/user-preferences.js',
  'server/repositories/membership-lock.js',
  'server/repositories/task-repo.js', 'server/repositories/pages-repo/pages-repo-setup.js',
  'server/services/link-service.js',
  'server/repositories/task-repo/task-state-projection.js', 'server/repositories/task-repo/task-lifecycle.js',
  'server/repositories/task-repo/task-mutations.js', 'server/services/project-access.js',
  'server/repositories/project-repo/project-lifecycle.js',
  'server/repositories/project-repo/project-membership.js',
  'server/repositories/project-repo/project-records.js',
  'server/repositories/project-repo/project-task-assignment.js', 'server/repositories/comment-repo.js',
  'server/services/document-preservation.js',
  'server/repositories/subtask-repo.js', 'server/repositories/attachment-repo.js',
  'server/repositories/pages-repo/pages-repo-read-and-create.js', 'server/repositories/pages-repo/pages-repo-mutations.js',
  'server/repositories/history-repo.js', 'server/repositories/history-document-projection.js',
  'server/repositories/project-journal-repo.js',
  'server/repositories/diary-repo.js', 'server/repositories/tag-repo.js',
  'server/repositories/search-repo.js', 'server/repositories/project-repo.js',
  'server/repositories/pages-repo.js', 'server/services/link-service/link-service-core.js',
  'server/services/link-service/link-service-queries.js', 'server/services/sse-hub.js',
  'server/routes/auth-routes.js', 'server/routes/task-routes.js', 'server/routes/project-routes.js',
  'server/routes/admin-routes.js',
  'server/routes/pages-routes.js', 'server/routes/history-routes.js', 'server/routes/diary-routes.js',
  'server/routes/link-routes.js', 'server/routes/search-routes.js', 'server/routes/tag-routes.js',
  'server/routes/state-routes.js', 'server/routes/admin/admin-routes-fn-01.js',
  'server/routes/admin/admin-route-dispatcher.js',
  'server/routes/admin/admin-user-routes.js', 'server/routes/admin/admin-system-routes.js',
  'mcp/http.js', 'mcp/tools/handlers.js',
  'mcp/tools/project-handlers.js', 'mcp/tools/search-handler.js', 'mcp/server.js',
  'desktop/ipc.js', 'desktop/window.js', 'desktop/preload.js',
  'server/routes/attachment-routes.js',
  'scripts/project-owner-remediation.js',
]);

/**
 * Split an LCOV report into one record per source file.
 * @param {string} source Raw LCOV report text.
 * @returns {string[]} Source-file records with normalized line endings.
 */
function parseLcov(source) {
  return String(source).replace(/\r\n?/g, '\n')
    .split(/(?=^SF:)/m)
    .filter((record) => record.startsWith('SF:'));
}

/**
 * Validate that every reviewed source has a unique, fully executed LCOV record.
 * @param {{ files: string[] }} manifest Authorization coverage manifest.
 * @param {string[]} records Parsed LCOV source-file records.
 * @param {string} rootDir Repository root used to resolve manifest paths.
 * @returns {void} Returns when every manifest source is fully covered.
 * @throws {Error} If the manifest is malformed or any source is missing/uncovered.
 */
function validateAuthorizationCoverage(manifest, records, rootDir) {
  if (!Array.isArray(manifest?.files) || manifest.files.length === 0) {
    throw new Error('Authorization coverage manifest must contain files');
  }
  if (!Array.isArray(records)) throw new Error('Authorization coverage records must be an array');
  for (const file of manifest.files) {
    if (typeof file !== 'string' || !file.trim() || path.isAbsolute(file) || file.split(/[\\/]/).includes('..')) {
      throw new Error(`Invalid authorization coverage path: ${String(file)}`);
    }
  }
  const expected = new Set(manifest.files);
  if (expected.size !== manifest.files.length) throw new Error('Authorization coverage manifest contains duplicate files');

  for (const file of expected) {
    const sourcePath = path.resolve(rootDir, file);
    if (!sourcePath.startsWith(`${path.resolve(rootDir)}${path.sep}`) || !fs.statSync(sourcePath, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`Authorization coverage source does not exist as a file: ${file}`);
    }
    const matches = records.filter((record) => record.startsWith(`SF:${file}\n`));
    if (matches.length !== 1) throw new Error(`Expected one LCOV record for authorization source: ${file}`);
    const found = (field) => matches[0].match(new RegExp(`^${field}:(\\d+)$`, 'm'))?.[1];
    const foundLines = Number(found('LF') ?? 0);
    const hitLines = Number(found('LH') ?? 0);
    if (foundLines === 0 || hitLines !== foundLines) {
      throw new Error(`Authorization source is not fully covered: ${file} (${hitLines}/${foundLines} lines)`);
    }
  }
}

/**
 * Ensure runtime sentinels occur once and have at least one executed line.
 * @param {string[]} records Parsed LCOV source-file records.
 * @param {string[]} requiredFiles Required repository-relative LCOV source paths.
 * @returns {void} Returns when every runtime sentinel has executed lines.
 * @throws {Error} If a sentinel record is missing, duplicated, or unexecuted.
 */
function validateExecutedSentinels(records, requiredFiles) {
  for (const requiredFile of requiredFiles) {
    const matches = records.filter((record) => record.startsWith(`SF:${requiredFile}\n`));
    if (matches.length !== 1) throw new Error(`Expected one coverage record for runtime sentinel: ${requiredFile}`);
    const lineHits = Number(matches[0].match(/^LH:(\d+)$/m)?.[1] ?? 0);
    if (lineHits === 0) throw new Error(`Coverage report has no executed lines for ${requiredFile}`);
  }
}

/** Read only suite-file entries from arrays executed by the full runner. */
function parseExecutedSuites(runnerSource, packageConfig, postgresRunnerSource, coverageRunnerSource, workflowSource) {
  const arrays = ['UNIT_TESTS', 'API_TESTS', 'STATIC_TESTS', 'E2E_TESTS'];
  const suites = new Set();
  for (const name of arrays) {
    const body = runnerSource.match(new RegExp(`^${name}=\\(\\n([\\s\\S]*?)^\\)`, 'm'))?.[1] || '';
    for (const line of body.split('\n')) {
      const suite = line.trim();
      if (/^tests\/[\w.-]+(?:\/[\w.-]+)*\.js$/.test(suite)) suites.add(suite);
    }
  }
  const desktopScript = packageConfig.scripts?.['test:desktop'] || '';
  if (/\btests\/desktop\.smoke\.js\b/.test(desktopScript)) suites.add('tests/desktop.smoke.js');
  const postgresScript = packageConfig.scripts?.['test:authorization-postgres'] || '';
  const postgresSuites = postgresRunnerSource.match(
    /^\s*"\$NODE_BIN" --test-concurrency=1 --test ((?:tests\/[\w.-]+-postgres\.test\.js)(?:\s+tests\/[\w.-]+-postgres\.test\.js)*)\s*$/m
  )?.[1]?.split(' ') || [];
  if (postgresScript === './scripts/run-authorization-postgres.sh' && postgresSuites.length > 0 &&
      /(?:^|&&)\s*npm run test:authorization-postgres(?:\s|$)/m.test(coverageRunnerSource) &&
      /^\s*npm run test:coverage\s*$/m.test(workflowSource) &&
      /^\s*image:\s*postgres:17\s*$/m.test(workflowSource) &&
      /^\s*AUTHORIZATION_DATABASE_URL:\s*postgres:\/\//m.test(workflowSource)) {
    for (const suite of postgresSuites) suites.add(suite);
  }
  return suites;
}

/** Ensure explicitly mapped policy cases exist as named tests in registered suites. */
function validateNamedCases(entry, rootDir, allCaseIds) {
  if (entry.cases === undefined) return;
  if (!Array.isArray(entry.cases) || entry.cases.length === 0) {
    throw new Error(`Authorization named cases must be a non-empty array: ${entry.source}`);
  }
  const testSources = entry.tests.map((test) => fs.readFileSync(path.join(rootDir, test), 'utf8'));
  for (const policyCase of entry.cases) {
    if (typeof policyCase.id !== 'string' || !policyCase.id || allCaseIds.has(policyCase.id) ||
        typeof policyCase.test !== 'string' || !policyCase.test || !['allow', 'deny'].includes(policyCase.decision)) {
      throw new Error(`Invalid or duplicate authorization named case: ${entry.source}`);
    }
    allCaseIds.add(policyCase.id);
    const escapedTitle = policyCase.test.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const declaration = new RegExp(`^\\s*test\\(\\s*(?:'${escapedTitle}'|"${escapedTitle}"|\\x60${escapedTitle}\\x60)\\s*,`, 'm');
    if (!testSources.some((source) => declaration.test(source))) {
      throw new Error(`Authorization named case has no matching test: ${policyCase.id}`);
    }
  }
}

/**
 * Validate the reviewed semantic authorization inventory and its test suites.
 * @param {{ semanticChecks: Array<{ source: string, tests: string[], rationale: string, cases?: Array<{ id: string, test: string, decision: 'allow'|'deny' }> }> }} manifest Authorization inventory.
 * @param {string[]} requiredSources Exact reviewed source list that must remain represented.
 * @param {string} rootDir Repository root used to resolve source and test paths.
 * @returns {void} Returns when inventory entries and referenced files are valid.
 * @throws {Error} If an entry is missing, duplicated, undocumented, or references absent files.
 */
function validateAuthorizationInventory(manifest, requiredSources, rootDir) {
  if (!Array.isArray(manifest?.semanticChecks)) throw new Error('Authorization semantic checks must be an array');
  const actual = manifest.semanticChecks.map((entry) => entry?.source);
  if (new Set(actual).size !== actual.length || actual.length !== requiredSources.length ||
      requiredSources.some((source) => !actual.includes(source))) {
    throw new Error('Authorization semantic source inventory does not match the reviewed source list');
  }
  const runnerSource = fs.readFileSync(path.join(rootDir, 'scripts/run-tests.sh'), 'utf8');
  const packageConfig = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const postgresRunnerSource = packageConfig.scripts?.['test:authorization-postgres']
    ? fs.readFileSync(path.join(rootDir, 'scripts/run-authorization-postgres.sh'), 'utf8') : '';
  const coverageRunnerSource = fs.readFileSync(path.join(rootDir, 'scripts/run-coverage.sh'), 'utf8');
  const workflowPath = path.join(rootDir, '.github/workflows/ci.yml');
  const workflowSource = fs.readFileSync(workflowPath, 'utf8');
  const registeredSuites = parseExecutedSuites(runnerSource, packageConfig, postgresRunnerSource, coverageRunnerSource, workflowSource);
  const namedCaseIds = new Set();
  for (const entry of manifest.semanticChecks) {
    if (!Array.isArray(entry.tests) || entry.tests.length === 0 || !entry.rationale?.trim()) {
      throw new Error(`Authorization semantic source lacks tests or rationale: ${entry.source}`);
    }
    for (const relativePath of [entry.source, ...entry.tests]) {
      if (typeof relativePath !== 'string' || path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes('..')) {
        throw new Error(`Invalid authorization inventory path: ${String(relativePath)}`);
      }
      const target = path.resolve(rootDir, relativePath);
      if (!target.startsWith(`${path.resolve(rootDir)}${path.sep}`) || !fs.statSync(target, { throwIfNoEntry: false })?.isFile()) {
        throw new Error(`Authorization inventory file does not exist: ${relativePath}`);
      }
    }
    for (const suite of entry.tests) {
      if (!registeredSuites.has(suite)) throw new Error(`Authorization semantic suite is not executed by the full test run: ${suite}`);
    }
    validateNamedCases(entry, rootDir, namedCaseIds);
  }
}

/**
 * Validate the C8 scope and output paths against the reviewed metric manifest.
 * @param {{ include: string[], exclude?: string[], all: boolean, clean: boolean, 'temp-directory': string, 'reports-dir': string }} config C8 authorization configuration.
 * @param {{ files: string[] }} manifest Authorization coverage manifest.
 * @returns {void} Returns when C8 includes exactly the reviewed sources.
 * @throws {Error} If C8 can omit a source, clear retained data, or write elsewhere.
 */
function validateAuthorizationConfig(config, manifest) {
  if (!Array.isArray(config?.include)) throw new Error('C8 authorization include list must be an array');
  if (!Array.isArray(config.exclude) || config.exclude.length !== 0) {
    throw new Error('C8 authorization config must not define file exclusions');
  }
  const includes = new Set(config.include);
  if (includes.size !== config.include.length || includes.size !== manifest.files.length ||
      manifest.files.some((file) => !includes.has(file))) {
    throw new Error('C8 authorization include list does not match authorization-coverage-manifest.json');
  }
  const allowed = new Set(['all', 'clean', 'include', 'exclude', 'extension', 'reports-dir', 'temp-directory']);
  const unknown = Object.keys(config).find((key) => !allowed.has(key));
  if (unknown || !Array.isArray(config.extension) || config.extension.length !== 1 || config.extension[0] !== '.js') {
    throw new Error(`C8 authorization config has unsupported scope options: ${unknown || 'extension'}`);
  }
  if (config.all !== true || config.clean !== false || config['temp-directory'] !== 'coverage/tmp' ||
      config['reports-dir'] !== 'coverage/authorization') {
    throw new Error('C8 authorization report must retain the full-run coverage/tmp data and focused report directory');
  }
}

module.exports = {
  parseLcov,
  validateAuthorizationCoverage,
  validateExecutedSentinels,
  validateAuthorizationInventory,
  validateAuthorizationConfig,
  REVIEWED_AUTHORIZATION_SOURCES,
};
