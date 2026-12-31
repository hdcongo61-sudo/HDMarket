import { test, expect } from '@playwright/test';

const svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="320"><rect width="240" height="320" fill="#b86c36"/></svg>');
const videos = Array.from({ length: 20 }, (_, index) => ({
  _id: 'video-' + (index + 1),
  caption: 'Présentation ' + (index + 1),
  thumbnailUrl: svg, videoUrl: '/example-video.mp4',
  counters: { views: 100 + index, likes: 0, saves: 0, comments: 0 },
  viewer: { liked: false, saved: false },
  product: { _id: 'product-' + (index + 1), slug: 'meuble-' + (index + 1), title: 'Meuble ' + (index + 1), price: 25000, images: [svg], attributes: [] },
  seller: { _id: 'seller-fixture', shopName: 'Boutique Démo', shopVerified: true },
}));

async function setup(page) {
  let requests = [];
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.route('**/example-video.mp4', route => route.fulfill({ body: '', contentType: 'video/mp4' }));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/product-videos/feed')) {
      const cursor = Number(url.searchParams.get('cursor')) || 0;
      const limit = Number(url.searchParams.get('limit')) || 8;
      const search = url.searchParams.get('search');
      const filtered = search ? videos.filter(video => video.product.title === search) : videos;
      requests.push({ cursor, search });
      return route.fulfill({ json: { items: filtered.slice(cursor, cursor + limit), hasMore: cursor + limit < filtered.length, nextCursor: cursor + limit } });
    }
    return route.fulfill({ json: { autoplay: false, defaultMuted: true, preloadCount: 1 } });
  });
  return requests;
}

for (const width of [320, 390, 1280]) {
  test(`gallery works at ${width}px: browse, choose, return without reload`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const requests = await setup(page);
    await page.goto('/e2e/fixtures/video-gallery.html');
    await page.getByRole('button', { name: 'Afficher la galerie de vidéos' }).click();
    const first = page.getByRole('button', { name: 'Regarder : Meuble 1', exact: true });
    await expect(first).toBeVisible();
    await expect(page.locator('video')).toHaveCount(0);
    await expect(first).toContainText('100');
    const positions = await page.getByRole('button', { name: /^Regarder :/ }).evaluateAll(cells => cells.slice(0, 6).map(el => ({x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y})));
    expect(positions.filter(pos => Math.abs(pos.y - positions[0].y) < 1).length).toBe(width < 640 ? 3 : 5);
    const list = page.locator('[aria-label="Galerie de vidéos"]');
    expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    await page.getByRole('button', { name: 'Regarder : Meuble 8', exact: true }).scrollIntoViewIfNeeded();
    await expect.poll(() => requests.length).toBeGreaterThanOrEqual(2);
    const before = await list.evaluate(el => el.scrollTop);
    await page.getByRole('button', { name: 'Regarder : Meuble 8', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Afficher la galerie de vidéos' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Vidéo du produit Meuble 8' })).toBeVisible();
    const active = await page.locator('section.snap-start').evaluateAll(sections => sections.findIndex(section => Math.abs(section.getBoundingClientRect().top - section.parentElement.getBoundingClientRect().top) <= 2));
    expect(active).toBe(7);
    const fetchCount = requests.length;
    await page.getByRole('button', { name: 'Afficher la galerie de vidéos' }).click();
    await expect(page.getByRole('button', { name: 'Regarder : Meuble 8', exact: true })).toBeVisible();
    await expect(page.locator('video')).toHaveCount(0);
    expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThanOrEqual(Math.max(0,before - 5));
    expect(requests.filter(req => req.cursor === 0 && !req.search)).toHaveLength(1);
    expect(requests.length).toBeGreaterThanOrEqual(fetchCount);
    const search = page.getByRole('textbox', { name: 'Rechercher dans les vidéos' });
    await search.fill('Meuble 20');
    await search.press('Enter');
    await expect(page.getByRole('button', { name: 'Regarder : Meuble 20', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Regarder :/ })).toHaveCount(1);
    await expect(page.getByText('Vous avez vu toutes les vidéos.')).toBeVisible();
  });
}

test('direct gallery link loads without autoplay and can paginate to the end', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = await setup(page);
  await page.goto('/e2e/fixtures/video-gallery.html?view=grid');
  await expect(page.getByRole('button', { name: 'Afficher le flux vidéo' })).toBeVisible();
  await expect(page.locator('video')).toHaveCount(0);
  for (const n of [8, 16, 20]) {
    await page.getByRole('button', { name: `Regarder : Meuble ${n}`, exact: true }).scrollIntoViewIfNeeded();
  }
  await expect(page.getByRole('button', { name: /^Regarder :/ })).toHaveCount(20);
  await expect(page.getByText('Vous avez vu toutes les vidéos.')).toBeVisible();
  expect(requests.map(req => req.cursor)).toEqual([0,8,16]);
});
