import { test, expect } from '@playwright/test';
import { buildSearchRegex } from '../../backend/utils/searchText.js';

const country={id:'c'.repeat(24),code:'CG',name:'Congo',isDefault:true,currency:{code:'XAF',symbol:'FCFA'}};
const shop={_id:'a'.repeat(24),slug:'maison-test',shopName:'Maison Test',name:'Maison Test',accountType:'shop',shopVerified:true};
const products=[
  {_id:'1'.repeat(24),slug:'etagere-murale',title:'Étagère murale',description:'En bois',category:'Meubles',price:10000,status:'approved',user:shop,images:[]},
  {_id:'2'.repeat(24),slug:'etagere-blanche',title:'Etagere blanche',description:'Moderne',category:'Meubles',price:12000,status:'approved',user:shop,images:[]},
  {_id:'3'.repeat(24),slug:'etagere-description',title:'Bibliothèque enfant',description:'Avec étagère',category:'Meubles',price:25000,status:'approved',user:shop,images:[]},
  {_id:'4'.repeat(24),slug:'canape-test',title:'Canapé brun',description:'Salon',category:'Meubles',price:40000,status:'approved',user:shop,images:[]}
];
const match=(q, titleOnly=false)=>{
  const matcher=buildSearchRegex(q);
  return matcher?products.filter(p=>matcher.test(p.title)||(!titleOnly&&matcher.test(p.description))):products;
};
async function setup(page){
  await page.addInitScript(()=>{
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  });
  await page.route('https://**',r=>r.abort());
  await page.route('**/api/**',route=>{
    const u=new URL(route.request().url()),q=u.searchParams.get('q');
    if(u.pathname.includes('countries')) return route.fulfill({json:{countries:[country],currentCountry:country,country}});
    if(u.pathname.endsWith('/products/public')){
      const items=match(q);
      return route.fulfill({json:{items,pagination:{page:1,pages:1,total:items.length}}});
    }
    if(u.pathname.endsWith('/api/search')){
      const items=match(q);
      return route.fulfill({json:{products:items.map(p=>({...p,type:'product'})),shops:[],categories:[],totals:{products:items.length,shops:0,categories:0,total:items.length}}});
    }
    if(u.pathname.endsWith('/shops/maison-test')||u.pathname.endsWith('/shops/'+shop._id)){
      const items=match(q,true);
      return route.fulfill({json:{shop,products:items,catalog:{groups:[{_id:'Meubles',count:4}],sold:0,promoted:0,featured:0,coupons:[]},pagination:{page:1,total:items.length,limit:36,pages:1}}});
    }
    return route.fulfill({json:{}});
  });
}
async function dismiss(page){
  const countryButton=page.getByRole('button',{name:'Continuer avec Congo'});
  if(await countryButton.isVisible()) await countryButton.click();
  const reject=page.getByRole('button',{name:'Tout refuser'});
  if(await reject.isVisible()) await reject.click();
}
test('mobile search returns the same ordered products for accented and plain text and preserves the original titles', async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await setup(page);
  await page.goto('/search?q=' + encodeURIComponent('étagère'),{waitUntil:'domcontentloaded'});
  await dismiss(page);
  const cards=page.locator('article.hd-product-card');
  await expect(cards).toHaveCount(3);
  const first=await cards.locator('a').allTextContents();
  const input=page.getByRole('textbox',{name:'Rechercher sur HDMarket',exact:true});
  await expect(input).toHaveValue('étagère');
  await input.fill('etagere');
  await expect.poll(()=>new URL(page.url()).searchParams.get('q')).toBe('etagere');
  await expect(cards).toHaveCount(3);
  expect(await cards.locator('a').allTextContents()).toEqual(first);
  for(const title of ['Étagère murale','Etagere blanche','Bibliothèque enfant']) await expect(cards.filter({hasText:title})).toHaveCount(1);
  await input.fill('CANAPÉ');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Canapé brun');
});
test('shop catalog search finds accented and plain titles without including unrelated products', async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await setup(page);
  await page.goto('/shop/maison-test',{waitUntil:'domcontentloaded'});
  await dismiss(page);
  const search=page.getByRole('textbox',{name:'Rechercher dans la boutique'});
  const cards=page.locator('#products article.hd-product-card');
  await expect(cards).toHaveCount(4);
  await search.fill('etagere');
  await expect(cards).toHaveCount(2);
  const first=await cards.locator('a').allTextContents();
  await search.fill('étagère');
  await expect(cards).toHaveCount(2);
  expect(await cards.locator('a').allTextContents()).toEqual(first);
  await search.fill('canape');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Canapé brun');
});
test('instant desktop suggestions retain the original accented highlight for both spellings', async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await setup(page);
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await dismiss(page);
  const input=page.locator('input.hd-global-search:visible').first();
  await expect(input).toBeVisible();
  for (const q of ['étagère','etagere']) {
    const request=page.waitForRequest(req=>new URL(req.url()).pathname.endsWith('/api/search')&&new URL(req.url()).searchParams.get('q')===q);
    await input.fill(q);
    await request;
    await expect(page.locator('mark').filter({hasText:'Étagère'}).first()).toBeVisible();
    await expect(page.locator('mark').filter({hasText:'Etagere'}).first()).toBeVisible();
  }
  await expect(input).toHaveValue('etagere');
});
