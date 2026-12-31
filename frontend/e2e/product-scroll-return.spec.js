import { test, expect } from '@playwright/test';
const country = { id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const img = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="orange"/></svg>');
const seller = { _id: 'b'.repeat(24), accountType: 'shop', name: 'Boutique Démo', slug: 'shop-test' };
const makeProduct = (id,slug,title) => ({ _id: id.repeat(24), slug, title, status: 'approved', description: 'Présentation du produit. '.repeat(10), price: 140400, stock: 3, images: [img,img], category: 'meubles', user: seller });
const source = makeProduct('a','source-retour','Produit précédent');
const destination = makeProduct('d','destination-retour','Produit suivant');
const y = page => page.evaluate(() => Math.round(window.scrollY));

for (const width of [390,1280]) {
  test(`product to product navigation preserves source position at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:800});
    await page.addInitScript(() => {
      localStorage.setItem('hd_country_confirmed','true');
      localStorage.setItem('hdmarket:privacy-preference:v2',JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
    });
    await page.context().route('https://**', route => route.abort());
    await page.context().route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.includes('/countries')) return route.fulfill({json:{countries:[country],currentCountry:country,...country}});
      if (path.endsWith('/products/public/source-retour')) return route.fulfill({json:source});
      if (path.endsWith('/products/public/destination-retour')) return route.fulfill({json:destination});
      if (path.endsWith('/related')) return route.fulfill({json:path.includes(source._id) ? [destination] : [source]});
      return route.fulfill({json:{}});
    });
    await page.goto('/product/source-retour');
    const link = page.locator('a[href="/product/destination-retour"]').filter({visible:true}).first();
    await expect(link).toBeVisible({timeout:20000});
    await link.scrollIntoViewIfNeeded();
    const originalY = await y(page);
    expect(originalY).toBeGreaterThan(250);
    if (width >= 1024) {
      // Desktop recommendations intentionally open a separate tab; closing
      // that tab must leave the source product untouched.
      await expect(link).toHaveAttribute('target', '_blank');
      const popupPromise = page.waitForEvent('popup');
      await link.evaluate(el => el.click());
      const popup = await popupPromise;
      await expect(popup).toHaveURL('/product/destination-retour');
      await popup.close();
      await expect(page).toHaveURL('/product/source-retour');
      await expect.poll(()=>y(page)).toBe(originalY);
      return;
    }
    await link.evaluate(el => { el.addEventListener('click', () => {
      sessionStorage.setItem('test-scroll-origin', JSON.stringify({ y: scrollY, top: el.getBoundingClientRect().top, key: history.state?.key }));
    }, { once: true }); });
    await link.evaluate(el => el.click());
    await expect(page).toHaveURL('/product/destination-retour');
    await expect(page.getByRole('heading',{name:destination.title,exact:true}).first()).toBeVisible();
    await expect.poll(()=>y(page)).toBe(0);
    const back = page.getByRole('button',{name:'Retour',exact:true}).filter({visible:true}).first();
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).toHaveURL('/product/source-retour');
    await expect(link).toBeVisible();
    const captured = await page.evaluate(() => JSON.parse(sessionStorage.getItem('test-scroll-origin')));
    await expect.poll(()=>y(page),{timeout:12000}).toBe(Math.round(captured.y));
    await page.waitForTimeout(450);
    expect(Math.abs(await y(page) - Math.round(captured.y))).toBeLessThanOrEqual(1);
    expect(Math.abs(await link.evaluate(el => el.getBoundingClientRect().top) - captured.top)).toBeLessThan(3);
    await expect(link).toBeInViewport();
  });
}
