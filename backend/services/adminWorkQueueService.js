import { hasPermission } from './rbacService.js';
import Product from '../models/productModel.js';
import Payment from '../models/paymentModel.js';
import ListingFeePayment from '../models/listingFeePaymentModel.js';
import User from '../models/userModel.js';
import ShopConversionRequest from '../models/shopConversionRequestModel.js';
import BoostRequest from '../models/boostRequestModel.js';
import DeliveryRequest from '../models/deliveryRequestModel.js';
import DeliveryGuyApplication from '../models/deliveryGuyApplicationModel.js';
import ParcelRequest from '../models/parcelRequestModel.js';
import BuyForMeOrder from '../models/buyForMeOrderModel.js';
import Complaint from '../models/complaintModel.js';
import Dispute from '../models/disputeModel.js';
import Order from '../models/orderModel.js';
import GlobalNotificationRequest from '../models/globalNotificationRequestModel.js';
import SellerPayout from '../models/sellerPayoutModel.js';
import SellerSettlement from '../models/sellerSettlementModel.js';
import ProductVideo from '../models/productVideoModel.js';
import ProductVideoReport from '../models/productVideoReportModel.js';
import PawaPayCheckout from '../models/pawapayCheckoutModel.js';
import ImageEditJob from '../models/imageEditJobModel.js';
import { listingPaymentMatch } from './listingPaymentReportService.js';
import { getRuntimeConfig, isFeatureEnabled } from './configService.js';
import { PAYOUT_STATUS_GROUPS } from '../utils/adminSellerPayouts.js';

import {resolveWorkQueueScope,bad} from '../utils/adminWorkQueueScope.js';
export {resolveWorkQueueScope} from '../utils/adminWorkQueueScope.js';
const allowedFlag = (user, permission, legacy) => hasPermission(user, permission) || (legacy && user?.[legacy] === true);
const adminFamily = user => ['founder','admin','manager'].includes(user?.role);
const adminOnly = user => ['founder','admin'].includes(user?.role);
const activeOrder = { $nin: ['cancelled','completed','delivered','picked_up_confirmed','confirmed_by_client','dispute_opened'] };
const source = (queue, model, filter, kind, title, path, meta = {}) =>
  ({ queue, model, filter, kind, title, path, priority: 'NORMAL', ...meta });

export const WORK_QUEUE_KEYS = Object.freeze([
  'products','payments','pawapay','users','boosts','deliveryRequests','deliveryGuys','parcelRequests',
  'buyForMe','complaints','disputes','orders','refunds','globalNotifications','sellerPayouts','videos','imageEdits'
]);
const GROUPS = {
  products:'productValidation', payments:'productValidation', pawapay:'productValidation', users:'shopConversion',
  boosts:'boostApproval', deliveryRequests:'deliveryOps', deliveryGuys:'deliveryOps',
  parcelRequests:'deliveryOps', buyForMe:'deliveryOps', complaints:'disputes', disputes:'disputes',
  orders:'other', refunds:'refunds', globalNotifications:'sponsoredAds', sellerPayouts:'other',
  videos:'other', imageEdits:'other'
};
const emptyTypes = () => Object.fromEntries(['boostApproval','productValidation','shopVerification','deliveryOps','disputes','refunds','shopConversion','sponsoredAds','other'].map(key => [key,0]));
const before = (now, ms) => new Date(now.getTime()-ms);
const exprText = field => ({ $ifNull: ['$'+field, ''] });
const withProduct = (scope, field) => [
  { $lookup: { from: Product.collection.name, localField: field, foreignField: '_id',
    pipeline:[{ $match: scope },{$project:{_id:1,countryId:1,title:1}}], as:'listing' } },
  { $match:{'listing.0':{$exists:true}} },
  { $match:{$expr:{$or:[{$eq:[{$ifNull:['$countryId',null]},null]},{$eq:['$countryId',{$arrayElemAt:['$listing.countryId',0]}]}]}} },
  { $set:{label:{$arrayElemAt:['$listing.title',0]}} }
];
const paidImage = [
  {$lookup:{from:PawaPayCheckout.collection.name,localField:'checkoutId',foreignField:'checkoutId',pipeline:[
    {$match:{purpose:'IMAGE_EDIT_FUNDING',status:'COMPLETED',paymentState:'CONFIRMED'}},
    {$project:{imageEditJob:1,user:1,amount:1,currency:1}}
  ],as:'funding'}},
  {$match:{$expr:{$and:[
    {$eq:[{$arrayElemAt:['$funding.imageEditJob',0]},'$_id']},
    {$eq:[{$arrayElemAt:['$funding.user',0]},'$user']},
    {$eq:[{$arrayElemAt:['$funding.amount',0]},'$amount']},
    {$eq:[{$arrayElemAt:['$funding.currency',0]},'$currency']}
  ]}}}
];

