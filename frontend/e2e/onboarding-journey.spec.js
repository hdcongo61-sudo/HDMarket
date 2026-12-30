import { test, expect } from '@playwright/test';
import { recommendedBuyerSequence } from '../../backend/services/onboardingRecommended.js';

const enrollment = (title, sequenceId) => ({
  enrollmentId: 'cccccccccccccccccccccccc',
  sequenceId, doneSteps: 1, totalSteps: 4, progressPercent: 25,
  nextStep: { order: 1, title, message: 'Consultez les boutiques.', action: { enabled: true, type: 'internal_route', target: '/shops/verified', label: 'Voir les boutiques' } }
});

test('buyer CTA navigates and records the actual interaction, never exposing the previous account', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests = [];
  let release;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/onboarding/me/cta')) {
      requests.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (path.endsWith('/onboarding/me')) {
      if (route.request().headers().authorization === 'Bearer buyer-b') {
        await new Promise(resolve => { release = resolve; });
        return route.fulfill({ json: { onboarding: enrollment('Compte B', 'b') } });
      }
      return route.fulfill({ json: { onboarding: enrollment('Compte A', 'a') } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/e2e/fixtures/onboarding.html');
  await expect(page.getByText('Compte A', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.getByRole('link', { name: 'Voir les boutiques' }).click();
  await expect(page.getByTestId('destination')).toHaveText('/shops/verified');
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]).toEqual({ enrollmentId: 'cccccccccccccccccccccccc', stepOrder: 1 });
  await page.getByRole('button', { name: 'Masquer le parcours' }).click();
  await expect(page.getByText('Compte A', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Changer de compte' }).click();
  await expect.poll(() => Boolean(release)).toBe(true);
  await expect(page.getByText('Compte A', { exact: true })).toHaveCount(0);
  release();
  await expect(page.getByText('Compte B', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

for (const width of [320, 390]) {
  test(`admin can preview, edit and explicitly activate a future-only draft at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const old = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', name: 'Ancien parcours', description: '', steps: [], isActive: true, enrollmentCounts: { active: 2 } };
    const draftId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    let items = [old];
    let saved = null;
    let activated = false;
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (path.endsWith('/onboarding-sequences/recommended')) return route.fulfill({ json: { item: recommendedBuyerSequence() } });
      if (path.endsWith('/onboarding-sequences') && method === 'GET') return route.fulfill({ json: { items } });
      if (path.endsWith('/onboarding-sequences') && method === 'POST') {
        saved = route.request().postDataJSON();
        items = [...items, { ...saved, _id: draftId, isActive: false }];
        return route.fulfill({ status: 201, json: { item: items[1] } });
      }
      if (path.endsWith(`/${draftId}/activate`)) {
        activated = true;
        items = items.map(item => item._id === draftId ? { ...item, isActive: true } : item);
        return route.fulfill({ json: { item: items[1] } });
      }
      return route.fulfill({ json: { items: [] } });
    });
    await page.goto('/e2e/fixtures/onboarding.html?admin');
    const previous = page.locator('article').filter({ hasText: 'Ancien parcours' });
    await expect(previous.getByText('Active', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Créer depuis le modèle' }).click();
    await expect(page.getByPlaceholder('Nom de la séquence')).toHaveValue('Première commande · recommandé');
    expect(saved).toBeNull();
    expect(activated).toBe(false);
    await page.getByPlaceholder('Ex. Voir le guide').first().fill('Comprendre HDMarket');
    await page.getByPlaceholder('/guide', { exact: true }).first().fill('/products');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Grid fields and delay controls must not create a horizontally clipped editor.
    const heading = page.getByRole('heading', { name: 'Nouvelle séquence' });
    const dialog = heading.locator('xpath=../..');
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.getByRole('button', { name: 'Créer', exact: true }).click();
    const draft = page.locator('article').filter({ hasText: 'Première commande · recommandé' });
    await expect(draft.getByText('Inactive', { exact: true })).toBeVisible();
    expect(saved.isActive).toBeUndefined();
    expect(saved.steps[0].action).toMatchObject({ label: 'Comprendre HDMarket', target: '/products' });
    expect(activated).toBe(false);
    page.once('dialog', d => d.accept());
    await draft.getByRole('button', { name: 'Activer', exact: true }).click();
    await expect(draft.getByText('Active', { exact: true })).toBeVisible();
    await expect(previous.getByText('Active', { exact: true })).toBeVisible();
    expect(activated).toBe(true);
  });
}

test('already-installed PWA follows buying guide instead of receiving a repeated install prompt', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true }));
  let counters = 0;
  const first = { ...enrollment('HDMarket sur votre téléphone', 'pwa-sequence'), doneSteps: 0, totalSteps: 5,
    nextStep: { order: 0, title: 'HDMarket sur votre téléphone', message: 'Installez HDMarket.', action: { enabled: true, type: 'internal_route', target: '/installer-application', label: 'Installer HDMarket' } } };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/onboarding/me/cta')) { counters++; return route.fulfill({ json: { recorded: true } }); }
    if (path.endsWith('/onboarding/me')) return route.fulfill({ json: { onboarding: first } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/e2e/fixtures/onboarding.html');
  await expect(page.getByText('HDMarket est déjà installé',{exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Installer HDMarket'})).toHaveCount(0);
  await page.getByRole('link',{name:'Voir le guide d’achat'}).click();
  await expect(page.getByTestId('destination')).toHaveText('/guide');
  expect(counters).toBe(0);
});
