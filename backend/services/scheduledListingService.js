import Product from '../models/productModel.js';
import User from '../models/userModel.js';
import { isRestricted } from '../utils/restrictionCheck.js';
import { invalidateVerifiedProductCache } from '../utils/publicProductVisibility.js';
import { invalidateProductCache,invalidateUserCache } from '../utils/cache.js';
import { getRuntimeConfig } from './configService.js';
import Country from '../models/countryModel.js';
import { createNotification } from '../utils/notificationService.js';

export const dueScheduledListingFilter = (now=new Date()) => ({
  status:'scheduled', scheduledPublishAt:{$type:'date',$lte:now},
  listingFeeSettled:true,requiresAdditionalPayment:{$ne:true},
  listingFeeStatus:{$in:['PAID','NOT_REQUIRED']},listingFeeRemaining:{$lte:0},
  listingFeeCheckoutId:{$in:[null,'']},disabledByAdmin:{$ne:true},
  disabledBySuspension:{$ne:true},disabledByAccountDeactivation:{$ne:true},
  $or:[{perishableEndDate:null},{perishableEndDate:{$gt:now}}]
});
export const canReleaseListing = user => Boolean(user && user.isActive!==false&&!user.isBlocked&&!user.isLocked&&
  !isRestricted(user,'canPublish')&&!isRestricted(user,'canBeViewed'));

// Guarded by status, explicit date and paid state in the atomic update.
// Multiple workers/restarts cannot release a record twice. The cursor-like
// oldest-first scan is bounded. Restricted users remain scheduled until
// restored, and disabled/rejected listings are never considered.
export async function releaseScheduledListings({now=new Date(),limit=100}={}){
  const enabled=await getRuntimeConfig('enable_selling',{fallback:true});
  if(!['true','1','yes','on'].includes(String(enabled).toLowerCase()))return {scanned:0,published:0,paused:true};
  const filter=dueScheduledListingFilter(now);
  // Filter ineligible sellers before the limit, otherwise a large backlog
  // of restricted accounts could starve eligible scheduled listings forever.
  const activeRestriction=key=>({
    ['restrictions.'+key+'.restricted']:true,
    $and:[
      {$or:[{['restrictions.'+key+'.startDate']:null},{['restrictions.'+key+'.startDate']:{$lte:now}}]},
      {$or:[{['restrictions.'+key+'.endDate']:null},{['restrictions.'+key+'.endDate']:{$gt:now}}]}
    ]
  });
  const rows=await Product.aggregate([
    {$match:filter},{$sort:{scheduledPublishAt:1,_id:1}},
    {$lookup:{from:User.collection.name,localField:'user',foreignField:'_id',pipeline:[
      {$match:{isActive:{$ne:false},isBlocked:{$ne:true},isLocked:{$ne:true},$nor:[activeRestriction('canPublish'),activeRestriction('canBeViewed')]}},
      {$project:{_id:1,isActive:1,isBlocked:1,isLocked:1,restrictions:1}}
    ],as:'seller'}},
    {$match:{'seller.0':{$exists:true}}},
    {$lookup:{from:Country.collection.name,localField:'countryId',foreignField:'_id',pipeline:[{$match:{status:{$in:['ACTIVE','TEST']}}},{$project:{_id:1}}],as:'market'}},
    {$match:{'market.0':{$exists:true}}},
    {$limit:Math.max(1,Math.min(200,Number(limit)||100))},
    {$project:{_id:1,user:1,countryId:1,slug:1,scheduledPublishAt:1,seller:{$arrayElemAt:['$seller',0]}}}
  ]).option({maxTimeMS:10000}).exec();
  if(!rows.length)return {scanned:0,published:0};
  const published=[];
  for(const row of rows){
    if(!canReleaseListing(row.seller))continue;
    const result=await Product.findOneAndUpdate({...filter,_id:row._id,scheduledPublishAt:{$eq:row.scheduledPublishAt,$lte:now}},
      {$set:{status:'approved',validationDate:now,scheduledPublishedAt:now}}, {new:true})
      .select('_id user countryId slug scheduledPublishAt').lean();
    if(result)published.push(result);
  }
  if(published.length){
    invalidateVerifiedProductCache();
    await invalidateProductCache().catch(()=>{});
    await Promise.allSettled(published.map(async row=>{
      await invalidateUserCache(row.user,['products','dashboard','analytics']).catch(()=>{});
      await createNotification({userId:row.user,actorId:row.user,allowSelf:true,productId:row._id,
        type:'product_approval',title:'Annonce publiée',message:'Votre annonce programmée est maintenant en ligne.',
        metadata:{title:'Annonce publiée',message:'Votre annonce programmée est maintenant en ligne.',publicationState:'published'},
        deepLink:'/my/annonce/'+(row.slug||row._id),entityType:'product',entityId:String(row._id),countryId:row.countryId,
        priority:'HIGH',dedupeKey:'listing-scheduled-publication-'+row._id,dedupeOnce:true});
    }));
  }
  return {scanned:rows.length,published:published.length};
}
