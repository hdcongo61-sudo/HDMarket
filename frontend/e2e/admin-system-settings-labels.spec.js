import { test, expect } from '@playwright/test';

const user = { _id: 'a'.repeat(24), id: 'a'.repeat(24), name: 'Test founder', role: 'founder', accountType: 'person' };
const fees = { commissionRate: 0, boostEnabled: true, shopConversionAmount: 50000, maxUploadImages: 8,
  installmentMinPercent: 25, installmentMaxDuration: 90, deliveryOTPExpirationMinutes: 15,
  escrowAutoReleaseDelayMinutes: 180, escrowDisputeEnabled: true };
const labels = ['Taux commission (%)', 'Boost activé', 'Montant devenir boutique', 'Max images upload',
  'Tranche min (%)', 'Durée max tranche (jours)', 'Expiration OTP livraison (min)',
  'Libération automatique (minutes)', 'Litiges escrow activés', 'Délai maximum de litige (minutes)',
  'Acompte minimum escrow (%)', 'Seuil commande grande valeur (FCFA)', 'Importance des vues',
  'Importance de la conversion', 'Importance du revenu', 'Pénalité score litige', 'Fenêtre litige (heures)', 'Max litiges / mois'];

async function setup(page) {
  const writes = [];
  const token = ['e30', Buffer.from(JSON.stringify({ ...user, exp: Math.floor(Date.now()/1000) + 3600 })).toString('base64url'), 'fixture'].join('.');
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem('qm_user', JSON.stringify(user));
    localStorage.setItem('qm_token', token);
    localStorage.setItem('hd_country_confirmed', 'true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20',savedAt:Date.now(),analytics:false,diagnostics:false}));
  }, {user, token});
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/users/profile')) return route.fulfill({json:user});
    if (path.endsWith('/admin/settings')) return route.fulfill({json:{feesAndRules:fees}});
    if (path.includes('/admin/settings/') && req.method() === 'PATCH') {
      writes.push({key:path.split('/').at(-1),...req.postDataJSON()});
      return route.fulfill({json:{success:true}});
    }
    if (path.endsWith('/settings/runtime')) return route.fulfill({json:{values:{}}});
    if (path.endsWith('/admin/config/runtime')) return route.fulfill({json:{items:[]}});
    if (path.endsWith('/admin/content-reports') || path.endsWith('/admin/networks') || path.endsWith('/admin/prohibited-words')) return route.fulfill({json:[]});
    return route.fulfill({json:{}});
  });
  await page.goto('/admin/system-settings', { waitUntil:'domcontentloaded' });
  await expect(page.getByRole('heading',{name:'Frais & règles'})).toBeVisible({timeout:20000});
  await expect(page.locator('[data-fee-key]')).toHaveCount(18);
  return writes;
}

for (const width of [320, 390, 768, 1280]) {
  test(`all fee setting labels are fully readable with accessible controls at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:844});
    await setup(page);
    expect(await page.locator('[data-fee-key] label').allTextContents()).toEqual(labels);
    const layout = await page.locator('[data-fee-key]').evaluateAll(rows => rows.map(row => {
      const label = row.querySelector('label');
      const control = row.querySelector('input, [role="switch"]');
      const rect = label.getBoundingClientRect(), field = control.getBoundingClientRect(), box = row.getBoundingClientRect();
      const style = getComputedStyle(label);
      const range = document.createRange(); range.selectNodeContents(label);
      return {
        key:row.dataset.feeKey,
        wrapped:style.whiteSpace !== 'nowrap' && style.textOverflow !== 'ellipsis',
        textFits:[...range.getClientRects()].every(r=>r.right<=box.right+1 && r.left>=box.left-1),
        fieldFits:field.right<=box.right+1 && field.left>=box.left-1,
        separate:rect.bottom<=field.top+1 || rect.right<=field.left+1,
        stacked:rect.bottom<=field.top+1
      };
    }));
    for (const row of layout) {
      expect(row.wrapped,row.key).toBe(true);
      expect(row.textFits,row.key).toBe(true);
      expect(row.fieldFits,row.key).toBe(true);
      expect(row.separate,row.key).toBe(true);
      if (width<640) expect(row.stacked,row.key).toBe(true);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    if(width===390) await page.locator('[data-fee-key=commissionRate]').screenshot({path:'/tmp/hdmarket-admin-labels-mobile.png'});
  });
}

test('search, inline field save and mobile quick save still operate on the correct keys', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  const writes=await setup(page);
  await page.getByPlaceholder('Rechercher un réglage (nom ou clé)…').fill('Montant devenir boutique');
  await expect(page.locator('[data-fee-key]')).toHaveCount(1);
  await page.getByLabel('Montant devenir boutique',{exact:true}).fill('45000');
  await page.getByRole('button',{name:'Enregistrer Montant devenir boutique',exact:true}).click();
  await expect.poll(()=>writes).toEqual([{key:'shopConversionAmount',value:45000}]);
  await page.getByPlaceholder('Rechercher un réglage (nom ou clé)…').fill('');
  await page.getByLabel('Durée max tranche (jours)',{exact:true}).fill('120');
  await page.getByRole('switch',{name:'Boost activé'}).click();
  await expect(page.getByText('2 modification(s) en attente')).toBeVisible();
  const quickSave=page.getByText('Actions rapides',{exact:true}).locator('../..').getByRole('button');
  await quickSave.click();
  await expect.poll(()=>writes).toEqual([{key:'shopConversionAmount',value:45000},{key:'boostEnabled',value:false},{key:'installmentMaxDuration',value:120}]);
  await expect(page.getByText('Aucune modification en attente',{exact:true})).toBeVisible();
});
