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
      await page.locator('[data-testid="nav-projects"]').click();
      await page.locator(`[data-testid="project-row"][title="${projectName}"]`).click();
      await page.locator('[data-testid="project-overlay"]').waitFor();
      await requestStartedGate;
      await page.waitForFunction(() => /Vor dem Bild sichtbarer Beschreibungstext/.test(
        document.querySelector('.pages-editor .editor')?.textContent || ''
      ));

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
      await page.waitForFunction(() => {
        const card = document.querySelector('[data-el="descCard"]');
        return card && card.getAnimations().every((animation) => animation.playState !== 'running');
      });
      const displayedImageRatio = await page.locator('.pages-editor .editor img').evaluate((image) => ({
        display: image.getBoundingClientRect().width / image.getBoundingClientRect().height,
        natural: image.naturalWidth / image.naturalHeight,
        objectFit: getComputedStyle(image).objectFit,
      }));
      assert.ok(Math.abs(displayedImageRatio.display - displayedImageRatio.natural) < 0.02,
        `project images preserve their full aspect ratio after reopening: ${JSON.stringify(displayedImageRatio)}`);
      assert.notEqual(displayedImageRatio.objectFit, 'cover', 'project images must not be cropped to a fixed height');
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
        };
      });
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

test('UI E2E: saved project image resize keeps its proportions after reopening', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());
  const alice = await setupAlice(srv);
  const projectName = 'Projektbild Größe';
  const attachmentId = 'project-image-resize';
  const project = (await alice('POST', '/api/projects', { name: projectName })).data;
  const projectPage = (await alice('POST', `/api/projects/${project.id}/pages`, {
    title: 'Bildseite',
    content: `<p><img src="/api/attachments/${attachmentId}" alt="Testbild" width="1280" height="900"></p>`,
  })).data;
  const image = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="900"><rect width="1280" height="900" fill="#4ab5c5"/></svg>');

  await withPage(t, async (page) => {
    await page.route(`**/api/attachments/${attachmentId}`, (route) => route.fulfill({
      status: 200, contentType: 'image/svg+xml', body: image,
    }));
    await login(page, srv.baseUrl);
    await openProject(page, projectName);
    await page.locator('[data-testid="project-description-edit-toggle"]').click();
    const imageElement = page.locator('.pages-editor .editor img');
    await page.waitForFunction(() => {
      const image = document.querySelector('.pages-editor .editor img');
      return image?.complete && image.naturalWidth > 0;
    });
    await imageElement.click();
    const handle = await page.locator('.pages-editor .img-handle').boundingBox();
    assert.ok(handle, 'editing a project page exposes the image resize handle');
    const save = page.waitForResponse((response) => response.url().includes(`/api/project-pages/${projectPage.id}`) &&
      response.request().method() === 'PATCH' && response.status() === 200);
    await page.mouse.move(handle.x + 7, handle.y + 7);
    await page.mouse.down();
    await page.mouse.move(handle.x - 100, handle.y + 7, { steps: 8 });
    await page.mouse.up();
    const savedPage = await (await save).json();
    const savedWidth = Number(savedPage.content.match(/<img\b[^>]*\bwidth="(\d+)"/i)?.[1]);
    assert.ok(savedWidth > 0 && savedWidth < 1280, 'resized project image width is saved');
    const resizedRatio = await imageElement.evaluate((image) => image.getBoundingClientRect().width / image.getBoundingClientRect().height);
    assert.ok(Math.abs(resizedRatio - 1280 / 900) < 0.02, 'resizing does not crop or distort the image');

    await page.locator('[data-testid="project-close"]').click();
    await page.locator('[data-testid="project-overlay"]').waitFor({ state: 'detached' });
    await openProject(page, projectName);
    await page.waitForFunction(() => {
      const image = document.querySelector('.pages-editor .editor img');
      return image?.complete && image.naturalWidth > 0;
    });
    const reopened = await page.locator('.pages-editor .editor img').evaluate((image) => ({
      width: image.getAttribute('width'),
      ratio: image.getBoundingClientRect().width / image.getBoundingClientRect().height,
    }));
    assert.equal(reopened.width, String(savedWidth), 'saved project image width is restored');
    assert.ok(Math.abs(reopened.ratio - 1280 / 900) < 0.02, 'reopened image keeps its full aspect ratio');
  });
});
