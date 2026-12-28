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
async function setup(page, { failed = false, individual = false, videos = false, country = false } = {}) {
  const user = individual ? { ...fixture, accountType:'individual', shopName: undefined, shopVerified: false } : { ...fixture };
  if (country) user.selectedCountryId = 'c'.repeat(24);
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now()/1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({user,token}) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
    localStorage.setItem('qm_token', token);
  }, {user,token});
  const orderRequests = [];
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (path.endsWith('/settings/public')) return route.fulfill({json:{featureFlags:{product_videos:videos}}});
    if (path.endsWith('/product-videos/seller/mine')) return route.fulfill({json:{items:[]}});
    if (path.endsWith('/product-videos/seller/analytics')) return route.fulfill({json:{}});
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
  await expect(page.getByRole('link',{name:'Mes vidéos',exact:true})).toHaveCount(0);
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
  await expect(page.locator('a[href="/seller/videos"]')).toHaveCount(0);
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

test('seller QR actions share real PNG files on iPhone and offer an image fallback', async ({ page }) => {
  await page.setViewportSize({ width:390,height:844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15' });
    window.qrShares = [];
    window.qrShareMode = 'ok';
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: ({ files }) => window.qrShareMode !== 'unsupported' && files?.length === 1 });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => {
      const file = files[0];
      const active = navigator.userActivation?.isActive;
      if (window.qrShareMode === 'cancel') throw new DOMException('Cancelled', 'AbortError');
      if (window.qrShareMode === 'error') throw new DOMException('Unavailable', 'NotAllowedError');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const view = new DataView(bytes.buffer);
      window.qrShares.push({ name:file.name, type:file.type, signature:Array.from(bytes.slice(0,8)), width:view.getUint32(16), height:view.getUint32(20), active });
    } });
  });
  await setup(page);
  await page.goto('/seller', { waitUntil:'domcontentloaded' });
  await page.getByRole('navigation', {name:'Navigation vendeur mobile'}).getByRole('link', {name:'Plus'}).click();
  await page.getByRole('button', {name:/QR code boutique/}).click();
  const dialog = page.getByRole('dialog', {name:'Code QR de la boutique'});
  const card = dialog.getByRole('button', {name:'Télécharger la carte (PNG)'});
  const code = dialog.getByRole('button', {name:'Télécharger le code QR'});
  await card.click();
  await expect.poll(() => page.evaluate(() => window.qrShares.length)).toBe(1);
  await code.click();
  await expect.poll(() => page.evaluate(() => window.qrShares.length)).toBe(2);
  const [cardFile, qrFile] = await page.evaluate(() => window.qrShares);
  const signature = [137,80,78,71,13,10,26,10];
  expect(cardFile).toMatchObject({name:'hdmarket-boutique-de-test-carte.png',type:'image/png',signature,width:1240,height:1748,active:true});
  expect(qrFile).toMatchObject({name:'hdmarket-boutique-de-test-qr.png',type:'image/png',signature,active:true});
  expect(qrFile.width).toBe(qrFile.height);
  await page.evaluate(() => { window.qrShareMode = 'unsupported'; });
  await code.click();
  await expect(dialog.getByText(/Appuyez longuement/)).toBeVisible();
  await expect(dialog.getByRole('img', {name:'Code QR de Boutique de test'})).toHaveClass(/allow-text-select/);
  await page.evaluate(() => { window.qrShareMode = 'error'; });
  await card.click();
  await expect(dialog.getByRole('img', {name:'Carte QR imprimable de Boutique de test'})).toBeVisible();
  await expect(dialog.getByText(/Appuyez longuement/)).toBeVisible();
  await page.evaluate(() => { window.qrShareMode = 'cancel'; });
  await code.click();
  await expect(dialog.getByText(/Appuyez longuement/)).toHaveCount(0);
  await dialog.getByRole('button', {name:'Afficher le QR seul'}).click();
  await expect(dialog.getByRole('img', {name:'Code QR de Boutique de test'})).toBeVisible();
});

