import { test, expect } from '@playwright/test';

test('startup recovers without transition events and keeps a wordmark for a failed logo', async ({ page }) => {
  await page.route('**/splash-test', route => route.fulfill({
    contentType: 'text/html', body: '<html><body><div id="root"></div></body></html>'
  }));
  await page.route('**/missing-brand.png', route => route.abort());
  await page.goto('/splash-test');
  await page.evaluate(async () => {
    const { default: React } = await import('/node_modules/.vite-tailwind4/deps/react.js');
    const { default: ReactDOM } = await import('/node_modules/.vite-tailwind4/deps/react-dom_client.js');
    const { default: BootSplash } = await import('/src/components/BootSplash.jsx');
    window.splashDone = 0;
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(BootSplash, {
      logoSrc: '/missing-brand.png', minDuration: 600,
      onDone: () => { window.splashDone++; }
    }));
  });
  await page.addStyleTag({ content: '.hdsplash { transition: none !important; }' });
  await expect(page.locator('.hdsplash-wordmark')).toHaveText('HDMarket');
  await expect(page.locator('.hdsplash')).toHaveCount(0);
  expect(await page.evaluate(() => window.splashDone)).toBe(1);
});

test('launch screen precedes the app even when opening a deep link', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ json: {} }));
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/src/main.jsx*', async route => {
    await gate;
    await route.continue();
  });
  await page.goto('/confidentialite', { waitUntil: 'commit' });
  try {
    await expect(page.locator('#launch-screen')).toBeVisible();
    await expect(page.locator('#root')).toBeHidden();
  } finally {
    release();
  }
  await expect(page.locator('#launch-screen')).toBeHidden({ timeout: 20000 });
  await expect(page.locator('#mes-droits')).toBeVisible();
  await expect(page.locator('#root')).not.toHaveAttribute('inert', '');
});

test('the enabled admin artwork never opens a second splash, including on standalone app resume', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = query => query === '(display-mode: standalone)'
      ? {matches:true,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}
      : original(query);
  });
  let release;
  const gate = new Promise(resolve=>{ release=resolve; });
  await page.route('**/api/**',async route=>{
    if (new URL(route.request().url()).pathname.endsWith('/settings/splash')) {
      await gate;
      return route.fulfill({json:{splashImage:'/images/market-launch.webp',splashEnabled:true,splashDurationSeconds:30}});
    }
    return route.fulfill({json:{}});
  });
  try {
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await expect(page.locator('#launch-screen')).toBeHidden();
    await expect(page.locator('#root')).not.toHaveAttribute('inert','');
    // The admin settings can arrive after the app is already interactive.
    release();
    await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('hdmarket:launch-config:v1')||'null')?.image)).toBe('/images/market-launch.webp');
    await expect(page.getByRole('button',{name:'Passer',exact:true})).toHaveCount(0);
    await expect(page.locator('#main-content')).toBeVisible();
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.locator('#launch-screen')).toBeHidden();
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:false});
      Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    });
    await expect(page.locator('#launch-screen')).toBeHidden();
    await expect(page.locator('#root')).not.toHaveAttribute('inert','');
    await expect(page.getByRole('button',{name:'Passer',exact:true})).toHaveCount(0);
  } finally {release();}
});

test('a cached custom artwork replaces the initial loader and can be skipped, never opening another screen', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(()=>localStorage.setItem('hdmarket:launch-config:v1', JSON.stringify({
    image:'/images/market-launch.webp',seconds:30,savedAt:Date.now()
  })));
  await page.route('**/api/**',route=>route.fulfill({json:{splashEnabled:true,splashImage:'/images/market-launch.webp',splashDurationSeconds:30}}));
  let release;
  const gate = new Promise(resolve=>{release=resolve;});
  await page.route('**/src/main.jsx*',async route=>{ await gate; await route.continue(); });
  await page.goto('/',{waitUntil:'commit'});
  try {
    await expect(page.locator('#launch-screen')).toHaveAttribute('data-variant','custom');
    await expect(page.locator('#launch-custom')).toBeVisible();
    await expect(page.locator('.hd-boot-art')).toBeHidden();
    await expect(page.locator('#root')).toBeHidden();
  } finally {release();}
  const skip = page.getByRole('button',{name:'Passer',exact:true});
  await expect(skip).toBeVisible();
  await skip.click();
  await expect(page.locator('#launch-screen')).toBeHidden();
  await expect(page.getByRole('button',{name:'Passer',exact:true})).toHaveCount(0);
  await expect(page.locator('#root')).not.toHaveAttribute('inert','');
});

test('a failed custom artwork falls back to the bundled launch without blocking a deep link', async ({page})=>{
  await page.addInitScript(()=>localStorage.setItem('hdmarket:launch-config:v1', JSON.stringify({
    image:'/missing-launch.png',seconds:30,savedAt:Date.now()
  })));
  await page.route('**/missing-launch.png',route=>route.abort());
  await page.route('**/api/**',route=>route.fulfill({json:{}}));
  let release;
  const gate = new Promise(resolve=>{release=resolve;});
  await page.route('**/src/main.jsx*',async route=>{await gate; await route.continue();});
  await page.goto('/',{waitUntil:'commit'});
  try {
    await expect(page.locator('#launch-screen')).toHaveAttribute('data-variant','default');
    await expect(page.locator('.hd-boot-art')).toBeVisible();
  } finally {release();}
  await expect(page.locator('#launch-screen')).toBeHidden();
  await expect(page.locator('#root')).not.toHaveAttribute('inert','');
  await page.goto('/login',{waitUntil:'domcontentloaded'});
  await expect(page.locator('input[type="password"]')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#launch-screen')).toBeHidden();
});
