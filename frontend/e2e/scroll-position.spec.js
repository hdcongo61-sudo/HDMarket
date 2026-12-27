import { test, expect } from '@playwright/test';

for (const width of [390, 1280]) {
  test(`route history keeps independent scroll positions at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.route('**/api/**', route => route.fulfill({ json: {} }));
    await page.goto('/confidentialite', { waitUntil: 'domcontentloaded' });
    const main = page.locator('#main-content');
    const position = () => page.evaluate(() => window.scrollY);
    const scroll = async y => {
      await page.evaluate(top => window.scrollTo(0, top), y);
      await expect.poll(position).toBe(y);
    };
    const follow = async path => {
      // Activate the real router link without Playwright scrolling it into view.
      await main.locator(`a[href="${path}"]`).first().evaluate(link => link.click());
      await expect(main.locator(`a[aria-current="page"][href="${path}"]`).first()).toBeVisible();
      await expect.poll(position).toBe(0);
    };
    await expect(main.locator('#mes-droits')).toBeAttached();
    await scroll(480);
    await follow('/conditions-utilisation');
    await scroll(240);
    await follow('/confidentialite');
    await page.goBack();
    await expect.poll(position).toBe(240);
    await page.goBack();
    await expect.poll(position).toBe(480);
    await page.goForward();
    await expect.poll(position).toBe(240);
    await page.goForward();
    await expect.poll(position).toBe(0);
  });
}

test('a late anchor is honored unless the user has started scrolling', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/confidentialite#late-anchor', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#mes-droits')).toBeAttached();
  await page.evaluate(() => {
    const target = document.createElement('div');
    target.id = 'late-anchor';
    target.style.height = '1000px';
    document.querySelector('#main-content').append(target);
  });
  await expect.poll(() => page.evaluate(() => Math.abs(document.getElementById('late-anchor').getBoundingClientRect().top))).toBeLessThan(2);
  await page.goto('/conditions-utilisation#second-anchor', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#main-content a[aria-current="page"][href="/conditions-utilisation"]').first()).toBeVisible();
  await page.mouse.move(700, 350);
  await page.mouse.wheel(0, 150);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  const before = await page.evaluate(() => scrollY);
  await page.evaluate(async () => {
    const target = document.createElement('div');
    target.id = 'second-anchor';
    target.style.height = '1000px';
    document.querySelector('#main-content').append(target);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

test('Back waits for content taller than the first render', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/confidentialite', { waitUntil: 'domcontentloaded' });
  const main = page.locator('#main-content');
  await expect(main.locator('#mes-droits')).toBeAttached();
  const grow = () => main.locator('article').first().evaluate(article => {
    article.style.minHeight = '12000px';
  });
  await grow();
  await page.evaluate(() => scrollTo(0, 8500));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(8500);
  await main.locator('a[href="/conditions-utilisation"]').first().evaluate(link => link.click());
  await expect(main.locator('#mes-droits')).toHaveCount(0);
  await page.goBack();
  await expect(main.locator('#mes-droits')).toBeAttached();
  await grow();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(8500);
});

for (const width of [390, 1280]) {
  test(`footer stays below the fold during a slow page load at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route('**/api/**', route => route.fulfill({ json: {} }));
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/src/pages/LegalPage.jsx*', async route => {
      await gate;
      await route.continue();
    });
    try {
      await page.goto('/confidentialite', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#main-content [data-skeleton]')).toBeVisible();
      const footer = page.locator('footer').last();
      await expect(footer).toBeAttached();
      expect(await footer.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(800);
    } finally {
      release();
    }
    await expect(page.locator('#mes-droits')).toBeAttached();
  });
}

test('catalog navigation begins loading on link focus before activation', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/confidentialite', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#mes-droits')).toBeVisible();
  const catalog = page.locator('footer a[href="/products"]:visible').first();
  await Promise.all([
    page.waitForRequest(request => new URL(request.url()).pathname === '/src/pages/Products.jsx'),
    catalog.focus()
  ]);
  await expect(page).toHaveURL(/\/confidentialite$/);
  await catalog.press('Enter');
  await expect(page.getByRole('heading', { name: 'Tous les produits', exact: true })).toBeVisible();
});

for (const [width, reducedMotion] of [[390, 'no-preference'], [1280, 'reduce']]) {
  test(`reselecting Accueil returns to top without replacing the page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.emulateMedia({ reducedMotion });
    await page.route('**/api/**', route => route.fulfill({ json: {} }));
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Tout refuser' }).click();
    const main = page.locator('#main-content');
    const home = width < 768
      ? page.locator('.hd-mobile-tabbar [data-item-id="home"]')
      : page.locator('.hd-secondary-nav').getByRole('link', { name: 'Accueil', exact: true });
    await expect(home).toBeVisible();
    const initialKey = await page.evaluate(() => history.state.key);
    // A mocked empty catalog need not be tall enough to scroll.
    await main.evaluate(el => { el.style.minHeight = '2400px'; });
    await page.evaluate(() => window.scrollTo(0, 800));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(800);
    // The compact mobile tab remains visible while scrolling down.
    if (width < 768) await expect(page.locator('.hd-mobile-tabbar')).toHaveAttribute('data-compact', 'true');
    await page.evaluate(() => window.scrollBy(0, -100));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);
    await expect(home).toBeInViewport();
    await home.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page).toHaveURL('/');
    expect(await page.evaluate(() => history.state.key)).toBe(initialKey);
    await expect(main).toHaveCSS('min-height', '2400px');
  });
}

test('Accueil from a different route starts at top and Back restores the old position', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/confidentialite', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Tout refuser' }).click();
  await expect(page.locator('#mes-droits')).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, 480));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(480);
  await expect(page.locator('.hd-mobile-tabbar')).toHaveAttribute('data-compact', 'true');
  await page.evaluate(() => window.scrollBy(0, -100));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(380);
  const home = page.locator('.hd-mobile-tabbar [data-item-id="home"]');
  await expect(home).toBeInViewport();
  await home.click();
  await expect(page).toHaveURL('/');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.goBack();
  await expect(page).toHaveURL('/confidentialite');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(380);
});
