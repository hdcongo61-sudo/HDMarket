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

test('the exclusive rail aligns two complete mobile cards, keeps prices and actions, and scrolls to the remaining items', async ({page}) => {
  const vertical = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="360"><rect width="180" height="360" fill="lightblue"/></svg>');
  const wide = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="160"><rect width="360" height="160" fill="lightgreen"/></svg>');
  const variant = {...exclusive,_id:'3'.repeat(24),slug:'option-test',title:'Ensemble meuble TV et table basse LED – Blanc et doré',price:260000,discount:0,priceBeforeDiscount:null,images:[wide,vertical],attributes:[{name:'Variante',type:'select',options:['Meuble','Ensemble'],optionImages:{meuble:0,ensemble:1},optionPrices:{meuble:130000,ensemble:260000}}]};
  const third = {...exclusive,_id:'4'.repeat(24),slug:'troisieme-test',title:'Vitrine exclusive supplémentaire',images:[vertical]};
  const items = [{...exclusive,images:[vertical],user:{...shop,city:'Brazzaville',freeDeliveryEnabled:true}},variant,third];
  await page.setViewportSize({width:390,height:844});
  await page.route('https://**',r=>r.abort());
  await page.route('**/api/**',route=>{
    const u=new URL(route.request().url());
    if(u.pathname.includes('countries')) return route.fulfill({json:{countries:[country],currentCountry:country,country}});
    if(u.pathname.endsWith('/products/public')) {
      const data=u.searchParams.get('onlineExclusive')==='true'?items:[ordinary,...items];
      return route.fulfill({json:{items:data,pagination:{page:1,pages:1,total:data.length}}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Continuer avec Congo'}).click();
  const reject=page.getByRole('button',{name:'Tout refuser'});
  if(await reject.isVisible()) await reject.click();
  const shelf=page.getByRole('region',{name:'Exclusivités HDMarket'});
  const cards=shelf.locator('article.hd-exclusive-product-card');
  const rail=shelf.locator('[aria-label="Offres exclusives"]');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText('Livraison offerte');
  await expect(cards.nth(0)).toContainText(/Éco\.\s*2\s*000/);
  await expect(cards.nth(1)).toContainText(/À partir de\s*130\s*000/);
  for(const width of [390,320,1366]) {
    await page.setViewportSize({width,height:844});
    await expect(cards).toHaveCount(3);
    await rail.evaluate(el=>{el.scrollLeft=0;});
    const sizes=await rail.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      const cards=[...el.querySelectorAll('article')];
      return {rail:{left:rect.left,right:rect.right},scrollWidth:el.scrollWidth,clientWidth:el.clientWidth, viewport:innerWidth,doc:document.documentElement.scrollWidth,
        cards:cards.map(card=>{
          const box=card.getBoundingClientRect(),photo=card.querySelector('a').getBoundingClientRect(),action=card.querySelector('.hd-cart-action').getBoundingClientRect(),price=card.querySelector('.hd-product-price > span').getBoundingClientRect(),title=card.querySelector('.hd-home-product-title').getBoundingClientRect();
          return {left:box.left,right:box.right,height:box.height,photoHeight:photo.height,actionY:action.y,actionHeight:action.height,priceRight:price.right,titleBottom:title.bottom,priceTop:price.top};
        })};
    });
    expect(sizes.doc).toBeLessThanOrEqual(width+1);
    expect(sizes.cards[0].height).toBeCloseTo(sizes.cards[1].height,0);
    expect(sizes.cards[0].photoHeight).toBeCloseTo(sizes.cards[1].photoHeight,0);
    expect(sizes.cards[0].actionY).toBeCloseTo(sizes.cards[1].actionY,0);
    for(const card of sizes.cards) {
      expect(card.actionHeight).toBeGreaterThanOrEqual(44);
      expect(card.priceRight).toBeLessThanOrEqual(card.right+1);
      expect(card.priceTop).toBeGreaterThanOrEqual(card.titleBottom-1);
    }
    if(width<640) {
      expect(sizes.cards[0].left).toBeGreaterThanOrEqual(sizes.rail.left-1);
      expect(sizes.cards[1].right).toBeLessThanOrEqual(sizes.rail.right+1);
      expect(sizes.scrollWidth).toBeGreaterThan(sizes.clientWidth);
    }
  }
  await page.setViewportSize({width:390,height:844});
  await rail.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
  await expect.poll(()=>rail.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
  await rail.evaluate(el=>{el.scrollLeft=0;});
  await cards.nth(0).getByRole('button',{name:/Aperçu rapide/}).click();
  const preview=page.getByRole('dialog',{name:/Aperçu de Pack exclusif de test/});
  await expect(preview).toBeVisible();
  await preview.getByRole('button',{name:'Fermer'}).click();
  await expect(preview).toHaveCount(0);
  const options=cards.nth(1).getByRole('button',{name:/Choisir les options/});
  await expect(options).toBeVisible();
  await options.click();
  await expect(page).toHaveURL(/\/product\/option-test/);
});
