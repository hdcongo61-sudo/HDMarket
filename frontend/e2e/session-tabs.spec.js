import { test, expect } from '@playwright/test';

test('an independent tab restores a temporary login and observes sign-out', async ({ context, page }) => {
  await context.route('**/api/**', route => route.fulfill({ json: {} }));
  await page.goto('/robots.txt');
  await page.evaluate(async () => {
    const { default: storage } = await import('/src/utils/storage.js');
    await storage.restoreTabSession();
    storage.setRememberMe(false);
    await storage.set('qm_token', 'fixture');
    await storage.set('qm_user', { id: 'buyer' });
  });
  const tab = await context.newPage();
  await tab.goto('/robots.txt');
  const restored = await tab.evaluate(async () => {
    const { default: storage } = await import('/src/utils/storage.js');
    await storage.restoreTabSession();
    return [await storage.get('qm_token'), await storage.get('qm_user'), localStorage.getItem('qm_token')];
  });
  expect(restored).toEqual(['fixture', { id: 'buyer' }, null]);
  await page.evaluate(async () => {
    const { default: storage } = await import('/src/utils/storage.js');
    await storage.remove('qm_token');
    await storage.remove('qm_user');
    storage.setRememberMe(true);
  });
  expect(await tab.evaluate(async () => (await import('/src/utils/storage.js')).default.get('qm_token'))).toBeNull();
});
