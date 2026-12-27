import { expect, test } from '@playwright/test';

const path = '/e2e/fixtures/optimistic-interactions.html';
const id1 = '111111111111111111111111';
const id2 = '222222222222222222222222';
const product = id => ({ _id: id, title: id === id1 ? 'Produit un' : 'Produit deux', price: 1000, images: [], user: { _id: 'ssssssssssssssssssssssss', name: 'Boutique test' }, attributes: [] });
const pricedCart = (ids = []) => ({ items: ids.map(id => ({ product: product(id), quantity: 1, selectionKey: '', selectedAttributes: [], unitPrice: 1500, lineTotal: 1500 })), totals: { quantity: ids.length, subtotal: 1500 * ids.length }, countryId: 'cccccccccccccccccccccccc', currency:'XAF', rejected: [] });
const deferred = () => { let resolve; const promise = new Promise(r=>{resolve=r;}); return { promise, resolve }; };
test.setTimeout(60000);

test.beforeEach(async ({ page }) => {
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.route('**/api/cart', route => route.fulfill({ json: pricedCart() }));
  await page.route('**/api/users/favorites', route => route.fulfill({ json: [] }));
});

test('guest cart badge updates immediately, pricing stays confirmed, failures rollback only their own addition, and last removal can be undone', async ({ page }) => {
  const gate1 = deferred();
  const gate2 = deferred();
  let previews = 0;
  await page.route('**/api/cart/preview', async route => {
    const ids = route.request().postDataJSON().items.map(line => line.productId);
    previews++;
    if (previews === 1) await gate1.promise;
    if (previews === 2) {
      await gate2.promise;
      return route.fulfill({ status: 422, json: { message: 'Option indisponible' } });
    }
    await route.fulfill({ json: pricedCart(ids) });
  });
  await page.goto(path);
  await expect(page.getByTestId('busy')).toHaveText('false');
  await page.getByRole('button', { name: 'Add cart 1' }).click();
  await expect(page.getByTestId('cart-badge')).toHaveText('1');
  await expect(page.getByTestId('cart-priced-total')).toHaveText('0');
  await page.getByRole('button', { name: 'Add cart 2' }).click();
  await expect(page.getByTestId('cart-badge')).toHaveText('2');
  gate1.resolve();
  await expect(page.getByTestId('cart-priced-total')).toHaveText('1500');
  await expect(page.getByRole('button', { name: 'Mise à jour…' })).toBeDisabled();
  await expect(page.getByTestId('cart-badge')).toHaveText('2');
  gate2.resolve();
  await expect(page.getByTestId('cart-badge')).toHaveText('1');
  await expect(page.getByTestId('cart-priced-total')).toHaveText('1500');
  await expect(page.getByTestId('cart-error')).toContainText('Option indisponible');
  await page.getByRole('button', { name: 'Retirer du panier', exact: true }).first().click();
  await expect(page.getByTestId('cart-badge')).toHaveText('0');
  await expect(page.getByRole('status').filter({hasText:'Article retiré du panier.'})).toBeVisible();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.getByTestId('cart-badge')).toHaveText('1');
  await expect(page.getByTestId('cart-priced-total')).toHaveText('1500');
});

test('favorite idempotent add, rollback and Undo keep card and counter in sync', async ({ page }) => {
  let posts = 0;
  const first = deferred();
  const second = deferred();
  await page.route('**/api/users/favorites', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [] });
    posts++;
    if (posts === 1) { await first.promise; return route.fulfill({json:{ favorites:[id1] }}); }
    if (posts === 2) { await second.promise; return route.fulfill({status:422,json:{message:'Favori indisponible'}}); }
    await route.fulfill({ json:{favorites:[id1]} });
  });
  await page.route('**/api/users/favorites/**', route => route.fulfill({ json:{ favorites:[] } }));
  await page.goto(path);
  await page.getByRole('button', { name: 'Switch A' }).click();
  await expect(page.getByTestId('busy')).toHaveText('false');
  await page.getByRole('button', { name: 'Add favorite 1' }).click();
  await expect(page.getByTestId('favorite-ids')).toHaveText(id1);
  await page.getByRole('button', { name: 'Add favorite 1' }).click();
  await page.getByRole('button', { name: 'Add favorite 2' }).click();
  await expect(page.getByTestId('favorite-ids')).toHaveText(id1+','+id2);
  first.resolve();
  await expect.poll(() => posts).toBe(2);
  second.resolve();
  await expect(page.getByTestId('favorite-ids')).toHaveText(id1);
  const heart = page.getByRole('button', { name: /Retirer des favoris.*Produit un/ });
  await expect(heart).toBeVisible();
  await heart.click();
  await expect(page.getByTestId('favorite-ids')).toBeEmpty();
  await expect(page.getByRole('status').filter({hasText:'Article retiré des favoris.'})).toBeVisible();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.getByTestId('favorite-ids')).toHaveText(id1);
  await expect.poll(() => posts).toBe(3);
});

