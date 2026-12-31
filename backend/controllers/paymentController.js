import { approvalPublicationStatus } from '../utils/listingSchedule.js';
import { assertWorkQueueRecordCountry } from '../utils/adminWorkQueueScope.js';
import { dispatchAdminEvent } from '../services/adminEventNotificationService.js';
import asyncHandler from 'express-async-handler';
import Payment from '../models/paymentModel.js';
import PawaPayCheckout from '../models/pawapayCheckoutModel.js';
import Product from '../models/productModel.js';
import ListingFeePayment from '../models/listingFeePaymentModel.js';
import { buildCountryDataFilter, getAdminCountryFilter } from '../services/countryService.js';
import { listingPaymentMatch, listingPaymentStatuses } from '../services/listingPaymentReportService.js';
import User from '../models/userModel.js';
import {
  createNotification,
  resolveValidationTaskNotifications
} from '../utils/notificationService.js';
import { invalidateProductCache } from '../utils/cache.js';
import { invalidateVerifiedProductCache } from '../utils/publicProductVisibility.js';
import { dispatchSideEffect } from '../utils/dispatchSideEffect.js';
import { calculateCommissionBreakdown, normalizePromoCode } from '../utils/promoCodeUtils.js';
import { consumePromoCodeForSeller, previewPromoForSeller } from '../utils/promoCodeService.js';
import { getListingCommissionRate } from '../services/listingCommissionService.js';
import {
  assertListingPriceSnapshot, listingPriceSnapshot, listingPriceVersion,
  listingProductGuard, saveListingWithGuard, listingPriceConflict,
  isVerifiedListingPayment, isWaitingListingPayment, isRejectedListingPayment, isListingPayment
} from '../utils/listingPriceIntegrity.js';
import {
  isTransactionCodeAlreadyUsed,
  normalizeTransactionCode,
  TRANSACTION_CODE_REUSED_MESSAGE
} from '../utils/transactionCodeService.js';
const isCloseTo = (a, b, tolerance = 0.01) => Math.abs(a - b) <= tolerance;

