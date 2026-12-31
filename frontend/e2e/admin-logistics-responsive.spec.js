import { test, expect } from '@playwright/test';

const admin = {_id:'a'.repeat(24),id:'a'.repeat(24),name:'Founder test',role:'founder',accountType:'person'};
const id = 'b'.repeat(24);
const runtime = {enable_platform_delivery:true,enable_delivery_requests:true};
const courier={_id:id,fullName:'Livreur fictif',name:'Livreur fictif',phone:'060000000',active:true,isActive:true,stats:{delivering:1}};
const parcel={_id:id,status:'PENDING',pickup:{communeName:'Moungali',address:'Adresse de départ'},dropoff:{communeName:'Talangaï',address:'Adresse de livraison'},requesterId:{name:'Client test'},paymentMethod:'PAWAPAY',deliveryPrice:3500,createdAt:'2026-12-30T12:00:00Z'};
const screens=[
 ['delivery-requests','Demandes de livraison'],['delivery-guys','Gestion des livreurs'],['complaints','Réclamations & litiges'],['parcel-requests','Courses colis'],['buy-for-me','Acheter Pour Moi'],['delivery-pricing','Prix de livraison']
];
async function setup(page) {
 const token=['e30',Buffer.from(JSON.stringify({...admin,exp:Math.floor(Date.now()/1000)+3600})).toString('base64'),'fixture'].join('.');
 await page.addInitScript(({admin,token,runtime})=>{
  localStorage.setItem('qm_user',JSON.stringify(admin));localStorage.setItem('qm_token',token);
  localStorage.setItem('hd_public_runtime_settings',JSON.stringify(runtime));
  localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
 },{admin,token,runtime});
 await page.route('https://**',r=>r.abort());
 const calls=[];
 await page.route('**/api/**',r=>{
   const u=new URL(r.request().url()),path=u.pathname,method=r.request().method();
   calls.push({path,search:u.search,method});
   let json={};
   if(path.endsWith('/settings/public')) json={runtime,app:{}};
   else if(path.endsWith('/settings/runtime')) json={values:runtime};
   else if(path.endsWith('/users/profile')) json=admin;
   else if(path.endsWith('/admin/delivery-requests/analytics')) json={kpis:{totalRequests:18,deliveredRevenue:32000,completionRate:50},communes:[{communeName:'Moungali',cityName:'Brazzaville',requests:4,delivered:2,revenueDelivered:15000,slaBreaches:1}]};
   else if(path.endsWith('/admin/delivery-requests')) json={items:[],total:0,totalPages:1};
   else if(path.endsWith('/admin/delivery-guys')) json={items:[courier],total:23,totalPages:2};
   else if(path.endsWith('/admin/delivery-guy-applications')) json={applications:[]};
   else if(path.endsWith('/admin/delivery-managers')) json={managers:[]};
   else if(path.endsWith('/disputes/admin')) json=[];
   else if(path.endsWith('/parcels/admin/list')) json={items:[parcel],totalPages:2};
   else if(path.endsWith('/parcels/admin/stats')) json={total:18,pending:4,accepted:3,inProgress:2,delivered:8,canceled:1,totalRevenue:30000,totalCommission:3000,totalCourierEarnings:27000};
   else if(path.endsWith('/buy-for-me/admin/config')) json={enabled:true,serviceCommissionPercent:5};
   else if(path.endsWith('/buy-for-me/admin/stats')) json={totalOrders:25,revenue:50000};
   else if(path.endsWith('/buy-for-me/admin/orders')) json={items:[{_id:id,status:'SHOPPING',preferredStore:'Magasin fictif',pricing:{total:25000}}]};
   else if(path.endsWith('/buy-for-me/admin/disputes')) json={items:[{_id:id,status:'OPEN',reason:'Article manquant',orderId:{_id:id}}]};
   else if(path.endsWith('/buy-for-me/admin/transfers')) json={items:[{_id:id,orderId:id,status:'PROCESSING',type:'REFUND',amount:2000}]};
   else if(path.endsWith('/admin/config/runtime')) json={items:[{key:'parcel_delivery_base_price',value:500}]};
   else if(path.endsWith('/admin/communes')||path.endsWith('/admin/cities')||path.endsWith('/delivery-pricing/admin/zones')) json=[];
   return r.fulfill({json});
 });
 return calls;
}
for(const width of [320,390,1366]) for(const [route,title] of screens) {
 test(`${route}: actionable and responsive at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  const calls=await setup(page);
  await page.goto('/admin/'+route,{waitUntil:'domcontentloaded'});
  const screen=page.locator('[data-admin-ops="'+route+'"]');
  await expect(screen.getByRole('heading',{name:title,exact:true})).toBeVisible({timeout:20000});
  if(route==='delivery-requests'){
    expect(calls.filter(c=>c.path.endsWith('/admin/delivery-requests/analytics'))).toHaveLength(0);
    await screen.getByText('Statistiques de livraison',{exact:true}).click();
    await expect(screen.getByText('Moungali',{exact:true})).toBeVisible();
    await screen.getByRole('navigation',{name:'Statut des demandes'}).getByRole('button',{name:'En attente'}).click();
    await expect.poll(()=>calls.some(c=>c.path.endsWith('/admin/delivery-requests')&&c.search.includes('PENDING'))).toBeTruthy();
  } else if(route==='delivery-guys'){
    await expect(screen.getByText('Livreur fictif',{exact:true})).toBeVisible();
    expect(calls.filter(c=>c.path.endsWith('/admin/delivery-managers'))).toHaveLength(0);
    await screen.getByRole('navigation',{name:'Gestion des livreurs'}).getByRole('button',{name:'Candidatures'}).click();
    await expect(screen.getByText('Aucune candidature en attente.')).toBeVisible();
  } else if(route==='complaints'){
    await screen.getByRole('button',{name:'En revue',exact:true}).click();
    await expect.poll(()=>calls.some(c=>c.path.endsWith('/disputes/admin')&&c.search.includes('UNDER_REVIEW'))).toBeTruthy();
  } else if(route==='parcel-requests'){
    await screen.getByText('Moungali → Talangaï',{exact:true}).click();
    await expect(screen.getByText('Adresse de départ',{exact:false})).toBeVisible();
    await screen.getByRole('navigation',{name:'Statut des courses'}).getByRole('button',{name:'En attente'}).click();
    await expect.poll(()=>calls.some(c=>c.path.endsWith('/parcels/admin/list')&&c.search.includes('PENDING'))).toBeTruthy();
  } else if(route==='buy-for-me'){
    await expect(screen.getByText(/Magasin fictif/)).toBeVisible();
    await screen.getByRole('navigation').getByRole('button',{name:'Litiges'}).click();
    await expect(screen.getByText('Article manquant')).toBeVisible();
    await screen.getByRole('navigation').getByRole('button',{name:'Transferts'}).click();
    await expect(screen.getByText(/Un transfert est confirmé uniquement/)).toBeVisible();
    await expect(screen.getByRole('button',{name:'Vérifier / relancer'})).toBeVisible();
  } else if(route==='delivery-pricing'){
    await screen.getByLabel('Réglage à consulter').selectOption('general');
    await expect(screen.getByText('Tarifs colis (course à la demande)',{exact:true})).toBeVisible();
    await expect(screen.getByRole('spinbutton',{name:/^Prix de base/})).toHaveValue('500');
  }
  expect(await screen.evaluate(el=>({document:document.documentElement.scrollWidth-innerWidth,screen:el.scrollWidth-el.clientWidth}))).toEqual({document:0,screen:0});
  expect(calls.filter(c=>['POST','PATCH','DELETE','PUT'].includes(c.method)&&/(delivery-requests|delivery-guys|disputes\/admin|parcels\/admin|buy-for-me\/admin|delivery-pricing\/admin)/.test(c.path))).toEqual([]);
 });
}
