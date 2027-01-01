import { test, expect } from '@playwright/test';

const videoBytes = Buffer.alloc(32);
videoBytes.write('ftyp',4);
const file = { name:'presentation.mp4',mimeType:'video/mp4',buffer:videoBytes };
const path = '/e2e/fixtures/product-form.html?embedded&edit&country=cg';
async function setup(page) {
  const receipts=new Map(), uploads=[];
  let fail=false, savedBody='';
  await page.route('https://fonts.googleapis.com/**', route=>route.abort());
  await page.route('https://fonts.gstatic.com/**', route=>route.abort());
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    const stage=path.match(/\/products\/media\/video-stage\/([a-f0-9]{32})$/);
    if(stage){
      const key=stage[1];
      if(route.request().method()==='GET')return route.fulfill(receipts.has(key)?{json:{key,state:'ready',muted:receipts.get(key)}}:{status:404,json:{message:'Vidéo à envoyer.'}});
      const muted=/name="muted"\r?\n\r?\ntrue/.test(route.request().postData()||'');
      uploads.push({key,muted});
      if(fail)return route.fulfill({status:422,json:{message:'Transfert interrompu.'}});
      receipts.set(key,muted);
      return route.fulfill({json:{key,state:'ready',muted}});
    }
    if(path.endsWith('/products/test-product')){
      savedBody=route.request().postData()||'';
      return route.fulfill({json:{_id:'test-product'}});
    }
    return route.fulfill({json:{}});
  });
  return {uploads,receipts,setFail:value=>fail=value,body:()=>savedBody};
}
async function selectVideo(page) {
  await page.getByRole('navigation').getByRole('button',{name:'Photos'}).click();
  await page.getByRole('button',{name:/Vidéo de l’annonce/}).click();
  await page.locator('#product-form-video-input').setInputFiles(file);
}
test('selected listing video uploads early and ready receipt survives reopening without reupload',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {uploads,body}=await setup(page);
  await page.goto(path);
  await selectVideo(page);
  await expect(page.getByText('Vidéo prête à joindre à l’annonce',{exact:true}).first()).toBeVisible();
  expect(uploads).toHaveLength(1);
  expect(body()).toBe('');
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await expect(page.getByRole('button',{name:'Enregistrer les modifications'})).toBeEnabled();
  await page.reload();
  await page.getByRole('button',{name:'Reprendre',exact:true}).click();
  await expect(page.getByText('Vidéo prête à joindre à l’annonce',{exact:true}).first()).toBeVisible();
  expect(uploads).toHaveLength(1);
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await page.getByRole('button',{name:'Enregistrer les modifications'}).click();
  await expect.poll(()=>body()).toContain(uploads[0].key);
  expect(body()).toContain('stagedVideoKey');
  expect(body()).not.toMatch(/name="video";\s*filename=/);
  await expect.poll(()=>page.evaluate(()=>window.formSaved)).toBe(true);
});
test('network failure blocks save without discarding video; retry checks same receipt first',async({page})=>{
  await page.setViewportSize({width:320,height:844});
  const {uploads,setFail,body}=await setup(page);
  setFail(true);
  await page.goto(path);
  await selectVideo(page);
  await expect(page.getByRole('button',{name:'Réessayer la vidéo'})).toBeVisible();
  await page.getByRole('navigation').getByRole('button',{name:'Vérification'}).click();
  await expect(page.getByRole('button',{name:'Enregistrer les modifications'})).toBeDisabled();
  expect(body()).toBe('');
  setFail(false);
  await page.getByRole('button',{name:'Réessayer la vidéo'}).click();
  await expect(page.getByRole('button',{name:'Enregistrer les modifications'})).toBeEnabled();
  expect(uploads).toHaveLength(2);
  expect(uploads[0].key).toBe(uploads[1].key);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
