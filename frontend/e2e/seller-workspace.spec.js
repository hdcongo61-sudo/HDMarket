import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const fixture = { _id: id, id, name: 'Oumar', role: 'user', accountType: 'shop', shopName: 'Boutique de test', slug: 'boutique-de-test', shopVerified: true };
const statuses = ['approved','approved','pending','pending','pending','rejected','disabled'];
const listings = statuses.map((status, index) => ({ _id: String(index + 1).padStart(24, '0'), status, title: `Fixture ${status} ${index}`, price: 1000, description: 'Test', category: 'Meubles', images: [], createdAt: '2026-12-27T10:00:00Z' }));
const summary = { total: 12, totalAmount: 1000000, byStatus: { confirmed: 2, ready_for_pickup: 1, picked_up_confirmed: 8, delivered: 1 }, byGroup: { prepare: 2, pickup: 9 } };
const dailySales = Array.from({ length: 14 }, (_, index) => {
  const date = new Date(); date.setUTCHours(0,0,0,0); date.setUTCDate(date.getUTCDate() - 13 + index);
  return { date: date.toISOString().slice(0,10), revenue: index === 13 ? 243000 : 1000, orders: index === 13 ? 3 : 1 };
});
async function setup(page, { failed = false, individual = false } = {}) {
  await page.addInitScript(user => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
    localStorage.setItem('qm_token', ['e30', btoa(JSON.stringify({ ...user, exp: Date.now()/1000 + 3600 })), 'fixture'].join('.'));
  }, individual ? { ...fixture, accountType:'individual', shopName: undefined, shopVerified: false } : fixture);
  const orderRequests = [];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (path.endsWith('/shops/'+id)) return route.fulfill({json:{shop:fixture}});
    if (path.endsWith('/products')) return route.fulfill({json:listings});
    const product = listings.find(p => path.endsWith('/products/'+p._id));
    if (product) return route.fulfill({json:product});
    if (path.endsWith('/orders/seller/summary')) return route.fulfill(failed ? {status:503,json:{message:'Indisponible'}} : {json:summary});
    if (path.endsWith('/orders/seller')) {
      orderRequests.push(url.searchParams.toString());
      return route.fulfill({json:{items:[],page:1,total:0,hasMore:false}});
    }
    if (path.endsWith('/quotations/seller')) return route.fulfill({json:{items:[{_id:'q1',status:'PENDING'}]}});
    if (path.endsWith('/seller-analytics-v2/overview')) return route.fulfill(failed ? {status:503,json:{message:'Indisponible'}} : {json:{dailySales}});
    return route.fulfill({json:{}});
  });
  return orderRequests;
}

test('seller home uses real payloads, direct filters, and five fixed mobile tabs', async ({ page }, testInfo) => {
  await page.setViewportSize({ width:390,height:844 });
  const orderRequests = await setup(page);
  await page.goto('/seller', {waitUntil:'domcontentloaded'});
  const nav = page.getByRole('navigation', {name:'Navigation vendeur mobile'});
  await expect(nav.getByRole('link')).toHaveCount(5);
  await expect(nav.getByRole('link', {name:'Accueil'})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('heading',{name:'Boutique de test'})).toBeVisible();
  await expect(page.getByText(/243[\s\u00a0]000/)).toBeVisible();
  await expect(page.getByRole('link',{name:/Commandes à préparer.*2/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Annonces à finaliser.*3/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Retraits à remettre.*1/})).toBeVisible();
  await expect(page.getByText('7 actions',{exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('seller-home.png')});
  const bounds = await nav.boundingBox();
  expect(bounds.y + bounds.height).toBeCloseTo(844, 0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole('link',{name:/Annonces à finaliser/}).click();
  await expect(page).toHaveURL(/\/seller\/products/);
  await expect(page.getByRole('button',{name:'En attente 3',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:/Fixture pending/})).toHaveCount(3);
  await expect(page.getByRole('heading',{name:/Fixture rejected/})).toHaveCount(0);
  await expect(nav.getByRole('link',{name:'Annonces'})).toHaveAttribute('aria-current','page');
  await page.screenshot({path:testInfo.outputPath('seller-products.png')});
  await page.getByRole('link',{name:'Détail',exact:true}).first().click();
  await expect(page).toHaveURL(/\/seller\/products\/[a-f0-9]+/);
  await expect(nav).toHaveCount(0);
  await expect(page.locator('.hd-my-sticky')).toBeVisible();
  await page.getByRole('button',{name:'Retour',exact:true}).click();
  await expect(nav).toBeVisible();

  await nav.getByRole('link',{name:'Accueil'}).click();
  await page.getByRole('link',{name:/Retraits à remettre/}).click();
  await expect(page).toHaveURL(/\/seller\/orders\/ready_for_pickup/);
  await expect.poll(()=>orderRequests.some(s=>new URLSearchParams(s).get('status')==='ready_for_pickup')).toBe(true);
  await expect(nav.getByRole('link',{name:/Commandes/})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('link',{name:'Demandes de prix',exact:true})).toBeVisible();

  await nav.getByRole('link',{name:'Croissance'}).click();
  await expect(page.getByRole('heading',{name:'Croissance',exact:true})).toBeVisible();
  await expect(page.getByText(/249[\s\u00a0]000/)).toBeVisible();
  await expect(page.getByRole('link',{name:/Codes promo/})).toHaveAttribute('href','/seller/promo-codes');
  await expect(page.getByRole('link',{name:/Social Commerce/})).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('seller-growth.png')});
  await nav.getByRole('link',{name:'Plus'}).click();
  await expect(page.getByRole('link',{name:/Voir ma boutique/}).last()).toHaveAttribute('href','/shop/boutique-de-test');
  await page.screenshot({path:testInfo.outputPath('seller-more.png')});
  await page.getByRole('button',{name:/QR code boutique/}).click();
  await expect(page.getByRole('dialog',{name:'Code QR de la boutique'})).toBeVisible();
  await expect(page.getByRole('img',{name:'Carte QR imprimable de Boutique de test'})).toBeVisible();
});

test('unavailable metrics never look like zero, and legacy dashboard is the new home', async ({ page }) => {
  await page.setViewportSize({ width:390,height:844 });
  await setup(page,{failed:true});
  await page.goto('/seller/dashboard', {waitUntil:'domcontentloaded'});
  await expect(page).toHaveURL(/\/seller$/);
  await expect(page.getByText('Données indisponibles pour cette période.')).toBeVisible();
  await expect(page.getByRole('link',{name:/Commandes à préparer.*—/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Annonces à finaliser.*3/})).toBeVisible();
});

test('desktop seller shell and individual account retain accessible routes without invented revenue', async ({ page }) => {
  await page.setViewportSize({ width:1280,height:800 });
  await setup(page,{individual:true});
  await page.goto('/seller', {waitUntil:'domcontentloaded'});
  const nav=page.getByRole('navigation',{name:'Navigation vendeur desktop'});
  await expect(nav.getByRole('link')).toHaveCount(5);
  await expect(page.getByRole('navigation',{name:'Navigation vendeur mobile'})).toBeHidden();
  await expect(page.getByText('Commandes vendeur',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'QR boutique'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Publier une annonce'})).toHaveAttribute('href','/seller/products?create=1');
  await nav.getByRole('link',{name:'Plus'}).click();
  await expect(page.getByRole('link',{name:/Assistant boutique/})).toHaveAttribute('href','/seller/assistant');
  await expect(page.getByRole('link',{name:/Retour à la marketplace/})).toHaveAttribute('href','/');
});
