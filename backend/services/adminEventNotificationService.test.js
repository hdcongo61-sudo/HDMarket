import Notification from '../models/notificationModel.js';
import ProductVideo from '../models/productVideoModel.js';
import ProductVideoReport from '../models/productVideoReportModel.js';
import ParcelRequest from '../models/parcelRequestModel.js';
import DeliveryRequest from '../models/deliveryRequestModel.js';
import BuyForMeOrder from '../models/buyForMeOrderModel.js';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import PawaPayCheckout from '../models/pawapayCheckoutModel.js';
import User from '../models/userModel.js';
import Product from '../models/productModel.js';
import Payment from '../models/paymentModel.js';
import ListingFeePayment from '../models/listingFeePaymentModel.js';
import Complaint from '../models/complaintModel.js';
import SellerPayout from '../models/sellerPayoutModel.js';
import { createNotification, resolveValidationTaskNotifications } from '../utils/notificationService.js';
import { dispatchSideEffect } from '../utils/dispatchSideEffect.js';
import { canReceiveStaffEvent, dispatchAdminEvent, processAdminEvent } from './adminEventNotificationService.js';

vi.mock('../utils/notificationService.js', () => ({
  createNotification: vi.fn(async () => ({ _id: 'notice' })),
  resolveValidationTaskNotifications: vi.fn(async () => ({ updated: 1 }))
}));
vi.mock('../utils/dispatchSideEffect.js', () => ({ dispatchSideEffect: vi.fn(async () => ({ queued: true })) }));
const countryId = 'cg';
const founder = { _id: 'founder', role: 'founder' };
const admin = { _id: 'admin', role: 'admin', adminCountryIds: [countryId] };
const cross = { _id: 'cross', role: 'admin', adminCountryIds: ['cd'] };
const manager = { _id: 'manager', role: 'manager', countryId };
const delegate = { _id: 'delegate', role: 'user', countryId, canVerifyPayments: true };
const buyer = { _id: 'buyer', role: 'user', countryId, emailVerified: true, email: 'private@example.com', name: 'Private Name' };
const lean = doc => ({ select: () => ({ lean: async () => doc }) });
const product = { _id: 'product', user: 'buyer', countryId, status: 'pending' };
const payment = { _id: 'pay', product: 'product', status: 'waiting', paymentType: 'LISTING_FEE', countryId, amount: 555 };
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Notification,'findOne').mockReturnValue(lean(null));
  vi.spyOn(User, 'find').mockReturnValue(lean([founder, admin, cross, manager, delegate, buyer]));
  vi.spyOn(User, 'findById').mockReturnValue(lean(buyer));
  vi.spyOn(Product, 'findById').mockReturnValue(lean(product));
  vi.spyOn(Payment, 'findById').mockReturnValue(lean(payment));
  vi.spyOn(ListingFeePayment, 'findById').mockReturnValue(lean({ _id: 'topup', productId: 'product', sellerId: 'buyer', countryId, status: 'PENDING', submittedAt: new Date() }));
  vi.spyOn(Complaint, 'findById').mockReturnValue(lean({ _id: 'complaint', user: 'buyer', countryId, status: 'pending', description: 'private complaint' }));
  vi.spyOn(SellerPayout, 'findOne').mockReturnValue(lean({ _id: 'payout', payoutId: 'ref', seller: 'buyer', countryId, status: 'FAILED' }));
});
afterEach(() => vi.restoreAllMocks());
const notified = () => createNotification.mock.calls.map(([v]) => v);
describe('admin events', () => {
  it('limits actors by permission, country, membership and active state', () => {
    expect(canReceiveStaffEvent(founder, 'manage_users', 'other')).toBe(true);
    expect(canReceiveStaffEvent(admin, 'verify_payments', countryId)).toBe(true);
    expect(canReceiveStaffEvent(cross, 'verify_payments', countryId)).toBe(false);
    expect(canReceiveStaffEvent({ ...admin, adminCountryIds: [] }, 'verify_payments', countryId)).toBe(false);
    expect(canReceiveStaffEvent(manager, 'verify_payments', countryId)).toBe(true);
    expect(canReceiveStaffEvent(delegate, 'verify_payments', countryId)).toBe(true);
    expect(canReceiveStaffEvent({ ...delegate, permissionMode: 'custom', permissions: [] }, 'verify_payments', countryId)).toBe(false);
    expect(canReceiveStaffEvent({ ...admin, isLocked: true }, 'verify_payments', countryId)).toBe(false);
    expect(canReceiveStaffEvent({ ...founder, isBlocked: true }, 'manage_users', countryId)).toBe(false);
    expect(canReceiveStaffEvent(admin, 'verify_payments', null)).toBe(false);
    expect(canReceiveStaffEvent({ ...delegate, permissions: ['manage_users'] }, 'manage_users', countryId)).toBe(false);
  });
  it('queues signup with stable id and emits safe informational notification to in-country admin and founder', async () => {
    await dispatchAdminEvent('account-verified', 'buyer');
    expect(dispatchSideEffect).toHaveBeenCalledWith('admin-event', { kind: 'account-verified', recordId: 'buyer' }, expect.any(Function), expect.objectContaining({ jobId: 'admin-event-account-verified-buyer' }));
    expect(await processAdminEvent({ kind: 'account-verified', recordId: 'buyer' })).toBe(2);
    expect(notified().map(n => n.userId)).toEqual(['founder','admin']);
    expect(notified()[0]).toMatchObject({ actionRequired: false, deepLink: '/admin/users?userId=buyer', countryId, dedupeOnce: true, throwOnError: true, dedupeKey: 'staff-account-verified-buyer-founder' });
    expect(JSON.stringify(notified())).not.toContain(buyer.email);
    User.findById.mockReturnValue(lean({ ...buyer, emailVerified: false }));
    createNotification.mockClear();
    expect(await processAdminEvent({ kind: 'account-verified', recordId: 'buyer' })).toBe(0);
  });
  it('distinguishes unpaid listing from actionable proof and automatic confirmation', async () => {
    await processAdminEvent({ kind: 'listing-created', recordId: 'product' });
    expect(notified()[0]).toMatchObject({ actionRequired: false, deepLink: '/admin/products?status=pending&productId=product' });
    createNotification.mockClear();
    await processAdminEvent({ kind: 'listing-payment-submitted', recordId: 'pay' });
    expect(notified().map(n => n.userId)).toEqual(['founder','admin','manager','delegate']);
    expect(notified()[0]).toMatchObject({ actionRequired: true, validationType: 'productValidation', actionStatus: 'PENDING', deepLink: '/admin/payment-verification?status=waiting&paymentId=pay' });
    expect(JSON.stringify(notified())).not.toContain('555');
    createNotification.mockClear();
    Payment.findById.mockReturnValue(lean({ ...payment, status: 'verified', paymentMethod: 'pawapay' }));
    expect(await processAdminEvent({ kind: 'listing-payment-submitted', recordId: 'pay' })).toBe(0);
    await processAdminEvent({ kind: 'listing-payment-confirmed', recordId: 'pay' });
    expect(notified()[0]).toMatchObject({ actionRequired: false, deepLink: '/admin/payment-verification?status=verified&paymentId=pay' });
  });
  it('requires actually submitted topup and excludes PawaPay', async () => {
    await processAdminEvent({ kind: 'topup-submitted', recordId: 'topup' });
    expect(notified()[0]).toMatchObject({ actionRequired: true, entityId: 'topup', deepLink: '/admin/payment-verification?status=waiting&paymentId=topup' });
    createNotification.mockClear();
    ListingFeePayment.findById.mockReturnValue(lean({ status: 'PENDING', pawaPayCheckoutId: 'pp', submittedAt: new Date() }));
    expect(await processAdminEvent({ kind: 'topup-submitted', recordId: 'topup' })).toBe(0);
    ListingFeePayment.findById.mockReturnValue(lean({ status: 'APPROVED', _id: 'topup' }));
    await processAdminEvent({ kind: 'topup-resolved', recordId: 'topup' });
    expect(resolveValidationTaskNotifications).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'payment', entityId:'topup' }));
  });
  it('alerts founder and scoped complaint handlers; excludes customer details', async () => {
    await processAdminEvent({ kind: 'complaint-created', recordId: 'complaint' });
    expect(notified().map(n => n.userId)).toEqual(['founder','admin','manager']);
    expect(notified()[0]).toMatchObject({ actionRequired: true, deepLink: '/admin/dashboard?tab=complaints&complaintId=complaint' });
    expect(JSON.stringify(notified())).not.toContain('private complaint');
  });
  it('alerts confirmed checkout finalization failure without creating a receipt task', async () => {
    vi.spyOn(PawaPayCheckout, 'findOne').mockReturnValue(lean({ checkoutId: 'pp-ref', user: 'buyer', countryId, paymentState: 'CONFIRMED', autoValidationState: 'FAILED' }));
    await processAdminEvent({ kind: 'pawapay-finalization-failed', recordId: 'pp-ref' });
    expect(notified()[0]).toMatchObject({ actionRequired: true, deepLink: '/admin/pawapay?queue=failed&search=pp-ref', entityId: 'pp-ref', validationType: 'other' });
    expect(notified()[0].dedupeKey).toBe('staff-pawapay-finalization-failed-pp-ref-founder');
    expect(Payment.findById).not.toHaveBeenCalled();
    createNotification.mockClear();
    PawaPayCheckout.findOne.mockReturnValue(lean({ checkoutId: 'pp-ref', user: 'buyer', countryId, paymentState: 'CONFIRMED', autoValidationState: 'COMPLETED' }));
    await processAdminEvent({ kind: 'pawapay-finalization-resolved', recordId: 'pp-ref' });
    expect(resolveValidationTaskNotifications).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'payment', entityId: 'pp-ref' }));
    expect(await processAdminEvent({ kind: 'pawapay-finalization-failed', recordId: 'pp-ref' })).toBe(0);
  });
  it('only sends pending video and report moderation to founder and scoped admin', async () => {
    vi.spyOn(ProductVideo,'findById').mockReturnValue(lean({ _id:'video', seller:'buyer', status:'pending', countryId }));
    vi.spyOn(ProductVideoReport,'findById').mockReturnValue(lean({ _id:'report', reporter:'buyer', video:'video', status:'open' }));
    await processAdminEvent({ kind:'video-moderation', recordId:'video' });
    expect(notified().map(n=>n.userId)).toEqual(['founder','admin']);
    expect(notified()[0]).toMatchObject({ deepLink:'/admin/videos?status=pending&videoId=video', actionRequired:true });
    createNotification.mockClear();
    await processAdminEvent({ kind:'video-report', recordId:'report' });
    expect(notified().map(n=>n.userId)).toEqual(['founder','admin']);
    expect(notified()[0]).toMatchObject({ deepLink:'/admin/videos?tab=reports&reportId=report', actionRequired:true });
    createNotification.mockClear();
    ProductVideo.findById.mockReturnValue(lean({ _id:'video', seller:'buyer', status:'approved', countryId }));
    await processAdminEvent({ kind:'video-moderation', recordId:'video' });
    expect(createNotification).not.toHaveBeenCalled();
    expect(resolveValidationTaskNotifications).toHaveBeenCalledWith(expect.objectContaining({ entityType:'product_video', entityId:'video' }));
  });
  it('notifies delivery staff only for actionable COD/paid parcel and paid shopping assignment', async () => {
    vi.spyOn(ParcelRequest,'findById').mockReturnValue(lean({ _id:'parcel', requesterId:'buyer',countryId,status:'PENDING',paymentMethod:'PAWAPAY',paymentStatus:'PENDING' }));
    await processAdminEvent({ kind:'parcel-assignment', recordId:'parcel' });
    expect(createNotification).not.toHaveBeenCalled();
    ParcelRequest.findById.mockReturnValue(lean({ _id:'parcel', requesterId:'buyer',countryId,status:'PENDING',paymentMethod:'COD',paymentStatus:'PENDING' }));
    await processAdminEvent({ kind:'parcel-assignment', recordId:'parcel' });
    expect(notified().map(n=>n.userId)).toEqual(['founder','admin','manager']);
    expect(notified()[0]).toMatchObject({ deepLink:'/admin/parcel-requests?requestId=parcel',actionRequired:true });
    createNotification.mockClear();
    vi.spyOn(BuyForMeOrder,'findById').mockReturnValue(lean({ _id:'shopping',customerId:'buyer',countryId,status:'SEARCHING_DRIVER',payment:{status:'PENDING'} }));
    await processAdminEvent({ kind:'shopping-assignment', recordId:'shopping' });
    expect(createNotification).not.toHaveBeenCalled();
    BuyForMeOrder.findById.mockReturnValue(lean({ _id:'shopping',customerId:'buyer',countryId,status:'SEARCHING_DRIVER',payment:{status:'PAID'} }));
    await processAdminEvent({ kind:'shopping-assignment', recordId:'shopping' });
    expect(notified()[0]).toMatchObject({ deepLink:'/admin/buy-for-me?orderId=shopping',actionRequired:true });
  });
  it('closes an assigned delivery task and re-alerts a later rejection using a stable new transition key', async () => {
    vi.spyOn(DeliveryRequest,'findById').mockReturnValue(lean({ _id:'delivery', sellerId:'buyer',countryId,status:'ACCEPTED',assignedDeliveryGuyId:'driver',assignmentStatus:'ACCEPTED' }));
    await processAdminEvent({ kind:'delivery-assignment', recordId:'delivery' });
    expect(createNotification).not.toHaveBeenCalled();
    expect(resolveValidationTaskNotifications).toHaveBeenCalledWith(expect.objectContaining({ entityType:'deliveryRequest',entityId:'delivery' }));
    DeliveryRequest.findById.mockReturnValue(lean({ _id:'delivery',sellerId:'buyer',countryId,status:'PENDING',assignmentStatus:'REJECTED',updatedAt:new Date(1000) }));
    await processAdminEvent({ kind:'delivery-assignment', recordId:'delivery',eventVersion:'1000' });
    expect(notified()[0]).toMatchObject({ dedupeKey:'staff-delivery-assignment-delivery-founder-1000', deepLink:'/admin/delivery-requests?requestId=delivery' });
    createNotification.mockClear();
    await processAdminEvent({ kind:'delivery-assignment', recordId:'delivery',eventVersion:'999' });
    expect(createNotification).not.toHaveBeenCalled();
  });
  it('creates payout attention task, then closes it on confirmed state', async () => {
    await processAdminEvent({ kind: 'payout-updated', recordId: 'ref', expectedStatus: 'FAILED' });
    expect(notified()[0]).toMatchObject({ actionRequired: true, entityType:'seller_payout' });
    expect(notified().at(-1)).toMatchObject({ userId: 'buyer', type: 'seller_payout_update' });
    createNotification.mockClear();
    SellerPayout.findOne.mockReturnValue(lean({ _id:'payout', payoutId:'ref', status:'COMPLETED', seller:'buyer', countryId }));
    expect(await processAdminEvent({ kind: 'payout-updated', recordId: 'ref', expectedStatus: 'FAILED' })).toBe(0);
    await processAdminEvent({ kind: 'payout-updated', recordId: 'ref', expectedStatus: 'COMPLETED' });
    expect(resolveValidationTaskNotifications).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'seller_payout', entityId: 'payout' }));
    expect(notified()[0]).toMatchObject({ actionRequired: false });
  });
});
