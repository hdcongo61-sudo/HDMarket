import { test, expect } from '@playwright/test';

const country = { id:'c'.repeat(24), _id:'c'.repeat(24), name:'Congo', code:'CG', isDefault:true, currency:{code:'XAF',symbol:'FCFA',decimals:0} };
const buyer = { id:'a'.repeat(24), _id:'a'.repeat(24), name:'Marie Démo', role:'user', accountType:'person', email:'demo@example.com', emailVerified:true, isActive:true };
async function setup(context, { user=buyer, enabled=true, requests=[] }={}) {
  const calls=[];
  const token = user ? ['e30',Buffer.from(JSON.stringify({...user,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture'].join('.') : '';
  await context.addInitScript(({user,token})=>{
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
    if(user){localStorage.setItem('qm_user',JSON.stringify(user));localStorage.setItem('qm_token',token);}
  },{user,token});
  await context.route('https://**',route=>route.abort());
  await context.route('**/api/**',route=>{
    const req=route.request(), path=new URL(req.url()).pathname;
    calls.push({path,method:req.method()});
    if(path.endsWith('/countries')) return route.fulfill({json:{countries:[country],currentCountry:country,...country}});
    if(path.endsWith('/countries/'+country.id)) return route.fulfill({json:country});
    if(path.endsWith('/settings/public')) return route.fulfill({json:{app:{shopConversionAmount:50000},runtime:{enable_shop_conversion:enabled},defaultCurrency:country.currency,currencies:[country.currency]}});
    if(path.endsWith('/settings/runtime')) return route.fulfill({json:{values:{enable_shop_conversion:enabled}}});
    if(path.endsWith('/users/profile')) return route.fulfill({json:user||{}});
    if(path.endsWith('/users/shop-conversion-requests')) return route.fulfill({json:requests});
    return route.fulfill({json:{}});
  });
  return calls;
}
const invite=page=>page.getByTestId('shop-conversion-invite');

for(const width of [320,390,1280]){
  test(`personal user sees the conversion invitation and reaches the real form at ${width}px`,async({context,page})=>{
    await page.setViewportSize({width,height:844});
    const calls=await setup(context);
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await expect(invite(page)).toBeVisible({timeout:20000});
    expect(await invite(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    expect((await invite(page).getByRole('link',{name:'Devenir une boutique',exact:true}).boundingBox()).height).toBeGreaterThanOrEqual(44);
    if(width===390) await invite(page).screenshot({path:'/tmp/hdmarket-shop-conversion-invite.png'});
    expect(calls.filter(x=>x.path.endsWith('/users/shop-conversion-requests'))).toHaveLength(0);
    await invite(page).getByRole('link',{name:'Devenir une boutique',exact:true}).click();
    await expect(page).toHaveURL(/\/shop-conversion-request$/);
    await expect(page.getByRole('region',{name:'Avantages du compte boutique'})).toBeVisible();
    await expect(page.getByText('Votre catalogue public',{exact:true})).toBeVisible();
    await expect(page.getByText('Nom de la boutique',{exact:false}).first()).toBeVisible();
    expect(calls.filter(x=>x.path.endsWith('/users/shop-conversion-requests') && x.method==='POST')).toHaveLength(0);
  });
}
test('personal profile promotes the shop even when the homepage is not being visited',async({context,page})=>{
  await page.setViewportSize({width:390,height:844});
  await setup(context);
  await page.goto('/profile',{waitUntil:'domcontentloaded'});
  await expect(invite(page)).toBeVisible({timeout:20000});
  await expect(invite(page).getByRole('link',{name:'Devenir une boutique',exact:true})).toHaveAttribute('href','/shop-conversion-request');
  await expect(page.locator('#main-content').getByRole('link',{name:'Devenir livreur',exact:true})).toBeVisible();
});
for(const [name, options] of [
  ['guest',{user:null}], ['shop',{user:{...buyer,accountType:'shop',shopVerified:true}}],
  ['founder',{user:{...buyer,role:'founder'}}], ['disabled',{enabled:false}]
]){
  test(`conversion promotion is absent for ${name}`,async({context,page})=>{
    await page.setViewportSize({width:390,height:844});
    await setup(context,options);
    await page.goto('/');
    await expect(page.getByRole('navigation',{name:'Catégories'})).toBeVisible({timeout:20000});
    await expect(invite(page)).toHaveCount(0);
  });
}
test('an existing conversion request leads to tracking without duplicate preparation',async({context,page})=>{
  await page.setViewportSize({width:390,height:844});
  await setup(context,{requests:[{_id:'r1',shopName:'Boutique Démo',status:'pending',createdAt:new Date().toISOString()}]});
  await page.goto('/shop-conversion-request');
  await expect(page.getByRole('heading',{name:'Mes demandes'})).toBeVisible({timeout:20000});
  await expect(page.getByRole('heading',{name:'Boutique Démo'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Avantages du compte boutique'})).toHaveCount(0);
});
