'use strict';

/** Shared helpers for regression browser E2E files. */

const assert = require('node:assert/strict');
const base = require('./e2e-ui');

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

function withPage(t, fn, { permissions = [], ...opts } = {}) {
  return base.withPage(t, fn, { ignore404: true, permissions, ...opts });
}

function login(page, baseUrl, { toInbox = true, ...opts } = {}) {
  return base.login(page, baseUrl, { waitAuth: true, toInbox, ...opts });
}

async function openToday(page, baseUrl) {
  await login(page, baseUrl);
  await page.locator('[data-nav="today"]').click();
  await page.locator('#main h1').waitFor();
}

const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400" fill="#4a7dff"/><circle cx="600" cy="200" r="150" fill="#fff"/></svg>'
);

async function uploadImage(page, editor, name = 'large.svg') {
  await page.locator(`${editor} .editor[contenteditable="true"]`).click();
  await page.locator(`${editor} .tb-btn[data-menu="insert"]`).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator(`${editor} .editor-menu [data-cmd="image"]`).click(),
  ]);
  await chooser.setFiles({ name, mimeType: 'image/svg+xml', buffer: SVG });
  const img = page.locator(`${editor} .editor img`).first();
  await img.waitFor();
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel + ' .editor img');
    return !!el && el.complete && el.naturalWidth > 0;
  }, editor);
  return img;
}

async function resizeImage(page, editor, img, dx = -300) {
  await img.click();
  const handle = page.locator(`${editor} .img-handle`);
  await handle.waitFor();
  const hb = await handle.boundingBox();
  assert.ok(hb);
  await page.mouse.move(hb.x + 7, hb.y + 7);
  await page.mouse.down();
  await page.mouse.move(hb.x + 7 + dx, hb.y + 7, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(250);
}

module.exports = {
  ...base, pad, localDate, withPage, login, openToday, SVG, uploadImage, resizeImage,
};
