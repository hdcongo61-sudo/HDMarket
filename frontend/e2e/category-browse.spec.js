import { expect, test } from '@playwright/test';
const country = { id:'a'.repeat(24), code:'CG', name:'Congo', isDefault:true, currency:{code:'XAF'} };
const tree = [
  { _id:'1'.repeat(24), level:0, slug:'electronics', name:'Électronique & High-Tech', iconKey:'Smartphone', publicProductCount:0, children:[
    {_id:'2'.repeat(24),level:1,slug:'telephones',name:'Téléphones',publicProductCount:0}] },
  { _id:'3'.repeat(24), level:0, slug:'home', name:'Maison & Jardin', iconKey:'Home', publicProductCount:3, children:[
    {_id:'4'.repeat(24),level:1,slug:'meubles',name:'Meubles',publicProductCount:2},
    {_id:'5'.repeat(24),level:1,slug:'decoration',name:'Décoration',publicProductCount:1}] },
  { _id:'6'.repeat(24), level:0, slug:'fashion', name:'Mode & Accessoires', iconKey:'Shirt', publicProductCount:1, children:[
    {_id:'7'.repeat(24),level:1,slug:'vetements-femme',name:'Vêtements Femme',publicProductCount:1}] }
];
const collections = [
  {slug:'maison-meubles-tv',name:'Meubles TV & living',rootSlug:'home',parent:'meubles',productCount:1},
  {slug:'maison-tables-basses',name:'Tables basses & d’appoint',rootSlug:'home',parent:'meubles',productCount:1},
  {slug:'maison-miroirs',name:'Miroirs',rootSlug:'home',parent:'decoration',productCount:1}
];
const mk = (id,title,category) => ({_id:id.repeat(24),slug:'a-'+id,title,category,price:8500,status:'approved',images:[],user:{_id:'8'.repeat(24),name:'Boutique Test'}});
const furniture = [mk('a','Meuble TV Test','meubles'),mk('b','Table basse Test','meubles')];
const mirror=mk('c','Miroir Test','decoration'), fashion=mk('d','Robe Test','vetements-femme');
const items=[...furniture,mirror,fashion];
async function setup(page,width) {
  const requests=[];
  await page.setViewportSize({width,height:844});
  await page.route('https://**',route=>route.abort());
  await page.route('**/api/**', route => {
    const u=new URL(route.request().url()),p=u.pathname;
    if (p.includes('countries')) return route.fulfill({json:{countries:[country],currentCountry:country,country}});
    if (p.endsWith('/categories/tree')) return route.fulfill({json:{tree,browseCollections:collections}});
    if (p.endsWith('/products/public')) {
      const cat=u.searchParams.get('category');
      if (cat) requests.push(cat);
      const found=cat==='home'?[...furniture,mirror]:cat==='meubles'?furniture:cat==='maison-meubles-tv'?[furniture[0]]:cat==='maison-miroirs'||cat==='decoration'?[mirror]:cat==='fashion'||cat==='vetements-femme'?[fashion]:cat?[]:items;
      return route.fulfill({json:{items:found,pagination:{page:1,pages:1,total:found.length,limit:12}}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
  const confirm=page.getByRole('button',{name:'Continuer avec Congo'});
  await confirm.click({timeout:15000});
  const reject=page.getByRole('button',{name:'Tout refuser'});
  if(await reject.isVisible())await reject.click();
  return requests;
}

test('mobile highlights populated families, searchable full catalog, root and detailed filters', async ({page})=>{
  const requests=await setup(page,390);
  const rail=page.getByRole('navigation',{name:'Catégories',exact:true});
  await expect(rail.getByRole('button',{name:'Maison & Jardin'})).toBeVisible();
  await expect(rail.getByRole('button',{name:'Électronique & High-Tech'})).toHaveCount(0);
  await rail.getByRole('button',{name:'Toutes les catégories'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('button',{name:/Électronique & High-Tech/})).toBeVisible();
  const search=dialog.getByRole('searchbox',{name:'Rechercher une catégorie'});
  await search.fill('decoration');
  await expect(dialog.getByRole('link',{name:/Décoration/})).toBeVisible();
  await search.fill('miroir');
  await expect(dialog.getByRole('link',{name:/Miroirs/})).toBeVisible();
  await dialog.getByRole('link',{name:/Miroirs/}).click();
  await expect(page).toHaveURL(/\/categories\/maison-miroirs$/);
  await expect(page.getByRole('heading',{name:'Miroirs',exact:true})).toBeVisible();
  await expect(page.getByText('Miroir Test',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('Meuble TV Test',{exact:true})).toHaveCount(0);
  expect(requests).toContain('maison-miroirs');
  await page.getByRole('link',{name:'Tout · Maison & Jardin'}).click();
  await expect(page).toHaveURL(/\/categories\/home$/);
  await expect(page.getByRole('heading',{name:'Maison & Jardin',exact:true})).toBeVisible();
  await expect(page.getByText('Meuble TV Test',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('Miroir Test',{exact:true}).first()).toBeVisible();
  expect(requests).toContain('home');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('desktop family links and Mode shortcuts use the complete live category, preserving legacy links',async({page})=>{
  const requests=await setup(page,1366);
  const nav=page.getByRole('navigation',{name:'Catégories de produits'});
  await nav.getByRole('link',{name:'Maison & Jardin'}).click();
  await expect(page).toHaveURL(/\/categories\/home$/);
  await expect(page.getByText('Miroir Test',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('Meuble TV Test',{exact:true}).first()).toBeVisible();
  await page.getByRole('navigation',{name:'Sous-catégories'}).getByRole('link',{name:/Meubles TV & living/}).click();
  await expect(page).toHaveURL(/\/categories\/maison-meubles-tv$/);
  await expect(page.getByText('Meuble TV Test',{exact:true}).first()).toBeVisible();
  await expect(page.getByText('Miroir Test',{exact:true})).toHaveCount(0);
  await page.goto('/categories/pret-porter',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('heading',{name:'Mode & Accessoires',exact:true})).toBeVisible();
  await expect(page.getByText('Robe Test',{exact:true}).first()).toBeVisible();
  expect(requests).toContain('fashion');
});
