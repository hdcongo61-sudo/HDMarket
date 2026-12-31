import { test, expect } from '@playwright/test';

const founder = { _id:'a'.repeat(24), id:'a'.repeat(24), name:'Test founder', role:'founder', accountType:'person' };
const memberId = 'b'.repeat(24);
const sellerId = 'c'.repeat(24);
const requestId = 'd'.repeat(24);
const olderId = 'e'.repeat(24);
const summary = { total:128, new7d:18, shops:16, verifiedShops:12, pendingConversion:4, roleBuckets:{ user:125, admin:3 } };
const member = {id:memberId,name:'Client Exemple',role:'user',accountType:'person',email:'fixture@example.test',emailVerified:true,isActive:true,city:'Brazzaville',createdAt:'2026-12-29T10:00:00Z'};
const seller = {id:sellerId,name:'Mariama Démo',role:'user',accountType:'person',emailVerified:false,isActive:true,city:'Pointe-Noire',createdAt:'2026-12-28T08:00:00Z'};
const conversion = {_id:requestId,user:sellerId,shopName:'Boutique Exemple',status:'pending'};
const fullConversion = {...conversion,user:{_id:sellerId,name:seller.name,email:'seller@example.test'},shopAddress:'Adresse de démonstration',paymentAmount:45000,paymentStatus:'paid',operator:'PawaPay',createdAt:'2026-12-29T10:00:00Z'};
async function setup(page, { actor=founder, path='/admin/users' } = {}) {
  const reads=[], writes=[];
  const token=['e30',Buffer.from(JSON.stringify({...actor,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture'].join('.');
  await page.addInitScript(({actor,token}) => {
    localStorage.setItem('qm_user',JSON.stringify(actor)); localStorage.setItem('qm_token',token);
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  },{actor,token});
  await page.route('https://**',route=>route.abort());
  await page.route('**/api/**',route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(p.endsWith('/users/profile'))return route.fulfill({json:actor});
    if(p.endsWith('/admin/users')&&req.method()==='GET'){
      const params=Object.fromEntries(url.searchParams);
      reads.push(params);
      const pageNum=Number(params.page||1);
      const pending=params.conversion==='pending_conversion'||params.review==='attention';
      const shops=params.accountType==='shop';
      const items=params.userId?[{...member,id:params.userId,name:'Compte ciblé'}]:pending?[seller]:shops?[{...member,accountType:'shop',shopName:'Boutique Démo',shopVerified:true}]:
        pageNum>1?[{...member,id:olderId,name:'Compte plus ancien'}]:[member,seller];
      const total=params.userId?1:pending?4:shops?16:128;
      return route.fulfill({json:{items,conversionRequests:pending||(!shops&&pageNum===1)?[conversion]:[],summary,pagination:{page:pageNum,limit:15,total,pages:Math.ceil(total/15)}}});
    }
    if(p.endsWith(`/admin/shop-conversion-requests/${requestId}`)){
      reads.push({conversionDetail:requestId});
      return route.fulfill({json:fullConversion});
    }
    if(p.includes('/admin/users/')&&req.method()!=='GET'||p.includes('/admin/shop-conversion-requests/')&&req.method()!=='GET'){
      writes.push({p,method:req.method()});return route.fulfill({json:{success:true}});
    }
    if(p.endsWith('/admin/countries'))return route.fulfill({json:{items:[{_id:'1'.repeat(24),name:'Congo'}]}});
    return route.fulfill({json:{}});
  });
  await page.goto(path,{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Utilisateurs',exact:true})).toBeVisible({timeout:20000});
  await expect(page.locator('[data-admin-user]')).toHaveCount(path.includes('userId=')?1:2);
  return {reads,writes};
}
for(const width of [320,390,1280]){
  test(`directory uses real backend totals, fits ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:844}); const {reads,writes}=await setup(page);
    await expect(page.getByText('128 comptes dans le périmètre autorisé')).toBeVisible();
    await expect(page.getByText('4 demandes boutique',{exact:true})).toBeVisible();
    expect(reads[0]).toMatchObject({paginated:'true',page:'1',limit:'15'});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const bounds=await page.locator('[data-admin-user]').evaluateAll(rows=>rows.map(row=>({row:row.getBoundingClientRect().width,action:row.querySelector('button').getBoundingClientRect().height,overflow:row.scrollWidth>row.clientWidth})));
    expect(bounds.every(b=>b.action>=44&&!b.overflow),JSON.stringify(bounds)).toBe(true);
    expect(writes).toEqual([]);
    if(width===390)await page.locator('div.mx-auto.max-w-7xl').filter({has:page.getByRole('heading',{name:'Utilisateurs',exact:true})}).last().screenshot({path:'/tmp/hdmarket-admin-users-mobile.png'});
  });
}
test('server pagination, search/filter and conversion details by request are independent',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {reads,writes}=await setup(page);
  await page.getByRole('button',{name:'Suivant ›'}).click();
  await expect(page.getByText('Compte plus ancien')).toBeVisible();
  await expect.poll(()=>reads.some(r=>r.page==='2')).toBe(true);
  await page.getByRole('button',{name:'Boutiques',exact:true}).click();
  await expect(page.getByText('Boutique Démo',{exact:true})).toBeVisible();
  await expect(page.getByText('16 comptes dans le périmètre autorisé')).toBeVisible();
  await expect.poll(()=>reads.some(r=>r.accountType==='shop'&&r.page==='1')).toBe(true);
  await page.getByRole('button',{name:'Examiner les demandes boutique'}).click();
  await expect(page.getByText('Boutique Exemple',{exact:true})).toBeVisible();
  await expect.poll(()=>reads.some(r=>r.conversion==='pending_conversion'&&r.page==='1')).toBe(true);
  await page.getByRole('button',{name:'Examiner Mariama Démo'}).click();
  await expect(page.getByText('Adresse de démonstration')).toBeVisible();
  await expect.poll(()=>reads.some(r=>r.conversionDetail===requestId)).toBe(true);
  await expect(page.getByRole('button',{name:'Approuver'})).toBeVisible();
  expect(writes).toEqual([]);
});
test('scoped country admin reads a directory without account change controls',async({page})=>{
  const actor={...founder,role:'admin',adminCountryIds:['1'.repeat(24)],permissions:['manage_users','manage_sellers','lock_accounts','manage_permissions']};
  await page.setViewportSize({width:390,height:844});
  await setup(page,{actor});
  await expect(page.getByText(/Pays assigné.*Consultation/)).toBeVisible();
  await page.getByRole('button',{name:'Détails Client Exemple'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button',{name:'Suspendre le compte'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Convertir en boutique'})).toBeDisabled();
  await page.getByRole('button',{name:'Fermer la fiche utilisateur'}).click();
  await expect(page.getByRole('button',{name:'Détails Mariama Démo'})).toBeVisible();
  await page.getByRole('button',{name:'Détails Mariama Démo'}).click();
  await expect(page.getByText('Demande boutique en attente · consultation limitée.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Demande boutique',exact:true})).toHaveCount(0);
});
test('a notification opens the exact conversion even if not on current page',async({page})=>{
  await setup(page,{path:`/admin/users?shopConversionRequestId=${requestId}`});
  await expect(page.getByText('Adresse de démonstration')).toBeVisible();
});

test('linked user opens the exact account even after reactivation',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {reads,writes}=await setup(page,{path:'/admin/users?status=reactivation_pending&userId='+olderId});
  await expect(page.getByRole('dialog',{name:'Détails de Compte ciblé'})).toBeVisible();
  expect(reads.find(item=>item.userId===olderId)).toMatchObject({status:'all'});
  await page.getByRole('button',{name:'Fermer la fiche utilisateur'}).click();
  await expect(page).not.toHaveURL(/userId=/);
  expect(writes).toEqual([]);
});
