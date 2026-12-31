import { describe,it,expect,vi,beforeAll,afterAll } from 'vitest';
import mongoose from 'mongoose';
import {
  buildWorkQueueSources,resolveWorkQueueScope,summarizeWorkQueues,listWorkQueue,normalizeWorkQueuePage
} from './adminWorkQueueService.js';
import Product from '../models/productModel.js';
import Payment from '../models/paymentModel.js';
import ListingFeePayment from '../models/listingFeePaymentModel.js';
import Notification from '../models/notificationModel.js';
import ShopConversionRequest from '../models/shopConversionRequestModel.js';
import Complaint from '../models/complaintModel.js';
import User from '../models/userModel.js';
import ProductVideo from '../models/productVideoModel.js';
import ProductVideoReport from '../models/productVideoReportModel.js';
import PawaPayCheckout from '../models/pawapayCheckoutModel.js';
import SellerPayout from '../models/sellerPayoutModel.js';
import { markRoleValidationTaskDone } from '../controllers/taskCenterController.js';

const oid=()=>new mongoose.Types.ObjectId();
const marketA=oid(),marketB=oid(),actor=oid();
const now=new Date('2026-12-31T12:00:00Z');
const old=new Date('2026-12-29T12:00:00Z');
const newDate=new Date('2026-12-31T11:00:00Z');
const founder={role:'founder'};
const admin={role:'admin',adminCountryIds:[marketA]};

describe('admin work queue authorization',()=>{
  it('allows founder global scope, admin only assigned countries, delegated staff own country',()=>{
    expect(resolveWorkQueueScope(founder)).toEqual({});
    expect(resolveWorkQueueScope(admin,String(marketA))).toEqual({countryId:marketA});
    expect(()=>resolveWorkQueueScope(admin,String(marketB))).toThrow('Accès pays refusé');
    expect(()=>resolveWorkQueueScope({role:'admin',adminCountryIds:[]})).toThrow('Aucun pays');
    expect(resolveWorkQueueScope({role:'manager',countryId:marketA})).toEqual({countryId:{$in:[marketA]}});
    expect(()=>resolveWorkQueueScope({role:'manager',countryId:marketA},String(marketB))).toThrow();
  });
  it('excludes inaccessible queues for custom roles, inactive feature surfaces and ordinary users',()=>{
    const scope={countryId:marketA};
    const limited=buildWorkQueueSources({role:'admin',permissionMode:'custom',permissions:['verify_payments']},scope);
    expect(new Set(limited.map(s=>s.queue))).toEqual(new Set(['payments','pawapay','sellerPayouts','imageEdits']));
    expect(buildWorkQueueSources({role:'user'},scope)).toEqual([]);
    const gated=buildWorkQueueSources(founder,scope,{deliveryEnabled:false,videosEnabled:false});
    expect(gated.map(s=>s.queue)).not.toContain('videos');
    expect(gated.map(s=>s.queue)).not.toContain('deliveryRequests');
    expect(gated.map(s=>s.queue)).not.toContain('deliveryGuys');
  });
  it('never allows a notification dismissal to finish a business task',async()=>{
    const res={status:vi.fn().mockReturnThis(),json:vi.fn()};
    await markRoleValidationTaskDone({user:admin,params:{id:String(oid())}},res,vi.fn());
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({code:'WORK_QUEUE_BUSINESS_ACTION_REQUIRED'}));
  });
  it('validates queue names and bounds pagination',()=>{
    expect(normalizeWorkQueuePage({page:'2',limit:'20',queue:'payments'})).toEqual({page:2,limit:20,queue:'payments'});
    for(const input of [{page:-1},{page:10001},{page:2.5},{limit:51},{queue:'$where'},{queue:['payments']}])expect(()=>normalizeWorkQueuePage(input)).toThrow();
  });
});

