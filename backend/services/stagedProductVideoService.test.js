import { beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import StagedProductVideo from '../models/stagedProductVideoModel.js';
import Product from '../models/productModel.js';
import { uploadToCloudinary, destroyCloudinaryAsset } from '../utils/cloudinaryUploader.js';
import { stageProductVideo, videoStageId, isSupportedStageVideo, resolveStagedVideo, cleanupStagedProductVideos, markVideoAttached } from './stagedProductVideoService.js';
vi.mock('../models/stagedProductVideoModel.js', () => ({ default: { findOne: vi.fn(), findOneAndUpdate: vi.fn(), countDocuments: vi.fn(), create: vi.fn(), updateOne: vi.fn(), deleteOne: vi.fn(), find: vi.fn() } }));
vi.mock('../models/productModel.js', () => ({ default: { exists: vi.fn() } }));
vi.mock('../utils/cloudinaryUploader.js', () => ({ getCloudinaryFolder: parts => ['hdmarket', ...parts].join('/'), uploadToCloudinary: vi.fn(), destroyCloudinaryAsset: vi.fn() }));
const scope = { userId: 'seller', countryId: 'cg', key: 'a'.repeat(32) };
const buffer = Buffer.alloc(32);
buffer.write('ftyp', 4);
const file = { buffer, mimetype: 'video/mp4' };
const ready = { _id: videoStageId(scope), key: scope.key, digest: crypto.createHash('sha256').update(buffer).digest('hex'), muted: true, state: 'ready', publicId: `hdmarket/products/staged-videos/${videoStageId(scope)}`, url: 'https://example.invalid/video.mp4' };
beforeEach(() => { vi.resetAllMocks(); StagedProductVideo.updateOne.mockResolvedValue({ modifiedCount: 1 }); });
describe('staged listing video', () => {
  it('validates content and scopes keys to seller and country', () => {
    expect(isSupportedStageVideo(file)).toBe(true);
    expect(isSupportedStageVideo({ ...file, buffer: Buffer.alloc(32) })).toBe(false);
    expect(isSupportedStageVideo({ ...file, mimetype: 'image/jpeg' })).toBe(false);
    expect(videoStageId(scope)).not.toBe(videoStageId({ ...scope, userId: 'other' }));
    expect(videoStageId(scope)).not.toBe(videoStageId({ ...scope, countryId: 'other' }));
  });
  it('reuses confirmed upload and rejects changed audio intent on the same key', async () => {
    StagedProductVideo.findOne.mockResolvedValue(ready);
    StagedProductVideo.findOneAndUpdate.mockResolvedValue(ready);
    expect(await stageProductVideo(scope, file, true)).toBe(ready);
    await expect(stageProductVideo(scope, file, false)).rejects.toMatchObject({code:'VIDEO_STAGE_CONTENT_CHANGED'});
    expect(uploadToCloudinary).not.toHaveBeenCalled();
  });
  it('optimizes the video with no audio when requested and verifies provider receipt', async () => {
    StagedProductVideo.findOne.mockResolvedValue(null);
    StagedProductVideo.countDocuments.mockResolvedValue(0);
    StagedProductVideo.create.mockResolvedValue({});
    StagedProductVideo.findOneAndUpdate.mockResolvedValue(ready);
    uploadToCloudinary.mockResolvedValue({ public_id: ready.publicId, secure_url: ready.url, width: 720, height: 1280, duration: 5 });
    expect(await stageProductVideo(scope, file, true)).toBe(ready);
    expect(uploadToCloudinary).toHaveBeenCalledWith(expect.objectContaining({resourceType:'video',options:expect.objectContaining({public_id:ready._id,format:'mp4',transformation:expect.arrayContaining([expect.objectContaining({audio_codec:'none'})])})}));
  });
  it('does not confirm an incomplete or unexpectedly audible video', async () => {
    StagedProductVideo.findOne.mockResolvedValue(null);
    StagedProductVideo.countDocuments.mockResolvedValue(0);
    StagedProductVideo.create.mockResolvedValue({});
    uploadToCloudinary.mockResolvedValue({public_id:ready.publicId,secure_url:ready.url,width:720,height:1280,duration:5,audio:{codec:'aac'}});
    await expect(stageProductVideo(scope,file,true)).rejects.toMatchObject({code:'VIDEO_STAGE_PROVIDER_INVALID'});
    expect(StagedProductVideo.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('rejects missing, foreign or different audio receipts; extends a valid receipt lease', async () => {
    StagedProductVideo.findOneAndUpdate.mockResolvedValueOnce(null).mockResolvedValueOnce(ready).mockResolvedValueOnce(ready);
    await expect(resolveStagedVideo({...scope,muted:true})).rejects.toMatchObject({code:'VIDEO_STAGE_MISSING'});
    await expect(resolveStagedVideo({...scope,muted:false})).rejects.toMatchObject({code:'VIDEO_STAGE_MISSING'});
    expect(await resolveStagedVideo({...scope,muted:true})).toBe(ready);
    expect(StagedProductVideo.findOneAndUpdate.mock.calls[0][0]).toMatchObject({user:scope.userId,countryId:scope.countryId,key:scope.key,state:{$in:['ready','attached']}});
    await markVideoAttached(ready);
    expect(StagedProductVideo.updateOne).toHaveBeenCalledWith({_id:ready._id,state:'ready'},{$set:{state:'attached'}});
  });
  it('cleans orphan videos but never destroys an actual listing reference', async () => {
    const a={...ready,_id:'referenced',publicId:'keep'}, b={...ready,_id:'orphan',publicId:'discard',url:'other'};
    StagedProductVideo.find.mockReturnValue({select:()=>({sort:()=>({limit:()=>({lean:async()=>[a,b]})})})});
    StagedProductVideo.findOneAndUpdate.mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    Product.exists.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    destroyCloudinaryAsset.mockResolvedValue({result:'ok'});
    await cleanupStagedProductVideos();
    expect(Product.exists).toHaveBeenCalledWith({video:a.url});
    expect(StagedProductVideo.updateOne).toHaveBeenCalledWith({_id:'referenced',state:'deleting'},{$set:{state:'attached'}});
    expect(destroyCloudinaryAsset).toHaveBeenCalledExactlyOnceWith('discard',{resourceType:'video'});
  });
});
