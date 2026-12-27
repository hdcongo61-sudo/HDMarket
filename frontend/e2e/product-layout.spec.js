import { test, expect } from '@playwright/test';

const image = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="520"><rect width="300" height="520" fill="orange"/></svg>'
);
const product = {
  _id: '111111111111111111111111', slug: 'layout-test', title: 'Coiffeuse de test',
  images: [image], price: 140400, priceBeforeDiscount: 180000, discount: 22,
  status: 'approved', onlineExclusive: true, stock: 5,
  user: { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', name: 'Boutique de test' },
};

for (const width of [390, 1366]) {
  test(`product purchase layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('https://**', route => route.abort());
    await page.route('**/api/**', route => route.fulfill({
      json: new URL(route.request().url()).pathname.endsWith('/products/public/layout-test') ? product : {}
    }));
    await page.goto('/product/layout-test', {waitUntil: 'domcontentloaded'});
    const title = page.getByRole('heading', {name: product.title, exact: true}).first();
    await expect(title).toBeVisible({timeout: 20000});
    await expect(page.getByText('Exclusivité HDMarket', {exact:true})).toBeVisible();
    if (width < 768) {
      const detail = page.locator('.product-detail-page');
      await expect(detail.locator('header button').filter({hasText: product.title})).toHaveCount(0);
      const photo = detail.locator('.product-gallery-media').first();
      await expect(photo).toHaveCSS('object-fit','contain');
      expect((await photo.boundingBox()).height).toBeLessThanOrEqual(360);
      const purchaseBar = detail.locator('.product-purchase-bar');
      await expect(purchaseBar).toHaveCSS('position', 'fixed');
      await expect.poll(async()=>{const r=await purchaseBar.boundingBox(); return Math.abs(r.y+r.height-844)}).toBeLessThan(3);
      expect((await title.boundingBox()).top ?? (await title.boundingBox()).y).toBeLessThan((await purchaseBar.boundingBox()).y);
    } else {
      const actions = page.locator('[data-product-purchase-actions]');
      await expect(actions).toBeVisible();
      const buy = actions.getByRole('button', {name:'Acheter maintenant'});
      await expect(buy).toBeVisible();
      expect((await buy.boundingBox()).y).toBeLessThan(844);
    }
  });
}
