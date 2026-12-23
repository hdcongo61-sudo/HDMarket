import { test, expect } from '@playwright/test';

test('leaving seller listings cancels the pending load without a toast', async ({ page }) => {
  await page.addInitScript(() => {
    const user = { id: 'a'.repeat(24), role: 'user', name: 'Vendeur' };
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', ['e30', btoa(JSON.stringify({ ...user, exp: Date.now() / 1000 + 3600 })), 'fixture'].join('.'));
  });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/api/**', async route => {
    if (new URL(route.request().url()).pathname.endsWith('/products')) {
      await pending;
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: {} });
  });
  try {
    const listingRequest = page.waitForRequest(req => new URL(req.url()).pathname.endsWith('/api/products'));
    await page.goto('/seller/products', { waitUntil: 'domcontentloaded' });
    await listingRequest;
    const canceled = page.waitForEvent('requestfailed', { predicate: req => new URL(req.url()).pathname.endsWith('/api/products') });
    await page.locator('a[href="/"]').first().evaluate(link => link.click());
    await canceled;
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText('canceled', { exact: true })).toHaveCount(0);
  } finally {
    release();
  }
});
