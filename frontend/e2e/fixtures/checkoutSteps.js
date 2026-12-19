import { expect } from '@playwright/test';

export async function advanceToPayment(page, checkSummary) {
  await expect(page.getByTestId('cart-loading')).toHaveText('false');
  await page.getByRole('button', { name: 'Vérifier la commande' }).click();
  if (checkSummary) await checkSummary();
  await page.getByRole('button', { name: 'Passer au paiement' }).click();
}
