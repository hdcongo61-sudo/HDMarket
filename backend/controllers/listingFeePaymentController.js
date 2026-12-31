import { dispatchAdminEvent } from '../services/adminEventNotificationService.js';
import asyncHandler from 'express-async-handler';
import ListingFeePayment from '../models/listingFeePaymentModel.js';
import Product from '../models/productModel.js';
import {
  isTransactionCodeAlreadyUsed,
  normalizeTransactionCode,
  TRANSACTION_CODE_REUSED_MESSAGE
} from '../utils/transactionCodeService.js';
import { roundMoney } from '../utils/listingFeeUtils.js';
import { listingPriceVersion } from '../utils/listingPriceIntegrity.js';

const ensurePendingPayment = async (product) => {
  let payment = await ListingFeePayment.findOne({
    productId: product._id,
    status: 'PENDING'
  }).sort({ createdAt: -1 });

  if (payment) return payment;

  payment = await ListingFeePayment.create({
    productId: product._id,
    sellerId: product.user,
    oldPrice: Number(product.approvedPrice ?? product.price ?? 0),
    newPrice: Number(product.pendingPrice ?? product.price ?? 0),
    oldFee: Number(product.listingFeePaid || 0),
    requiredFee: Number(product.listingFeeRequired || 0),
    remainingFee: Number(product.listingFeeRemaining || 0),
    listingPriceVersion: listingPriceVersion(product)
  });
  return payment;
};

export const getProductListingFeePayment = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.productId).select('user');
  if (!product) return res.status(404).json({ message: 'Produit introuvable.' });
  const canModerate = ['admin', 'founder', 'manager'].includes(String(req.user.role || ''));
  if (String(product.user) !== String(req.user.id) && !canModerate) {
    return res.status(403).json({ message: 'Forbidden' });
  }

  const payment = await ListingFeePayment.findOne({ productId: product._id })
    .sort({ createdAt: -1 })
    .populate('validatedBy', 'name email');
  return res.json(payment || null);
});

export const submitListingFeePayment = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.productId).select(
    '+pendingPrice +listingFeePaid +listingFeeRequired +listingFeeRemaining +listingPriceVersion'
  );
  if (!product) return res.status(404).json({ message: 'Produit introuvable.' });
  if (String(product.user) !== String(req.user.id)) {
    return res.status(403).json({ message: 'Forbidden' });
  }
  if (!product.requiresAdditionalPayment || !['PAYMENT_REQUIRED', 'UNDER_REVIEW'].includes(product.listingFeeStatus) ||
      !(['approved','scheduled'].includes(product.status) || (product.status === 'disabled' && ['approved','scheduled'].includes(product.lastStatusBeforeDisable)))) {
    return res.status(409).json({ message: 'Aucun complément de frais n’est requis pour ce produit.' });
  }

  const payerName = String(req.body?.payerName || '').trim();
  const paymentMethod = String(req.body?.paymentMethod || '').trim();
  const transactionReference = normalizeTransactionCode(req.body?.transactionReference);
  const amountPaid = roundMoney(req.body?.amountPaid);
  const remainingFee = roundMoney(product.listingFeeRemaining);

  if (payerName.length < 2 || !paymentMethod) {
    return res.status(400).json({ message: 'Le nom du payeur et le moyen de paiement sont requis.' });
  }
  if (!/^\d{10}$/.test(transactionReference)) {
    return res.status(400).json({ message: 'Le numéro de transaction doit contenir exactement 10 chiffres.' });
  }
  if (Math.abs(amountPaid - remainingFee) > 0.02) {
    return res.status(400).json({
      message: `Le montant payé doit correspondre au complément requis (${remainingFee}).`
    });
  }
  let payment = await ensurePendingPayment(product);
  const version = listingPriceVersion(product);
  const revisionFilter = version === 0 ? { $in: [null, 0] } : version;
  if (payment.pawaPayCheckoutId || Number(payment.listingPriceVersion || 0) !== version ||
      Number(payment.newPrice) !== Number(product.pendingPrice) ||
      Number(payment.remainingFee) !== remainingFee || Number(payment.requiredFee) !== Number(product.listingFeeRequired)) {
    return res.status(409).json({ message: 'Le complément a changé ou un paiement est déjà en cours. Actualisez cette annonce.' });
  }
  if (payment.submittedAt) {
    if (payment.transactionReference !== transactionReference) {
      return res.status(409).json({ message: 'Ce complément de frais attend déjà une validation.' });
    }
    void dispatchAdminEvent('topup-submitted', payment._id);
    return res.status(200).json({
      ...payment.toObject(),
      alreadySubmitted: true,
      message: 'Ce complément de frais attend déjà une validation.'
    });
  }
  if (product.listingFeeStatus === 'UNDER_REVIEW') return res.status(409).json({ message: 'Ce complément de frais attend déjà une validation.' });
  if (await isTransactionCodeAlreadyUsed(transactionReference)) {
    return res.status(409).json({ message: TRANSACTION_CODE_REUSED_MESSAGE });
  }

  const reserved = await Product.updateOne({
    _id: product._id, listingFeeStatus: 'PAYMENT_REQUIRED', requiresAdditionalPayment: true,
    pendingPrice: product.pendingPrice, listingPriceVersion: revisionFilter, listingFeeRemaining: remainingFee
  }, { $set: { listingFeeStatus: 'UNDER_REVIEW' } });
  if (!reserved.matchedCount) return res.status(409).json({ message: 'Le complément a changé. Actualisez cette annonce.' });
  const release = () => Product.updateOne({
    _id: product._id, listingFeeStatus: 'UNDER_REVIEW', pendingPrice: product.pendingPrice, listingPriceVersion: revisionFilter
  }, { $set: { listingFeeStatus: 'PAYMENT_REQUIRED' } });
  try {
    payment = await ListingFeePayment.findOneAndUpdate({
      _id: payment._id, status: 'PENDING', submittedAt: null, pawaPayCheckoutId: { $in: [null, ''] },
      newPrice: product.pendingPrice, listingPriceVersion: revisionFilter, remainingFee
    }, { $set: { payerName, paymentMethod, transactionReference, amountPaid, submittedAt: new Date() } }, { new: true });
    if (!payment) {
      const currentPayment = await ListingFeePayment.findOne({ productId: product._id, status: 'PENDING' });
      if (!currentPayment?.pawaPayCheckoutId && !currentPayment?.submittedAt) await release();
      return res.status(409).json({ message: 'Ce complément de frais est déjà en cours de vérification.' });
    }
  } catch (error) {
    await release().catch(() => {});
    if (Number(error?.code) === 11000) return res.status(409).json({ message: TRANSACTION_CODE_REUSED_MESSAGE });
    throw error;
  }

  void dispatchAdminEvent('topup-submitted', payment._id);
  return res.status(201).json(payment);
});
