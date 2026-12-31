import { test, expect } from '@playwright/test';

const country = { id: 'cg', name: 'Congo', code: 'CG', isDefault: true, currency: { code: 'XAF', symbol: 'FCFA', decimals: 0 } };
const features = { product_videos: true, enable_selling: true, enable_shop_conversion: true, enable_installments: true, enable_pay_for_other: true, enable_boost: true, allow_guest_checkout: true, enable_buy_for_me: true, enable_parcel_delivery: true };
async function setup(page, disabled = false) {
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
    if (path.endsWith('/settings/public')) return route.fulfill({json:{app:{},runtime:flags,featureFlags:flags,defaultLanguage:'fr',defaultCurrency:country.currency,currencies:[country.currency]}});
    if (path.endsWith('/countries')) return route.fulfill({json:{countries:[country], currentCountry:country}});
    if (path.endsWith('/countries/cg')) return route.fulfill({json:country});
    if (path.endsWith('/buy-for-me/capabilities') || path.endsWith('/parcels/capabilities')) return route.fulfill({json:{enabled:!disabled}});
    return route.fulfill({json:{}});
  });
  return mutations;
}

for (const width of [320, 390, 1366]) {
  test(`current buyer and seller benefits at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:844});
    const mutations = await setup(page);
    await page.goto('/avantages', {waitUntil:'domcontentloaded'});
    const section = page.getByRole('heading',{name:'Pourquoi choisir HDMarket ?',exact:true});
    await expect(section).toBeVisible();
    await expect(page.getByRole('heading',{name:'Programmer une annonce',exact:true})).toBeVisible();
    const anchor = page.getByRole('link',{name:/Programmez vos annonces/});
    await expect(anchor).toHaveAttribute('href','#programmation-annonces');
    await anchor.click();
    const scheduled = page.locator('#programmation-annonces');
    await expect(scheduled).toContainText('90 jours');
    await expect(scheduled).toContainText('aucun second paiement si le prix reste inchangé');
    await expect(scheduled).toContainText('l’annonce reste invisible');
    await expect(scheduled.getByRole('link',{name:'Programmer ma prochaine annonce'})).toHaveAttribute('href','/seller/products?create=1');
    await expect(page.getByRole('link',{name:'Découvrir le QR boutique'})).toHaveAttribute('href','/seller');
    await expect(page.getByRole('link',{name:'Ouvrir la grille vidéo'})).toHaveAttribute('href','/videos?view=grid');
    await expect(page.getByRole('heading',{name:'Commander sans compte'})).toBeVisible();
    await expect(page.getByRole('link',{name:'Voir les offres exclusives'})).toHaveAttribute('href','/products?onlineExclusive=true');
    await expect(page.getByRole('link',{name:'Installer l’application',exact:true})).toHaveAttribute('href','/installer-application');
    await expect(page.getByRole('heading',{name:'Inscription en un instant'})).toBeVisible();
    await expect(page.getByText(/confirmez votre adresse e-mail avec le code reçu/)).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    expect(mutations).toEqual([]);
  });
}

test('optional feature flags hide unavailable offers without hiding app installation', async ({page}) => {
  await setup(page,true);
  await page.goto('/benefits',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Pourquoi choisir HDMarket ?'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Programmer une annonce',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Commander sans compte',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Paiement par tranches',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Faire payer par un proche',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Toutes les vidéos en grille',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Acheter pour moi',exact:true})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Installer l’application',exact:true})).toBeVisible();
});

test('seller guide explains publishing and advance payment and links to listing form', async ({page}) => {
  await setup(page);
  await page.goto('/guide?section=vendre',{waitUntil:'domcontentloaded'});
  const card = page.getByRole('heading',{name:'Programmer une annonce',exact:true}).locator('..').locator('..').locator('..');
  await expect(card).toContainText('90 jours');
  await expect(card).toContainText('ne sont pas demandés une seconde fois');
  await expect(card.getByRole('link',{name:'Préparer une annonce programmée'})).toHaveAttribute('href','/seller/products?create=1');
  await page.getByTestId('guide-tab-decouvrir').click();
  await expect(page.getByRole('link',{name:'Toutes les vidéos en grille'})).toHaveAttribute('href','/videos?view=grid');
});
