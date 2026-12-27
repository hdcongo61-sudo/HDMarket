import { test, expect } from '@playwright/test';

const shop = { _id: 'a'.repeat(24), slug: 'ets-hd-home-decor', shopName: 'ETS HD Home Decor', name: 'ETS HD Home Decor', accountType: 'shop', shopVerified: true };
const item = { _id: 'b'.repeat(24), slug: 'test-item', title: 'Table de test', user: shop, price: 10000, status: 'approved', images: [], category: 'meubles' };
const country = { id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };

test.setTimeout(60000);
for (const identifier of [shop._id, 'ancien-nom-boutique']) {
  test(`canonicalizes ${identifier} to the saved shop slug, preserving query and anchor`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('https://**', route => route.abort());
    const routes = [];
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.includes('countries')) return route.fulfill({ json: { countries: [country], currentCountry: country, country } });
      if ([shop._id, 'ancien-nom-boutique', shop.slug].some(id => url.pathname.endsWith('/shops/' + id))) {
        routes.push(url.pathname);
        return route.fulfill({ json: {
          shop, products: [item], catalog: { groups: [{ _id: 'meubles', count: 1 }], promoted: 0, sold: 0, featured: 0 },
          pagination: { page: 1, limit: 36, total: 1, pages: 1 }
        } });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto('/shop/' + identifier + '?source=printed-qr#products', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL('/shop/ets-hd-home-decor?source=printed-qr#products');
    await expect(page.getByRole('heading', { name: shop.shopName, exact: true })).toBeVisible();
    expect(routes.some(route => route.endsWith('/' + identifier))).toBe(true);
    for (const label of [/Continuer avec Congo/, /Tout refuser/]) {
      const control = page.getByText(label).first();
      if (await control.isVisible()) await control.click();
    }
    const qr = page.getByRole('button', { name: 'Code QR de la boutique', exact: true }).first();
    await qr.click();
    await expect(page.getByRole('dialog').getByRole('link', { name: 'https://www.hdmarket.store/shop/ets-hd-home-decor' })).toBeVisible();
    await page.keyboard.press('Escape');
    // Shop cards hide redundant seller links on mobile; verify the desktop link.
    await page.setViewportSize({ width: 1366, height: 800 });
    await expect(page.locator('#products').locator('a[href="/shop/ets-hd-home-decor"]').first()).toBeVisible();
  });
}