// Real business states, not Notification documents or Redis deltas.
// Initial listing and price-change receipts belong exclusively to Payments;
// a listing awaiting the seller's payment isn't an admin validation.
export function buildWorkQueueSources(user, scope, { now=new Date(), deliveryEnabled=true, videosEnabled=true }={}) {
  const rows=[];
  const add=(...args)=>rows.push(source(...args));
  const roleAdmin=adminOnly(user), family=adminFamily(user);
  const verify=allowedFlag(user,'verify_payments','canVerifyPayments');
  const manageProducts=family && allowedFlag(user,'manage_products','canManageProducts');
  const manageDelivery=allowedFlag(user,'manage_delivery','canManageDelivery');
  const manageComplaints=allowedFlag(user,'manage_complaints','canManageComplaints');
  const manageOrders=family && hasPermission(user,'manage_orders');
  const manageUsers=roleAdmin && hasPermission(user,'manage_users');
  const manageSellers=roleAdmin && hasPermission(user,'manage_sellers');
  if(manageProducts) add('products',Product,{status:'pending',$or:[{listingFeeStatus:'PAID'},{listingFeeSettled:true}],requiresAdditionalPayment:{$ne:true},listingFeeStatus:{$ne:'UNDER_REVIEW'}},
    'product','Annonce à examiner','/admin/products?status=pending&productId=',{label:exprText('title'),priority:'HIGH'});
  if(verify) {
    add('payments',Payment,{$and:[listingPaymentMatch,{paymentMethod:{$ne:'pawapay'},verificationMethod:{$ne:'WEBHOOK'},$or:[{status:{$in:['waiting','SUBMITTED','UNDER_REVIEW']}},{status:'PENDING_PAYMENT',transactionNumber:{$type:'string',$gt:''}}]}]},
      'payment','Justificatif d’annonce à valider','/admin/payment-verification?status=waiting&paymentId=',
      {priority:'HIGH',date:{$ifNull:['$submittedAt','$createdAt']},joins:withProduct(scope,'product'),joinedCountry:true,label:exprText('label')});
    add('payments',ListingFeePayment,{status:'PENDING',submittedAt:{$ne:null},transactionReference:{$type:'string',$gt:''},paymentMethod:{$ne:'pawapay'},pawaPayCheckoutId:{$in:['',null]}},
      'topup','Complément de frais à vérifier','/admin/payment-verification?status=waiting&paymentId=',
      {priority:'HIGH',date:'$submittedAt',joins:withProduct(scope,'productId'),joinedCountry:true,label:exprText('label')});
    add('sellerPayouts',SellerPayout,{status:{$in:PAYOUT_STATUS_GROUPS.attention}},'payout','Versement vendeur à vérifier','/admin/seller-payouts?status=attention&search=',
      {priority:'HIGH',linkField:'payoutId',date:{$ifNull:['$updatedAt','$createdAt']}});
    // A blocked settlement without a payout is a separate case; once a
    // payout is created its provider status is the only counted record.
    if(manageOrders) add('sellerPayouts',SellerSettlement,{status:'BLOCKED',payout:null,failureReason:/limite de versement/i},
      'settlement','Versement vendeur bloqué','/admin/orders?orderId=',{priority:'HIGH',linkField:'order',date:'$updatedAt'});
    if(roleAdmin) add('pawapay',PawaPayCheckout,{status:'COMPLETED',paymentState:'CONFIRMED',autoValidationState:'FAILED'},
      'pawapay','Paiement confirmé, finalisation à reprendre','/admin/pawapay?queue=failed&search=',{priority:'CRITICAL',linkField:'checkoutId',date:{$ifNull:['$confirmedAt','$createdAt']}});
  }
  if(manageSellers) add('users',ShopConversionRequest,{status:'pending'},'conversion','Conversion en boutique','/admin/users?shopConversionRequestId=',{label:exprText('shopName'),priority:'HIGH'});
  if(manageUsers) {
    add('users',User,{'reactivationRequest.status':'pending'},'reactivation','Réactivation de compte','/admin/users?status=reactivation_pending&userId=',{date:{$ifNull:['$reactivationRequest.requestedAt','$updatedAt']},label:exprText('name')});
    add('users',User,{accountType:'shop',shopLocationReviewStatus:'pending_review'},'shopLocation','Localisation boutique à vérifier','/admin/users?userId=',{date:{$ifNull:['$shopLocationUpdatedAt','$updatedAt']},label:exprText('shopName')});
  }
  if(allowedFlag(user,'manage_boosts','canManageBoosts')) add('boosts',BoostRequest,{status:'PENDING'},'boost','Demande de boost','/admin/boost-management?tab=requests&status=PENDING&requestId=',{priority:'HIGH'});
  if(manageDelivery) {
    if(deliveryEnabled) {
      add('deliveryRequests',DeliveryRequest,{$or:[{status:'PENDING'},{status:'ACCEPTED',$or:[{assignedDeliveryGuyId:null},{assignmentStatus:'REJECTED'}]}]},
        'delivery','Demande de livraison à traiter','/admin/delivery-requests?requestId=',{priority:'HIGH'});
      add('deliveryGuys',DeliveryGuyApplication,{status:'pending'},'courier','Candidature livreur','/admin/delivery-guys?tab=applications&applicationId=');
    }
    add('parcelRequests',ParcelRequest,{$and:[{$or:[{status:'PENDING'},{status:'ACCEPTED',$or:[{assignedDeliveryGuyId:null},{assignmentStatus:'REJECTED'}]}]},
        {$or:[{paymentMethod:'COD'},{paymentStatus:'PAID'}]}]},'parcel','Course colis à affecter','/admin/parcel-requests?requestId=',{priority:'HIGH'});
    add('buyForMe',BuyForMeOrder,{status:'SEARCHING_DRIVER','payment.status':'PAID'},'shopping','Achat à affecter à un livreur','/admin/buy-for-me?orderId=',{priority:'HIGH'});
  }
  if(manageComplaints) {
    add('complaints',Complaint,{status:{$in:['pending','in_review']}},'complaint','Réclamation à traiter','/admin/dashboard?tab=complaints&complaintId=',{label:exprText('subject'),priority:'HIGH'});
    add('disputes',Dispute,{status:{$in:['OPEN','SELLER_RESPONDED','UNDER_REVIEW']}},'dispute','Litige à traiter','/admin/complaints?disputeId=',{priority:'HIGH'});
  }
  if(manageOrders) {
    add('orders',Order,{status:activeOrder,delayStatus:'delayed',refundStatus:{$ne:'failed'}},'order','Commande en retard','/admin/orders?orderId=',{priority:'HIGH',date:{$ifNull:['$delayDetectedAt','$createdAt']}});
    add('refunds',Order,{refundStatus:'failed',status:{$ne:'dispute_opened'}},'refund','Remboursement à vérifier','/admin/orders?orderId=',{priority:'CRITICAL',date:{$ifNull:['$refundRequestedAt','$updatedAt']}});
  }
  if(roleAdmin && hasPermission(user,'manage_settings')) add('globalNotifications',GlobalNotificationRequest,{status:'PENDING',paymentStatus:'paid'},'campaign','Notification sponsorisée à approuver','/admin/global-notifications?requestId=',{priority:'HIGH'});
  if(roleAdmin && manageProducts && videosEnabled) {
    add('videos',ProductVideo,{status:'pending'},'video','Vidéo à modérer','/admin/videos?status=pending&videoId=',{label:exprText('caption')});
    // Reports are distinct moderation actions, and are not counted again as videos.
    add('videos',ProductVideoReport,{status:{$in:['open','reviewing']}},'videoReport','Signalement vidéo à examiner','/admin/videos?tab=reports&reportId=',{joinedCountry:true,joins:[
      {$lookup:{from:ProductVideo.collection.name,localField:'video',foreignField:'_id',pipeline:[{$match:scope},{$project:{_id:1}}],as:'linkedVideo'}},
      {$match:{'linkedVideo.0':{$exists:true}}}
    ]});
  }
  if(roleAdmin && verify) add('imageEdits',ImageEditJob,{$or:[
    {state:'FAILED',attempts:{$gte:3}}, {state:'PROCESSING',updatedAt:{$lt:before(now,10*60*1000)}}
  ],checkoutId:{$type:'string',$gt:''}},'imageEdit','Retouche payante à récupérer','/admin/image-edits?jobId=',{priority:'HIGH',joins:paidImage,date:'$updatedAt'});
  return rows;
}

