import { expect, test } from '@playwright/test';

const path = '/e2e/fixtures/conversion.html';
const campaign = '&utm_source=facebook&utm_medium=paid_social&utm_campaign=lancement_hdmarket&fbclid=not-retained';
const expected = { source: 'facebook', medium: 'paid_social', campaign: 'lancement_hdmarket', evidence: 'utm' };
test.setTimeout(60_000);
test.beforeEach(async ({ page }) => {
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => route.fulfill({ json: { items: [] } }));
  await page.addInitScript(() => { window.open = () => null; localStorage.setItem('test-auth', '1'); });
});

for (const allowed of [true, false]) {
  test(`actual registered checkout carries campaign after navigation only with consent (${allowed})`, async ({ page }) => {
    await page.addInitScript(allowed => {
      localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({ version: '2026-09-20', savedAt: Date.now(), analytics: allowed, diagnostics: false }));
    }, allowed);
    await page.goto(path + '?screen=payment' + campaign, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: /Payer avec PawaPay/ })).toBeVisible();
    if (allowed) {
      await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('hdmarket:marketing_attribution'))?.source)).toBe('facebook');
    } else {
      expect(await page.evaluate(() => sessionStorage.getItem('hdmarket:marketing_attribution'))).toBeNull();
    }
    // A subsequent checkout URL has no marketing params.
    await page.goto(path + '?screen=payment', { waitUntil: 'domcontentloaded' });
    let payload;
    await page.route('**/api/payments/pawapay/checkouts', route => {
      payload = route.request().postDataJSON();
      return route.fulfill({ status: 400, json: { message: 'Simulation uniquement' } });
    });
    await page.getByRole('button', { name: /Payer avec PawaPay/ }).click();
    await expect.poll(() => !!payload).toBe(true);
    expect(payload.actionContext.kind).toBe('ORDER_CHECKOUT');
    if (allowed) expect(payload.actionContext.acquisition).toEqual({ marketing: expected });
    else expect(payload.actionContext).not.toHaveProperty('acquisition');
    expect(JSON.stringify(payload)).not.toContain('not-retained');
  });
}