test('late responses and queued old-account writes never appear or dispatch under another account', async ({ page }) => {
  const favoriteGate=deferred(), cartGate=deferred();
  const favoriteWrites=[], cartWrites=[];
  await page.route('**/api/users/favorites', async route => {
    const auth = route.request().headers().authorization || '';
    if (route.request().method() === 'GET') return route.fulfill({json:auth.endsWith('accountB') ? [product(id2)] : []});
    favoriteWrites.push(auth);
    await favoriteGate.promise;
    return route.fulfill({json:{favorites:[id1]}});
  });
  await page.route('**/api/cart', route => route.fulfill({json:pricedCart(route.request().headers().authorization?.endsWith('accountB') ? [id2] : [])}));
  await page.route('**/api/cart/items', async route => {
    cartWrites.push(route.request().headers().authorization || '');
    await cartGate.promise;
    await route.fulfill({json:pricedCart([id1])});
  });
  await page.goto(path);
  await page.getByRole('button', { name: 'Switch A' }).click();
  await expect(page.getByTestId('busy')).toHaveText('false');
  await page.getByRole('button', { name: 'Add favorite 1' }).click();
  await page.getByRole('button', { name: 'Add cart 1' }).click();
  await expect.poll(() => [favoriteWrites.length,cartWrites.length]).toEqual([1,1]);
  await page.getByRole('button', { name: 'Add favorite 2' }).click();
  await page.getByRole('button', { name: 'Add cart 2' }).click();
  await page.getByRole('button', { name: 'Switch B' }).click();
  await expect(page.getByTestId('favorite-ids')).toHaveText(id2);
  await expect(page.getByTestId('cart-badge')).toHaveText('1');
  favoriteGate.resolve(); cartGate.resolve();
  await expect(page.getByTestId('favorite-ids')).toHaveText(id2);
  await expect(page.getByTestId('cart-priced-total')).toHaveText('1500');
  await page.waitForTimeout(200);
  expect(favoriteWrites).toEqual(['Bearer test-token-accountA']);
  expect(cartWrites).toEqual(['Bearer test-token-accountA']);
});

test('old private GET requests do not share in-flight responses across account switches', async ({ page }) => {
  const gate = deferred();
  const oldReads = [];
  await page.route('**/api/users/favorites', async route => {
    const auth = route.request().headers().authorization || '';
    if (auth.endsWith('accountA')) { oldReads.push('favorite'); await gate.promise; }
    await route.fulfill({json:[product(auth.endsWith('accountB') ? id2 : id1)]});
  });
  await page.route('**/api/cart', async route => {
    const auth = route.request().headers().authorization || '';
    if (auth.endsWith('accountA')) { oldReads.push('cart'); await gate.promise; }
    await route.fulfill({json:pricedCart(auth.endsWith('accountB') ? [id2] : [id1,id2])});
  });
  await page.goto(path);
  await page.getByRole('button', { name:'Switch A' }).click();
  await expect.poll(() => oldReads.sort()).toEqual(['cart','favorite']);
  await page.getByRole('button', { name:'Switch B' }).click();
  await expect(page.getByTestId('favorite-ids')).toHaveText(id2);
  await expect(page.getByTestId('cart-badge')).toHaveText('1');
  gate.resolve();
  await expect(page.getByTestId('favorite-ids')).toHaveText(id2);
  await expect(page.getByTestId('cart-badge')).toHaveText('1');
});
