import { test, expect } from '@playwright/test';
const founder={_id:'a'.repeat(24),id:'a'.repeat(24),name:'Fondateur de test',role:'founder',accountType:'person'};
const checkout={_id:'b'.repeat(24),checkoutId:'checkout-example-1',user:{name:'Client Exemple',phone:'000000000'},amount:45000,currency:'XAF',status:'COMPLETED',paymentState:'CONFIRMED',autoValidationState:'FAILED',autoValidationError:'Échec de démonstration',purpose:'CHECKOUT_FUNDING',createdAt:'2026-12-29T10:00:00Z'};
const waiting={...checkout,_id:'c'.repeat(24),checkoutId:'checkout-pending',currency:'USD',amount:35,status:'PROCESSING',paymentState:'PROCESSING',autoValidationState:'PENDING'};
const payment=i=>({_id:'pay'+i,product:{title:'Annonce Exemple '+i,currency:'XAF',price:100000,images:[]},user:{name:'Boutique Démo'},amountPaid:3000,amount:3000,currency:'XAF',status:'waiting',operator:'MTN_MONEY',transactionNumber:'transaction-demo-'+i,submittedAt:'2026-12-30T11:00:00Z'});
async function setup(page,path){
 const reads=[],writes=[];
 const token=['e30',Buffer.from(JSON.stringify({...founder,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture'].join('.');
 await page.addInitScript(({founder,token})=>{
  localStorage.setItem('qm_user',JSON.stringify(founder));localStorage.setItem('qm_token',token);localStorage.setItem('hd_country_confirmed','true');
  localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
 },{founder,token});
 await page.route('https://**',r=>r.abort());
 await page.route('**/api/**',r=>{
  let req=r.request(),url=new URL(req.url()),p=url.pathname,params=url.searchParams;
  if(p.endsWith('/users/profile'))return r.fulfill({json:founder});
  if(p.endsWith('/payments/pawapay/admin/overview')){
    reads.push({p,params:Object.fromEntries(params)});
    const queue=params.get('queue'),pageNum=Number(params.get('page')||1);
    const items=queue==='failed'?[checkout]:queue==='stuck'?[waiting]:[checkout,waiting];
    return r.fulfill({json:{items,pagination:{page:pageNum,limit:15,total:queue==='failed'?73:queue==='stuck'?3:120,pages:queue==='failed'?5:queue==='stuck'?1:8},queueCounts:{failed:73,stuck:3,recent:120},completed:{count:85,total:null,amounts:[{currency:'XAF',amount:45000},{currency:'USD',amount:52}]},outstandingBalance:{count:2,total:18000,amounts:[{currency:'XAF',amount:18000}]},statusCounts:{COMPLETED:{count:85},PROCESSING:{count:3}}}});
  }
  if(p.endsWith('/payments/admin')&&req.method()==='GET'){reads.push({p});return r.fulfill({json:Array.from({length:17},(_,i)=>payment(i))});}
  if(p.endsWith('/admin/payment-verifiers')){reads.push({p});return r.fulfill({json:{verifiers:[]}});}
  if(p.endsWith('/admin/users'))return r.fulfill({json:[{id:'d'.repeat(24),name:'Utilisateur Démo',role:'user',email:'member@example.test'}]});
  if(req.method()!=='GET'){writes.push({p,method:req.method()});return r.fulfill({json:{success:true}});}
  return r.fulfill({json:{}});
 });
 await page.goto(path,{waitUntil:'domcontentloaded'});
 return {reads,writes};
}
for(const width of [320,390,1366]){
 test('PawaPay compact queue fits '+width+'px and displays real counts',async({page})=>{
  await page.setViewportSize({width,height:844});const {writes}=await setup(page,'/admin/pawapay');
  const screen=page.locator('[data-admin-ops="pawapay"]');
  await expect(screen.getByRole('heading',{name:'Centre PawaPay'})).toBeVisible({timeout:20000});
  await expect(screen.getByText('73 finalisation(s) à examiner')).toBeVisible();
  await expect(screen.getByText(/52 USD/)).toBeVisible();
  await expect(screen.locator('[data-pawapay-row="checkout-example-1"]').getByText('Paiement confirmé',{exact:true})).toBeVisible();
  await expect(screen.locator('[data-pawapay-row="checkout-example-1"]').getByText('Finalisation échouée',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(writes).toHaveLength(0);
 });
 test('Payment verification compact queue fits '+width+'px without verifier boot fetch',async({page})=>{
  await page.setViewportSize({width,height:844});const {reads,writes}=await setup(page,'/admin/payment-verification');
  const screen=page.locator('[data-admin-ops="payment-verification"]');
  await expect(screen.getByRole('heading',{name:'Vérification des paiements'})).toBeVisible({timeout:20000});
  await expect(screen.locator('[data-payment-row]')).toHaveCount(15);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(reads.some(r=>r.p.endsWith('/admin/payment-verifiers'))).toBe(false);
  expect(writes).toHaveLength(0);
 });
}
test('PawaPay review paginates failure queue and explicit cancelled confirmation does not write',async({page})=>{
 const {reads,writes}=await setup(page,'/admin/pawapay');
 const screen=page.locator('[data-admin-ops="pawapay"]');
 await expect(screen.getByText('73 finalisation(s) à examiner')).toBeVisible({timeout:20000});
 await screen.getByRole('button',{name:'Examiner',exact:true}).click();
 await expect.poll(()=>reads.some(r=>r.params?.queue==='failed')).toBe(true);
 await screen.getByRole('button',{name:'Suivant'}).click();
 await expect.poll(()=>reads.some(r=>r.params?.queue==='failed'&&r.params?.page==='2')).toBe(true);
 await screen.getByRole('button',{name:'Détails du paiement checkout-example-1'}).click();
 await page.getByRole('button',{name:'Relancer la finalisation'}).click();
 await expect(page.getByRole('alertdialog')).toBeVisible();
 await page.getByRole('button',{name:'Annuler',exact:true}).click();
 expect(writes).toHaveLength(0);
});
test('Payment verification details and lazy verifier panel retain explicit confirmation',async({page})=>{
 const {reads,writes}=await setup(page,'/admin/payment-verification');
 const screen=page.locator('[data-admin-ops="payment-verification"]');
 await expect(screen.locator('[data-payment-row]')).toHaveCount(15,{timeout:20000});
 await screen.getByRole('button',{name:'Suivant'}).click();
 await expect(screen.locator('[data-payment-row]')).toHaveCount(2);
 await screen.locator('[data-payment-row]').first().getByRole('button').first().click();
 await screen.getByRole('button',{name:'Valider',exact:true}).click();await expect(page.getByRole('alertdialog')).toBeVisible();
 await page.getByRole('button',{name:'Annuler',exact:true}).click();expect(writes).toHaveLength(0);
 await screen.getByRole('button',{name:'Vérificateurs',exact:true}).click();
 await expect.poll(()=>reads.some(r=>r.p.endsWith('/admin/payment-verifiers'))).toBe(true);
 await expect(screen.getByRole('heading',{name:'Ajouter un vérificateur'})).toBeVisible();
 expect(writes).toHaveLength(0);
});
