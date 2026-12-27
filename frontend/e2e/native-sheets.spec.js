import { expect, test } from '@playwright/test';

const product = {
  _id: '1'.repeat(24), slug: 'sheet-product', title: 'Produit aperçu',
  price: 12000, stock: 10, status: 'approved',
  images: ['/fixture-photo-1.svg', '/fixture-photo-2.svg'],
  description: 'Un aperçu produit de test. '.repeat(20),
  user: { _id: 'a'.repeat(24), name: 'Boutique' }
};

test.use({ viewport: { width: 390, height: 720 }, isMobile: true, hasTouch: true });

async function swipe(page, locator, { dx = 0, dy = 0 } = {}) {
  const client = await page.context().newCDPSession(page);
  const rect = await locator.boundingBox();
  expect(rect).not.toBeNull();
  const x = rect.x + rect.width / 2;
  const y = rect.y + Math.min(12, rect.height / 2);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  for (let i = 1; i <= 8; i++) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: x + dx * i / 8, y: y + dy * i / 8, id: 1 }]
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

test('mobile preview slides down only for deliberate downward swipes and returns focus', async ({ page }) => {
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/products/public') ? { items: [product] } : {}
  }));
  await page.route('**/fixture-photo-*.svg', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="orange"/></svg>'
  }));
  await page.goto('/products', { waitUntil: 'domcontentloaded' });
  for (const name of [/Continuer avec Congo/, /Tout refuser/]) {
    const action = page.getByText(name).first();
    if (await action.isVisible()) await action.click();
  }
  const opener = page.getByRole('button', { name: 'Aperçu rapide · Produit aperçu' });
  await opener.click();
  const sheet = page.getByRole('dialog', { name: 'Aperçu de Produit aperçu' });
  const handle = sheet.locator('[data-sheet-handle]');
  await expect(handle).toBeVisible();
  await expect.poll(() => sheet.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42)).toBe(0);
  const scroll = await page.locator('body').getAttribute('data-hdmarket-modal-scroll-y');

  await swipe(page, handle, { dx: 120, dy: 12 });
  await expect(sheet).toBeVisible();
  await swipe(page, handle, { dx: 0, dy: 38 });
  await expect(sheet).toBeVisible();

  // Swiping on the gallery itself is still a photo-navigation gesture.
  const gallery = sheet.locator('.swiper');
  await swipe(page, gallery, { dx: -140, dy: 4 });
  await expect(sheet).toBeVisible();

  await swipe(page, handle, { dx: 0, dy: 155 });
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(Number(scroll));
  await expect(opener).toBeFocused();
  // The explicit close button remains an accessible alternative.
  await opener.click();
  await sheet.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(sheet).toHaveCount(0);
});

test('critical cart confirmation does not become swipe-to-dismiss', async ({ page }) => {
  const countryId = 'c'.repeat(24);
  const pricedCart = {
    items: [{ product, quantity: 1, selectedAttributes: [{ name: 'Taille', value: 'S' }],
      selectionKey: 'taille:s', unitPrice: 12000, lineTotal: 12000 }],
    countryId, currency: 'XAF', totals: { quantity: 1, subtotal: 12000 }, rejected: []
  };
  await page.route('https://**', route => route.abort());
  const country = { id: countryId, code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
  await page.addInitScript(({ countryId, pricedCart }) => {
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hd_selected_country_id', countryId);
    localStorage.setItem(`hdmarket:guest-cart:${countryId}`, JSON.stringify({ ...pricedCart, mergeId: 'seed' }));
  }, { countryId, pricedCart });
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path.endsWith('/countries') ? { countries: [country], currentCountry: country } : path.includes('/countries/') ? country : {} });
  });
  await page.route('**/api/cart/preview', route => route.fulfill({ json: pricedCart }));
  await page.goto('/cart', { waitUntil: 'domcontentloaded' });
  const dismissCookie = page.getByRole('button', { name: 'Tout refuser' });
  if (await dismissCookie.isVisible()) await dismissCookie.click();
  await expect(page.getByRole('heading', { name: 'Mon panier (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Vider', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Vider le panier' });
  await expect(confirm).toBeVisible();
  await expect.poll(() => confirm.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42)).toBe(0);
  await expect(confirm.locator('[data-sheet-handle]')).toHaveCount(0);
  await swipe(page, confirm.locator('.ui-modal-body'), { dy: 150 });
  await expect(confirm).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mon panier (1)' })).toBeVisible();
  await confirm.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(confirm).toHaveCount(0);
});
