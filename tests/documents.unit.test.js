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
  BLOCK_TYPES,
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
      { type: 'table', rows: 'kaputt', caption: 'X' },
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
  assert.deepEqual(doc.blocks[3].original, { type: 'table', rows: 'kaputt', caption: 'X' });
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

test('documents tables: schema limits, HTML/Markdown roundtrip and extraction', () => {
  assert.ok(BLOCK_TYPES.has('table'));
  const doc = normalizeDoc({
    version: 1,
    blocks: [
      {
        type: 'table',
        caption: '  Messwerte  ',
        align: ['right', 'unsinn'],
        rows: [
          [{ content: 'x' }, { text: 'y' }],
          [{ content: [{ text: '1', marks: [{ type: 'bold' }] }] }, { content: [{ type: 'math', tex: 'x|y' }] }],
          [{ content: '3' }],
        ],
      },
      { type: 'table', header: false, rows: [['a'], ['b']] },
    ],
  });
  const table = doc.blocks[0];
  assert.equal(table.type, 'table');
  assert.match(table.id, /^blk_/);
  assert.equal(table.caption, 'Messwerte');
  assert.equal(table.header, true);
  assert.equal(table.rows.length, 3);
  assert.equal(table.rows[2].length, 2, 'short rows are padded to a rectangular grid');
  assert.deepEqual(table.rows[2][1], { content: [] });
  assert.deepEqual(table.align, ['right', '']);
  assert.deepEqual(table.rows[1][0].content[0].marks, [{ type: 'bold' }]);
  assert.equal(doc.blocks[1].header, false);
  assert.equal(doc.blocks[1].caption, '');
  assert.equal(doc.blocks[1].align, undefined, 'empty alignment is omitted');

  // Limits throw clear German validation errors.
  assert.throws(() => normalizeDoc({ version: 1, blocks: [{ type: 'table', rows: Array.from({ length: 201 }, () => ['a']) }] }), /zu viele Zeilen/);
  assert.throws(() => normalizeDoc({ version: 1, blocks: [{ type: 'table', rows: [Array.from({ length: 51 }, () => 'a')] }] }), /zu viele Spalten/);
  assert.throws(() => normalizeDoc({ version: 1, blocks: [{ type: 'table', rows: Array.from({ length: 200 }, () => Array.from({ length: 11 }, () => 'a')) }] }), /zu viele Zellen/);
  assert.throws(() => normalizeDoc({ version: 1, blocks: [{ type: 'table', rows: [['a'.repeat(100001)]] }] }), /zu viel Text/);

  // HTML rendering is canonical and round-trips header/caption/alignment/inline content.
  const html = docToHtml(doc);
  assert.ok(html.includes('data-block-id="' + table.id + '"'));
  assert.ok(html.includes('<caption>Messwerte</caption>'));
  assert.ok(html.includes('<thead><tr><th data-align="right">x</th><th>y</th></tr></thead>'));
  assert.ok(html.includes('<td data-align="right"><strong>1</strong></td>'));
  assert.ok(html.includes('data-math="inline" data-tex="x|y"'));
  const fromHtml = htmlToDoc(html);
  assert.equal(fromHtml.blocks[0].type, 'table');
  assert.equal(fromHtml.blocks[0].header, true);
  assert.equal(fromHtml.blocks[0].caption, 'Messwerte');
  assert.deepEqual(fromHtml.blocks[0].align, ['right', '']);
  assert.equal(fromHtml.blocks[0].rows[2].length, 2);
  assert.deepEqual(fromHtml.blocks[0].rows[1][0].content[0].marks, [{ type: 'bold' }]);
  assert.equal(fromHtml.blocks[0].rows[1][1].content[0].tex, 'x|y');
  assert.equal(fromHtml.blocks[1].header, false);

  // GFM pipe-table rendering/parsing keeps alignment, escaped pipes and caption.
  const md = docToMarkdown(doc);
  assert.ok(md.includes('| x | y |'));
  assert.ok(md.includes('| ---: | --- |'));
  assert.ok(md.includes('| **1** | $x\\|y$ |'));
  assert.ok(md.includes(': Messwerte'));
  const fromMd = markdownToDoc(md);
  assert.equal(fromMd.blocks[0].type, 'table');
  assert.equal(fromMd.blocks[0].caption, 'Messwerte');
  assert.deepEqual(fromMd.blocks[0].align, ['right', '']);
  assert.equal(fromMd.blocks[0].rows[2][1].content.length, 0);
  assert.deepEqual(fromMd.blocks[0].rows[1][0].content[0].marks, [{ type: 'bold' }]);
  assert.equal(fromMd.blocks[0].rows[1][1].content[0].tex, 'x|y');

  // HTML line breaks inside cells become inline linebreaks, not broken rows.
  const brDoc = htmlToDoc('<table><tr><th>A</th></tr><tr><td>a<br>b</td></tr></table>');
  assert.equal(brDoc.blocks[0].type, 'table');
  assert.ok(brDoc.blocks[0].rows[1][0].content.some((r) => r.type === 'linebreak'));
  assert.ok(docToMarkdown(brDoc).includes('a<br>b'));

  // Plain text extraction includes caption and readable rows.
  const text = extractText(doc);
  assert.ok(text.includes('Messwerte'));
  assert.ok(text.includes('x | y'));
  assert.ok(text.includes('1 | $x|y$'));
  assert.ok(text.includes('3 |'));
});

