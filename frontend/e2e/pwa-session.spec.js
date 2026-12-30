import { test, expect } from '@playwright/test';

const country = { id: 'c'.repeat(24), _id: 'c'.repeat(24), name: 'Congo', code: 'CG', isDefault: true, currency: { code: 'XAF', symbol: 'FCFA', decimals: 0 } };
const user = { id: 'a'.repeat(24), _id: 'a'.repeat(24), name: 'Acheteur Démo', role: 'user', accountType: 'person', emailVerified: true, isActive: true };
const tokenFor = (remembered) => ['e30', Buffer.from(JSON.stringify({
  id: user.id, role: user.role, exp: Math.floor(Date.now() / 1000) + (remembered ? 7 * 86400 : 12 * 3600)
})).toString('base64url'), 'fixture'].join('.');

async function setup(context, mode) {
  const logins = [];
  const authProfiles = [];
  await context.addInitScript(({ mode }) => {
    if (mode === 'ios') Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true });
    if (mode === 'android') {
      const realMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(display-mode: standalone)'
        ? { matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
        : realMatchMedia(query);
    }
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  }, { mode });
  await context.route('https://**', route => route.abort());
  await context.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/auth/login')) {
      const { rememberMe } = request.postDataJSON();
      logins.push(rememberMe);
      return route.fulfill({ json: { ...user, token: tokenFor(rememberMe) } });
    }
    if (path.endsWith('/users/profile')) {
      authProfiles.push(request.headers().authorization || '');
      return route.fulfill({ json: user });
    }
    if (path.endsWith('/countries')) return route.fulfill({ json: { countries: [country], currentCountry: country, ...country } });
    if (path.endsWith(`/countries/${country.id}`)) return route.fulfill({ json: country });
    if (path.endsWith('/settings/public')) return route.fulfill({ json: { app: {}, runtime: {}, defaultCurrency: country.currency, currencies: [country.currency] } });
    if (path.endsWith('/settings/runtime')) return route.fulfill({ json: { values: {} } });
    return route.fulfill({ json: {} });
  });
  return { logins, authProfiles };
}

async function login(page, { defaultRemember, optOut = false, optIn = false }) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const checkbox = page.getByRole('checkbox', { name: 'Rester connecté' });
  if (defaultRemember) await expect(checkbox).toBeChecked();
  else await expect(checkbox).not.toBeChecked();
  if (optOut || optIn) await checkbox.press('Space');
  if (optOut) await expect(checkbox).not.toBeChecked();
  if (optIn) await expect(checkbox).toBeChecked();
  await page.locator('#login-identifier').fill('test@example.com');
  await page.locator('#login-password').fill('demo-password');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
}

for (const mode of ['ios', 'android', 'browser']) {
  test(`reopening an app or browser preserves only a remembered login (${mode})`, async ({ context, page }) => {
    const installed = mode !== 'browser';
    if (installed) await page.setViewportSize({ width: 390, height: 844 });
    const { logins, authProfiles } = await setup(context, mode);
    await login(page, { defaultRemember: installed });
    expect(logins).toEqual([installed]);
    await expect.poll(() => page.evaluate(() => Boolean(localStorage.getItem('qm_token')))).toBe(installed);
    await expect.poll(() => page.evaluate(() => Boolean(sessionStorage.getItem('qm_token')))).toBe(!installed);
    // Closing all app windows destroys sessionStorage. A new page in the
    // same browser profile retains localStorage, just like a PWA cold start.
    await page.close();
    const profilesBeforeReopen = authProfiles.length;
    const reopened = await context.newPage();
    await reopened.goto('/login', { waitUntil: 'domcontentloaded' });
    if (installed) {
      await expect(reopened).not.toHaveURL(/\/login(?:\?|$)/);
      await expect.poll(() => authProfiles.slice(profilesBeforeReopen).some(header => header.startsWith('Bearer '))).toBe(true);
      expect(logins).toHaveLength(1);
    } else {
      await expect(reopened.locator('#login-identifier')).toBeVisible();
      expect(await reopened.evaluate(() => sessionStorage.getItem('qm_token'))).toBeNull();
    }
    await reopened.close();
  });
}

test('an installed PWA respects explicit temporary login on a shared device', async ({ context, page }) => {
  const { logins } = await setup(context, 'ios');
  await login(page, { defaultRemember: true, optOut: true });
  expect(logins).toEqual([false]);
  expect(await page.evaluate(() => localStorage.getItem('qm_token'))).toBeNull();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(reopened.locator('#login-identifier')).toBeVisible();
  expect(await reopened.evaluate(() => sessionStorage.getItem('qm_token'))).toBeNull();
});

test('explicit web remember-me still persists across closing the browser tab', async ({ context, page }) => {
  const { logins } = await setup(context, 'browser');
  await login(page, { defaultRemember: false, optIn: true });
  expect(logins).toEqual([true]);
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(reopened).not.toHaveURL(/\/login(?:\?|$)/);
});

test('expired installed-app credentials are removed rather than remembered indefinitely', async ({ context, page }) => {
  await setup(context, 'ios');
  await context.addInitScript(({ user, token }) => {
    localStorage.setItem('qm_token', JSON.stringify(token));
    localStorage.setItem('qm_user', JSON.stringify(user));
  }, { user, token: ['e30', Buffer.from(JSON.stringify({ id: user.id, role: user.role, exp: 1 })).toString('base64url'), 'fixture'].join('.') });
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#login-identifier')).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('qm_token'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('qm_user'))).toBeNull();
});

test('explicit logout removes the installed-app session before relaunch', async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(context, 'ios');
  await login(page, { defaultRemember: true });
  await page.getByRole('button', { name: 'Ouvrir le menu' }).first().click();
  const logout = page.getByRole('button', { name: 'Déconnexion', exact: true });
  await expect(logout).toBeVisible();
  await logout.click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('qm_token'))).toBeNull();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(reopened.locator('#login-identifier')).toBeVisible();
  expect(await reopened.evaluate(() => localStorage.getItem('qm_user'))).toBeNull();
});
