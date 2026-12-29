import { test, expect } from '@playwright/test';

const country = { _id: 'congo', name: 'Congo', code: 'CG', isoCode: 'CG', currency: 'XAF', active: true, isActive: true };
test('mobile home uses stable promotional cards, a clear search and no fabricated pending state', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://**', r => r.abort());
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('countries')) return route.fulfill({ json: { countries: [country], currentCountry: country, country } });
    if (path.includes('/products')) return route.fulfill({ json: { items: [], pagination: { page: 1, pages: 1, total: 0 } } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Continuer avec Congo' }).click();
  const reject = page.getByRole('button', { name: 'Tout refuser' });
  if (await reject.isVisible()) await reject.click();
  const header = page.locator('.hd-home-header');
  await expect(header).toBeVisible();
  await expect(header).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const search = header.getByRole('button', { name: 'Rechercher', exact: true });
  await expect(search).toBeVisible();
  await expect(header.locator('[class*="home-anim-"],[class*="home-shine"]')).toHaveCount(0);
  await search.click();
  await expect(page.locator('.hd-click-pending')).toHaveCount(0);
  const field = page.locator('input.hd-global-search').filter({visible:true}).first();
  await expect(field).toBeVisible();
  expect(await field.evaluate(el => getComputedStyle(el.previousElementSibling).display)).not.toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
