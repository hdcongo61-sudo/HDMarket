import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const user = { _id: id, id, role: 'founder', accountType: 'person', name: 'Founder test' };
const campaign = 'lancement_' + 'hdmarket_'.repeat(6);
const row = { source: 'facebook', medium: 'paid_social', campaign, evidence: 'utm', currency: 'XAF', paymentRecorded: 4, completed: 2, cancelledOrRefund: 1, grossPaidExcludingCancellation: 1234567890 };

async function setup(page, rows) {
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  }, { user, token });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/commerce-ai/founder/finance')) return route.fulfill({ json: { currencies: [], merchandise: [], usage: [], recentExpenses: [], limitations: [], jobsNeedingReview: 0 } });
    if (path.endsWith('/founder/intelligence')) return route.fulfill({ json: { marketingAcquisition: { rows }, kpis: {}, executiveSummary: {}, sellerIntelligence: {}, trafficIntelligence: {} } });
    if (path.endsWith('/founder/realtime-monitoring')) return route.fulfill({ json: { totals: {}, topPages: [], recentEvents: [] } });
    return route.fulfill({ json: {} });
  });
}

test('founder campaign report separates currencies, conditions and does not clip on phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await setup(page, [row, { ...row, source: 'tiktok', medium: 'referral', evidence: 'referrer', campaign: '', currency: 'EUR', paymentRecorded: 1, completed: 1, cancelledOrRefund: 0, grossPaidExcludingCancellation: 130 }]);
  await page.goto('/admin/founder-intelligence', { waitUntil: 'domcontentloaded' });
  const card = page.getByRole('region', { name: 'Acquisition marketing · 30 jours' });
  await expect(card.getByText('Facebook · Publicité (UTM)')).toBeVisible({ timeout: 20000 });
  await expect(card.getByText('TikTok · Site référent')).toBeVisible();
  await expect(card.getByText(campaign, { exact: true })).toBeVisible();
  await expect(card.getByText(/1[\s\u202f\u00a0]234[\s\u202f\u00a0]567[\s\u202f\u00a0]890 XAF/)).toBeVisible();
  await expect(card.getByText('130 EUR', { exact: true })).toBeVisible();
  await expect(card.getByText(/pas des clics publicitaires vérifiés/)).toBeVisible();
  for (const width of [320, 390, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    const clipping = await card.evaluate(el => Array.from(el.querySelectorAll('p, h2, h3, dd, dt')).filter(n => n.getClientRects().length && n.clientWidth > 2 && n.scrollWidth > n.clientWidth + 2).map(n => n.textContent));
    expect(clipping).toEqual([]);
  }
});

test('empty campaign report accurately labels absence of attributable paid orders', async ({ page }) => {
  await setup(page, []);
  await page.goto('/admin/founder-intelligence', { waitUntil: 'domcontentloaded' });
  const card = page.getByRole('region', { name: 'Acquisition marketing · 30 jours' });
  await expect(card.getByText(/Aucune commande payée avec une source de campagne renseignée/)).toBeVisible({ timeout: 20000 });
  await expect(card.getByText(/aucun dénominateur publicitaire fiable/)).toBeVisible();
});
