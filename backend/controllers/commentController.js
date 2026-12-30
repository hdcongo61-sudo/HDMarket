import asyncHandler from 'express-async-handler';
import mongoose from 'mongoose';
import Comment from '../models/commentModel.js';
import Order from '../models/orderModel.js';
import { qualifyingReviewPurchaseFilter, reviewCompletionDateExpression } from '../utils/reviewPurchaseEligibility.js';
import Product from '../models/productModel.js';
import User from '../models/userModel.js';
import { createNotification } from '../utils/notificationService.js';
import { buildIdentifierQuery } from '../utils/idResolver.js';
import { ensureDocumentSlug } from '../utils/slugUtils.js';
import { getRestrictionMessage, isRestricted } from '../utils/restrictionCheck.js';
import { invalidateProductCache } from '../utils/cache.js';
import { recordRealtimeMonitoringEvent } from '../services/realtimeMonitoringService.js';
import { hasVerifiedPurchase, markOrdersReviewedByProduct } from '../services/orderReviewReminderService.js';

const formatComment = (comment, verifiedPurchase = false) => {
  const plain = comment.toObject ? comment.toObject() : comment;
  return {
    _id: plain._id,
    message: plain.message,
    verifiedPurchase: Boolean(verifiedPurchase) && !plain.parent,
    product: plain.product,
    user: plain.user
      ? {
          _id: plain.user._id,
          name: plain.user.name,
          profileImage: String(plain.user.profileImage || plain.user.shopLogo || '').trim()
        }
      : null,
    parent: plain.parent
      ? {
          _id: plain.parent._id,
          message: plain.parent.message,
          user: plain.parent.user
            ? {
                _id: plain.parent.user._id,
                name: plain.parent.user.name,
                profileImage: String(
                  plain.parent.user.profileImage || plain.parent.user.shopLogo || ''
                ).trim()
              }
            : null
        }
      : null,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt
  };
};

const buildProductCommentsDeepLink = ({ product, commentId = '' }) => {
  const productSlug = String(product?.slug || '').trim();
  const productId = String(product?._id || '').trim();
  const base = productSlug || productId ? `/product/${encodeURIComponent(productSlug || productId)}` : '/products';
  const params = new URLSearchParams({ tab: 'reviews', open: 'comments' });
  if (commentId) params.set('commentId', String(commentId));
  return `${base}?${params.toString()}#comments`;
};

const loadProductForComments = async (
  identifier,
  fallbackId = null,
  // slug + title MUST be selected: ensureDocumentSlug below regenerates (and
  // persists) the slug when it can't see one on the document.
  projection = '_id status slug title'
) => {
  const query = buildIdentifierQuery(identifier);
  let product = await Product.findOne(query).select(projection);
  if (!product && fallbackId && mongoose.Types.ObjectId.isValid(fallbackId)) {
    product = await Product.findById(fallbackId).select(projection);
  }
  if (!product) return null;
  await ensureDocumentSlug({ document: product, sourceValue: product.title });
  return product;
};

export const getCommentsForProduct = asyncHandler(async (req, res) => {
  const product = await loadProductForComments(req.params.id, null, '_id status slug title');
  if (!product || product.status !== 'approved') {
    return res.status(404).json({ message: 'Produit introuvable ou non publié.' });
  }

  const comments = await Comment.find({ product: product._id })
    .populate('user', 'name profileImage shopLogo')
    .populate({
      path: 'parent',
      select: 'message user',
      populate: { path: 'user', select: 'name profileImage shopLogo' }
    })
    .sort('createdAt');

  // A badge is proved against current, qualifying orders for this same
  // product and reviewer, not a client field or a later unrelated purchase.
  const reviewerIds = comments.filter(comment => !comment.parent && comment.user?._id)
    .map(comment => comment.user._id);
  const evidence = reviewerIds.length ? await Order.aggregate([
    { $match: { customer: { $in: reviewerIds }, 'items.product': product._id, ...qualifyingReviewPurchaseFilter() } },
    { $group: { _id: '$customer', firstPurchase: { $min: reviewCompletionDateExpression } } }
  ]) : [];
  const dates = new Map(evidence.map(row => [String(row._id), row.firstPurchase]));
  res.json(comments.map(comment => {
    const purchase = dates.get(String(comment.user?._id));
    return formatComment(comment, Boolean(purchase && new Date(purchase) <= new Date(comment.createdAt)));
  }));
});

