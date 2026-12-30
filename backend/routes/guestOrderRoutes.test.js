import * as emailOtp from '../utils/firebaseVerification.js';
import * as mail from '../utils/emailDelivery.js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { globalErrorHandler } from '../middlewares/globalErrorHandler.js';
import router from './guestOrderRoutes.js';
import Guest from '../models/guestCheckoutModel.js';
import User from '../models/userModel.js';
import Product from '../models/productModel.js';
import Order from '../models/orderModel.js';
import Checkout from '../models/pawapayCheckoutModel.js';
import Blacklist from '../models/phoneBlacklistModel.js';
import City from '../models/cityModel.js';
import Commune from '../models/communeModel.js';
import * as config from '../services/configService.js';
import * as attribution from '../services/socialCommerce/attributionService.js';
import * as bundles from '../services/bundleService.js';
import * as sms from '../utils/twilioMessaging.js';
import * as completion from '../services/orderCheckoutCompletionService.js';
import * as notifications from '../utils/notificationService.js';
import { reconcileCheckoutStatusFromProvider } from '../controllers/pawapayController.js';
import { quotePawaPayOrder } from '../controllers/orderController.js';
import * as otp from '../utils/phoneVerification.js';
import { LEGAL_VERSION } from '../config/legalPolicy.js';

const countryId = 'c'.repeat(24);
const productId = '1'.repeat(24);
const token = 'a'.repeat(64);
const purchase = { items: [{ productId, quantity: 2 }], deliveryMode: 'PICKUP' };
const guest = new Guest({ countryId, name: 'Guest', reference: '123456789ABC', phone: '+242061234567' });
vi.mock('../middlewares/countryMiddleware.js', () => ({
  requireCountryContext(req, res, next) {
    req.countryContext = { countryId, country: { phoneCode: '+242' } };
    next();
  }
}));
let server;
beforeAll(() => {
  const app = express();
  app.use(express.json(), router, globalErrorHandler);
  server = app.listen(0, '127.0.0.1');
  return new Promise(resolve => server.once('listening', resolve));
});
afterAll(() => server.close());
const post = async (path, body = {}, key = token) => {
  const result = await fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-guest-token': key },
    body: JSON.stringify(body)
  });
  return { status: result.status, body: await result.json() };
};

beforeEach(() => {
  vi.spyOn(Guest, 'findOne').mockResolvedValue(guest);
  vi.spyOn(Blacklist, 'exists').mockResolvedValue(null);
  vi.spyOn(User, 'findOne').mockReturnValue({ select: async () => null });
  vi.spyOn(User, 'findById').mockReturnValue({ select: async () => null });
  vi.spyOn(Guest, 'findById').mockResolvedValue(guest);
  vi.spyOn(config, 'getRuntimeConfig').mockImplementation(async (_, opts) => opts.fallback);
  vi.spyOn(attribution, 'resolveAttributionForOrder').mockResolvedValue({});
  vi.spyOn(bundles, 'applyBundleDiscountsForSellers').mockResolvedValue();
  vi.spyOn(Product, 'find').mockReturnValue({ lean: async () => [{
    _id: productId, countryId, currency: 'XAF', price: 10000, title: 'Article', status: 'approved',
    user: 'b'.repeat(24), attributes: [], images: [], pickupAvailable: true
  }] });
});
afterEach(() => vi.restoreAllMocks());