export const createPayment = asyncHandler(async (req, res) => {
  const { productId, payerName, transactionNumber, amount, operator, promoCode } = req.body;
  if (!productId) return res.status(400).json({ message: 'Missing productId' });

  const product = await Product.findById(productId).select('+listingPriceVersion +listingFeeCheckoutId');
  if (!product) return res.status(404).json({ message: 'Product not found' });
  if (
    product.user.toString() !== req.user.id &&
    !['admin', 'founder'].includes(String(req.user.role || ''))
  )
    return res.status(403).json({ message: 'Forbidden' });

  const existingPayment = await Payment.findOne({
    product: product._id,
    status: { $in: ['waiting', 'verified', 'VERIFIED', 'SUBMITTED', 'UNDER_REVIEW'] }
  })
    .select('_id status product user transactionNumber amount expectedAmount createdAt')
    .lean();
  if (existingPayment) {
    void dispatchAdminEvent('listing-payment-submitted', existingPayment._id);
    return res.status(200).json({
      ...existingPayment,
      alreadySubmitted: true,
      message: 'Un paiement existe déjà pour ce produit et attend une validation.'
    });
  }

  if (!['pending', 'rejected'].includes(product.status) || product.listingFeeSettled || product.requiresAdditionalPayment) {
    return res.status(409).json({ message: 'Cette annonce ne nécessite pas un nouveau paiement de publication.' });
  }
  if (product.listingFeeCheckoutId || product.listingFeeStatus === 'UNDER_REVIEW') {
    return res.status(409).json({ message: 'Un paiement est déjà en cours de vérification pour cette annonce.' });
  }
  const activeCheckout = await PawaPayCheckout.exists({ product: product._id, purpose: 'LISTING_FEE_FUNDING', $or: [
    { status: { $in: ['CREATED', 'WAITING_PAYMENT', 'PROCESSING'] } },
    { paymentState: 'CONFIRMED', autoValidationState: { $in: ['PENDING', 'PROCESSING', 'FAILED'] } }
  ] });
  if (activeCheckout) return res.status(409).json({ message: 'Un paiement PawaPay est déjà en cours pour cette annonce.' });
  const sellerId = String(product.user);
  const normalizedPromo = normalizePromoCode(promoCode);
  const commissionRate = await getListingCommissionRate(product.countryId);
  const priceSnapshot = listingPriceSnapshot(product);
  const highestListingPrice = priceSnapshot.referencePrice;

  let promoPreview = null;
  if (normalizedPromo) {
    promoPreview = await previewPromoForSeller({
      code: normalizedPromo,
      sellerId,
      productPrice: highestListingPrice,
      commissionRate
    });
    if (!promoPreview.valid) {
      return res.status(400).json({
        message: promoPreview.message,
        reason: promoPreview.reason
      });
    }
  }

  let commission =
    promoPreview?.commission ||
    calculateCommissionBreakdown({ productPrice: highestListingPrice, commissionRate });
  let received = +(+(amount || 0)).toFixed(2);

  const normalizedTransaction = normalizeTransactionCode(transactionNumber);
  const hasCommissionDue = Number(commission.dueAmount || 0) > 0;
  const normalizedPaymentMethod = hasCommissionDue ? 'mobile_money' : 'promo';

  if (hasCommissionDue) {
    if (!payerName || !operator || normalizedTransaction.length !== 10) {
      return res.status(400).json({
        message:
          'Les informations de paiement sont requises (nom, opérateur, numéro de transaction 10 chiffres).'
      });
    }

    const alreadyUsed = await isTransactionCodeAlreadyUsed(normalizedTransaction);
    if (alreadyUsed) {
      return res.status(409).json({ message: TRANSACTION_CODE_REUSED_MESSAGE });
    }

    if (!(isCloseTo(received, commission.dueAmount, 0.02) || received >= commission.dueAmount)) {
      return res.status(400).json({
        message: `Amount must be ~commission due (${commission.dueAmount}).`
      });
    }
  } else {
    received = 0;
  }

  const paymentPayload = {
    user: sellerId,
    buyer: sellerId,
    seller: sellerId,
    product: product._id,
    payerName: hasCommissionDue
      ? payerName
      : 'PROMO_WAIVER',
    payerPhoneNumber: '',
    transactionNumber: hasCommissionDue
      ? normalizedTransaction
      : '0000000000',
    transactionId: hasCommissionDue ? normalizedTransaction : undefined,
    amount: received,
    expectedAmount: Number(commission.dueAmount || 0),
    amountPaid: received,
    currency: 'XAF',
    countryId: product.countryId || null,
    commissionReferencePrice: highestListingPrice,
    listingPriceSnapshot: priceSnapshot,
    commissionBaseAmount: Number(commission.baseAmount || 0),
    commissionDiscountAmount: Number(commission.discountAmount || 0),
    commissionDueAmount: Number(commission.dueAmount || 0),
    waivedByPromo: Boolean(commission.isWaived && normalizedPromo),
    promoCodeValue: normalizedPromo || '',
    promoDiscountType: promoPreview?.promo?.discountType || null,
    promoDiscountValue: Number(promoPreview?.promo?.discountValue || 0),
    operator: hasCommissionDue ? operator : 'Other',
    paymentType: 'LISTING_FEE',
    verificationMethod: 'MANUAL',
    paymentMethod: normalizedPaymentMethod,
    status: 'waiting'
  };

  const guard = listingProductGuard(product);
  const reserved = await Product.findOneAndUpdate({ _id: product._id, ...guard,
    listingFeeSettled: { $ne: true }, requiresAdditionalPayment: { $ne: true }
  }, { $set: { listingFeeStatus: 'UNDER_REVIEW' } });
  if (!reserved) return res.status(409).json({ message: 'Le prix ou le paiement de cette annonce a changé. Actualisez-la.' });
  const receiptGuard = { listingPriceVersion: guard.listingPriceVersion, payment: guard.payment, listingFeeCheckoutId: guard.listingFeeCheckoutId };
  const releaseReservation = () => Product.updateOne({
    _id: product._id, ...receiptGuard, listingFeeStatus: 'UNDER_REVIEW'
  }, { $set: { listingFeeStatus: product.listingFeeStatus || 'PAYMENT_REQUIRED' } });
  let payment;
  try {
    payment = await Payment.create(paymentPayload);
  } catch (error) {
    await releaseReservation().catch(() => {});
    if (Number(error?.code) === 11000) {
      const existing = await Payment.findOne({ product: product._id, status: { $in: ['waiting', 'verified', 'VERIFIED', 'SUBMITTED', 'UNDER_REVIEW'] } })
        .select('_id status product user transactionNumber amount expectedAmount createdAt').lean();
      if (existing) {
        void dispatchAdminEvent('listing-payment-submitted', existing._id);
        return res.status(200).json({ ...existing, alreadySubmitted: true, message: 'Paiement déjà enregistré. Il attend une validation.' });
      }
      return res.status(409).json({ message: TRANSACTION_CODE_REUSED_MESSAGE });
    }
    throw error;
  }

  if (normalizedPromo) {
    try {
      const consumed = await consumePromoCodeForSeller({
        code: normalizedPromo,
        sellerId,
        product,
        commissionRate,
        paymentId: payment._id,
        ipAddress: req.ip || null,
        userAgent: req.headers['user-agent'] || null
      });

      if (consumed?.promo) {
        commission = consumed.commission;
        payment.promoCode = consumed.promo._id;
        payment.promoCodeValue = consumed.promo.code;
        payment.promoDiscountType = consumed.promo.discountType;
        payment.promoDiscountValue = Number(consumed.promo.discountValue || 0);
        payment.waivedByPromo = Boolean(consumed.commission?.isWaived);
        payment.commissionBaseAmount = Number(consumed.commission?.baseAmount || 0);
        payment.commissionDiscountAmount = Number(consumed.commission?.discountAmount || 0);
        payment.commissionDueAmount = Number(consumed.commission?.dueAmount || 0);
        await payment.save();
      }
    } catch (error) {
      await Payment.deleteOne({ _id: payment._id });
      await releaseReservation();
      return res.status(error.status || 400).json({
        message: error.message || 'Code promo invalide ou expiré.',
        reason: error.code || 'promo_invalid'
      });
    }
  }

  void dispatchAdminEvent('listing-payment-submitted', payment._id);
  const attached = await Product.updateOne({
    _id: product._id, ...receiptGuard, status: { $in: ['pending', 'rejected', 'disabled'] }, listingFeeStatus: 'UNDER_REVIEW'
  }, { $set: { payment: payment._id } });
  if (!attached.matchedCount) return res.status(409).json({ message: 'Votre justificatif est enregistré, mais l’annonce a changé. Une vérification est nécessaire.' });
  await Product.updateOne({ _id: product._id, payment: payment._id, status: 'rejected', listingFeeStatus: 'UNDER_REVIEW' }, { $set: { status: 'pending' } });
  await Product.updateOne({ _id: product._id, payment: payment._id, status: 'disabled', lastStatusBeforeDisable: 'rejected', listingFeeStatus: 'UNDER_REVIEW' }, { $set: { lastStatusBeforeDisable: 'pending' } });
  invalidateVerifiedProductCache();

  res.status(201).json(payment);


});

