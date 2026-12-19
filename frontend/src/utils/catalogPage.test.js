import { beforeEach, expect, it, vi } from 'vitest';
import api from '../services/api';
import { loadOfflineSnapshot, saveOfflineSnapshot } from './offlineSnapshots';
import { readCatalogPage } from './catalogPage';

vi.mock('../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('./offlineSnapshots', () => ({ loadOfflineSnapshot: vi.fn(), saveOfflineSnapshot: vi.fn() }));

const key = 'products:CG:mobile:shoes';
const params = { page: 1, category: 'shoes' };
const items = [{ _id: 'shoe' }];
const unavailable = { response: { status: 503 } };

beforeEach(() => vi.resetAllMocks());

it('accepts a confirmed empty list and replaces an older snapshot', async () => {
  api.get.mockResolvedValue({ data: { items: [] } });
  expect(await readCatalogPage(key, params)).toEqual({ data: { items: [] }, stale: false });
  expect(saveOfflineSnapshot).toHaveBeenCalledWith(key, { items: [] });
});

it('does not interpret a malformed success as an empty catalog', async () => {
  api.get.mockResolvedValue({ data: {} });
  await expect(readCatalogPage(key, params)).rejects.toThrow();
  expect(saveOfflineSnapshot).not.toHaveBeenCalled();
});

it.each([unavailable, { code: 'ECONNABORTED' }, { code: 'ERR_NETWORK' }])(
  'labels saved products as stale after a transient failure %#', async failure => {
    api.get.mockRejectedValue(failure);
    loadOfflineSnapshot.mockResolvedValue({ items });
    expect(await readCatalogPage(key, params)).toEqual({ data: items, stale: true });
    expect(loadOfflineSnapshot).toHaveBeenCalledWith(key);
    expect(saveOfflineSnapshot).not.toHaveBeenCalled();
  }
);

it('never borrows another country or category when the request fails', async () => {
  api.get.mockRejectedValue(unavailable);
  loadOfflineSnapshot.mockImplementation(async id => id === key ? { items } : null);
  for (const other of ['products:CD:mobile:shoes', 'products:CG:mobile:books']) {
    await expect(readCatalogPage(other, params)).rejects.toBe(unavailable);
  }
});

it('does not append first-page data after a later page fails', async () => {
  api.get.mockRejectedValue(unavailable);
  await expect(readCatalogPage(key, { ...params, page: 2 })).rejects.toBe(unavailable);
  expect(loadOfflineSnapshot).not.toHaveBeenCalled();
});

it('ignores a delayed snapshot after a filter change cancels the request', async () => {
  const controller = new AbortController();
  api.get.mockRejectedValue(unavailable);
  loadOfflineSnapshot.mockImplementation(async () => {
    controller.abort();
    return { items };
  });
  await expect(readCatalogPage(key, params, controller.signal)).rejects.toBe(unavailable);
});
