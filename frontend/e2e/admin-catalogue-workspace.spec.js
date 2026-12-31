import { test, expect } from '@playwright/test';
const founder = {_id:'a'.repeat(24),id:'a'.repeat(24),name:'Founder test',role:'founder',accountType:'person'};
const product={_id:'b'.repeat(24), title:'Table de test',slug:'table-de-test',category:'Meubles',price:35000,status:'pending',certified:false,user:{shopName:'Boutique test'}};
const video={_id:'c'.repeat(24),product,seller:product.user,status:'pending',caption:'Vidéo de démonstration',videoUrl:'/fixture.mp4',counters:{views:18,productClicks:3}};
const tag={_id:'d'.repeat(24),name:'Décoration test',slug:'decoration-test',type:'seller',status:'draft',visibility:'public',usageCount:4};
async function setup(page,width,path) {
  await page.setViewportSize({width,height:900});
  const token=['e30',Buffer.from(JSON.stringify({...founder,exp:Math.floor(Date.now()/1000)+3600})).toString('base64'),'fixture'].join('.');
  await page.addInitScript(({founder,token})=>{
    localStorage.setItem('qm_user',JSON.stringify(founder)); localStorage.setItem('qm_token',token);
    localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
    localStorage.setItem('hd_country_confirmed','true');
  },{founder,token});
  await page.route('https://**',r=>r.abort());
  const reads={managers:0,analytics:0,reports:0,tagAnalytics:0,tagCategories:0,patches:0,productReads:[]};
  await page.route('**/api/**',async route=>{
    const u=new URL(route.request().url()),p=u.pathname;
    if(route.request().method()==='PATCH') reads.patches++;
    if(p.endsWith('/users/profile')) return route.fulfill({json:founder});
    if(p.includes('/settings/')) return route.fulfill({json:{featureFlags:{product_videos:true}}});
    if(p.endsWith('/admin/products')) {reads.productReads.push(Object.fromEntries(u.searchParams));return route.fulfill({json:{items:[u.searchParams.get('productId')?{...product,status:'approved'}:product],pagination:{total:u.searchParams.get('productId')?1:u.searchParams.get('status')?3:42,pages:1},stats:{totalProducts:42,statusCounts:{pending:3,approved:30,disabled:9},certifiedCount:12,uncertifiedCount:30}}});}
    if(p.endsWith('/admin/product-managers')) {reads.managers++;return route.fulfill({json:{managers:[]}});}
    if(p.endsWith('/product-videos/admin')) return route.fulfill({json:{items:[video],total:3,pages:1}});
    if(p.endsWith('/product-videos/admin/analytics')) {reads.analytics++;return route.fulfill({json:{videos:11,pending:3,reports:7,views:100}});}
    if(p.endsWith('/product-videos/admin/reports')) {reads.reports++;return route.fulfill({json:{items:[]}});}
    if(p.endsWith('/tags/admin/all')) return route.fulfill({json:{items:[tag],pagination:{total:1,pages:1}}});
    if(p.endsWith('/tags/admin/analytics')) {reads.tagAnalytics++;return route.fulfill({json:{totals:{tags:20,usage:4},trending:[]}});}
    if(p.endsWith('/tags/categories')) {reads.tagCategories++;return route.fulfill({json:[]});}
    return route.fulfill({json:{}});
  });
  await page.goto(path,{waitUntil:'domcontentloaded'});
  return reads;
}
for (const width of [320,390,1366]){
  test(`products global counts, filters and lazy manager access ${width}px`,async({page})=>{
    const reads=await setup(page,width,'/admin/products');
    const shell=page.locator('[data-admin-ops="products"]');
    await expect(shell.getByRole('heading',{name:product.title})).toBeVisible({timeout:20000});
    expect(reads.managers).toBe(0);
    await shell.getByRole('button',{name:'Voir les annonces'}).click();
    await expect(shell.getByText('3 résultat(s) pour les filtres actuels')).toBeVisible();
    await expect(shell.locator('.admin-ops-metric').getByText('42',{exact:true})).toBeVisible();
    await shell.getByRole('button',{name:'Filtres avancés'}).click();
    await expect(shell.getByRole('combobox').first()).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await shell.getByRole('button',{name:'Accès gestion'}).click();
    await expect.poll(()=>reads.managers).toBeGreaterThan(0);
    expect(reads.patches).toBe(0);
  });
  test(`video preview and lazy performance/report tabs ${width}px`,async({page})=>{
    const reads=await setup(page,width,'/admin/videos');
    const shell=page.locator('[data-admin-ops="videos"]');
    await expect(shell.getByRole('heading',{name:product.title})).toBeVisible({timeout:20000});
    expect([reads.analytics,reads.reports]).toEqual([0,0]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await shell.getByRole('button',{name:'Détails',exact:true}).click();
    await expect(page.locator('video')).toHaveAttribute('src','/fixture.mp4');
    expect(reads.patches).toBe(0);
    await page.keyboard.press('Escape');
    await shell.getByRole('button',{name:'Performance',exact:true}).click();
    await expect.poll(()=>reads.analytics).toBeGreaterThan(0);
    expect(reads.reports).toBe(0);
  });
  test(`tag mobile list and lazy performance ${width}px`,async({page})=>{
    const reads=await setup(page,width,'/admin/tags');
    const shell=page.locator('[data-admin-ops="tags"]');
    await expect(shell.getByRole('heading',{name:tag.name})).toBeVisible({timeout:20000});
    expect(reads.tagAnalytics).toBe(0);
    await expect(shell.getByRole('button',{name:'Approuver',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await shell.getByRole('button',{name:'Performance',exact:true}).click();
    await expect.poll(()=>reads.tagAnalytics).toBeGreaterThan(0);
    await expect(shell.getByText('20',{exact:true})).toBeVisible();
  });
}

test('old moderation link opens the actual approved product and can return to pending queue',async({page})=>{
 const reads=await setup(page,390,'/admin/products?status=pending&productId='+product._id);
 await expect(page.getByRole('dialog',{name:'Détail produit'})).toBeVisible({timeout:20000});
 expect(reads.productReads.find(item=>item.productId===product._id)).not.toHaveProperty('status');
 await page.getByRole('dialog',{name:'Détail produit'}).getByRole('button',{name:/Fermer/}).first().click();
 await expect(page).not.toHaveURL(/productId=/);
 await expect.poll(()=>reads.productReads.some(item=>item.status==='pending'&&!item.productId)).toBe(true);
 expect(reads.patches).toBe(0);
});
