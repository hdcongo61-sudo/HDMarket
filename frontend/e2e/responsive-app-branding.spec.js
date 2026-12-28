import { test, expect } from '@playwright/test';

const branding = {
  appLogoDesktop: '/test-brand/desktop.svg',
  appLogoMobile: '/test-brand/mobile.svg',
  appIcon: '/test-brand/icon.svg',
  appFavicon: '/test-brand/favicon.svg'
};

async function setup(page, payload = branding) {
  await page.route('https://**', route => route.abort());
  await page.route('**/test-brand/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/missing.svg')) return route.fulfill({ status: 404, body: 'Missing' });
    const [width, height] = path.includes('desktop') ? [480, 160] : [140, 155];
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#e85d00"/></svg>`
    });
  });
  await page.route('**/api/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/settings/app-logo') ? payload : {}
  }));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const logo = page.locator('.hd-main-nav a[href="/"]').first();
  await expect(logo).toBeVisible({ timeout: 20000 });
  return logo;
}

async function expectLogo(logo, path) {
  const visible = logo.locator('img:visible');
  await expect(visible).toHaveCount(1);
  await expect(visible).toHaveAttribute('src', path);
  await expect.poll(() => visible.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
}

for (const width of [320, 390, 767, 768, 1280]) {
  test(`correct configured brand at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const logo = await setup(page);
    await expectLogo(logo, width < 768 ? branding.appLogoMobile : branding.appLogoDesktop);
    await expect.poll(async () => (await logo.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  });
}

test('orientation or viewport resize selects other logo without reloading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const logo = await setup(page);
  await expectLogo(logo, branding.appLogoMobile);
  await page.setViewportSize({ width: 1280, height: 844 });
  await expectLogo(logo, branding.appLogoDesktop);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectLogo(logo, branding.appLogoMobile);
});

test('app icon and favicon stay independent of header logos after setting updates', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const logo = await setup(page);
  const apple = page.locator('link[rel="apple-touch-icon"]');
  const favicon = page.locator('link[rel="icon"]');
  await expect(apple).toHaveAttribute('href', branding.appIcon);
  await expect(favicon).toHaveAttribute('href', branding.appFavicon);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('hdmarket:app-logo-updated', {
    detail: { appLogoDesktop: '/test-brand/new-desktop.svg', appLogoMobile: '/test-brand/new-mobile.svg' }
  })));
  await expectLogo(logo, '/test-brand/new-mobile.svg');
  await expect(apple).toHaveAttribute('href', branding.appIcon);
  await expect(favicon).toHaveAttribute('href', branding.appFavicon);
  await page.setViewportSize({ width: 1280, height: 844 });
  await expectLogo(logo, '/test-brand/new-desktop.svg');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('hdmarket:app-logo-updated', {
    detail: { appIcon: '/test-brand/new-icon.svg', appFavicon: '/test-brand/new-favicon.svg' }
  })));
  await expect(apple).toHaveAttribute('href', '/test-brand/new-icon.svg');
  await expect(favicon).toHaveAttribute('href', '/test-brand/new-favicon.svg');
  await expectLogo(logo, '/test-brand/new-desktop.svg');
});

test('missing mobile image uses brand text, never the horizontal desktop image', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const logo = await setup(page, { ...branding, appLogoMobile: '' });
  await expect(logo.getByText('HDMarket', { exact: true })).toBeVisible();
  await expect(logo.locator('img:visible')).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 844 });
  await expectLogo(logo, branding.appLogoDesktop);
});

test('broken mobile image falls back to readable brand text and a new upload recovers it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const logo = await setup(page, { ...branding, appLogoMobile: '/test-brand/missing.svg' });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('hdmarket:app-logo-store') || '{}').payload?.appLogoMobile)).toBe('/test-brand/missing.svg');
  await expect(logo.getByText('HDMarket', { exact: true })).toBeVisible();
  await expect(logo.locator('img:visible')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('hdmarket:app-logo-updated', {
    detail: { appLogoMobile: '/test-brand/mobile.svg' }
  })));
  await expectLogo(logo, branding.appLogoMobile);
});
