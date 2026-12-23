'use strict';

/** Shared browser E2E helper functions (Playwright + test server). */

const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { startTestServer, createCookieClient } = require('./test-server');
const { startBrowserCoverage, saveBrowserCoverage } = require('./browser-coverage');

const CHROME = process.env.CHROME_BIN || '/usr/bin/google-chrome-stable';
const EDITOR = '#editor-wrap .editor[contenteditable="true"]';
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

/** Runs a browser callback with error/pageerror hygiene and resets the browser context. */
async function withPage(t, fn, {
  allow401 = false,
  allowStatuses = [],
  permissions = ['clipboard-read', 'clipboard-write'],
  viewport = { width: 1280, height: 800 },
  ignore404 = false,
} = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport });
  if (permissions.length) await context.grantPermissions(permissions);
  const page = await context.newPage();
  let collectCoverage = false;
  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];

  page.on('pageerror', (err) => pageErrors.push(String(err && err.stack ? err.stack : err)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // HTTP failures are reported below with their request URL.
    if (/status of 404 \(Not Found\)/i.test(text)) return;
    if (allow401 && /status of 401\b/i.test(text)) return;
    if (allowStatuses.some((code) => new RegExp(`status of ${code}\\b`, 'i').test(text))) return;
    consoleErrors.push(text);
  });
  page.on('response', (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 500) badResponses.push(`${status} ${url}`);
    else if (!ignore404 && status === 404 && !url.includes('/api/tasks/')) badResponses.push(`${status} ${url}`);
  });

  try {
    collectCoverage = await startBrowserCoverage(page);
    await fn(page);
    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console.error(s): ${consoleErrors.join(' | ')}`);
    assert.deepEqual(badResponses, [], `Unexpected HTTP 404/5xx response(s): ${badResponses.join(' | ')}`);
  } finally {
    try {
      if (collectCoverage) await saveBrowserCoverage(page);
    } finally {
      await context.close();
      await browser.close();
    }
  }
}

/** Creates the test user via API instead of the setup UI. */
async function setupAlice(srv) {
  const alice = createCookieClient(srv.baseUrl);
  const res = await alice('POST', '/api/auth/setup', { username: 'alice', password: 'geheim', displayName: 'Alice' });
  assert.equal(res.status, 201);
  return alice;
}

/** Logs into the web app; optional auth-screen wait and inbox start. */
async function login(page, baseUrl, { username = 'alice', password = 'geheim', waitAuth = false, toInbox = false } = {}) {
  await page.goto(baseUrl + '/');
  if (waitAuth) await page.locator('.auth-card').waitFor();
  await page.locator('#auth-user').fill(username);
  await page.locator('#auth-pass').fill(password);
  await page.locator('.auth-submit').click();
  await page.locator('[data-nav="today"]').waitFor();
  await page.locator('#main').waitFor();
  if (toInbox) await page.locator('[data-nav="inbox"]').click();
}

/** Login helper for list-oriented flows: waits for auth card and starts in INBOX. */
async function loginInBrowser(page, baseUrl, opts = {}) {
  return login(page, baseUrl, { waitAuth: true, toInbox: true, ...opts });
}

/** Opens a task from INBOX and returns its editor locator. */
async function openTask(page, title) {
  await page.locator('[data-nav="inbox"]').click();
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await page.locator('.task .title', { hasText: new RegExp('^' + escaped + '$') }).click();
  await page.locator('[data-testid="task-overlay"]').waitFor();
  return page.locator(EDITOR);
}

/** Closes the task overlay and waits until it is detached. */
async function closeTask(page) {
  await page.locator('[data-testid="overlay-close"]').click();
  await page.locator('[data-testid="task-overlay"]').waitFor({ state: 'detached' });
}

/** Sets a DOM selection by character offsets in an editable root. */
async function setRangeByOffsets(page, rootSel, start, end) {
  await page.evaluate(({ rootSel, start, end }) => {
    const root = document.querySelector(rootSel);
    root.focus();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let pos = 0, startNode = null, startOffset = 0, endNode = null, endOffset = 0, lastNode = null, n;
    while ((n = walker.nextNode())) {
      lastNode = n;
      const len = n.textContent.length;
      if (!startNode && start < pos + len) { startNode = n; startOffset = start - pos; }
      if (!endNode && end < pos + len) { endNode = n; endOffset = end - pos; }
      pos += len;
    }
    if (!startNode && lastNode) { startNode = lastNode; startOffset = lastNode.textContent.length; }
    if (!endNode && lastNode) { endNode = lastNode; endOffset = lastNode.textContent.length; }
    const r = document.createRange();
    if (!startNode) { r.selectNodeContents(root); r.collapse(false); }
    else { r.setStart(startNode, startOffset); r.setEnd(endNode, endOffset); }
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }, { rootSel, start, end });
}

/** Selects a text occurrence inside an editable root. */
async function selectText(page, rootSel, text, startOffset = 0, endOffset = text.length) {
  const idx = await page.evaluate(({ rootSel, text }) => document.querySelector(rootSel).textContent.indexOf(text), { rootSel, text });
  assert.notEqual(idx, -1, 'text not found: ' + text);
  await setRangeByOffsets(page, rootSel, idx + startOffset, idx + endOffset);
}

/** Places a collapsed caret at the start of a text occurrence. */
async function clickInText(page, rootSel, text) {
  const idx = await page.evaluate(({ rootSel, text }) => document.querySelector(rootSel).textContent.indexOf(text), { rootSel, text });
  assert.notEqual(idx, -1, 'text not found: ' + text);
  await setRangeByOffsets(page, rootSel, idx, idx);
}

/** Local YYYY-MM-DD bounds (Monday/Saturday) of the current ISO week. */
function currentIsoWeekBounds() {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const isoDay = (d.getDay() + 6) % 7;
  const mon = new Date(d.getTime() - isoDay * 864e5);
  const sat = new Date(mon.getTime() + 5 * 864e5);
  const fmt = (x) => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  return { monStr: fmt(mon), satStr: fmt(sat) };
}

/** Places the caret immediately before/after a math atom with the given TeX. */
async function placeCaretRelativeToMath(page, tex, after) {
  await page.evaluate(({ tex, after }) => {
    const root = document.querySelector('#editor-wrap .editor');
    root.focus();
    const math = [...root.querySelectorAll('[data-math]')].find((m) => m.getAttribute('data-tex') === tex);
    if (!math) throw new Error('math node not found: ' + tex);
    const r = document.createRange();
    if (after) r.setStartAfter(math); else r.setStartBefore(math);
    r.collapse(true);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }, { tex, after });
}

/** Returns caret position relative to a math atom ('before'/'after'/'inside'/...). */
async function caretRelativeToMath(page, tex) {
  return page.evaluate((tex) => {
    const root = document.querySelector('#editor-wrap .editor');
    const math = [...root.querySelectorAll('[data-math]')].find((m) => m.getAttribute('data-tex') === tex);
    if (!math) return 'missing';
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return 'none';
    const r = sel.getRangeAt(0);
    if (!r.collapsed) return 'range';
    const mr = document.createRange();
    mr.selectNode(math);
    if (math.contains(r.startContainer) || math.contains(r.endContainer)) return 'inside';
    if (r.compareBoundaryPoints(Range.START_TO_START, mr) <= 0) return 'before';
    if (r.compareBoundaryPoints(Range.END_TO_END, mr) >= 0) return 'after';
    return 'other';
  }, tex);
}

/** Appends an empty paragraph and puts the caret inside it. */
async function appendFreshParagraphAndFocus(page) {
  await page.evaluate(() => {
    const ed = document.querySelector('#editor-wrap .editor');
    const p = document.createElement('p');
    p.innerHTML = '<br>';
    ed.appendChild(p);
    ed.focus();
    const r = document.createRange();
    r.selectNodeContents(p);
    r.collapse(true);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  });
}

/** Dispatches a synthetic paste event with HTML and/or plain text. */
async function dispatchPaste(page, { html = '', text = '' }) {
  await page.evaluate(({ html, text }) => {
    const ed = document.querySelector('#editor-wrap .editor');
    const dt = new DataTransfer();
    if (html) dt.setData('text/html', html);
    if (text) dt.setData('text/plain', text);
    ed.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
  }, { html, text });
}

module.exports = {
  assert, chromium, startTestServer, createCookieClient,
  CHROME, EDITOR, PNG_BASE64,
  withPage, setupAlice, login, loginInBrowser, openTask, closeTask,
  setRangeByOffsets, selectText, clickInText, currentIsoWeekBounds,
  placeCaretRelativeToMath, caretRelativeToMath, appendFreshParagraphAndFocus, dispatchPaste,
};
