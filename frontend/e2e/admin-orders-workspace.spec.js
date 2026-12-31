import { test, expect } from '@playwright/test';

const founder = { _id:'a'.repeat(24), id:'a'.repeat(24), name:'Founder test', role:'founder', accountType:'person' };
const id = 'b'.repeat(24);
const target = {
  _id:id, status:'confirmed', deliveryMode:'DELIVERY', fulfillmentMethod:'DELIVERY',
  paymentStatus:'PAID_FULL', paymentType:'full', totalAmount:45000, paidAmount:45000,
  createdAt:'2026-12-28T12:00:00Z',
  trackingNote:'Préparer soigneusement',
  items:[{ quantity:1, snapshot:{ title:'Meuble test', shopName:'Boutique exemple', price:45000 } }],
  customer:{ name:'Client test', phone:'+242000000000' }
};
const pickup = { ...target, _id:'d'.repeat(24), status:'ready_for_pickup', deliveryMode:'PICKUP', fulfillmentMethod:'STORE_PICKUP', paymentStatus:'PARTIAL', paidAmount:20000, totalAmount:85000, items:[{quantity:1,snapshot:{title:'Table de test',shopName:'Boutique locale',price:85000}}] };
const incident = { ...target, _id:'c'.repeat(24), status:'dispute_opened', paymentStatus:'PARTIAL', delayStatus:'delayed', totalAmount:30000 };
const stats = { total:120, statusCounts:{pending:100,confirmed:6,dispute_opened:2}, queueCounts:{new:100,prepare:6,delivery:3,to_process:106,in_progress:3,finished:9,incidents:2} };

async function setup(page,width) {
  await page.setViewportSize({width,height:900});
  const token = ['e30', Buffer.from(JSON.stringify({ ...founder, exp:Math.floor(Date.now()/1000)+3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({founder,token})=>{
    localStorage.setItem('qm_user',JSON.stringify(founder)); localStorage.setItem('qm_token',token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version:'2026-09-20', savedAt:Date.now(), analytics:false, diagnostics:false }));
    localStorage.setItem('hd_country_confirmed','true');
  },{founder,token});
  await page.route('https://**',r=>r.abort());
  const reads = {lists:[], stats:[], customers:0, products:0, drivers:0, patches:[]};
  await page.route('**/api/**', async route=>{
    const request=route.request(), url=new URL(request.url()), path=url.pathname;
    if (path.endsWith('/users/profile')) return route.fulfill({json:founder});
    if (path.endsWith('/orders/admin/stats')) { reads.stats.push(Object.fromEntries(url.searchParams)); return route.fulfill({json:stats}); }
    if (path.endsWith('/orders/admin/customers')) { reads.customers++; return route.fulfill({json:[target.customer]}); }
    if (path.endsWith('/orders/admin/products')) { reads.products++; return route.fulfill({json:[]}); }
    if (path.endsWith('/admin/delivery-guys')) { reads.drivers++; return route.fulfill({json:[]}); }
    if (path.endsWith('/orders/admin/' + id) && request.method()==='PATCH') {
      const body=request.postDataJSON(); reads.patches.push(body);
      return route.fulfill({json:{...target,...body}});
    }
    if (path.endsWith('/orders/admin')) {
      const q=Object.fromEntries(url.searchParams); reads.lists.push(q);
      if(q.orderId) return route.fulfill({json:{items:[q.orderId===incident._id?incident:target],total:1,page:1,totalPages:1}});
      return route.fulfill({json:{items:q.statusGroup==='incidents'?[incident]:[target,pickup],total:q.statusGroup==='incidents'?2:106,page:Number(q.page||1),totalPages:q.statusGroup==='incidents'?1:9}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto('/admin/orders',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Commandes',exact:true})).toBeVisible({timeout:20000});
  await expect(page.locator('[data-admin-order-row]')).toHaveCount(2);
  return reads;
}
for(const width of [320,390,1366]) {
  test(`orders workspace shows independently scoped queue counts and compact records at ${width}px`, async({page})=>{
    const reads=await setup(page,width);
    await expect(page.getByRole('region',{name:'Indicateurs de commandes'}).getByText('100',{exact:true})).toBeVisible();
    await expect(page.getByText('2 commande(s) nécessitent une attention')).toBeVisible();
    await expect(page.locator('[data-admin-order-row]').getByText('Paiement intégral')).toBeVisible();
    await expect(page.locator('[data-admin-order-row]').getByText('Prête au retrait')).toBeVisible();
    await expect(page.locator('[data-admin-order-row]').getByText('Confirmée',{exact:true})).toBeVisible();
    expect(reads.lists.at(-1).statusGroup).toBe('to_process');
    expect(reads.stats.every(v=>!v.status&&!v.statusGroup)).toBe(true);
    expect([reads.customers, reads.products, reads.drivers]).toEqual([0,0,0]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const heights=await page.locator('[data-admin-orders-workspace] button').evaluateAll(buttons=>buttons.map(button=>button.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(43.5);
    if (width===390) await page.locator('[data-admin-orders-workspace]').screenshot({path:'/tmp/hdmarket-admin-orders-workspace.png'});
    // Click real incident action, not a raw pseudo-status.
    await page.getByRole('button',{name:'Voir', exact:true}).click();
    await expect(page.locator('[data-admin-order-row]').getByText('Paiement partiel')).toBeVisible();
    expect(reads.lists.at(-1).statusGroup).toBe('incidents');
    await expect(page.getByRole('region',{name:'Indicateurs de commandes'}).getByText('100',{exact:true})).toBeVisible();
  });
}
test('details are read on demand and notes only write after explicit save; create pickers load lazily', async({page})=>{
  const reads=await setup(page,390);
  await expect(page.getByRole('button',{name:'Ouvrir commande #BBBBBB'})).toBeVisible();
  await page.getByRole('button',{name:'Ouvrir commande #BBBBBB'}).click();
  await expect(page.getByRole('textbox',{name:'Note de suivi'})).toHaveValue('Préparer soigneusement');
  expect(reads.lists.at(-1).orderId).toBe(id);
  await page.getByRole('textbox',{name:'Note de suivi'}).fill('Nouvelle note');
  expect(reads.patches).toHaveLength(0);
  await page.getByRole('button',{name:'Enregistrer la note'}).click();
  await expect.poll(()=>reads.patches.length).toBe(1);
  expect(reads.patches[0]).toEqual({trackingNote:'Nouvelle note'});
  await page.getByRole('button',{name:'Fermer aperçu commande'}).click();
  await page.getByRole('button',{name:'Créer une commande'}).click();
  await expect.poll(()=>reads.customers).toBeGreaterThan(0);
  await expect.poll(()=>reads.products).toBeGreaterThan(0);
  expect(reads.drivers).toBe(0);
});
