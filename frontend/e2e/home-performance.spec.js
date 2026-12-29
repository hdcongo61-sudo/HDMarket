import { test, expect } from '@playwright/test';

const country = { id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' }, cities: [] };
const product = (title, id, extra = {}) => ({
  _id: id.repeat(24), slug: 'produit-' + id, title, price: 25000, status: 'approved',
  images: [], category: 'meubles', ...extra
});
const catalogProduct = product('Produit principal performance', 'b');
const exclusivity = product('Exclusivité performance', 'a', { onlineExclusive: true });
const deal = product('Offre regroupée performance', 'd', { discount: 10, priceBeforeDiscount: 28000 });

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('Home prioritizes catalog and exclusivities; one consolidated feed supplies secondary deals', async ({ page }) => {
  await page.route('https://**', route => route.abort());
  let releasePrimary;
  let releaseFeed;
  const primaryGate = new Promise(resolve => { releasePrimary = resolve; });
  const feedGate = new Promise(resolve => { releaseFeed = resolve; });
  let primaryRequests = 0;
  let exclusiveRequests = 0;
  let feedRequests = 0;
  const redundant = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/countries')) {
      return route.fulfill({ json: { countries: [country], currentCountry: country } });
    }
    if (url.pathname.includes('/countries/')) return route.fulfill({ json: country });
    if (url.pathname.endsWith('/products/public')) {
      if (url.searchParams.has('onlineExclusive')) {
        exclusiveRequests++;
        return route.fulfill({ json: { items: [exclusivity], pagination: { page: 1, pages: 1, total: 1 } } });
      }
      if (url.searchParams.get('sort') === 'discount') redundant.push(url.pathname);
      else {
        primaryRequests++;
        await primaryGate;
      }
      return route.fulfill({ json: { items: [catalogProduct], pagination: { page: 1, pages: 1, total: 1 } } });
    }
    if (url.pathname.endsWith('/home/feed')) {
      feedRequests++;
      await feedGate;
      return route.fulfill({ json: { highlights: {}, discountProducts: [deal], activeFlashSales: [] } });
    }
    if (/\/products\/public\/(?:wholesale|installments|top-sales(?:\/today)?)$/.test(url.pathname)) {
      redundant.push(url.pathname);
    }
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => primaryRequests).toBeGreaterThan(0);
    await expect.poll(() => exclusiveRequests).toBeGreaterThan(0);
    // Simulate a slow catalog while the old 250/900ms secondary timers
    // would already have launched competing endpoints.
    await page.waitForTimeout(1100);
    expect(feedRequests).toBe(0);
    expect(redundant).toEqual([]);
    releasePrimary();
    await expect(page.getByText(catalogProduct.title, { exact: true }).first()).toBeVisible();
    await expect.poll(() => feedRequests).toBe(1);
    // A pending bundled response must not launch its individual endpoints.
    await page.waitForTimeout(900);
    expect(redundant).toEqual([]);
    releaseFeed();
    await expect(page.getByRole('region', { name: 'Deals du jour' }).getByText(deal.title, { exact: true })).toBeVisible();
    expect(feedRequests).toBe(1);
    expect(redundant).toEqual([]);
  } finally {
    releasePrimary();
    releaseFeed();
  }
});
