import { expect, test } from '@playwright/test';

const user = { _id: 'a'.repeat(24), id: 'a'.repeat(24), role: 'founder', accountType: 'person', name: 'Test founder' };
const seller = { shopName: 'Boutique avec un nom particulièrement long pour vérifier la lisibilité mobile', name: 'Vendeur Test', email: 'vendeur.test@example.invalid' };
const longId = '3325c793-0159-422a-ade0-aaaaaaaaaaaa';
const rows = [
  { _id: 'a'.repeat(24), payoutId: longId, seller, amount: 75000, currency: 'XAF', status: 'FAILED', provider: 'MTN_MOMO_COG', phoneNumber: '242060000000', failureReason: { failureMessage: 'Échec confirmé de test' }, createdAt: '2026-12-28T10:00:00.000Z', lastProviderStatusCheckAt: '2026-12-28T10:01:00.000Z', settlements: [{_id:'b'.repeat(24), order: {_id:'c'.repeat(24)}, netAmount: 75000, currency:'XAF'}] },
  { _id: 'd'.repeat(24), payoutId: 'processing-payout', seller: { shopName: 'Boutique en traitement' }, amount: 120000, currency: 'XAF', status: 'PROCESSING', provider: 'AIRTEL_COG', createdAt: '2026-12-28T10:00:00.000Z' },
  { _id: 'e'.repeat(24), payoutId: 'completed-payout', seller: {shopName:'Boutique confirmée'}, amount: 52.5, currency: 'USD', status: 'COMPLETED', provider: 'AIRTEL_COG', createdAt: '2026-12-28T10:00:00.000Z' }
];
const summary = { total: 147, attention: 13, processing: 14, completed: 110, cancelled: 10, completedAmounts: [{ currency: 'XAF', amount: 12000000 }, { currency: 'USD', amount: 525 }] };

