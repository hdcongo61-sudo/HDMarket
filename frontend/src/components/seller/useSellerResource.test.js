import { describe, it, expect, vi, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import api from '../../services/api';
import { sellerReadConfig, sellerResourceKey, sellerResourceOptions } from './useSellerResource';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));

const scope = {id:'seller-a',key:'seller-a:cg:user:shop',token:'session-a',countryId:'cg'};
const countryB = { ...scope, key:'seller-a:other:user:shop',countryId:'other' };
const accountB = {id:'seller-b',key:'seller-b:cg:user:shop',token:'session-b',countryId:'cg'};

afterEach(() => vi.clearAllMocks());

describe('seller request cache', () => {
  it('separates account, country, endpoint and filter and never uses an old session for a read', () => {
    const a = sellerResourceKey(scope, '/products');
    expect(sellerResourceKey(scope, '/products')).toEqual(a);
    expect(sellerResourceKey(countryB, '/products')).not.toEqual(a);
    expect(sellerResourceKey(accountB, '/products')).not.toEqual(a);
    expect(sellerResourceKey(scope, '/orders/seller/summary')).not.toEqual(a);
    expect(sellerResourceKey(scope, '/quotations/seller', {status:'PENDING'}))
      .not.toEqual(sellerResourceKey(scope, '/quotations/seller', {status:'ACCEPTED'}));
    const request = sellerReadConfig(scope);
    expect(request.matchesAuthSession('session-b')).toBe(false);
    expect(request.matchesAuthSession('session-a')).toBe(true);
    expect(request).toMatchObject({skipCache:true,skipDedupe:true,keepOnNavigation:true,headers:{'x-country-id':'cg'}});
  });

  it('deduplicates a shared initial load and does not request fresh data again while fresh', async () => {
    const client = new QueryClient();
    const options = sellerResourceOptions(scope, '/products');
    api.get.mockResolvedValueOnce({data:[{_id:'a'}]});
    try {
      const results = await Promise.all([client.fetchQuery(options),client.fetchQuery(options),client.fetchQuery(options)]);
      expect(results).toEqual(Array(3).fill([{_id:'a'}]));
      expect(await client.fetchQuery(options)).toEqual([{_id:'a'}]);
      expect(api.get).toHaveBeenCalledTimes(1);
      expect(client.getQueryData(sellerResourceKey(countryB,'/products'))).toBeUndefined();
      expect(client.getQueryData(sellerResourceKey(accountB,'/products'))).toBeUndefined();
    } finally { client.clear(); }
  });

  it('preserves good data on failed refresh and correctly caches a genuinely empty catalog', async () => {
    const client = new QueryClient();
    const options = sellerResourceOptions(scope,'/products');
    try {
      api.get.mockResolvedValueOnce({data:[{_id:'a'}]});
      await client.fetchQuery(options);
      api.get.mockRejectedValueOnce(new Error('offline'));
      await expect(client.fetchQuery({...options,staleTime:0})).rejects.toThrow('offline');
      expect(client.getQueryData(options.queryKey)).toEqual([{_id:'a'}]);
      api.get.mockResolvedValueOnce({data:[]});
      expect(await client.fetchQuery({...options,staleTime:0})).toEqual([]);
      expect(client.getQueryData(options.queryKey)).toEqual([]);
    } finally { client.clear(); }
  });
  it('clears cached records on explicit authorization denial, while keeping ordinary refresh errors non-destructive', async () => {
    const client = new QueryClient();
    const options = sellerResourceOptions(scope,'/products');
    try {
      api.get.mockResolvedValueOnce({data:[{_id:'a'}]});
      await client.fetchQuery(options);
      api.get.mockRejectedValueOnce({response:{status:403}});
      await expect(client.fetchQuery({...options,staleTime:0})).rejects.toMatchObject({response:{status:403}});
      expect(client.getQueryData(options.queryKey)).toBeNull();
    } finally {client.clear();}
  });

});
