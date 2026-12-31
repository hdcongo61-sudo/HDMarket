import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

if (process.argv.includes('--render-only') && process.env.RENDER !== 'true') process.exit(0);

const site = 'https://www.hdmarket.store';
const api = 'https://hdmarket-backend.onrender.com/api';
const staticPages = ['/', '/products', '/shops/verified', '/guide', '/installer-application', '/help'];
const path = fileURLToPath(new URL('../public/sitemap.xml', import.meta.url));
const safeSlug = value => typeof value === 'string' && value.trim() && !/[/?#\\\s]/u.test(value) && value.length <= 250 ? encodeURIComponent(value) : '';
const deadline = Date.now() + 30_000;
const fetchPublic = async route => {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error('Sitemap refresh time budget reached');
  const response = await fetch(api + route, { headers: { 'x-country-code': 'CG' }, signal: AbortSignal.timeout(Math.min(remaining, 15_000)) });
  if (!response.ok) throw new Error(`Public catalogue HTTP ${response.status}`);
  return response.json();
};
const urls = new Set(staticPages.map(page => site + page));
async function build() {
  let count = 0;
  for (let page = 1; page <= 1000; page++) {
    const data = await fetchPublic(`/products/public?sort=new&page=${page}&limit=50`);
    if (!Array.isArray(data.items) || !Number.isFinite(Number(data.pagination?.pages))) throw new Error('Invalid public products response');
    for (const product of data.items) {
      const slug = safeSlug(product.slug);
      if (slug && product.status === 'approved') urls.add(site + '/product/' + slug);
    }
    count += data.items.length;
    if (page >= data.pagination.pages || !data.items.length) break;
    if (page === 1000) throw new Error('Catalogue exceeded one sitemap (50,000 URLs)');
  }
  for (let page = 1; page <= 250; page++) {
    const shops = await fetchPublic(`/shops?limit=200&page=${page}&withViews=false&withRatings=false&withProductCounts=false`);
    if (!Array.isArray(shops)) throw new Error('Invalid public shops response');
    for (const shop of shops) {
      const slug = safeSlug(shop.slug);
      if (slug) urls.add(site + '/shop/' + slug);
    }
    if (shops.length < 200) break;
    if (page === 250) throw new Error('Shop list exceeded one sitemap');
  }
  if (urls.size > 50_000) throw new Error('Sitemap exceeded maximum URL count');
  const escapeXml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + [...urls].sort().map(url => '  <url><loc>' + escapeXml(url) + '</loc></url>').join('\n') + '\n</urlset>\n';
  await writeFile(path + '.tmp', xml, 'utf8');
  await rename(path + '.tmp', path);
  console.log(`Sitemap generated: ${urls.size} public URLs from ${count} catalogue entries.`);
}
try {
  await build();
} catch (error) {
  // A transient API outage must never replace the last valid catalogue or
  // break an unrelated production build. A committed sitemap is the fallback.
  await readFile(path, 'utf8');
  console.warn('Sitemap kept at the last successful snapshot:', error.message);
}