export const verifyTransactionCodeAvailability = asyncHandler(async (req, res) => {
  const transactionCode = normalizeTransactionCode(req.body?.transactionCode);
  if (!/^\d{10}$/.test(transactionCode)) {
    return res.status(400).json({
      valid: false,
      used: false,
      message: 'Le code de transaction doit contenir exactement 10 chiffres.'
    });
  }

  const alreadyUsed = await isTransactionCodeAlreadyUsed(transactionCode);
  if (alreadyUsed) {
    return res.status(409).json({
      valid: false,
      used: true,
      message: TRANSACTION_CODE_REUSED_MESSAGE
    });
  }

  return res.json({
    valid: true,
    used: false,
    message: 'Code de transaction disponible.'
  });
});

export const getMyPayments = asyncHandler(async (req, res) => {
  const payments = await Payment.find({ user: req.user.id })
    .populate('product', 'title price status images slug')
    .populate('promoCode', 'code discountType discountValue');
  res.json(payments);
});

export const listPaymentsAdmin = asyncHandler(async (req, res) => {
  const { status, search, startDate, endDate, operator, paymentMethod, sort, paymentId } = req.query;
  const countryFilter = { $and: [
    buildCountryDataFilter(req.countryContext),
    getAdminCountryFilter(req.user, { countryId: String(req.countryContext?.countryId || '') }) || {}
  ] };
  if (paymentId !== undefined && (typeof paymentId !== 'string' || !/^[0-9a-f]{24}$/i.test(paymentId))) {
    return res.status(400).json({message:'Identifiant paiement invalide.'});
  }
  if (paymentId && !['admin','founder'].includes(req.user.role) && String(req.countryContext?.countryId||'') !== String(req.user.countryId||'')) {
    return res.status(403).json({message:'Accès pays refusé.'});
  }
  const query = { $and: [countryFilter, listingPaymentMatch], ...(status ? { status: { $in: listingPaymentStatuses[status] || [status] } } : {}) };
  if (paymentId) query._id = paymentId;
  const productFilter = { ...countryFilter };

  const allowedOperators = new Set(['MTN_MONEY', 'AIRTEL_MONEY', 'ORANGE_MONEY', 'OTHER']);
  if (allowedOperators.has(String(operator || '').toUpperCase())) {
    query.operator = String(operator).toUpperCase();
  }
  const allowedPaymentMethods = new Set(['mobile_money', 'pawapay', 'promo']);
  if (allowedPaymentMethods.has(String(paymentMethod || '').toLowerCase())) {
    query.paymentMethod = String(paymentMethod).toLowerCase();
  }

  if (search && search.trim()) {
    const regex = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    productFilter.title = regex;
    const products = await Product.find(productFilter).select('_id');
    if (!products.length) {
      return res.json([]);
    }
    query.product = { $in: products.map((product) => product._id) };
  }

  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) {
      const start = new Date(startDate);
      if (!Number.isNaN(start.getTime())) {
        query.createdAt.$gte = start;
      }
    }
    if (endDate) {
      const end = new Date(endDate);
      if (!Number.isNaN(end.getTime())) {
        query.createdAt.$lte = end;
      }
    }
    if (Object.keys(query.createdAt).length === 0) {
      delete query.createdAt;
    }
  }

  const sortDirection = sort === 'oldest' ? 1 : -1;
  const payments = await Payment.find(query)
    .sort({ submittedAt: sortDirection, createdAt: sortDirection, _id: sortDirection })
    .populate('user', 'name email')
    .populate('product', 'title price status images slug countryId currency')
    .populate('promoCode', 'code discountType discountValue usageLimit usedCount')
    .populate('validatedBy', 'name email')
    .lean();

  const reconciliationStatus = {
    waiting: 'PENDING',
    verified: 'APPROVED',
    rejected: 'REJECTED'
  }[String(status || '')];
  const reconciliationQuery = {
    transactionReference: { $ne: '' },
    submittedAt: { $ne: null },
    ...(reconciliationStatus ? { status: reconciliationStatus } : {})
  };
  let productsInCountry;
  if (paymentId) {
    reconciliationQuery._id = paymentId;
    const targeted = await ListingFeePayment.findById(paymentId).select('productId').lean();
    productsInCountry = targeted && await Product.exists({ ...productFilter, _id:targeted.productId }) ? [targeted.productId] : [];
  } else {
    productsInCountry = query.product?.$in || (await Product.find(productFilter).select('_id')).map((product) => product._id);
  }
  reconciliationQuery.productId = { $in: productsInCountry };
  if (query.createdAt) {
    reconciliationQuery.submittedAt = { ...query.createdAt, $ne: null };
  }
  if (query.paymentMethod === 'pawapay') reconciliationQuery.paymentMethod = 'pawapay';
  if (query.paymentMethod === 'mobile_money') reconciliationQuery.paymentMethod = { $ne: 'pawapay' };
  if (query.paymentMethod === 'promo') {
    reconciliationQuery._id = { $exists: false };
  }
  const normalizedOperator = String(operator || '').toUpperCase();
  if (normalizedOperator && normalizedOperator !== 'ALL') {
    const methodByOperator = {
      MTN_MONEY: 'MTN',
      AIRTEL_MONEY: 'Airtel',
      ORANGE_MONEY: 'Orange',
      OTHER: 'Other'
    };
    const method = methodByOperator[normalizedOperator] || normalizedOperator;
    reconciliationQuery.paymentMethod = normalizedOperator === 'OTHER' && query.paymentMethod !== 'mobile_money'
      ? { $in: [method, 'pawapay'] } : method;
    if (query.paymentMethod === 'pawapay' && normalizedOperator !== 'OTHER') reconciliationQuery._id = { $exists: false };
  }

  const reconciliationPayments = await ListingFeePayment.find(reconciliationQuery)
    .sort({ submittedAt: sortDirection, createdAt: sortDirection, _id: sortDirection })
    .populate('sellerId', 'name email')
    .populate('productId', 'title price status images slug pendingPrice countryId currency')
    .populate('validatedBy', 'name email');

  const normalizedReconciliations = reconciliationPayments.map((entry) => ({
    _id: entry._id,
    paymentKind: 'LISTING_FEE_RECONCILIATION',
    status: entry.status === 'APPROVED' ? 'verified' : entry.status === 'REJECTED' ? 'rejected' : 'waiting',
    user: entry.sellerId,
    product: entry.productId,
    payerName: entry.payerName,
    transactionNumber: entry.transactionReference,
    amount: entry.amountPaid,
    amountPaid: entry.amountPaid,
    expectedAmount: entry.remainingFee,
    commissionDueAmount: entry.remainingFee,
    commissionBaseAmount: entry.requiredFee,
    commissionReferencePrice: entry.newPrice,
    paymentMethod: entry.paymentMethod === 'pawapay' ? 'pawapay' : 'mobile_money',
    operator: entry.paymentMethod === 'pawapay' ? 'OTHER' : entry.paymentMethod,
    currency: entry.currency || entry.productId?.currency || 'XAF',
    countryId: entry.countryId || entry.productId?.countryId || null,
    oldPrice: entry.oldPrice,
    newPrice: entry.newPrice,
    oldFee: entry.oldFee,
    requiredFee: entry.requiredFee,
    remainingFee: entry.remainingFee,
    submittedAt: entry.submittedAt,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    validatedAt: entry.validatedAt,
    validatedBy: entry.validatedBy
  }));

  const combined = [...payments.map((payment) => ({
    ...payment,
    status: Object.entries(listingPaymentStatuses).find(([, values]) => values.includes(payment.status))?.[0] || payment.status,
    currency: payment.currency || payment.product?.currency || 'XAF'
  })), ...normalizedReconciliations];
  combined.sort((left, right) => {
    const leftDate = new Date(left.submittedAt || left.createdAt || 0).getTime();
    const rightDate = new Date(right.submittedAt || right.createdAt || 0).getTime();
    return (leftDate - rightDate) * sortDirection;
  });
  res.json(combined);
});

