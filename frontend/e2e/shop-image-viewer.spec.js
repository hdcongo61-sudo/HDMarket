import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const base = 'https://res.cloudinary.com/hdmarket-test/image/upload/v1/';
const logo = base + 'logo.png';
const mobile = base + 'cover-mobile.png';
const desktop = base + 'cover-desktop.png';
const country = { id: 'b'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const shop = {
  _id: id, slug: 'shop-images', name: 'Boutique Test', shopName: 'Boutique Test',
  accountType: 'shop', shopVerified: true, shopLogo: logo, shopBanner: desktop, shopBannerMobile: mobile,
};
async function setup(page, { fields = {}, broken = false, mobileOnly = false } = {}) {
  const fixture = { ...shop, ...fields };
  if (mobileOnly) fixture.shopBanner = '';
  const products = Array.from({ length: 20 }, (_, i) => ({
    _id: (i + 1).toString(16).padStart(24, '0'), slug: 'test-' + i, title: 'Article ' + i,
    category: 'Maison', price: 5000, status: 'approved', user: fixture, images: []
  }));
  const mutations = [];
  await page.route('https://**', r => r.abort());
  await page.route('https://res.cloudinary.com/**', r => {
    if (broken) return r.fulfill({ status: 404, body: '' });
    const isLogo = r.request().url().endsWith('logo.png');
    return r.fulfill({ contentType: 'image/svg+xml', body:
      `<svg xmlns="http://www.w3.org/2000/svg" width="${isLogo ? 800 : 1600}" height="${isLogo ? 800 : 500}"><rect width="100%" height="100%" fill="#7e512b"/></svg>` });
  });
  await page.route('**/api/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (request.method() !== 'GET') mutations.push(path);
    let data = {};
    if (path.includes('countries')) data = { countries: [country], currentCountry: country, country };
    if (path.includes('/shops/shop-images') || path.endsWith('/shops/' + id)) {
      data = { shop: fixture, products, catalog: { groups: [{ _id: 'Maison', count: 20 }] },
        pagination: { page: 1, total: 20, limit: 36, pages: 1 } };
    }
    return route.fulfill({ json: data });
  });
  await page.goto('/shop/shop-images', { waitUntil: 'domcontentloaded' });
  const hero = page.locator('.hd-shop-hero');
  await expect(hero).toBeVisible({ timeout: 30000 });
  for (const name of ['Continuer avec Congo', 'Tout refuser']) {
    const button = page.getByRole('button', { name, exact: true });
    if (await button.isVisible()) await button.click();
  }
  return { hero, mutations };
}

for (const width of [390, 1366]) {
  test(`logo and responsive cover open original images on ${width}px; keyboard and zoom work`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { hero, mutations } = await setup(page);
    const logoButton = hero.getByRole('button', { name: 'Agrandir le logo' });
    await logoButton.focus();
    await page.keyboard.press('Enter');
    const logoDialog = page.getByRole('dialog', { name: 'Logo · Boutique Test' });
    await expect(logoDialog).toBeVisible();
    await expect(logoDialog.getByRole('img')).toHaveAttribute('src', logo);
    await expect(logoDialog.getByRole('img')).toHaveJSProperty('naturalWidth', 800);
    await expect(logoDialog.getByRole('button', { name: /favoris/i })).toHaveCount(0);
    const swiper = logoDialog.locator('.hd-shop-image-viewer');
    await logoDialog.getByRole('button', { name: 'Zoomer l’image' }).click();
    await expect.poll(() => swiper.evaluate(el => el.swiper.zoom.scale)).toBeGreaterThan(1.5);
    await logoDialog.getByRole('button', { name: 'Réinitialiser le zoom' }).click();
    await expect.poll(() => swiper.evaluate(el => el.swiper.zoom.scale)).toBe(1);
    await page.keyboard.press('Escape');
    await expect(logoDialog).toHaveCount(0);
    await expect(logoButton).toBeFocused();
    await hero.getByRole('button', { name: 'Agrandir la couverture' }).click();
    const coverDialog = page.getByRole('dialog', { name: 'Couverture · Boutique Test' });
    await expect(coverDialog).toBeVisible();
    await expect(coverDialog.getByRole('img')).toHaveAttribute('src', width < 640 ? mobile : desktop);
    await expect(coverDialog.getByRole('img')).toHaveJSProperty('naturalWidth', 1600);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await coverDialog.getByRole('button', { name: 'Fermer' }).click();
    await expect(coverDialog).toHaveCount(0);
    await expect(page).toHaveURL('/shop/shop-images');
    expect(mutations.filter(p => /favorite|follow|orders|cart/.test(p))).toEqual([]);
  });
}

test('mobile sticky logo preserves the catalog, scroll, search and native back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { hero } = await setup(page);
  await hero.getByRole('textbox', { name: 'Rechercher dans la boutique' }).fill('Article');
  await page.evaluate(() => window.scrollTo(0, 900));
  const sticky = page.getByRole('button', { name: 'Agrandir le logo' }).last();
  await expect(sticky).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(150);
  const before = await page.evaluate(() => scrollY);
  await sticky.click();
  const dialog = page.getByRole('dialog', { name: 'Logo · Boutique Test' });
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(async () => {
    const { consumeModalNativeBack } = await import('/src/components/modals/BaseModal.jsx');
    return consumeModalNativeBack();
  })).toBe(true);
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(previous => Math.abs(scrollY - previous), before)).toBeLessThan(5);
  await expect(sticky).toBeFocused();
  await expect(hero.getByRole('textbox', { name: 'Rechercher dans la boutique' })).toHaveValue('Article');
  await expect(page).toHaveURL('/shop/shop-images');
});

for (const [label, options] of [
  ['absent', { fields: { shopLogo: '', shopBanner: '', shopBannerMobile: '' } }],
  ['failed', { broken: true }]
]) {
  test(`${label} images do not open an empty viewer`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setup(page, options);
    await expect(page.getByRole('button', { name: 'Agrandir le logo' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Agrandir la couverture' })).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Logo|Couverture/ })).toHaveCount(0);
  });
}

test.describe('touch image gestures', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('pinch zooms the image, ordinary swipe closes without misreading a zoomed pan', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { hero } = await setup(page, { mobileOnly: true });
    await hero.getByRole('button', { name: 'Agrandir la couverture' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Couverture · Boutique Test' });
    await expect(dialog.getByRole('img')).toHaveAttribute('src', mobile);
    await expect(dialog.getByRole('img')).toHaveJSProperty('naturalWidth', 1600);
    const swiper = dialog.locator('.hd-shop-image-viewer');
    const box = await dialog.getByRole('img').boundingBox();
    const center = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    const session = await page.context().newCDPSession(page);
    const gesture = async frames => {
      for (let i = 0; i < frames.length; i++) await session.send('Input.dispatchTouchEvent', {
        type: i === 0 ? 'touchStart' : 'touchMove', touchPoints: frames[i]
      });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await gesture([25, 35, 50, 65, 82].map(d => [
      { x: center.x - d, y: center.y, id: 0 }, { x: center.x + d, y: center.y, id: 1 }
    ]));
    await expect.poll(() => swiper.evaluate(el => el.swiper.zoom.scale)).toBeGreaterThan(1.2);
    const down = [0, 25, 65, 100, 150].map(delta => [{ x: center.x, y: center.y + delta, id: 0 }]);
    await gesture(down);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Réinitialiser le zoom' }).click();
    await expect.poll(() => swiper.evaluate(el => el.swiper.zoom.scale)).toBe(1);
    await gesture(down);
    await expect(dialog).toHaveCount(0);
  });
});
