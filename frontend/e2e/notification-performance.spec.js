import { expect, test } from '@playwright/test';

const user = { _id: 'a'.repeat(24), id: 'a'.repeat(24), name: 'Test buyer', role: 'user', accountType: 'person' };
const fixture = title => ({
  alerts: [{ _id: title === 'Premier message' ? 'b'.repeat(24) : 'c'.repeat(24), title, type: 'admin_broadcast', message: 'Bienvenue', isNew: true, createdAt: new Date().toISOString() }],
  unreadCount: 1, commentAlerts: 1, preferences: {}
});

test('notification overlay reuses the inbox and keeps it visible while refreshing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  }, { user, token });
  await page.route('https://**', route => route.abort());
  let requests = 0;
  let release;
  let hold = false;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/users/notifications') && route.request().method() === 'GET') {
      if (url.searchParams.get('view') === 'login') return route.fulfill({ json: { alerts: [] } });
      requests++;
      if (hold) {
        await new Promise(resolve => { release = resolve; });
        return route.fulfill({ json: fixture('Nouveau message') });
      }
      return route.fulfill({ json: fixture('Premier message') });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  const nav = page.locator('.hd-main-nav');
  const bell = nav.getByRole('button', { name: 'Notifications', exact: true }).filter({ visible: true });
  const panel = page.locator('.hd-notification-panel');
  const logo = nav.locator('a[href="/"]').first();
  await expect(bell).toBeVisible({ timeout: 20000 });
  await bell.click();
  await expect(panel.getByText('Premier message', { exact: true })).toBeVisible();
  const warmCount = requests;
  await logo.click();
  await expect(panel).toHaveCount(0);
  await bell.click();
  await expect(panel.getByText('Premier message', { exact: true })).toBeVisible();
  expect(requests).toBe(warmCount);
  hold = true;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('hdmarket:notifications-refresh')));
  await expect.poll(() => Boolean(release)).toBe(true);
  await expect(panel.getByText('Premier message', { exact: true })).toBeVisible();
  await logo.click();
  await bell.click();
  await expect(panel.getByText('Premier message', { exact: true })).toBeVisible();
  release();
  hold = false;
  await expect(panel.getByText('Nouveau message', { exact: true })).toBeVisible();
  await expect(panel.getByText('Premier message', { exact: true })).toHaveCount(0);
});
