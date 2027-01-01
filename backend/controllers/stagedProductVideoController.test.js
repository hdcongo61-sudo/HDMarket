import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getStagedVideoStatus, uploadStagedVideo, requireListingVideoUpload } from './stagedProductVideoController.js';
import { stageProductVideo, findStagedVideo } from '../services/stagedProductVideoService.js';
vi.mock('../services/countryService.js',()=>({ensureDefaultCountry:vi.fn(async()=>({_id:'cg'}))}));
vi.mock('../services/stagedProductVideoService.js',()=>({
  validVideoStageKey:key=>/^[a-f0-9]{32}$/.test(key),
  stageProductVideo:vi.fn(),findStagedVideo:vi.fn()
}));
vi.mock('../utils/cloudinaryUploader.js',()=>({isCloudinaryConfigured:()=>true}));
vi.mock('../utils/restrictionCheck.js',()=>({isRestricted:user=>Boolean(user.restricted),getRestrictionMessage:()=> 'Restreint'}));
const key='a'.repeat(32);
const request=()=>({params:{key},user:{id:'seller',accountType:'shop',shopVerified:true,countryId:'cg'},countryContext:{countryId:'cg'},body:{muted:'true'},file:{name:'file'}});
const response=()=>{const res={set:vi.fn(),status:vi.fn(),json:vi.fn()};res.status.mockReturnValue(res);return res;};
beforeEach(()=>vi.clearAllMocks());
describe('listing video route',()=>{
  it('rejects guests of the shop feature, unverified shops, restrictions, and wrong markets before upload',()=>{
    for(const changes of [{accountType:'person'},{shopVerified:false},{restricted:true},{countryId:'other'}]){
      const req=request(),res=response(),next=vi.fn();Object.assign(req.user,changes);
      requireListingVideoUpload(req,res,next);
      expect(res.status).toHaveBeenCalledWith(403);expect(next).not.toHaveBeenCalled();
    }
    const req=request(),res=response(),next=vi.fn();
    requireListingVideoUpload(req,res,next);
    expect(next).toHaveBeenCalledOnce();
  });
  it('stages only the authenticated seller and market and exposes receipt without public asset URL',async()=>{
    const req=request(),res=response();
    stageProductVideo.mockResolvedValue({muted:true,url:'https://example.invalid/private'});
    await uploadStagedVideo(req,res);
    expect(stageProductVideo).toHaveBeenCalledWith({userId:'seller',countryId:'cg',key},req.file,true);
    expect(res.set).toHaveBeenCalledWith('Cache-Control','private, no-store');
    expect(res.json).toHaveBeenCalledWith({key,state:'ready',muted:true});
  });
  it('reports missing receipts, does not allow invalid audio state',async()=>{
    const req=request(),res=response();
    findStagedVideo.mockResolvedValue(null);
    await getStagedVideoStatus(req,res);
    expect(res.status).toHaveBeenCalledWith(404);
    req.body.muted='other';
    await uploadStagedVideo(req,res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(stageProductVideo).not.toHaveBeenCalled();
  });
});
