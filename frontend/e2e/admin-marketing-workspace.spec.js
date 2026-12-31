import { test, expect } from '@playwright/test';

const founder = {_id:'a'.repeat(24),id:'a'.repeat(24),name:'Fondateur démo',role:'founder',accountType:'person'};
const stamp = '2026-12-29T10:00:00Z';
const promo = {id:'promo-demo',code:'DEMO2027',discountType:'full_waiver',usedCount:2,usageLimit:10,startDate:stamp,endDate:'2027-01-29T10:00:00Z',isActive:true};
const sequence = {_id:'seq-demo',name:'Accueil démo',description:'Parcours acheteur',isActive:false,steps:[],enrollmentCounts:{}};
const request = {id:'request-demo',title:'Demande exemple',message:'Annonce sponsorisée payée à examiner',status:'PENDING',createdAt:stamp,price:10000,estimatedReach:52,audienceGender:'all',seller:{name:'Boutique démo'}};
const campaign = {_id:'campaign-demo',title:'Campagne exemple',message:'Nouvelle collection',status:'draft',type:'announcement',createdAt:stamp,stats:{targeted:12,sent:0}};
const pricing = {id:'price-demo',type:'PRODUCT_BOOST',city:'Brazzaville',basePrice:1000,priceType:'per_day',multiplier:1,isActive:true,history:[{basePrice:900,priceType:'per_day',multiplier:1,updatedAt:stamp,isActive:true}]};

