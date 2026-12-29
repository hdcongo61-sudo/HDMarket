import { expect, test } from '@playwright/test';

const id = 'a'.repeat(24);
const user = { _id: id, id, role: 'founder', accountType: 'person', name: 'Founder test' };
const longCity = 'VilleExceptionnellementLongue'.repeat(4);
const report = {
  period: { type: 'custom', label: 'Période de validation' }, generatedAt: '2026-12-29T10:00:00Z',
  users: { total: 12345678, new: 123, convertedToShop: 10, suspended: 0, verified: 5, byCity: { [longCity]: 12345678 } },
  orders: { total: 200, new: 20, totalValue: 1234567890, averageValue: 130000, byStatus: { pending_payment: 50 } },
  payments: { total: 15, new: 10, totalValue: 987654321, verificationRate: 85.2, averageValue: 2000 },
  growth: { monthlyGrowthRate: { users: 12.4, products: -2.3, orders: 20, payments: 8 } }
};

async function setup(page) {
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ user, token }) => {
    if (window.top !== window.self) return;
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  }, { user, token });
  await page.route('https://**', route => route.abort());
}
const ensureFits = async (locator) => {
  const overflow = await locator.evaluate(el => ({
    x: document.documentElement.scrollWidth - innerWidth,
    text: Array.from(el.querySelectorAll('p,dt,dd,h1,h2,h3,h4,li')).filter(node => node.getClientRects().length && node.clientWidth > 2 && node.scrollWidth > node.clientWidth + 2).map(node => node.textContent.slice(0, 100))
  }));
  expect(overflow.x).toBeLessThanOrEqual(1);
  expect(overflow.text).toEqual([]);
};

test('mobile report retains date controls, exact metric labels, selection and exports', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 900 });
  await setup(page);
  let generated;
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/admin/reports')) { generated = Object.fromEntries(url.searchParams); return route.fulfill({ json: report }); }
    return route.fulfill({ json: {} });
  });
  await page.goto('/admin/reports', { waitUntil: 'domcontentloaded' });
  const screen = page.locator('[data-admin-reports]');
  await expect(screen.getByRole('heading', { name: 'Rapports Administratifs' })).toBeVisible({ timeout: 20_000 });
  await screen.locator('select').first().selectOption('custom');
  await screen.locator('input[type=date]').nth(0).fill('2026-12-01');
  await screen.locator('input[type=date]').nth(1).fill('2026-12-29');
  await screen.getByRole('button', { name: 'Générer le rapport' }).click();
  await expect.poll(() => generated).toEqual({ period: 'custom', startDate: '2026-12-01', endDate: '2026-12-29' });
  await expect(screen.getByRole('heading', { name: 'Vue d’ensemble' })).toBeVisible();
  const sections = screen.getByRole('region', { name: 'Sections du rapport' });
  const users = sections.getByRole('article', { name: 'Utilisateurs' });
  await expect(users.getByText(longCity, { exact: false }).first()).toBeVisible();
  await expect(users.getByText(/12[\s\u00a0\u202f]345[\s\u00a0\u202f]678/).first()).toBeVisible();
  await expect(sections.getByRole('article', { name: 'Croissance' }).getByText('-2.30%', { exact: true }).first()).toBeVisible();
  await expect(screen.getByRole('button', { name: 'Export PDF' })).toBeEnabled();
  await expect(screen.getByRole('button', { name: 'Export Excel' })).toBeEnabled();
  await ensureFits(screen);
  await page.screenshot({ path: testInfo.outputPath('admin-report-mobile.png'), fullPage: true });
  await screen.getByRole('button', { name: 'Pack essentiel' }).click();
  await expect(sections.getByRole('article', { name: 'Croissance' })).toHaveCount(0);
  await screen.getByRole('button', { name: 'Tout sélectionner' }).click();
  await expect(sections.getByRole('article', { name: 'Croissance' })).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 900 });
  await ensureFits(screen);
});

test('admin analytics displays demographics and multi-currency monthly totals without clipping', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 900 });
  await setup(page);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/admin/commerce-overview')) return route.fulfill({ json: { rows: [], generatedAt: '2026-12-29T10:00:00Z' } });
    if (path.endsWith('/admin/stats')) return route.fulfill({ json: {
      users: { total: 2000 }, products: { total: 1500 }, payments: { currencies: [] },
      demographics: {
        cities: [{ city: longCity, count: 1234 }],
        genders: [{ gender: 'Femme', count: 678 }],
        productCities: [{ city: longCity, count: 1200 }],
        productGenders: [{ gender: 'Homme', count: 345 }]
      },
      monthly: [{ month: '2026-12', newUsers: 12345, newProducts: 678, revenues: [{ currency: 'XAF', amount: 1234567890 }, { currency: 'EUR', amount: 987654321 }] }],
      topCategories: [{category: longCity, listings: 15, avgPrice: 23456}]
    } });
    if (path.endsWith('/admin/analytics/sales-trends')) return route.fulfill({ json: { trends: [{label:'28 déc.',orders:12,revenue:12300000},{label:'29 déc.',orders:23,revenue:23400000}] } });
    if (path.endsWith('/admin/analytics/order-heatmap')) return route.fulfill({ json: { heatmap: [{label:'10h',hour:10,count:12},{label:'11h',hour:11,count:22}] } });
    if (path.endsWith('/admin/analytics/conversion')) return route.fulfill({ json: { metrics: { uniqueVisitors: 123456789, uniqueCustomers: 345678, visitorToOrderRate: 1.5, totalViews: 987654321 } } });
    if (path.endsWith('/admin/analytics/cohorts')) return route.fulfill({ json: { cohorts: [{cohort:'test', label:'décembre', retentionRate:45, totalUsers:12345, activeUsers:6789}] } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  const analyticTab = page.getByRole('button', { name: 'Analytique', exact: true });
  await expect(analyticTab).toBeVisible({ timeout: 20_000 });
  await analyticTab.click({ timeout: 10_000 });
  const demographics = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Répartition des utilisateurs par ville' }) });
  await expect(demographics.getByText(longCity, { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(demographics.getByText(/1[\s\u00a0\u202f]234/)).toBeVisible();
  const monthly = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Tendances des 6 derniers mois' }) });
  await expect(monthly.getByText(/FCFA.*EUR/)).toBeVisible();
  await ensureFits(demographics);
  await ensureFits(monthly);
  await page.getByText('Voir les heures de commande', { exact: true }).click();
  await expect(page.getByRole('button', { name: '10h 12' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('admin-analytics-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1366, height: 900 });
  await ensureFits(monthly);
});
