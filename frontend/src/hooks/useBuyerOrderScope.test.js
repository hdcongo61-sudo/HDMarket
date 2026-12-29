import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { buyerOrderKeys, buyerOrderRequest, makeBuyerOrderScope, readBuyerOrderPreview } from './useBuyerOrderScope';

describe('buyer order query scope', () => {
  const user = { _id: 'buyer-a', token: 'bearer-a', role: 'user', accountType: 'person' };
  const cg = makeBuyerOrderScope(user, { id: 'CG' });
  const otherUser = makeBuyerOrderScope({ ...user, _id: 'buyer-b' }, { id: 'CG' });
  const otherMarket = makeBuyerOrderScope(user, { id: 'CD' });
  it('isolates lists, summaries and details by account and country', () => {
    const params = { limit: 12, status: 'all' };
    for (const other of [otherUser, otherMarket]) {
      expect(buyerOrderKeys.list(cg, params)).not.toEqual(buyerOrderKeys.list(other, params));
      expect(buyerOrderKeys.detail(cg, 'same-id')).not.toEqual(buyerOrderKeys.detail(other, 'same-id'));
      expect(buyerOrderKeys.summary(cg)).not.toEqual(buyerOrderKeys.summary(other));
    }
    expect(buyerOrderKeys.list(cg, params)).not.toEqual(buyerOrderKeys.list(cg, { ...params, status: 'active' }));
    expect(JSON.stringify(buyerOrderKeys.detail(cg, 'same-id'))).not.toContain(user.token);
  });
  it('previews only a list record belonging to the current account and market', () => {
    const client = new QueryClient();
    const order = { _id: 'same-id', status: 'confirmed', totalAmount: 100 };
    client.setQueryData(buyerOrderKeys.list(cg, { status: 'all' }), { pages: [{ items: [order] }] });
    expect(readBuyerOrderPreview(client, cg, 'same-id')?.order).toEqual(order);
    expect(readBuyerOrderPreview(client, otherUser, 'same-id')).toBeUndefined();
    expect(readBuyerOrderPreview(client, otherMarket, 'same-id')).toBeUndefined();
    client.clear();
  });
  it('retains generic invalidation prefixes and locks requests to the original scope', () => {
    expect(buyerOrderKeys.listRoot(cg).slice(0, 3)).toEqual(['orders', 'list', 'user']);
    expect(buyerOrderKeys.detail(cg, 'id').slice(0, 4)).toEqual(['orders', 'detail', 'user', 'id']);
    const request = buyerOrderRequest(cg);
    expect(request.skipCache).toBe(true);
    expect(request.headers['x-country-id']).toBe('CG');
    expect(request.matchesAuthSession('bearer-a')).toBe(true);
    expect(request.matchesAuthSession('bearer-b')).toBe(false);
  });
});
