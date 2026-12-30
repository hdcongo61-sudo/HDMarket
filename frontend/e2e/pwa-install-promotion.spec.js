import { test, expect } from '@playwright/test';

const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1';
const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/136.0.0.0 Mobile Safari/537.36';
const country = { id: 'c'.repeat(24), _id: 'c'.repeat(24), name: 'Congo', code: 'CG', isDefault: true, currency: { code: 'XAF', symbol: 'FCFA', decimals: 0 } };
const settingKey = 'show_home_pwa_install';
async function setup(context, { visible = true, installed = false, founder = false } = {}) {
  const user = { _id: 'a'.repeat(24), id: 'a'.repeat(24), name: 'Test Founder', role: 'founder', accountType: 'person' };
  const token = ['e30', Buffer.from(JSON.stringify({...user, exp: Math.floor(Date.now()/1000)+3600})).toString('base64'), 'fixture'].join('.');
  const writes = [];
  await context.addInitScript(({ installed, founder, user, token }) => {
    if (installed) Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true });
    localStorage.setItem('hd_country_confirmed','true');
    localStorage.setItem('hdmarket:privacy-preference:v2', JSON.stringify({version:'2026-09-20', savedAt:Date.now(),analytics:false,diagnostics:false}));
    if (founder) { localStorage.setItem('qm_user', JSON.stringify(user)); localStorage.setItem('qm_token',token); }
  }, { installed, founder, user, token });
  await context.route('https://**', route => route.abort());
  await context.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (path.endsWith('/countries')) return route.fulfill({json:{countries:[country],currentCountry:country,...country}});
    if (path.endsWith(`/countries/${country.id}`)) return route.fulfill({json:country});
    if (path.endsWith('/settings/public')) return route.fulfill({json:{ app:{}, runtime:{ [settingKey]:visible },defaultCurrency:country.currency,currencies:[country.currency] }});
    if (path.endsWith('/settings/runtime')) return route.fulfill({json:{values:{[settingKey]:visible}}});
    if (path.endsWith('/admin/config/runtime') && url.searchParams.get('category')==='ui') return route.fulfill({json:{items:[{key:settingKey,value:visible},{key:'show_home_usage_guide',value:false}]}});
    if (path.endsWith('/admin/config/runtime/'+settingKey)) {
      const body=req.postDataJSON(); writes.push(body); visible=body.value;
      return route.fulfill({json:{item:{key:settingKey,value:visible},countryId:country.id}});
    }
    if (path.endsWith('/admin/content-reports') || path.endsWith('/admin/networks') || path.endsWith('/admin/prohibited-words')) return route.fulfill({json:[]});
    return route.fulfill({json:{}});
  });
  return writes;
}
async function mockPrompt(page, outcome = 'accepted') {
  await page.evaluate(outcome => {
    window.__promptCalls=0;
    const event=new Event('beforeinstallprompt',{cancelable:true});
    Object.defineProperties(event, { prompt:{value:async () => { window.__promptCalls++; }}, userChoice:{value:Promise.resolve({outcome})} });
    window.dispatchEvent(event);
  },outcome);
}
const card = page => page.getByTestId('home-pwa-install');

