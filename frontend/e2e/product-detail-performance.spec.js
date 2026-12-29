import { test, expect } from '@playwright/test';

const country = { id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const product = { _id: 'a'.repeat(24), slug: 'performance-test', title: 'Produit performance test', description: 'Description publique', price: 12000, stock: 5, status: 'approved', images: [],
  category: 'meubles', user: { _id: 'b'.repeat(24), accountType: 'shop', name: 'Boutique test', slug: 'boutique-test' } };
const detailUrl = '/product/performance-test';
test.use({ viewport: { width: 390, height: 844 } });

test('cached product opens immediately but purchase waits for price and stock verification', async ({ page }) => {
  let pending = false, waitingForProduct = false, release, secondaryBeforeProduct = 0;
  const gate = new Promise(resolve => { release = resolve; });
  await page.addInitScript(() => {
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  });
  await page.route('https://**', r => r.abort());
  await page.route('**/api/**', async r => {
    const path = new URL(r.request().url()).pathname;
    if (path.includes('/countries')) return r.fulfill({ json: { countries: [country], currentCountry: country, ...country } });
    if (path.endsWith('/products/public/performance-test')) {
      if (pending) { waitingForProduct = true; await gate; waitingForProduct = false; return r.fulfill({ json: { ...product, price: 25000, stock: 0 } }); }
      return r.fulfill({ json: product });
    }
    if (waitingForProduct && (path.includes('bundle-suggestions') || path.includes('/comments') || path.includes('/related'))) secondaryBeforeProduct++;
    return r.fulfill({ json: {} });
  });
  await page.goto(detailUrl);
  const buy = page.locator('.product-purchase-bar').getByRole('button', { name: /Acheter maintenant/ });
  await expect(buy).toBeEnabled();
  // First visit has been stored as a public display-only preview.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(k => k.includes('product-detail-preview:v2:')))).toBe(true);
  pending = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  const preview = page.locator('[data-product-cached-preview]');
  await expect(preview.getByRole('heading', { name: product.title })).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Acheter maintenant' })).toBeDisabled();
  expect(secondaryBeforeProduct).toBe(0);
  release();
  await expect(preview).toHaveCount(0);
  await expect(page.locator('.product-purchase-bar').getByRole('button', { name: /Me prévenir|Suivi/ })).toBeVisible();
});

test('a listing revoked by the server removes the cached preview instead of exposing it', async ({ page }) => {
  let denied = false;
  await page.addInitScript(() => {
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  });
  await page.route('https://**', r => r.abort());
  await page.route('**/api/**', async r => {
    const path = new URL(r.request().url()).pathname;
    if (path.includes('/countries')) return r.fulfill({ json: { countries: [country], currentCountry: country, ...country } });
    if (path.endsWith('/products/public/performance-test')) {
      return denied ? r.fulfill({ status: 404, json: { message: 'Produit retiré' } }) : r.fulfill({ json: product });
    }
    return r.fulfill({ json: {} });
  });
  await page.goto(detailUrl);
  await expect(page.locator('.product-purchase-bar').getByRole('button', { name: /Acheter maintenant/ })).toBeEnabled();
  denied = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Produit non trouvé' })).toBeVisible();
  await expect(page.getByRole('heading', { name: product.title })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(k => k.includes('product-detail-preview:v2:')))).toBe(false);
});