export const approveListingFeeReconciliation = async ({ payment, reviewerId, productSnapshot = payment.productId }) => {
  if (payment.status === 'APPROVED') {
    void dispatchAdminEvent('topup-resolved', payment._id, { actorId: reviewerId });
    return { message: 'Complément déjà validé, nouveau prix déjà publié.' };
  }
  if (payment.status !== 'PENDING' || !payment.submittedAt) {
    const error = new Error('Ce complément de frais n’est pas prêt à être validé.');
    error.status = 409;
    throw error;
  }
  const expected = payment.paymentMethod === 'pawapay'
    ? Math.max(10, Math.ceil(Number(payment.remainingFee || 0)))
    : Number(payment.remainingFee || 0);
  if (Math.abs(Number(payment.amountPaid || 0) - expected) > 0.02) {
    const error = new Error('Le montant reçu ne correspond pas au complément requis.');
    error.status = 409;
    throw error;
  }

  const now = new Date();
  const expectedRevision = Number(payment.listingPriceVersion || 0);
  const setFields = {
    price: Number(payment.newPrice),
    approvedPrice: Number(payment.newPrice),
    pendingPrice: null,
    pendingPriceBeforeDiscount: null,
    pendingDiscount: null,
    listingFeePaid: Number(payment.requiredFee),
    listingFeeRequired: Number(payment.requiredFee),
    listingFeeRemaining: 0,
    requiresAdditionalPayment: false,
    listingFeeStatus: Number(payment.requiredFee) > 0 ? 'PAID' : 'NOT_REQUIRED',
    priceChangeApprovedAt: now,
    listingFeeSettled: true
  };
  if (productSnapshot?.pendingPriceBeforeDiscount != null) {
    setFields.priceBeforeDiscount = Number(productSnapshot.pendingPriceBeforeDiscount);
  }
  if (productSnapshot?.pendingDiscount != null) {
    setFields.discount = Number(productSnapshot.pendingDiscount);
  }

  if (productSnapshot?.pendingListingAttributes != null) setFields.attributes = productSnapshot.pendingListingAttributes;
  const productUpdate = { $set: setFields, $unset: { pendingListingAttributes: 1 } };
  if (productSnapshot?.pendingPriceBeforeDiscount == null) productUpdate.$unset.priceBeforeDiscount = 1;
  let product = await Product.findOneAndUpdate(
    {
      _id: payment.productId?._id || payment.productId,
      pendingPrice: Number(payment.newPrice),
      listingFeeStatus: 'UNDER_REVIEW',
      listingFeeRequired: Number(payment.requiredFee),
      listingFeeRemaining: Number(payment.remainingFee),
      requiresAdditionalPayment: true,
      listingPriceVersion: expectedRevision === 0 ? { $in: [null, 0] } : expectedRevision,
      $or: [{ status: { $in:['approved','scheduled'] } }, { status: 'disabled', lastStatusBeforeDisable: { $in:['approved','scheduled'] } }]
    },
    productUpdate,
    { new: true }
  );
  if (!product) {
    product = await Product.findById(payment.productId?._id || payment.productId).select(
      '+pendingPrice +listingPriceVersion +listingFeePaid'
    );
    const alreadyApplied =
      product &&
      !product.requiresAdditionalPayment &&
      product.pendingPrice == null &&
      listingPriceVersion(product) === expectedRevision &&
      Number(product.listingFeePaid || 0) >= Number(payment.requiredFee) &&
      Math.abs(Number(product.approvedPrice ?? product.price) - Number(payment.newPrice)) < 0.01;
    if (!alreadyApplied) {
      const error = new Error('La demande de prix a changé; impossible de valider cet ancien paiement.');
      error.status = 409;
      throw error;
    }
  }

  payment.status = 'APPROVED';
  payment.validatedBy = reviewerId;
  payment.validatedAt = now;
  await payment.save();
  invalidateVerifiedProductCache();
  await invalidateProductCache();
  void dispatchAdminEvent('topup-resolved', payment._id, { actorId: reviewerId });
  return {message: product.status==='scheduled'?'Complément validé. Publication à la date prévue.':'Complément validé, nouveau prix publié.'};
};

