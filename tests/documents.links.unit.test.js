'use strict';

/** Unit tests for structured task/project/page links in canonical documents. */

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeDoc,
  htmlToDoc,
  docToHtml,
  markdownToDoc,
  docToMarkdown,
} = require('../server/services/documents');
const { extractInternalLinks } = require('../server/services/documents/internal-links');

test('document links: task, project and page marks roundtrip through HTML and Markdown', () => {
  const markdown = '[Aufgabe](#task-t_1) [Projekt](#project-p_1) [Seite](#page-pg_1)';
  const doc = markdownToDoc(markdown);
  const marks = doc.blocks[0].content.filter((run) => run.marks.length).map((run) => run.marks[0]);
  assert.deepEqual(marks, [
    { type: 'link', kind: 'task', taskId: 't_1' },
    { type: 'link', kind: 'project', projectId: 'p_1' },
    { type: 'link', kind: 'page', pageId: 'pg_1' },
  ]);

  const html = docToHtml(doc);
  assert.match(html, /href="#task-t_1" data-task-id="t_1"/);
  assert.match(html, /href="#project-p_1" data-project-id="p_1"/);
  assert.match(html, /href="#page-pg_1" data-page-id="pg_1"/);
  assert.equal(docToMarkdown(htmlToDoc(html)), markdown + '\n');
  assert.deepEqual(extractInternalLinks(doc), [
    { type: 'task', id: 't_1', kind: 'task' },
    { type: 'project', id: 'p_1', kind: 'project' },
    { type: 'project_page', id: 'pg_1', kind: 'page' },
  ]);
});

test('document links: href is authoritative, invalid IDs degrade and extraction deduplicates', () => {
  const doc = htmlToDoc(
    '<p><a href="#task-good_1" data-task-id="wrong">gut</a>' +
    '<a href="#task-bad id" data-task-id="bad id">schlecht</a>' +
    '<a href="#task-good_1">nochmal</a>' +
    '<a href="javascript:alert(1)">xss</a></p>'
  );
  const runs = doc.blocks[0].content;
  assert.equal(runs[0].marks[0].taskId, 'good_1', 'data attribute must not override href');
  assert.equal(runs.some((run) => run.text === 'schlecht' && run.marks.length), false);
  assert.equal(runs.some((run) => run.text === 'xss' && run.marks.some((mark) => mark.type === 'link')), false);
  assert.deepEqual(extractInternalLinks(doc), [{ type: 'task', id: 'good_1', kind: 'task' }]);

  const normalized = normalizeDoc({
    version: 1,
    blocks: [{ type: 'paragraph', content: [
      { text: 'invalid', marks: [{ type: 'link', kind: 'project', projectId: 'bad id' }] },
      { text: 'valid', marks: [{ type: 'link', kind: 'project', projectId: 'p_valid' }] },
    ] }],
  });
  assert.equal(normalized.blocks[0].content[0].marks.length, 0);
  assert.equal(normalized.blocks[0].content[1].marks[0].projectId, 'p_valid');
});

test('document links: legacy page aliases and existing URL/asset marks remain compatible', () => {
  const legacy = markdownToDoc('[Legacy](mytodos://page/pg_old) [Alias](page:pg_alias) [Web](https://example.com)');
  const marks = legacy.blocks[0].content.filter((run) => run.marks.length).map((run) => run.marks[0]);
  assert.deepEqual(marks[0], { type: 'link', kind: 'page', pageId: 'pg_old' });
  assert.deepEqual(marks[1], { type: 'link', kind: 'page', pageId: 'pg_alias' });
  assert.deepEqual(marks[2], { type: 'link', kind: 'url', href: 'https://example.com' });
  assert.match(docToHtml(legacy), /https:\/\/example\.com/);
});
