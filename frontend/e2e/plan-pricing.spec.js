import { test, expect } from '@playwright/test';

const country = { id: 'cg', name: 'Congo', code: 'CG', isDefault: true, currency: { code: 'XAF', symbol: 'FCFA', decimals: 0 } };
const initial = { country, currency: country.currency, fees: { commissionRate: 0, shopConversionAmount: 42000 } };
const rows = [
  { type: 'PRODUCT_BOOST', city: null, priceType: 'per_day', effectiveUnitPrice: 3000 },
  { type: 'PRODUCT_BOOST', city: 'Brazzaville', priceType: 'per_day', effectiveUnitPrice: 1800 },
  { type: 'PRODUCT_BOOST', city: 'Pointe-Noire', priceType: 'per_week', effectiveUnitPrice: 7000 },
  { type: 'SHOP_BOOST', city: null, priceType: 'fixed', effectiveUnitPrice: 12000 }
];

async function setup(page) {
  let fees = initial;
  let boosts = rows;
  let fail = false;
  const requests = [];
  await page.addInitScript(() => {
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/settings/plan-pricing') || path.endsWith('/boosts/pricing')) {
      requests.push({path, headers: route.request().headers()});
      if (fail) return route.fulfill({ status: 503, json: { message: 'Indisponible' } });
      return route.fulfill({ json: path.endsWith('/plan-pricing') ? fees : { items: boosts } });
    }
    if (path.endsWith('/countries')) return route.fulfill({ json: { countries: [country], currentCountry: country } });
    if (path.endsWith('/countries/cg')) return route.fulfill({json:country});
    if (path.endsWith('/settings/public')) return route.fulfill({json:{app:{commissionRate:3,shopConversionAmount:50000,installmentMinPercent:25,installmentMaxDuration:90},defaultCurrency:country.currency,currencies:[country.currency]}});
    return route.fulfill({ json: {} });
  });
  await page.goto('/plans', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Plans & tarifs', exact: true })).toBeVisible({ timeout: 20000 });
  return { requests, update(nextFees, nextBoosts) { fees=nextFees; boosts=nextBoosts; }, fail() { fail=true; } };
}

for (const width of [320,390,1366]) {
  test(`live fees, distinct billing units and accessible adaptive layout at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:844});
    const { requests } = await setup(page);
    await expect(page.getByTestId('listing-plan')).toContainText('0 %');
    await expect(page.getByTestId('shop-plan')).toContainText('42 000 FCFA');
    await expect(page.getByTestId('installments-plan')).toContainText('Selon le produit');
    const product = page.getByTestId('boost-PRODUCT_BOOST');
    await expect(product).toContainText('1 800 FCFA');
    await expect(product).toContainText('/ jour');
    await expect(product).toContainText('7 000 FCFA');
    await expect(product).toContainText('/ semaine');
    await product.getByText('Détail des tarifs').click();
    await expect(product.getByText('Brazzaville', {exact:true})).toBeVisible();
    await expect(page.getByTestId('boost-HOMEPAGE_FEATURED')).toContainText('Aucun tarif actif');
    await expect(page.getByTestId('boost-HOMEPAGE_FEATURED').getByRole('link')).toHaveCount(0);
    expect(requests.every(r=>r.headers['x-skip-cache']==='1')).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  });
}

test('changed server fees appear without page reload after admin settings event and manual refresh', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const fixture = await setup(page);
  await expect(page.getByTestId('shop-plan')).toContainText('42 000 FCFA');
  fixture.update({ ...initial, fees:{commissionRate:1.25,shopConversionAmount:73000} }, [{ type:'PRODUCT_BOOST',priceType:'per_week',effectiveUnitPrice:5300 }]);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('hdmarket:settings-refresh')));
  await expect(page.getByTestId('listing-plan')).toContainText('1,25 %');
  await expect(page.getByTestId('shop-plan')).toContainText('73 000 FCFA');
  await expect(page.getByTestId('boost-PRODUCT_BOOST')).toContainText('5 300 FCFA');
  fixture.update({ ...initial, fees:{commissionRate:2,shopConversionAmount:81000} }, []);
  await page.getByRole('button',{name:'Actualiser',exact:true}).click();
  await expect(page.getByTestId('shop-plan')).toContainText('81 000 FCFA');
  await expect(page.getByTestId('boost-PRODUCT_BOOST')).toContainText('Aucun tarif actif');
});

test('failed refresh hides expired quotes instead of showing frontend defaults', async ({page}) => {
  const fixture=await setup(page);
  await expect(page.getByTestId('shop-plan')).toContainText('42 000 FCFA');
  fixture.fail();
  await page.getByRole('button',{name:'Actualiser',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Aucun montant non confirmé'})).toBeVisible();
  await expect(page.getByTestId('shop-plan')).toContainText('Tarif indisponible');
  await expect(page.getByTestId('listing-plan')).not.toContainText('3 %');
  await expect(page.getByTestId('shop-plan')).not.toContainText('50 000');
  await expect(page.getByTestId('boost-PRODUCT_BOOST')).toContainText('Tarif indisponible');
});
