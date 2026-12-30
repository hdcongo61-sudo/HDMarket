import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { WEEK_DAY_ORDER } from '../utils/shopHours.js';
import { generateUniqueSlug } from '../utils/slugUtils.js';

const SHOP_NAME_SPACES_REGEX = /\s+/g;
const escapeRegex = (value = '') => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    // Existing phone-only accounts may have no email. Never store ''
    // — always null when absent (see pre-validate hook below) so the
    // partial unique index only enforces uniqueness among real addresses.
    email: { type: String, default: null, lowercase: true },
    emailVerified: { type: Boolean, default: false },
    password: { type: String, required: true },
    phone: { type: String, required: true, unique: true },
    authProviders: {
      google: {
        uid: { type: String, trim: true, default: '', sparse: true },
        linkedAt: { type: Date, default: null }
      },
      apple: {
        uid: { type: String, trim: true, default: '', sparse: true },
        linkedAt: { type: Date, default: null }
      }
    },
    phoneVerified: { type: Boolean, default: false },
    // Buyer credibility (Trust & Safety 2.0 foundation) — derived from order
    // history and disputes by buyerCredibilityService; 80 = neutral baseline.
    credibilityScore: { type: Number, min: 0, max: 100, default: 80 },
    credibilityUpdatedAt: { type: Date, default: null },
    credibilitySignals: {
      deliveredOrders: { type: Number, default: 0 },
      cancelledOrders: { type: Number, default: 0 },
      disputesLost: { type: Number, default: 0 }
    },
    payoutAccount: {
      provider: {
        type: String,
        enum: ['', 'MTN_MOMO_COG', 'AIRTEL_COG'],
        default: ''
      },
      phoneNumber: { type: String, trim: true, default: '' },
      verifiedAt: { type: Date, default: null }
    },
    role: {
      type: String,
      enum: ['user', 'admin', 'manager', 'founder', 'delivery_agent'],
      default: 'user'
    },
    // Beta access is a membership, not an account role: a buyer, shop, or
    // delivery agent keeps their normal permissions while being eligible for betas.
    betaTester: { type: Boolean, default: false, index: true },
    betaTesterApplication: {
      status: {
        type: String,
        enum: ['none', 'pending', 'approved', 'rejected'],
        default: 'none',
        index: true
      },
      requestedAt: { type: Date, default: null },
      reviewedAt: { type: Date, default: null },
      reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      reviewNote: { type: String, trim: true, default: '' }
    },
    permissions: { type: [String], default: [], index: true },
    // 'role' → effective permissions = role defaults + permissions (legacy
    // additive). 'custom' → permissions is the exact effective set, managed
    // by the founder from the admin permissions page.
    permissionMode: { type: String, enum: ['role', 'custom'], default: 'role' },
    isActive: { type: Boolean, default: true, index: true },
    deactivatedAt: { type: Date, default: null },
    deactivationSource: {
      type: String,
      enum: ['', 'self', 'admin'],
      default: ''
    },
    deactivationReason: { type: String, trim: true, default: '' },
    reactivationRequest: {
      status: {
        type: String,
        enum: ['none', 'pending', 'approved', 'rejected'],
        default: 'none',
        index: true
      },
      message: { type: String, trim: true, default: '' },
      requestedAt: { type: Date, default: null },
      reviewedAt: { type: Date, default: null },
      reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      reviewNote: { type: String, trim: true, default: '' }
    },
    isLocked: { type: Boolean, default: false, index: true },
    lockReason: { type: String, default: '', trim: true },
    lockedAt: { type: Date, default: null },
    // Distinct from isLocked (a permanent, admin-only lock): a temporary,
    // self-expiring brute-force cooldown set automatically by login() after
    // too many wrong-password attempts. Never touched by an admin.
    failedLoginAttempts: { type: Number, default: 0 },
    loginLockedUntil: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    lastModifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    passwordResetToken: { type: String, default: null, index: true },
    passwordResetExpires: { type: Date, default: null, index: true },
    sessionsInvalidatedAt: { type: Date, default: null, index: true },
    canReadFeedback: { type: Boolean, default: false },
    canVerifyPayments: { type: Boolean, default: false },
    canManageBoosts: { type: Boolean, default: false },
    canManageComplaints: { type: Boolean, default: false },
    canManageProducts: { type: Boolean, default: false },
    canManageDelivery: { type: Boolean, default: false },
    canManageChatTemplates: { type: Boolean, default: false },
    canManageHelpCenter: { type: Boolean, default: false },
    accountType: { type: String, enum: ['person', 'shop'], default: 'person' },
    accountTypeChangedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    accountTypeChangedAt: { type: Date, default: null },
    country: { type: String, default: 'République du Congo' },
    countryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Country', default: null, index: true },
    selectedCountryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Country', default: null, index: true },
    adminCountryIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Country' }], default: [] },
    cityId: { type: mongoose.Schema.Types.ObjectId, ref: 'City', default: null, index: true },
    communeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Commune', default: null, index: true },
    city: { type: String, default: 'Brazzaville', trim: true },
    commune: { type: String, default: '', trim: true },
    gender: { type: String, enum: ['homme', 'femme', ''], default: '' },
    preferredLanguage: { type: String, default: 'fr', trim: true },
    preferredCurrency: { type: String, default: 'XAF', trim: true, uppercase: true },
    preferredCity: { type: String, default: '', trim: true },
    profileImage: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    legalAcceptance: {
      accepted: { type: Boolean, default: false },
      termsVersion: { type: String, trim: true, default: '' },
      privacyVersion: { type: String, trim: true, default: '' },
      jurisdiction: { type: String, trim: true, default: '' },
      acceptedAt: { type: Date, default: null },
      source: { type: String, trim: true, default: '' }
    },
    /** Geolocation for simple user (person) - delivery address position [longitude, latitude] */
    location: {
      type: {
        type: String,
        enum: ['Point']
      },
      coordinates: {
        type: [Number],
        default: undefined,
        validate: {
          validator: (value) =>
            value === undefined ||
            value === null ||
            (Array.isArray(value) && value.length === 2 && value.every((item) => Number.isFinite(item))),
          message: 'Les coordonnées doivent contenir [longitude, latitude].'
        }
      }
    },
    locationUpdatedAt: { type: Date, default: null },
    locationAccuracy: { type: Number, default: null },
    shopName: { type: String },
    shopAddress: { type: String },
    shopLogo: { type: String },
    shopBanner: { type: String },
    shopBannerMobile: { type: String },
    shopIntroVideo: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductVideo', default: null },
    shopColor: {
      type: String,
      default: '#FF6A00',
      trim: true,
      uppercase: true,
      match: [/^#[0-9A-F]{6}$/, 'La couleur de la boutique doit être au format hexadécimal.']
    },
    shopVerified: { type: Boolean, default: false },
    shopVerificationSnapshot: {
      verified: { type: Boolean, default: false },
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      verifiedAt: { type: Date, default: null }
    },
    shopDescription: { type: String, trim: true, default: '' },
    shopLocationAddress: { type: String, trim: true, default: '' },
    shopLocation: {
      type: {
        type: String,
        enum: ['Point']
      },
      coordinates: {
        type: [Number],
        default: undefined,
        validate: {
          validator: (value) =>
            value === undefined ||
            value === null ||
            (Array.isArray(value) && value.length === 2 && value.every((item) => Number.isFinite(item))),
          message: 'Les coordonnées doivent contenir [longitude, latitude].'
        }
      }
    },
    shopLocationVerified: { type: Boolean, default: false },
    shopLocationAccuracy: { type: Number, default: null },
    shopLocationUpdatedAt: { type: Date, default: null },
    shopLocationTrustScore: { type: Number, default: 0, min: 0, max: 100 },
    shopLocationNeedsReview: { type: Boolean, default: false },
    shopLocationReviewStatus: {
      type: String,
      enum: ['approved', 'pending_review', 'rejected'],
      default: 'approved'
    },
    shopLocationReviewFlags: { type: [String], default: [] },
    shopLocationHistory: {
      type: [
        {
          coordinates: {
            type: [Number],
            default: []
          },
          accuracy: { type: Number, default: null },
          updatedAt: { type: Date, default: Date.now },
          source: { type: String, trim: true, default: 'manual' },
          trustScore: { type: Number, default: null, min: 0, max: 100 }
        }
      ],
      default: []
    },
    shopHours: {
      type: [
        {
          day: { type: String, enum: WEEK_DAY_ORDER },
          open: { type: String, default: '' },
          close: { type: String, default: '' },
          closed: { type: Boolean, default: true }
        }
      ],
      default: []
    },
    shopVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    shopVerifiedAt: { type: Date, default: null },
    freeDeliveryEnabled: { type: Boolean, default: false, index: true },
    freeDeliveryNote: { type: String, trim: true, default: '' },
    shopBoosted: { type: Boolean, default: false },
    shopBoostScore: { type: Number, default: 0 },
    shopBoostedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    shopBoostedAt: { type: Date, default: null },
    shopBoostedByName: { type: String, default: null },
    shopBoostStartDate: { type: Date, default: null },
    shopBoostEndDate: { type: Date, default: null },
    followersCount: { type: Number, default: 0, min: 0 },
    followingShops: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    favorites: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],

    // === Proposal 3: Seller Level & Reputation ===
    sellerLevel: {
      type: String,
      enum: ['debutant', 'confirme', 'avance', 'or', 'diamant'],
      default: 'debutant',
      index: true
    },
    sellerLevelUpdatedAt: { type: Date, default: null },
    // Computed stats (updated by sweep)
    totalCompletedOrders: { type: Number, default: 0, min: 0 },
    avgRating: { type: Number, default: 0, min: 0, max: 5 },
    avgDescriptionRating: { type: Number, default: 0, min: 0, max: 5 },
    avgCommunicationRating: { type: Number, default: 0, min: 0, max: 5 },
    avgDeliveryRating: { type: Number, default: 0, min: 0, max: 5 },
    disputeRate: { type: Number, default: 0, min: 0, max: 100 },
    totalReviews: { type: Number, default: 0, min: 0 },

    notificationPreferences: {
      product_comment: { type: Boolean, default: true },
      reply: { type: Boolean, default: true },
      favorite: { type: Boolean, default: true },
      favorite_product_updated: { type: Boolean, default: true },
      rating: { type: Boolean, default: true },
      product_approval: { type: Boolean, default: true },
      product_rejection: { type: Boolean, default: true },
      product_boosted: { type: Boolean, default: true },
      product_approved: { type: Boolean, default: true },
      product_rejected: { type: Boolean, default: true },
      boost_expired: { type: Boolean, default: true },
      promo_expired: { type: Boolean, default: true },
      promotional: { type: Boolean, default: true },
      onboarding: { type: Boolean, default: true },
      shop_review: { type: Boolean, default: true },
      shop_follow: { type: Boolean, default: true },
      payment_pending: { type: Boolean, default: true },
      payment_validated: { type: Boolean, default: true },
      payment_proof_submitted: { type: Boolean, default: true },
      order_created: { type: Boolean, default: true },
      order_received: { type: Boolean, default: true },
      order_placed: { type: Boolean, default: true },
      order_accepted: { type: Boolean, default: true },
      order_rejected: { type: Boolean, default: true },
      order_full_payment_waived: { type: Boolean, default: true },
      order_full_payment_received: { type: Boolean, default: true },
      order_full_payment_ready: { type: Boolean, default: true },
      order_reminder: { type: Boolean, default: true },
      order_delivering: { type: Boolean, default: true },
      order_delivered: { type: Boolean, default: true },
      order_delivery_fee_updated: { type: Boolean, default: true },
      delivery_request_created: { type: Boolean, default: true },
      delivery_request_accepted: { type: Boolean, default: true },
      delivery_request_rejected: { type: Boolean, default: true },
      delivery_request_assigned: { type: Boolean, default: true },
      delivery_request_in_progress: { type: Boolean, default: true },
      delivery_request_delivered: { type: Boolean, default: true },
      delivery_distance_warning: { type: Boolean, default: true },
      delivery_assigned: { type: Boolean, default: true },
      delivery_in_progress: { type: Boolean, default: true },
      delivery_completed: { type: Boolean, default: true },
      order_cancelled: { type: Boolean, default: true },
      installment_due_reminder: { type: Boolean, default: true },
      installment_overdue_warning: { type: Boolean, default: true },
      installment_payment_submitted: { type: Boolean, default: true },
      installment_payment_validated: { type: Boolean, default: true },
      installment_sale_confirmation_required: { type: Boolean, default: true },
      installment_sale_confirmed: { type: Boolean, default: true },
      installment_completed: { type: Boolean, default: true },
      installment_product_suspended: { type: Boolean, default: true },
      review_reminder: { type: Boolean, default: true },
      order_address_updated: { type: Boolean, default: true },
      order_message: { type: Boolean, default: true },
      feedback_read: { type: Boolean, default: true },
      dispute_created: { type: Boolean, default: true },
      dispute_seller_responded: { type: Boolean, default: true },
      dispute_deadline_near: { type: Boolean, default: true },
      dispute_under_review: { type: Boolean, default: true },
      dispute_resolved: { type: Boolean, default: true },
      complaint_created: { type: Boolean, default: true },
      improvement_feedback_created: { type: Boolean, default: true },
      admin_broadcast: { type: Boolean, default: true },
      account_restriction: { type: Boolean, default: true },
      account_restriction_lifted: { type: Boolean, default: true },
      validation_required: { type: Boolean, default: true },
      shop_conversion_approved: { type: Boolean, default: true },
      shop_conversion_rejected: { type: Boolean, default: true },
      price_drop: { type: Boolean, default: true },
      back_in_stock: { type: Boolean, default: true },
      abandoned_cart: { type: Boolean, default: true },
      seller_new_product: { type: Boolean, default: true },
      weekly_digest: { type: Boolean, default: true }
    },
    notificationsReadAt: { type: Date },
    isBlocked: { type: Boolean, default: false },
    blockedAt: { type: Date },
    blockedReason: { type: String },
    restrictions: {
      canLogin: {
        restricted: { type: Boolean, default: false },
        startDate: { type: Date, default: null },
        endDate: { type: Date, default: null },
        reason: { type: String, default: '' },
        restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        restrictedAt: { type: Date, default: null }
      },
      canPublish: {
        restricted: { type: Boolean, default: false },
        startDate: { type: Date, default: null },
        endDate: { type: Date, default: null },
        reason: { type: String, default: '' },
        restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        restrictedAt: { type: Date, default: null }
      },
      canComment: {
        restricted: { type: Boolean, default: false },
        startDate: { type: Date, default: null },
        endDate: { type: Date, default: null },
        reason: { type: String, default: '' },
        restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        restrictedAt: { type: Date, default: null }
      },
      canOrder: {
        restricted: { type: Boolean, default: false },
        startDate: { type: Date, default: null },
        endDate: { type: Date, default: null },
        reason: { type: String, default: '' },
        restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        restrictedAt: { type: Date, default: null }
      },
      canMessage: {
        restricted: { type: Boolean, default: false },
        startDate: { type: Date, default: null },
        endDate: { type: Date, default: null },
        reason: { type: String, default: '' },
        restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        restrictedAt: { type: Date, default: null }
      },
      canAddFavorites: {
        restricted: { type: Boolean, default: false },
        startDate: { type: Date, default: null },
        endDate: { type: Date, default: null },
        reason: { type: String, default: '' },
        restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        restrictedAt: { type: Date, default: null }
      },
      canUploadImages: {
        restricted: { type: Boolean, default: false },
        startDate: { type: Date, default: null },
        endDate: { type: Date, default: null },
        reason: { type: String, default: '' },
        restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        restrictedAt: { type: Date, default: null }
      },
      canBeViewed: {
        restricted: { type: Boolean, default: false },
        startDate: { type: Date, default: null },
        endDate: { type: Date, default: null },
        reason: { type: String, default: '' },
        restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        restrictedAt: { type: Date, default: null }
      }
    },
    reputationScore: { type: Number, default: 50, min: 0, max: 100 },
    disputeStats: {
      openedAsClient: { type: Number, default: 0, min: 0 },
      wonAsClient: { type: Number, default: 0, min: 0 },
      openedAgainstSeller: { type: Number, default: 0, min: 0 },
      lostAsSeller: { type: Number, default: 0, min: 0 },
      resolvedForSeller: { type: Number, default: 0, min: 0 }
    }
  },
  { timestamps: true }
);

