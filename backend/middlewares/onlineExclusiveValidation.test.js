import { expect, it } from 'vitest';
import { schemas } from './validate.js';
import Product from '../models/productModel.js';

it('accepts an explicit boolean seller declaration without supplying a price or discount in an update', () => {
  const update=schemas.productUpdate.validate({onlineExclusive:'true'});
  expect(update.error).toBeUndefined();
  expect(update.value).toMatchObject({onlineExclusive:true});
  expect(update.value.price).toBeUndefined();
  expect(update.value.discount).toBeUndefined();
  expect(schemas.productUpdate.validate({onlineExclusive:'false'}).value.onlineExclusive).toBe(false);
  expect(schemas.productUpdate.validate({onlineExclusive:'maybe'}).error).toBeDefined();
});
it('defaults existing products to not exclusive and supports a public filter', () => {
  expect(new Product().onlineExclusive).toBe(false);
  expect(schemas.publicQuery.validate({onlineExclusive:'true'}).value.onlineExclusive).toBe(true);
});
