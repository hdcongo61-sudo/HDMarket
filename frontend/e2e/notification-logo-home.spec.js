import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const user = { _id: id, id, name: 'Test buyer', role: 'user', accountType: 'person' };

async function setup(page, path, notification = {}) {
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  }, { user, token });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => {
    const endpoint = new URL(route.request().url()).pathname;
    if (endpoint.endsWith('/users/notifications')) return route.fulfill({ json: {
      alerts: [{ _id: 'b'.repeat(24), type: 'admin_broadcast', title: 'Notification de test', message: 'Bienvenue', isNew: true, createdAt: new Date().toISOString(), ...notification }],
      unreadCount: 1, commentAlerts: 1
    } });
    return route.fulfill({ json: {} });
  });
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  const nav = page.locator('.hd-main-nav');
  await expect(nav).toBeVisible({ timeout: 20000 });
  await expect(nav).toHaveCSS('position', 'fixed', { timeout: 20000 });
  return { logo: nav.locator('a[href="/"]').first(), bell: nav.getByRole('button', { name: 'Notifications', exact: true }).filter({ visible: true }), panel: page.locator('.hd-notification-panel'), main: page.locator('#main-content') };
}

for (const width of [390, 1280]) {
  test(`logo closes notifications over Home and returns to the top at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { logo, bell, panel, main } = await setup(page, '/');
    await expect(bell).toBeVisible();
    await main.evaluate(el => { el.style.minHeight = '2600px'; });
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
    const key = await page.evaluate(() => history.state.key);
    await bell.click();
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', {name: /Notifications/})).toBeVisible();
    await expect.poll(() => main.evaluate(el => el.inert)).toBe(true);
    await logo.click();
    await expect(panel).toHaveCount(0);
    await expect(bell).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => main.evaluate(el => el.inert)).toBe(false);
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
    await expect(page).toHaveURL('/');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    expect(await page.evaluate(() => history.state.key)).toBe(key);
    // The same panel can be opened again.
    await bell.click();
    await expect(panel).toBeVisible();
  });
}

test('logo from a notification overlay on another page opens the exact Home route', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { logo, bell, panel, main } = await setup(page, '/confidentialite');
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(panel).toBeVisible();
  await logo.click();
  await expect(page).toHaveURL('/');
  await expect(panel).toHaveCount(0);
  await expect.poll(() => main.evaluate(el => el.inert)).toBe(false);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('logo from the full notifications route opens Home rather than going back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { logo, panel, main } = await setup(page, '/notifications');
  await expect(main.getByRole('heading', { name: /Notifications/ })).toBeVisible();
  await logo.click();
  await expect(page).toHaveURL('/');
  await expect(panel).toHaveCount(0);
  await expect(main.getByRole('heading', { name: /Notifications/ })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test.describe('touch Home logo', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('tap closes notifications without a second tap or navigation', async ({ page }) => {
    const { logo, bell, panel, main } = await setup(page, '/');
    await expect(bell).toBeVisible();
    await bell.tap();
    await expect(panel.getByRole('heading', { name: /Notifications/ })).toBeVisible();
    await logo.tap();
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL('/');
    await expect.poll(() => main.evaluate(el => el.inert)).toBe(false);
  });
});

test('logo also dismisses the cart overlay without reloading Home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { logo, panel, main } = await setup(page, '/');
  const cart = page.locator('.hd-mobile-tabbar [data-item-id="cart"]');
  await expect(cart).toBeVisible();
  const key = await page.evaluate(() => history.state.key);
  await cart.click();
  await expect(panel).toBeVisible();
  await logo.click();
  await expect(panel).toHaveCount(0);
  await expect.poll(() => main.evaluate(el => el.inert)).toBe(false);
  await expect(page).toHaveURL('/');
  expect(await page.evaluate(() => history.state.key)).toBe(key);
});

for (const width of [390, 1280]) {
  test(`read campaign before following destination at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const path = width === 390 ? '/' : '/notifications';
    const message = 'Bienvenue sur HDMarket.\n\n' + 'Consultez votre profil. '.repeat(14) + '\nDernière ligne';
    const { bell, panel, main } = await setup(page, path, {
      type: 'admin_campaign', message, actionLink: '/profile', actionLabel: 'Voir mon profil'
    });
    if (path === '/') await bell.click();
    const surface = path === '/' ? panel : main;
    const read = surface.getByRole('button', { name: 'Notification de test' });
    const action = surface.getByRole('button', { name: 'Voir mon profil' });
    await expect(read).toHaveAttribute('aria-expanded', 'false');
    await expect(action).toHaveCount(0);
    await read.click();
    await expect(read).toHaveAttribute('aria-expanded', 'true');
    await expect(surface.getByText('Dernière ligne')).toHaveCSS('white-space', 'pre-wrap');
    await expect(page).toHaveURL(path);
    await read.press('Enter');
    await expect(action).toHaveCount(0);
    await read.press('Enter');
    await action.click();
    await expect(page).toHaveURL('/profile');
  });
}
