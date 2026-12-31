import { describe,expect,it,vi } from 'vitest';
import { createProductPhotoQueue,transferProductPhoto,createPhotoKey } from './productPhotoUpload';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const keys=['1','2','3'].map(s=>s.repeat(32)),file=new File(['photo'],'photo.png',{type:'image/png'});
describe('product photo upload queue',()=>{
 it('assigns independent photo revision keys',()=>{expect(createPhotoKey()).toMatch(/^[a-f0-9]{32}$/);expect(createPhotoKey()).not.toBe(createPhotoKey());});
 it('does not resend an existing server receipt',async()=>{
   const client={get:vi.fn(async()=>({data:{key:keys[0],state:'ready'}})),post:vi.fn()};
   await transferProductPhoto({key:keys[0],file,countryId:'country',token:'session',progress:vi.fn()},client);
   expect(client.post).not.toHaveBeenCalled();const config=client.get.mock.calls[0][1];expect(config.headers['x-country-id']).toBe('country');expect(config.matchesAuthSession('other')).toBe(false);
 });
 it('uploads only missing bytes and reports progress',async()=>{
   const progress=vi.fn();const client={get:vi.fn(async()=>{throw{response:{status:404}}}),post:vi.fn(async(_url,data,config)=>{config.onUploadProgress({loaded:3,total:4});expect(data.get('photo').name).toBe('photo.png');return{data:{key:keys[0],state:'ready'}};})};
   await transferProductPhoto({key:keys[0],file,countryId:'country',token:'session',progress},client);expect(client.post).toHaveBeenCalledTimes(1);expect(progress).toHaveBeenCalledWith(75);
 });
 it('bounds parallel transfers and retries only a failed photo',async()=>{
   let statuses={};const pending={};const transfer=vi.fn(({key})=>new Promise((resolve,reject)=>{pending[key]={resolve,reject};}));
   const queue=createProductPhotoQueue({countryId:'country',readToken:()=> 'token',onChange:value=>{statuses=value},transfer});
   queue.setPhotos(keys.map(uploadKey=>({uploadKey,file})));await tick();expect(transfer).toHaveBeenCalledTimes(2);
   pending[keys[0]].resolve();await tick();expect(transfer).toHaveBeenCalledTimes(3);
   pending[keys[1]].reject({response:{status:422,data:{message:'invalid'}}});pending[keys[2]].resolve();await tick();
   expect(statuses[keys[0]].state).toBe('ready');expect(statuses[keys[1]].state).toBe('error');
   queue.retry([keys[1]]);await tick();expect(transfer).toHaveBeenCalledTimes(4);expect(transfer.mock.calls.at(-1)[0].key).toBe(keys[1]);
   pending[keys[1]].resolve();await tick();expect(statuses[keys[1]].state).toBe('ready');queue.dispose();
 });
 it('fails closed without a captured session token',async()=>{
   let statuses={};const transfer=vi.fn();const queue=createProductPhotoQueue({onChange:value=>{statuses=value},transfer});queue.setPhotos([{uploadKey:keys[0],file}]);await tick();expect(transfer).not.toHaveBeenCalled();expect(statuses[keys[0]].state).toBe('error');queue.dispose();
 });
});