const rejectListingFeeReconciliation = async ({ payment, reviewerId }) => {
  if (payment.status === 'REJECTED') {
    void dispatchAdminEvent('topup-resolved', payment._id, { actorId: reviewerId });
    return { message: 'Complément déjà rejeté.' };
  }
  if (payment.status !== 'PENDING' || payment.pawaPayCheckoutId || !payment.submittedAt) {
    const error = new Error('Ce complément ne peut plus être rejeté.');
    error.status = 409;
    throw error;
  }
  const now = new Date();
  const updateResult = await Product.updateOne(
    {
      _id: payment.productId?._id || payment.productId,
      pendingPrice: Number(payment.newPrice), listingFeeStatus: 'UNDER_REVIEW',
      listingFeeRequired: Number(payment.requiredFee), listingFeeRemaining: Number(payment.remainingFee),
      listingPriceVersion: Number(payment.listingPriceVersion || 0) === 0 ? { $in: [null, 0] } : Number(payment.listingPriceVersion)
    },
    {
      $set: {
        listingFeeStatus: 'PAYMENT_REQUIRED',
        requiresAdditionalPayment: true
      }
    }
  );
  if (!updateResult.matchedCount) {
    const error = new Error('La demande de prix a changé; impossible de rejeter cet ancien paiement.');
    error.status = 409;
    throw error;
  }
  payment.status = 'REJECTED';
  payment.validatedBy = reviewerId;
  payment.validatedAt = now;
  await payment.save();
  void dispatchAdminEvent('topup-resolved', payment._id, { actorId: reviewerId });
  return { message: 'Complément rejeté; l’ancien prix reste publié.' };
};

