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


for (const width of [320, 390, 1366]) {
  test(`WhatsApp contact is explicit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const contactProduct = { ...product, user: { ...product.user, phone: '242060000001' } };
    await page.route('https://**', route => route.abort());
    await page.route('**/api/**', route => route.fulfill({
      json: new URL(route.request().url()).pathname.endsWith('/products/public/layout-test') ? contactProduct : {}
    }));
    await page.goto('/product/layout-test', { waitUntil: 'domcontentloaded' });
    const actions = page.locator(width < 768 ? '.product-purchase-bar' : '[data-product-purchase-actions]');
    const contact = actions.getByRole('link', { name: 'Contacter le vendeur sur WhatsApp', exact: true });
    await expect(contact).toBeVisible({ timeout: 20000 });
    await expect(contact).toHaveText('WhatsApp');
    await expect(contact).toHaveCSS('background-color', 'rgb(37, 211, 102)');
    await expect(contact).toHaveCSS('color', 'rgb(7, 59, 37)');
    await expect(contact.locator('svg[aria-hidden="true"]')).toBeVisible();
    const href = new URL(await contact.getAttribute('href'));
    expect(href.origin).toBe('https://wa.me');
    expect(href.pathname).toBe('/242060000001');
    expect(href.searchParams.get('text')).toContain(product.title);
    await expect(contact).toHaveAttribute('target', '_blank');
    const box = await contact.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    if (width < 768) {
      const buy = actions.getByRole('button', { name: /Acheter maintenant/ });
      await expect(buy).toBeVisible();
      const buyBox = await buy.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(buyBox.x);
      expect(buyBox.x + buyBox.width).toBeLessThanOrEqual(width);
    }
  });
}

test('mobile without a seller phone keeps the neutral reviews shortcut', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/products/public/layout-test') ? product : {}
  }));
  await page.goto('/product/layout-test', { waitUntil: 'domcontentloaded' });
  const actions = page.locator('.product-purchase-bar');
  await expect(actions.getByRole('button', { name: 'Avis', exact: true })).toBeVisible({ timeout: 20000 });
  await expect(actions.getByRole('link', { name: /WhatsApp/ })).toHaveCount(0);
});
