import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const account = { _id:id, id, role:'user', accountType:'shop', name:'Oumar', shopName:'Boutique test', slug:'boutique-test' };
const overview = {
  revenue:{current:123456789,previous:100000000,change:23.5},orders:{current:10,previous:8,change:25},
  views:{current:null,previous:null,change:null},conversion:{current:null,previous:null},
  dailySales:Array.from({length:14},(_,i)=>({date:`2026-12-${16+i}`,orders:i===13?1:0,revenue:i===13?500000:0})),
  measurement:{partial:true,since:null}
};
const longTitle = 'Tapis de salon grand format – Collection Prestige 200 × 290 cm';
const products = {total:1,items:[{_id:'p1',title:longTitle,price:750000,views:13,salesCount:0,conversionRate:null,revenue30:0}]};
const customers={totalCustomers:2,repeatCustomers:1,repeatRate:50,aov:100000,totalOrders:3,topCities:[{name:'Brazzaville',count:3}],peakHours:[{hour:'09h UTC',count:3}],peakDays:[{day:'Lundi',count:3}]};
const visibleOverflow = page => page.locator('main').first().evaluate(el => Array.from(el.querySelectorAll('section, li, dt, dd, table, td, th, h1, h2, h3, p')).filter(node => node.getClientRects().length && node.clientWidth>0 && node.scrollWidth>node.clientWidth+2).map(node=>node.textContent.slice(0,80)));

