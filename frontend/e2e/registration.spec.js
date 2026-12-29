import { test, expect } from '@playwright/test';

test('email signup ignores an obsolete email response and lets the user correct a duplicate phone', async ({ page }) => {
  let releaseFirst;
  const firstSend = new Promise(resolve => { releaseFirst = resolve; });
  let sends = 0;
  let submitted;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/register/send-code') && ++sends === 1) await firstSend;
    if (path.endsWith('/register/verify-code')) {
      return route.fulfill({ json: { registrationProof: 'a'.repeat(64) } });
    }
    if (path.endsWith('/auth/register')) {
      submitted = route.request().postData();
      return route.fulfill({ status: 409, json: { code: 'PHONE_ALREADY_USED' } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/register', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#register-first-name')).toBeVisible();
  await page.getByRole('button', { name: 'Tout refuser' }).click();
  for (const label of [/Continuer avec Congo/]) {
    const button = page.getByRole('button', { name: label }).first();
    if (await button.isVisible()) await button.click();
  }
  await page.locator('#register-first-name').fill('Test');
  await page.locator('#register-last-name').fill('Inscription');
  const phone = page.locator('#register-phone');
  await phone.fill('060000002');
  const email = page.locator('#register-email');
  await email.fill('first@example.com');
  const send = page.getByRole('button', { name: "Recevoir le code par e-mail" });
  await send.click();
  await expect.poll(() => sends).toBe(1);
  await email.fill('second@example.com');
  const completed = page.waitForResponse(r => r.url().includes('/register/send-code'));
  releaseFirst();
  await completed;
  await send.click();
  await page.getByLabel('Chiffre 1', { exact: true }).fill('123456');
  await page.getByRole('button', { name: /Continuer/ }).last().click();
  await page.locator('#register-password').fill('ExamplePass123');
  await page.locator('#register-confirm-password').fill('ExamplePass123');
  await page.locator('#register-form input[type=checkbox]').press('Space');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(phone).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'numéro de téléphone' }).first()).toBeVisible();
  expect(submitted).toContain('060000002');
  expect(submitted).toContain('second@example.com');
  expect(submitted).toContain('name="registrationProof"');
});
