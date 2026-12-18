'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeDoc,
  htmlToDoc,
  docToHtml,
  markdownToDoc,
  docToMarkdown,
  extractText,
  isSafeUrl,
} = require('../server/services/documents');

test('documents schema: block IDs, marks, structured links, unknown blocks', () => {
  const doc = normalizeDoc({
    version: 1,
    blocks: [
      { id: 'blk_keep', type: 'heading', level: 9, text: '  Titel  ' },
      { id: 'blk_keep', type: 'paragraph', content: [{ text: 'dup', marks: ['bold', 'bold'] }] },
      {
        type: 'paragraph',
        content: [
          { text: 'seite', marks: [{ type: 'link', kind: 'page', pageId: 'pg_1' }] },
          { text: ' datei', marks: [{ type: 'link', kind: 'asset', attachmentId: 'att_1' }] },
          { text: ' böse', marks: [{ type: 'link', kind: 'url', href: 'javascript:alert(1)' }] },
        ],
      },
      { type: 'table', rows: [[{ type: 'paragraph', content: 'A' }]], caption: 'X' },
    ],
  });
  assert.equal(doc.version, 1);
  assert.equal(doc.blocks.length, 4);
  assert.equal(doc.blocks[0].id, 'blk_keep');
  assert.equal(doc.blocks[0].level, 3);
  assert.equal(doc.blocks[0].content[0].text, 'Titel');
  assert.notEqual(doc.blocks[1].id, 'blk_keep', 'duplicate IDs must be reassigned');
  assert.match(doc.blocks[1].id, /^blk_/);
  assert.equal(doc.blocks[1].content[0].marks.length, 1);
  const links = doc.blocks[2].content.filter((r) => r.marks.some((m) => m.type === 'link'));
  assert.deepEqual(links[0].marks[0], { type: 'link', kind: 'page', pageId: 'pg_1' });
  assert.deepEqual(links[1].marks[0], { type: 'link', kind: 'asset', attachmentId: 'att_1' });
  assert.equal(links[2], undefined, 'unsafe href must not become a link mark');
  assert.equal(doc.blocks[3].type, 'unknown');
  assert.deepEqual(doc.blocks[3].original, { type: 'table', rows: [[{ type: 'paragraph', content: 'A' }]], caption: 'X' });
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('/api/attachments/att_1'), true);
  assert.throws(() => normalizeDoc({ version: 2, blocks: [] }), /Nicht unterstützte Dokumentversion/);
  assert.throws(() => normalizeDoc({ version: 1, blocks: 'x' }), /blocks/);
});

test('documents html converter: directed parse/render, IDs stable, unsafe output escaped', () => {
  const html = [
    '<h2>Titel</h2>',
    '<p>Hallo <strong>fett</strong> <em>kursiv</em> <code>code</code> <br>Zeile ',
    '<a href="https://example.com">Web</a> <a href="javascript:alert(1)">bad</a></p>',
    '<ul><li>A<ul><li>A1</li></ul></li><li>B</li></ul>',
    '<ol><li>Eins</li><li>Zwei</li></ol>',
    '<ul class="checklist"><li class="checked">Erledigt</li><li>Offen</li></ul>',
    '<pre><code class="language-js">let x = 1;</code></pre>',
    '<blockquote>Zitat</blockquote>',
    '<hr>',
    '<p><img src="/api/attachments/att_9" alt="Bild" width="320"></p>',
  ].join('');
  const doc = htmlToDoc(html);
  const types = doc.blocks.map((b) => b.type);
  assert.deepEqual(types, [
    'heading', 'paragraph', 'list', 'list',
    'checklist_item', 'checklist_item', 'code', 'quote', 'divider', 'image',
  ]);
  assert.equal(doc.blocks[0].level, 2);
  const para = doc.blocks[1];
  assert.ok(para.content.some((r) => r.text === 'fett' && r.marks.some((m) => m.type === 'bold')));
  assert.ok(para.content.some((r) => r.type === 'linebreak'));
  assert.ok(para.content.some((r) => r.text === 'Web' && r.marks.some((m) => m.type === 'link' && m.kind === 'url')));
  assert.ok(para.content.some((r) => (r.text || '').includes('bad') && !r.marks.some((m) => m.type === 'link')));

  const nested = doc.blocks[2];
  assert.equal(nested.items.length, 2);
  assert.equal(nested.items[0].content[0].text, 'A');
  assert.equal(nested.items[0].children[0].type, 'list');
  assert.equal(nested.items[0].children[0].items[0].content[0].text, 'A1');

  assert.equal(doc.blocks[3].ordered, true);
  assert.equal(doc.blocks[4].checked, true);
  assert.equal(doc.blocks[5].checked, false);
  assert.equal(doc.blocks[6].language, 'js');
  assert.equal(doc.blocks[9].attachmentId, 'att_9');
  assert.equal(doc.blocks[9].width, 320);

  const rendered = docToHtml(doc);
  assert.ok(rendered.includes(`data-block-id="${doc.blocks[0].id}"`));
  assert.ok(rendered.includes('<h2 data-block-id="'));
  assert.ok(rendered.includes('<strong>fett</strong>'));
  assert.ok(rendered.includes('class="language-js"'));
  assert.ok(!rendered.includes('javascript:'), 'unsafe links never render');

  // Top-level block IDs survive the derived HTML round-trip.
  const again = htmlToDoc(rendered);
  assert.deepEqual(
    again.blocks.map((b) => b.id),
    doc.blocks.map((b) => b.id)
  );

  // Text with HTML metacharacters must be escaped by the renderer.
  const evil = normalizeDoc({
    version: 1,
    blocks: [{
      type: 'paragraph',
      content: [{ text: '<script>alert(1)</script>', marks: [{ type: 'link', kind: 'url', href: 'https://example.com/?a=1&b=2' }] }],
    }],
  });
  const evilHtml = docToHtml(evil);
  assert.ok(evilHtml.includes('&lt;script&gt;'));
  assert.ok(!evilHtml.includes('<script>'));
  assert.ok(evilHtml.includes('href="https://example.com/?a=1&amp;b=2"'));
});