test('warm seller tabs preserve listings and filters, reuse summaries and refresh without blanking the list', async ({ page }) => {
  await page.setViewportSize({ width:390,height:844 });
  await setup(page);
  let products = listings;
  let listingReads = 0, summaryReads = 0, overviewReads = 0, orderReads = 0;
  let holdRefresh = null, releaseRefresh, failRefresh = false;
  await page.route(/\/api\/products(?:\?.*)?$/, async route => {
    listingReads++;
    if (holdRefresh) await holdRefresh;
    if (failRefresh) return route.fulfill({status:422,json:{message:'Données indisponibles'}});
    return route.fulfill({json:products});
  });
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/orders/seller/summary')) summaryReads++;
    if (path.endsWith('/seller-analytics-v2/overview')) overviewReads++;
    if (path.endsWith('/orders/seller')) orderReads++;
  });
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  const nav = page.getByRole('navigation',{name:'Navigation vendeur mobile'});
  await expect(page.getByText('7 actions',{exact:true})).toBeVisible();
  await nav.getByRole('link',{name:'Annonces'}).click();
  await expect(page.getByRole('heading',{name:'Fixture pending 2'})).toBeVisible();
  await page.getByRole('button',{name:'En attente 3',exact:true}).click();
  const search = page.getByPlaceholder('Rechercher une annonce');
  await search.fill('Fixture pending 2');
  await expect(page.getByRole('heading',{name:'Fixture pending 3'})).toHaveCount(0);
  await nav.getByRole('link',{name:'Commandes'}).click();
  await expect(page.getByRole('heading',{name:'Commandes',exact:true})).toBeVisible();
  await expect(page.getByLabel('Chargement initial des commandes')).toHaveCount(0);
  await nav.getByRole('link',{name:'Croissance'}).click();
  await expect(page.getByText(/249[\s\u00a0]000/)).toBeVisible();
  const before = {listingReads,summaryReads,overviewReads,orderReads};
  // Fail the test even if a skeleton only flashes for a single DOM mutation.
  await page.evaluate(() => {
    window.initialSellerLoads = 0;
    const observer = new MutationObserver(() => {
      if (document.querySelector('[aria-label="Chargement initial des annonces"],[aria-label="Chargement initial des commandes"]')) window.initialSellerLoads++;
    });
    observer.observe(document.body,{subtree:true,childList:true});
  });
  await nav.getByRole('link',{name:'Plus'}).click();
  await nav.getByRole('link',{name:'Accueil'}).click();
  await expect(page.getByText('7 actions',{exact:true})).toBeVisible();
  await nav.getByRole('link',{name:'Annonces'}).click();
  await expect(search).toHaveValue('Fixture pending 2');
  await expect(page.getByRole('heading',{name:'Fixture pending 2'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Fixture pending 3'})).toHaveCount(0);
  await nav.getByRole('link',{name:'Commandes'}).click();
  await expect(page.getByRole('heading',{name:'Commandes',exact:true})).toBeVisible();
  await nav.getByRole('link',{name:'Croissance'}).click();
  await expect(page.getByText(/249[\s\u00a0]000/)).toBeVisible();
  expect({listingReads,summaryReads,overviewReads,orderReads}).toEqual(before);
  expect(await page.evaluate(() => window.initialSellerLoads)).toBe(0);

  await nav.getByRole('link',{name:'Annonces'}).click();
  holdRefresh = new Promise(resolve => { releaseRefresh = resolve; });
  await page.getByRole('button',{name:'Actualiser',exact:true}).click();
  await expect.poll(() => listingReads).toBe(before.listingReads + 1);
  await expect(page.getByRole('heading',{name:'Fixture pending 2'})).toBeVisible();
  await nav.getByRole('link',{name:'Plus'}).click();
  await nav.getByRole('link',{name:'Annonces'}).click();
  await expect(page.getByRole('heading',{name:'Fixture pending 2'})).toBeVisible();
  products = listings.map(p => p.title === 'Fixture pending 2' ? {...p,title:'Fixture pending 2 modifiée'} : p);
  releaseRefresh();
  holdRefresh = null;
  await expect(page.getByRole('heading',{name:'Fixture pending 2 modifiée'})).toBeVisible();
  expect(await page.evaluate(() => window.initialSellerLoads)).toBe(0);
  failRefresh = true;
  await page.getByRole('button',{name:'Actualiser',exact:true}).click();
  await expect(page.getByText('Actualisation indisponible. Dernières annonces connues affichées.')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Fixture pending 2 modifiée'})).toBeVisible();
  await nav.getByRole('link',{name:'Plus'}).click();
  await nav.getByRole('link',{name:'Annonces'}).click();
  await expect(page.getByRole('heading',{name:'Fixture pending 2 modifiée'})).toBeVisible();
  expect(await page.evaluate(() => window.initialSellerLoads)).toBe(0);
});

test('seller tab switches restore the previous listing scroll and exact order filter', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page);
  const tallCatalog = Array.from({length:42}, (_,i) => ({
    ...listings[0], _id:String(i+1).padStart(24,'0'), title:'Article catalogue '+(i+1)
  }));
  await page.route(/\/api\/products(?:\?.*)?$/, route => route.fulfill({json:tallCatalog}));
  await page.goto('/seller/products',{waitUntil:'domcontentloaded'});
  const nav = page.getByRole('navigation',{name:'Navigation vendeur mobile'});
  await expect(page.getByRole('heading',{name:'Article catalogue 1',exact:true})).toBeVisible();
  await page.evaluate(() => window.scrollTo({top:700,behavior:'instant'}));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
  const y = await page.evaluate(() => window.scrollY);
  await nav.getByRole('link',{name:'Plus'}).click();
  await nav.getByRole('link',{name:'Annonces'}).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
  await nav.getByRole('link',{name:'Commandes'}).click();
  await page.locator('a[href="/seller/orders/prepare"]').first().click();
  await expect(page).toHaveURL(/\/seller\/orders\/prepare$/);
  await nav.getByRole('link',{name:'Croissance'}).click();
  await nav.getByRole('link',{name:'Commandes'}).click();
  await expect(page).toHaveURL(/\/seller\/orders\/prepare$/);
  await expect(page.getByLabel('Chargement initial des commandes')).toHaveCount(0);
});

