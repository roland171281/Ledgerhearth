'use strict';

const { parseMarkdown, markdownToDoc } = require('./markdown/parse-block-core');
const { docToMarkdown } = require('./markdown/render');
const { parseInline, parseInlineRuns } = require('./markdown/inline');

module.exports = {
  markdownToDoc,
  docToMarkdown,
  parseMarkdown,
  parseInline,
  parseInlineRuns,
};