export const verifyPayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id).populate('product');
  if (!payment) {
    const reconciliation = await ListingFeePayment.findById(req.params.id).populate({
      path: 'productId',
      select: '+pendingPrice +pendingPriceBeforeDiscount +pendingDiscount +pendingListingAttributes +listingPriceVersion'
    });
    if (!reconciliation) return res.status(404).json({ message: 'Payment not found' });
    assertWorkQueueRecordCountry(req,reconciliation.productId?.countryId?reconciliation.productId:reconciliation);
    const result = await approveListingFeeReconciliation({
      payment: reconciliation,
      reviewerId: req.user.id
    });
    return res.json(result);
  }

  if (!isListingPayment(payment)) return res.status(409).json({ message: 'Ce paiement n’est pas un paiement de publication.' });
  assertWorkQueueRecordCountry(req,payment.product?.countryId?payment.product:payment);
  const product = await Product.findById(payment.product?._id || payment.product)
    .select('+listingFeePaid +listingFeeRequired +listingPriceVersion +listingFeeCheckoutId');
  if (!product) return res.status(404).json({ message: 'Product not found' });
  assertWorkQueueRecordCountry(req,product.countryId?product:payment);
  const currentReceipt = String(product.payment || '') === String(payment._id);
  const alreadyApplied = currentReceipt && product.listingFeeSettled;
  if (isVerifiedListingPayment(payment)) {
    if (alreadyApplied || currentReceipt) {
      void dispatchAdminEvent('listing-payment-resolved', payment._id, { actorId: req.user.id });
      return res.json({ message: 'Ce paiement est déjà validé.' });
    }
    return res.status(409).json({ message: 'Ce paiement est déjà validé mais n’est plus le justificatif actuel.' });
  }
  if (!isWaitingListingPayment(payment) || payment.paymentMethod === 'pawapay' || payment.verificationMethod === 'WEBHOOK') {
    return res.status(409).json({ message: 'Ce paiement n’est pas en attente de validation manuelle.' });
  }
  if (String(payment.seller || payment.user || '') !== String(product.user || '')) {
    return res.status(409).json({ message: 'Le justificatif ne correspond pas au propriétaire de cette annonce.' });
  }
  if (!alreadyApplied) {
    assertListingPriceSnapshot(product, payment.listingPriceSnapshot, payment.commissionReferencePrice);
    const amount = Number(payment.amountPaid ?? payment.amount ?? 0);
    const expected = Number(payment.expectedAmount ?? payment.commissionDueAmount ?? amount);
    if (!Number.isFinite(amount) || !Number.isFinite(expected) || amount + 0.02 < expected ||
        (Number(payment.commissionDueAmount || 0) > 0 && amount + 0.02 < Number(payment.commissionDueAmount))) {
      throw listingPriceConflict('Le justificatif ne correspond pas au montant de publication réservé.');
    }
    const disabledPending = product.status === 'disabled' && product.lastStatusBeforeDisable === 'pending';
    if ((!currentReceipt && (product.payment || product.listingFeeStatus !== 'UNDER_REVIEW')) ||
        (product.status !== 'pending' && !disabledPending) || product.requiresAdditionalPayment ||
        product.listingFeeCheckoutId || product.listingFeeSettled) throw listingPriceConflict('Ce justificatif ne correspond plus à l’état actuel de l’annonce.');
    const guard = listingProductGuard(product);
    if (disabledPending) product.lastStatusBeforeDisable = approvalPublicationStatus(product);
    else product.status = approvalPublicationStatus(product);
    product.payment = payment._id;
    const creditedListingFee = Number(payment.commissionBaseAmount || payment.commissionDueAmount || payment.amountPaid || payment.amount || 0);
    product.listingFeePaid = Math.max(Number(product.listingFeePaid || 0), creditedListingFee);
    product.listingFeeRequired = creditedListingFee;
    if (payment.commissionReferencePrice > 0) product.listingFeeRate = creditedListingFee / payment.commissionReferencePrice;
    product.listingFeeRemaining = 0;
    product.approvedPrice = Number(product.price || 0);
    product.pendingPrice = null;
    product.pendingPriceBeforeDiscount = null;
    product.pendingDiscount = null;
    product.pendingListingAttributes = undefined;
    product.requiresAdditionalPayment = false;
    product.listingFeeStatus = creditedListingFee > 0 ? 'PAID' : 'NOT_REQUIRED';
    product.listingFeeSettled = true;
    await saveListingWithGuard(product, guard);
  }
  const now = new Date();
  const updatedPayment = await Payment.updateOne({ _id: payment._id, status: payment.status }, { $set: {
    status: 'verified', validatedBy: req.user.id, validatedAt: now, verifiedBy: req.user.id, verifiedAt: now
  } });
  if (!updatedPayment.matchedCount) {
    const currentPayment = await Payment.findById(payment._id);
    if (!isVerifiedListingPayment(currentPayment)) return res.status(409).json({ message: 'Le justificatif a changé pendant la validation.' });
    return res.json({ message: 'Ce paiement est déjà validé.' });
  }
  invalidateVerifiedProductCache();

  res.json({ message: product.status==='scheduled'?'Paiement validé. Publication programmée.':'Payment verified, product approved' });

  const notification = {
    userId: product.user,
    actorId: req.user.id,
    productId: product._id,
    type: 'product_approval',
    ...(product.status==='scheduled'?{deepLink:'/my/annonce/'+(product.slug||product._id),actionLink:'/my/annonce/'+(product.slug||product._id)}:{}),
    metadata: {
      paymentId: payment._id,
      ...(product.status==='scheduled'?{title:'Annonce validée et programmée',message:'Votre paiement est confirmé. L’annonce sera publiée à la date prévue.',publicationState:'scheduled'}: {})
    }
  };

  void dispatchSideEffect(
    'payment-review',
    {
      actorId: req.user.id,
      paymentId: payment._id,
      notification
    },
    async () => {
    // Invalidate product cache so the approved product appears on home page immediately.
      await invalidateProductCache();

      await createNotification(notification);

      await resolveValidationTaskNotifications({
        entityType: 'payment',
        entityId: String(payment._id),
        actionStatus: 'DONE',
        actorId: req.user.id,
        validationType: 'productValidation'
      });
    },
    { label: 'payment_verify_side_effects' }
  );
});