test('documents markdown converter: subset round-trip, anchors, structured links', () => {
  const md = [
    '# Überschrift',
    '',
    'Text mit **fett**, *kursiv*, ~~weg~~, `code` und [Link](https://example.com).',
    '',
    '- Punkt A',
    '  - Punkt A1',
    '- Punkt B',
    '',
    '1. Eins',
    '2. Zwei',
    '',
    '- [x] Fertig',
    '- [ ] Offen',
    '',
    '```js',
    'const x = 1;',
    '```',
    '',
    '> Zitat',
    '',
    '---',
    '',
    '![Bild](/api/attachments/att_7 "Titel")',
  ].join('\n');
  const doc = markdownToDoc(md);
  const types = doc.blocks.map((b) => b.type);
  assert.deepEqual(types, [
    'heading', 'paragraph', 'list', 'list',
    'checklist_item', 'checklist_item', 'code', 'quote', 'divider', 'image',
  ]);
  assert.equal(doc.blocks[0].level, 1);
  const para = doc.blocks[1];
  assert.ok(para.content.some((r) => r.text === 'fett' && r.marks.some((m) => m.type === 'bold')));
  assert.ok(para.content.some((r) => r.text === 'kursiv' && r.marks.some((m) => m.type === 'italic')));
  assert.ok(para.content.some((r) => r.text === 'weg' && r.marks.some((m) => m.type === 'strike')));
  assert.ok(para.content.some((r) => r.text === 'code' && r.marks.some((m) => m.type === 'code')));
  assert.ok(para.content.some((r) => r.text === 'Link' && r.marks.some((m) => m.type === 'link' && m.href === 'https://example.com')));
  const list = doc.blocks[2];
  assert.equal(list.items.length, 2);
  assert.equal(list.items[0].children[0].items[0].content[0].text, 'Punkt A1');
  assert.equal(doc.blocks[3].ordered, true);
  assert.equal(doc.blocks[4].checked, true);
  assert.equal(doc.blocks[5].checked, false);
  assert.equal(doc.blocks[6].text, 'const x = 1;');
  assert.equal(doc.blocks[9].attachmentId, 'att_7');
  assert.equal(doc.blocks[9].title, 'Titel');

  const withAnchors = docToMarkdown(doc, { blockIds: true });
  assert.ok(withAnchors.includes(`<!-- ${doc.blocks[0].id} -->`));
  const roundtrip = markdownToDoc(withAnchors);
  assert.deepEqual(
    roundtrip.blocks.map((b) => b.id),
    doc.blocks.map((b) => b.id),
    'top-level block anchors survive Markdown round-trip'
  );
  // Hard line breaks must not leak trailing spaces into text.
  const linebreakDoc = normalizeDoc({
    version: 1,
    blocks: [{ type: 'paragraph', content: [{ text: 'a' }, { type: 'linebreak' }, { text: 'b' }] }],
  });
  const lbMd = docToMarkdown(linebreakDoc);
  const lbBack = markdownToDoc(lbMd);
  assert.deepEqual(lbBack.blocks[0].content, linebreakDoc.blocks[0].content);

  // Structured page link mark survives Markdown round-trip.
  const pageLinkDoc = normalizeDoc({
    version: 1,
    blocks: [{
      type: 'paragraph',
      content: [{ text: 'Siehe', marks: [{ type: 'link', kind: 'page', pageId: 'pg_x' }] }],
    }],
  });
  const pageMd = docToMarkdown(pageLinkDoc);
  assert.ok(pageMd.includes('(#page-pg_x)'));
  const pageBack = markdownToDoc(pageMd);
  assert.deepEqual(pageBack.blocks[0].content[0].marks[0], { type: 'link', kind: 'page', pageId: 'pg_x' });
});

test('documents extractText: plain text without HTML/Markdown syntax', () => {
  const doc = htmlToDoc('<h1>Titel</h1><p>Hallo <strong>Welt</strong></p><ul><li>A</li><li>B</li></ul>');
  const text = extractText(doc);
  assert.ok(text.includes('Titel'));
  assert.ok(text.includes('Hallo Welt'));
  assert.ok(text.includes('- A'));
  assert.ok(!text.includes('<'));
  assert.ok(!text.includes('**'));
});
