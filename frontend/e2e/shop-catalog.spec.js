import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('shop catalog uses server totals and searches beyond the initial page', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 360, height: 800 });
  const shop = {
    _id: '1'.repeat(24), slug: 'test-store', name: 'Maison', shopName: 'Maison',
    shopBanner: '/images/market-launch.webp', shopBannerMobile: '/icons/launch-app-icon.png',
    accountType: 'shop', shopVerified: true, ratingCount: 21, ratingAverage: 4
  };
  const country = { id: '2'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
  const item = n => ({
    _id: String(n).padStart(24, '0'), slug: 'sample-' + n, title: 'Article ' + n,
    category: 'Mode', price: 5000, status: 'approved', user: shop, images: []
  });
  const requests = [];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const params = url.searchParams;
    const current = Number(params.get('page') || 1);
    let data = {};
    if (url.pathname.includes('countries')) data = { countries: [country], currentCountry: country, country };
    if (url.pathname.endsWith('/reviews')) {
      data = {
        reviews: [{ _id: String(current), rating: 4, user: { name: 'Client' }, comment: 'Avis page ' + current }],
        pagination: { page: current, pages: 2 }
      };
    } else if (url.pathname.includes('/shops/test-store') || url.pathname.endsWith('/shops/' + shop._id)) {
      requests.push(Object.fromEntries(params));
      const search = params.get('q');
      data = {
        shop,
        products: search ? [item(101)] : [item(current)],
        catalog: {
          groups: [{ _id: 'Mode', count: 108 }], sold: 312, promoted: 0, featured: 0,
          coupons: [{ code: 'BIENVENUE', discountType: 'percentage', discountValue: 5 }]
        },
        pagination: { page: current, total: search ? 1 : 108, limit: 36, pages: search ? 1 : 3 }
      };
    }
    return route.fulfill({ json: data });
  });
  await page.goto('/shop/test-store', { waitUntil: 'domcontentloaded' });
  const grid = page.locator('#products');
  await expect(grid).toBeVisible({ timeout: 30000 });
  for (const name of [/Continuer avec Congo/, /Tout refuser/]) {
    const action = page.getByText(name).first();
    if (await action.isVisible()) await action.click();
  }
  const cover = page.locator('.hd-shop-hero picture img');
  await expect(cover).toBeVisible();
  expect(await cover.evaluate(img => new URL(img.currentSrc).pathname)).toBe(shop.shopBannerMobile);
  await expect(cover).toHaveCSS('object-fit', 'contain');
  await expect(grid.getByText('108').first()).toBeVisible();
  await expect(page.getByText('BIENVENUE')).toBeVisible();
  await expect(page.getByText('Aperçu client')).toHaveCount(0);
  await page.getByLabel('Code QR de la boutique', { exact: true }).first().click();
  await expect(page.getByText('Télécharger le code QR')).toBeVisible();
  const qrDialog = page.getByRole('dialog');
  await expect(qrDialog.getByRole('img', { name: 'Carte QR imprimable de Maison' })).toBeVisible();
  await expect(qrDialog.getByRole('link', { name: 'https://www.hdmarket.store/shop/test-store' })).toHaveAttribute('href', 'https://www.hdmarket.store/shop/test-store');

  const pngPromise = page.waitForEvent('download');
  await qrDialog.getByRole('button', { name: 'Télécharger la carte (PNG)' }).click();
  const pngDownload = await pngPromise;
  expect(pngDownload.suggestedFilename()).toBe('hdmarket-test-store-carte.png');
  const png = await readFile(await pngDownload.path());
  expect(png.readUInt32BE(16)).toBe(1240);
  expect(png.readUInt32BE(20)).toBe(1748);

  const qrPromise = page.waitForEvent('download');
  await qrDialog.getByRole('button', { name: 'Télécharger le code QR' }).click();
  const qrDownload = await qrPromise;
  expect(qrDownload.suggestedFilename()).toBe('hdmarket-test-store-qr.png');
  const qr = await readFile(await qrDownload.path());
  expect(qr.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(qr.readUInt32BE(16)).toBe(qr.readUInt32BE(20));

  const pdfPromise = page.waitForEvent('download');
  await qrDialog.getByRole('button', { name: 'Télécharger la carte A6 (PDF)' }).click();
  const pdfDownload = await pdfPromise;
  expect(pdfDownload.suggestedFilename()).toBe('hdmarket-test-store-carte-A6.pdf');
  const pdf = await readFile(await pdfDownload.path());
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  await page.keyboard.press('Escape');
  await expect(grid.getByText('Article 1').first()).toBeVisible();
  expect(requests.some(request => request.page === '2')).toBe(false);
  const filterRow = grid.locator('.sticky');
  const header = page.locator('.fixed').filter({ has: page.getByRole('button', { name: 'Partager', exact: true }) }).filter({ hasText: 'Maison' }).last();
  for (const height of [800, 710]) {
    await page.setViewportSize({ width: 360, height });
    await grid.evaluate(el => window.scrollBy({ top: el.getBoundingClientRect().bottom - 175, behavior: 'instant' }));
    await expect.poll(async () => {
      const [row, bar] = await Promise.all([filterRow.boundingBox(), header.boundingBox()]);
      return row && bar ? Math.abs(row.y - (bar.y + bar.height)) : Infinity;
    }).toBeLessThan(2);
  }
  await grid.getByText('Voir plus de produits').click();
  await expect(grid.getByText('Article 2').first()).toBeVisible();
  await page.getByRole('textbox', { name: 'Rechercher dans la boutique', exact: true }).first().fill('Article 101');
  await expect(grid.getByText('Article 101', { exact: true }).first()).toBeVisible();
  await grid.getByText('Filtres', { exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('select').selectOption('asc');
  await dialog.getByLabel('En stock uniquement').check();
  await dialog.getByText('Appliquer').click();
  await expect.poll(() => requests.at(-1)).toMatchObject({ q: 'Article 101', sort: 'asc', available: '1' });
  await grid.getByLabel('Afficher une colonne').click();
  await expect(grid.getByLabel('Afficher deux colonnes')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 800 });
  await expect.poll(() => cover.evaluate(img => new URL(img.currentSrc).pathname)).toBe(shop.shopBanner);
  await page.locator('#reviews').getByText('Voir tout').click();
  await dialog.getByText('Voir plus d’avis').click();
  await expect(dialog.getByText('Avis page 2')).toBeVisible();
});
