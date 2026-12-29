import { test, expect } from '@playwright/test';

const images = [0, 1].map(index => 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="800"><rect width="700" height="800" fill="${index ? '#9f4120' : '#407c92'}"/></svg>`
));
const product = {
  _id: '111111111111111111111111',
  slug: 'photo-gestures',
  title: 'Article photo test',
  images,
  price: 9000,
  favoritesCount: 0,
  status: 'approved',
  user: { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', name: 'Boutique' }
};

async function setup(page, { signedIn = false, reducedMotion = false, singlePhoto = false, startsFavorite = false, addGate = null } = {}) {
  const requests = { adds: 0, removes: 0, reads: 0 };
  const fixture = singlePhoto ? { ...product, images: images.slice(0, 1) } : product;
  let favorites = startsFavorite ? [product] : [];
  if (signedIn) {
    await page.addInitScript(() => {
      const user = { id: 'b'.repeat(24), role: 'user', name: 'Acheteur' };
      localStorage.setItem('qm_user', JSON.stringify(user));
      localStorage.setItem('qm_token', ['e30', btoa(JSON.stringify({ ...user, exp: Date.now() / 1000 + 3600 })), 'fixture'].join('.'));
    });
  }
  if (reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/products/public/photo-gestures')) {
      return route.fulfill({ json: { ...fixture, favoritesCount: favorites.length } });
    }
    if (path.endsWith('/users/favorites')) {
      if (request.method() === 'POST') {
        requests.adds++;
        expect(request.postDataJSON().productId).toBe(product._id);
        if (addGate) await addGate;
        favorites = [product];
        return route.fulfill({ json: { favorites: [product._id] } });
      }
      requests.reads++;
      return route.fulfill({ json: favorites });
    }
    if (path.endsWith('/users/favorites/' + product._id) && request.method() === 'DELETE') {
      requests.removes++;
      favorites = [];
      return route.fulfill({ json: { favorites: [] } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/product/photo-gestures', { waitUntil: 'domcontentloaded' });
  const gallery = page.locator('.product-photo-gallery');
  const photo = gallery.locator('.swiper-slide-active img');
  await expect(photo).toHaveAttribute('src', images[0], { timeout: 15000 });
  if (signedIn) await expect.poll(() => requests.reads).toBeGreaterThan(0);
  const consent = page.getByRole('button', { name: 'Tout refuser' });
  await consent.click({ timeout: 10000 });
  return { requests, gallery, photo };
}

async function tapPoint(page, locator) {
  const box = await locator.boundingBox();
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

async function doubleTap(page, locator) {
  const { x, y } = await tapPoint(page, locator);
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
}

async function gesture(session, frames) {
  for (let index = 0; index < frames.length; index++) {
    await session.send('Input.dispatchTouchEvent', {
      type: index === 0 ? 'touchStart' : 'touchMove',
      touchPoints: frames[index]
    });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test.use({ viewport: { width: 390, height: 850 }, hasTouch: true, isMobile: true });

test('successive double taps add, remove and re-add the favorite without opening the viewer', async ({ page }) => {
  const { requests, photo, gallery } = await setup(page, { signedIn: true });
  await doubleTap(page, photo);
  await expect(page.locator('.product-detail-page')).toHaveAttribute('data-hd-load-relay','true');
  const heart = gallery.locator('[data-gallery-favorite-pulse]');
  await expect(heart.locator('.hd-liquid-wave')).toBeVisible();
  await expect(heart.locator('.hd-liquid-wave')).toHaveCSS('animation-name','hd-liquid-rise');
  await expect(heart).toHaveAttribute('data-favorite-action', 'add');
  await expect.poll(() => requests.adds).toBe(1);
  const favorite = page.locator('[data-favorite-toggle]');
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog', { name: 'Photos du produit' })).toHaveCount(0);
  // A second intentional gesture removes it with a distinct heart animation.
  await page.waitForTimeout(350);
  await doubleTap(page, photo);
  await expect(heart).toHaveAttribute('data-favorite-action', 'remove');
  await expect(heart).toHaveCSS('animation-name', 'product-photo-heart-remove');
  await expect.poll(() => requests.removes).toBe(1);
  expect(requests.adds).toBe(1);
  await expect(favorite).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Annuler', exact: true })).toBeVisible();
  // A third gesture re-adds it, without opening the viewer.
  await page.waitForTimeout(350);
  await doubleTap(page, photo);
  await expect(heart).toHaveAttribute('data-favorite-action', 'add');
  await expect.poll(() => requests.adds).toBe(2);
  expect(requests.removes).toBe(1);
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(350);
  await photo.tap();
  await expect(page.getByRole('dialog', { name: 'Photos du produit' })).toBeVisible();
  await page.getByRole('button', { name: 'Fermer les photos' }).click();
  await expect(page.getByRole('dialog', { name: 'Photos du produit' })).toHaveCount(0);
});

test('double tap on an existing fullscreen favorite removes it and can be undone', async ({ page }) => {
  const { requests, photo } = await setup(page, { signedIn: true, startsFavorite: true });
  const favorite = page.locator('[data-favorite-toggle]');
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  await photo.tap();
  const dialog = page.getByRole('dialog', { name: 'Photos du produit' });
  await expect(dialog).toBeVisible();
  const fullPhoto = dialog.locator('.swiper-slide-active img');
  await doubleTap(page, fullPhoto);
  await expect(dialog.locator('[data-gallery-favorite-pulse]')).toHaveAttribute('data-favorite-action', 'remove');
  await expect.poll(() => requests.removes).toBe(1);
  await expect(dialog.getByRole('button', { name: 'Ajouter aux favoris' })).toHaveAttribute('aria-pressed', 'false');
  await dialog.getByRole('button', { name: 'Fermer les photos' }).click();
  await expect(favorite).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect.poll(() => requests.adds).toBe(1);
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
});

test('a second deliberate double tap queues removal even while the addition is pending', async ({ page }) => {
  let release;
  const addGate = new Promise(resolve => { release = resolve; });
  const { requests, photo, gallery } = await setup(page, { signedIn: true, addGate });
  const favorite = page.locator('[data-favorite-toggle]');
  try {
    await doubleTap(page, photo);
    await expect.poll(() => requests.adds).toBe(1);
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(350);
    await doubleTap(page, photo);
    await expect(gallery.locator('[data-gallery-favorite-pulse]')).toHaveAttribute('data-favorite-action', 'remove');
    await expect(favorite).toHaveAttribute('aria-pressed', 'false');
    expect(requests.removes).toBe(0); // API operations remain serialized.
  } finally { release(); }
  await expect.poll(() => requests.removes).toBe(1);
  await expect(favorite).toHaveAttribute('aria-pressed', 'false');
});

test('guest double tap keeps the existing pending favorite and sign-in flow', async ({ page }) => {
  const { requests, photo } = await setup(page);
  await doubleTap(page, photo);
  await expect(page).toHaveURL(/\/login$/);
  const pending = await page.evaluate(() => JSON.parse(sessionStorage.getItem('hdmarket_pending_action')));
  expect(pending).toMatchObject({ type: 'addFavorite', payload: { product: { _id: product._id } } });
  expect(requests.adds).toBe(0);
});

test('two fingers zoom, zoomed photos cannot swipe-dismiss, an ordinary swipe down closes', async ({ page }) => {
  const { requests, gallery, photo } = await setup(page, { signedIn: true, reducedMotion: true });
  const session = await page.context().newCDPSession(page);
  const center = await tapPoint(page, photo);
  const pinch = (center) => [25, 35, 50, 65, 82].map(distance => [
    { x: center.x - distance, y: center.y, id: 0 },
    { x: center.x + distance, y: center.y, id: 1 }
  ]);
  await gesture(session, pinch(center));
  await expect.poll(() => gallery.evaluate(element => element.swiper.zoom.scale)).toBeGreaterThan(1.2);
  expect(requests.adds).toBe(0);

  // Reset the preview via a deliberate pinch back to its original scale, then open it.
  const reverse = pinch(center).reverse();
  await gesture(session, reverse);
  await expect.poll(() => gallery.evaluate(element => element.swiper.zoom.scale)).toBeLessThan(1.1);
  await photo.tap();
  const dialog = page.getByRole('dialog', { name: 'Photos du produit' });
  await expect(dialog).toBeVisible();
  const viewer = dialog.locator('.product-photo-viewer-swiper');
  const fullPhoto = viewer.locator('.swiper-slide-active img');
  const fullCenter = await tapPoint(page, fullPhoto);
  await gesture(session, pinch(fullCenter));
  await expect.poll(() => viewer.evaluate(element => element.swiper.zoom.scale)).toBeGreaterThan(1.2);

  const down = [0, 25, 65, 100, 150].map(delta => [{ x: fullCenter.x, y: fullCenter.y + delta, id: 0 }]);
  await gesture(session, down);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Réinitialiser le zoom' }).click();
  await expect.poll(() => viewer.evaluate(element => element.swiper.zoom.scale)).toBe(1);
  await gesture(session, down);
  await expect(dialog).toHaveCount(0);
  expect(requests.adds).toBe(0);
  await expect(photo).toHaveAttribute('src', images[0]);
});


test('a one-photo viewer can open from the keyboard and favorite without animation in reduced motion', async ({ page }) => {
  const { requests, gallery } = await setup(page, { signedIn: true, reducedMotion: true, singlePhoto: true });
  const open = gallery.getByRole('button', { name: 'Agrandir la photo 1' });
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Photos du produit' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Photo suivante' })).toHaveCount(0);
  await doubleTap(page, dialog.locator('.swiper-slide-active img'));
  const pulse = dialog.locator('[data-gallery-favorite-pulse]');
  await expect(pulse).toHaveCSS('animation-name', 'none');
  await expect.poll(() => requests.adds).toBe(1);
  await expect(dialog.getByRole('button', { name: 'Retirer des favoris' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  expect(requests.removes).toBe(0);
});

test('horizontal gallery drag has bounded velocity tilt and resets on release',async({page})=>{
  const {gallery,photo,requests}=await setup(page,{signedIn:true});
  const control=gallery.locator('.swiper-slide-active .product-photo-preview');
  const r=await photo.boundingBox();
  await page.mouse.move(r.x+r.width*.65,r.y+r.height*.5);await page.mouse.down();
  await page.mouse.move(r.x+r.width*.65-18,r.y+r.height*.5,{steps:2});
  await page.mouse.move(r.x+r.width*.65-38,r.y+r.height*.5,{steps:2});
  const tilt=await control.evaluate(el=>parseFloat(el.style.getPropertyValue('--hd-swipe-tilt')));
  expect(tilt).toBeLessThan(0);
  expect(tilt).toBeGreaterThanOrEqual(-2.5);
  await page.mouse.up();
  await expect.poll(()=>gallery.locator('.product-photo-preview').evaluateAll(els=>els.every(el=>!el.style.getPropertyValue('--hd-swipe-tilt')))).toBe(true);
  expect(requests.adds).toBe(0);
});