for (const width of [320,390,1366]) {
  test(`ranking, payment tranches, and city analytics remain readable at ${width}px`, async ({page},testInfo) => {
    await page.setViewportSize({width,height:844});
    await page.goto('/e2e/fixtures/analytics-presentation.html');
    const ranking=page.getByTestId('top-products-analytics');
    await expect(ranking.getByRole('heading',{name:'Produits les plus vus'})).toBeVisible();
    const desktop = width===1366;
    await expect(ranking.getByRole(desktop?'table':'list',{name:'Produits les plus vus'})).toBeVisible();
    await expect(ranking.getByRole(desktop?'list':'table',{name:'Produits les plus vus'})).toHaveCount(0);
    await expect(ranking.getByText(longTitle,{exact:true}).filter({visible:true})).toBeVisible();
    await expect(ranking.getByText('1.30',{exact:true}).filter({visible:true})).toBeVisible();
    await expect(ranking.getByText('Stable',{exact:true}).filter({visible:true})).toHaveCount(3);
    await expect(page.getByTestId('seller-analytics-kpis').getByText('Montant encaissé')).toBeVisible();
    await expect(page.getByTestId('seller-analytics-kpis').getByText('Reste à encaisser')).toBeVisible();
    await expect(page.getByText('Aucune vente sur la période.')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    expect(await visibleOverflow(page)).toEqual([]);
    await page.screenshot({path:testInfo.outputPath('analytics-ranking.png'),fullPage:true});
  });
}

test('seller stats route loads tab data lazily, preserves cached results, and shows true values', async ({page},testInfo) => {
  await page.setViewportSize({width:390,height:844});
  const token=['e30',Buffer.from(JSON.stringify({...account,exp:Math.floor(Date.now()/1000)+3600})).toString('base64'),'fixture'].join('.');
  await page.addInitScript(({account,token})=>{
    localStorage.setItem('qm_user',JSON.stringify(account));localStorage.setItem('qm_token',token);
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  },{account,token});
  await page.route('https://**',r=>r.abort());
  const reads={overview:0,products:0,customers:0};
  let failRefresh=false;
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    const metric=path.match(/\/seller-analytics-v2\/(overview|products|customers)$/)?.[1];
    if(metric){reads[metric]++;return route.fulfill(failRefresh&&metric==='products'?{status:503,json:{message:'Indisponible'}}:{json:{overview,products,customers}[metric]})}
    if(path.endsWith('/orders/seller/summary'))return route.fulfill({json:{byStatus:{},total:0}});
    if(path.endsWith('/products'))return route.fulfill({json:[]});
    if(path.endsWith('/shops/'+id))return route.fulfill({json:{shop:account}});
    return route.fulfill({json:{}});
  });
  await page.goto('/seller/analytics',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'30 derniers jours'})).toBeVisible({timeout:20000});
  await expect(page.getByText(/123[\s\u00a0\u202f]456[\s\u00a0\u202f]789/)).toBeVisible();
  await expect(page.getByText(/Historique des vues incomplet/)).toBeVisible();
  expect(reads.products).toBe(0);expect(reads.customers).toBe(0);
  await page.getByText('Voir le détail par jour').click();
  await expect(page.getByText(/29\/12 · 1 cmd/)).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('seller-overview.png'),fullPage:true});
  await page.getByRole('button',{name:'Produits',exact:true}).click();
  await expect(page.getByText(longTitle,{exact:true}).filter({visible:true})).toBeVisible();
  expect(reads.products).toBe(1);
  await page.screenshot({path:testInfo.outputPath('seller-products.png'),fullPage:true});
  await page.getByRole('button',{name:'Clients',exact:true}).click();
  await expect(page.getByText('09h UTC')).toBeVisible();
  await page.getByRole('button',{name:'Produits',exact:true}).click();
  await expect(page.getByText(longTitle,{exact:true}).filter({visible:true})).toBeVisible();
  expect(reads.products).toBe(1);
  failRefresh=true;
  await page.getByRole('button',{name:'Actualiser les statistiques'}).click();
  await expect(page.getByRole('alert')).toContainText('Dernières données disponibles');
  await expect(page.getByText(longTitle,{exact:true}).filter({visible:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  expect(await visibleOverflow(page)).toEqual([]);
});

test('video and social-commerce metrics fit narrow screens and preserve measured values', async ({page}) => {
  await page.setViewportSize({width:320,height:740});
  const token=['e30',Buffer.from(JSON.stringify({...account,exp:Math.floor(Date.now()/1000)+3600})).toString('base64'),'fixture'].join('.');
  await page.addInitScript(({account,token})=>{
    localStorage.setItem('qm_user',JSON.stringify(account));localStorage.setItem('qm_token',token);
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  },{account,token});
  await page.route('https://**',r=>r.abort());
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/settings/public'))return route.fulfill({json:{featureFlags:{product_videos:true,social_commerce:true}}});
    if(path.endsWith('/product-videos/seller/mine'))return route.fulfill({json:{items:[]}});
    if(path.endsWith('/product-videos/seller/analytics'))return route.fulfill({json:{videos:20,views:703,averageWatchSeconds:12.5,completionRate:25.9,clickThroughRate:0.7,addToCarts:2}});
    if(path.endsWith('/social-commerce/analytics'))return route.fulfill({json:{data:{clicks:0,conversations:8,orders:3,conversionRate:25,topChannels:[{channel:'WhatsApp',count:8},{channel:'Instagram',count:0}]}}});
    if(path.endsWith('/social-commerce/products')||path.endsWith('/social-commerce/campaigns'))return route.fulfill({json:{data:[]}});
    if(path.endsWith('/orders/seller/summary'))return route.fulfill({json:{byStatus:{},total:0}});
    if(path.endsWith('/products'))return route.fulfill({json:[]});
    if(path.endsWith('/shops/'+id))return route.fulfill({json:{shop:account}});
    if(path.endsWith('/seller-analytics-v2/overview'))return route.fulfill({json:overview});
    return route.fulfill({json:{}});
  });
  await page.goto('/seller/growth',{waitUntil:'domcontentloaded'});
  await page.locator('a[href="/seller/videos"]').click({timeout:20000});
  const video=page.getByRole('region',{name:'Performance des vidéos'});
  await expect(video.getByText('703',{exact:true})).toBeVisible({timeout:20000});
  await expect(video.getByText('12.5 s',{exact:true})).toBeVisible();
  await expect(video.getByText('0.7%',{exact:true})).toBeVisible();
  expect(await video.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.getByRole('navigation',{name:'Navigation vendeur mobile'}).getByRole('link',{name:'Croissance'}).click();
  await page.locator('a[href="/seller/social-commerce"]').click({timeout:20000});
  const social=page.getByRole('region',{name:'Performance des liens sociaux'});
  await expect(social.getByText('25%',{exact:true})).toBeVisible({timeout:20000});
  await expect(social.getByText('0',{exact:true})).toBeVisible();
  await expect(page.getByText('WhatsApp',{exact:true})).toBeVisible();
  expect(await social.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});