// Opt-in only: isolated loopback DB; cannot connect to a production URI.
const testUri=process.env.WORK_QUEUE_TEST_MONGO_URI||'';
const isLocalTest=/^mongodb:\/\/127\.0\.0\.1:\d+\/workqueue_test(?:\?.*)?$/.test(testUri);
describe.skipIf(!isLocalTest)('admin work queue real MongoDB integration',()=>{
  const ids={paidPending:oid(),unpaid:oid(),manual:oid(),foreign:oid(),approved:oid(),topup:oid(),conversion:oid(),complaint:oid(),foreignVideo:oid(),localVideo:oid(),payout:oid(),failedCheckout:oid()};
  let sources,scope;
  beforeAll(async()=>{
    await mongoose.connect(testUri,{autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:4000});
    await mongoose.connection.dropDatabase();
    await Product.collection.insertMany([
      {_id:ids.paidPending,status:'pending',listingFeeStatus:'PAID',countryId:marketA,title:'Prête',createdAt:old},
      {_id:ids.unpaid,status:'pending',listingFeeStatus:'PAYMENT_REQUIRED',countryId:marketA,title:'Non payée',createdAt:old},
      {_id:ids.manual,status:'pending',listingFeeStatus:'UNDER_REVIEW',countryId:marketA,title:'Justificatif',createdAt:old},
      {_id:ids.foreign,status:'pending',listingFeeStatus:'UNDER_REVIEW',countryId:marketB,title:'Autre pays',createdAt:old},
      {_id:ids.approved,status:'approved',listingFeeStatus:'PAID',countryId:marketA,title:'Publiée',createdAt:old}
    ]);
    await Payment.collection.insertMany([
      {_id:ids.manual,product:ids.manual,countryId:marketA,status:'waiting',paymentType:'LISTING_FEE',paymentMethod:'mobile_money',createdAt:old,submittedAt:old},
      {_id:ids.foreign,product:ids.foreign,countryId:marketB,status:'waiting',paymentType:'LISTING_FEE',createdAt:old},
      {product:ids.unpaid,countryId:marketA,status:'PENDING_PAYMENT',paymentType:'LISTING_FEE',createdAt:old},
      {product:ids.approved,countryId:marketA,status:'verified',paymentType:'LISTING_FEE',createdAt:old},
      {product:ids.approved,countryId:marketA,status:'waiting',paymentType:'ORDER_PAYMENT',createdAt:old},
      {product:ids.foreign,countryId:marketA,status:'waiting',paymentType:'LISTING_FEE',createdAt:old},
      {product:ids.manual,countryId:marketA,status:'SUBMITTED',paymentType:'LISTING_FEE',paymentMethod:'pawapay',createdAt:old}
    ]);
    await ListingFeePayment.collection.insertMany([
      {_id:ids.topup,productId:ids.approved,status:'PENDING',transactionReference:'manual-topup',submittedAt:newDate,createdAt:newDate},
      {productId:ids.approved,countryId:marketA,status:'PENDING',transactionReference:'',submittedAt:null,createdAt:old}
    ]);
    await PawaPayCheckout.collection.insertOne({_id:ids.failedCheckout,checkoutId:'test-checkout',countryId:marketA,status:'COMPLETED',paymentState:'CONFIRMED',autoValidationState:'FAILED',confirmedAt:newDate});
    await ShopConversionRequest.collection.insertMany([
      {_id:ids.conversion,status:'pending',shopName:'Démo',countryId:marketA,createdAt:newDate},
      {status:'awaiting_payment',countryId:marketA,createdAt:old},
      {status:'pending',countryId:marketB,createdAt:old}
    ]);
    await Complaint.collection.insertMany([
      {_id:ids.complaint,status:'in_review',countryId:marketA,subject:'Réclamation test',createdAt:old},
      {status:'resolved',countryId:marketA,createdAt:old}
    ]);
    await User.collection.insertOne({_id:actor,countryId:marketA,role:'user',createdAt:newDate,emailVerified:true});
    await ProductVideo.collection.insertMany([
      {_id:ids.localVideo,countryId:marketA,status:'approved',createdAt:newDate},
      {_id:ids.foreignVideo,countryId:marketB,status:'approved',createdAt:newDate}
    ]);
    await ProductVideoReport.collection.insertMany([{video:ids.localVideo,status:'open',createdAt:newDate},{video:ids.foreignVideo,status:'open',createdAt:newDate}]);
    await SellerPayout.collection.insertOne({_id:ids.payout,payoutId:'test-payout',status:'NEEDS_ATTENTION',countryId:marketA,createdAt:newDate,updatedAt:newDate});
    // One business receipt fan-out to two administrators and a reminder.
    await Notification.collection.insertMany([1,2,3].map(()=>({user:oid(),type:'payment_pending',entityId:String(ids.manual),actionRequired:true,actionStatus:'PENDING',audience:'ADMIN',validationType:'productValidation',countryId:marketA,createdAt:old})));
    scope=resolveWorkQueueScope(admin,String(marketA));
    sources=buildWorkQueueSources(admin,scope,{now,deliveryEnabled:true,videosEnabled:true});
  },20000);
  afterAll(async()=>{if(mongoose.connection.readyState===1){await mongoose.connection.dropDatabase();await mongoose.disconnect();}});
  it('counts only actual authorized pending work and excludes unread/duplicates, unpaid or other-country records',async()=>{
    const summary=await summarizeWorkQueues(sources,scope,now);
    expect(summary.counts).toMatchObject({products:1,payments:2,pawapay:1,users:1,complaints:1,sellerPayouts:1,videos:1});
    expect(summary.pendingTotal).toBe(8);
    expect(summary.overdueCount).toBe(3);
    expect(summary.pendingByType.productValidation).toBe(4);
    const page=await listWorkQueue(sources,scope,{page:1,limit:2,queue:'payments'});
    expect(page.pagination.total).toBe(2);
    const providerPage=await listWorkQueue(sources,scope,{page:1,limit:2,queue:'pawapay'});
    expect(providerPage.items[0]).toMatchObject({id:'pawapay:'+String(ids.failedCheckout),priority:'CRITICAL',deepLink:'/admin/pawapay?queue=failed&search=test-checkout'});
    expect(page.items[0].deepLink).toContain(String(ids.manual));
    const topupPage=await listWorkQueue(sources,scope,{page:2,limit:1,queue:'payments'});
    expect(topupPage.items[0].deepLink).toContain(String(ids.topup));
    const all=await listWorkQueue(sources,scope,{page:1,limit:20,queue:''});
    expect(all.pagination.total).toBe(summary.pendingTotal);
    expect(all.items).toHaveLength(summary.pendingTotal);
    expect(new Set(all.items.map(item=>item.id)).size).toBe(summary.pendingTotal);
  });
  it('reflects a second administrator treating the receipt even if notification is still unread',async()=>{
    await Payment.collection.updateOne({_id:ids.manual},{$set:{status:'verified'}});
    await Product.collection.updateOne({_id:ids.manual},{$set:{status:'approved',listingFeeStatus:'PAID'}});
    expect(await Notification.collection.countDocuments({actionStatus:'PENDING'})).toBe(3);
    const summary=await summarizeWorkQueues(sources,scope,now);
    expect(summary.counts.payments).toBe(1);
    expect(summary.pendingTotal).toBe(7);
    const list=await listWorkQueue(sources,scope,{page:1,limit:10,queue:'payments'});
    expect(list.items.some(i=>i.id==='payment:'+String(ids.manual))).toBe(false);
  });
  it('does not expose foreign records through another admin permission',async()=>{
    const verifier={role:'user',countryId:marketA,permissionMode:'custom',permissions:['verify_payments']};
    const only=buildWorkQueueSources(verifier,resolveWorkQueueScope(verifier),{now});
    const summary=await summarizeWorkQueues(only,resolveWorkQueueScope(verifier),now);
    expect(summary.counts.users).toBeUndefined();
    expect(summary.counts.products).toBeUndefined();
    await expect(listWorkQueue(only,resolveWorkQueueScope(verifier),{page:1,limit:20,queue:'users'})).rejects.toMatchObject({status:403});
  });
});
