import { test, expect } from '@playwright/test';

const country = { id: 'cg', name: 'Congo', code: 'CG', isDefault: true, currency: { code: 'XAF', symbol: 'FCFA', decimals: 0 } };
const features = {
  show_home_usage_guide: true,
  product_videos: true,
  enable_installments: true,
  enable_pay_for_other: true,
  enable_buy_for_me: true,
  enable_parcel_delivery: true,
  enable_selling: true,
};

async function setup(page, disabled = false, guestSmsEnabled = false) {
  const flags = disabled ? Object.fromEntries(Object.keys(features).map(key => [key, false])) : features;
  const mutations = [];
  await page.addInitScript(() => {
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) mutations.push(path);
    if (path.endsWith('/settings/public')) return route.fulfill({json:{
      app: {}, runtime: { ...flags, guest_checkout_sms_enabled: guestSmsEnabled }, featureFlags: flags, defaultLanguage:'fr',
      defaultCurrency:country.currency, currencies:[country.currency]
    }});
    if (path.endsWith('/countries')) return route.fulfill({json:{countries:[country],currentCountry:country}});
    if (path.endsWith('/countries/cg')) return route.fulfill({json:country});
    if (path.endsWith('/buy-for-me/capabilities') || path.endsWith('/parcels/capabilities')) return route.fulfill({json:{enabled:!disabled}});
    return route.fulfill({json:{}});
  });
  return mutations;
}

for (const width of [320, 390, 1366]) {
  test(`discover the public buyer guide from home at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:844});
    await setup(page);
    await page.goto('/', {waitUntil:'domcontentloaded'});
    const entry = page.getByTestId('home-usage-guide');
    await expect(entry).toBeVisible({timeout:20000});
    const box = await entry.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    // First screen: the guide is close to search/categories rather than in the footer.
    expect(box.y).toBeLessThan(844);
    await entry.click();
    await expect(page).toHaveURL(/\/guide$/);
    await expect(page.getByRole('heading', {name:'Comment ça marche ?', exact:true})).toBeVisible();
    const section = page.getByTestId('guide-section');
    await expect(section.getByRole('heading',{name:'Commander en 4 étapes'})).toBeVisible();
    await expect(section.getByRole('heading',{name:'Commander sans compte'})).toBeVisible();
    await expect(section.getByText(/saisissez le code reçu par e-mail/)).toBeVisible();
    await expect(section.getByRole('link',{name:'Suivre une commande invitée'})).toHaveAttribute('href','/guest/track');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    await page.getByTestId('guide-tab-recevoir').click();
    await expect(section.getByRole('heading',{name:'Retrait en boutique'})).toBeVisible();
    await expect(section.getByRole('heading',{name:'Livraison à domicile'})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    await page.getByTestId('guide-tab-payer').click();
    await expect(section.getByRole('heading',{name:'Paiement en tranches'})).toBeVisible();
    await expect(section.getByRole('heading',{name:'Paiement par un proche'})).toBeVisible();
    await expect(section.getByRole('link',{name:'Explorer les offres en tranches'})).toHaveAttribute('href','/products?installmentOnly=true');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    await page.getByTestId('guide-tab-decouvrir').click();
    await expect(section.getByRole('heading',{name:'HDMarket Videos'})).toBeVisible();
    await expect(section.getByRole('link',{name:'Regarder les vidéos'})).toHaveAttribute('href','/videos');
    await expect(section.getByRole('heading',{name:'Acheter pour moi'})).toBeVisible();
    await expect(section.getByRole('link',{name:'Installer sur mon téléphone'})).toHaveAttribute('href','/installer-application');
    await page.getByTestId('guide-tab-vendre').click();
    await expect(section.getByRole('heading',{name:'Publier votre première annonce'})).toBeVisible();
    await expect(section.getByRole('link',{name:'Publier une annonce'})).toHaveAttribute('href','/seller/products?create=1');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  });
}

test('deep link and back navigation preserve the selected chapter with no new page load', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page);
  await page.goto('/guide?section=recevoir',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Retrait ou livraison ?'})).toBeVisible();
  await page.evaluate(()=>{window.__guideNavigationProbe=123});
  await page.getByTestId('guide-tab-payer').click();
  await expect(page).toHaveURL(/section=payer/);
  await expect(page.getByTestId('guide-tab-payer')).toHaveAttribute('aria-current','page');
  await page.goBack();
  await expect(page.getByRole('heading',{name:'Retrait ou livraison ?'})).toBeVisible();
  expect(await page.evaluate(()=>window.__guideNavigationProbe)).toBe(123);
  await page.getByText('Dois-je créer un compte pour acheter ?', {exact:true}).click();
  await expect(page.getByText('Non. Le parcours sans compte vérifie votre contact par e-mail',{exact:false})).toBeVisible();
});

test('country/admin-disabled optional services are not promoted, invalid chapter falls back', async ({page}) => {
  await setup(page, true);
  await page.goto('/guide?section=payer',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Paiement Mobile Money'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Paiement en tranches',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Paiement par un proche',exact:true})).toHaveCount(0);
  await page.getByTestId('guide-tab-decouvrir').click();
  await expect(page.getByRole('heading',{name:'HDMarket Videos',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Acheter pour moi',exact:true})).toHaveCount(0);
  await expect(page.getByTestId('guide-tab-vendre')).toHaveCount(0);
  await page.goto('/guide?section=bad');
  await expect(page.getByRole('heading',{name:'Commander en 4 étapes'})).toBeVisible();
});

test('tutorials are on-demand, one player only, and stop on chapter change', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const media = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.match(/^\/guides\/.*\.mp4$/)) media.push(request.url());
  });
  await setup(page);
  await page.goto('/guide?section=recevoir',{waitUntil:'domcontentloaded'});
  await expect(page.getByTestId('guide-play-04-retrait')).toBeVisible();
  await expect(page.getByTestId('guide-play-05-livraison')).toBeVisible();
  await page.waitForTimeout(400);
  expect(media).toEqual([]);
  await expect(page.locator('video')).toHaveCount(0);
  await page.getByTestId('guide-play-04-retrait').click();
  const player = page.locator('video');
  await expect(player).toHaveCount(1);
  await expect(player).toHaveAttribute('src','/guides/04-retrait.mp4');
  await expect.poll(()=>media.some(url=>url.endsWith('/guide'+'s/04-retrait.mp4'))).toBe(true);
  await page.getByTestId('guide-play-05-livraison').click();
  await expect(player).toHaveCount(1);
  await expect(player).toHaveAttribute('src','/guides/05-livraison.mp4');
  await page.getByTestId('guide-tab-acheter').click();
  await expect(player).toHaveCount(0);
  await expect(page.getByTestId('guide-play-02-commander')).toBeVisible();
  await page.getByTestId('guide-tab-recevoir').click();
  await expect(player).toHaveCount(0);
});

test('guest guide reflects the current optional SMS setting', async ({page}) => {
  await setup(page, false, true);
  await page.goto('/guide',{waitUntil:'domcontentloaded'});
  await expect(page.getByTestId('guide-section').getByText(/vérification par e-mail ou, si vous le préférez, par SMS/)).toBeVisible();
});
