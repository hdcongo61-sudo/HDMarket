import { afterEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { clearSellerSessionMemory, getSellerWorkspaceMemory, SELLER_CACHE_RETENTION_MS, SELLER_LISTING_PREVIEW_KEY, sellerPreviewGeneration } from './sellerSessionMemory';
import { projectSellerListings, readSellerListingPreview, sellerPreviewIdentity, writeSellerListingPreview } from './sellerListingPreview';

const scope = {id:'a',token:'bearer-a',key:'a:cg:user:shop',countryId:'cg'};
afterEach(()=>{ clearSellerSessionMemory(); vi.unstubAllGlobals(); });

describe('seller return memory',()=>{
  it('keeps preferences through workspace exits, but not across login or country changes',()=>{
    const memory = getSellerWorkspaceMemory(scope);
    memory.tabMemory.set('products.statusFilter','pending');
    expect(getSellerWorkspaceMemory({...scope}).tabMemory.get('products.statusFilter')).toBe('pending');
    expect(getSellerWorkspaceMemory({...scope,key:'a:other:user:shop'}).tabMemory.size).toBe(0);
    expect(getSellerWorkspaceMemory({...scope,token:'different'}).tabMemory.size).toBe(0);
    clearSellerSessionMemory();
    expect(getSellerWorkspaceMemory(scope)).not.toBe(memory);
  });
  it('projects just display fields and never stores payment or credential-bearing images',()=>{
    expect(projectSellerListings([{title:'Table',price:100,status:'approved',images:['https://example.com/a?secret=1'],payment:{secret:'x'},description:'private'}]))
      .toEqual({total:1,rows:[{title:'Table',price:100,status:'approved',image:'',category:''}]});
    expect(projectSellerListings([{images:['https://name:password@example.com/a']}]).rows[0].image).toBe('');
  });
  it('requires the same account, country and bearer session, expires and rejects late writes after logout',async()=>{
    const records = new Map();
    vi.stubGlobal('window',{sessionStorage:{getItem:k=>records.get(k)||null,setItem:(k,v)=>records.set(k,v),removeItem:k=>records.delete(k)}});
    vi.stubGlobal('crypto',webcrypto);
    const identity = await sellerPreviewIdentity(scope);
    expect(identity).not.toContain(scope.token);
    const now = Date.now();
    const generation = sellerPreviewGeneration();
    writeSellerListingPreview(identity,[{title:'Table',price:100,payment:{secret:'x'}}],now,generation);
    expect(records.get(SELLER_LISTING_PREVIEW_KEY)).not.toContain('payment');
    expect(readSellerListingPreview(identity,now).rows[0].title).toBe('Table');
    expect(readSellerListingPreview(await sellerPreviewIdentity({...scope,token:'different'}),now)).toBeNull();
    expect(readSellerListingPreview(await sellerPreviewIdentity({...scope,key:'a:other:user:shop',countryId:'other'}),now)).toBeNull();
    expect(readSellerListingPreview(await sellerPreviewIdentity({...scope,key:'b:cg:user:shop',id:'b'}),now)).toBeNull();
    expect(readSellerListingPreview(identity,now+SELLER_CACHE_RETENTION_MS+1)).toBeNull();
    clearSellerSessionMemory();
    writeSellerListingPreview(identity,[{title:'Private'}],now,generation);
    expect(records.has(SELLER_LISTING_PREVIEW_KEY)).toBe(false);
  });
});
