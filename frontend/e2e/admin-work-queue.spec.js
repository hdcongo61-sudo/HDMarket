import {test,expect} from '@playwright/test';

test('mobile admin bell and canonical pending badges stay distinct and refresh after business action',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let total=5,summaryReads=0;
  const itemId='012345678901234567890123';
  const link='/admin/products?status=pending&productId='+itemId;
  await page.route('**/api/admin/work-queue**',async route=>{
    const url=new URL(route.request().url());
    expect(url.searchParams.get('countryId')).toBe('country-one');
    if(url.pathname.endsWith('/items')){
      const queue=url.searchParams.get('queue');
      await route.fulfill({json:{items:queue==='payments'?[]:[{id:'product:'+itemId,queue:'products',title:'Annonce à examiner',message:'Commode',deepLink:link,priority:'HIGH',createdAt:'2026-12-31T09:00:00Z'}],pagination:{page:1,limit:20,total:queue==='payments'?0:1,pages:1}}});
    }else{
      summaryReads++;
      await route.fulfill({json:{counts:{products:total-3,payments:3,orders:null},pendingTotal:total,urgentCount:1,overdueCount:0}});
    }
  });
  await page.goto('/e2e/fixtures/admin-work-queue.html');
  await expect(page.getByRole('button',{name:/Ouvrir le menu.*5 à traiter/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Notifications.*9 non lues/}).first()).toBeVisible();
  await expect(page.getByRole('heading',{name:'Centre de commande'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Ouvrir le dossier'})).toHaveAttribute('href',link);
  expect(summaryReads).toBe(1);
  await page.getByRole('button',{name:/Ouvrir le menu.*5 à traiter/}).click();
  await expect(page.getByRole('navigation',{name:'Navigation d’administration mobile'}).getByRole('link',{name:/Produits.*2 à traiter/}).first()).toBeVisible();
  await page.getByRole('button',{name:'Fermer le menu',exact:true}).click();
  total=4;
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('hdmarket:admin-counts-refresh')));
  await expect(page.getByRole('button',{name:/Ouvrir le menu.*4 à traiter/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Notifications.*9 non lues/}).first()).toBeVisible();
  await page.getByRole('link',{name:'Ouvrir le dossier'}).click();
  await expect(page.getByText('Annonce ciblée')).toBeVisible();
});
