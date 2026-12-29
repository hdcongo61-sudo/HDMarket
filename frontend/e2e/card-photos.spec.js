import { test, expect } from '@playwright/test';

test('catalog reserves portrait and landscape frames and measures legacy covers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const items = [0.75, 1.5, 1, 0.8].map((ratio, i) => ({
    _id: String(i + 1).repeat(24), slug: 'photo-' + i, title: 'Article ' + i,
    price: 12000, images: ['/fixture-' + i + '.svg'], imageRatios: i < 2 ? [ratio] : undefined,
    user: { _id: 'a'.repeat(24), name: 'Boutique' }
  }));
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/products/public') ? { items } : {}
  }));
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route('**/fixture-*.svg', async route => {
    await wait;
    const i = Number(route.request().url().match(/fixture-(\d)/)[1]);
    const height = [400, 200, 300, 375][i];
    await route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="${height}"><rect width="100%" height="100%" fill="orange"/></svg>` });
  });
  await page.goto('/products', { waitUntil: 'domcontentloaded' });
  const cards = page.locator('.hd-home-product-card');
  const ratio = i => cards.locator(`img[alt="Article ${i}"]`).evaluate(img => {
    const box = img.getBoundingClientRect();
    return Math.round(100 * box.width / box.height);
  });
  try {
    await expect(cards).toHaveCount(4, { timeout: 15000 });
    expect(await ratio(0)).toBe(75);
    expect(await ratio(1)).toBe(150);
  } finally { release(); }
  await expect.poll(() => ratio(2)).toBe(100);
  expect(await ratio(3)).toBe(80);
  expect(await cards.evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth))).toBe(true);
});

test('upload optimization preserves proportions and transparent cutouts', async ({ page }) => {
  await page.goto('/src/utils/mediaOptimizer.js');
  const result = await page.evaluate(async () => {
    const { optimizeImageFile } = await import('/src/utils/mediaOptimizer.js');
    const canvas = document.createElement('canvas');
    canvas.width = 1500;
    canvas.height = 2000;
    canvas.getContext('2d').fillRect(200, 200, 600, 900);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const { file } = await optimizeImageFile(new File([blob], 'cover.png', { type: 'image/png' }), { force: true });
    const bitmap = await createImageBitmap(file);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    return [bitmap.width, bitmap.height, ctx.getImageData(0, 0, 1, 1).data[3], ctx.getImageData(300, 300, 1, 1).data[3]];
  });
  expect(result).toEqual([1200, 1600, 0, 255]);
});

test('starting price and currency fit together in a narrow catalog card', async ({ page }) => {
  const item = {
    _id: '1'.repeat(24), title: 'Commode', price: 250000,
    attributes: [{ name: 'Modèle', type: 'select', options: ['Base'], optionImages: { base: 0 }, optionPrices: { base: 250000 } }],
    user: { _id: 'a'.repeat(24), name: 'Boutique' }
  };
  await page.route('**/api/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/products/public') ? { items: [item] } : {}
  }));
  await page.goto('/products', { waitUntil: 'domcontentloaded' });
  for (const width of [320, 390, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    const label = page.locator('.hd-product-price small').first();
    await expect(label).toHaveText('À partir de');
    expect(await label.evaluate(el => {
      const group = el.parentElement;
      const row = group.parentElement.parentElement;
      return getComputedStyle(group).whiteSpace === 'nowrap' &&
        group.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1 &&
        group.textContent.replace(/\s/g, '') === 'Àpartirde250000FCFA';
    })).toBe(true);
  }
});

test('first two priority gallery covers stay visible when photos are already cached', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const images = ['orange', 'green', 'blue'].map(color => 'data:image/svg+xml,' +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="${color}"/></svg>`));
  const items = [0, 1, 2, 3].map(i => ({
    _id: String(i + 1).repeat(24), slug: 'cached-' + i, title: 'Cached ' + i,
    price: 12000, images: [images[i % 2], images[2]], user: { _id: 'a'.repeat(24), name: 'Boutique' }
  }));
  await page.addInitScript(urls => {
    window.covers = urls.map(src => Object.assign(new Image(), { src }));
  }, images);
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/products/public') ? { items } : {}
  }));
  await page.goto('/products', { waitUntil: 'domcontentloaded' });
  const cards = page.locator('.hd-home-product-card');
  await expect(cards).toHaveCount(4, { timeout: 20000 });
  const covers = cards.locator('img[fetchpriority="high"]');
  await expect(covers).toHaveCount(2);
  for (const cover of await covers.all()) {
    await expect.poll(() => cover.evaluate(img => img.naturalWidth)).toBe(300);
    await expect(cover).toHaveCSS('opacity', '1');
    await expect(cover.locator('..').locator('.animate-pulse')).toHaveCount(0);
  }
});
