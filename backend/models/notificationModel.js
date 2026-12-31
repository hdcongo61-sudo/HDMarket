import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    countryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Country', default: null, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    audience: {
      type: String,
      enum: ['USER', 'ADMIN', 'FOUNDER', 'ROLE_GROUP'],
      default: 'USER',
      index: true
    },
    targetRole: {
      type: [String],
      default: []
    },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: false },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: false },
    type: {
      type: String,
    enum: [
      'product_comment',
      'reply',
      'favorite',
      'favorite_product_updated',
      'product_video_like',
      'product_video_save',
      'rating',
      'product_approval',
      'product_rejection',
      'product_certified',
      'product_boosted',
      'shop_boosted',
      'shop_verified',
      'promotional',
      'shop_review',
      'shop_follow',
      'payment_pending',
      'payment_proof_submitted',
      'payment_validated',
      'order_placed',
      'order_created',
      'order_accepted',
      'order_rejected',
      'order_delivering',
      'order_received',
      'order_full_payment_waived',
      'order_full_payment_received',
      'order_full_payment_ready',
      'order_reminder',
      'order_delivered',
      'order_completed',
      'installment_due_reminder',
      'installment_overdue_warning',
      'installment_payment_submitted',
      'installment_payment_validated',
      'installment_sale_confirmation_required',
      'installment_sale_confirmed',
      'installment_completed',
      'installment_product_suspended',
      'review_reminder',
      'order_address_updated',
      'order_delivery_fee_updated',
      'order_cancellation_window_skipped',
      'order_message',
      'order_cancelled',
      'delivery_distance_warning',
      'delivery_assigned',
      'delivery_in_progress',
      'delivery_completed',
      'delivery_request_created',
      'delivery_request_accepted',
      'delivery_request_rejected',
      'delivery_request_assigned',
      'delivery_request_in_progress',
      'delivery_request_delivered',
      'complaint_resolved',
      'complaint_created',
      'dispute_created',
      'dispute_seller_responded',
      'dispute_deadline_near',
      'dispute_under_review',
      'dispute_resolved',
      'feedback_read',
      'improvement_feedback_created',
      'product_approved',
      'product_rejected',
      'product_video_approved',
      'product_video_rejected',
      'boost_expired',
      'promo_expired',
      'admin_broadcast',
      'sponsored_notification',
      'account_restriction',
      'account_restriction_lifted',
      'shop_conversion_request',
      'shop_conversion_approved',
      'shop_conversion_rejected',
      'assistant_product_action_request',
      'validation_required',
      'price_drop',
      'back_in_stock',
      'abandoned_cart',
      'seller_new_product',
      'weekly_digest',
      'sponsorship_request',
      'sponsorship_accepted',
      'sponsorship_declined',
      'sponsorship_expired',
      'product_question_asked',
      'product_question_answered',
      'points_earned',
      'referral_joined',
      'referral_reward_earned',
      'group_buy_joined',
      'group_buy_filled',
      'group_buy_expired',
      'parcel_request_assigned',
      'parcel_pickup_started',
      'parcel_request_delivered',
      'parcel_request_cancelled',
      'quotation_request_received',
      'quotation_countered',
      'quotation_accepted',
      'quotation_rejected',
      'quotation_expired',
      'quotation_order_created',
      'admin_campaign',
      'onboarding',
      'welcome_email',
      'staff_event',
      'seller_payout_update'
    ],
      required: true
    },
    validationType: {
      type: String,
      enum: [
        '',
        'boostApproval',
        'productValidation',
        'shopVerification',
        'deliveryOps',
        'disputes',
        'refunds',
        'shopConversion',
        'sponsoredAds',
        'other'
      ],
      default: '',
      index: true
    },
    actionRequired: {
      type: Boolean,
      default: false,
      index: true
    },
    actionType: {
      type: String,
      enum: ['APPROVE', 'REJECT', 'REVIEW', 'ASSIGN', 'VERIFY', 'RESPOND', 'NONE'],
      default: 'NONE'
    },
    actionStatus: {
      type: String,
      enum: ['PENDING', 'DONE', 'EXPIRED'],
      default: 'DONE',
      index: true
    },
    channels: {
      type: [String],
      default: ['IN_APP', 'PUSH']
    },
    actionDueAt: {
      type: Date,
      default: null
    },
    deepLink: {
      type: String,
      default: ''
    },
    actionLink: {
      type: String,
      default: ''
    },
    entityType: {
      type: String,
      enum: ['', 'conversation', 'complaint', 'shopping_order', 'shopping_dispute', 'order', 'product', 'shop', 'boost', 'deliveryRequest', 'dispute', 'user', 'payment', 'refund', 'shopConversionRequest', 'globalNotification', 'quotation', 'notificationCampaign', 'onboardingEnrollment', 'seller_payout', 'seller_settlement', 'product_video', 'video_report', 'parcel_request'],
      default: '',
      index: true
    },
    entityId: {
      type: String,
      default: '',
      index: true
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    display: {
      title: { type: String, trim: true, default: '' },
      message: { type: String, trim: true, default: '' },
      actionLabel: { type: String, trim: true, default: '' }
    },
    snapshot: {
      actorName: { type: String, trim: true, default: '' },
      actorAvatar: { type: String, trim: true, default: '' },
      productTitle: { type: String, trim: true, default: '' },
      productSlug: { type: String, trim: true, default: '' },
      shopName: { type: String, trim: true, default: '' },
      shopSlug: { type: String, trim: true, default: '' },
      orderCode: { type: String, trim: true, default: '' },
      orderProductTitle: { type: String, trim: true, default: '' }
    },
    priority: {
      type: String,
      enum: ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'],
      default: 'NORMAL',
      index: true
    },
    groupingKey: {
      type: String,
      default: '',
      index: true
    },
    dedupeKey: {
      type: String,
      default: '',
      index: true
    },
    groupCount: {
      type: Number,
      default: 1,
      min: 1
    },
    delivery: {
      id: { type: String, default: '' },
      lockId: { type: String, default: '' },
      lockUntil: { type: Date, default: null },
      queueJobId: { type: String, default: '' },
      queueAttempts: { type: Number, default: 0 },
      lastAttemptAt: { type: Date, default: null },
      deliveredAt: { type: Date, default: null },
      socketDelivered: { type: Boolean, default: false },
      emailDelivered: { type: Boolean, default: false },
      emailAttemptedAt: { type: Date, default: null },
      emailError: { type: String, default: '' },
      pushDelivered: { type: Boolean, default: false },
      pushFallbackWebOnline: { type: Boolean, default: false },
      pushFallbackReason: { type: String, default: '' },
      pushError: { type: String, default: '' },
      inAppDelivered: { type: Boolean, default: false },
      suppressedByPreference: { type: Boolean, default: false },
      suppressedAt: { type: Date, default: null },
      status: {
        type: String,
        enum: ['pending', 'queued', 'delivered', 'failed', 'suppressed'],
        default: 'pending'
      }
    },
    readAt: { type: Date, default: null },
    receivedAt: { type: Date, default: Date.now, index: true },
    pinnedAt: { type: Date, default: null, index: true },
    snoozedUntil: { type: Date, default: null, index: true },
    deletedAt: { type: Date, default: null, index: true },
    clickedAt: { type: Date, default: null },
    clickCount: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, default: null }
  },
  {
    timestamps: true
  }
);

notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, receivedAt: -1, createdAt: -1 });
notificationSchema.index({ user: 1, deletedAt: 1, pinnedAt: -1, receivedAt: -1, createdAt: -1, _id: -1 });
notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ user: 1, type: 1, groupingKey: 1, createdAt: -1 });
notificationSchema.index({ priority: 1, createdAt: -1 });
notificationSchema.index({ audience: 1, actionStatus: 1, createdAt: -1 });
notificationSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
notificationSchema.index({ validationType: 1, actionStatus: 1, createdAt: -1 });
notificationSchema.index(
  { user: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string', $gt: '' } }
  }
);

export default mongoose.model('Notification', notificationSchema);
