import { describe, expect, it } from 'vitest';
import { discoverProducts } from './storeDiscovery';

const item = (_id, category = 'Shoes') => ({ _id, category });
const sample = [item('bag', 'Bags'), item('a'), item('b'), item('c'), item('coat', 'Clothes')];
const ids = result => result.items.map(product => product._id);

describe('store discovery', () => {
  it('keeps the shuffled order for new visitors and never repeats an item', () => {
    const result = discoverProducts([...sample, sample[0]], [], []);
    expect(result.personalized).toBe(false);
    expect(result.items).toEqual(sample);
  });
  it('reserves every third spot for discovery when possible', () => {
    const result = discoverProducts(sample, [], ['Shoes'], 4);
    expect(ids(result)).toEqual(['a', 'b', 'bag', 'c']);
    expect(result.personalized).toBe(true);
  });
  it('prioritizes unvisited items and fills small catalogs from past visits', () => {
    const result = discoverProducts(sample, [{ id: 'a' }], ['Shoes']);
    expect(ids(result)).toEqual(['b', 'c', 'bag', 'coat', 'a']);
  });
  it('respects category priority and leaves the original feed unchanged', () => {
    expect(ids(discoverProducts(sample, [], ['Clothes', 'Shoes'], 2))).toEqual(['coat', 'a']);
    expect(sample[0]._id).toBe('bag');
    expect(discoverProducts([], [], []).items).toEqual([]);
  });
});
