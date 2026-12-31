import { test, expect } from '@playwright/test';

const founder = { _id:'a'.repeat(24), id:'a'.repeat(24), name:'Test founder',role:'founder',accountType:'person' };
const date = offset => new Date(Date.now()+offset*86400000).toISOString();
const counts = rows => Object.fromEntries(['all','active','scheduled','expired','none'].map(s => [s, s === 'all' ? rows.length : rows.filter(r => r.manualBoostStatus === s).length]));
const product = (id, title, status) => ({_id:id,title,price:126000,user:{shopName:'Boutique Démo'},manualBoostStatus:status,boosted:status!=='none',boostStartDate:status==='none'?null:date(status==='scheduled'?2:-5),boostEndDate:status==='none'?null:date(status==='expired'?-1:7),boostedAt:status==='none'?null:date(-6),favoritesCount:6,salesCount:1});
const shop = {_id:'b'.repeat(24),shopName:'Boutique de démonstration',shopAddress:'Brazzaville',manualBoostStatus:'scheduled',shopBoosted:true,shopBoostStartDate:date(2),shopBoostEndDate:date(9),shopBoostedAt:date(-1),productCount:12,followersCount:4};
async function setup(page, {user=founder, requestFailure=false, paidProtected=false} = {}) {
 const records = [product('1'.repeat(24),'Meuble TV Prestige','active'),product('2'.repeat(24),'Table basse effet marbre','scheduled'),product('3'.repeat(24),'Miroir LED','expired'),...Array.from({length:13},(_,i)=>product('none-'+i,'Fauteuil '+i,'none'))];
 if(paidProtected) records[0].paidBoostProtected=true;
 const shops=[{...shop}]; const writes=[]; const reads=[];
 const token=['e30',Buffer.from(JSON.stringify({...user,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture'].join('.');
 await page.addInitScript(({user,token})=>{
   localStorage.setItem('qm_user',JSON.stringify(user));localStorage.setItem('qm_token',token);
   localStorage.setItem('hd_country_confirmed','true');
   localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
 },{user,token});
 await page.route('https://**',route=>route.abort());
 await page.route('**/api/**',route=>{
   const req=route.request();const url=new URL(req.url());const path=url.pathname;const params=url.searchParams;
   if(path.endsWith('/users/profile')) return route.fulfill({json:user});
   if(path.endsWith('/settings/runtime')) return route.fulfill({json:{values:{boost_enabled:true}}});
   if(path.endsWith('/admin/products/boosts/stats')||path.endsWith('/admin/shops/boosts/stats')){
     const rows=path.includes('/products/')?records:shops;reads.push(path+'?'+params);
     return route.fulfill({json:params.get('summary')==='1'?{statusCounts:counts(rows)}:{boostedToday:1,boostedThisWeek:3,boostedThisMonth:4,boostedByCategory:[{_id:'Maison',count:3}]}});
   }
   if(path.endsWith('/admin/products/boosts')||path.endsWith('/admin/shops/boosts')){
     reads.push(path+'?'+params);const status=params.get('boostStatus');const q=params.get('q')||'';
     const rows=(path.includes('/products/')?records:shops).filter(r=>(status==='all'||r.manualBoostStatus===status)&& (r.title||r.shopName).toLowerCase().includes(q.toLowerCase()));
     const pageNum=Number(params.get('page')||1);return route.fulfill({json:{items:rows.slice((pageNum-1)*12,pageNum*12),pagination:{total:rows.length,page:pageNum,pages:Math.max(1,Math.ceil(rows.length/12))}}});
   }
   if(/\/admin\/(products|shops)\/[^/]+\/boost$/.test(path)&&req.method()==='PATCH'){
     const payload=req.postDataJSON();writes.push({path,...payload});const rows=path.includes('/products/')?records:shops;const rec=rows.find(r=>r._id===path.split('/').at(-2));const prefix=path.includes('/products/')?'':'shop';
     const start=prefix?'shopBoostStartDate':'boostStartDate',end=prefix?'shopBoostEndDate':'boostEndDate',changed=prefix?'shopBoostedAt':'boostedAt';
     rec[start]=payload.enabled?payload[start]:null;rec[end]=payload.enabled?payload[end]:null;rec[changed]=payload.enabled?new Date().toISOString():null;rec.manualBoostStatus=payload.enabled?'active':'none';return route.fulfill({json:{success:true}});
   }
   if(path.endsWith('/admin/boost-requests')){reads.push(path+'?'+params);return route.fulfill(requestFailure?{status:500,json:{message:'Indisponible'}}:{json:{items:[],pagination:{total:2,pages:2}}});}
   if(path.endsWith('/admin/boost-managers')){reads.push(path);return route.fulfill({json:[{_id:'manager1',name:'Gestionnaire démo',email:'demo@example.test'}]});}
   if(path.endsWith('/admin/users'))return route.fulfill({json:{items:[{_id:'other',name:'Alice Démo',email:'alice@example.test',role:'user'}]}});
   if(path.endsWith('/admin/boost-pricing')||path.endsWith('/admin/seasonal-pricing'))return route.fulfill({json:{items:[]}});
   if(path.endsWith('/admin/boosts/revenue-dashboard'))return route.fulfill({json:{}});
   return route.fulfill({json:{}});
 });
 await page.goto('/admin/product-boosts',{waitUntil:'domcontentloaded'});
 await expect(page.getByRole('heading',{name:'Gestion des boosts',exact:true})).toBeVisible({timeout:20000});
 await expect(page.getByText('Meuble TV Prestige',{exact:true})).toBeVisible();
 return {records,shops,writes,reads};
}
for(const width of [320,390,1366]){
 test('boost workspace fits '+width+'px with exact counts and statuses',async({page})=>{
   await page.setViewportSize({width,height:900});const {reads}=await setup(page);
   await expect(page.getByRole('button',{name:'Tous 16',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Sans boost 13',exact:true})).toBeVisible();
   await expect(page.getByText('Programmé',{exact:true})).toBeVisible();
   await expect(page.getByText('Expiré',{exact:true})).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
   expect(reads.some(r=>r.includes('/shops/boosts?'))).toBe(false);
   expect(reads.some(r=>r.endsWith('/admin/boost-managers'))).toBe(false);
   if(width===390||width===1366) await page.locator('.boost-workspace').screenshot({path:'/tmp/boost-actual-'+width+'.png'});
 });
}
test('filter, real server pagination, search and tab reuse',async({page})=>{
 await page.setViewportSize({width:390,height:844});const {reads}=await setup(page);
 await page.getByRole('button',{name:'Sans boost 13',exact:true}).click();await expect(page.getByText('13 produits approuvés · page 1')).toBeVisible();
 await page.getByRole('button',{name:'Suivant ›'}).click();await expect(page.getByText('Fauteuil 12',{exact:true})).toBeVisible();await expect(page.getByText('Page 2 sur 2')).toBeVisible();
 await page.getByRole('button',{name:'Boutiques',exact:true}).click();await expect(page.getByText(shop.shopName,{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Produits',exact:true}).click();await expect(page.getByText('Fauteuil 12',{exact:true})).toBeVisible();
 expect(reads.filter(r=>r.includes('/products/boosts?')&&r.includes('page=2'))).toHaveLength(1);
 await page.getByRole('button',{name:'Tous 16',exact:true}).click();
 await page.getByRole('textbox',{name:'Rechercher un produit'}).fill('Miroir');
 await expect(page.getByText('1 produit approuvé · page 1')).toBeVisible();await expect(page.getByText('Miroir LED',{exact:true})).toBeVisible();await expect(page.getByText('Meuble TV Prestige',{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Permissions',exact:true}).click();await expect(page.getByText('Gestionnaire démo',{exact:true})).toBeVisible();
 await page.getByRole('textbox',{name:'Rechercher un utilisateur'}).fill('Alice');await expect(page.getByText('Alice Démo',{exact:true})).toBeVisible();
});
test('renew expired boost with explicit state and a date snapshot, not a toggle',async({page})=>{
 await page.setViewportSize({width:390,height:844});const {writes,records}=await setup(page);
 const expired={...records[2]};await page.getByRole('button',{name:'Gérer Miroir LED'}).click();
 await expect(page.getByRole('dialog',{name:'Configurer le boost'})).toBeVisible();
 await expect(page.getByText('Aucune demande payante ni transaction',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Renouveler le boost',exact:true}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0]).toMatchObject({enabled:true,expectedStatus:'expired',expected:{boostStartDate:expired.boostStartDate,boostEndDate:expired.boostEndDate,boostedAt:expired.boostedAt}});
 expect(new Date(writes[0].boostEndDate)>new Date()).toBe(true);
 await expect(page.getByRole('dialog',{name:'Configurer le boost'})).toHaveCount(0);
 await expect(page.locator('[data-boost-row="'+expired._id+'"]').getByText('Actif',{exact:true})).toBeVisible();
});
test('new boost selection and paid management link',async({page})=>{
 const {writes}=await setup(page);
 await page.getByRole('button',{name:'Nouveau boost',exact:true}).click();
 await page.getByRole('textbox',{name:'Rechercher un contenu à booster'}).fill('Fauteuil 0');
 await page.getByRole('button',{name:/Fauteuil 0.*Sans boost/}).click();
 await page.getByRole('checkbox',{name:'Sans date de fin (boost permanent)'}).check();
 await page.getByRole('button',{name:'Activer / programmer le boost'}).click();
 await expect.poll(()=>writes.length).toBe(1);expect(writes[0]).toMatchObject({enabled:true,expectedStatus:'none',boostEndDate:null});
 await page.getByRole('link',{name:/Demandes, tarifs et revenus/}).click();await expect(page).toHaveURL(/boost-management\?tab=requests&status=PENDING/);await expect(page.getByRole('button',{name:'Demandes',exact:true})).toBeVisible();await expect(page.getByRole('combobox',{name:'Statut des demandes'})).toHaveValue('PENDING');
});
test('delegated boost manager cannot see permissions and unavailable count is not zero',async({page})=>{
 const user={...founder,role:'user',canManageBoosts:true};const {reads}=await setup(page,{user,requestFailure:true});
 await expect(page.getByRole('button',{name:'Permissions',exact:true})).toHaveCount(0);
 await expect(page.getByText('Certains compteurs sont indisponibles.',{exact:false})).toBeVisible({timeout:15000});
 const paid=page.locator('.boost-kpi').filter({hasText:'Demandes payantes'});await expect(paid.locator('.boost-kpi-value')).toHaveText('—');
 expect(reads.some(r=>r.endsWith('/admin/boost-managers'))).toBe(false);
});

test('paid campaign is protected and old pending notification opens the correct tab', async ({page})=>{
 const {writes}=await setup(page,{paidProtected:true});
 await expect(page.getByRole('link',{name:'Gérer la demande payante de Meuble TV Prestige'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Gérer Meuble TV Prestige'})).toHaveCount(0);
 await page.getByRole('button',{name:'Nouveau boost',exact:true}).click();
 await expect(page.getByRole('button',{name:/Meuble TV Prestige.*Demande payante/})).toBeDisabled();
 expect(writes).toHaveLength(0);
 await page.goto('/admin/product-boosts?status=PENDING');
 await expect(page).toHaveURL(/boost-management\?tab=requests&status=PENDING/);
 await expect(page.getByRole('combobox',{name:'Statut des demandes'})).toHaveValue('PENDING');
});

test('scheduled shop can be cancelled only after confirming, with correct expected snapshot', async ({page})=>{
 await page.setViewportSize({width:390,height:844});const {writes}=await setup(page);
 await page.getByRole('button',{name:'Boutiques',exact:true}).click();
 await page.getByRole('button',{name:'Gérer '+shop.shopName}).click();
 await page.getByRole('button',{name:'Retirer le boost manuel'}).click();
 await expect(page.getByRole('alertdialog')).toBeVisible();
 await page.getByRole('button',{name:'Annuler',exact:true}).click();
 expect(writes).toHaveLength(0);
 await page.getByRole('button',{name:'Retirer le boost manuel'}).click();
 await page.getByRole('button',{name:'Confirmer',exact:true}).click();
 await expect.poll(()=>writes.length).toBe(1);
 expect(writes[0]).toMatchObject({enabled:false,expectedStatus:'scheduled',expected:{shopBoostStartDate:shop.shopBoostStartDate,shopBoostEndDate:shop.shopBoostEndDate,shopBoostedAt:shop.shopBoostedAt}});
 await expect(page.getByRole('button',{name:'Booster '+shop.shopName})).toBeVisible();
});
