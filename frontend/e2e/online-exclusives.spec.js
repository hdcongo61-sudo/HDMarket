import { test, expect } from '@playwright/test';
const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="beige"/></svg>');
const shop = { _id: 'a'.repeat(24), name: 'Maison Test', shopName: 'Maison Test', shopVerified: true, accountType: 'shop' };
const exclusive = {_id:'1'.repeat(24),slug:'offre-test',title:'Pack exclusif de test',price:18000,priceBeforeDiscount:20000,discount:10,onlineExclusive:true,images:[image],user:shop,status:'approved'};
const ordinary = {...exclusive,_id:'2'.repeat(24),slug:'catalogue-test',title:'Produit ordinaire de test',onlineExclusive:false,discount:0,priceBeforeDiscount:null};
test.setTimeout(90000);
const country = {id:'c'.repeat(24),code:'CG',name:'Congo',isDefault:true,currency:{code:'XAF'}};

for (const width of [390,1366]) {
 test(`exclusive shelf and catalog preserve the filtered price and label at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:844});
  await page.route('https://**', r=>r.abort());
  const filtered=[];
  await page.route('**/api/**',route=>{
    const u=new URL(route.request().url());
    if(u.pathname.includes('countries')) return route.fulfill({json:{countries:[country],currentCountry:country,country}});
    if(u.pathname.endsWith('/products/public')){
      const only=u.searchParams.get('onlineExclusive')==='true';filtered.push(only);
      const items=only?[exclusive]:[ordinary,exclusive];
      return route.fulfill({json:{items,pagination:{page:1,pages:1,total:items.length}}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
  const shelf=page.getByRole('region',{name:'Exclusivités HDMarket'});
  await expect(shelf).toBeVisible({timeout:25000});
  // The country sheet is rendered after the initial route, not at DOMContentLoaded.
  const continueButton=page.getByRole('button',{name:'Continuer avec Congo'});
  await expect(continueButton).toBeVisible({timeout:15000});
  await continueButton.click();
  const reject=page.getByRole('button',{name:'Tout refuser'});
  if(await reject.isVisible()) await reject.click();
  await expect(shelf).toBeVisible();
  await expect(shelf).toContainText('Pack exclusif de test');
  await expect(shelf).toContainText('Prix affiché, sans code promo.');
  await expect(shelf).toContainText(/18\s*000/);
  await expect(shelf).toContainText(/2\s*000/);
  await expect(shelf).not.toContainText('Produit ordinaire de test');
  await shelf.getByRole('link',{name:'Voir tout'}).click();
  await expect(page).toHaveURL(/onlineExclusive=true/);
  await expect(page.getByRole('heading',{name:'Exclusivités HDMarket'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Exclusivités',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByText('Pack exclusif de test',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('Produit ordinaire de test',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Exclusivités',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Tous les produits'})).toBeVisible();
  await expect(page.getByText('Produit ordinaire de test',{exact:true}).first()).toBeVisible();
  expect(filtered).toContain(true);expect(filtered).toContain(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 });
}
