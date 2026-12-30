import { test, expect } from '@playwright/test';
const customer = 'a'.repeat(24), orderId='b'.repeat(24), productId='c'.repeat(24), shopId='d'.repeat(24);
const user={ _id:customer,id:customer,name:'Client test',role:'user',accountType:'person' };
const country={ id:'e'.repeat(24),code:'CG',name:'Congo',isDefault:true,currency:{code:'XAF'} };
test.use({viewport:{width:390,height:844}});

test('order review follows server-gated eligibility instead of accepting unpaid orders',async({page})=>{
  let eligible=false;
  const token=['e30',Buffer.from(JSON.stringify({...user, exp:Math.floor(Date.now()/1000)+3600})).toString('base64'),'fixture'].join('.');
  await page.addInitScript(({user,token})=>{
    localStorage.setItem('qm_user',JSON.stringify(user)); localStorage.setItem('qm_token',token);
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  },{user,token});
  await page.route('https://**',r=>r.abort());
  await page.route('**/api/**',r=>{
    const path=new URL(r.request().url()).pathname;
    if(path.includes('/countries')) return r.fulfill({json:{countries:[country],currentCountry:country,...country}});
    if(path.endsWith('/orders/'+orderId+'/review')) return r.fulfill({json:{orderId,status:eligible?'completed':'delivery_proof_submitted',eligible,reviewState:{status:'PENDING'},items:[{productId,title:'Table test',quantity:1,unitPrice:10000,lineTotal:10000,slug:'table-test',shopId,shopSlug:'boutique-test',shopName:'Boutique test'}]}});
    return r.fulfill({json:{}});
  });
  await page.goto('/orders/'+orderId+'/review');
  await expect(page.getByText('Vous pourrez laisser un avis vérifié', {exact:false})).toBeVisible();
  await expect(page.getByRole('button',{name:'Soumettre mon avis'})).toHaveCount(0);
  eligible=true;
  await page.reload();
  await expect(page.getByRole('button',{name:'Noter 4 sur 5'})).toBeVisible();
  await page.getByRole('button',{name:'Noter 4 sur 5'}).click();
  await expect(page.getByRole('button',{name:'Noter 4 sur 5'})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('link',{name:'Avis sur Boutique test'})).toHaveAttribute('href','/shop/boutique-test#reviews');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
});

test('public product shows only authoritative verified review badges and honest unknown fulfilment terms',async({page})=>{
  const product={ _id:productId,slug:'table-test',title:'Table test',description:'Description',price:10000, stock:4,status:'approved',images:[],category:'meubles',deliveryAvailable:false,pickupAvailable:true,user:{_id:shopId,accountType:'shop',name:'Boutique test',slug:'boutique-test'}};
  const comments=[{_id:'1'.repeat(24),message:'Commentaire vérifié',user:{_id:customer,name:'Client vérifié'},verifiedPurchase:true,createdAt:'2026-12-30T09:00:00Z'},{_id:'2'.repeat(24),message:'Commentaire historique',user:{_id:'f'.repeat(24),name:'Client historique'},verifiedPurchase:false,createdAt:'2026-12-30T10:00:00Z'}];
  await page.addInitScript(()=>{
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  });
  await page.route('https://**',r=>r.abort());
  await page.route('**/api/**',r=>{
    const path=new URL(r.request().url()).pathname;
    if(path.includes('/countries')) return r.fulfill({json:{countries:[country],currentCountry:country,...country}});
    if(path.endsWith('/products/public/table-test')) return r.fulfill({json:product});
    if(path.includes('/comments')) return r.fulfill({json:comments});
    return r.fulfill({json:{}});
  });
  await page.goto('/product/table-test#reviews');
  await expect(page.getByText('Commentaire vérifié',{exact:true}).filter({visible:true}).first()).toBeVisible();
  await expect(page.getByText('Achat vérifié',{exact:true}).filter({visible:true}).first()).toBeVisible();
  await expect(page.getByText('Commentaire historique',{exact:true}).filter({visible:true}).first()).toBeVisible();
  expect(await page.getByText('Client historique',{exact:true}).evaluateAll(nodes=>nodes.every(n=>!n.parentElement.textContent.includes('Achat vérifié')))).toBe(true);
  await page.goto('/product/table-test');
  await expect(page.getByText('Retrait en boutique uniquement',{exact:false}).filter({visible:true}).first()).toBeVisible();
  await expect(page.getByText('Créneau de retrait à confirmer avec le vendeur',{exact:false}).filter({visible:true}).first()).toBeVisible();
  await expect(page.getByText('Conditions de retour non précisées par le vendeur',{exact:false}).filter({visible:true}).first()).toBeVisible();
});
