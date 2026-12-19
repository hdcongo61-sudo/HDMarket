import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const url = new URL(process.argv[2] || 'https://www.hdmarket.store/');
const expected = process.argv[3] || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[a-f0-9]{40}$/i.test(expected)) throw new Error('Expected a full Git commit SHA');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const visit of ['fresh', 'returning']) {
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
    if (!response?.ok()) throw new Error('Storefront HTTP ' + response?.status());
    await page.waitForFunction(() => document.querySelector('#root')?.childElementCount > 0,
      undefined, { timeout: 20000 });
    const info = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker?.getRegistration();
      return {
        revision: document.querySelector('meta[name="hdmarket-revision"]')?.content || 'unknown',
        entry: document.querySelector('script[type="module"][src]')?.src,
        worker: registration?.active?.scriptURL || null
      };
    });
    console.log({ visit, ...info, servedByWorker: response.fromServiceWorker() });
    if (info.revision !== expected || !info.entry) process.exitCode = 1;
    if (visit === 'fresh') {
      await page.waitForFunction(() => navigator.serviceWorker?.controller, undefined,
        { timeout: 10000 }).catch(() => {});
    }
  }
} finally {
  await browser.close();
}