userSchema.add({
  shopSlugAliases: { type: [String], default: [], index: true, select: false },
  slug: { type: String, unique: true, index: true, lowercase: true, trim: true },
  referralCode: { type: String, unique: true, sparse: true, uppercase: true, trim: true },
  referredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  referralRewardGranted: { type: Boolean, default: false }
});
userSchema.index({ role: 1, isActive: 1, createdAt: -1 });
userSchema.index({ countryId: 1, role: 1, isActive: 1 });
userSchema.index({ selectedCountryId: 1, isActive: 1 });
userSchema.index({ accountType: 1, shopVerified: 1, createdAt: -1 });
userSchema.index({ canVerifyPayments: 1, isActive: 1 });
userSchema.index({ canManageDelivery: 1, isActive: 1 });
userSchema.index({ shopLocation: '2dsphere' }, { sparse: true });
// Partial index: only documents with a real email string are subject to the
// uniqueness constraint, so any number of accounts can share `email: null`
// (a plain sparse/unique index would still collide on repeated nulls).
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } }
);

userSchema.pre('validate', async function () {
  if (!this.isNew) {
    if (this.isModified('email')) this.emailVerified = false;
    if (this.isModified('phone')) this.phoneVerified = false;
    if (this.isModified('emailVerified') || this.isModified('phoneVerified')) this.credibilityUpdatedAt = null;
  }
  if (typeof this.email === 'string') {
    const trimmed = this.email.trim().toLowerCase();
    // Never persist '' — an unset email is null, matching every other
    // "no email" check in this codebase (`!user.email`).
    this.email = trimmed || null;
  }
  if (typeof this.phone === 'string') {
    this.phone = this.phone.trim();
  }
  if (typeof this.shopName === 'string') {
    this.shopName = this.shopName.replace(SHOP_NAME_SPACES_REGEX, ' ').trim();
  }

  const needsSlug =
    !this.slug ||
    this.isModified('shopName') ||
    this.isModified('name') ||
    !this.shopName && this.isModified('name');
  if (!needsSlug) return;
  const base = this.shopName || this.name || String(this._id);
  // eslint-disable-next-line no-await-in-loop
  this.slug = await generateUniqueSlug(this.constructor, base, this._id, 'slug');
});