test('documents tables: cell background palette, validation, legacy values and HTML roundtrip', () => {
  const { isValidTableCellBg } = require('../server/services/documents/schema');
  const hues = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'];
  const tones = [1, 2, 3, 4];
  for (const hue of hues) {
    for (const tone of tones) {
      const key = `${hue}-${tone}`;
      assert.equal(isValidTableCellBg(key), true, `${key} must be a valid cell background`);
    }
  }
  for (const legacy of ['gray', 'yellow', 'green', 'red', 'blue']) {
    assert.equal(isValidTableCellBg(legacy), true, `legacy background ${legacy} must stay valid`);
  }
  for (const bad of ['', '  ', 'magenta-1', 'red-0', 'red-5', 'red-10', 'black', 'red-blue', 'blue-1-2', '<script>']) {
    assert.equal(isValidTableCellBg(bad), false, `${JSON.stringify(bad)} must be rejected`);
  }

  // Normalization accepts all palette values (case-insensitive) on both th/td
  // and legacy cell shapes, and drops unknown/invalid backgrounds.
  const doc = normalizeDoc({
    version: 1,
    blocks: [{
      type: 'table',
      rows: [
        [
          { content: [{ text: 'A' }], bg: ' Red-3 ' },
          { content: [{ text: 'B' }], background: 'blue-4' },
          { content: [{ text: 'C' }], bg: 'yellow' },
          { content: [{ text: 'D' }], bg: 'magenta-1' },
        ],
        [
          { content: [{ text: 'a' }], bg: 'teal-1' },
          { content: [{ text: 'b' }], bg: 'pink-4' },
          { content: [{ text: 'c' }], bg: 'red-0' },
          { content: [{ text: 'd' }] },
        ],
      ],
    }],
  });
  const table = doc.blocks[0];
  assert.equal(table.rows[0][0].bg, 'red-3');
  assert.equal(table.rows[0][1].bg, 'blue-4');
  assert.equal(table.rows[0][2].bg, 'yellow');
  assert.equal(table.rows[0][3].bg, undefined);
  assert.equal(table.rows[1][0].bg, 'teal-1');
  assert.equal(table.rows[1][1].bg, 'pink-4');
  assert.equal(table.rows[1][2].bg, undefined);
  assert.equal(table.rows[1][3].bg, undefined);

  const html = docToHtml(doc);
  assert.match(html, /<th data-bg="red-3">A<\/th>/);
  assert.match(html, /<th data-bg="blue-4">B<\/th>/);
  assert.match(html, /<th data-bg="yellow">C<\/th>/);
  assert.match(html, /<td data-bg="teal-1">a<\/td>/);
  assert.match(html, /<td data-bg="pink-4">b<\/td>/);
  assert.doesNotMatch(html, /magenta|red-0/);

  const roundtrip = htmlToDoc(html);
  assert.equal(roundtrip.blocks[0].rows[0][0].bg, 'red-3');
  assert.equal(roundtrip.blocks[0].rows[0][1].bg, 'blue-4');
  assert.equal(roundtrip.blocks[0].rows[0][2].bg, 'yellow');
  assert.equal(roundtrip.blocks[0].rows[1][0].bg, 'teal-1');
  assert.equal(roundtrip.blocks[0].rows[1][1].bg, 'pink-4');

  // Imported HTML: valid palette + legacy backgrounds survive; invalid ones are ignored.
  const imported = htmlToDoc('<table><tr><th data-bg="GREEN-2">H</th><td data-bg="blue">L</td></tr><tr><td data-bg="purple-4">P</td><td data-bg="bogus-9">X</td></tr></table>');
  const impRows = imported.blocks[0].rows;
  assert.equal(impRows[0][0].bg, 'green-2');
  assert.equal(impRows[0][1].bg, 'blue');
  assert.equal(impRows[1][0].bg, 'purple-4');
  assert.equal(impRows[1][1].bg, undefined);
  assert.doesNotMatch(docToHtml(imported), /bogus-9/);
});

