import {describe,it,expect,vi,beforeAll,afterAll} from 'vitest';
import mongoose from 'mongoose';
import Product from '../models/productModel.js';
import User from '../models/userModel.js';
import Country from '../models/countryModel.js';
const mocks=vi.hoisted(()=>({notify:vi.fn(),invalidate:vi.fn().mockResolvedValue(),invalidateUser:vi.fn().mockResolvedValue(),invalidateVerified:vi.fn()}));
vi.mock('../utils/cache.js',()=>({invalidateProductCache:mocks.invalidate,invalidateUserCache:mocks.invalidateUser}));
vi.mock('../utils/publicProductVisibility.js',()=>({invalidateVerifiedProductCache:mocks.invalidateVerified}));
vi.mock('./configService.js',()=>({getRuntimeConfig:vi.fn().mockResolvedValue(true)}));
vi.mock('../utils/notificationService.js',()=>({createNotification:mocks.notify}));
import {getRuntimeConfig} from './configService.js';
import {releaseScheduledListings,canReleaseListing,dueScheduledListingFilter} from './scheduledListingService.js';
const oid=()=>new mongoose.Types.ObjectId();
it('does not release listings from blocked, inactive or restricted sellers',()=>{
  expect(canReleaseListing({isActive:false})).toBe(false);
  expect(canReleaseListing({isBlocked:true})).toBe(false);
  expect(canReleaseListing({restrictions:{canPublish:{restricted:true}}})).toBe(false);
  expect(canReleaseListing({restrictions:{canBeViewed:{restricted:true}}})).toBe(false);
  expect(canReleaseListing({})).toBe(true);
  expect(dueScheduledListingFilter()).toMatchObject({status:'scheduled',listingFeeSettled:true,requiresAdditionalPayment:{$ne:true}});
});
it('pauses scheduled publication when selling is disabled',async()=>{
  getRuntimeConfig.mockResolvedValueOnce(false);
  expect(await releaseScheduledListings()).toEqual({scanned:0,published:0,paused:true});
});
const uri=process.env.LISTING_SCHEDULE_TEST_MONGO_URI||'';
describe.skipIf(!/^mongodb:\/\/127\.0\.0\.1:\d+\/listing_schedule_test$/.test(uri))('scheduled publishing on real local MongoDB',()=>{
  const now=new Date(),past=new Date(now.getTime()-60000),future=new Date(now.getTime()+3600000);
  const seller=oid(),blocked=oid(),restricted=oid(),country=oid(),inactiveCountry=oid();
  let due,unpaid,notYet,disabled,locked,restrictedListing,expired,topup;
  beforeAll(async()=>{
    await mongoose.connect(uri,{autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:4000});
    await mongoose.connection.dropDatabase();
    await Country.collection.insertMany([{_id:country,status:'ACTIVE'},{_id:inactiveCountry,status:'DISABLED'}]);
    await User.collection.insertMany([{_id:seller,isActive:true},{_id:blocked,isBlocked:true},{_id:restricted,restrictions:{canPublish:{restricted:true}}}]);
    const base={user:seller,countryId:country,status:'scheduled',listingFeeSettled:true,listingFeeStatus:'PAID',listingFeeRemaining:0,requiresAdditionalPayment:false,scheduledPublishAt:past,createdAt:past,slug:'test'};
    due=oid();unpaid=oid();notYet=oid();disabled=oid();locked=oid();restrictedListing=oid();expired=oid();topup=oid();
    await Product.collection.insertMany([
      {...base,_id:due},{...base,_id:unpaid,status:'pending',listingFeeSettled:false},
      {...base,_id:notYet,scheduledPublishAt:future},{...base,_id:disabled,status:'disabled'},
      {...base,_id:locked,user:blocked},{...base,_id:restrictedListing,user:restricted},
      {...base,_id:expired,perishableEndDate:past},{...base,_id:topup,requiresAdditionalPayment:true,listingFeeRemaining:400,listingFeeStatus:'UNDER_REVIEW'},{...base,countryId:inactiveCountry}
    ]);
  },15000);
  afterAll(async()=>{if(mongoose.connection.readyState===1){await mongoose.connection.dropDatabase();await mongoose.disconnect();}});
  it('publishes only due fully settled listings; concurrent sweeps never duplicate a publication',async()=>{
    const [a,b]=await Promise.all([releaseScheduledListings({now}),releaseScheduledListings({now})]);
    expect(a.published+b.published).toBe(1);
    const rows=await Product.collection.find({}).toArray();
    expect(rows.filter(p=>p.status==='approved').map(p=>String(p._id))).toEqual([String(due)]);
    expect(rows.find(p=>String(p._id)===String(due))).toMatchObject({validationDate:now,scheduledPublishedAt:now});
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(await releaseScheduledListings({now})).toMatchObject({published:0});
  });
  it('publishes the same due listing only when supplemental fees have been validated',async()=>{
    await Product.collection.updateOne({_id:topup},{$set:{requiresAdditionalPayment:false,listingFeeRemaining:0,listingFeeStatus:'PAID'}});
    expect(await releaseScheduledListings({now})).toMatchObject({published:1});
  });
});
