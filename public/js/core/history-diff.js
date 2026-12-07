'use strict';

function htmlToReadableText(html) {
  return String(html || '')
    .replace(/<(br|\/p|\/div|\/li|\/h2)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<img[^>]*>/gi, '[Bild]')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildTextDiffEl(oldStr, newStr) {
  const wrap = document.createElement('div');
  wrap.className = 'h-diff';
  const a = htmlToReadableText(oldStr).split(/(\s+)/);
  const b = htmlToReadableText(newStr).split(/(\s+)/);
  // Kompakter LCS-Diff (mit Fallback bei sehr langen Texten)
  if (a.length * b.length > 60000) {
    const del = document.createElement('div');
    del.className = 'h-diff-block del';
    del.textContent = '− ' + a.join('');
    const ins = document.createElement('div');
    ins.className = 'h-diff-block ins';
    ins.textContent = '+ ' + b.join('');
    wrap.append(del, ins);
    return wrap;
  }
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  let i = 0, j = 0;
  const appendPart = (cls, txt) => {
    if (!txt) return;
    const span = document.createElement(cls ? (cls === 'del' ? 'del' : 'ins') : 'span');
    if (cls) span.className = 'h-' + cls;
    span.textContent = txt;
    wrap.appendChild(span);
  };
  while (i < m && j < n) {
    if (a[i] === b[j]) { appendPart('', a[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { appendPart('del', a[i]); i++; }
    else { appendPart('ins', b[j]); j++; }
  }
  while (i < m) appendPart('del', a[i++]);
  while (j < n) appendPart('ins', b[j++]);
  return wrap;
}

export { htmlToReadableText, buildTextDiffEl };