test('documents code block: language validation and HTML/Markdown roundtrip', () => {
  const doc = normalizeDoc({
    version: 1,
    blocks: [
      { type: 'code', language: '  c++  ', text: 'int main() {}' },
      { type: 'code', language: 'C#', text: 'Console.WriteLine();' },
      { type: 'code', language: '<script>', text: 'evil()' },
      { type: 'code', language: 'foo bar', text: 'invalid space' },
    ],
  });
  assert.equal(doc.blocks[0].language, 'c++');
  assert.equal(doc.blocks[1].language, 'C#');
  assert.equal(doc.blocks[2].language, '');
  assert.equal(doc.blocks[3].language, '');

  const html = docToHtml(doc);
  assert.match(html, /<pre[^>]*><code class="language-c\+\+">int main\(\) \{\}<\/code><\/pre>/);
  assert.match(html, /<pre[^>]*><code class="language-C#">Console\.WriteLine\(\);<\/code><\/pre>/);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('language-<script>'));

  const back = htmlToDoc(html);
  assert.deepEqual(back.blocks.map((b) => b.language), ['c++', 'C#', '', '']);
  const md = docToMarkdown(doc);
  assert.match(md, /```c\+\+\nint main\(\) \{\}\n```/);
  const fromMd = markdownToDoc(md);
  assert.deepEqual(fromMd.blocks.slice(0, 4).map((b) => b.language), ['c++', 'C#', '', '']);
});

