import { test, expect } from '@playwright/test';

test('inbox keeps search focused and requests filtered threads from page one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const id = 'a'.repeat(24);
    localStorage.setItem('qm_token', ['e30', btoa(JSON.stringify({ id, role: 'user', exp: Math.floor(Date.now()/1000)+3600 })), 'fixture'].join('.'));
    localStorage.setItem('qm_user', JSON.stringify({ id, role: 'user', name: 'Acheteur' }));
  });
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data = {};
    if (url.pathname.endsWith('/conversations/unread')) data = { unreadCount: 3 };
    if (url.pathname.endsWith('/conversations')) data = {
      total: 1, totalPages: 1, page: 1, items: [{ conversationId: 'b'.repeat(24), sellerId: 'c'.repeat(24), customerId: 'a'.repeat(24), sellerName: 'Maison', unreadCount: 3,
        latestMessage: { text: 'Votre table est prête', createdAt: new Date().toISOString() } }]
    };
    return route.fulfill({ json: data });
  });
  await page.goto('/orders/messages', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Maison', { exact: true })).toBeVisible();
  for (const name of [/Continuer avec Congo/, /Tout refuser/]) {
    const button = page.getByRole('button', { name }).first();
    if (await button.isVisible()) await button.click();
  }
  const search = page.getByRole('searchbox');
  await Promise.all([page.waitForRequest(req => new URL(req.url()).searchParams.get('search') === 'table'), search.fill('table')]);
  await expect(search).toBeFocused();
  await Promise.all([page.waitForRequest(req => {
    const p = new URL(req.url()).searchParams;
    return p.get('unread') === 'true' && p.get('page') === '1' && p.get('search') === 'table';
  }), page.getByRole('button', { name: /^Non lus/ }).click()]);
  await page.getByRole('button', { name: /Maison/ }).click();
  const thread = page.getByRole('dialog', { name: 'Conversation commande' });
  await expect(thread.getByText('Maison', { exact: true })).toBeVisible();
  await expect(thread.getByPlaceholder('Message', { exact: true })).toBeVisible();
});
