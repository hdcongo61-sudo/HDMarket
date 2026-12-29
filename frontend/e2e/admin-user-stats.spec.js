import { test, expect } from '@playwright/test';

const admin = { _id: 'a'.repeat(24), id: 'a'.repeat(24), name: 'Founder test', role: 'founder', accountType: 'person' };
const targetId = 'b'.repeat(24);
const targetName = 'Utilisateur Avec Un Nom Long Sans Abréviation Pour Les Statistiques';
const title = 'Bibliothèque de rangement ' + 'CollectionTrèsLongue'.repeat(5);
const fixture = {
  user: { name: targetName, email: 'adresse.deliberement.longue@example.invalid', accountType: 'shop', role: 'manager' },
  listings: { total: 178, approved: 165 },
  engagement: { favoritesReceived: 1300, commentsReceived: 25, favoritesSaved: 21, shopsFollowed: 8 },
  advertismentSpend: 1234567890,
  performance: { clicks: 7001, views: 12345678, conversion: 12.3 },
  timeline: [{ label: 'déc. 26', count: 12, favorites: 67, clicks: 98 }],
  breakdown: { categories: [{ category: 'Meubles de décoration intérieure', count: 178 }] },
  topProducts: [{ _id: 'c'.repeat(24), slug: 'bibliotheque-test', title, category: 'Meubles', status: 'approved', favorites: 1234, whatsappClicks: 5678, price: 987654321 }],
  followedShops: Array.from({ length: 8 }, (_, i) => ({ id: String(i + 1).padStart(24, '0'), name: `Boutique de test numéro ${i + 1}`, city: 'Brazzaville', followersCount: 10000 + i }))
};

async function setup(page) {
  const token = ['e30', Buffer.from(JSON.stringify({ ...admin, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({ admin, token }) => {
    if (window.top !== window.self) return;
    localStorage.setItem('qm_user', JSON.stringify(admin));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: false, diagnostics: false }));
  }, { admin, token });
  await page.route('https://**', route => route.abort());
  let statsRequests = 0;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/admin/users/' + targetId + '/stats')) {
      statsRequests++;
      return route.fulfill({ json: fixture });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/admin/users/' + targetId + '/stats', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Statistiques de ' + targetName })).toBeVisible({ timeout: 20_000 });
  return () => statsRequests;
}

for (const width of [320, 390, 1366]) {
  test(`admin user statistics: readable exact values and no clipped analytics at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const requests = await setup(page);
    const screen = page.locator('[data-admin-user-stats]');
    const performance = screen.getByRole('region', { name: 'Ce que génèrent ses annonces' });
    await expect(performance.getByText(/12[\s\u00a0\u202f]345[\s\u00a0\u202f]678/)).toBeVisible();
    await expect(performance.getByText('12,3 %')).toBeVisible();
    await expect(screen.getByText(/1[\s\u00a0\u202f]234[\s\u00a0\u202f]567[\s\u00a0\u202f]890/)).toBeVisible();
    const timeline = screen.getByRole('region', { name: 'Activité mensuelle' });
    await expect(timeline.getByText('déc. 26')).toBeVisible();
    await expect(timeline.getByText('98', { exact: true })).toBeVisible();
    const products = screen.getByRole('region', { name: 'Produits les plus engagés' });
    await expect(products.getByText(title, { exact: true })).toBeVisible();
    await expect(products.getByRole('link')).toHaveAttribute('href', '/product/bibliotheque-test');
    await expect(products.getByText(/987[\s\u00a0\u202f]654[\s\u00a0\u202f]321/)).toBeVisible();

    // Verify both the document and each stats row/text container fit. A hidden
    // overflow ancestor must not mask clipped analytics at narrow widths.
    const overflow = await screen.evaluate(el => ({
      document: document.documentElement.scrollWidth - innerWidth,
      content: Array.from(el.querySelectorAll('section, article, li, dd, h1, h2, p')).filter(node =>
        node.getClientRects().length && node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 2
      ).map(node => node.textContent.slice(0, 120))
    }));
    expect(overflow.document).toBeLessThanOrEqual(1);
    expect(overflow.content).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('admin-user-stats.png'), fullPage: true });

    const shops = screen.getByRole('region', { name: 'Boutiques suivies' });
    await expect(shops.getByRole('link')).toHaveCount(6);
    await shops.getByRole('button', { name: 'Suivant' }).click();
    await expect(shops.getByRole('link')).toHaveCount(2);
    await expect(shops.getByText('Boutique de test numéro 8')).toBeVisible();
    await expect(shops.getByRole('button', { name: 'Suivant' })).toBeDisabled();
    await shops.getByRole('button', { name: 'Précédent' }).click();
    await expect(shops.getByRole('link')).toHaveCount(6);
    const before = requests();
    await screen.getByRole('button', { name: 'Actualiser les statistiques' }).click();
    await expect.poll(requests).toBeGreaterThan(before);
    await expect(performance.getByText('12,3 %')).toBeVisible();
  });
}