async function setup(page, { uncertainRetry = false, initialPath = '/admin/seller-payouts' } = {}) {
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token }) => {
    if (window.top !== window.self) return;
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics:false }));
  }, { user, token });
  await page.route('https://**', route => route.abort());
  const reads = [];
  const writes = [];
  let releaseList;
  let holdNext = false;
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/payments/pawapay/payouts')) {
      reads.push(Object.fromEntries(url.searchParams));
      const status = url.searchParams.get('status');
      const provider = url.searchParams.get('provider');
      const search = url.searchParams.get('search') || '';
      const pageNumber = Number(url.searchParams.get('page') || 1);
      if (holdNext) { holdNext = false; await new Promise(resolve => { releaseList = resolve; }); }
      const payouts = search ? rows.filter(item => item.payoutId.includes(search))
        : pageNumber === 2 ? [rows[2]]
        : rows.filter(item => status === 'attention' ? item.status === 'FAILED' : status === 'history' ? item.status === 'COMPLETED' : true)
          .filter(item => provider === 'AIRTEL_COG' ? item.provider === 'AIRTEL_COG' : true);
      return route.fulfill({ json: { payouts, summary, pagination: { page: pageNumber, limit: 20, total: search ? payouts.length : status === 'attention' ? 13 : 147, pages: search || status === 'attention' ? 1 : 8 } } });
    }
    if (/\/payments\/pawapay\/payouts\/[^/]+\/(retry|refresh)$/.test(url.pathname)) {
      writes.push({ method: request.method(), path: url.pathname });
      // Fixture only — nothing is sent to PawaPay or any backend.
      return route.fulfill(uncertainRetry && url.pathname.endsWith('/retry') ? { status: 503, json: { message: 'Résultat non confirmé' } } : { json: { message: 'Fixture uniquement' } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto(initialPath, { waitUntil: 'domcontentloaded' });
  const screen = page.locator('[data-admin-seller-payouts]');
  await expect(screen.getByRole('heading', { name: 'Versements vendeurs' })).toBeVisible({timeout:20_000});
  await expect(screen.getByText(seller.shopName, { exact:true })).toBeVisible();
  return { reads, writes, screen, holdList: () => { holdNext = true; }, release: () => releaseList?.() };
}

for (const width of [320, 390, 1366]) {
  test(`payouts: exact server counts, currency labels and compact responsive controls at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height:900 });
    const { screen, writes } = await setup(page);
    const kpis = screen.getByRole('region', {name:'Compteurs des versements'});
    await expect(kpis.getByRole('button', { name: /À traiter 13/ })).toBeVisible();
    await expect(kpis.getByRole('button', { name: /Versés 110/ })).toBeVisible();
    await expect(screen.getByText('147 versements dans le périmètre autorisé', {exact:true})).toBeVisible();
    await expect(screen.getByText(/52,50.*USD/).filter({ visible: true })).toBeVisible();
    await expect(screen.getByText('Versé · confirmé', {exact:true}).filter({ visible: true })).toBeVisible();
    await expect(screen.getByRole('link', {name:'Centre PawaPay'})).toHaveAttribute('href','/admin/pawapay');
    const overflow = await screen.evaluate(el => ({
      document: document.documentElement.scrollWidth - innerWidth,
      content: [...el.querySelectorAll('article,h1,h2,p,button')].filter(node => node.clientWidth > 1 && node.scrollWidth > node.clientWidth + 2).map(node => node.textContent.slice(0,100))
    }));
    expect(overflow.document).toBeLessThanOrEqual(1);
    expect(overflow.content).toEqual([]);
    const actionHeight = await screen.getByRole('button',{name:'Détails du versement ' + longId}).evaluate(el => el.getBoundingClientRect().height);
    expect(actionHeight).toBeGreaterThanOrEqual(44);
    if(width===390) await page.screenshot({path:testInfo.outputPath('admin-seller-payouts-mobile.png'),fullPage:true});
    expect(writes).toEqual([]);
  });
}

test('payouts use server pagination and search; history, operator, sort and details remain accessible', async ({ page }) => {
  await page.setViewportSize({ width:390, height:900 });
  const { screen, reads, writes } = await setup(page);
  await screen.getByRole('button', {name:'Suivant'}).click();
  await expect.poll(() => reads.at(-1)?.page).toBe('2');
  await expect(screen.getByText('Boutique confirmée',{exact:true})).toBeVisible();
  await expect(screen.getByText('Page 2 sur 8',{exact:true})).toBeVisible();
  await screen.getByRole('button',{name:'Historique',exact:true}).click();
  await expect.poll(() => reads.at(-1)).toMatchObject({status:'history',page:'1'});
  await screen.getByRole('button',{name:'Versements',exact:true}).click();
  await screen.getByLabel('Rechercher un versement').fill('processing-payout');
  await expect.poll(() => reads.at(-1)?.search).toBe('processing-payout');
  await expect(screen.getByText('Boutique en traitement',{exact:true})).toBeVisible();
  await expect(screen.getByText(seller.shopName,{exact:true})).toHaveCount(0);
  await screen.getByRole('button',{name:'Filtres',exact:true}).click();
  await screen.getByRole('combobox',{name:'Opérateur',exact:true}).selectOption('AIRTEL_COG');
  await screen.getByRole('combobox',{name:'Trier les versements',exact:true}).selectOption('oldest');
  await expect.poll(() => reads.at(-1)).toMatchObject({ page:'1', status:'all', provider:'AIRTEL_COG', sort:'oldest', search:'processing-payout', paginated:'1' });
  await screen.getByRole('button',{name:'Détails du versement processing-payout'}).click();
  await expect(page.getByRole('dialog',{name:'Détails du versement'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Vérifier chez PawaPay'})).toBeVisible();
  expect(writes).toEqual([]);
});

test('failed payout preview and explicit retry confirmation; an uncertain result cannot be retried', async ({ page }) => {
  await page.setViewportSize({ width:390, height:900 });
  const { screen, writes } = await setup(page,{uncertainRetry:true});
  await screen.getByRole('button',{name:'Détails du versement ' + longId}).click();
  const detail = page.getByRole('dialog',{name:'Détails du versement'});
  await expect(detail.getByText('Échec confirmé de test')).toBeVisible();
  await expect(detail.getByText(longId,{exact:true})).toBeVisible();
  await expect(detail.getByText(/Commande #CCCCCCCC/)).toBeVisible();
  await detail.getByRole('button',{name:'Relancer le versement'}).click();
  const confirmation = page.getByRole('alertdialog');
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button',{name:'Annuler',exact:true}).click();
  expect(writes).toEqual([]);
  await detail.getByRole('button',{name:'Relancer le versement'}).click();
  await confirmation.getByRole('button',{name:'Confirmer',exact:true}).click();
  await expect.poll(() => writes.length).toBe(1);
  await expect(detail.getByText('Le résultat de l’action précédente n’est pas confirmé.',{exact:false})).toBeVisible();
  await expect(detail.getByRole('button',{name:'Relancer le versement'})).toHaveCount(0);
  await expect(detail.getByRole('button',{name:'Vérifier chez PawaPay'})).toBeVisible();
  expect(writes).toEqual([{method:'POST',path:'/api/payments/pawapay/payouts/'+longId+'/retry'}]);
});

test('refresh in progress makes the failed payout preview read-only without calling provider', async ({ page }) => {
  await page.setViewportSize({ width:390, height:900 });
  const { screen, holdList, release, writes, reads } = await setup(page);
  holdList();
  const before = reads.length;
  await screen.getByRole('button',{name:'Actualiser les versements'}).click();
  try {
    await expect.poll(() => reads.length).toBeGreaterThan(before);
    await screen.getByRole('button',{name:'Détails du versement ' + longId}).click();
    const detail = page.getByRole('dialog',{name:'Détails du versement'});
    await expect(detail.getByRole('button',{name:'Relancer le versement'})).toBeDisabled();
    expect(writes).toEqual([]);
  } finally { release(); }
  await expect(page.getByRole('dialog',{name:'Détails du versement'}).getByRole('button',{name:'Relancer le versement'})).toBeEnabled();
});

test('out-of-range history page resets to the last server page', async ({page}) => {
  const {screen, reads, writes} = await setup(page, {initialPath:'/admin/seller-payouts?page=99'});
  await expect.poll(() => reads.at(-1)?.page).toBe('8');
  await expect(screen.getByText('Page 8 sur 8',{exact:true})).toBeVisible();
  await expect(screen.getByRole('button',{name:'Suivant'})).toBeDisabled();
  expect(writes).toEqual([]);
});
