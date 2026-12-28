import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const user = { _id: id, id, name: 'Test founder', role: 'founder', accountType: 'person' };

async function setup(page) {
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  }, { user, token });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/settings/runtime')) return route.fulfill({ json: { values: {} } });
    if (path.endsWith('/admin/content-reports') || path.endsWith('/admin/networks') || path.endsWith('/admin/prohibited-words')) return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  await page.goto('/admin/settings', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Paramètres de l’application' })).toBeVisible({ timeout: 20000 });
  // The dev stylesheet may arrive after the lazy route in WebKit.
  await expect(page.locator('#admin-settings-sections')).toHaveCSS('overflow-x', 'auto', { timeout: 20000 });
  const nav = page.getByRole('navigation', { name: 'Sections des paramètres' });
  await expect(nav).toHaveCSS('display', 'flex', { timeout: 20000 });
  await expect(nav.getByRole('button', { name: 'Sections suivantes' })).toHaveCSS('width', '44px', { timeout: 20000 });
}

async function swipe(page, start, end) {
  const client = await page.context().newCDPSession(page);
  try {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    for (let i = 1; i <= 10; i += 1) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + (end.x - start.x) * i / 10, y: start.y + (end.y - start.y) * i / 10 }] });
      await page.waitForTimeout(15);
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await client.detach(); }
}

test.describe('mobile admin scroll', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('horizontal touch scroll and vertical page scroll', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP touch gesture injection needs Chromium');
    await setup(page);
    const row = page.locator('#admin-settings-sections');
    const r = await row.boundingBox();
    await swipe(page, {x:r.x+r.width-15,y:r.y+r.height/2}, {x:r.x+15,y:r.y+r.height/2});
    await expect.poll(()=>row.evaluate(el=>el.scrollLeft)).toBeGreaterThan(50);
    await swipe(page, {x:r.x+r.width/2,y:r.y+r.height/2},{x:r.x+r.width/2,y:r.y+r.height/2-250});
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(100);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  });
  test('tap identity section to navigate', async ({ page }) => {
    await setup(page);
    const nav = page.getByRole('navigation', { name: 'Sections des paramètres' });
    await nav.getByRole('button', { name: 'Sections suivantes' }).tap();
    await expect.poll(() => page.locator('#admin-settings-sections').evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    const link = nav.getByRole('link', { name: 'Identité', exact: true });
    await link.scrollIntoViewIfNeeded();
    await link.tap();
    await expect(page).toHaveURL(/#identite$/);
    await expect.poll(()=>page.locator('#identite').evaluate(el=>el.getBoundingClientRect().top)).toBeLessThan(120);
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(400);
  });
});

for (const width of [320, 390, 1280]) {
  test(`section controls reach every anchor without requiring swipe at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page);
    const nav = page.getByRole('navigation', { name: 'Sections des paramètres' });
    const row = page.locator('#admin-settings-sections');
    const previous = nav.getByRole('button', { name: 'Sections précédentes' });
    const next = nav.getByRole('button', { name: 'Sections suivantes' });
    await expect(previous).toBeDisabled();
    await expect(next).toBeEnabled();
    await expect(nav.getByRole('link')).toHaveCount(11);
    for (let i = 0; i < 10 && await next.isEnabled(); i += 1) {
      const before = await row.evaluate(el => el.scrollLeft);
      await next.click();
      await expect.poll(() => row.evaluate(el => el.scrollLeft)).toBeGreaterThan(before);
    }
    await expect(next).toBeDisabled();
    await expect(previous).toBeEnabled();
    const end = await row.evaluate(el => el.scrollLeft);
    await previous.click();
    await expect.poll(() => row.evaluate(el => el.scrollLeft)).toBeLessThan(end);
    await next.click();
    await expect(next).toBeDisabled();
    const last = nav.getByRole('link', { name: 'Signalements', exact: true });
    await expect(last).toBeInViewport();
    await last.click();
    await expect(page).toHaveURL(/#signalements$/);
    await expect(page.locator('#signalements')).toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/settings$/);
    await expect(nav).toBeInViewport();
  });
}