test('enabled shop videos are one tap from Home and prominent in Growth, without another tab', async ({ page }, testInfo) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page,{videos:true});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  const nav = page.getByRole('navigation',{name:'Navigation vendeur mobile'});
  const shortcut = page.getByRole('link',{name:'Mes vidéos',exact:true});
  await expect(shortcut).toBeVisible();
  await expect(shortcut).toHaveAttribute('href','/seller/videos');
  await expect(nav.getByRole('link')).toHaveCount(5);
  expect((await shortcut.boundingBox()).y).toBeLessThan(540);
  await page.screenshot({path:testInfo.outputPath('seller-home-video.png')});
  await shortcut.click();
  await expect(page).toHaveURL(/\/seller\/videos$/);
  await expect(page.getByRole('heading',{name:'Mes HDMarket Videos'})).toBeVisible();
  await expect(nav.getByRole('link',{name:'Croissance'})).toHaveAttribute('aria-current','page');
  await nav.getByRole('link',{name:'Croissance'}).click();
  await expect(page).toHaveURL(/\/seller\/growth$/);
  const growthShortcut = page.getByRole('link',{name:/Mes HDMarket Videos/});
  await expect(growthShortcut).toBeVisible();
  expect((await growthShortcut.boundingBox()).y).toBeLessThan(250);
  await page.screenshot({path:testInfo.outputPath('seller-growth-video.png')});
  await growthShortcut.click();
  await expect(page.getByRole('heading',{name:'Mes HDMarket Videos'})).toBeVisible();
});

