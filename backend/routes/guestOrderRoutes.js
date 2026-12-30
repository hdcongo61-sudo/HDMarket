import express from 'express';
import crypto from 'node:crypto';
import Joi from 'joi';
import rateLimit from 'express-rate-limit';
import asyncHandler from 'express-async-handler';
import Guest from '../models/guestCheckoutModel.js';
import Order from '../models/orderModel.js';
import Checkout from '../models/pawapayCheckoutModel.js';
import User from '../models/userModel.js';
import PhoneBlacklist from '../models/phoneBlacklistModel.js';
import { guestItems } from './cartRoutes.js';
import { validate, schemas, checkoutAcquisitionSchema } from '../middlewares/validate.js';
import { protect } from '../middlewares/authMiddleware.js';
import { requireCountryContext } from '../middlewares/countryMiddleware.js';
import { LEGAL_VERSION } from '../config/legalPolicy.js';
import { buildPhoneCandidates, normalizePhone, sendVerificationCode, checkVerificationCode } from '../utils/firebaseVerification.js';
import { isRestricted } from '../utils/restrictionCheck.js';
import { checkPhoneVerificationCode, sendPhoneVerificationCode, isPhoneOtpConfigured } from '../utils/phoneVerification.js';
import { getRuntimeConfig } from '../services/configService.js';
import { sendGuestTrackingReference } from '../services/guestTrackingReferenceService.js';
import { getPawaPayRequestIdentity } from '../utils/pawapayIdempotency.js';
import { createPawaPayCheckout, reconcileCheckoutStatusFromProvider } from '../controllers/pawapayController.js';
import {
  quotePawaPayOrder, isWithinCancellationWindow, hasValidDeliveryEvidence,
  clientConfirmDelivery, userUpdateOrderStatus
} from '../controllers/orderController.js';

const router = express.Router();
const limit = (max, extra = {}) => rateLimit({
  windowMs: 10 * 60000, max, standardHeaders: true, legacyHeaders: false,
  message: { message: 'Trop de tentatives. Réessayez dans quelques minutes.' }, ...extra
});
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const phone = Joi.string().trim().min(6).max(30).required();
const reference = Joi.string().trim().uppercase().pattern(/^[A-F0-9]{12}$/);
const id = Joi.string().hex().length(24);
const purchase = Joi.object({
  items: guestItems.min(1),
  deliveryMode: Joi.string().valid('PICKUP', 'DELIVERY').required(),
  shippingAddress: Joi.object({
    cityId: id.required(), communeId: id.required(),
    addressLine: Joi.string().trim().min(4).max(300).required()
  }).when('deliveryMode', { is: 'DELIVERY', then: Joi.required(), otherwise: Joi.forbidden() })
});
const verifiedPhone = (req, res, next) => {
  const prefix = req.countryContext.country.phoneCode;
  const number = normalizePhone(req.body.phone, prefix);
  if (!/^\+\d{8,15}$/.test(number) || !number.startsWith(prefix)) {
    return res.status(400).json({ message: 'Vérifiez le numéro et le pays sélectionné.' });
  }
  req.guestPhone = number;
  next();
};

router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
const contact = {
  email: Joi.string().trim().lowercase().email().max(254),
  phone: phone.optional(),
  reference
};
const validateContact = asyncHandler(async (req, res, next) => {
  if (!req.body.email) {
    const enabled = await getRuntimeConfig('guest_checkout_sms_enabled', {
      countryId: req.countryContext.countryId, fallback: false
    });
    if (enabled !== true) return res.status(403).json({
      code: 'GUEST_SMS_DISABLED', message: 'Le SMS est désactivé. Utilisez votre adresse e-mail.'
    });
  }
  if (req.body.email && req.body.reference) return next();
  return verifiedPhone(req, res, next);
});

router.post('/send-code', limit(10), requireCountryContext, validate(Joi.object(contact).or('email', 'phone')),
  validateContact, limit(3, { keyGenerator: req => digest(req.body.email || req.guestPhone) }),
  asyncHandler(async (req, res) => {
    if (req.body.email) {
      await sendVerificationCode(req.body.email, 'guest_checkout');
    } else {
      if (!isPhoneOtpConfigured()) return res.status(503).json({ message: 'Service SMS indisponible.' });
      await sendPhoneVerificationCode(req.guestPhone, 'guest_checkout');
    }
    res.json({ sent: true });
  }));

