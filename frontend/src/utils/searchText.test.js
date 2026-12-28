import { afterEach, describe, expect, it, vi } from 'vitest';
const records = vi.hoisted(() => new Map());
vi.mock('./storage.js', () => ({default:{
  get: async k=>records.get(k)||null, set:async(k,v)=>{records.set(k,v);return true;},
  keys:async()=>[...records.keys()],remove:async k=>records.delete(k)
}}));
import { normalizeSearchText, matchesSearchText, searchSnapshotTerm, splitSearchHighlights } from './searchText';
import { getCachedSearch, setCachedSearch } from './searchCache';

afterEach(()=>records.clear());

describe('client search accent folding',()=>{
  it.each([['Étagère','etagere'],['E\u0301TAGÈRE','etagere'],['Canapé','canape'],['Décoration','decoration'],['Cœur','coeur'],['Façade','facade']])('matches %s and %s without changing displayed labels',(a,b)=>{
    expect(normalizeSearchText(a)).toEqual(normalizeSearchText(b));
    expect(matchesSearchText(a,b)).toBe(true);
    expect(matchesSearchText(b,a)).toBe(true);
    expect(searchSnapshotTerm(a)).toBe(searchSnapshotTerm(b));
  });
  it('highlights original accented text and composed ligatures without changing spelling',()=>{
    expect(splitSearchHighlights('Étagère murale, e\u0301tagère en bois','ETAGERE')).toEqual([
      {text:'Étagère',match:true},{text:' murale, ',match:false},{text:'e\u0301tagère',match:true},{text:' en bois',match:false}
    ]);
    expect(splitSearchHighlights('Miroir cœur','coeur')).toEqual([{text:'Miroir ',match:false},{text:'cœur',match:true}]);
  });
  it('shares new search cache entries across spellings, but not filters/accounts/countries or legacy caches',async()=>{
    const filters={cacheScope:'viewer-a:CG',category:'meubles'};
    const data={products:[{title:'Étagère'}],shops:[],categories:[]};
    records.set('hdmarket:search-cache:etagere:'+JSON.stringify(filters),{data:{products:[]},timestamp:Date.now()});
    expect(await getCachedSearch('etagere',filters)).toBeNull();
    await setCachedSearch('étagère',filters,data);
    expect(await getCachedSearch('etagere',filters)).toEqual(data);
    expect(await getCachedSearch('ÉTAGÈRE',filters)).toEqual(data);
    expect(await getCachedSearch('etagere',{...filters,category:'autre'})).toBeNull();
    expect(await getCachedSearch('etagere',{...filters,cacheScope:'viewer-b:CG'})).toBeNull();
    expect(await getCachedSearch('etagere',{...filters,cacheScope:'viewer-a:CD'})).toBeNull();
  });
});
