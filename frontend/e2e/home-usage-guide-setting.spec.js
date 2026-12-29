import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const countryId = 'c'.repeat(24);
const country = { id: countryId, _id: countryId, name: 'Congo', code: 'CG', isDefault: true, currency: { code: 'XAF', symbol: 'FCFA', decimals: 0 } };
const user = { _id: id, id, name: 'Test founder', role: 'founder', accountType: 'person' };
const KEY = 'show_home_usage_guide';

async function setup(context, { unavailable = false, publicSettingMissing = false } = {}) {
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  let visible = true;
  let failNext = false;
  const writes = [];
  await context.addInitScript(({ user, token }) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  }, { user, token });
  await context.route('https://**', route => route.abort());
  await context.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path.endsWith('/countries')) return route.fulfill({ json: { countries: [country], currentCountry: country } });
    if (path.endsWith('/countries/' + countryId)) return route.fulfill({ json: country });
    if (path.endsWith('/settings/public')) return route.fulfill({ json: { app: {}, runtime: publicSettingMissing ? {} : { [KEY]: visible }, defaultCurrency: country.currency, currencies: [country.currency] } });
    if (path.endsWith('/settings/runtime')) return route.fulfill({ json: { values: { [KEY]: visible } } });
    if (path.endsWith('/admin/config/runtime') && url.searchParams.get('category') === 'ui') {
      expect(url.searchParams.get('countryId')).toBe(countryId);
      if (unavailable) return route.fulfill({ status: 503, json: { message: 'Indisponible' } });
      return route.fulfill({ json: { countryId, items: [{ key: KEY, value: visible, defaultValue: true, category: 'ui', isPublic: true, valueType: 'boolean' }] } });
    }
    if (path.endsWith('/admin/config/runtime/' + KEY)) {
      expect(req.method()).toBe('PATCH');
      const body = req.postDataJSON();
      expect(body.countryId).toBe(countryId);
      expect(typeof body.value).toBe('boolean');
      writes.push(body.value);
      if (failNext) {
        failNext = false;
        return route.fulfill({ status: 500, json: { message: 'Échec de sauvegarde' } });
      }
      visible = body.value;
      return route.fulfill({ json: { item: { key: KEY, value: visible }, countryId } });
    }
    if (path.endsWith('/admin/content-reports') || path.endsWith('/admin/networks') || path.endsWith('/admin/prohibited-words')) return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  return { writes, failOnce() { failNext = true; } };
}

for (const width of [390, 1366]) {
  test(`admin hides and restores only the home entry at ${width}px`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = await setup(context);
    const home = await context.newPage();
    await home.setViewportSize({width,height:844});
    await home.goto('/', {waitUntil:'domcontentloaded'});
    await expect(home.getByTestId('home-usage-guide')).toBeVisible({timeout:20000});
    await page.goto('/admin/settings#banniere-hero', {waitUntil:'domcontentloaded'});
    const control = page.getByTestId('admin-home-guide-switch');
    await expect(control).toBeVisible({timeout:20000});
    await expect(control).toHaveAttribute('aria-checked','true');
    await control.click();
    await expect(control).toHaveAttribute('aria-checked','false');
    await expect(page.getByText('Masqué de l’accueil',{exact:true})).toBeVisible();
    await expect(home.getByTestId('home-usage-guide')).toHaveCount(0,{timeout:15000});
    await expect(home.locator('footer a[href="/guide"]')).toHaveCount(0);
    await home.goto('/guide',{waitUntil:'domcontentloaded'});
    await expect(home.getByRole('heading',{name:'Comment ça marche ?',exact:true})).toBeVisible();
    await expect(home.getByTestId('guide-play-02-commander')).toBeVisible();
    await expect(home.locator('footer a[href="/guide"]').first()).toBeAttached();
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(control).toHaveAttribute('aria-checked','false');
    await home.goto('/',{waitUntil:'domcontentloaded'});
    await expect(home.getByTestId('home-usage-guide')).toHaveCount(0);
    await control.click();
    await expect(control).toHaveAttribute('aria-checked','true');
    await expect(home.getByTestId('home-usage-guide')).toBeVisible({timeout:15000});
    expect(fixture.writes).toEqual([false,true]);
    await home.close();
  });
}

test('failed save keeps the previously confirmed state', async ({context,page}) => {
  const fixture = await setup(context);
  await page.goto('/admin/settings#banniere-hero',{waitUntil:'domcontentloaded'});
  const control = page.getByTestId('admin-home-guide-switch');
  await expect(control).toBeEnabled({timeout:20000});
  fixture.failOnce();
  await control.click();
  await expect(control).toHaveAttribute('aria-checked','true');
  await expect(page.getByText('Échec de sauvegarde',{exact:true})).toBeVisible();
  await expect(control).toBeEnabled();
  expect(fixture.writes).toEqual([false]);
});

test('unavailable settings cannot display or save an invented value', async ({context,page}) => {
  const fixture = await setup(context,{unavailable:true});
  await page.goto('/admin/settings#banniere-hero',{waitUntil:'domcontentloaded'});
  const control = page.getByTestId('admin-home-guide-switch');
  await expect(page.getByText('Réglage indisponible',{exact:true})).toBeVisible({timeout:20000});
  await expect(control).toBeDisabled();
  expect(fixture.writes).toEqual([]);
});

test('an unconfirmed home setting does not flash a guide link', async ({context,page}) => {
  await setup(context,{publicSettingMissing:true});
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('navigation',{name:'Catégories'}).or(page.getByRole('navigation',{name:'Catégories de produits'})).first()).toBeVisible({timeout:20000});
  await expect(page.getByTestId('home-usage-guide')).toHaveCount(0);
  await expect(page.locator('footer a[href="/guide"]')).toHaveCount(0);
  await page.goto('/guide',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Comment ça marche ?',exact:true})).toBeVisible();
});
