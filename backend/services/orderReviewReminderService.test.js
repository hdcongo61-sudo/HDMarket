import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(), findOne: vi.fn(), notificationFind: vi.fn(), userFind: vi.fn(),
  send: vi.fn(), update: vi.fn(), rating: vi.fn(), comment: vi.fn(),
  config: vi.fn(), exists: vi.fn()
}));
vi.mock('../models/orderModel.js', () => ({ default: {findById:mocks.findById, findOne:mocks.findOne, updateOne:mocks.update, exists:mocks.exists} }));
vi.mock('../models/ratingModel.js', () => ({ default: {exists:mocks.rating} }));
vi.mock('../models/commentModel.js', () => ({default:{exists:mocks.comment}}));
vi.mock('../models/notificationModel.js', () => ({default:{findOne:mocks.notificationFind}}));
vi.mock('../models/userModel.js', () => ({default:{findById:mocks.userFind}}));
vi.mock('../utils/notificationService.js', () => ({createNotification:mocks.send}));
vi.mock('../queues/orderAutomationQueue.js', () => ({enqueueOrderAutomationJob:vi.fn(),getOrderAutomationJob:vi.fn(),removeOrderAutomationJob:vi.fn()}));
vi.mock('./configService.js', () => ({getManyRuntimeConfigs:mocks.config}));
vi.mock('../utils/cache.js', () => ({invalidateAdminCache:vi.fn(),invalidateSellerCache:vi.fn(),invalidateUserCache:vi.fn()}));

import { processOrderReviewReminderJob, markOrderReviewReminderAction, getReviewReminderSettings } from './orderReviewReminderService.js';
const id = 'a'.repeat(24), customer = 'b'.repeat(24), product = 'c'.repeat(24);
const baseline = new Date(Date.now()-48*60*60*1000);
let order;
const lean = value => ({select:()=>({lean:async()=>value})});
beforeEach(() => {
  vi.clearAllMocks();
  order = {_id:id, customer, customerModel:'User', status:'completed', totalAmount:10000,paidAmount:10000, clientDeliveryConfirmedAt:baseline,reviewReminderEligibleAt:baseline,reviewStatus:'PENDING',items:[{product}],save:vi.fn()};
  mocks.findById.mockImplementation(()=>({select:async()=>order}));
  mocks.findOne.mockImplementation(()=>({select:async()=>order}));
  mocks.config.mockResolvedValue({review_reminder_enabled:true,review_reminder_delay_hours:24,review_reminder_max_count:9});
  mocks.userFind.mockReturnValue(lean({notificationPreferences:{review_reminder:true}}));
  mocks.notificationFind.mockReturnValue(lean(null));
  mocks.send.mockResolvedValue({createdAt:new Date()});
  mocks.rating.mockResolvedValue(null);
  mocks.comment.mockResolvedValue(null);
  mocks.update.mockResolvedValue({modifiedCount:1});
});
describe('one authentic in-app review request',()=>{
  it('uses one unique in-app notification and an atomic single sent marker',async()=>{
    expect((await getReviewReminderSettings()).maxCount).toBe(1);
    expect((await processOrderReviewReminderJob({orderId:id})).sent).toBe(true);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({type:'review_reminder',dedupeKey:'review-reminder:'+id,channels:['IN_APP'],pushEnabled:false,userId:customer,deepLink:'/orders/'+id+'/review?productId='+product}));
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({reviewReminderSentAt:null,reviewReminderCount:{$not:{$gt:0}}}),{$set:expect.objectContaining({reviewReminderCount:1})});
  });
  it.each([{reviewReminderEligibleAt:null},{status:'delivery_proof_submitted'},{paidAmount:1},{reviewReminderCount:1},{reminderState:{experienceReminderSentAt:baseline}},{reviewStatus:'SKIPPED'}])('does not notify %o',async fields=>{
    Object.assign(order,fields);
    expect((await processOrderReviewReminderJob({orderId:id})).sent).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it('never reopens a reminder already present in the inbox', async()=>{
    mocks.notificationFind.mockReturnValue(lean({_id:'old',createdAt:baseline}));
    expect((await processOrderReviewReminderJob({orderId:id})).reason).toBe('already_delivered');
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it('honors preference and removes declined orders from future sweep candidates',async()=>{
    mocks.userFind.mockReturnValue(lean({notificationPreferences:{review_reminder:false}}));
    expect((await processOrderReviewReminderJob({orderId:id})).reason).toBe('preference_disabled');
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith({_id:id,reviewReminderSentAt:null},{$set:{reviewReminderDisabled:true}});
  });
  it('requires actual rating or top-level comment to mark a review done',async()=>{
    await expect(markOrderReviewReminderAction({orderId:id,userId:customer})).rejects.toMatchObject({status:400});
    expect(order.save).not.toHaveBeenCalled();
    expect(mocks.comment).toHaveBeenCalledWith(expect.objectContaining({parent:null}));
  });
});