router.post('/verify', limit(20), requireCountryContext, validate(Joi.object({
  ...contact, verificationCode: Joi.string().pattern(/^\d{6}$/).required(),
  name: Joi.string().trim().min(2).max(60).when('reference', { is: Joi.exist(), then: Joi.forbidden(), otherwise: Joi.required() })
}).or('email', 'phone')), validateContact, asyncHandler(async (req, res) => {
  const { email, verificationCode: code, reference, name } = req.body;
  const result = email
    ? await checkVerificationCode(email, code, 'guest_checkout')
    : await checkPhoneVerificationCode(req.guestPhone, code, 'guest_checkout');
  if (result.status !== 'approved') return res.status(400).json({ message: 'Code incorrect ou expiré.' });
  const token = crypto.randomBytes(32).toString('hex');
  const session = { sessionHash: digest(token), sessionUntil: new Date(Date.now() + 45 * 60000) };
  const identity = { countryId: req.countryContext.countryId, verifiedEmail: email || null };
  if (!email || !reference) identity.phone = req.guestPhone;
  const guest = reference
    ? await Guest.findOneAndUpdate({ ...identity, reference }, { $set: session }, { new: true })
    : await Guest.create({ ...identity, ...session, name, reference: crypto.randomBytes(6).toString('hex').toUpperCase(),
        discardAt: new Date(Date.now() + 86400000) });
  if (!guest) return res.status(404).json({ message: 'Utilisez le contact d’origine et la bonne référence de commande.' });
  res.json({ reference: guest.reference, token, name: guest.name, pending: Boolean(guest.checkoutId) });
}));

router.use(limit(240), asyncHandler(async (req, res, next) => {
  const token = req.get('x-guest-token') || '';
  const guest = /^[a-f0-9]{64}$/.test(token) && await Guest.findOne({
    sessionHash: digest(token), sessionUntil: { $gt: new Date() }
  });
  if (!guest) return res.status(403).json({ code: 'GUEST_EXPIRED', message: 'Demandez un nouveau code de vérification.' });
  req.guest = guest;
  next();
}));

const prepare = asyncHandler(async (req, res, next) => {
  const guest = req.guest;
  const { items, deliveryMode, shippingAddress } = req.body;
  const phones = buildPhoneCandidates(guest.phone, req.countryContext.country.phoneCode);
  const [blocked, account, emailAccount] = await Promise.all([
    PhoneBlacklist.exists({ $or: [{ phoneNormalized: guest.phone }, { phoneVariants: { $in: phones } }] }),
    User.findOne({ phone: { $in: phones } }).select('isActive isBlocked isLocked restrictions'),
    guest.verifiedEmail && User.findOne({ email: guest.verifiedEmail }).select('isActive isBlocked isLocked restrictions')
  ]);
  if (String(guest.countryId) !== String(req.countryContext.countryId) || blocked ||
    [account, emailAccount].some(item => item && (!item.isActive || item.isBlocked || item.isLocked || isRestricted(item, 'canOrder')))) {
    return res.status(403).json({ message: 'Commande indisponible pour ce numéro ou ce pays.' });
  }
  const settings = await Promise.all(['full_payment_promotion_enabled', 'enable_full_payment_free_delivery']
    .map(key => getRuntimeConfig(key, { countryId: guest.countryId, fallback: true })));
  req.purchase = {
    kind: 'ORDER_CHECKOUT', items, deliveryMode, paymentPercent: 100,
    fullPaymentFreeDelivery: settings.every(Boolean),
    shippingAddress: { ...shippingAddress, phone: guest.phone }
  };
  req.user = { _id: guest._id, id: String(guest._id), countryId: guest.countryId, role: 'user' };
  next();
});

router.post('/quote', requireCountryContext, validate(purchase), prepare, asyncHandler(async (req, res) => {
  const quote = await quotePawaPayOrder({ userId: req.guest._id, action: req.purchase, countryId: req.guest.countryId });
  if (quote.amount < 10 || quote.amount > 1000000) {
    return res.status(400).json({ message: 'Le total PawaPay doit être compris entre 10 et 1 000 000 FCFA.' });
  }
  const referenceEmailStatus = await sendGuestTrackingReference(req.guest);
  res.json({
    ...(referenceEmailStatus && { referenceEmailStatus }),
    amount: quote.amount,
    delivery: quote.orders.reduce((sum, order) => sum + Number(order.deliveryFeeTotal || 0), 0),
    currency: quote.currency
  });
}));

