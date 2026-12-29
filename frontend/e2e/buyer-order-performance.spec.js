import { expect, test } from '@playwright/test';

const userId = 'a'.repeat(24);
const country = { _id: 'c'.repeat(24), id: 'c'.repeat(24), code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const orderId = 'b'.repeat(24);
const user = { id: userId, _id: userId, role: 'user', accountType: 'person', selectedCountryId: country.id, name: 'Acheteur test' };
const order = {
  _id: orderId, status: 'confirmed', paymentType: 'full', totalAmount: 12000, paidAmount: 12000,
  createdAt: '2026-12-29T10:00:00Z',
  items: [{ quantity: 1, snapshot: { title: 'Commande acheteur test', shopName: 'Boutique test', price: 12000 } }]
};

test('buyer filters restore cached lists and reuse the summary; unread count cannot delay order detail', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token, country, order }) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hd_selected_country_id', country.id);
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
    // Old unscoped private snapshots must not be consumed.
    localStorage.setItem('cached_orders', JSON.stringify({ orders: [{ ...order, items: [{ snapshot: { title: 'Ancien compte privé' } }] }] }));
  }, { user, token, country, order });
  await page.route('https://**', r => r.abort());
  let summaryReads = 0;
  let allReads = 0;
  let detailReads = 0;
  let holdDetail = false;
  let releaseDetail;
  const detailGate = new Promise(resolve => { releaseDetail = resolve; });
  let releaseUnread;
  let unreadReads = 0;
  const unreadGate = new Promise(resolve => { releaseUnread = resolve; });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/countries')) return route.fulfill({ json: { countries: [country], currentCountry: country, ...country } });
    if (url.pathname.endsWith('/orders/summary')) {
      summaryReads++;
      return route.fulfill({ json: { total: 1, totalAmount: 12000, byStatus: { confirmed: 1 } } });
    }
    if (url.pathname.endsWith('/conversations/unread/orders')) {
      unreadReads++;
      await unreadGate;
      return route.fulfill({ json: { byOrder: {} } });
    }
    if (url.pathname.endsWith('/orders')) {
      if (!url.searchParams.get('status') && !url.searchParams.get('statusGroup')) allReads++;
      return route.fulfill({ json: { items: [order], total: 1, page: 1, hasMore: false } });
    }
    if (url.pathname.endsWith('/orders/detail/' + orderId)) {
      detailReads++;
      if (holdDetail) await detailGate;
      return route.fulfill({ json: order });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/orders/all', { waitUntil: 'domcontentloaded' });
  const card = page.getByRole('link', { name: /Commande acheteur test/ }).first();
  await expect(card).toBeVisible();
  await expect.poll(() => summaryReads).toBeGreaterThan(0);
  await expect(page.getByText('Ancien compte privé')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('cached_orders'))).toBeNull();
  const initialSummaryReads = summaryReads;
  const initialAllReads = allReads;
  // Navigate a different filter and then back. Both pages use the same summary
  // and the previously fetched all-filter data immediately.
  const another = page.locator('button').filter({ hasText: 'En cours' }).first();
  await another.click();
  await expect(page).toHaveURL(/\/orders\/active$/);
  await page.goBack();
  await expect(card).toBeVisible();
  expect(summaryReads).toBe(initialSummaryReads);
  expect(allReads).toBe(initialAllReads);
  await page.evaluate(() => { window.__buyerSpaMarker = 'same-document'; });
  await card.click();
  await expect(page).toHaveURL(new RegExp('/orders/detail/' + orderId));
  await expect(page.getByText('Commande acheteur test', { exact: true }).first()).toBeVisible();
  await expect.poll(() => detailReads).toBeGreaterThan(0);
  await expect.poll(() => unreadReads).toBeGreaterThan(0);
  // The live order's heading is not contingent on unread-chat returning.
  await expect(page.getByText('Dernières informations disponibles')).toHaveCount(0);
  expect(await page.evaluate(() => window.__buyerSpaMarker)).toBe('same-document');
  releaseUnread();
  await page.goBack();
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => window.__buyerSpaMarker)).toBe('same-document');
  holdDetail = true;
  await card.click();
  await expect(page).toHaveURL(new RegExp('/orders/detail/' + orderId));
  expect(await page.evaluate(() => window.__buyerSpaMarker)).toBe('same-document');
  await expect(page.getByText('Dernières informations disponibles')).toBeVisible();
  await expect(page.getByText('Commande acheteur test', { exact: false }).first()).toBeVisible();
  await expect.poll(() => detailReads).toBeGreaterThan(1);
  // Realtime cache updates must not falsely mark the cached detail as freshly
  // verified while its authoritative detail request is still outstanding.
  await page.evaluate(id => window.dispatchEvent(new CustomEvent('hdmarket:orders-status-updated', {
    detail: { orderId: id, status: 'confirmed', updatedAt: new Date().toISOString() }
  })), orderId);
  await expect(page.getByText('Dernières informations disponibles')).toBeVisible();
  releaseDetail();
  await expect(page.getByText('Dernières informations disponibles')).toHaveCount(0);
});