describe('Guest checkout', () => {
  it('excludes account credentials and expired sessions', async () => {
    expect((await post('status', {}, 'not-a-session')).status).toBe(403);
    Guest.findOne.mockResolvedValueOnce(null);
    expect((await post('status')).body.code).toBe('GUEST_EXPIRED');
    expect(Guest.findOne).toHaveBeenCalledWith(expect.objectContaining({ sessionUntil: { $gt: expect.any(Date) } }));
  });
  const email = 'buyer@example.com';
  const smsOn = () => config.getRuntimeConfig.mockImplementation(async (key, opts) =>
    key === 'guest_checkout_sms_enabled' ? true : opts.fallback);

  it('defaults to email and rejects both SMS endpoints when disabled', async () => {
    const send = vi.spyOn(emailOtp, 'sendVerificationCode').mockResolvedValue({});
    expect((await post('send-code', { email: email.toUpperCase(), phone: guest.phone })).status).toBe(200);
    expect(send).toHaveBeenCalledWith(email, 'guest_checkout');
    expect((await post('send-code', { phone: guest.phone })).status).toBe(403);
    expect((await post('verify', { phone: guest.phone, name: 'Guest', verificationCode: '123456' })).status).toBe(403);
  });
  it('only records a verified email after approval and keeps delivery contact separate', async () => {
    const check = vi.spyOn(emailOtp, 'checkVerificationCode').mockResolvedValueOnce({ status: 'rejected' })
      .mockResolvedValue({ status: 'approved' });
    const create = vi.spyOn(Guest, 'create').mockResolvedValue(guest);
    const request = { email, phone: guest.phone, name: 'Guest', verificationCode: '123456' };
    expect((await post('verify', request)).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    expect((await post('verify', request)).status).toBe(200);
    expect(check).toHaveBeenCalledWith(email, '123456', 'guest_checkout');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ phone: guest.phone, verifiedEmail: email }));
  });
  it('recovers by email and reference without a phone', async () => {
    vi.spyOn(emailOtp, 'checkVerificationCode').mockResolvedValue({ status: 'approved' });
    vi.spyOn(Guest, 'findOneAndUpdate').mockResolvedValue(guest);
    expect((await post('verify', { email, reference: guest.reference, verificationCode: '123456' })).status).toBe(200);
    expect(Guest.findOneAndUpdate.mock.calls[0][0]).toEqual({ verifiedEmail: email, reference: guest.reference, countryId });
  });
  it('requires phone verification before issuing a checkout session', async () => {
    smsOn();
    vi.spyOn(otp, 'checkPhoneVerificationCode').mockResolvedValue({ status: 'rejected' });
    expect((await post('verify', { phone: guest.phone, verificationCode: '123456', name: 'Test Guest' })).status).toBe(400);
    expect(otp.checkPhoneVerificationCode).toHaveBeenCalledWith(guest.phone, '123456', 'guest_checkout');
  });
  it('requires a matching phone and reference to recover an order', async () => {
    smsOn();
    vi.spyOn(otp, 'checkPhoneVerificationCode').mockResolvedValue({ status: 'approved' });
    vi.spyOn(Guest, 'findOneAndUpdate').mockResolvedValue(null);
    expect((await post('verify', { phone: guest.phone, verificationCode: '123456', reference: guest.reference })).status).toBe(404);
    expect(Guest.findOneAndUpdate.mock.calls[0][0]).toEqual({ verifiedEmail: null, phone: guest.phone, countryId, reference: guest.reference });
  });
  it('quotes using server prices without accepting client discounts', async () => {
    const result = await post('quote', { ...purchase, amount: 10, paymentPercent: 50 });
    expect(result.body).toEqual({ amount: 20000, currency: 'XAF', delivery: 0 });
  });
  it('emails the verified tracking reference before payment, once across repeated quotes', async () => {
    const verified = { ...guest.toObject(), verifiedEmail: email };
    Guest.findOne.mockResolvedValue(verified);
    const update = vi.spyOn(Guest, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
    const send = vi.spyOn(mail, 'sendEmail').mockResolvedValue({ id: 'accepted' });
    const first = await post('quote', { ...purchase, email: 'unverified@example.com' });
    expect(first.body).toMatchObject({ amount: 20000, referenceEmailStatus: 'sent' });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      to: email, idempotencyKey: 'guest-reference/' + guest.reference,
      text: expect.stringContaining(guest.reference)
    }));
    const message = send.mock.calls[0][0];
    expect(message.text).toContain('https://www.hdmarket.store/guest/track?ref=' + guest.reference);
    expect(message.text).toContain('paiement n’est pas encore confirmé');
    expect(message.text).not.toContain(token);
    expect(update.mock.calls[0][0]).toMatchObject({ _id: guest._id, verifiedEmail: email, referenceEmailSentAt: { $exists: false } });
    Guest.findOne.mockResolvedValue({ ...verified, referenceEmailSentAt: new Date() });
    expect((await post('quote', purchase)).body.referenceEmailStatus).toBe('sent');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('keeps the cart quotable when the reference email fails and allows retry', async () => {
    Guest.findOne.mockResolvedValue({ ...guest.toObject(), verifiedEmail: email });
    const update = vi.spyOn(Guest, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
    const send = vi.spyOn(mail, 'sendEmail').mockRejectedValueOnce(new Error('provider unavailable')).mockResolvedValue({ id: 'accepted' });
    const first = await post('quote', purchase);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ amount: 20000, referenceEmailStatus: 'unavailable' });
    expect(update.mock.calls[1][1]).toEqual({ $unset: { referenceEmailLeaseUntil: 1 } });
    expect((await post('quote', purchase)).body.referenceEmailStatus).toBe('sent');
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('does not send a second reference email while another request owns the lease', async () => {
    const verified = { ...guest.toObject(), verifiedEmail: email };
    Guest.findOne.mockResolvedValueOnce(verified).mockReturnValueOnce({ select: () => ({ lean: async () => verified }) });
    vi.spyOn(Guest, 'updateOne').mockResolvedValue({ modifiedCount: 0 });
    const send = vi.spyOn(mail, 'sendEmail').mockResolvedValue({});
    expect((await post('quote', purchase)).body.referenceEmailStatus).toBe('pending');
    expect(send).not.toHaveBeenCalled();
  });
  it('requires explicit acceptance before starting a payment', async () => {
    expect((await post('pay', { ...purchase, amount: 20000, legalVersion: LEGAL_VERSION })).status).toBe(400);
  });
  it('quotes delivery only for a commune belonging to the chosen city', async () => {
    const cityId = 'd'.repeat(24), communeId = 'e'.repeat(24);
    const address = { cityId, communeId, addressLine: 'Adresse de test' };
    const body = { ...purchase, deliveryMode: 'DELIVERY', shippingAddress: address };
    vi.spyOn(City, 'findOne').mockReturnValue({ lean: async () => ({ _id: cityId, countryId }) });
    vi.spyOn(Commune, 'findOne').mockReturnValue({ lean: async () => ({ _id: communeId, cityId, countryId }) });
    expect((await post('quote', body)).body.amount).toBe(20000);
    Commune.findOne.mockReturnValue({ lean: async () => ({ _id: communeId, cityId: productId, countryId }) });
    expect((await post('quote', body)).status).toBe(400);
  });
  it('rejects an altered payment amount before reaching the provider', async () => {
    vi.spyOn(Guest, 'updateOne').mockResolvedValue({});
    vi.spyOn(Checkout, 'findOne').mockReturnValue({ select: async () => null, session: async () => null });
    vi.spyOn(Product, 'findById').mockReturnValue({ select: () => ({ lean: async () => ({ countryId }) }) });
    const acquisition = { marketing: { source: 'facebook', evidence: 'utm', medium: 'paid_social', campaign: 'lancement_hdmarket' } };
    const result = await post('pay', { ...purchase, amount: 100, legalVersion: LEGAL_VERSION, accepted: true, acquisition });
    expect(attribution.resolveAttributionForOrder).toHaveBeenCalledWith(acquisition);
    expect(result.status).toBe(400);
    expect(JSON.stringify(result.body)).toContain('ORDER_CHECKOUT_INVALID');
  });
  it.each(['email', 'sms'])('confirms guest payment via %s only', async channel => {
    const emailOrder = channel === 'email';
    vi.spyOn(mail, 'sendEmail').mockResolvedValue({});
    if (emailOrder) Guest.findOne.mockResolvedValue({ ...guest.toObject(), verifiedEmail: email });
    const marketing = { source: 'tiktok', medium: 'organic_social', evidence: 'utm', campaign: 'test_campaign' };
    const action = { kind: 'ORDER_CHECKOUT', ...purchase, paymentPercent: 100, shippingAddress: { phone: guest.phone }, acquisition: { marketing } };
    attribution.resolveAttributionForOrder.mockResolvedValue({ channel: 'DIRECT', marketing });
    const snapshot = await quotePawaPayOrder({ userId: guest._id, action, countryId, amount: 20000 });
    expect(snapshot.orders[0].customerModel).toBe('GuestCheckout');
    expect(snapshot.orders[0].acquisition).toMatchObject({ marketing });
    const payment = {
      _id: 'e'.repeat(24), checkoutId: 'local', user: guest._id, amount: 20000,
      status: 'COMPLETED', paymentState: 'CONFIRMED', autoValidationState: 'PENDING',
      actionContext: action, orderSnapshot: snapshot, save: vi.fn()
    };
    vi.spyOn(Checkout, 'findOneAndUpdate').mockResolvedValue(payment);
    vi.spyOn(Checkout, 'findById').mockResolvedValue(payment);
    User.findById.mockReturnValue({ lean: async () => null });
    Guest.findOne.mockReturnValueOnce({ lean: async () => guest.toObject() });
    vi.spyOn(User, 'find').mockReturnValue({ select: () => ({ lean: async () => [] }) });
    vi.spyOn(notifications, 'createNotification').mockResolvedValue({});
    vi.spyOn(sms, 'sendSms').mockResolvedValue({});
    vi.spyOn(completion, 'completeOrderCheckoutOnce').mockImplementation(async ({ createOrders }) =>
      ({ orders: await createOrders(null), created: true }));
    vi.spyOn(Order, 'create').mockImplementation(async rows => rows.map(row => new Order(row)));
    await reconcileCheckoutStatusFromProvider(payment);
    expect(payment.autoValidationError).toBe('');
    expect(payment.autoValidationState).toBe('COMPLETED');
    const row = Order.create.mock.calls[0][0][0];
    expect(row).toMatchObject({ customer: guest._id, customerModel: 'GuestCheckout', paymentCheckoutId: 'local' });
    expect(new Order(row).validateSync()).toBeUndefined();
    expect(new Order(row).toObject().acquisition.marketing).toEqual(marketing);
    const confirmation = emailOrder ? mail.sendEmail.mock.calls[0][0].text : sms.sendSms.mock.calls[0][1];
    expect(confirmation).toContain('/guest/track?ref=' + guest.reference);
    expect(confirmation).not.toContain(token);
    if (emailOrder) expect(mail.sendEmail.mock.calls[0][0].to).toBe(email);
    await reconcileCheckoutStatusFromProvider(payment);
    expect(Order.create).toHaveBeenCalledTimes(1);
    expect(sms.sendSms).toHaveBeenCalledTimes(emailOrder ? 0 : 1);
    expect(mail.sendEmail).toHaveBeenCalledTimes(emailOrder ? 1 : 0);
  });
  it('rejects blocked numbers', async () => {
    Blacklist.exists.mockResolvedValueOnce({ _id: productId });
    expect((await post('quote', purchase)).status).toBe(403);
  });
  it.each(['confirm', 'cancel'])('scopes %s to the verified purchase', async path => {
    Guest.findOne.mockResolvedValueOnce({ _id: guest._id, checkoutId: 'local' });
    vi.spyOn(Order, 'exists').mockResolvedValue(null);
    expect((await post(path, { id: productId })).status).toBe(404);
    expect(Order.exists).toHaveBeenCalledWith(expect.objectContaining({
      customer: guest._id, customerModel: 'GuestCheckout', paymentCheckoutId: 'local'
    }));
  });
});
