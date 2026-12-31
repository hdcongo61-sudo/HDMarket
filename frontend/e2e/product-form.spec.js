import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const staged=path.match(/\/products\/media\/stage\/([a-f0-9]{32})$/);
    if(staged)return route.request().method()==='GET'?route.fulfill({status:404,json:{message:'Photo à envoyer.'}}):route.fulfill({json:{key:staged[1],state:'ready'}});
    const data = path.endsWith('/categories/tree')
      ? { tree: [{ level: 0, name: 'Maison', slug: 'maison', children: [{ level: 1, slug: 'meubles', name: 'Meubles' }] }] }
      : path.endsWith('/tags') ? { items: [] } : {};
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
  });
});

for (const mobile of [false, true]) {
  test(`product form preserves values across steps and validates before publishing (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1050 });
    await page.goto(`/e2e/fixtures/product-form.html${mobile ? '?embedded' : ''}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Continuer', exact: true }).click();
    await expect(page.getByLabel('Titre de l’annonce')).toBeFocused();
    await expect(page.getByRole('alert')).toContainText('4 champs');
    await page.getByLabel('Titre de l’annonce').fill('Commode en bois clair');
    await page.getByLabel('Description détaillée', { exact: true }).fill('Trois tiroirs, bois naturel et poignées en laiton.');
    await page.getByLabel('Catégorie', { exact: true }).selectOption('meubles');
    await page.getByLabel('Prix de vente', { exact: true }).fill('75000');
    await page.getByRole('button', { name: 'Continuer', exact: true }).click();
    await expect(page.locator('.pf-step-intro h2')).toHaveText('Photos & médias');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Continuer', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Modes de réception' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/hdmarket-product-form-sale-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: 'Continuer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Publier mon annonce' })).toBeVisible();
    await expect(page.locator('.pf-review-preview')).toContainText('Commode en bois clair');
    await page.getByRole('navigation', { name: 'Étapes de l’annonce' }).getByRole('button', { name: 'Produit' }).click();
    await expect(page.getByLabel('Titre de l’annonce')).toHaveValue('Commode en bois clair');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `/tmp/hdmarket-product-form-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true, animations: 'disabled' });
  });
}

test('editing preserves a photo-specific price and only submits at the review step', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  let savedBody = '';
  await page.route('**/api/products/test-product', route => {
    savedBody = route.request().postData() || '';
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ _id: 'test-product' }) });
  });
  await page.goto('/e2e/fixtures/product-form.html?edit', { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Titre de l’annonce')).toHaveValue('Commode en bois clair');
  await page.getByRole('navigation').getByRole('button', {name:'Vente'}).click();
  await page.getByRole('button',{name:/Promotions & exclusivité/}).click();
  await page.getByLabel('Remise (%)', { exact: true }).fill('10');
  await page.getByRole('navigation').getByRole('button', {name:'Produit'}).click();
  await page.getByLabel('Titre de l’annonce').press('Enter');
  expect(savedBody).toBe('');
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await expect(page.locator('.pf-step-intro h2')).toHaveText('Photos & médias');
  await page.getByRole('button',{name:'Modifier la photo 1',exact:true}).click();
  await expect(page.getByLabel('Prix de cette option',{exact:true})).toHaveValue('45000');
  const preview = page.locator('.pf-variant-fields strong').first();
  await expect(preview).toHaveText(/40\s*500/);
  await page.getByLabel('Remise de cette option (%)').first().fill('20');
  await expect(preview).toHaveText(/36\s*000/);
  await page.screenshot({ path: '/tmp/hdmarket-product-form-photos.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('dialog',{name:'Options de la photo'}).getByRole('button',{name:'Terminer',exact:true}).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Vente' }).click();
  await page.getByRole('button',{name:/Garantie Durée et conditions/}).click();
  await page.getByRole('switch', { name: 'Activer la garantie' }).click();
  // Repeated errors must reopen their step even if the message is unchanged.
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByRole('navigation').getByRole('button', { name: 'Vérification' }).click();
    await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await expect(page.locator('.pf-step-intro h2')).toHaveText('Options de vente');
    await expect(page.getByText('Indiquez une période de garantie entre 1 et 120.')).toBeVisible();
    expect(savedBody).toBe('');
  }
  await page.getByRole('switch', { name: 'Activer la garantie' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Vérification' }).click();
  await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
  await expect.poll(() => savedBody).toContain('optionPrices');
  expect(savedBody).toContain('45000');
  expect(savedBody).toContain('optionDiscounts');
  await expect.poll(() => page.evaluate(() => window.formSaved)).toBe(true);
});

test('an older draft opens all steps and a new photo retains its unnamed price', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addInitScript(() => localStorage.setItem('hdmarket:draft:new:test-seller', JSON.stringify({
    form: { title: 'Miroir rond', description: 'Miroir mural avec éclairage.', price: '75000', category: 'meubles' },
    expandedSections: { info: false, images: false, options: false, commercialisation: false }
  })));
  let savedBody = '';
  await page.route('**/api/products', route => {
    savedBody = route.request().postData() || '';
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ _id: 'new-product' }) });
  });
  await page.goto('/e2e/fixtures/product-form.html?embedded', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Reprendre', exact: true }).click();
  await expect(page.getByLabel('Titre de l’annonce')).toHaveValue('Miroir rond');
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 600;
    const context = canvas.getContext('2d'); context.fillStyle = '#d8c2a2'; context.fillRect(0, 0, 600, 600);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Ajouter des photos', { exact: true }).setInputFiles({ name: 'mirror.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByRole('button',{name:'Modifier la photo 1',exact:true}).click();
  await page.getByLabel('Prix de cette option', { exact: true }).fill('42000');
  await page.getByRole('dialog',{name:'Options de la photo'}).getByRole('button',{name:'Terminer',exact:true}).click();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await expect(page.getByRole('button', { name: /Options & dimensions/ })).toBeVisible();
  await page.getByRole('button', { name: 'Retour', exact: true }).click();
  await page.getByRole('button',{name:'Modifier la photo 1',exact:true}).click();
  await expect(page.getByLabel('Prix de cette option', { exact: true })).toHaveValue('42000');
  await page.getByRole('dialog',{name:'Options de la photo'}).getByRole('button',{name:'Terminer',exact:true}).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('navigation').getByRole('button', { name: 'Vérification' }).click();
  await page.getByRole('button', { name: 'Publier mon annonce' }).click();
  await expect.poll(() => savedBody).toContain('"photo 1":42000');
  await expect.poll(() => page.evaluate(() => window.formSaved)).toBe(true);
});

test('seller can mark an online exclusive without changing the price', async ({page}) => {
  let savedBody='';
  await page.route('**/api/products/test-product', route => {
    savedBody=route.request().postData() || '';
    return route.fulfill({json:{_id:'test-product'}});
  });
  await page.goto('/e2e/fixtures/product-form.html?edit',{waitUntil:'domcontentloaded'});
  await page.getByRole('navigation').getByRole('button',{name:'Vente'}).click();
  await page.getByRole('button',{name:/Promotions & exclusivité/}).click();
  const flag=page.getByRole('checkbox',{name:/Exclusivité HDMarket/});
  await expect(flag).not.toBeChecked();
  await flag.check();
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await page.getByRole('button',{name:'Enregistrer les modifications'}).click();
  await expect.poll(()=>savedBody).toMatch(/name="onlineExclusive"[\s\S]{0,25}true/);
  expect(savedBody).not.toMatch(/name="price"/);
  expect(savedBody).not.toMatch(/name="discount"/);
});

test('mobile compact gallery keeps photos, price bindings and last step after reload', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/e2e/fixtures/product-form.html?embedded',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Titre de l’annonce').fill('Meuble TV Prestige');
  await page.getByLabel('Description détaillée',{exact:true}).fill('Plateau effet marbre.');
  await page.getByLabel('Catégorie',{exact:true}).selectOption('meubles');
  await page.getByLabel('Prix de vente',{exact:true}).fill('180000');
  await page.getByRole('button',{name:'Continuer',exact:true}).click();
  const makePng=async color=>Buffer.from(await page.evaluate(color=>{
    const canvas=document.createElement('canvas');canvas.width=600;canvas.height=600;const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,600,600);return canvas.toDataURL('image/png').split(',')[1];
  },color),'base64');
  await page.getByLabel('Ajouter des photos',{exact:true}).setInputFiles([
    {name:'face.png',mimeType:'image/png',buffer:await makePng('#b37f44')},
    {name:'dos.png',mimeType:'image/png',buffer:await makePng('#47412c')}
  ]);
  await expect(page.locator('.pf-gallery-tile')).toHaveCount(2);
  await expect(page.getByLabel('Prix de cette option',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Modifier la photo 2',exact:true}).click();
  await page.getByLabel('Prix de cette option',{exact:true}).fill('126000');
  await page.getByRole('button',{name:'Choisir comme couverture'}).click();
  await page.getByRole('dialog',{name:'Options de la photo'}).getByRole('button',{name:'Terminer',exact:true}).click();
  await expect(page.locator('.pf-gallery-tile').first()).toHaveAttribute('data-photo-index','1');
  await page.getByRole('button',{name:'Réorganiser',exact:true}).click();
  const grip=await page.getByRole('button',{name:'Glisser la photo 1',exact:true}).boundingBox();
  const other=await page.locator('.pf-gallery-tile').nth(1).boundingBox();
  await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);
  await page.mouse.down();
  await page.mouse.move(other.x+other.width/2,other.y+other.height/2,{steps:6});
  await page.mouse.up();
  await expect(page.locator('.pf-gallery-tile').first()).toHaveAttribute('data-photo-index','0');
  await page.locator('.pf-gallery-tile').nth(1).getByRole('button',{name:'Déplacer la photo vers la gauche'}).click();
  await expect(page.locator('.pf-gallery-tile').first()).toHaveAttribute('data-photo-index','1');
  await page.getByRole('button',{name:'Terminer',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Reprendre',exact:true}).click();
  await expect(page.locator('.pf-step-intro h2')).toHaveText('Photos & médias');
  await expect(page.locator('.pf-gallery-tile')).toHaveCount(2);
  await expect(page.locator('.pf-gallery-tile').first()).toHaveAttribute('data-photo-index','1');
  await page.getByRole('button',{name:'Modifier la photo 1',exact:true}).click();
  await expect(page.getByLabel('Prix de cette option',{exact:true})).toHaveValue('126000');
  await page.getByRole('dialog',{name:'Options de la photo'}).getByRole('button',{name:'Terminer',exact:true}).click();
  await page.getByRole('button',{name:'Aperçu',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Aperçu de l’annonce'})).toBeVisible();
  await page.getByRole('button',{name:'Fermer l’aperçu'}).click();
  await expect(page.locator('.pf-step-intro h2')).toHaveText('Photos & médias');
  await page.screenshot({path:'/tmp/hdmarket-product-form-gallery-mobile.png',animations:'disabled'});
  await page.getByRole('navigation',{name:'Étapes de l’annonce'}).getByRole('button',{name:'Vérification'}).click();
  await expect(page.locator('.pf-fee-total').getByText('Frais de publication estimés',{exact:true})).toBeVisible();
  await expect(page.locator('.pf-fee-total')).toContainText('0 FCFA');
  await page.screenshot({path:'/tmp/hdmarket-product-form-review-mobile.png',animations:'disabled'});
  let body='';
  await page.route('**/api/products',route=>{body=route.request().postData() || '';return route.fulfill({json:{_id:'draft-published'}});});
  await page.getByRole('button',{name:'Publier mon annonce'}).click();
  await expect.poll(()=>page.evaluate(()=>window.formSaved)).toBe(true);
  expect(body).toContain('126000');
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'Reprendre',exact:true})).toHaveCount(0);
});

test('photo-only draft can be restored and explicitly discarded',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/e2e/fixtures/product-form.html?embedded',{waitUntil:'domcontentloaded'});
  await page.getByRole('navigation').getByRole('button',{name:'Photos'}).click();
  const buffer=Buffer.from(await page.evaluate(()=>{let c=document.createElement('canvas');c.width=600;c.height=600;c.getContext('2d').fillRect(0,0,600,600);return c.toDataURL().split(',')[1];}),'base64');
  await page.getByLabel('Ajouter des photos',{exact:true}).setInputFiles({name:'photo.png',mimeType:'image/png',buffer});
  await expect(page.locator('.pf-gallery-tile')).toHaveCount(1);
  await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'Reprendre',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Ignorer',exact:true}).click();
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'Reprendre',exact:true})).toHaveCount(0);
});

test('drafts are isolated by seller and country; unavailable fees do not show invented prices',async({page})=>{
  await page.setViewportSize({width:320,height:700});
  await page.goto('/e2e/fixtures/product-form.html?embedded&country=cg&seller=first');
  await page.getByLabel('Titre de l’annonce').fill('Brouillon privé');
  await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
  await page.goto('/e2e/fixtures/product-form.html?embedded&country=other&seller=first&unknownFee');
  await expect(page.getByLabel('Titre de l’annonce')).toHaveValue('');
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await expect(page.getByText('Les frais seront confirmés par le serveur. Tarif momentanément indisponible.')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.goto('/e2e/fixtures/product-form.html?embedded&country=cg&seller=second');
  await expect(page.getByLabel('Titre de l’annonce')).toHaveValue('');
  await page.goto('/e2e/fixtures/product-form.html?embedded&country=cg&seller=first');
  await page.getByRole('button',{name:'Reprendre',exact:true}).click();
  await expect(page.getByLabel('Titre de l’annonce')).toHaveValue('Brouillon privé');
});

for (const mobile of [true, false]) {
  test(`published product cover persists with its variant and description (${mobile ? 'mobile' : 'desktop'})`, async ({ page }) => {
    const { applyProductImageOrder, parseProductImageOrder } = await import('../../backend/utils/productImageOrder.js');
    let savedOrder;
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 });
    await page.route('**/api/products/test-product', async route => {
      const request = route.request();
      const body = await new Response(request.postDataBuffer(), {
        headers: { 'Content-Type': request.headers()['content-type'] }
      }).formData();
      // Use the shared backend ordering logic. The backend unit test covers
      // the real Joi middleware that previously stripped this field.
      const value = Object.fromEntries(body);
      savedOrder = parseProductImageOrder(value.imageOrder, 2);
      expect(savedOrder).toEqual([1, 0]);
      const product = {
        _id: 'test-product', slug: 'test-product', title: 'Commode en bois clair',
        description: 'Une commode avec trois tiroirs et des poignées en laiton.',
        category: 'meubles', condition: 'new', price: 75000, deliveryAvailable: true, pickupAvailable: true,
        images: ['/favicon.svg', '/faviconCop.svg'],
        imageDescriptions: JSON.parse(value.imageDescriptions),
        attributes: JSON.parse(value.attributes)
      };
      applyProductImageOrder(product, savedOrder);
      return route.fulfill({ json: product });
    });
    await page.goto('/e2e/fixtures/product-form.html?edit&cover' + (mobile ? '&embedded' : ''));
    await page.getByRole('navigation').getByRole('button', { name: 'Photos' }).click();
    await page.getByRole('button', { name: 'Modifier la photo 2', exact: true }).click();
    await expect(page.getByLabel('Prix de cette option', { exact: true })).toHaveValue('90000');
    await page.getByRole('button', { name: 'Choisir comme couverture' }).click();
    await page.getByRole('dialog', { name: 'Options de la photo' }).getByRole('button', { name: 'Terminer', exact: true }).click();
    await expect(page.locator('.pf-gallery-tile').first().locator('img')).toHaveAttribute('src', '/faviconCop.svg');
    await page.getByRole('navigation').getByRole('button', { name: 'Vérification' }).click();
    await expect(page.locator('.pf-review-preview img')).toHaveAttribute('src', '/faviconCop.svg');
    await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await expect.poll(() => page.evaluate(() => window.formSaved)).toBe(true);
    expect(savedOrder).toEqual([1, 0]);
    await page.reload();
    await page.getByRole('navigation').getByRole('button', { name: 'Photos' }).click();
    await expect(page.locator('.pf-gallery-tile').first().locator('img')).toHaveAttribute('src', '/faviconCop.svg');
    await page.getByRole('button', { name: 'Modifier la photo 1', exact: true }).click();
    await expect(page.getByLabel('Prix de cette option', { exact: true })).toHaveValue('90000');
    const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem('test-cover-product')));
    expect(saved.imageDescriptions).toEqual(['Vue de dos', 'Vue de face']);
    expect(saved.attributes[0].optionImages).toEqual({ 'petit modèle': 1, 'grand modèle': 0 });
    expect(saved.attributes[0].optionOutOfStock).toEqual({ 'petit modèle': true });
  });
}

test('interrupted photo upload resumes only the missing revision and preserves cover and publication ID', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  const receipts=new Set(),attempts=new Map();let firstKey,failedKey,allowRetry=false,publicationBody='';
  await page.route('**/api/products/media/stage/*',async route=>{
    const key=new URL(route.request().url()).pathname.split('/').pop();
    if(route.request().method()==='GET')return route.fulfill(receipts.has(key)?{json:{key,state:'ready'}}:{status:404,json:{message:'Missing'}});
    attempts.set(key,(attempts.get(key)||0)+1);
    const isFirst=route.request().postData()?.includes('filename="first.');
    if(isFirst)firstKey=key;
    if(!isFirst&&!allowRetry){failedKey=key;return route.fulfill({status:422,json:{message:'Envoi interrompu'}});}
    receipts.add(key);return route.fulfill({json:{key,state:'ready'}});
  });
  await page.route('**/api/products',route=>{publicationBody=route.request().postData()||'';return route.fulfill({json:{_id:'published-after-retry'}});});
  await page.goto('/e2e/fixtures/product-form.html?embedded&country=country-a',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Titre de l’annonce').fill('Table test reprise');
  await page.getByLabel('Description détaillée',{exact:true}).fill('Deux photos conservées après coupure.');
  await page.getByLabel('Catégorie',{exact:true}).selectOption('meubles');
  await page.getByLabel('Prix de vente',{exact:true}).fill('50000');
  await page.getByRole('button',{name:'Continuer',exact:true}).click();
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=600;c.getContext('2d').fillRect(0,0,600,600);return c.toDataURL().split(',')[1]});
  await page.getByLabel('Ajouter des photos',{exact:true}).setInputFiles([{name:'first.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')},{name:'second.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}]);
  await expect(page.getByText('1/2 photo(s) envoyée(s)',{exact:true})).toBeVisible();
  await expect(page.getByText('Échec · Réessayer',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Modifier la photo 2',exact:true}).click();
  await page.getByRole('button',{name:'Choisir comme couverture'}).click();
  await page.getByRole('dialog',{name:'Options de la photo'}).getByRole('button',{name:'Terminer',exact:true}).click();
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await expect(page.getByRole('button',{name:'Publier mon annonce'})).toBeDisabled();
  await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
  const originalRequestId=await page.evaluate(()=>JSON.parse(localStorage.getItem('hdmarket:draft:new:test-seller:country-a')).creationRequestId);
  expect(originalRequestId).toBeTruthy();allowRetry=true;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Reprendre',exact:true}).click();
  await expect(page.getByText('2/2 photo(s) envoyée(s)',{exact:true})).toBeVisible();
  expect(attempts.get(firstKey)).toBe(1);expect(attempts.get(failedKey)).toBe(2);
  await expect(page.getByRole('button',{name:'Publier mon annonce'})).toBeEnabled();
  await page.getByRole('button',{name:'Publier mon annonce'}).click();
  await expect.poll(()=>publicationBody).toContain(originalRequestId);
  await expect.poll(()=>publicationBody).toContain('stagedImageKeys');
  expect(publicationBody).not.toMatch(/name="images";\s*filename=/);
  const payload=publicationBody.match(/name="stagedImageKeys"\r?\n\r?\n([^\r\n]+)/);
  expect(JSON.parse(payload[1])).toEqual([failedKey,firstKey]);await expect.poll(()=>page.evaluate(()=>window.formSaved)).toBe(true);
});

test('edit draft restores new photos and refuses a stale listing revision',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/e2e/fixtures/product-form.html?embedded&edit',{waitUntil:'domcontentloaded'});
  await page.getByRole('navigation').getByRole('button',{name:'Photos'}).click();
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=600;c.getContext('2d').fillRect(0,0,600,600);return c.toDataURL().split(',')[1]});
  await page.getByLabel('Ajouter des photos',{exact:true}).setInputFiles({name:'new-photo.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await expect(page.getByText('1/1 photo(s) envoyée(s)',{exact:true})).toBeVisible();
  await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Reprendre',exact:true}).click();
  await expect(page.locator('.pf-gallery-tile')).toHaveCount(2);
  await expect(page.getByText('1/1 photo(s) envoyée(s)',{exact:true})).toBeVisible();
  await expect(page.getByRole('status').filter({hasText:'Brouillon enregistré'})).toBeVisible();
  await page.goto('/e2e/fixtures/product-form.html?embedded&edit&newRevision',{waitUntil:'domcontentloaded'});
  await expect(page.getByText('Brouillon ancien',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Reprendre',exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Titre de l’annonce')).toHaveValue('Annonce modifiée ailleurs');
});

test('mobile seller can choose a publication time and submit the exact ISO schedule',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let body='';
  await page.route('**/api/products',route=>{body=route.request().postData()||'';return route.fulfill({json:{_id:'scheduled-product',status:'pending'}});});
  await page.goto('/e2e/fixtures/product-form.html?embedded&country=country-a',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Titre de l’annonce').fill('Commode à programmer');
  await page.getByLabel('Description détaillée',{exact:true}).fill('Annonce préparée à l’avance pour la boutique.');
  await page.getByLabel('Catégorie',{exact:true}).selectOption('meubles');
  await page.getByLabel('Prix de vente',{exact:true}).fill('75000');
  await page.getByRole('button',{name:'Continuer',exact:true}).click();
  const png=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=600;canvas.height=600;canvas.getContext('2d').fillRect(0,0,600,600);return canvas.toDataURL('image/png').split(',')[1];});
  await page.getByLabel('Ajouter des photos',{exact:true}).setInputFiles({name:'photo.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await expect(page.getByText('1/1 photo(s) envoyée(s)',{exact:true})).toBeVisible();
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await page.getByRole('button',{name:'Programmer',exact:true}).click();
  const field=page.getByLabel('Date et heure de publication');
  const selected=await field.inputValue();
  expect(selected).toMatch(/^\d{4}-\d{2}-\d{2}T09:00$/);
  const expected=await page.evaluate(value=>new Date(value).toISOString(),selected);
  await page.getByRole('navigation').getByRole('button',{name:'Produit'}).click();
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await expect(field).toHaveValue(selected);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.getByRole('button',{name:'Programmer mon annonce'}).click();
  await expect.poll(()=>body).toContain('name="scheduledPublishAt"');
  expect(body).toContain(expected);
  await expect.poll(()=>page.evaluate(()=>window.formSaved)).toBe(true);
});

test('a paid scheduled listing can be rescheduled without submitting price again',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let body='';
  await page.route('**/api/products/test-product',route=>{body=route.request().postData()||'';return route.fulfill({json:{_id:'test-product',status:'scheduled',listingFeeSettled:true}});});
  await page.goto('/e2e/fixtures/product-form.html?embedded&edit&scheduledEdit',{waitUntil:'domcontentloaded'});
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  const input=page.getByLabel('Date et heure de publication');
  await expect(input).toBeVisible();
  const value=await page.evaluate(()=>{const d=new Date(Date.now()+72*3600000);const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T09:30';});
  await input.fill(value);
  const expected=await page.evaluate(v=>new Date(v).toISOString(),value);
  await page.getByRole('button',{name:'Enregistrer la programmation'}).click();
  await expect.poll(()=>body).toContain(expected);
  expect(body).not.toContain('name="price"');
  await expect.poll(()=>page.evaluate(()=>window.formSaved)).toBe(true);
  await page.goto('/e2e/fixtures/product-form.html?embedded&edit&approvedEdit',{waitUntil:'domcontentloaded'});
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await expect(page.getByRole('button',{name:'Programmer',exact:true})).toHaveCount(0);
});
