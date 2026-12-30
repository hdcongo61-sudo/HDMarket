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
  await expect(summary.getByText(/36\s*000/)).toHaveCount(3);
  await expect(summary).toContainText('Aucun (retrait)');
  await expect(summary).toContainText('Total estimé');
  await expect(summary).toContainText('Le total définitif sera vérifié avant le paiement');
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
  await expect(summary.getByText('À confirmer', { exact: true })).toHaveCount(3);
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

test('reference email is acknowledged on the price review before payment', async ({ page }) => {
  await page.addInitScript(({ countryId, selection }) => {
    sessionStorage.setItem('hdmarket:buy-now:buy-summary-fixture', JSON.stringify({
      items: [selection], userId: '', countryId, created: Date.now()
    }));
  }, { countryId, selection });
  await page.route('**/guest-orders/send-code', route => route.fulfill({ json: { sent: true } }));
  await page.route('**/guest-orders/verify', route => route.fulfill({ json: { reference: 'ABCDEF123456', token: 'a'.repeat(64), name: 'Guest' } }));
  let attempt = 0;
  await page.route('**/guest-orders/quote', route => route.fulfill({ json: {
    amount: 36000, delivery: 0, currency: 'XAF', referenceEmailStatus: ++attempt === 1 ? 'unavailable' : 'sent'
  } }));
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-checkout&buy=buy-summary-fixture');
  await page.getByLabel('Nom complet').fill('Client démo');
  await page.getByLabel('Adresse e-mail').fill('guest@example.com');
  await page.getByLabel(/Téléphone/).fill('061234567');
  await page.getByRole('button', { name: 'Recevoir le code par e-mail' }).click();
  await page.getByLabel(/Code à 6 chiffres/).fill('123456');
  await page.getByRole('button', { name: 'Vérifier le code' }).click();
  await page.getByRole('button', { name: 'Vérifier le total' }).click();
  await expect(page.getByText('ABCDEF123456')).toBeVisible();
  await expect(page.getByText(/L’envoi par e-mail n’a pas pu être confirmé/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Payer avec PawaPay' })).toBeVisible();
  await page.getByRole('button', { name: 'Réessayer l’envoi par e-mail' }).click();
  await expect(page.getByText(/Référence envoyée à votre adresse e-mail vérifiée/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Réessayer l’envoi par e-mail' })).toHaveCount(0);
  expect(attempt).toBe(2);
});

const cityId = 'dddddddddddddddddddddddd';
const communeId = 'eeeeeeeeeeeeeeeeeeeeeeee';

async function seedDirect(page) {
  await page.addInitScript(({ countryId, selection }) => {
    sessionStorage.setItem('hdmarket:buy-now:buy-summary-fixture', JSON.stringify({
      items: [selection], userId: '', countryId, created: Date.now()
    }));
  }, { countryId, selection });
}

for (const viewport of [{ width: 320, height: 780 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`delivery fee is visible before verification at ${viewport.width}px without contact or payment`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seedDirect(page);
    const guestRequests = [];
    const estimateRequests = [];
    page.on('request', request => {
      if (request.url().includes('/guest-orders/')) guestRequests.push(request.url());
    });
    await page.route('**/api/cart/delivery-estimate', route => {
      estimateRequests.push(route.request().postDataJSON());
      return route.fulfill({ json: { subtotal: 36000, deliveryFeeTotal: 1500, total: 37500, currency: 'XAF', deliveryFeeWaived: false } });
    });
    await page.goto('/e2e/fixtures/conversion.html?screen=guest-checkout&buy=buy-summary-fixture');
    const summary = page.getByRole('region', { name: 'Récapitulatif de votre achat' });
    await summary.getByRole('button', { name: /^Livraison/ }).click();
    await expect(summary).toContainText('Choisissez une ville et une commune');
    await expect(summary.getByText('À confirmer', { exact: true })).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Recevoir le code par e-mail' })).toBeDisabled();
    await summary.getByLabel('Ville').selectOption(cityId);
    await summary.getByLabel('Commune').selectOption(communeId);
    await expect(summary).toContainText(/37\s*500/);
    await expect(summary).toContainText(/1\s*500/);
    await expect(page.getByRole('button', { name: 'Recevoir le code par e-mail' })).toBeEnabled();
    await expect(page.getByLabel('Adresse complète')).toHaveCount(0);
    expect(estimateRequests.length).toBeGreaterThan(0);
    expect(estimateRequests.at(-1)).toEqual({ items: [selection], cityId, communeId, guestFullPayment: true });
    expect(guestRequests).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await summary.getByRole('button', { name: /^Retrait en boutique/ }).click();
    await expect(summary).toContainText('Aucun (retrait)');
    await expect(summary.getByText(/36\s*000/)).toHaveCount(3);
    await expect(summary.getByText(/37\s*500/)).toHaveCount(0);
  });
}

test('free delivery is conditional on server response, and selecting an incompatible mode is impossible', async ({ page }) => {
  await seedDirect(page);
  await page.route('**/api/cart/preview', route => route.fulfill({ json: {
    ...priced, items: [{ ...priced.items[0], product: { ...priced.items[0].product, pickupAvailable: false, deliveryAvailable: true } }]
  } }));
  await page.route('**/api/cart/delivery-estimate', route => route.fulfill({ json: {
    subtotal: 36000, deliveryFeeTotal: 0, total: 36000, currency: 'XAF', deliveryFeeWaived: true
  } }));
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-checkout&buy=buy-summary-fixture');
  const summary = page.getByRole('region', { name: 'Récapitulatif de votre achat' });
  await expect(summary.getByRole('button', { name: /^Retrait en boutique/ })).toBeDisabled();
  await expect(summary.getByRole('button', { name: /^Livraison/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(summary.getByText('Offerts', { exact: true })).toHaveCount(0);
  await summary.getByLabel('Ville').selectOption(cityId);
  await summary.getByLabel('Commune').selectOption(communeId);
  await expect(summary).toContainText('Livraison offerte avec le paiement intégral');
  await expect(summary.getByText('Offerts', { exact: true })).toBeVisible();
});

test('delivery estimation errors never turn into a zero or free fee', async ({ page }) => {
  await seedDirect(page);
  await page.route('**/api/cart/delivery-estimate', route => route.fulfill({
    status: 400, json: { message: 'Estimation momentanément indisponible' }
  }));
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-checkout&buy=buy-summary-fixture');
  const summary = page.getByRole('region', { name: 'Récapitulatif de votre achat' });
  await summary.getByRole('button', { name: /^Livraison/ }).click();
  await summary.getByLabel('Ville').selectOption(cityId);
  await summary.getByLabel('Commune').selectOption(communeId);
  await expect(summary.getByRole('alert')).toContainText('Estimation momentanément indisponible');
  await expect(summary.getByText('À confirmer', { exact: true })).toHaveCount(2);
  await expect(summary.getByText('Offerts', { exact: true })).toHaveCount(0);
});

test('verified delivery retains the zone, requires a fresh reviewed total/consent, and attributes the guest payment', async ({ page }) => {
  await seedDirect(page);
  // The real campaign capture component may record a campaign visit only when
  // the visitor has consented to analytics. Never seed its attribution result.
  await page.addInitScript(() => localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({
    version: '2026-09-20', savedAt: Date.now(), analytics: true, diagnostics: false
  })));
  await page.route('**/api/cart/delivery-estimate', route => route.fulfill({ json: {
    subtotal: 36000, deliveryFeeTotal: 1500, total: 37500, currency: 'XAF', deliveryFeeWaived: false
  } }));
  // All OTP and payment endpoints are mock-only.
  await page.route('**/guest-orders/send-code', route => route.fulfill({ json: { sent: true } }));
  await page.route('**/guest-orders/verify', route => route.fulfill({ json: {
    reference: 'ABCDEF123456', token: 'a'.repeat(64), name: 'Guest'
  } }));
  let quoteCalls = 0;
  let payCalls = 0;
  await page.route('**/guest-orders/quote', route => {
    quoteCalls += 1;
    expect(route.request().postDataJSON()).toMatchObject({
      deliveryMode: 'DELIVERY',
      shippingAddress: { cityId, communeId, addressLine: 'Adresse de démonstration' }
    });
    return route.fulfill({ json: { amount: 38000, delivery: 2000, currency: 'XAF', referenceEmailStatus: 'sent' } });
  });
  await page.route('**/guest-orders/pay', route => {
    payCalls += 1;
    expect(route.request().postDataJSON()).toMatchObject({
      deliveryMode: 'DELIVERY', amount: 38000, accepted: true,
      shippingAddress: { cityId, communeId, addressLine: 'Adresse de démonstration' },
      acquisition: { marketing: { source: 'facebook', medium: 'paid_social', evidence: 'utm', campaign: 'lancement_hdmarket' } }
    });
    return route.fulfill({ status: 400, json: { message: 'Simulation uniquement' } });
  });
  await page.goto('/e2e/fixtures/conversion.html?screen=guest-checkout&buy=buy-summary-fixture&utm_source=facebook&utm_medium=paid_social&utm_campaign=lancement_hdmarket');
  const summary = page.getByRole('region', { name: 'Récapitulatif de votre achat' });
  await summary.getByRole('button', { name: /^Livraison/ }).click();
  await summary.getByLabel('Ville').selectOption(cityId);
  await summary.getByLabel('Commune').selectOption(communeId);
  await expect(summary).toContainText(/37\s*500/);
  await page.getByLabel('Nom complet').fill('Client démo');
  await page.getByLabel('Adresse e-mail').fill('guest@example.com');
  await page.getByLabel(/Téléphone/).fill('061234567');
  await page.getByRole('button', { name: 'Recevoir le code par e-mail' }).click();
  await page.getByLabel(/Code à 6 chiffres/).fill('123456');
  await page.getByRole('button', { name: 'Vérifier le code' }).click();
  await expect(page.getByLabel('Ville')).toHaveValue(cityId);
  await expect(page.getByLabel('Commune')).toHaveValue(communeId);
  await page.getByRole('button', { name: 'Vérifier le total' }).click();
  expect(quoteCalls).toBe(0);
  await page.getByLabel('Adresse complète').fill('Adresse de démonstration');
  await page.getByRole('button', { name: 'Vérifier le total' }).click();
  await expect(page.getByText(/Le total a été actualisé depuis l’estimation précédente/)).toBeVisible();
  await expect(page.getByText(/38\s*000/, { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Payer avec PawaPay' })).toBeDisabled();
  await page.getByLabel(/J’accepte les/).check();
  await expect(page.getByRole('button', { name: 'Payer avec PawaPay' })).toBeEnabled();
  // A changed destination invalidates the quote and consent.
  await page.getByLabel('Adresse complète').fill('Adresse modifiée');
  await expect(page.getByRole('button', { name: 'Vérifier le total' })).toBeVisible();
  expect(payCalls).toBe(0);
  await page.getByLabel('Adresse complète').fill('Adresse de démonstration');
  await page.getByRole('button', { name: 'Vérifier le total' }).click();
  await expect(page.getByRole('button', { name: 'Payer avec PawaPay' })).toBeDisabled();
  await page.getByLabel(/J’accepte les/).check();
  await page.getByRole('button', { name: 'Payer avec PawaPay' }).click();
  await expect(page.getByRole('alert')).toContainText('Simulation uniquement');
  expect(quoteCalls).toBe(2);
  expect(payCalls).toBe(1);
});
