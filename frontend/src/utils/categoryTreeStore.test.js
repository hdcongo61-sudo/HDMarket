import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import api from '../services/api';
import { createCategoryTreeStore, getCategoryTreeStore } from './categoryTreeStore';

vi.mock('../services/api', () => ({ default: { get: vi.fn() } }));
const tree = name => ({ tree: [{ slug: name, name }], browseCollections: [] });
const gate = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(1000); });
afterEach(() => vi.useRealTimers());

describe('shared category tree', () => {
  it('coalesces concurrent subscribers and preserves a successful tree on route reentry', async () => {
    const first = gate();
    api.get.mockReturnValueOnce(first.promise);
    const store = createCategoryTreeStore({ countryId: 'CG', token: 'first-user' });
    const a = store.refresh(); const b = store.refresh();
    expect(a).toBe(b);
    first.resolve({ data: tree('Maison') });
    await a;
    await store.refresh();
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().tree[0].name).toBe('Maison');
    expect(api.get.mock.calls[0][1].matchesAuthSession('other-user')).toBe(false);
    expect(api.get.mock.calls[0][1].headers['x-country-id']).toBe('CG');
  });
  it('retains data during a failed refresh and isolates other market scopes', async () => {
    const old = getCategoryTreeStore('buyer:CG', { countryId:'CG', token:'buyer' });
    const other = getCategoryTreeStore('buyer:CD', { countryId:'CD', token:'buyer' });
    api.get.mockResolvedValueOnce({ data: tree('Congo') });
    await old.refresh();
    expect(other.getSnapshot().hasData).toBe(false);
    vi.advanceTimersByTime(65_000);
    api.get.mockRejectedValueOnce(new Error('slow network'));
    await old.refresh();
    expect(old.getSnapshot().tree[0].name).toBe('Congo');
    expect(old.getSnapshot().error).toBeInstanceOf(Error);
  });
  it('invalidates an older read when an admin edit arrives during the request', async () => {
    const first = gate();
    api.get.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ data: tree('Updated') });
    const store = createCategoryTreeStore({ countryId: 'CG', token: 'admin' });
    const old = store.refresh();
    const fresh = store.refresh({ force: true, afterCurrent: true });
    expect(store.refresh({ force:true, afterCurrent:true })).toBe(fresh);
    first.resolve({ data: tree('Obsolete') });
    await old;
    await fresh;
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().tree[0].name).toBe('Updated');
  });
  it('marks an inactive category tree stale after an admin category change', async () => {
    const store = createCategoryTreeStore({ countryId: 'CG', token: 'admin' });
    api.get.mockResolvedValueOnce({ data: tree('Old') }).mockResolvedValueOnce({ data: tree('Updated') });
    await store.refresh();
    await store.invalidate();
    expect(api.get).toHaveBeenCalledTimes(1);
    await store.refresh();
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().tree[0].name).toBe('Updated');
  });
  it('does not reuse a scoped entry after the bearer session changes', async () => {
    const a = getCategoryTreeStore('same:CG', { countryId:'CG', token:'old' });
    api.get.mockResolvedValueOnce({ data: tree('Old') });
    await a.refresh();
    const b = getCategoryTreeStore('same:CG', { countryId:'CG', token:'new' });
    expect(b.getSnapshot().hasData).toBe(false);
  });
});