export const addComment = asyncHandler(async (req, res) => {
  const product = await loadProductForComments(
    req.params.id,
    req.body.productId,
    '_id status user title slug'
  );
  if (!product || product.status !== 'approved') {
    return res.status(404).json({ message: 'Produit introuvable ou non publié.' });
  }

  const commenter = await User.findById(req.user.id).select('restrictions role accountType');
  if (!commenter) {
    return res.status(404).json({ message: 'Utilisateur introuvable.' });
  }
  if (isRestricted(commenter, 'canComment')) {
    return res.status(403).json({
      message: getRestrictionMessage('canComment'),
      restrictionType: 'canComment'
    });
  }

  const { message, parentId, parentReadIds } = req.body;

  let parent = null;
  if (parentId) {
    parent = await Comment.findById(parentId).select('product user message');
    if (!parent) {
      return res.status(404).json({ message: 'Commentaire parent introuvable.' });
    }
    if (parent.product.toString() !== product._id.toString()) {
      return res.status(400).json({ message: 'Le commentaire parent ne correspond pas au produit.' });
    }
  } else {
    // Verified-purchase gate applies only to top-level reviews — a reply
    // (parentId set) is a thread response (e.g. the seller answering a
    // review) and must stay open regardless of purchase history.
    if (!(await hasVerifiedPurchase(req.user.id, product._id))) {
      return res.status(403).json({
        message: 'Vous devez avoir reçu ce produit pour pouvoir laisser un avis.',
        code: 'PURCHASE_NOT_VERIFIED'
      });
    }
  }

  const comment = await Comment.create({
    product: product._id,
    user: req.user.id,
    message,
    parent: parent ? parent._id : null
  });
  await Product.updateOne({ _id: product._id }, { $inc: { commentCount: 1 } });

  await comment.populate('user', 'name profileImage shopLogo');
  await comment.populate({
    path: 'parent',
    select: 'message user',
    populate: { path: 'user', select: 'name profileImage shopLogo' }
  });

  const notifications = [];
  if (String(product.user) !== req.user.id) {
    const targetLink = buildProductCommentsDeepLink({ product, commentId: comment._id });
    notifications.push(
      createNotification({
        userId: product.user,
        actorId: req.user.id,
        productId: product._id,
        type: 'product_comment',
        deepLink: targetLink,
        actionLink: targetLink,
        entityType: 'product',
        entityId: String(product._id),
        metadata: {
          commentId: comment._id,
          message,
          productTitle: product.title || '',
          productSlug: product.slug || '',
          deepLink: targetLink
        }
      })
    );
  }

  if (
    parent &&
    parent.user &&
    String(parent.user) !== req.user.id &&
    String(parent.user) !== String(product.user)
  ) {
    const targetLink = buildProductCommentsDeepLink({ product, commentId: comment._id });
    notifications.push(
      createNotification({
        userId: parent.user,
        actorId: req.user.id,
        productId: product._id,
        type: 'reply',
        deepLink: targetLink,
        actionLink: targetLink,
        entityType: 'product',
        entityId: String(product._id),
        metadata: {
          commentId: comment._id,
          parentId: parent._id,
          parentMessage: parent.message || '',
          message,
          productTitle: product.title || '',
          productSlug: product.slug || '',
          deepLink: targetLink
        }
      })
    );
  }

  if (notifications.length) {
    await Promise.all(notifications);
  }

  void recordRealtimeMonitoringEvent({
    eventType: 'comment',
    path: `/products/${String(product?._id || req.params.id || '')}`,
    entityType: 'product',
    entityId: String(product?._id || ''),
    role: commenter?.role || req.user?.role || 'user',
    accountType: commenter?.accountType || 'unknown',
    visitorId: String(req.user?.id || '')
  }).catch(() => {});

  // Invalidate product cache (comments are served under /products/public)
  invalidateProductCache();
  await markOrdersReviewedByProduct({
    userId: req.user.id,
    productId: product._id,
    reviewedAt: new Date()
  }).catch(() => null);

  // Emit real-time socket event for instant comment notifications
  try {
    const { emitOrderStatusUpdated } = await import('../sockets/chatSocket.js');
    emitOrderStatusUpdated({
      orderId: null,
      status: 'comment_added',
      customerId: product.user,
      sellerIds: [product.user],
      updatedBy: req.user.id,
      updatedAt: new Date().toISOString(),
      metadata: {
        type: parent ? 'reply' : 'product_comment',
        productId: String(product._id),
        commentId: String(comment._id),
        slug: product.slug || ''
      }
    });
  } catch {} // non-blocking

  res.status(201).json(formatComment(comment, !parent));
});

// ─── Delete Own Comment ──────────────────────────────────

export const deleteMyComment = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id || req.user?._id;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'ID de commentaire invalide.' });
  }

  const comment = await Comment.findById(id);
  if (!comment) {
    return res.status(404).json({ message: 'Commentaire introuvable.' });
  }

  // Only the comment author can delete it
  if (String(comment.user) !== String(userId)) {
    return res.status(403).json({ message: 'Vous ne pouvez supprimer que vos propres commentaires.' });
  }

  // Delete the comment and all its replies
  const result = await Comment.deleteMany({
    $or: [
      { _id: id },
      { parent: id }
    ]
  });
  if (result.deletedCount) {
    const nextCount = await Comment.countDocuments({ product: comment.product });
    await Product.updateOne({ _id: comment.product }, { $set: { commentCount: nextCount } });
  }

  // Invalidate product cache
  invalidateProductCache();

  res.json({
    success: true,
    message: result.deletedCount > 1
      ? 'Commentaire et réponses supprimés avec succès.'
      : 'Commentaire supprimé avec succès.',
    deletedCount: result.deletedCount
  });
});

export const deleteCommentAdmin = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const comment = mongoose.Types.ObjectId.isValid(id)
    ? await Comment.findById(id).select('product').lean()
    : null;
  // Delete the comment and all its replies (cascade delete)
  const result = await Comment.deleteMany({
    $or: [
      { _id: id },
      { parent: id }
    ]
  });

  if (!result.deletedCount) {
    return res.json({ success: true, message: 'Commentaire déjà supprimé.' });
  }
  if (comment?.product) {
    const nextCount = await Comment.countDocuments({ product: comment.product });
    await Product.updateOne({ _id: comment.product }, { $set: { commentCount: nextCount } });
  }

  // Invalidate product cache (comments are served under /products/public)
  invalidateProductCache();

  res.json({ success: true, message: 'Commentaire supprimé avec succès.' });
});
