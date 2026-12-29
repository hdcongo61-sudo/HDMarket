import { test, expect } from '@playwright/test';

const id = 'a'.repeat(24);
const productId = 'b'.repeat(24);
const user = { _id: id, id, name: 'Oumar', role: 'user', accountType: 'shop', shopName: 'Boutique de test', slug: 'boutique-de-test', shopVerified: true, selectedCountryId: 'c'.repeat(24) };
const country = { id: user.selectedCountryId, code: 'CG', name: 'Congo', isDefault: true, currency: { code: 'XAF' } };
const product = { _id: productId, title: 'Console et miroir édition élégance très longue', slug: 'console-miroir', status: 'approved', price: 145000, stock: 4, images: [], category: 'Meubles', user, createdAt: '2026-12-27T10:00:00Z' };
const stats = {
  listings: { total: 88, approved: 82, pending: 3, rejected: 2, disabled: 1 },
  performance: { views: 9821, clicks: 47, conversion: 3.4 },
  engagement: { favoritesReceived: 56, commentsReceived: 18, favoritesSaved: 13, shopsFollowed: 1 },
  orders: { purchases: { totalCount: 3, totalAmount: 1234567, paidAmount: 456700, remainingAmount: 777867, totalItems: 4 }, sales: { totalCount: 9, totalAmount: 9876543 } },
  topProducts: [ { ...product, favorites: 36, whatsappClicks: 19 } ],
  breakdown: { categories: [{ category: 'Meubles de salon et articles de décoration intérieure', count: 56 }], conditions: [] },
  timeline: [{ year: 2026, month: 12, label: 'Décembre', count: 5, favorites: 8, clicks: 4 }],
  followedShops: [{ ...user, followersCount: 8 }]
};
const sellerAnalytics = {
  summary: { revenue: 12345678, orders: 9, views: 3270, conversionRate: 2.5 },
  installment: { totalInstallmentOrders: 2, amountPaidSoFar: 250000, remainingAmount: 50000, overdueCount: 0 },
  revenueByCity: [{ city: 'Brazzaville', revenue: 12000000, orders: 8 }],
  topProducts: [{ productId, title: product.title, views: 1234, orders: 7, revenue: 9876543, conversionRate: 0.57, score: 92.34, classification: 'high_performer' }],
  boost: { totalBoostSpend: 5000, impressions: 450, clicks: 17, ctr: 3.78, clickToOrderConversion: 1.2 },
  promo: { usageCount: 2, totalDiscountAmount: 2000, netRevenueAfterDiscount: 30000 },
  suggestions: [],
  comparison: {}
};
const delivery = { ordersTotal: 8, pickupOrdersCount: 3, deliveryOrdersCount: 5, pickupRate: 37.5, deliveryRate: 62.5, freeDeliveryOrdersCount: 2, avgDeliveryFee: 1000, totalDeliveryFeesCharged: 3000 };
async function setup(page, {failSeller = false, failProduct = false} = {}) {
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now()/1000) + 3600 })).toString('base64'), 'fixture'].join('.');
  await page.addInitScript(({user,token,country}) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hd_selected_country_id', JSON.stringify(country.id));
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  }, {user,token,country});
  await page.route('https://**', r => r.abort());
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/countries')) return route.fulfill({json:{countries:[country],currentCountry:country,...country}});
    if (path.endsWith('/users/profile/stats')) return route.fulfill({json:stats});
    if (path.endsWith('/users/profile/seller-analytics')) return route.fulfill(failSeller ? {status:503,json:{message:'Serveur indisponible'}} : {json:sellerAnalytics});
    if (path.endsWith('/orders/seller/delivery-stats/overview')) return route.fulfill({json:delivery});
    if (path.endsWith('/orders/seller/delivery-stats/products')) return route.fulfill({json:[{ productId, name: product.title, ordersCountPickup: 4, ordersCountDelivery: 2, revenue: 1234567, pickupOnly: true }]});
    if (path.endsWith('/products/' + productId + '/analytics')) return route.fulfill(failProduct ? {status:503,json:{message:'Serveur indisponible'}} : {json:{metrics:{totalViews:321, uniqueViewers:231, favoritesCount:34, whatsappClicks:15,salesCount:8},viewsOverTime:[{date:'2026-12-27',views:10},{date:'2026-12-28',views:5},{date:'2026-12-29',views:0}]}});
    if (path.endsWith('/products/' + productId)) return route.fulfill({json:product});
    if (path.endsWith('/products')) return route.fulfill({json:[product]});
    if (path.endsWith('/users/profile')) return route.fulfill({json:user});
    if (path.endsWith('/shops/' + id)) return route.fulfill({json:{shop:user}});
    return route.fulfill({json:{}});
  });
}

