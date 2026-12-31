import { afterEach, describe, expect, it, vi } from 'vitest';
import { toggleProductBoost, listBoostProductCandidatesAdmin } from './productController.js';
import { toggleShopBoost } from './shopController.js';
import Product from '../models/productModel.js';
import User from '../models/userModel.js';
import BoostRequest from '../models/boostRequestModel.js';
import ProductAuditLog from '../models/productAuditLogModel.js';
import * as cache from '../utils/cache.js';
import * as notify from '../utils/notificationService.js';
import * as slugs from '../utils/slugUtils.js';
const id='b'.repeat(24), admin={id:'a'.repeat(24),role:'founder'};
const past=new Date(Date.now()-86400000*2), future=new Date(Date.now()+86400000*2);
const res=()=>({status:vi.fn().mockReturnThis(),json:vi.fn()});
const next=error=>{throw error};
afterEach(()=>vi.restoreAllMocks());
const product=()=>({_id:id,status:'approved',title:'Test',boosted:true,boostStartDate:past,boostEndDate:past,boostedAt:past,boostScore:12,user:{_id:'c'.repeat(24)},save:vi.fn(async()=>{})});
const shop=()=>({_id:id,accountType:'shop',shopVerified:true,shopName:'Test',shopBoosted:true,shopBoostStartDate:past,shopBoostEndDate:past,shopBoostedAt:past,shopBoostScore:12,save:vi.fn(async()=>{})});
describe('manual administration and paid boost isolation',()=>{
 it.each(['product','shop'])('refuses to overwrite an unresolved paid %s campaign',async kind=>{
   const record=kind==='product'?product():shop();
   if(kind==='product')vi.spyOn(Product,'findById').mockReturnValue({populate:async()=>record});
   else vi.spyOn(User,'findById').mockResolvedValue(record);
   const request=vi.spyOn(BoostRequest,'exists').mockResolvedValue({_id:'paid'});
   const response=res();
   await (kind==='product'?toggleProductBoost:toggleShopBoost)({params:{id},user:admin,body:{}},response,next);
   expect(request).toHaveBeenCalled();expect(response.status).toHaveBeenCalledWith(409);
   expect(record.save).not.toHaveBeenCalled();
 });
 it('renews an expired product without clearing its flag, applies a compare-and-save snapshot',async()=>{
   const record=product();vi.spyOn(Product,'findById').mockReturnValue({populate:async()=>record});vi.spyOn(BoostRequest,'exists').mockResolvedValue(null);
   vi.spyOn(User,'findById').mockReturnValue({select:async()=>({name:'Admin test'})});
   vi.spyOn(ProductAuditLog,'create').mockResolvedValue({});
   vi.spyOn(cache,'invalidateProductCache').mockResolvedValue(0);vi.spyOn(notify,'createNotification').mockResolvedValue(null);
   const response=res();
   await toggleProductBoost({params:{id},user:admin,body:{enabled:true,expectedStatus:'expired',expected:{boostStartDate:past,boostEndDate:past,boostedAt:past},boostEndDate:future.toISOString()}},response,next);
   expect(record.boosted).toBe(true);expect(record.boostEndDate).toEqual(future);
   expect(record.$where).toEqual({boosted:true,boostStartDate:past,boostEndDate:past,boostedAt:past,status:'approved'});
   expect(record.save).toHaveBeenCalledOnce();expect(response.json).toHaveBeenCalledWith(expect.objectContaining({boosted:true,isCurrentlyBoosted:true}));
 });
 it('editing an active shop preserves original ranking and activation metadata',async()=>{
   const record={...shop(),shopBoostEndDate:future,shopBoostedByName:'Original'};
   vi.spyOn(User,'findById').mockResolvedValue(record);vi.spyOn(BoostRequest,'exists').mockResolvedValue(null);
   vi.spyOn(cache,'invalidateShopCache').mockResolvedValue(0);vi.spyOn(cache,'invalidateProductCache').mockResolvedValue(0);
   const end=new Date(Date.now()+86400000*4),response=res();
   await toggleShopBoost({params:{id},user:admin,body:{enabled:true,expectedStatus:'active',expected:{shopBoostStartDate:past,shopBoostEndDate:future,shopBoostedAt:past},shopBoostStartDate:past.toISOString(),shopBoostEndDate:end.toISOString()}},response,next);
   expect(record.shopBoostEndDate).toEqual(end);expect(record.shopBoostScore).toBe(12);expect(record.shopBoostedAt).toEqual(past);expect(record.shopBoostedByName).toBe('Original');
   expect(record.save).toHaveBeenCalledOnce();expect(response.json).toHaveBeenCalled();
 });
 it('server-side list returns actual pagination and paid protection for an expired row',async()=>{
   const row={...product(),slug:'test'};const chain={sort:vi.fn().mockReturnThis(),skip:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),populate:vi.fn().mockReturnThis(),lean:vi.fn(async()=>[row])};
   const find=vi.spyOn(Product,'find').mockReturnValue(chain);vi.spyOn(Product,'countDocuments').mockResolvedValue(25);
   vi.spyOn(slugs,'ensureModelSlugsForItems').mockResolvedValue(null);vi.spyOn(BoostRequest,'distinct').mockResolvedValue([id]);
   const response=res();await listBoostProductCandidatesAdmin({user:admin,query:{boostStatus:'expired',page:2,limit:12}},response,next);
   expect(find.mock.calls[0][0]).toMatchObject({status:'approved',$and:[{boosted:true,boostEndDate:{$lt:expect.any(Date)}}]});
   expect(chain.skip).toHaveBeenCalledWith(12);
   expect(response.json).toHaveBeenCalledWith(expect.objectContaining({items:[expect.objectContaining({manualBoostStatus:'expired',paidBoostProtected:true})],pagination:{total:25,pages:3,page:2,limit:12}}));
 });
});