test('documents callout: schema, HTML/Markdown roundtrip, text extraction', () => {
  const md = ':::warning\nAchtung **wichtig**\n:::\n\n:::decision\nWir nehmen Option A\n:::\n';
  const doc = markdownToDoc(md);
  assert.equal(doc.blocks[0].type, 'callout');
  assert.equal(doc.blocks[0].kind, 'warning');
  assert.equal(doc.blocks[1].kind, 'decision');
  const html = docToHtml(doc);
  assert.ok(html.includes('data-callout="warning"'));
  assert.ok(html.includes('<strong>wichtig</strong>'));
  const back = htmlToDoc(html);
  assert.equal(back.blocks[0].type, 'callout');
  assert.equal(back.blocks[0].kind, 'warning');
  assert.equal(extractText(doc).includes('Achtung wichtig'), true);
  const md2 = docToMarkdown(doc);
  assert.ok(md2.includes(':::warning'));
  assert.ok(md2.includes(':::decision'));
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

test('documents math: schema, HTML/Markdown roundtrip, search text, XSS', () => {
  assert.ok(BLOCK_TYPES.has('math'));
  const doc = normalizeDoc({
    version: 1,
    blocks: [
      { type: 'math', tex: '  \\int_0^1 x^2 \\, dx = \\frac{1}{3}  ', display: true },
      { type: 'math', tex: '\u0001x\u0002', display: false },
      {
        type: 'paragraph',
        content: [
          { text: 'Formel ' },
          { type: 'math', tex: 'E = mc^2' },
          { text: ' und Preis 5 $ bleiben Text.' },
        ],
      },
    ],
  });
  assert.equal(doc.blocks[0].type, 'math');
  assert.equal(doc.blocks[0].display, true);
  assert.equal(doc.blocks[0].tex, '\\int_0^1 x^2 \\, dx = \\frac{1}{3}');
  assert.match(doc.blocks[0].id, /^blk_/);
  assert.equal(doc.blocks[1].display, false);
  assert.equal(doc.blocks[1].tex, 'x');
  assert.deepEqual(doc.blocks[2].content, [
    { text: 'Formel ', marks: [] },
    { type: 'math', tex: 'E = mc^2' },
    { text: ' und Preis 5 $ bleiben Text.', marks: [] },
  ]);

  // Limits: tex is clipped, control chars stripped; too many math blocks rejected.
  const longDoc = normalizeDoc({
    version: 1,
    blocks: [{ type: 'math', tex: 'a'.repeat(5000) }],
  });
  assert.equal(longDoc.blocks[0].tex.length, 4096);
  assert.throws(
    () => normalizeDoc({ version: 1, blocks: Array.from({ length: 101 }, () => ({ type: 'math', tex: 'x' })) }),
    /zu viele Formeln/
  );

  const html = docToHtml(doc);
  assert.ok(html.includes('data-math="block"'));
  assert.ok(html.includes('data-math="inline"'));
  assert.ok(html.includes('data-tex="E = mc^2"'));
  assert.ok(!html.includes('class="katex'));
  assert.ok(!html.includes('mathml'));
  const back = htmlToDoc(html);
  assert.equal(back.blocks[0].type, 'math');
  assert.equal(back.blocks[0].tex, doc.blocks[0].tex);
  assert.deepEqual(back.blocks[2].content, doc.blocks[2].content);

  // extractText keeps TeX source with $ / $$ framing for search.
  const text = extractText(doc);
  assert.ok(text.includes('$$\\int_0^1 x^2'));
  assert.ok(text.includes('Formel $E = mc^2$ und Preis 5 $ bleiben Text.'));

  // Markdown: $...$ inline, $$...$$ blocks, aliases, multi-line TeX, price rule.
  const md = [
    'Inline $E = mc^2$ und Preis 5 $ bleiben Text.',
    '',
    '$$',
    '\\int_0^1 x^2 \\, dx = \\frac{1}{3}',
    '$$',
    '',
    '\\[ y = \\sqrt{x} \\]',
    '',
    'Alias \\( a + b \\) Ende.',
  ].join('\n');
  const fromMd = markdownToDoc(md);
  assert.equal(fromMd.blocks[0].type, 'paragraph');
  const inlineMath = fromMd.blocks[0].content.find((r) => r.type === 'math');
  assert.deepEqual(inlineMath, { type: 'math', tex: 'E = mc^2' });
  assert.ok(extractText(fromMd).includes('Preis 5 $ bleiben Text.'));
  assert.equal(fromMd.blocks[1].type, 'math');
  assert.equal(fromMd.blocks[1].tex, '\\int_0^1 x^2 \\, dx = \\frac{1}{3}');
  assert.equal(fromMd.blocks[2].type, 'math');
  assert.equal(fromMd.blocks[2].tex, 'y = \\sqrt{x}');
  assert.ok(fromMd.blocks[3].content.some((r) => r.type === 'math' && r.tex === 'a + b'));
  const outMd = docToMarkdown(fromMd);
  assert.ok(outMd.includes('$E = mc^2$'));
  assert.ok(outMd.includes('$$\n\\int_0^1 x^2 \\, dx = \\frac{1}{3}\n$$'));
  assert.ok(outMd.includes('$a + b$'), 'alias output normalizes to $...$');
  assert.deepEqual(markdownToDoc(outMd).blocks[1].tex, fromMd.blocks[1].tex);
  // Price only stays text.
  const price = markdownToDoc('Kostet 5 $ und 6 $.');
  assert.ok(price.blocks[0].content.every((r) => r.type !== 'math'));
  assert.equal(extractText(price), 'Kostet 5 $ und 6 $.');

  // XSS: TeX and attributes escaped; foreign rendered KaTeX/MathML is not ingested.
  const evilDoc = normalizeDoc({
    version: 1,
    blocks: [
      { type: 'math', tex: '<script>alert(1)</script> "&' },
      { type: 'paragraph', content: [{ type: 'math', tex: '</span><img src=x onerror=alert(1)>' }] },
    ],
  });
  const evilHtml = docToHtml(evilDoc);
  assert.ok(!evilHtml.includes('<script>'));
  assert.ok(!evilHtml.includes('<img'));
  assert.ok(evilHtml.includes('&lt;script&gt;'));
  const evilBack = htmlToDoc(evilHtml);
  assert.equal(evilBack.blocks[0].tex, '<script>alert(1)</script> "&');
  assert.equal(evilBack.blocks[1].content[0].tex, '</span><img src=x onerror=alert(1)>');

  const foreign = htmlToDoc('<p><span data-math="inline"><span class="katex"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">x</annotation></semantics></math></span><span class="katex-html">x</span></span></span></p><math><annotation encoding="application/x-tex">y</annotation></math>');
  assert.ok(!foreign.blocks.some((b) => b.type === 'math' && b.tex && b.tex.includes('annotation')));
  assert.ok(!JSON.stringify(foreign).includes('katex'));
  assert.ok(!JSON.stringify(foreign).includes('annotation'));

  // Unknown future blocks remain preserved as unknown.
  const unk = normalizeDoc({ version: 1, blocks: [{ type: 'math-custom', tex: 'x' }] });
  assert.equal(unk.blocks[0].type, 'unknown');
});
