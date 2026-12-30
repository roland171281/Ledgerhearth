/** Browser coverage for reserved image space and per-image loading states. */
'use strict';

const test = require('node:test');
const {
  assert, startTestServer, withPage, setupAlice, login, openProject,
} = require('./helpers/project-layout-e2e');

test('UI E2E: project page text renders before a slow image without a later layout jump', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const projectName = 'Rhodos – Ritterfestung, Lindos und türkisblaue Buchten';
  const attachmentId = 'performance-rhodos-image';
  const project = (await alice('POST', '/api/projects', { name: projectName })).data;
  await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Rhodos – Ritterfestung, Lindos und türkisblaue Buchten',
    content: `<h2>Ritterfestung</h2><p>Vor dem Bild sichtbarer Beschreibungstext.</p><p><img src="/api/attachments/${attachmentId}" alt="Türkisblaue Bucht" width="1280" height="900"></p><h2>Lindos</h2><p>Weitere Informationen zur Bucht.</p>`,
  });
  const image = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="900"><rect width="1280" height="900" fill="#4ab5c5"/><circle cx="640" cy="450" r="210" fill="#f2d394"/></svg>');

  await withPage(t, async (page) => {
    let releaseImage;
    const imageGate = new Promise((resolve) => { releaseImage = resolve; });
    let requestStarted;
    let requestStartedTimer;
    const requestStartedGate = new Promise((resolve, reject) => {
      requestStartedTimer = setTimeout(() => reject(new Error('Timed out waiting for the project image request')), 5000);
      requestStarted = () => { clearTimeout(requestStartedTimer); resolve(); };
    });
    await page.route(`**/api/attachments/${attachmentId}`, async (route) => {
      requestStarted();
      await imageGate;
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: image });
    });

    try {
      await login(page, srv.baseUrl);
      await page.evaluate(() => {
        window.__projectPaintProbe = { shifts: [] };
        if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes?.includes('layout-shift')) return;
        const observer = new PerformanceObserver((list) => {
          window.__projectPaintProbe.shifts.push(...list.getEntries().map((entry) => ({
            value: entry.value,
            hadRecentInput: entry.hadRecentInput,
          })));
        });
        observer.observe({ type: 'layout-shift', buffered: true });
        window.__projectPaintProbe.observer = observer;
      });
      await page.locator('[data-testid="nav-projects"]').click();
      const startedAt = performance.now();
      await page.locator(`[data-testid="project-row"][title="${projectName}"]`).click();
      await page.locator('[data-testid="project-overlay"]').waitFor();
      await requestStartedGate;
      await page.waitForFunction(() => /Vor dem Bild sichtbarer Beschreibungstext/.test(
        document.querySelector('.pages-editor .editor')?.textContent || ''
      ));

      const contentReadyMs = performance.now() - startedAt;
      await page.waitForFunction(() => {
        const card = document.querySelector('[data-el="descCard"]');
        return card && card.getAnimations().every((animation) => animation.playState !== 'running');
      });
      const beforeImage = await page.evaluate(() => {
        const rect = (selector) => {
          const box = document.querySelector(selector).getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height };
        };
        const image = document.querySelector('.pages-editor .editor img');
        return {
          imageComplete: image.complete,
          imageNaturalWidth: image.naturalWidth,
          imageLoading: image.classList.contains('image-loading'),
          card: rect('[data-el="descCard"]'),
          editor: rect('.pages-editor .editor'),
          followingHeading: rect('.pages-editor .editor h2:last-of-type'),
        };
      });

      releaseImage();
      await page.waitForFunction(() => {
        const image = document.querySelector('.pages-editor .editor img');
        return image?.complete && image.naturalWidth > 0;
      });
      const imageLoadedMs = performance.now() - startedAt;
      await page.waitForFunction(() => {
        const card = document.querySelector('[data-el="descCard"]');
        return card && card.getAnimations().every((animation) => animation.playState !== 'running');
      });
      const afterImage = await page.evaluate(() => {
        const rect = (selector) => {
          const box = document.querySelector(selector).getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height };
        };
        return {
          card: rect('[data-el="descCard"]'),
          editor: rect('.pages-editor .editor'),
          followingHeading: rect('.pages-editor .editor h2:last-of-type'),
          imageLoading: document.querySelector('.pages-editor .editor img').classList.contains('image-loading'),
          shifts: window.__projectPaintProbe.shifts,
        };
      });
      console.log('[project-page-performance]', JSON.stringify({ contentReadyMs, imageLoadedMs, beforeImage, afterImage }));
      assert.equal(beforeImage.imageComplete, false, 'the attachment response must still be held');
      assert.equal(beforeImage.imageNaturalWidth, 0);
      assert.equal(beforeImage.imageLoading, true, 'the reserved image area shows its local loading treatment');
      assert.equal(afterImage.imageLoading, false, 'the loading treatment clears after image decode');
      assert.ok(Math.abs(afterImage.followingHeading.y - beforeImage.followingHeading.y) <= 1,
        'reserved image dimensions must keep later content in place after decode');
      const failedImage = await page.evaluate(() => new Promise((resolve) => {
        const editor = document.querySelector('.pages-editor .editor');
        const image = new Image();
        image.width = 160;
        image.height = 90;
        image.alt = 'Fehlendes Bild';
        image.addEventListener('error', () => resolve({
          loading: image.classList.contains('image-loading'),
          failed: image.classList.contains('image-failed'),
          textVisible: editor.textContent.includes('Weitere Informationen zur Bucht.'),
        }), { once: true });
        editor.append(image);
        image.classList.add('image-loading');
        image.setAttribute('aria-busy', 'true');
        image.dispatchEvent(new Event('error'));
      }));
      assert.deepEqual(failedImage, { loading: false, failed: true, textVisible: true });
    } finally {
      clearTimeout(requestStartedTimer);
      releaseImage();
    }
  });
});
