import { expect, test } from '@playwright/test';

const country = { id: 'c'.repeat(24), _id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const product = { _id: 'a'.repeat(24), slug: 'startup-product', title: 'Produit visible sans attendre la configuration', price: 20000, status: 'approved', images: [] };
const payload = enabled => ({ app: {}, runtime: { show_home_usage_guide: enabled }, currencies: [country.currency], defaultCurrency: country.currency });

test('country identity unlocks browsing; configuration and categories are shared and refresh once', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  });
  await page.route('https://**', route => route.abort());
  let settingsReads = 0, categoryReads = 0, countryReads = 0, fallbackReads = 0;
  let releaseDetail, releaseSettings;
  const detailGate = new Promise(r => { releaseDetail = r; });
  const settingsGate = new Promise(r => { releaseSettings = r; });
  let flag = true;
  let failSettings = false;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/countries')) {
      countryReads++;
      return route.fulfill({ json: { countries: [country], currentCountry: country } });
    }
    if (path.endsWith('/countries/' + country.id)) {
      await detailGate;
      return route.fulfill({ json: country });
    }
    if (path.endsWith('/settings/public')) {
      settingsReads++;
      if (settingsReads === 1) await settingsGate;
      if (failSettings) return route.fulfill({ status: 503, json: { message: "Indisponible" } });
      return route.fulfill({ json: payload(flag) });
    }
    if (path.endsWith('/categories/tree')) {
      categoryReads++;
      return route.fulfill({ json: { tree: [], browseCollections: [] } });
    }
    if (/\/settings\/(?:currencies|cities|communes|runtime)$/.test(path)) fallbackReads++;
    if (path.endsWith('/products/public')) return route.fulfill({ json: { items: [product], pagination: { page: 1, pages: 1, total: 1 } } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/products', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => settingsReads).toBe(1);
  await expect.poll(() => categoryReads).toBe(1);
  await expect(page.getByText(product.title, { exact: true }).first()).toBeVisible();
  expect(countryReads).toBe(1);
  releaseSettings(); releaseDetail();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('hd_public_settings_payload') || '{}')?.payload?.runtime?.show_home_usage_guide)).toBe(true);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(400);
  expect(settingsReads).toBe(1);
  expect(categoryReads).toBe(1);
  flag = false;
  await page.evaluate(() => {
    window.dispatchEvent(new Event('hdmarket:settings-refresh'));
    window.dispatchEvent(new Event('hdmarket:settings-refresh'));
    window.dispatchEvent(new Event('hdmarket:categories-changed'));
  });
  await expect.poll(() => settingsReads).toBe(2);
  await expect.poll(() => categoryReads).toBe(2);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('hd_public_settings_payload') || '{}')?.payload?.runtime?.show_home_usage_guide)).toBe(false);
  expect(fallbackReads).toBe(0);
  // An unavailable settings endpoint must not create a four-request fallback
  // storm or replace the last confirmed flags with defaults.
  await page.waitForTimeout(350);
  failSettings = true;
  await page.evaluate(() => window.dispatchEvent(new Event('hdmarket:settings-refresh')));
  await expect.poll(() => settingsReads).toBeGreaterThan(2);
  await page.waitForTimeout(2000);
  expect(fallbackReads).toBe(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hd_public_settings_payload')).payload.runtime.show_home_usage_guide)).toBe(false);
});
