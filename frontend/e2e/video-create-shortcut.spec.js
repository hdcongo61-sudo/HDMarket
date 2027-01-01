import { test, expect } from '@playwright/test';

const sellerId = 'a'.repeat(24);
const productId = 'b'.repeat(24);
const country = { _id: 'c'.repeat(24), id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const product = { _id: productId, title: 'Table de démonstration', price: 25000, status: 'approved', images: [], user: sellerId };
async function setup(page, { accountType = 'shop', enabled = true } = {}) {
  const requests = [];
  const user = { _id: sellerId, id: sellerId, name: 'Vendeur Démo', role: 'user', accountType, shopName: 'Boutique Démo' };
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token, accountType, country }) => {
    localStorage.setItem('hd_selected_country_id', country.id);
    localStorage.setItem('hd_selected_country_code', country.code);
    localStorage.setItem('hd_country_confirmed', 'true');
    if (accountType) {
      localStorage.setItem('qm_user', JSON.stringify(user));
      localStorage.setItem('qm_token', token);
    }
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  }, { user, token, accountType, country });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.route('**/api/**', route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    requests.push({ path, method: req.method() });
    if (path.endsWith('/countries')) return route.fulfill({json:{countries:[country],currentCountry:country}});
    if (path.endsWith('/countries/' + country.id)) return route.fulfill({json:country});
    if (path.endsWith('/settings/public')) return route.fulfill({json:{featureFlags:{product_videos:enabled}}});
    if (path.endsWith('/product-videos/capabilities')) return route.fulfill({json:{autoplay:false,defaultMuted:true}});
    if (path.endsWith('/product-videos/feed')) return route.fulfill({json:{items:[],nextCursor:null,hasMore:false}});
    if (path.endsWith('/product-videos/seller/mine')) return route.fulfill({json:{items:[]}});
    if (path.endsWith('/product-videos/seller/analytics')) return route.fulfill({json:{videos:0}});
    if (path.endsWith('/products')) return route.fulfill({json:[product]});
    return route.fulfill({json:{}});
  });
  return requests;
}

for (const [width, grid] of [[320, false], [390, true], [1280, false]]) {
  test(`shop shortcut opens upload form directly and returns to prior view at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const requests = await setup(page);
    const source = '/videos' + (grid ? '?view=grid' : '');
    await page.goto(source);
    const create = page.getByRole('link', {name:'Publier une vidéo',exact:true});
    await expect(create).toBeVisible();
    const size = await create.boundingBox();
    expect(size.width).toBeGreaterThanOrEqual(44);
    expect(size.height).toBeGreaterThanOrEqual(44);
    const search = page.getByRole('textbox',{name:'Rechercher dans les vidéos'});
    await expect(search).toBeVisible();
    await search.fill('table');
    await expect(page.getByRole('button',{name:'Rechercher',exact:true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await create.click();
    await expect(page).toHaveURL(/\/seller\/videos\?create=1$/);
    const form = page.getByRole('form',{name:'Nouvelle vidéo'});
    await expect(form).toBeVisible();
    await expect(page.getByRole('heading',{name:'Nouvelle vidéo'})).toBeVisible();
    await expect(page.getByRole('heading',{name:'Performance des vidéos'})).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'Bibliothèque'})).toHaveCount(0);
    await expect(form.getByLabel('Produit',{exact:true})).toContainText('Table de démonstration');
    await expect(form.getByRole('button',{name:'Envoyer',exact:true})).toBeDisabled();
    await form.getByLabel('Produit',{exact:true}).selectOption(productId);
    await expect(form.locator('input[type=file]')).toHaveAttribute('accept',/video\/mp4/);
    expect(requests.some(r=>r.path.endsWith('/product-videos/seller/analytics'))).toBe(false);
    expect(requests.some(r=>r.path.includes('/product-videos') && r.method !== 'GET')).toBe(false);
    await form.getByLabel('Légende et hashtags').fill('Une légende');
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('button',{name:'Retour aux vidéos'}).click();
    await expect(form.getByLabel('Légende et hashtags')).toHaveValue('Une légende');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button',{name:'Retour aux vidéos'}).click();
    await expect(page).toHaveURL(new RegExp('/videos' + (grid?'\\?view=grid':'') + '$'));
    await expect(create).toBeVisible();
  });
}

for (const accountType of [null, 'individual']) {
  test(`no publication shortcut for ${accountType || 'guest'}`, async ({page}) => {
    await setup(page,{accountType});
    await page.goto('/videos?view=grid');
    await expect(page.getByRole('button',{name:'Afficher le flux vidéo'})).toBeVisible();
    await expect(page.getByRole('link',{name:'Publier une vidéo'})).toHaveCount(0);
    await page.goto('/seller/videos?create=1');
    if (accountType) await expect(page.getByRole('heading',{name:'Réservé aux boutiques'})).toBeVisible();
    else await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('form',{name:'Nouvelle vidéo'})).toHaveCount(0);
  });
}

test('disabled video feature cannot be opened through the create URL', async ({page}) => {
  await setup(page,{enabled:false});
  await page.goto('/seller/videos?create=1');
  await expect(page).toHaveURL(/\/seller\/products/);
  await expect(page.getByRole('form',{name:'Nouvelle vidéo'})).toHaveCount(0);
});

test('direct creation deeplink waits for settings and can return to the library', async ({page}) => {
  const requests = await setup(page);
  // Deliberately keep the country-scoped flags slower than local preferences.
  await page.route('**/api/settings/public?**', async route => {
    await new Promise(resolve => setTimeout(resolve, 700));
    await route.fulfill({json:{featureFlags:{product_videos:true}}});
  });
  await page.goto('/seller/videos?create=1');
  await expect(page.getByRole('form',{name:'Nouvelle vidéo'})).toBeVisible();
  await expect(page).toHaveURL(/\/seller\/videos\?create=1$/);
  await page.getByRole('button',{name:'Mes vidéos',exact:true}).click();
  await expect(page).toHaveURL(/\/seller\/videos$/);
  await expect(page.getByRole('heading',{name:'Performance des vidéos'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Bibliothèque'})).toBeVisible();
  expect(requests.some(r=>r.path.endsWith('/product-videos/seller/analytics'))).toBe(true);
});