async function setup(page,path,width=390) {
  const writes=[], reads=[];
  await page.setViewportSize({width,height:844});
  const token=['e30',Buffer.from(JSON.stringify({...founder,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture'].join('.');
  await page.addInitScript(({actor,token})=>{
    localStorage.setItem('qm_user',JSON.stringify(actor));localStorage.setItem('qm_token',token);
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  },{actor:founder,token});
  await page.route('https://**',route=>route.abort());
  await page.route('**/api/**',route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(p.endsWith('/users/profile'))return route.fulfill({json:founder});
    if(p.endsWith('/settings/public'))return route.fulfill({json:{featureFlags:{social_commerce:true}}});
    if(req.method()!=='GET' && /admin\/(?:promo-codes|boost-pricing|seasonal-pricing|boost-requests|requests|pricing|notification-campaigns|onboarding-sequences|social-commerce)/.test(p)){writes.push(p);return route.fulfill({status:400,json:{}});}
    reads.push(p);
    const responses={
      '/admin/promo-codes':{items:[promo],pagination:{total:1,page:1,pages:1}},
      '/admin/promo-codes/analytics':{overview:{totalCodes:21,activeCodes:12},topCodes:[]},
      '/admin/promo-codes/usage':{items:[]},
      '/admin/boost-pricing':{items:[pricing]},
      '/admin/seasonal-pricing':{items:[]},
      '/admin/boosts/revenue-dashboard':{revenue:{daily:{totalRevenue:2000}},byType:[]},
      '/global-notifications/admin/requests':{items:[request]},
      '/global-notifications/admin/pricing':{items:[{_id:'national',price:5000}]},
      '/admin/notification-campaigns':{items:[campaign]},
      '/admin/notification-campaigns/audience-preview':{estimatedRecipients:12},
      '/admin/onboarding-sequences':{items:[sequence]},
      '/admin/social-commerce/connections':{data:[{channel:'WHATSAPP_BUSINESS',status:'CONNECTED',connectionId:'channel-demo'}]},
      '/admin/social-commerce/interactions':{data:[]},
      '/admin/social-commerce/analytics':{data:{clicks:5,conversations:1,orders:1,conversionRate:20}}
    };
    const response=Object.entries(responses).find(([key])=>p.endsWith(key));
    return route.fulfill({json:response?.[1]||{}});
  });
  await page.goto(path,{waitUntil:'domcontentloaded'});
  const surface=page.locator('.marketing-workspace');
  await expect(surface).toBeVisible({timeout:20000});
  return {surface,writes,reads};
}
async function fit(page,surface) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  expect(await surface.evaluate(s=>s.scrollWidth<=s.clientWidth+1)).toBeTruthy();
}
test('promo list wraps, editor survives switching, analytics loaded separately',async({page})=>{
  const {surface,writes,reads}=await setup(page,'/admin/promo-codes',320);
  await expect(surface.getByText('DEMO2027',{exact:true})).toBeVisible();
  await fit(page,surface);
  expect(reads.some(p=>p.endsWith('/promo-codes/analytics'))).toBe(false);
  await surface.getByRole('button',{name:'Modifier',exact:true}).click();
  await expect(surface.getByRole('heading',{name:'Modifier le code promo'})).toBeVisible();
  await surface.getByRole('button',{name:'Codes promo',exact:true}).click();
  await surface.getByRole('button',{name:'Modification',exact:true}).click();
  await expect(surface.locator('input[value="DEMO2027"]')).toBeVisible();
  await surface.getByRole('button',{name:'Performance',exact:true}).click();
  await expect(surface.getByText('21',{exact:true})).toBeVisible();
  expect(writes).toEqual([]);
});
test('boost tariffs and history wrap on mobile, revenue is distinct',async({page})=>{
  const {surface,writes}=await setup(page,'/admin/boost-management?tab=pricing',320);
  await expect(surface.getByText('Brazzaville',{exact:true}).last()).toBeVisible();
  await expect(surface.getByRole('heading',{name:'Historique des changements de prix'})).toBeVisible();
  await fit(page,surface);
  await surface.getByRole('button',{name:'Revenus',exact:true}).click();
  await expect(surface.getByText('Journalier')).toBeVisible();
  expect(writes).toEqual([]);
});
test('sponsored queue requires confirmation, pricing separate',async({page})=>{
  const {surface,writes}=await setup(page,'/admin/global-notifications',320);
  await expect(surface.getByText('Demande exemple')).toBeVisible();
  await fit(page,surface);
  page.once('dialog',dialog=>dialog.dismiss());
  await surface.getByRole('button',{name:'Confirmer et diffuser'}).click();
  await surface.getByRole('button',{name:'Tarification',exact:true}).click();
  await expect(surface.getByText(/National/).last()).toBeVisible();
  expect(writes).toEqual([]);
});
test('campaign send confirmation and editor location',async({page})=>{
  const {surface,writes}=await setup(page,'/admin/notification-campaigns',320);
  await expect(surface.getByText('Campagne exemple')).toBeVisible();
  await fit(page,surface);
  await surface.getByRole('button',{name:'Envoyer',exact:true}).click();
  await expect(surface.getByRole('alertdialog')).toBeVisible();
  await surface.getByRole('alertdialog').getByRole('button',{name:'Annuler'}).click();
  await surface.getByRole('button',{name:'Nouvelle campagne'}).click();
  await expect(surface.getByRole('heading',{name:'Nouvelle campagne'})).toBeVisible();
  expect(writes).toEqual([]);
});
test('onboarding edit is separate and activation can be cancelled',async({page})=>{
  const {surface,writes}=await setup(page,'/admin/onboarding-sequences',320);
  await expect(surface.getByText('Accueil démo')).toBeVisible();
  await fit(page,surface);
  page.once('dialog',dialog=>dialog.dismiss());
  await surface.getByRole('button',{name:'Activer',exact:true}).click();
  await surface.getByRole('button',{name:'Modifier',exact:true}).click();
  await expect(surface.getByRole('heading',{name:'Modifier la séquence'})).toBeVisible();
  expect(writes).toEqual([]);
});
test('social panes load on demand without mutation',async({page})=>{
  const {surface,reads,writes}=await setup(page,'/admin/social-commerce');
  await expect(surface.getByText('Aucun webhook reçu')).toBeVisible();
  expect(reads.some(p=>p.endsWith('/social-commerce/interactions'))).toBe(false);
  await surface.getByRole('button',{name:'Interactions'}).click();
  await expect(surface.getByText('Aucune conversation pour le moment.')).toBeVisible();
  await surface.getByRole('button',{name:'Analytique'}).click();
  await expect(surface.getByText('Commandes attribuées',{exact:true})).toBeVisible();
  await fit(page,surface);
  expect(writes).toEqual([]);
});
