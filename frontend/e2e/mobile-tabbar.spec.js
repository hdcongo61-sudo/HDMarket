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

test('primary tabs stay visible and their prior catalog route and scroll are restored', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Tout refuser' }).click();
  const main = page.locator('#main-content');
  const bar = page.locator('.hd-mobile-tabbar');
  const top = page.locator('.hd-main-nav');
  const home = bar.locator('[data-item-id="home"]');
  const position = () => page.evaluate(() => window.scrollY);
  await expect(home).toBeInViewport();
  await main.evaluate(el => { el.style.minHeight = '3200px'; });
  const fullHeight = (await bar.boundingBox()).height;
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(bar).toHaveAttribute('data-compact', 'true');
  await expect(top).toHaveAttribute('data-compact', 'true');
  await expect.poll(async () => (await bar.boundingBox()).height).toBeLessThan(fullHeight);
  await expect(home).toBeInViewport();
  const getDiscoverTab = async () => {
    let discover = bar.locator('[data-item-id="discover"]');
    if (!(await discover.count())) {
      await bar.getByRole('button', { name: 'Afficher plus d’options' }).click();
      discover = bar.locator('[data-item-id="discover"]');
    }
    return discover;
  };
  await (await getDiscoverTab()).click();
  await expect(page).toHaveURL('/discover');
  await expect.poll(position).toBe(0);
  await main.getByRole('link', { name: 'Promotions', exact: true }).click();
  await expect(page).toHaveURL('/products?sort=price_asc');
  await main.evaluate(el => { el.style.minHeight = '3200px'; });
  await page.evaluate(() => window.scrollTo(0, 420));
  await expect.poll(position).toBe(420);
  await home.click();
  await expect(page).toHaveURL('/');
  await expect.poll(position).toBe(600);
  await (await getDiscoverTab()).click();
  await expect(page).toHaveURL('/products?sort=price_asc');
  await expect.poll(position).toBe(420);
  await page.goBack();
  await expect(page).toHaveURL('/');
  await expect.poll(position).toBe(600);
});

test('native back dismisses the cart overlay before navigating', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/confidentialite');
  await page.getByRole('button', { name: 'Tout refuser' }).click();
  const tab = page.locator('.hd-mobile-tabbar [data-item-id="cart"]');
  await tab.click();
  await expect(tab).toHaveAttribute('aria-expanded', 'true');
  const consumed = await page.evaluate(() => !window.dispatchEvent(
    new CustomEvent('hdmarket:native-back', { cancelable: true })
  ));
  expect(consumed).toBe(true);
  await expect(tab).toHaveAttribute('aria-expanded', 'false');
  await expect(page).toHaveURL('/confidentialite');
  const consumedAfterClose = await page.evaluate(() => !window.dispatchEvent(
    new CustomEvent('hdmarket:native-back', { cancelable: true })
  ));
  expect(consumedAfterClose).toBe(false);
});

test('reselecting Home retains its active URL parameters and history key', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/?source=qr', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Tout refuser' }).click();
  await page.locator('#main-content').evaluate(el => { el.style.minHeight = '2600px'; });
  await page.evaluate(() => window.scrollTo(0, 540));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(540);
  const currentEntry = await page.evaluate(() => history.state.key);
  await page.locator('.hd-mobile-tabbar [data-item-id="home"]').click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page).toHaveURL('/?source=qr');
  expect(await page.evaluate(() => history.state.key)).toBe(currentEntry);
});
