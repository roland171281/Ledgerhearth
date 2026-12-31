// Checks source header shape and JSDoc on supported exported function forms.
'use strict';

const espree = require('espree');

/** Check for a leading descriptive comment after source directives.
 * @param {string} source Source file contents.
 * @param {string} extension File extension used to apply JavaScript directives.
 * @returns {boolean} Whether a leading line or block comment exists.
 */
function hasModuleHeader(source, extension) {
  if (typeof source !== 'string' || typeof extension !== 'string') return false;
  const lines = source.split(/\r\n|\n/);
  let index = lines[0]?.startsWith('#!') ? 1 : 0;
  while (index < lines.length && lines[index].trim() === '') index += 1;
  if (extension === '.js' && /^['"]use strict['"];?$/.test(lines[index]?.trim() ?? '')) {
    index += 1;
    while (index < lines.length && lines[index].trim() === '') index += 1;
  }
  const header = (lines[index] ?? '').trimStart();
  return header.startsWith('//') || header.startsWith('/*');
}

function parseJavaScript(source) {
  let firstError;
  for (const sourceType of ['module', 'script']) {
    try {
      return espree.parse(source, {
        ecmaVersion: 'latest', sourceType, comment: true, range: true, allowHashBang: true,
      });
    } catch (error) {
      if (!firstError) firstError = error;
    }
  }
  throw firstError;
}

/** Find supported exported function declarations without a directly leading JSDoc block.
 * @param {string} source JavaScript source text.
 * @returns {string[]} Names of functions missing a JSDoc block.
 * @throws {TypeError|SyntaxError} If source is not text or cannot be parsed.
 */
function exportedFunctionsWithoutJsDoc(source) {
  if (typeof source !== 'string') throw new TypeError('source must be a string');
  const ast = parseJavaScript(source);
  const comments = ast.comments ?? [];
  return ast.body
    .filter((node) => node.type === 'ExportNamedDeclaration'
      && node.declaration?.type === 'FunctionDeclaration')
    .filter((node) => !hasDirectJsDoc(source, node, comments))
    .map((node) => node.declaration.id?.name ?? '(anonymous)');
}

function hasDirectJsDoc(source, node, comments) {
  const preceding = comments.filter((comment) => comment.range[1] <= node.start).at(-1);
  return preceding?.type === 'Block'
    && preceding.value.startsWith('*')
    && source.slice(preceding.range[1], node.start).trim() === '';
}

module.exports = { hasModuleHeader, exportedFunctionsWithoutJsDoc };
