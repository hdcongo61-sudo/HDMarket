import { test, expect } from '@playwright/test';

test('opening the second catalog photo displays that photo in the detail', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const images = ['orange', 'blue'].map(color => 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400"><rect width="320" height="400" fill="${color}"/></svg>`
  ));
  const product = { _id: '1'.repeat(24), slug: 'photo-continue', title: 'Table test', images, price: 20000, status: 'approved',
    user: { _id: 'a'.repeat(24), name: 'Boutique' } };
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path.endsWith('/products/public/mega') ? {} :
      path.endsWith('/products/public/photo-continue') ? product :
      path.endsWith('/products/public') ? { items: [product] } : {} });
  });
  await page.goto('/products', { waitUntil: 'domcontentloaded' });
  const reject = page.getByRole('button', { name: 'Tout refuser' });
  await reject.click();
  const card = page.locator('article').filter({ hasText: 'Table test' }).first();
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.getByRole('button', { name: 'Afficher la photo 2 sur 2' }).click();
  const photoLink = card.locator('a').filter({ has: page.locator('img') }).first();
  await expect(photoLink).toHaveAttribute('href', '/product/photo-continue?image=1');
  await photoLink.click();
  await expect(page).toHaveURL('/product/photo-continue?image=1');
  await expect(page.locator('.swiper[aria-label="Photos du produit"] .swiper-slide-active img')).toHaveAttribute('src', images[1]);
});
