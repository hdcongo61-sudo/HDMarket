import { afterEach, expect, it, vi } from 'vitest';
import User from '../models/userModel.js';
import ShopConversionRequest from '../models/shopConversionRequestModel.js';
import { listUsers } from './adminController.js';
import { activeRestrictionFilter, buildAdminDirectoryFilter, normalizeDirectoryPage } from '../utils/adminUserDirectory.js';

const market='123456789abcdef012345678';
const outOfScope='aaaaaaaaaaaaaaaaaaaaaaaa';
const pendingId='bbbbbbbbbbbbbbbbbbbbbbbb';
const requestId='cccccccccccccccccccccccc';
const now = new Date('2026-12-30T00:00:00Z');
const user={role:'admin',adminCountryIds:[market]};
afterEach(()=>vi.restoreAllMocks());

function chain(row=[]) {
  return {sort:vi.fn().mockReturnThis(),skip:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),populate:vi.fn().mockResolvedValue(row)};
}
function res() {return {json:vi.fn(),set:vi.fn(),status:vi.fn().mockReturnThis()};}
async function execute(query,actor=user) {
  const response=res(), next=vi.fn();
  await listUsers({query,user:actor},response,next);
  expect(next).not.toHaveBeenCalled();
  return response;
}

it('filters using matching scoped predicates; literal/accent folding and date-aware restrictions',()=>{
  const filter=buildAdminDirectoryFilter({search:'Etagere +',status:'reactivation_pending',role:'user',accountType:'person',restriction:'canOrder',recent:'7d'},{countryId:market},{now});
  expect(filter.$and[0]).toEqual({countryId:market});
  const matcher=filter.$and[1].$or[0].name;
  expect(matcher.test('Étagère +')).toBe(true);
  expect(matcher.test('Étagère x')).toBe(false);
  expect(filter.$and).toContainEqual({'reactivationRequest.status':'pending'});
  expect(filter.$and).toContainEqual({role:'user'});
  expect(filter.$and).toContainEqual({accountType:'person'});
  expect(filter.$and).toContainEqual(activeRestrictionFilter('canOrder',now));
  expect(activeRestrictionFilter('canOrder',now).$and[1].$or[1]).toEqual({'restrictions.canOrder.endDate':{$gt:now}});
  expect(filter.$and).toContainEqual({createdAt:{$gte:new Date('2026-12-23T00:00:00Z')}});
  expect(normalizeDirectoryPage({page:'-2',limit:999})).toEqual({page:1,limit:100});
});

it('paginates across the whole directory with scoped, independent totals and lightweight page requests',async()=>{
  const originalFind=User.find.bind(User);
  const pageQuery=chain([{_id:pendingId,name:'Seller',accountType:'person',role:'user'}]);
  const find=vi.spyOn(User,'find').mockImplementation(query=>query.$and?pageQuery:originalFind(query));
  vi.spyOn(User,'countDocuments').mockResolvedValue(125);
  const aggregate=vi.spyOn(User,'aggregate').mockResolvedValue([
    {_id:'user',total:125,new7d:12,shops:16,verifiedShops:8},{_id:'admin',total:3,new7d:0,shops:0,verifiedShops:0}
  ]);
  const distinct=vi.spyOn(ShopConversionRequest,'distinct').mockResolvedValue([pendingId]);
  const count=vi.spyOn(ShopConversionRequest,'countDocuments').mockResolvedValue(4);
  const conversionChain={select:vi.fn().mockReturnThis(),sort:vi.fn().mockReturnThis(),lean:vi.fn().mockResolvedValue([{_id:requestId,user:pendingId,shopName:'Example',status:'pending'}])};
  const requests=vi.spyOn(ShopConversionRequest,'find').mockReturnValue(conversionChain);
  const response=await execute({paginated:'true',page:'9',limit:'15',conversion:'pending_conversion',countryId:outOfScope});
  expect(find.mock.calls[1][0].$and[0]).toEqual({countryId:market});
  expect(find.mock.calls[1][0].$and).toContainEqual({_id:{$in:[pendingId]}});
  expect(aggregate.mock.calls[0][0][0].$match.countryId.toHexString()).toBe(market);
  expect(pageQuery.skip).toHaveBeenCalledWith(120);
  expect(pageQuery.limit).toHaveBeenCalledWith(15);
  expect(pageQuery.sort).toHaveBeenCalledWith({createdAt:-1,_id:-1});
  expect(distinct).toHaveBeenCalledWith('user',{countryId:market,status:'pending'});
  expect(count).toHaveBeenCalledWith({countryId:market,status:'pending'});
  expect(requests).toHaveBeenCalledWith({countryId:market,status:'pending',user:{$in:[pendingId]}});
  expect(conversionChain.select).toHaveBeenCalledWith('_id user shopName status');
  expect(response.set).toHaveBeenCalledWith('Cache-Control','private, no-store');
  expect(response.json.mock.calls[0][0]).toMatchObject({
    pagination:{page:9,limit:15,total:125,pages:9},
    summary:{total:128,new7d:12,shops:16,verifiedShops:8,pendingConversion:4,roleBuckets:{user:125,admin:3}},
    conversionRequests:[{_id:requestId,user:pendingId}]
  });
});

it('does not read conversion records if the effective permission is missing',async()=>{
  const originalFind=User.find.bind(User), pageQuery=chain([]);
  vi.spyOn(User,'find').mockImplementation(query=>query.$and?pageQuery:originalFind(query));
  const counts=vi.spyOn(User,'countDocuments').mockResolvedValue(0);
  vi.spyOn(User,'aggregate').mockResolvedValue([]);
  const distinct=vi.spyOn(ShopConversionRequest,'distinct');
  const requestCount=vi.spyOn(ShopConversionRequest,'countDocuments');
  const response=await execute({paginated:'true',conversion:'pending_conversion'},{...user,permissionMode:'custom',permissions:['manage_users']});
  expect(distinct).not.toHaveBeenCalled();
  expect(requestCount).not.toHaveBeenCalled();
  expect(counts.mock.calls[0][0].$and).toContainEqual({_id:{$in:[]}});
  expect(response.json.mock.calls[0][0]).toMatchObject({summary:{pendingConversion:null},conversionRequests:[]});
});

it('preserves legacy array response without paginated flag',async()=>{
 const query=chain([{_id:pendingId,name:'Buyer',role:'user',accountType:'person'}]);
 const find=vi.spyOn(User,'find').mockReturnValue(query);
 const aggregate=vi.spyOn(User,'aggregate');
 const response=await execute({limit:100});
 expect(aggregate).not.toHaveBeenCalled();
 expect(find).toHaveBeenCalledWith({countryId:market});
 expect(query.limit).toHaveBeenCalledWith(100);
 expect(response.json.mock.calls[0][0]).toBeInstanceOf(Array);
 expect(response.json.mock.calls[0][0][0].id).toBe(pendingId);
});
