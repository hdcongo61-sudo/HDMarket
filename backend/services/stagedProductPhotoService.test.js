import { beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import StagedProductPhoto from '../models/stagedProductPhotoModel.js';
import Product from '../models/productModel.js';
import { uploadToCloudinary, destroyCloudinaryAsset } from '../utils/cloudinaryUploader.js';
import { parseStagedKeys, stageId, isSupportedStageImage, stageProductPhoto, resolveStagedPhotos, cleanupStagedProductPhotos } from './stagedProductPhotoService.js';
vi.mock('../models/stagedProductPhotoModel.js',()=>({default:{findOne:vi.fn(),findOneAndUpdate:vi.fn(),countDocuments:vi.fn(),create:vi.fn(),updateOne:vi.fn(),updateMany:vi.fn(),deleteOne:vi.fn(),find:vi.fn()}}));
vi.mock('../models/productModel.js',()=>({default:{exists:vi.fn()}}));
vi.mock('../utils/cloudinaryUploader.js',()=>({getCloudinaryFolder:segments=>['hdmarket',...segments].join('/'),uploadToCloudinary:vi.fn(),destroyCloudinaryAsset:vi.fn()}));
vi.mock('./imageStudioService.js',()=>({default:{analyze:()=>({compliance:{status:'approved'}})}}));
const scope={userId:'seller-a',countryId:'country-a',key:'1'.repeat(32)};
const png=Buffer.alloc(30);Buffer.from([137,80,78,71,13,10,26,10]).copy(png);
const file={buffer:png,size:png.length,mimetype:'image/png'};
const digest=crypto.createHash('sha256').update(png).digest('hex');
const ready={_id:stageId(scope),key:scope.key,digest,state:'ready',url:'https://example.invalid/photo',width:800,height:600,editedCompliant:true};
beforeEach(()=>vi.resetAllMocks());
describe('staged listing photos',()=>{
 it('scopes keys to owner and market, rejects invalid/duplicate references',()=>{
   expect(stageId(scope)).not.toBe(stageId({...scope,userId:'other'}));
   expect(stageId(scope)).not.toBe(stageId({...scope,countryId:'other'}));
   expect(parseStagedKeys(JSON.stringify([scope.key]))).toEqual([scope.key]);
   expect(()=>parseStagedKeys(JSON.stringify([scope.key,scope.key]))).toThrow();
   expect(()=>parseStagedKeys('["https://arbitrary.invalid/a"]')).toThrow();
 });
 it('verifies actual image signatures',()=>{
   expect(isSupportedStageImage(file)).toBe(true);expect(isSupportedStageImage({...file,buffer:Buffer.alloc(40)})).toBe(false);
   expect(isSupportedStageImage({...file,mimetype:'application/pdf'})).toBe(false);
 });
 it('reuses confirmed revisions without a duplicate provider upload',async()=>{
   StagedProductPhoto.findOne.mockResolvedValue(ready);StagedProductPhoto.findOneAndUpdate.mockResolvedValue(ready);
   expect(await stageProductPhoto(scope,file)).toBe(ready);expect(uploadToCloudinary).not.toHaveBeenCalled();
   expect(StagedProductPhoto.findOneAndUpdate.mock.calls[0][0]).toMatchObject({user:scope.userId,countryId:scope.countryId,key:scope.key,digest});
 });
 it('rejects different content under the same revision key',async()=>{
   StagedProductPhoto.findOne.mockResolvedValue({...ready,digest:'wrong'});
   await expect(stageProductPhoto(scope,file)).rejects.toMatchObject({status:409,code:'PHOTO_STAGE_CONTENT_CHANGED'});
   expect(uploadToCloudinary).not.toHaveBeenCalled();
 });
 it('uses a deterministic provider ID and verifies the result before marking ready',async()=>{
   StagedProductPhoto.findOne.mockResolvedValue(null);StagedProductPhoto.countDocuments.mockResolvedValue(0);StagedProductPhoto.create.mockResolvedValue({});StagedProductPhoto.findOneAndUpdate.mockResolvedValue(ready);
   uploadToCloudinary.mockResolvedValue({public_id:`hdmarket/products/staged/${ready._id}`,secure_url:ready.url,width:800,height:600});
   expect(await stageProductPhoto(scope,file)).toBe(ready);
   expect(uploadToCloudinary).toHaveBeenCalledWith(expect.objectContaining({options:expect.objectContaining({public_id:ready._id,overwrite:true})}));
 });
 it('rejects incomplete or foreign photo references',async()=>{
   StagedProductPhoto.findOneAndUpdate.mockResolvedValue(null);
   await expect(resolveStagedPhotos({...scope,keys:[scope.key]})).rejects.toMatchObject({status:409,code:'PHOTO_STAGE_MISSING'});
   expect(StagedProductPhoto.findOneAndUpdate.mock.calls[0][0]).toMatchObject({user:scope.userId,countryId:scope.countryId,state:{$in:['ready','attached']}});
 });
 it('resolves media in the requested cover order',async()=>{
   const second='2'.repeat(32);StagedProductPhoto.findOneAndUpdate.mockResolvedValueOnce({...ready,key:second,url:'second'}).mockResolvedValueOnce(ready);
   const photos={record:vi.fn()};expect((await resolveStagedPhotos({...scope,keys:[second,scope.key],photos})).map(x=>x.url)).toEqual(['second',ready.url]);expect(photos.record).toHaveBeenCalledTimes(2);
 });
 it('cleanup keeps referenced product media even if bookkeeping was interrupted',async()=>{
   const a={...ready,_id:'referenced',publicId:'keep'},b={...ready,_id:'orphan',publicId:'discard',url:'other'};
   StagedProductPhoto.find.mockReturnValue({select:()=>({sort:()=>({limit:()=>({lean:async()=>[a,b]})})})});
   StagedProductPhoto.findOneAndUpdate.mockResolvedValueOnce(a).mockResolvedValueOnce(b);Product.exists.mockResolvedValueOnce(true).mockResolvedValueOnce(false);destroyCloudinaryAsset.mockResolvedValue({result:'ok'});
   await cleanupStagedProductPhotos();
   expect(StagedProductPhoto.updateOne).toHaveBeenCalledWith({_id:'referenced',state:'deleting'},{$set:{state:'attached'}});
   expect(destroyCloudinaryAsset).toHaveBeenCalledExactlyOnceWith('discard',{resourceType:'image'});
   expect(StagedProductPhoto.deleteOne).toHaveBeenCalledExactlyOnceWith({_id:'orphan',state:'deleting'});
 });
});