router.post('/pay', limit(12), requireCountryContext, validate(purchase.keys({
  amount: Joi.number().integer().min(10).max(1000000).required(),
  legalVersion: Joi.string().valid(LEGAL_VERSION).required(),
  accepted: Joi.boolean().valid(true).required(),
  acquisition: checkoutAcquisitionSchema
})), prepare, asyncHandler(async (req, res, next) => {
  const guest = req.guest;
  req.body = { amount: req.body.amount, actionContext: { ...req.purchase, ...(req.body.acquisition && { acquisition: req.body.acquisition }) },
    purpose: 'CHECKOUT_FUNDING', countryId: String(guest.countryId), returnPath: '/guest/track' };
  req.headers['idempotency-key'] = 'guest-' + guest.reference;
  const { checkoutId } = getPawaPayRequestIdentity(req);
  await Guest.updateOne({ _id: guest._id }, {
    $set: { checkoutId, legalVersion: LEGAL_VERSION, acceptedAt: new Date() }, $unset: { discardAt: 1 }
  });
  return createPawaPayCheckout(req, res, next);
}));

const orderScope = guest => ({
  customer: guest._id, customerModel: 'GuestCheckout', paymentCheckoutId: guest.checkoutId,
  paymentSource: 'pawapay', isDraft: false
});

router.post('/status', asyncHandler(async (req, res) => {
  const guest = req.guest;
  let payment = guest.checkoutId && await Checkout.findOne({ user: guest._id, checkoutId: guest.checkoutId });
  if (!payment) return res.json({ status: 'NOT_STARTED', orders: [] });
  if (!['FAILED', 'EXPIRED', 'CANCELLED'].includes(payment.status) && payment.autoValidationState !== 'COMPLETED') {
    payment = await reconcileCheckoutStatusFromProvider(payment);
  }
  const orders = await Order.find(orderScope(guest)).lean();
  const shops = await User.find({ _id: { $in: orders.map(order => order.items[0]?.snapshot?.shopId).filter(Boolean) } })
    .select('shopName name phone').lean();
  res.json({
    reference: guest.reference, verificationChannel: guest.verifiedEmail ? 'email' : 'sms', status: payment.status, amount: payment.amount,
    needsReview: payment.autoValidationState === 'FAILED',
    redirectUrl: payment.status === 'WAITING_PAYMENT' && (!payment.expiresAt || payment.expiresAt > new Date())
      ? payment.redirectUrl : undefined,
    orders: orders.map(order => {
      const shop = shops.find(s => String(s._id) === String(order.items[0]?.snapshot?.shopId));
      return {
        id: order._id, status: order.status, total: order.totalAmount, refundStatus: order.refundStatus,
        seller: shop?.shopName || shop?.name, contact: shop?.phone,
        items: order.items.map(item => ({ title: item.snapshot?.title, quantity: item.quantity })),
        canCancel: isWithinCancellationWindow(order),
        canConfirm: !order.clientDeliveryConfirmedAt && hasValidDeliveryEvidence(order) &&
          !['cancelled', 'dispute_opened', 'completed', 'confirmed_by_client'].includes(order.status)
      };
    })
  });
}));

for (const [path, handler] of [['cancel', userUpdateOrderStatus], ['confirm', clientConfirmDelivery]]) {
  router.post('/' + path, limit(15), validate(schemas.idParam), asyncHandler(async (req, res, next) => {
    const { id } = req.body;
    if (!req.guest.checkoutId || !await Order.exists({ ...orderScope(req.guest), _id: id })) {
      return res.status(404).json({ message: 'Commande introuvable.' });
    }
    req.params.id = id;
    req.user = { _id: req.guest._id, id: String(req.guest._id), role: 'user' };
    req.body = path === 'cancel' ? { status: 'cancelled' } : { confirm: true };
    const json = res.json.bind(res);
    res.json = value => json(res.statusCode < 400 ? { success: true } : { message: value?.message });
    return handler(req, res, next);
  }));
}

router.post('/claim', protect, asyncHandler(async (req, res) => {
  const guest = req.guest;
  const proof = guest.verifiedEmail
    ? { emailVerified: true, email: guest.verifiedEmail }
    : { phoneVerified: true, phone: guest.phone };
  const owner = await User.exists({ _id: req.user._id, ...proof });
  if (!owner || !guest.checkoutId) return res.status(403).json({ message: 'Vérifiez le même contact sur votre compte.' });
  const finalized = await Checkout.exists({
    user: guest._id, checkoutId: guest.checkoutId, paymentState: 'CONFIRMED', autoValidationState: 'COMPLETED'
  });
  if (!finalized) return res.status(409).json({ message: 'La confirmation du paiement est en cours.' });
  const result = await Order.updateMany(orderScope(guest), { $set: { customer: req.user._id, customerModel: 'User' } });
  if (!result.modifiedCount) return res.status(404).json({ message: 'Aucune commande à rattacher.' });
  await Guest.updateOne({ _id: guest._id }, { $unset: { sessionHash: 1, sessionUntil: 1 } });
  res.json({ count: result.modifiedCount });
}));

export default router;
