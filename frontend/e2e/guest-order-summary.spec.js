import { test, expect } from '@playwright/test';

const countryId = 'cccccccccccccccccccccccc';
const productId = '111111111111111111111111';
const selection = {
  productId, quantity: 2, selectedAttributes: [{ name: 'Taille', value: 'L' }]
};
const priced = {
  items: [{
    product: { _id: productId, title: 'Table de salon de la boutique' },
    quantity: 2, selectedAttributes: selection.selectedAttributes,
    unitPrice: 18000, lineTotal: 36000
  }],
  totals: { quantity: 2, subtotal: 36000 }, countryId, currency: 'XAF', rejected: []
};

test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
test.setTimeout(60000);

test.beforeEach(async ({ page }) => {
  // No production API, SMS or order requests.
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.route('**/api/cart/preview', route => route.fulfill({ json: priced }));
});

test('buy-now preview displays authoritative estimated subtotal before verification', async ({ page }) => {
  await page.addInitScript(({ countryId, selection }) => {
    sessionStorage.setItem('hdmarket:buy-now:buy-summary-fixture', JSON.stringify({
      items: [selection], userId: '', countryId, created: Date.now()
    }));
  }, { countryId, selection });
  const sent = [];
  page.on('request', request => {
    if (request.url().includes('/guest-orders/')) sent.push(request.url());
  });
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-checkout&buy=buy-summary-fixture');
  const summary = page.getByRole('region', { name: 'Récapitulatif de votre achat' });
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('Table de salon de la boutique');
  await expect(summary).toContainText('Quantité : 2');
  await expect(summary).toContainText('L');
  await expect(summary.getByText(/36\s*000/)).toHaveCount(2);
  await expect(summary).toContainText('Hors frais de livraison');
  await expect(page.getByRole('button', { name: 'Recevoir le code par e-mail' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(sent).toEqual([]);
});

test('normal guest cart recap lists each line and does not present an unknown price as zero', async ({ page }) => {
  const cart = {
    ...priced,
    items: [
      ...priced.items,
      { product: { _id: '222222222222222222222222', title: 'Miroir' }, quantity: 1, lineTotal: null }
    ],
    totals: { quantity: 3 },
    mergeId: 'guest-summary-fixture'
  };
  await page.route('**/api/cart/preview', route => route.abort());
  await page.addInitScript(({ countryId, cart }) => {
    localStorage.setItem('hdmarket:guest-cart:' + countryId, JSON.stringify(cart));
  }, { countryId, cart });
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-checkout');
  const summary = page.getByRole('region', { name: 'Récapitulatif de votre achat' });
  await expect(summary).toContainText('Table de salon de la boutique');
  await expect(summary).toContainText('Miroir');
  await expect(summary).toContainText('Quantité : 1');
  await expect(summary.getByText('À confirmer', { exact: true })).toHaveCount(2);
});

test('tracking does not display a checkout summary', async ({ page }) => {
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-tracking');
  await expect(page.getByRole('heading', { name: 'Suivre ma commande' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Récapitulatif de votre achat' })).toHaveCount(0);
});

test('guest tracking uses email alone by default', async ({ page }) => {
  const ref = 'ABCDEF123456';
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-tracking&ref=' + ref);
  await expect(page.getByRole('button', { name: 'SMS', exact: true })).toHaveCount(0);
  await page.getByLabel('Adresse e-mail').fill('guest@example.com');
  const sent = page.waitForRequest('**/guest-orders/send-code');
  await page.getByRole('button', { name: 'Recevoir le code par e-mail' }).click();
  expect((await sent).postDataJSON()).toEqual({ email: 'guest@example.com', reference: ref });
  await expect(page.getByLabel(/Code à 6 chiffres/)).toBeVisible();
});
test('guest can choose SMS only after activation', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('test-flags', JSON.stringify({ guest_checkout_sms_enabled: true })));
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-tracking');
  await page.getByRole('button', { name: 'SMS', exact: true }).click();
  await expect(page.getByLabel('Adresse e-mail')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Recevoir le code SMS' })).toBeVisible();
});