test.describe('iPhone browser',()=>{
  test.use({userAgent:ios, viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  test('home CTA opens the iPhone PWA guide; no clipping at 320px',async({context,page},testInfo)=>{
    await setup(context); await page.goto('/');
    await expect(card(page)).toBeVisible({timeout:20000});
    await expect(card(page).getByText('Sans App Store ni Play Store.')).toBeVisible();
    await card(page).screenshot({path:testInfo.outputPath('pwa-install-card.png')});
    await page.setViewportSize({width:320,height:844});
    expect(await card(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await card(page).getByRole('button',{name:'Installer HDMarket'}).click();
    await expect(page).toHaveURL(/installer-application\?platform=ios/);
    await expect(page.getByRole('heading',{name:'Ouvrez HDMarket dans Safari'})).toBeVisible();
    await expect(page.getByRole('heading',{name:'Activez « Ouvrir comme app » si proposé'})).toBeVisible();
  });
  test('dismissal survives reload but an install link remains accessible from the menu',async({context,page})=>{
    await setup(context); await page.goto('/'); await expect(card(page)).toBeVisible({timeout:20000});
    await card(page).getByRole('button',{name:'Masquer la suggestion d’installation'}).click();
    await page.reload(); await expect(card(page)).toHaveCount(0);
    await page.getByRole('button',{name:'Ouvrir le menu'}).first().click();
    const menuLink=page.getByRole('link',{name:'Installer l’application',exact:true});
    await expect(menuLink).toBeVisible(); await menuLink.click(); await expect(page).toHaveURL(/installer-application\?platform=ios/);
    await page.evaluate(()=>localStorage.setItem('hdmarket:pwa-install-snooze-until:v1',String(Date.now()-1)));
    await page.goto('/'); await expect(card(page)).toBeVisible({timeout:20000});
  });
  test('installed application does not show home, menu or footer promotion',async({context,page})=>{
    await setup(context,{installed:true}); await page.goto('/');
    await expect(page.getByRole('navigation',{name:'Catégories'})).toBeVisible({timeout:20000});
    await expect(card(page)).toHaveCount(0); await expect(page.locator('footer a[href*="installer-application"]')).toHaveCount(0);
    await page.getByRole('button',{name:'Ouvrir le menu'}).first().click();
    await expect(page.getByRole('link',{name:'Installer l’application',exact:true})).toHaveCount(0);
    await page.goto('/installer-application?platform=ios');
    await expect(page.getByText('Application déjà installée',{exact:true})).toBeVisible();
  });
});

test.describe('Android browser',()=>{
  test.use({userAgent:android, viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  test('browser-native install event is offered and consumed only once',async({context,page})=>{
    await setup(context); await page.goto('/'); await expect(card(page)).toBeVisible({timeout:20000});
    await mockPrompt(page,'accepted'); await card(page).getByRole('button',{name:'Installer HDMarket'}).click();
    await expect.poll(()=>page.evaluate(()=>window.__promptCalls)).toBe(1); await expect(card(page)).toHaveCount(0);
    expect(page.url()).not.toContain('installer-application');
  });
  test('appinstalled immediately removes invitations and manual fallback is available without prompt',async({context,page})=>{
    await setup(context); await page.goto('/'); await expect(card(page)).toBeVisible({timeout:20000});
    await card(page).getByRole('button',{name:'Installer HDMarket'}).click();
    await expect(page).toHaveURL(/installer-application\?platform=android/);
    await expect(page.getByRole('heading',{name:'Ouvrez HDMarket dans Chrome'})).toBeVisible();
    await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
    await expect(page.getByText('Application déjà installée',{exact:true})).toBeVisible();
  });
});

test.describe('embedded social browser',()=>{
  test.use({userAgent:android+' TikTok 38.0.0 musical_ly',viewport:{width:320,height:844},hasTouch:true,isMobile:true});
  test('direct visitors from TikTok are guided to external Chrome, not falsely offered a native install',async({context,page})=>{
    await setup(context); await page.goto('/?utm_source=tiktok'); await expect(card(page)).toBeVisible({timeout:20000});
    await mockPrompt(page,'accepted'); await card(page).getByRole('button',{name:'Installer HDMarket'}).click();
    await expect(page).toHaveURL(/installer-application\?platform=android/);
    await expect(page.getByText('Vous venez de Facebook, TikTok ou Instagram ?')).toBeVisible();
    await expect(page.getByRole('button',{name:'Copier l’adresse HDMarket'})).toBeVisible();
    expect(await page.evaluate(()=>window.__promptCalls)).toBe(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  });
});

test.describe('founder configuration',()=>{
  test.use({userAgent:ios, viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  test('admin can disable and restore only the home install promotion for the current country',async({context,page})=>{
    const writes=await setup(context,{founder:true});
    const home=await context.newPage(); await home.goto('/'); await expect(card(home)).toBeVisible({timeout:20000});
    await page.goto('/admin/settings#banniere-hero'); const control=page.getByTestId('admin-home-pwa-switch');
    await expect(control).toBeEnabled({timeout:20000}); await control.click(); await expect(control).toHaveAttribute('aria-checked','false');
    await expect(card(home)).toHaveCount(0,{timeout:15000});
    await home.goto('/installer-application?platform=ios'); await expect(home.getByRole('heading',{name:'Ajouter HDMarket à l’écran d’accueil'})).toBeVisible();
    await home.goto('/'); await control.click(); await expect(control).toHaveAttribute('aria-checked','true'); await expect(card(home)).toBeVisible({timeout:15000});
    expect(writes).toEqual([{value:false,countryId:country.id},{value:true,countryId:country.id}]);
    await home.close();
  });
});
