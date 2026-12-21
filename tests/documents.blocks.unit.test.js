'use strict';

/** Document block/format unit tests. */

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
