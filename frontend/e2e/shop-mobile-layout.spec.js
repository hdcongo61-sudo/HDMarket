import { test, expect } from '@playwright/test';

test('mobile shop preserves catalog space and all meaningful controls', async ({ page }) => {
  const shop = {
    _id: '1'.repeat(24), slug: 'layout-store', name: 'Maison & Décoration', shopName: 'Maison & Décoration',
    accountType: 'shop', shopVerified: true, ratingCount: 21, ratingAverage: 4
  };
  const country = { id: '2'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let data = {};
    if (path.includes('countries')) data = { countries: [country], currentCountry: country, country };
    if (path.includes('/shops/layout-store') || path.endsWith('/shops/' + shop._id)) {
      data = {
        shop, products: [{ _id: '3'.repeat(24), slug: 'article', title: 'Article test', category: 'Mobilier et décoration', price: 5000, status: 'approved', user: shop, images: [] }],
        catalog: { groups: [{ _id: 'Mobilier et décoration', count: 42 }], sold: 30, promoted: 1, featured: 0 },
        pagination: { page: 1, total: 42, limit: 36, pages: 1 }
      };
    }
    return route.fulfill({ json: data });
  });
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto('/shop/layout-store', { waitUntil: 'domcontentloaded' });
    const hero = page.locator('.hd-shop-hero');
    await expect(hero).toBeVisible({ timeout: 30000 });
    for (const name of [/Continuer avec Congo/, /Tout refuser/]) {
      const action = page.getByText(name).first();
      if (await action.isVisible()) await action.click();
    }
    await expect(hero.getByRole('textbox', { name: 'Rechercher dans la boutique' })).toBeVisible();
    await expect(hero.getByRole('button', { name: 'Retour' })).toBeVisible();
    await expect(hero.getByRole('button', { name: 'Code QR de la boutique' })).toBeVisible();
    await expect(hero.getByRole('button', { name: 'Partager' })).toBeVisible();
    await expect(hero.getByRole('button', { name: 'Suivre' })).toBeVisible();
    await expect(hero.getByRole('heading', { name: shop.name })).toBeVisible();
    await expect(page.locator('.hd-mobile-search-pill')).not.toBeVisible();
    const catalog = page.locator('#products');
    for (const label of [/Produits/, /Nouveautés/, /Promos/, /Avis/]) {
      const bounds = await catalog.getByRole('button', { name: label }).first().boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
    }
    const first = await catalog.getByRole('article').first().boundingBox();
    expect(first.y).toBeLessThan(480);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: '/tmp/shop-layout-' + width + '.png', scale: 'css' });
  }
});

test('shop Promos uses server promo count and filters markdowns without a coupon', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const shop={_id:'1'.repeat(24),slug:'promo-store',name:'Maison Test',shopName:'Maison Test',accountType:'shop',shopVerified:true};
  const country={id:'2'.repeat(24),code:'CG',name:'Congo',isDefault:true,currency:{code:'XAF'}};
  const normal={_id:'3'.repeat(24),slug:'regular',title:'Article ordinaire',category:'Maison',price:2000,status:'approved',user:shop,images:[]};
  const discounted={...normal,_id:'4'.repeat(24),slug:'discounted',title:'Coiffeuse en remise',price:140400,priceBeforeDiscount:180000,discount:22};
  const seen=[];
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url());
    if(url.pathname.includes('countries'))return route.fulfill({json:{countries:[country],currentCountry:country,country}});
    if(url.pathname.includes('/shops/promo-store') || url.pathname.endsWith('/shops/' + shop._id)){
      const promo=url.searchParams.get('promo')==='1';seen.push(promo);
      return route.fulfill({json:{shop,products:promo?[discounted]:[normal,discounted],catalog:{groups:[{_id:'Maison',count:2}],promoted:1,coupons:[],sold:0,featured:0},pagination:{page:1,total:promo?1:2,pages:1,limit:36}}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto('/shop/promo-store',{waitUntil:'domcontentloaded'});
  const grid=page.locator('#products');
  await expect(grid).toBeVisible({timeout:30000});
  for(const name of [/Continuer avec Congo/,/Tout refuser/]){
    const b=page.getByText(name).first(); if(await b.isVisible())await b.click();
  }
  const promos=grid.getByRole('button',{name:'Promos 1',exact:true});
  await expect(promos).toBeEnabled();
  await promos.click();
  await expect.poll(()=>seen.includes(true)).toBe(true);
  await expect(grid.getByText('Coiffeuse en remise',{exact:true}).first()).toBeVisible();
  await expect(grid.getByText('Article ordinaire',{exact:true})).toHaveCount(0);
});
