import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('more options opens above the bottom tabs on a scrolled home page', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Tout refuser' }).click();
  const bar = page.locator('.hd-mobile-tabbar');
  const expand = bar.locator('button[aria-expanded]').first();
  await expect(expand).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.evaluate(() => window.scrollBy(0, -100));
  await expand.click();
  const close = bar.locator('button').filter({ has: page.locator('svg.rotate-180') });
  await expect(close).toBeVisible();
  const rect = await bar.boundingBox();
  const panel = await close.boundingBox();
  expect(Math.abs(rect.y + rect.height - 844)).toBeLessThan(2);
  expect(rect.height).toBeLessThan(100);
  expect(panel.y + panel.height).toBeLessThanOrEqual(rect.y);
  await close.click();
  await expect(expand).toBeVisible();
});

test('Panier toggles without replacing the page behind it', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/confidentialite');
  await page.getByRole('button', { name: 'Tout refuser' }).click();
  const tab = page.locator('.hd-mobile-tabbar [data-item-id="cart"]');
  const content = page.locator('#mes-droits');
  await content.evaluate(el => { el.dataset.cartTest = 'mounted'; });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-expanded', 'true');
  await expect(tab).toHaveAccessibleName('Fermer le panier');
  await expect(tab.getByText('Fermer le panier')).toHaveClass(/sr-only/);
  const close = page.getByRole('button', { name: 'Fermer le panier' });
  await expect(close).toBeVisible();
  await tab.click();
  await expect(close).toHaveCount(0);
  await expect(page).toHaveURL(/\/confidentialite$/);
  await expect(content).toHaveAttribute('data-cart-test', 'mounted');
  await tab.click();
  await close.click();
  await expect(tab).toHaveAttribute('aria-expanded', 'false');
});