export const rejectPayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id).populate('product');
  if (!payment) {
    const reconciliation = await ListingFeePayment.findById(req.params.id).populate({
      path: 'productId',
      select: '+pendingPrice +pendingPriceBeforeDiscount +pendingDiscount +pendingListingAttributes +listingPriceVersion'
    });
    if (!reconciliation) return res.status(404).json({ message: 'Payment not found' });
    assertWorkQueueRecordCountry(req,reconciliation.productId?.countryId?reconciliation.productId:reconciliation);
    const result = await rejectListingFeeReconciliation({
      payment: reconciliation,
      reviewerId: req.user.id
    });
    return res.json(result);
  }

  if (!isListingPayment(payment)) return res.status(409).json({ message: 'Ce paiement n’est pas un paiement de publication.' });
  assertWorkQueueRecordCountry(req,payment.product?.countryId?payment.product:payment);
  if (isRejectedListingPayment(payment)) {
    void dispatchAdminEvent('listing-payment-resolved', payment._id, { actorId: req.user.id });
    return res.json({ message: 'Ce paiement est déjà rejeté.' });
  }
  if (!isWaitingListingPayment(payment) || payment.paymentMethod === 'pawapay' || payment.verificationMethod === 'WEBHOOK') return res.status(409).json({ message: 'Ce paiement ne peut plus être rejeté.' });
  const product = await Product.findById(payment.product?._id || payment.product).select('+listingPriceVersion +listingFeeCheckoutId +listingFeeRemaining');
  if (!product) return res.status(404).json({ message: 'Product not found' });
  assertWorkQueueRecordCountry(req,product.countryId?product:payment);
  const currentReceipt = String(product.payment || '') === String(payment._id);
  if (!currentReceipt || product.listingFeeSettled || product.listingFeeCheckoutId ||
      String(payment.seller || payment.user || '') !== String(product.user || '')) throw listingPriceConflict('Ce justificatif ne correspond plus à l’état actuel de l’annonce.');
  const disabledPending = product.status === 'disabled' && product.lastStatusBeforeDisable === 'pending';
  const alreadyRejected = product.status === 'rejected' || (product.status === 'disabled' && product.lastStatusBeforeDisable === 'rejected');
  if (!alreadyRejected) {
    if (product.status !== 'pending' && !disabledPending) throw listingPriceConflict('Cette annonce ne peut plus être rejetée avec ce justificatif.');
    const guard = listingProductGuard(product);
    if (disabledPending) product.lastStatusBeforeDisable = 'rejected';
    else product.status = 'rejected';
    product.listingFeeStatus = Number(product.listingFeeRemaining || 0) > 0 ? 'PAYMENT_REQUIRED' : 'NOT_REQUIRED';
    await saveListingWithGuard(product, guard);
  }
  const now = new Date();
  const updated = await Payment.updateOne({ _id: payment._id, status: payment.status }, { $set: {
    status: 'rejected', validatedBy: req.user.id, validatedAt: now, rejectedBy: req.user.id, rejectedAt: now
  } });
  if (!updated.matchedCount) {
    const current = await Payment.findById(payment._id);
    if (!isRejectedListingPayment(current)) return res.status(409).json({ message: 'Le justificatif a changé pendant la validation.' });
    return res.json({ message: 'Ce paiement est déjà rejeté.' });
  }
  invalidateVerifiedProductCache();

  res.json({ message: 'Payment rejected, product rejected' });

  const notification = {
    userId: product.user,
    actorId: req.user.id,
    productId: product._id,
    type: 'product_rejection',
    metadata: {
      paymentId: payment._id
    }
  };

  void dispatchSideEffect(
    'payment-review',
    {
      actorId: req.user.id,
      paymentId: payment._id,
      notification
    },
    async () => {
    // Invalidate product cache so the rejected product is removed from home page immediately.
      await invalidateProductCache();

      await createNotification(notification);

      await resolveValidationTaskNotifications({
        entityType: 'payment',
        entityId: String(payment._id),
        actionStatus: 'DONE',
        actorId: req.user.id,
        validationType: 'productValidation'
      });
    },
    { label: 'payment_reject_side_effects' }
  );
});