for (const width of [320, 1280]) {
  test(`embedded profile statistics preserve all product values without clipping at ${width}px`, async ({page}, testInfo) => {
    await page.setViewportSize({width,height:844});
    await setup(page);
    await page.goto('/profile?tab=stats', {waitUntil:'domcontentloaded'});
    const panel = page.locator('.profile-statistics').first();
    await expect(panel.getByRole('heading', {name:'Mes statistiques',exact:true})).toBeVisible({timeout:20000});
    const analytics = panel.locator('[data-user-analytics-primary]');
    await expect(analytics.getByText(product.title,{exact:true}).filter({visible:true}).first()).toBeVisible({timeout:20000});
    await expect(analytics.getByText(/1[\s\u00a0\u202f]?234/).filter({visible:true}).first()).toBeVisible();
    await expect(analytics.getByText('Très performant',{exact:true}).filter({visible:true}).first()).toBeVisible();
    await expect(panel.locator('[data-delivery-product-list]').getByText('Retrait uniquement')).toBeVisible();
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
    await analytics.scrollIntoViewIfNeeded();
    await page.screenshot({path:testInfo.outputPath(`profile-statistics-${width}.png`)});
    await panel.getByRole('button',{name:'7j',exact:true}).click();
    await expect(panel.getByRole('button',{name:'7j',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(panel.locator('[data-user-analytics-primary]').getByText(product.title,{exact:true}).filter({visible:true}).first()).toBeVisible();
  });
}

test('failed seller statistics do not show fabricated zero KPIs', async ({page}) => {
  await setup(page,{failSeller:true});
  await page.goto('/profile?tab=stats', {waitUntil:'domcontentloaded'});
  const panel = page.locator('.profile-statistics').first();
  await expect(panel.getByText('Statistiques vendeur indisponibles pour cette période.')).toBeVisible({timeout:20000});
  await expect(panel.locator('[data-user-analytics-primary]')).toHaveCount(0);
});

for(const width of [320,1280]) {
  test(`product analytics modal shows true metric values and proportional chart at ${width}px`, async ({page}, testInfo) => {
    await page.setViewportSize({width,height:844});
    await setup(page);
    await page.goto('/seller/products/'+productId,{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Analytics',exact:true}).click();
    const modal = page.getByRole('dialog',{name:'Statistiques du produit'});
    await expect(modal).toBeVisible();
    await expect(modal.getByText('321',{exact:true})).toBeVisible();
    await expect(modal.getByText('231',{exact:true})).toBeVisible();
    const chart = modal.locator('[data-product-views-chart]');
    const bars = chart.locator('[title]');
    await expect(bars).toHaveCount(3);
    expect(await bars.nth(0).evaluate(el=>el.style.height)).toBe('100%');
    expect(await bars.nth(1).evaluate(el=>el.style.height)).toBe('50%');
    expect(await bars.nth(2).evaluate(el=>el.style.height)).toBe('0%');
    expect(await modal.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
    await page.screenshot({path:testInfo.outputPath(`product-analytics-${width}.png`)});
    await modal.getByText('Voir les valeurs quotidiennes').click();
    await expect(modal.getByText('27 décembre 2026',{exact:true})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  });
}
