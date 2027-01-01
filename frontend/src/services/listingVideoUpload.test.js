import { describe, expect, it, vi } from 'vitest';
import { prepareListingVideo, transferListingVideo, LISTING_VIDEO_MAX_BYTES } from './listingVideoUpload';
import { createProductPhotoQueue } from './productPhotoUpload';
vi.mock('./api',()=>({default:{}}));
const key='a'.repeat(32), file=new File(['bytes'],'sample.mov',{type:'video/quicktime'});
const ready={data:{key,state:'ready',muted:false}};
const scope={key,file,muted:false,countryId:'cg',token:'seller-token',signal:new AbortController().signal,progress:vi.fn()};
describe('listing video background transfer',()=>{
  it('normalizes iOS empty MIME and rejects invalid video files',()=>{
    expect(prepareListingVideo(new File(['x'],'sample.mov')).type).toBe('video/quicktime');
    expect(()=>prepareListingVideo(new File(['x'],'sample.pdf',{type:'application/pdf'}))).toThrow();
    expect(()=>prepareListingVideo(new File([],'sample.mp4',{type:'video/mp4'}))).toThrow();
    expect(()=>prepareListingVideo({name:'large.mp4',type:'video/mp4',size:LISTING_VIDEO_MAX_BYTES+1})).toThrow(/35 Mo/);
  });
  it('checks the scoped receipt before retrying and never sends bytes again when ready',async()=>{
    const client={get:vi.fn().mockResolvedValue(ready),post:vi.fn()};
    await transferListingVideo(scope,client);
    expect(client.post).not.toHaveBeenCalled();
    expect(client.get.mock.calls[0][1].matchesAuthSession('other')).toBe(false);
  });
  it('uploads media only after a missing receipt and sends exact mute intent',async()=>{
    const client={get:vi.fn().mockRejectedValue({response:{status:404}}),post:vi.fn().mockResolvedValue({...ready,data:{...ready.data,muted:true}})};
    await transferListingVideo({...scope,muted:true},client);
    expect(client.post.mock.calls[0][1].get('muted')).toBe('true');
    expect(client.post.mock.calls[0][1].get('video').name).toBe(file.name);
    expect(client.post.mock.calls[0][2].headers['x-country-id']).toBe('cg');
  });
  it('does not accept a stale or incomplete server receipt',async()=>{
    const client={get:vi.fn().mockResolvedValue({...ready,data:{...ready.data,muted:true}}),post:vi.fn()};
    await expect(transferListingVideo(scope,client)).rejects.toThrow();
    expect(client.post).not.toHaveBeenCalled();
  });
  it('passes captured audio intent to the single background upload queue',async()=>{
    const transfer=vi.fn().mockResolvedValue(undefined), onChange=vi.fn();
    const queue=createProductPhotoQueue({transfer,readToken:()=>scope.token,onChange,countryId:'cg',concurrency:1,mediaLabel:'vidéo'});
    queue.setPhotos([{uploadKey:key,file,muted:true}]);
    await vi.waitFor(()=>expect(transfer).toHaveBeenCalledWith(expect.objectContaining({key,muted:true,token:scope.token})));
    await vi.waitFor(()=>expect(onChange).toHaveBeenLastCalledWith({[key]:{state:'ready',progress:100,message:''}}));
    queue.dispose();
  });
});