test('video shortcut respects feature availability and shop publishing eligibility', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page,{videos:true,individual:true});
  await page.goto('/seller',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Oumar'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Mes vidéos',exact:true})).toHaveCount(0);
  await page.getByRole('navigation',{name:'Navigation vendeur mobile'}).getByRole('link',{name:'Croissance'}).click();
  const conversion = page.getByRole('link',{name:/Vendre en vidéo/});
  await expect(conversion).toBeVisible();
  await conversion.click();
  await expect(page.getByRole('heading',{name:'Réservé aux boutiques'})).toBeVisible();
});

test('reentering the seller workspace after six minutes keeps the catalog visible during its refresh', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.clock.install();
  await setup(page);
  let hold, release, reads = 0;
  await page.route(/\/api\/products(?:\?.*)?$/, async route => {
    reads++;
    if (hold) await hold;
    return route.fulfill({json:listings});
  });
  try {
    await page.goto('/seller/products',{waitUntil:'domcontentloaded'});
    await expect(page.getByRole('heading',{name:'Fixture pending 2'})).toBeVisible();
    await page.getByRole('button',{name:'En attente 3',exact:true}).click();
    await page.getByRole('link',{name:'Notifications',exact:true}).click();
    await expect(page).toHaveURL(/\/notifications$/);
    await page.clock.fastForward(6 * 60_000);
    const previousReads = reads;
    hold = new Promise(resolve => { release = resolve; });
    await page.goBack({waitUntil:'domcontentloaded'});
    await expect(page).toHaveURL(/\/seller\/products$/);
    await expect(page.getByRole('heading',{name:'Fixture pending 2'})).toBeVisible({timeout:2500});
    await expect(page.getByLabel('Chargement initial des annonces')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'En attente 3',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect.poll(()=>reads).toBeGreaterThan(previousReads);
  } finally { release?.(); }
});

test('a real reload displays a safe, read-only catalog preview until the fresh response arrives', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page,{country:true});
  let hold, release, deny = false;
  let products = listings.map(p => ({...p,payment:{transactionCode:'PRIVATE-TRANSACTION-FIXTURE'}}));
  await page.route(/\/api\/products(?:\?.*)?$/, async route => {
    if (hold) await hold;
    return deny ? route.fulfill({status:403,json:{message:'Accès refusé'}}) : route.fulfill({json:products});
  });
  try {
    await page.goto('/seller/products',{waitUntil:'domcontentloaded'});
    await expect(page.getByRole('heading',{name:'Fixture pending 2'})).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const value = sessionStorage.getItem('hdmarket:seller-listing-preview:v1');
      return value && JSON.parse(value).view.total;
    })).toBe(listings.length);
    const disk = await page.evaluate(() => sessionStorage.getItem('hdmarket:seller-listing-preview:v1'));
    expect(disk).not.toContain('PRIVATE-TRANSACTION-FIXTURE');
    expect(disk).not.toContain('fixture.'); // no bearer token
    hold = new Promise(resolve => { release = resolve; });
    await page.reload({waitUntil:'domcontentloaded'});
    const preview = page.getByRole('region',{name:'Dernier aperçu des annonces'});
    await expect(preview).toBeVisible();
    await expect(preview.getByRole('heading',{name:'Fixture pending 2'})).toBeVisible();
    await expect(page.getByLabel('Chargement initial des annonces')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Publier une annonce'})).toHaveCount(0);
    products = products.map(p=>({...p,title:p.title==='Fixture pending 2'?'Annonce actualisée':p.title}));
    release(); hold = null;
    await expect(page.getByRole('heading',{name:'Annonce actualisée'})).toBeVisible();
    await expect(preview).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Publier une annonce'})).toBeVisible();
    // An explicit denial must discard both the disk preview and query data.
    deny = true;
    await page.getByRole('button',{name:'Actualiser',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Annonce actualisée'})).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('hdmarket:seller-listing-preview:v1'))).toBeNull();
    await expect(preview).toHaveCount(0);
  } finally {release?.();}
});
