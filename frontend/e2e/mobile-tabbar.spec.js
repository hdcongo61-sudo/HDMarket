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
