import { test, expect } from '@playwright/test';

const country = { id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const shop = { _id: 'a'.repeat(24), slug: 'atelier-test', name: 'Atelier Test', shopName: 'Atelier Test', accountType: 'shop', shopVerified: true, shopLocationAddress: '' };
const item = (title, id) => ({
  _id: id.repeat(24), slug: 'produit-' + id, title, price: 25000, status: 'approved',
  images: [], user: shop, category: 'meubles'
});
const before = item('Ancien catalogue test', 'b');
const after = item('Nouveau catalogue test', 'd');
const pageData = products => ({ items: products, pagination: { page: 1, pages: 1, total: products.length } });
const shopData = products => ({
  shop,
  products,
  catalog: { groups: [{ _id: 'meubles', count: products.length }], promoted: 0, sold: 0, featured: 0 },
  pagination: { page: 1, limit: 36, total: products.length, pages: 1 }
});

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
test.setTimeout(90000);

async function dismissSetup(page) {
  const continueButton = page.getByRole('button', { name: 'Continuer avec Congo' });
  if (await continueButton.isVisible()) await continueButton.click();
  const reject = page.getByRole('button', { name: 'Tout refuser' });
  if (await reject.isVisible()) await reject.click();
}

async function gesture(page, selector, dx, dy, cancel = false) {
  await page.locator(selector).first().evaluate((target, { dx, dy, cancel }) => {
    const touch = (clientX, clientY) => new Touch({ identifier: 1, target, clientX, clientY });
    const dispatch = (type, touches, changedTouches = touches) =>
      target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches }));
    const start = touch(120, 80);
    const end = touch(120 + dx, 80 + dy);
    dispatch('touchstart', [start]);
    dispatch('touchmove', [end]);
    dispatch(cancel ? 'touchcancel' : 'touchend', [], [end]);
  }, { dx, dy, cancel });
}

for (const [path, selector] of [
  ['/products', '.hd-products-hero h1'],
  ['/search?q=table', '.hd-search-flow > .border-b'],
  ['/', '.hd-commerce-shell main h1, .hd-commerce-shell h1'],
  ['/shop/atelier-test', '.hd-commerce-shell h1, [data-catalog-refresh-root] h1']
]) {
  test(`catalog pull refresh retains the loaded products until a successful update: ${path}`, async ({ page }) => {
    await page.route('https://**', r => r.abort());
    let phase = 'before';
    let requestCount = 0;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/api/**', async route => {
      const u = new URL(route.request().url());
      if (u.pathname.includes('/countries')) return route.fulfill({ json: { countries: [country], currentCountry: country, country } });
      const isShop = u.pathname.endsWith('/shops/atelier-test') && path.startsWith('/shop');
      const isProductCatalog = u.pathname.endsWith('/products/public') && !u.searchParams.has('onlineExclusive');
      if (isShop || (isProductCatalog && !path.startsWith('/shop'))) {
        requestCount += 1;
        if (phase === 'pending') await gate;
        const data = phase === 'before' ? [before] : [after];
        return route.fulfill({ json: isShop ? shopData(data) : pageData(data) });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const initial = page.getByText(before.title, { exact: true }).first();
    await expect(initial).toBeVisible();
    await dismissSetup(page);
    // Let any initial country-selection reload complete before testing gesture.
    await expect(page.locator('[data-catalog-refresh-control]')).not.toContainText('Actualisation du catalogue');
    await page.evaluate(() => window.scrollTo(0, 0));
    const startingCount = requestCount;
    // Horizontal swipes and interrupted vertical gestures must not refresh.
    await gesture(page, selector, 160, 20);
    await gesture(page, selector, 0, 180, true);
    expect(requestCount).toBe(startingCount);
    phase = 'pending';
    await gesture(page, selector, 0, 180);
    await expect.poll(() => requestCount).toBeGreaterThan(startingCount);
    await expect(initial).toBeVisible();
    await expect(page.locator('[data-catalog-refresh-control]')).toContainText('Actualisation du catalogue');
    release();
    await expect(page.getByText(after.title, { exact: true }).first()).toBeVisible();
    await expect(initial).toHaveCount(0);
  });
}

test('Products shows stale retained content and force retries after a transient error', async ({ page }) => {
  await page.route('https://**', r => r.abort());
  let phase = 'before';
  await page.route('**/api/**', async route => {
    const u = new URL(route.request().url());
    if (u.pathname.includes('/countries')) return route.fulfill({ json: { countries: [country], currentCountry: country, country } });
    if (u.pathname.endsWith('/products/public')) {
      if (phase === 'failure') return route.fulfill({ status: 503, json: { message: 'Temporairement indisponible' } });
      return route.fulfill({ json: pageData([phase === 'before' ? before : after]) });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/products', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(before.title, { exact: true }).first()).toBeVisible();
  await dismissSetup(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  phase = 'failure';
  await gesture(page, '.hd-products-hero h1', 0, 200);
  const control = page.locator('[data-catalog-refresh-control]');
  await expect(control).toContainText('mise à jour nécessaire', { timeout: 45000 });
  await expect(page.getByText(before.title, { exact: true }).first()).toBeVisible();
  phase = 'after';
  await control.getByRole('button', { name: 'Actualiser le catalogue' }).click();
  await expect(page.getByText(after.title, { exact: true }).first()).toBeVisible();
  await expect(control).not.toContainText('mise à jour nécessaire');
});

test('Home keeps category and sort URL state after visiting a product and going back', async ({ page }) => {
  await page.route('https://**', r => r.abort());
  const requested = [];
  await page.route('**/api/**', route => {
    const u = new URL(route.request().url());
    if (u.pathname.includes('/countries')) return route.fulfill({ json: { countries: [country], currentCountry: country, country } });
    if (u.pathname.endsWith('/products/public')) {
      requested.push(u);
      return route.fulfill({ json: pageData([before]) });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/?category=meubles&sort=price_asc', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(before.title, { exact: true }).first()).toBeVisible();
  await dismissSetup(page);
  expect(requested.some(url => url.searchParams.get('category') === 'meubles' && url.searchParams.get('sort') === 'price_asc')).toBeTruthy();
  const link = page.locator('a[href="/product/produit-b"]').first();
  await link.click();
  await expect(page).toHaveURL(/\/product\/produit-b/);
  await page.goBack();
  await expect(page).toHaveURL(/category=meubles&sort=price_asc/);
  await expect(page.getByText(before.title, { exact: true }).first()).toBeVisible();
});
