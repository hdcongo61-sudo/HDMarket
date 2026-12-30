import { afterEach, describe, expect, it, vi } from 'vitest';
import Product from '../models/productModel.js';
import Category from '../models/categoryModel.js';
import { findRelatedProductsByTags, relatedProductVisibilityFilter } from './tagService.js';
import { getRelatedTaggedProducts } from '../controllers/tagController.js';
import { publicProductAvailableExpression } from '../utils/shopCatalog.js';

vi.mock('../utils/publicProductVisibility.js', async () => ({
  ...(await vi.importActual('../utils/publicProductVisibility.js')),
  getBlockedSellerObjectIds: vi.fn().mockResolvedValue(['blocked-seller']),
  withVerifiedPublicProductFilter: vi.fn(async filter => ({ $and: [filter, { _id: { $in: ['verified-products'] } }] }))
}));

const market = { countryId: 'country-cg', code: 'CG' };
const id = '1'.repeat(24);
const source = { _id:id, category:'meubles', title:'Coiffeuse', user:'seller', city:'Brazzaville' };
const related = { _id:'2'.repeat(24), category:'meubles', title:'Coiffeuse moderne', price:35000,
  attributes:[{ name:'Taille', type:'select', options:['Petite'], optionImages:{petite:0}, optionPrices:{petite:25000} }], tags:['hidden-id'], onlineExclusive:true };
const furniture = { _id:'3'.repeat(24), category:'meubles', title:'Meuble TV' };
const chain = (items) => {
  const query = { lean:vi.fn().mockResolvedValue(items) };
  for (const method of ['select','populate','sort','limit']) query[method] = vi.fn().mockReturnValue(query);
  return query;
};
afterEach(() => vi.restoreAllMocks());

describe('public recommendations', () => {
  it('limits the query to the current market, verified listings, visible sellers and available options', async () => {
    const visibility = await relatedProductVisibilityFilter(market);
    expect(visibility.$and).toContainEqual({ status:'approved', user: { $nin: ['blocked-seller'] },
      $and:[{ $or:[{ countryId:'country-cg' },{countryId:null},{countryId:{$exists:false}}] }] });
    expect(visibility.$and[1]).toEqual({ _id:{$in:['verified-products']} });
    vi.spyOn(Category, 'find').mockReturnValue(chain([]));
    const q = chain([related]);
    const find = vi.spyOn(Product,'find').mockReturnValue(q);
    const result = await findRelatedProductsByTags(source,{ limit:4, countryContext:market, visibilityFilter:visibility });
    expect(find).toHaveBeenCalledTimes(1);
    expect(find.mock.calls[0][0].$and[0].$and).toEqual([visibility,{_id:{$ne:id}},{$expr:publicProductAvailableExpression}]);
    expect(result[0]).toMatchObject({ recommendationMatch:'subcategory', recommendationCategory:'maison-coiffeuses', attributes:related.attributes, onlineExclusive:true, price:35000 });
    expect(result[0]).not.toHaveProperty('tags');
    expect(q.select.mock.calls[0][0]).toMatch(/attributes/);
    expect(q.select.mock.calls[0][0]).toMatch(/priceBeforeDiscount/);
  });
  it('only falls back to a broad category if no precise in-stock option survives', async () => {
    vi.spyOn(Category,'find').mockReturnValue(chain([]));
    const find = vi.spyOn(Product,'find').mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([furniture]));
    const result = await findRelatedProductsByTags(source,{ countryContext:market });
    expect(find).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject([{ _id:furniture._id, recommendationMatch:'category' }]);
  });
  it('does not look up a source outside the selected public market', async () => {
    const query = chain(null);
    const find = vi.spyOn(Product,'findOne').mockReturnValue(query);
    const res = { status:vi.fn().mockReturnThis(), json:vi.fn() };
    const next = vi.fn();
    await getRelatedTaggedProducts({ params:{id},query:{},countryContext:market },res,next);
    expect(next).not.toHaveBeenCalled();
    expect(find.mock.calls[0][0].$and[0].$and[0]).toMatchObject({status:'approved',user:{$nin:['blocked-seller']}});
    expect(res.status).toHaveBeenCalledWith(404);
  });
});