function stages(entry, scope) {
  return [
    {$match:entry.joinedCountry?entry.filter:{$and:[scope,entry.filter]}},
    ...(entry.joins||[]),
    {$project:{
      _id:1, queue:{$literal:entry.queue}, kind:{$literal:entry.kind}, title:{$literal:entry.title},
      priority:{$literal:entry.priority}, label:entry.label||{$literal:''},
      createdAt:entry.date||'$createdAt', path:{$literal:entry.path}, noId:{$literal:Boolean(entry.noId)},
      linkValue:entry.linkField?'$'+entry.linkField:{$toString:'$_id'}
    }}
  ];
}
function union(sources, scope, tail=[]) {
  if(!sources.length) return [];
  return [...stages(sources[0],scope),...tail,
    ...sources.slice(1).map(entry=>({$unionWith:{coll:entry.model.collection.name,pipeline:[...stages(entry,scope),...tail]}}))];
}
const execute=(sources, pipeline)=>sources[0].model.aggregate(pipeline).option({maxTimeMS:10000}).exec();
const urgentExpr={$cond:[{$in:['$priority',['HIGH','CRITICAL']]},1,0]};
export async function summarizeWorkQueues(sources, scope, now=new Date()) {
  const counts=Object.fromEntries(sources.map(s=>[s.queue,0]));
  const pendingByType=emptyTypes();
  const base={counts,pendingByType,pendingTotal:0,urgentCount:0,overdueCount:0};
  if(!sources.length)return base;
  const group=[{$group:{_id:'$queue',count:{$sum:1},urgent:{$sum:urgentExpr},overdue:{$sum:{$cond:[
    {$and:[{$ne:['$createdAt',null]},{$lt:['$createdAt',before(now,86400000)]}]},1,0]}}}}];
  const result=await execute(sources,[...union(sources,scope,group),{$group:{_id:'$_id',count:{$sum:'$count'},urgent:{$sum:'$urgent'},overdue:{$sum:'$overdue'}}}]);
  for(const row of result) {
    if(!Object.hasOwn(counts,row._id))continue;
    counts[row._id]=row.count;
    pendingByType[GROUPS[row._id]]+=row.count;
    base.pendingTotal+=row.count;
    base.urgentCount+=row.urgent;
    base.overdueCount+=row.overdue;
  }
  return base;
}
export function normalizeWorkQueuePage(query={}) {
  const page=Number(query.page||1),limit=Number(query.limit||20),queue=query.queue||'';
  if(!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(limit)||limit<1||limit>50)
    throw bad('Pagination invalide.',400);
  if(typeof queue!=='string'||(queue&&!WORK_QUEUE_KEYS.includes(queue)))throw bad('Rubrique invalide.',400);
  return {page,limit,queue};
}
export async function listWorkQueue(sources,scope,{page,limit,queue}) {
  const picked=queue?sources.filter(source=>source.queue===queue):sources;
  if(queue&&!picked.length)throw bad('Accès à cette rubrique refusé.');
  if(!picked.length)return {items:[],pagination:{page,limit,total:0,pages:1}};
  const [result={}]=await execute(picked,[...union(picked,scope),
    {$set:{priorityRank:{$switch:{branches:[{case:{$eq:['$priority','CRITICAL']},then:3},{case:{$eq:['$priority','HIGH']},then:2}],default:1}}}},
    {$facet:{items:[{$sort:{priorityRank:-1,createdAt:1,kind:1,_id:1}},{$skip:(page-1)*limit},{$limit:limit}],count:[{$count:'total'}]}}
  ]);
  const total=result.count?.[0]?.total||0;
  return {items:(result.items||[]).map(row=>({
    id:row.kind+':'+String(row._id),queue:row.queue,title:row.title,
    message:String(row.label||'').slice(0,160),priority:row.priority,createdAt:row.createdAt||null,
    deepLink:row.path+(row.noId?'':encodeURIComponent(String(row.linkValue||row._id)))
  })),pagination:{page,limit,total,pages:Math.max(1,Math.ceil(total/limit))}};
}

export async function getWorkQueueContext(req) {
  const user=req.user;
  if(!user)throw bad('Accès refusé.');
  const requested=String(req.query?.countryId||req.headers?.['x-admin-country-id']||req.headers?.['x-country-id']||'').trim();
  // Avoid a resolver or DB access for unauthorized accounts.
  if(!adminFamily(user)&&!['verify_payments','manage_boosts','manage_delivery','manage_complaints'].some(p=>hasPermission(user,p)))
    throw bad('Accès refusé.');
  const scope=resolveWorkQueueScope(user,requested);
  const options={countryId:requested||String(user.countryId||''),userId:String(user._id||user.id||''),role:user.role};
  const [platform,delivery,videos]=await Promise.all([
    getRuntimeConfig('enable_platform_delivery',{...options,fallback:false}),
    getRuntimeConfig('enable_delivery_requests',{...options,fallback:true}),
    isFeatureEnabled('product_videos',options)
  ]);
  const enabled=value=>value===true||['true','1','yes','on'].includes(String(value).toLowerCase());
  const now=new Date();
  const sources=buildWorkQueueSources(user,scope,{now,deliveryEnabled:enabled(platform)&&enabled(delivery),videosEnabled:videos.enabled});
  return {scope,sources,now};
}