userSchema.pre('validate', async function () {
  if (this.accountType !== 'shop') return;
  if (!this.shopName) return;
  if (!this.isNew && !this.isModified('shopName') && !this.isModified('accountType')) return;

  const matcher = new RegExp(`^${escapeRegex(this.shopName)}$`, 'i');
  const conflict = await this.constructor.findOne({
    _id: { $ne: this._id },
    accountType: 'shop',
    shopName: { $regex: matcher }
  })
    .select('_id')
    .lean();
  if (conflict) {
    throw new Error('Ce nom de boutique est déjà utilisé.');
  }
});

userSchema.pre('validate', async function () {
  if (this.referralCode) return;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I to avoid ambiguity
  let candidate = '';
  let attempts = 0;
  do {
    candidate = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    // eslint-disable-next-line no-await-in-loop
    const conflict = await this.constructor.findOne({ referralCode: candidate }).select('_id').lean();
    if (!conflict) break;
    attempts += 1;
  } while (attempts < 10);
  this.referralCode = candidate;
});

userSchema.pre('save', async function () {
  if (this.isModified('role') && this.role === 'founder') {
    const existingFounder = await this.constructor.countDocuments({
      role: 'founder',
      _id: { $ne: this._id }
    });
    if (existingFounder > 0) {
      throw new Error('Un seul compte fondateur est autorisé.');
    }
  }
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.matchPassword = async function (entered) {
  return bcrypt.compare(entered, this.password);
};

export default mongoose.model('User', userSchema);
