import { expect, it } from 'vitest';
import { catalogCacheScope } from './catalogCacheScope';

it('separates two accounts, guests, and countries in offline catalog keys', () => {
  const country = { id: 'country-A' };
  const scope = catalogCacheScope({ _id: 'first' }, country);
  expect(scope).not.toEqual(catalogCacheScope({ _id: 'second' }, country));
  expect(scope).not.toEqual(catalogCacheScope(null, country));
  expect(scope).not.toEqual(catalogCacheScope({ _id: 'first' }, { id: 'country-B' }));
  expect(scope).toEqual(catalogCacheScope({ id: 'first' }, country));
});
