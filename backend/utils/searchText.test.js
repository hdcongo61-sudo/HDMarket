import { describe, expect, it } from 'vitest';
import { buildSearchRegex, normalizeSearchText, normalizeSearchCacheQuery } from './searchText.js';
import { buildRequestCacheKey } from './cacheKeyBuilder.js';

describe('accent-insensitive literal marketplace search', () => {
  it.each([
    ['étagère', 'etagere', ['Étagère murale', 'ETAGERE', 'e\u0301tage\u0300re', 'étagère']],
    ['décoration', 'decoration', ['DÉCORATION', 'decoration', 'décoration']],
    ['canapé', 'canape', ['Canapé', 'Canape', 'CANAPÉ']],
    ['façade', 'facade', ['Façade', 'façade', 'Facade']],
    ['cœur', 'coeur', ['Miroir cœur', 'Miroir coeur', 'COEUR', 'CŒUR']],
    ['chêne', 'chene', ['Chêne', 'CHENE', 'che\u0302ne']],
    ['Électroménager', 'electromenager', ['Électroménager', 'Electromenager', 'électroménager']]
  ])('uses exactly the same regex for %s and %s', (accented, plain, records) => {
    const a = buildSearchRegex(accented), b = buildSearchRegex(plain);
    expect(a.source).toBe(b.source);
    expect(a.flags).toBe(b.flags);
    expect(records.every(record => a.test(record) && b.test(record))).toBe(true);
    expect(a.test('un article complètement différent')).toBe(false);
  });
  it('handles punctuation literally, exact category matching, and rejects oversized or invalid queries', () => {
    const regex = buildSearchRegex('Étagère (A)+.*');
    expect(regex.test('etagere (A)+.*')).toBe(true);
    expect(regex.test('Étagère AAA')).toBe(false);
    const exact = buildSearchRegex('Électroménager', {exact:true});
    expect(exact.test('electromenager')).toBe(true);
    expect(exact.test('Petit électroménager')).toBe(false);
    for (const value of ['', '   ', null, 123, 'a'.repeat(201), 'a\0b']) expect(buildSearchRegex(value)).toBeNull();
    expect(normalizeSearchText('  ÉTAGÈRE  ')).toBe('etagere');
    // Non-Latin marks remain meaningful.
    expect(normalizeSearchText('مَرْحَبًا')).not.toBe(normalizeSearchText('مرحبا'));
  });
  it('shares equivalent cache keys while keeping filters, countries and accounts separate', () => {
    const query={q:'étagère',category:'Décoration',page:'2',limit:'12',onlineExclusive:'true'};
    const req={baseUrl:'/api/products',route:{path:'/public'},query,countryContext:{code:'CG'},user:{id:'viewer-a'}};
    const key = (r) => buildRequestCacheKey(r,{queryTransform:normalizeSearchCacheQuery});
    const a=key(req), b=key({...req,query:{...query,q:'ETAGERE',category:'Decoration'}});
    expect(a).toBe(b);
    expect(a).not.toBe(buildRequestCacheKey(req));
    expect(a).not.toBe(key({...req,query:{...query,page:'1'}}));
    expect(a).not.toBe(key({...req,countryContext:{code:'CD'}}));
    expect(a).not.toBe(key({...req,user:{id:'viewer-b'}}));
    expect(normalizeSearchCacheQuery({page:'1'})).toEqual({page:'1'});
  });
});
