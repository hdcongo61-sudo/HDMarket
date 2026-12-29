import { test, expect } from '@playwright/test';

for (const touch of [true, false]) {
  test(`gallery follows ${touch ? 'touch swipes' : 'mouse drags'} and still opens on tap`, async ({ browser }) => {
    const page = await browser.newPage({ hasTouch: touch, viewport: { width: touch ? 390 : 1280, height: 850 } });
    const session = await page.context().newCDPSession(page);
    const images = [400, 200, 300].map(height => 'data:image/svg+xml,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="${height}"/>`));
    const product = { _id: '111111111111111111111111', slug: 'swipe-test', title: 'Article test',
      images, price: 9000, priceBeforeDiscount: 10000, discount: 10,
      attributes: [{ name: 'Modèle', type: 'select', options: ['A', 'B', 'C'],
        optionImages: { a: 0, b: 1, c: 2 }, optionPrices: { a: 15000, b: 20000, c: 30000 },
        optionDiscounts: { b: 25 } }],
      status: 'approved', user: { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', name: 'Boutique' } };
    await page.route('https://**', route => route.abort());
    await page.route('**/api/**', route => route.fulfill({
      json: new URL(route.request().url()).pathname.endsWith('/products/public/swipe-test') ? product : {}
    }));
    await page.goto('/product/swipe-test', { waitUntil: 'domcontentloaded' });
    const gallery = page.locator('.swiper[aria-label="Photos du produit"]');
    const active = gallery.locator('.swiper-slide-active img');
    await expect(active).toHaveAttribute('src', images[0], { timeout: 15000 });
    const price = page.locator('span.font-black:visible').filter({ hasText: /[0-9]\s*FCFA/i }).first();
    await expect(price).toContainText(/13\s*500/);
    const { x, y, width, height } = await active.boundingBox();
    const cy = y + height * 0.45;
    for (let i = 0; i <= 10; i++) {
      const cx = x + width * (0.82 - 0.064 * i);
      if (touch) {
        await session.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [{ x: cx, y: cy }] });
      } else {
        await page.mouse.move(cx, cy);
        if (!i) await page.mouse.down();
      }
    }
    if (touch) await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    await expect(active).toHaveAttribute('src', images[1]);
    await expect(price).toContainText(/15\s*000/);
    const counter = page.locator('.hd-photo-count');
    await expect(counter).toHaveText(/2\s*\/\s*3/);
    await expect(counter).toHaveCSS('animation-name', 'hd-count-in');
    await expect(page.locator('[data-photo-thumb][aria-pressed="true"] img')).toHaveCSS('scale', '1');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(counter).toHaveCSS('animation-name', 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const close = page.getByRole('button', { name: 'Fermer les photos' });
    await expect(close).toHaveCount(0);
    await expect.poll(() => gallery.evaluate(el => el.swiper.animating)).toBe(false);
    await active.click();
    await expect(close).toBeVisible();
    await close.click();
    await expect(active).toHaveAttribute('src', images[1]);
    await page.close();
  });
}
