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

for (const pendingCount of [3, 0]) {
  test(`À traiter matches the pending listings, even with rejected listings (${pendingCount} pending)`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      const user = { id: 'a'.repeat(24), _id: 'a'.repeat(24), role: 'user', name: 'Vendeur', accountType: 'shop' };
      localStorage.setItem('qm_user', JSON.stringify(user));
      localStorage.setItem('qm_token', ['e30', btoa(JSON.stringify({ ...user, exp: Date.now() / 1000 + 3600 })), 'fixture'].join('.'));
    });

    const statuses = [
      ...Array(82).fill('approved'),
      ...Array(pendingCount).fill('pending'),
      'rejected',
      'disabled', 'disabled'
    ];
    const listings = statuses.map((status, index) => ({
      _id: (index + 1).toString(16).padStart(24, '0'),
      title: `Annonce fixture ${status} ${index}`,
      description: 'Annonce de test',
      price: 1000,
      category: 'Meubles',
      images: [],
      status,
      createdAt: '2026-12-27T10:00:00Z'
    }));

    await page.route('**/api/**', route => {
      if (new URL(route.request().url()).pathname.endsWith('/products')) {
        return route.fulfill({ json: listings });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto('/seller/products', { waitUntil: 'domcontentloaded' });

    const sellerTabs = page.getByRole('navigation',{name:'Navigation vendeur mobile'});
    await expect(sellerTabs).toHaveCSS('position','fixed');
    await expect(sellerTabs).toHaveAttribute('data-hd-slide-ready','true');
    await expect(sellerTabs.locator('[data-hd-slide-indicator]')).toBeVisible();
    const summary = page.getByRole('button', { name: /^\d+\s+À traiter$/ });
    await expect(summary).toHaveText(new RegExp(`^${pendingCount}\\s*À traiter$`));
    await summary.click();
    await expect(summary).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: /Annonce fixture pending/ })).toHaveCount(pendingCount);
    await expect(page.getByRole('heading', { name: /Annonce fixture rejected/ })).toHaveCount(0);
    if (pendingCount > 0) {
      await expect(page.getByText(`${pendingCount} annonces à finaliser`, { exact: true })).toBeVisible();
      await expect(page.getByText(`${pendingCount} annonces`, { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: `En attente ${pendingCount}`, exact: true })).toBeVisible();
    } else {
      await expect(page.getByText('Aucune annonce pour ces filtres')).toBeVisible();
    }

    await page.getByRole('button', { name: 'Rejetées 1', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Annonce fixture rejected/ })).toHaveCount(1);
    await expect(page.getByRole('heading', { name: /Annonce fixture pending/ })).toHaveCount(0);
    await expect(summary).toHaveText(new RegExp(`^${pendingCount}\\s*À traiter$`));
  });
}
