import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const countryId = 'c'.repeat(24);
const actor = { _id:id,id,name:'Fondateur démo',role:'founder',accountType:'person',selectedCountryId:countryId };
const country = {_id:countryId,name:'République du Congo',officialName:'République du Congo',code:'CG',iso3:'COG',status:'ACTIVE',flagEmoji:'CG',currency:{code:'XAF',symbol:'FCFA'},phoneCode:'+242',timezone:'Africa/Brazzaville',defaultLanguage:'fr',languages:['fr'],settings:{},readiness:{score:75,checks:{currency:true,payments:false}}};
const jobs = [
  {id:'paid-failure',operation:'Décoration du produit',amount:500,currency:'XAF',state:'FAILED',paid:true,paymentStatus:'COMPLETED',attempts:3,prompt:'Image de démonstration'},
  {id:'unpaid',operation:'Retouche non payée',amount:500,currency:'XAF',state:'FAILED',paid:false,paymentStatus:'PENDING',attempts:0},
  {id:'processing',operation:'Traitement récent',amount:500,currency:'XAF',state:'PROCESSING',paid:true,needsSupport:false,attempts:1}
];
const quotation = {_id:'request-id',status:'PENDING',buyer:{name:'Client exemple'},seller:{shopName:'Boutique exemple'},itemCount:1,originalSubtotal:25000,createdAt:'2026-12-30T12:00:00Z'};
const feature = {_id:'feature-id',featureName:'catalog_demo',displayName:'Catalogue démo',enabled:true,releaseStage:'beta',rolloutPercentage:20,metrics:{activeUsers:2},targeting:{},config:{}};
async function setup(page,path) {
  const writes = [];
  const token=['e30',Buffer.from(JSON.stringify({...actor,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture'].join('.');
  await page.addInitScript(({actor,token})=>{
    localStorage.setItem('qm_user',JSON.stringify(actor));localStorage.setItem('qm_token',token);
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  },{actor,token});
  await page.route('https://**',route=>route.abort());
  await page.route('**/api/**',route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(req.method()!=='GET') {writes.push({path:p,method:req.method()});return route.fulfill({json:{success:true}});}
    if(p.endsWith('/users/profile'))return route.fulfill({json:actor});
    if(p.endsWith('/image-studio/paid/admin/jobs'))return route.fulfill({json:{jobs}});
    if(p.endsWith('/quotations/admin/analytics'))return route.fulfill({json:{requests:9,byStatus:{PENDING:4},conversionRate:20,revenue:45000,topProducts:[{_id:'prod',title:'Table démo',requests:4}],topSellers:[]}});
    if(p.endsWith('/quotations/admin'))return route.fulfill({json:{items:[quotation]}});
    if(p.endsWith('/chat/templates/manage'))return route.fulfill({json:{templates:[{_id:'node-id',title:'Suivre ma commande',type:'question',content:'Ouvrez vos commandes.',active:true,roles:['all']}]}});
    if(p.endsWith('/admin/chat-template-managers'))return route.fulfill({json:{users:[]}});
    if(p.endsWith('/admin/feedback'))return route.fulfill({json:{items:[{_id:'feedback',subject:'Améliorer la recherche',message:'Une suggestion',createdAt:'2026-12-30T12:00:00Z',user:{name:'Client démo'}}],total:1,totalPages:1}});
    if(p.endsWith('/admin/feedback-readers'))return route.fulfill({json:{readers:[]}});
    if(p.endsWith('/tasks/summary'))return route.fulfill({json:{pendingTotal:1,pendingByType:{productValidation:1}}});
    if(p.endsWith('/tasks/validation'))return route.fulfill({json:{items:[{id:'task-id',title:'Annonce à valider',message:'Vérifier la demande',validationType:'productValidation',priority:'HIGH',deepLink:'/admin/products'}],pagination:{total:1}}});
    if(p.endsWith('/features'))return route.fulfill({json:{items:[feature],totalUsers:10}});
    if(p.endsWith('/features/beta/requests'))return route.fulfill({json:[]});
    if(p.endsWith('/features/feature-id/history')||p.endsWith('/features/feature-id/feedback'))return route.fulfill({json:{items:[]}});
    if(p.endsWith('/admin/countries'))return route.fulfill({json:{items:[country]}});
    if(p.endsWith('/admin/countries/'+countryId))return route.fulfill({json:{item:country,config:{},readiness:country.readiness,cities:[],communes:[],payments:[],providers:[]}});
    return route.fulfill({json:{}});
  });
  await page.goto(path,{waitUntil:'domcontentloaded'});
  return writes;
}
async function noOverflow(page,workspace) {
  await expect(workspace).toBeVisible({timeout:20000});
  await expect.poll(()=>workspace.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBeTruthy();
  expect(await workspace.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBeTruthy();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBeTruthy();
}
const cases = [
  ['image-edits','image-edits','Retouches IA payantes'],
  ['quotations','quotations','Prix à débattre'],
  ['chat-templates','chat-templates','Assistant guidé'],
  ['feedback','feedback','Avis d’amélioration'],
  ['task-center','task-center','Centre de commande'],
  ['features','features','Gestion des fonctionnalités'],
  ['countries','countries','Pays et marchés'],
  ['countries/'+countryId,'country-detail','République du Congo']
];
for(const [route,key,title] of cases) {
  test(`admin tool ${key} readable on narrow and wide screens`,async({page})=>{
    await page.setViewportSize({width:320,height:800});
    const writes=await setup(page,'/admin/'+route);
    const shell=page.locator(`[data-admin-ops="${key}"]`);
    await expect(shell.getByRole('heading',{level:1,name:title,exact:true})).toBeVisible({timeout:20000});
    await noOverflow(page,shell);
    await page.setViewportSize({width:1280,height:900});
    await noOverflow(page,shell);
    expect(writes.filter(write=>!write.path.includes('activity'))).toEqual([]);
  });
}
test('image edit recovery needs confirmed payment and a separate confirmation',async({page})=>{
  const writes=await setup(page,'/admin/image-edits');
  const shell=page.locator('[data-admin-ops="image-edits"]');
  await expect(shell.getByRole('button',{name:'Autoriser une reprise',exact:true})).toHaveCount(1);
  await shell.getByRole('button',{name:'Autoriser une reprise',exact:true}).click();
  await expect(shell.getByText('La reprise peut générer de nouveaux frais OpenAI.',{exact:false}).last()).toBeVisible();
  await shell.getByRole('button',{name:'Annuler',exact:true}).click();
  expect(writes.filter(w=>w.path.includes('/recover'))).toEqual([]);
  await shell.getByRole('button',{name:'Autoriser une reprise',exact:true}).click();
  await shell.getByRole('button',{name:'Confirmer la reprise',exact:true}).click();
  await expect.poll(()=>writes.filter(w=>w.path.includes('/recover')).length).toBe(1);
  expect(writes.find(w=>w.path.includes('/recover')).path).toContain('paid-failure');
});
test('quotation list stays primary and analytics is a separate view',async({page})=>{
  await setup(page,'/admin/quotations');
  const shell=page.locator('[data-admin-ops="quotations"]');
  await expect(shell.getByText('Client exemple',{exact:true})).toBeVisible();
  await expect(shell.getByText('Produits les plus négociés')).toHaveCount(0);
  await shell.getByRole('button',{name:'Performance',exact:true}).click();
  await expect(shell.getByText('Table démo')).toBeVisible();
  await shell.getByRole('button',{name:'Demandes',exact:true}).click();
  await shell.getByRole('textbox',{name:'Rechercher une demande'}).fill('absent');
  await expect(shell.getByText('Aucun prix à débattre dans cette vue.',{exact:true})).toBeVisible();
});
test('chat tree opens editor without a write',async({page})=>{
  const writes=await setup(page,'/admin/chat-templates');
  const shell=page.locator('[data-admin-ops="chat-templates"]');
  await expect(shell.locator('section:not([hidden])').getByText('Suivre ma commande',{exact:true})).toBeVisible();
  await shell.getByTitle('Modifier').click();
  await expect(shell.getByRole('heading',{name:'Modifier le nœud'})).toBeVisible();
  await expect(shell.getByPlaceholder('Ex: Où est ma commande ?')).toHaveValue('Suivre ma commande');
  expect(writes.filter(w=>w.path.includes('/chat/templates/manage'))).toEqual([]);
});
test('feature and country navigation preserve configuration flows',async({page})=>{
  const writes=await setup(page,'/admin/features');
  const shell=page.locator('[data-admin-ops="features"]');
  await shell.getByRole('button',{name:/Catalogue démo/}).click();
  await expect(shell.getByRole('heading',{name:'Catalogue démo',exact:true})).toBeVisible();
  await shell.getByRole('button',{name:'Testeurs bêta',exact:true}).click();
  await expect(shell.getByRole('heading',{name:'Demandes de testeurs bêta'})).toBeVisible();
  expect(writes.filter(w=>w.path.includes('/features'))).toEqual([]);
});
