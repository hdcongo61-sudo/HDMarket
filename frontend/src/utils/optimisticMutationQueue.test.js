import { describe, expect, it } from 'vitest';
import { createOptimisticMutationQueue } from './optimisticMutationQueue';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const add = item => list => [...list, item];

describe('optimistic mutation queue', () => {
  it('renders both mutations immediately and never lets an earlier response erase a later edit', async () => {
    const first = deferred();
    const second = deferred();
    const q = createOptimisticMutationQueue([]);
    const a = q.enqueue({ apply: add('a'), run: () => first.promise });
    const b = q.enqueue({ apply: add('b'), run: () => second.promise });
    expect(q.snapshot()).toEqual(['a', 'b']);
    first.resolve(['a']);
    await a;
    expect(q.snapshot()).toEqual(['a', 'b']);
    second.resolve(['a', 'b']);
    await b;
    expect(q.snapshot()).toEqual(['a', 'b']);
  });

  it('rolls back only a failed operation; unrelated later edits stay visible', async () => {
    const first = deferred();
    const q = createOptimisticMutationQueue(['old']);
    const a = q.enqueue({ apply: list => list.filter(item => item !== 'old'), run: () => first.promise });
    const b = q.enqueue({ apply: add('new'), run: list => add('new')(list) });
    expect(q.snapshot()).toEqual(['new']);
    first.reject(new Error('offline'));
    await expect(a).rejects.toThrow('offline');
    await b;
    expect(q.snapshot()).toEqual(['old', 'new']);
  });

  it('keeps optimistic updates visible during a slow initial refresh', async () => {
    const load = deferred();
    const q = createOptimisticMutationQueue([]);
    const loading = q.refresh(() => load.promise);
    const a = q.enqueue({ apply: add('new'), run: list => add('new')(list) });
    expect(q.snapshot()).toEqual(['new']);
    load.resolve(['existing']);
    await loading;
    expect(q.snapshot()).toEqual(['existing', 'new']);
    await a;
    expect(q.snapshot()).toEqual(['existing', 'new']);
  });
});
