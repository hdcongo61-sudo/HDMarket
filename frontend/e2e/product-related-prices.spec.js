import { test, expect } from '@playwright/test';

const country = { id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const img = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="orange"/></svg>');
const source = { _id:'a'.repeat(24), slug:'source-coiffeuse', title:'Coiffeuse de test', status:'approved', description:'Description', price:140400, stock:1, images:[img],
  category:'meubles', user:{_id:'b'.repeat(24), accountType:'shop', name:'Boutique test', slug:'shop-test'} };
const related = [
  { _id:'d'.repeat(24), slug:'table-variante', title:'Table basse avec variantes', status:'approved', price:35000, images:[img], recommendationMatch:'subcategory',
    recommendationCategory:'maison-coiffeuses', attributes:[{name:'Taille',options:['Épuisé','Petite','Grande'],type:'select',
      optionImages:{'épuisé':0,petite:1,grande:2},optionPrices:{'épuisé':10000,petite:25000,grande:35000},optionOutOfStock:{'épuisé':true}}] },
  { _id:'e'.repeat(24), slug:'coiffeuse-promo', title:'Coiffeuse promotion', status:'approved', price:80000,images:[img],
    recommendationMatch:'subcategory', onlineExclusive:true, attributes:[{name:'Modèle',options:['Standard','XL'],type:'select',
      optionImages:{standard:0,xl:1},optionPrices:{standard:50000,xl:70000},optionDiscounts:{standard:20}}] },
  { _id:'f'.repeat(24),slug:'miroir-exclusive',title:'Miroir exclusif sans réduction',status:'approved',price:35000,images:[img],onlineExclusive:true,recommendationMatch:'subcategory' }
];
const initialize = async (page, items, onFallback = ()=>{}) => {
  await page.addInitScript(() => {
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  });
  await page.route('https://**',route=>route.abort());
  await page.route('**/api/**',route=>{
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/countries')) return route.fulfill({json:{countries:[country],currentCountry:country,...country}});
    if (path.endsWith('/products/public/source-coiffeuse')) return route.fulfill({json:source});
    if (path.endsWith('/related')) return route.fulfill({json:items});
    if (path.endsWith('/products/public')) onFallback();
    return route.fulfill({json:{}});
  });
  await page.goto('/product/source-coiffeuse');
};
for (const width of [320,390,1366]) {
  test(`related product prices use purchasable variant summary at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:844});
    await initialize(page,related);
    const price = slug => page.locator(`a[href="/product/${slug}"] [data-catalog-price]`).filter({visible:true}).first();
    const table = price('table-variante');
    const promo = price('coiffeuse-promo');
    const exclusive = price('miroir-exclusive');
    await expect(table).toBeVisible({timeout:20000});
    await expect(table).toHaveText(/À partir de\s*25[\s\u202f\xa0.,]*000\s*(FCFA|XAF)/);
    await expect(table).not.toContainText(/10[\s\u202f\xa0.,]*000/);
    await expect(promo).toContainText(/40[\s\u202f\xa0.,]*000/);
    await expect(promo).toContainText(/50[\s\u202f\xa0.,]*000/);
    await expect(promo.locator('.line-through')).toHaveCount(1);
    await expect(exclusive).not.toContainText('À partir de');
    await expect(exclusive.locator('.line-through')).toHaveCount(0);
    await expect(page.locator('a[href="/products?category=maison-coiffeuses"]').filter({visible:true}).first()).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  });
}

test('an empty server recommendation result is not replaced by generic catalog items',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let fallback = 0;
  const completed = page.waitForResponse(response=>response.url().endsWith('/related?limit=4') || response.url().endsWith('/related?limit=2'));
  await initialize(page,[],()=>fallback++);
  await completed;
  await expect(page.getByText('Recommandé pour vous',{exact:true})).toHaveCount(0);
  expect(fallback).toBe(0);
});
