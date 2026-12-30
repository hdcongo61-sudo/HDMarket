import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const userBase = { _id: id, id, name: 'Oumar', role: 'user', accountType: 'shop', shopName: 'Nouvelle boutique', shopAddress: 'Rue Lénine, Brazzaville', shopDescription: 'Meubles et décoration', shopLogo: '/logo.png', slug: 'nouvelle-boutique', city: 'Brazzaville', shopVerified: false };
const pending = { _id: 'b'.repeat(24), user: id, status: 'pending', title: 'Ma première annonce', price: 15000, category: 'Meubles', description: 'Annonce de démonstration', images: [] };

async function setup(page, { userPatch = {}, count = 0, products = [], unavailable = false } = {}) {
  const user = { ...userBase, ...userPatch };
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now()/1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  }, { user, token });
  const calls = { shop: 0, products: 0, setCount: next => { count = next; } };
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/users/profile')) return route.fulfill({ json: user });
    if (path.endsWith('/settings/public')) return route.fulfill({ json: { featureFlags: { product_videos: false } } });
    if (path.endsWith('/shops/' + id)) {
      calls.shop++;
      return route.fulfill(unavailable ? {status:404,json:{message:'Boutique introuvable'}} : {json:{ shop:{ ...user, productCount: count }, products: [], pagination: { total: count } }});
    }
    if (path.endsWith('/products')) { calls.products++; return route.fulfill({ json: products }); }
    if (path.endsWith('/orders/seller/summary')) return route.fulfill({json:{total:0,byStatus:{},byGroup:{}}});
    if (path.endsWith('/orders/seller')) return route.fulfill({json:{items:[],page:1,total:0,hasMore:false}});
    if (path.endsWith('/quotations/seller')) return route.fulfill({json:{items:[]}});
    if (path.endsWith('/seller-analytics-v2/overview')) return route.fulfill({json:{dailySales:[]}});
    return route.fulfill({ json:{} });
  });
  return calls;
}

const checklist = page => page.getByRole('region', { name:'Démarrage de votre boutique' });

for (const width of [320,390,1280]) test(`new unverified shop tracks two saved steps and starts first listing (${width}px)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  const calls = await setup(page);
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  const panel = checklist(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('progressbar')).toHaveAttribute('value','2');
  await expect(panel.getByText('Titre, photos, catégorie et prix, puis validation.')).toBeVisible();
  await expect(panel.getByRole('link',{name:'Créer la première annonce'})).toHaveAttribute('href','/seller/products?create=1');
  await expect(panel.getByRole('button',{name:'Préparer mon QR'})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  // No dedicated setup API or duplicated seller resource fetches.
  expect(calls.shop).toBe(1);
  expect(calls.products).toBe(1);
  await panel.getByRole('link',{name:'Créer la première annonce'}).click();
  await expect(page).toHaveURL(/\/seller\/products/);
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('pending first listing directs to the exact pending filter and remembered setup collapse', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page,{products:[pending]});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  const panel=checklist(page);
  await expect(panel.getByText(/attend sa finalisation/)).toBeVisible();
  await panel.getByRole('button',{name:/Démarrer ma boutique/}).click();
  await expect(panel.getByRole('button',{name:/Démarrer ma boutique/})).toHaveAttribute('aria-expanded','false');
  const nav=page.getByRole('navigation',{name:'Navigation vendeur mobile'});
  await nav.getByRole('link',{name:'Plus'}).click();
  await nav.getByRole('link',{name:'Accueil'}).click();
  await expect(panel.getByRole('button',{name:/Démarrer ma boutique/})).toHaveAttribute('aria-expanded','false');
  await panel.getByRole('button',{name:/Démarrer ma boutique/}).click();
  await panel.getByRole('link',{name:'Suivre', exact:true}).click();
  await expect(page.getByRole('button',{name:'En attente 1',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Ma première annonce'})).toBeVisible();
});

test('profile actions reach real shop form and logo section, from the seller route', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page,{userPatch:{shopLogo:'',shopDescription:''}});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  const panel=checklist(page);
  await panel.getByRole('link',{name:'Compléter',exact:true}).click();
  await expect(page).toHaveURL(/\/profile#profile-shop-information$/);
  const info=page.locator('#profile-shop-information');
  await expect(info.getByRole('heading',{name:'Informations de la boutique'})).toBeInViewport({ratio:0.1});
  await page.goBack();
  await panel.getByRole('link',{name:'Ajouter le logo',exact:true}).click();
  await expect(page).toHaveURL(/\/profile#profile-shop-visuals$/);
  await expect(page.locator('#profile-shop-visuals').getByText('Logo de la boutique',{exact:true})).toBeInViewport({ratio:0.1});
});

test('actual public catalog opens existing QR modal while optional profile setup remains', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page,{userPatch:{shopLogo:''},count:1});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  const panel=checklist(page);
  await panel.getByRole('button',{name:'Préparer mon QR'}).click();
  const modal=page.getByRole('dialog',{name:'Code QR de la boutique'});
  await expect(modal).toBeVisible();
  await expect(modal.getByRole('link',{name:/hdmarket.store\/shop\/nouvelle-boutique/})).toHaveAttribute('href','https://www.hdmarket.store/shop/nouvelle-boutique');
  await expect(modal.getByRole('button',{name:'Télécharger la carte A6 (PDF)'})).toBeVisible();
});

test('established shops keep original workspace uncluttered', async ({ page }) => {
  await setup(page,{count:2});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'QR boutique',exact:true})).toBeVisible();
  await expect(checklist(page)).toHaveCount(0);
});

test('first published listing collapses completed setup to a dismissible QR action', async ({ page }) => {
  await page.setViewportSize({ width:390,height:844 });
  await setup(page,{count:1});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  const ready=page.getByRole('region',{name:'Catalogue prêt à partager'});
  await expect(ready).toBeVisible();
  await expect(checklist(page)).toHaveCount(0);
  await ready.getByRole('button',{name:'Masquer le conseil QR'}).click();
  await expect(ready).toHaveCount(0);
  const nav=page.getByRole('navigation',{name:'Navigation vendeur mobile'});
  await nav.getByRole('link',{name:'Plus'}).click();
  await nav.getByRole('link',{name:'Accueil'}).click();
  await expect(ready).toHaveCount(0);
  await expect(page.getByRole('button',{name:'QR boutique',exact:true})).toBeVisible();
});

test('unavailable public summary does not pretend that a listing is online', async ({ page }) => {
  await setup(page,{unavailable:true});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  const panel=checklist(page);
  await expect(panel.getByText('Visibilité à confirmer. Actualisez votre tableau de bord.')).toBeVisible();
  await expect(panel.getByRole('progressbar')).toHaveAttribute('value','2');
  await expect(panel.getByRole('link',{name:'Créer la première annonce'})).toBeVisible();
});


test('public visibility is rechecked on existing listing event, then collapses into QR readiness', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  const calls=await setup(page,{count:0,products:[pending]});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  await expect(checklist(page).getByRole('progressbar')).toHaveAttribute('value','2');
  await expect(checklist(page).getByText(/attend sa finalisation/)).toBeVisible();
  const before=calls.shop;
  calls.setCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event('hdmarket:seller-listings-changed')));
  await expect(page.getByRole('region',{name:'Catalogue prêt à partager'})).toBeVisible();
  expect(calls.shop).toBe(before+1);
  await expect(checklist(page)).toHaveCount(0);
});
