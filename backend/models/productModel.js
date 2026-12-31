import mongoose from 'mongoose';
import crypto from 'crypto';
import { generateUniqueSlug } from '../utils/slugUtils.js';
import { generateSocialCode } from '../services/socialCommerce/socialCodeService.js';

const productAttributeSchema = new mongoose.Schema(
  {
    key: { type: String, trim: true, default: '' },
    name: { type: String, trim: true, required: true },
    type: { type: String, enum: ['select', 'text', 'number'], default: 'select' },
    options: { type: [String], default: [] },
    required: { type: Boolean, default: false },
    defaultValue: { type: String, trim: true, default: '' },
    // Optional unit price per option (lowercased option label → price), so a
    // size/variant can carry its own price. Plain object: labels may contain
    // characters a mongoose Map would reject.
    optionDiscounts: { type: mongoose.Schema.Types.Mixed, default: undefined },
    optionPrices: { type: mongoose.Schema.Types.Mixed, default: undefined },
    // Optional image link per option (lowercased option label → index into
    // product.images), so a color/variant shows its own photo.
    optionImages: { type: mongoose.Schema.Types.Mixed, default: undefined },
    // Optional availability per option (lowercased option label → true).
    // Only unavailable options are persisted; absent keys remain available.
    optionOutOfStock: { type: mongoose.Schema.Types.Mixed, default: undefined }
  },
  { _id: false }
);

const physicalWeightSchema = new mongoose.Schema(
  {
    value: { type: Number, min: 0, default: null },
    unit: { type: String, enum: ['kg', 'g'], default: 'kg' }
  },
  { _id: false }
);

const physicalDimensionsSchema = new mongoose.Schema(
  {
    length: { type: Number, min: 0, default: null },
    width: { type: Number, min: 0, default: null },
    height: { type: Number, min: 0, default: null },
    unit: { type: String, enum: ['cm'], default: 'cm' }
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    confirmationNumber: {
      type: String,
      index: true,
      unique: true,
      sparse: true
    },
    title: { type: String, required: true },
    creationRequestId: { type: String, trim: true, default: '' },
    description: { type: String, required: true },
    brand: { type: String, trim: true, maxlength: 100, default: '', index: true },
    price: { type: Number, required: true, min: 0 },
    discount: { type: Number, min: 0, max: 100, default: 0 },
    // Seller declares a product or offer available exclusively through HDMarket.
    // This is merchandising metadata only; it never applies a discount.
    onlineExclusive: { type: Boolean, default: false },
    priceBeforeDiscount: { type: Number, min: 0 },
    images: [{ type: String }],
    imageRatios: { type: [Number], default: undefined },
    imageDescriptions: {
      type: [{ type: String, trim: true, maxlength: 500 }],
      default: []
    },
    imageStudioMetadata: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    video: { type: String },
    socialVideoUrl: { type: String, trim: true, default: '' },
    pdf: { type: String },
    category: { type: String, required: true },
    tags: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tag', index: true }],
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
    subcategoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null, index: true },
    legacyCategoryName: { type: String, default: '' },
    legacySubcategoryName: { type: String, default: '' },
    // Perishable goods (Food / Denrée périssable categories) only — set once
    // at creation and never editable afterward (see updateProduct), so the
    // expiry window a buyer sees can't be quietly changed later.
    perishableStartDate: { type: Date, default: null },
    perishableEndDate: { type: Date, default: null },
    condition: { type: String, enum: ['new', 'used'], default: 'new' },
    lastStatusBeforeDisable: {
      type: String,
      enum: [null, 'pending', 'approved', 'scheduled', 'rejected'],
      default: null
    },
    status: { type: String, enum: ['pending', 'approved', 'scheduled', 'rejected', 'disabled'], default: 'pending' },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment' },
    // Listing fee settled without a Payment row (waived by promo / zero commission).
    // Grants public visibility alongside verified LISTING_FEE payments.
    listingFeeSettled: { type: Boolean, default: false, index: true },
    listingFeeRate: { type: Number, min: 0, max: 1, default: 0.03, select: false },
    listingFeePaid: { type: Number, min: 0, default: 0, select: false },
    listingFeeRequired: { type: Number, min: 0, default: 0, select: false },
    listingFeeRemaining: { type: Number, min: 0, default: 0, select: false },
    listingPriceVersion: { type: Number, min: 0, default: 0, select: false },
    listingFeeCheckoutId: { type: String, default: '', select: false },
    listingFeeCheckoutPhase: { type: String, enum: ['', 'PREPARING', 'INITIATING'], default: '', select: false },
    listingFeeCheckoutReservedAt: { type: Date, default: null, select: false },
    approvedPrice: { type: Number, min: 0, default: null },
    pendingListingAttributes: { type: [productAttributeSchema], default: undefined, select: false },
    pendingPrice: { type: Number, min: 0, default: null, select: false },
    // Internal companions preserve the promotion representation while the
    // public price remains unchanged during fee review.
    pendingPriceBeforeDiscount: { type: Number, min: 0, default: null, select: false },
    pendingDiscount: { type: Number, min: 0, max: 100, default: null, select: false },
    priceChangeRequestedAt: { type: Date, default: null },
    priceChangeApprovedAt: { type: Date, default: null },
    requiresAdditionalPayment: { type: Boolean, default: false, index: true },
    listingFeeStatus: {
      type: String,
      enum: ['NOT_REQUIRED', 'PAID', 'PAYMENT_REQUIRED', 'UNDER_REVIEW'],
      default: 'NOT_REQUIRED',
      index: true
    },
    country: { type: String, default: 'République du Congo' },
    countryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Country', default: null, index: true },
    currency: { type: String, default: 'XAF', trim: true, uppercase: true, index: true },
    city: { type: String, default: 'Brazzaville', trim: true },
    validationDate: { type: Date, default: null, index: true },
    scheduledPublishAt: { type: Date, default: null },
    scheduledPublishedAt: { type: Date, default: null },
    whatsappClicks: { type: Number, default: 0, min: 0 },
    viewsCount: { type: Number, default: 0, min: 0, index: true },
    uniqueViewsCount: { type: Number, default: 0, min: 0 },
    lastViewedAt: { type: Date, default: null, index: true },
    commentCount: { type: Number, default: 0, min: 0, index: true },
    ratingAverage: { type: Number, default: 0, min: 0, max: 5, index: true },
    ratingCount: { type: Number, default: 0, min: 0, index: true },
    favoritesCount: { type: Number, default: 0, min: 0 },
    salesCount: { type: Number, default: 0, min: 0 },
    disabledByAdmin: { type: Boolean, default: false },
    disabledBySuspension: { type: Boolean, default: false },
    disabledByAccountDeactivation: { type: Boolean, default: false },
    shopFeatured: { type: Boolean, default: false },
    boosted: { type: Boolean, default: false, alias: 'isBoosted' },
    boostScore: { type: Number, default: 0 },
    boostedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    boostedAt: { type: Date, default: null },
    boostedByName: { type: String, default: null },
    boostStartDate: { type: Date, default: null },
    boostEndDate: { type: Date, default: null, alias: 'boostExpirationDate' },
    certified: { type: Boolean, default: false },
    certifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    certifiedAt: { type: Date, default: null },
    installmentEnabled: { type: Boolean, default: false, index: true },
    installmentMinAmount: { type: Number, default: 0, min: 0 },
    installmentDuration: { type: Number, default: null, min: 1 },
    installmentStartDate: { type: Date, default: null, index: true },
    installmentEndDate: { type: Date, default: null, index: true },
    installmentLatePenaltyRate: { type: Number, default: 0, min: 0, max: 100 },
    installmentMaxMissedPayments: { type: Number, default: 3, min: 1, max: 12 },
    installmentRequireGuarantor: { type: Boolean, default: false },
    installmentSuspendedAt: { type: Date, default: null },
    wholesaleEnabled: { type: Boolean, default: false, index: true },
    quotationEnabled: { type: Boolean, default: true, index: true },
    wholesaleTiers: {
      type: [
        new mongoose.Schema(
          {
            minQty: { type: Number, min: 1, required: true },
            unitPrice: { type: Number, min: 0, required: true },
            currency: { type: String, trim: true, uppercase: true, default: 'XAF' },
            label: { type: String, default: '' }
          },
          { _id: false }
        )
      ],
      default: []
    },
    warrantyEnabled: { type: Boolean, default: false, index: true },
    warrantyPeriodValue: { type: Number, default: null, min: 1, max: 120 },
    warrantyPeriodUnit: { type: String, enum: ['days', 'months', 'years'], default: 'months' },
    deliveryAvailable: { type: Boolean, default: true, index: true },
    pickupAvailable: { type: Boolean, default: true, index: true },
    deliveryFee: { type: Number, default: 0, min: 0 },
    deliveryFeeEnabled: { type: Boolean, default: true },
    attributes: { type: [productAttributeSchema], default: [] },
    physical: {
      weight: { type: physicalWeightSchema, default: null },
      dimensions: { type: physicalDimensionsSchema, default: null }
    }
  },
  { timestamps: true }
);

// Indexes for search & sorting
productSchema.index({ title: 'text', description: 'text' });
productSchema.index({ tags: 1, status: 1, createdAt: -1 });
productSchema.index({ status: 1, category: 1, price: 1, createdAt: -1 });
productSchema.index({ status: 1, categoryId: 1, subcategoryId: 1, createdAt: -1 });
productSchema.index({ salesCount: -1, status: 1 });
productSchema.index({ status: 1, ratingAverage: -1, ratingCount: -1, createdAt: -1 });
productSchema.index({ status: 1, viewsCount: -1, createdAt: -1 });
productSchema.index({ installmentEnabled: 1, installmentStartDate: 1, installmentEndDate: 1, status: 1 });
productSchema.index({ status: 1, wholesaleEnabled: 1, createdAt: -1 });
productSchema.index({ countryId: 1, status: 1, onlineExclusive: 1, createdAt: -1 }, { partialFilterExpression: { onlineExclusive: true } });
productSchema.index({ status: 1, city: 1, boosted: -1, validationDate: -1, createdAt: -1 });
productSchema.index({ countryId: 1, status: 1, createdAt: -1 });
productSchema.index({ countryId: 1, status: 1, city: 1, boosted: -1, createdAt: -1 });
productSchema.index({ countryId: 1, status: 1, categoryId: 1, price: 1, createdAt: -1 });
productSchema.index({ status: 1, deliveryAvailable: 1, pickupAvailable: 1, createdAt: -1 });
productSchema.index({ user: 1, createdAt: -1 });
productSchema.index({status:1,scheduledPublishAt:1}, {partialFilterExpression:{status:'scheduled'}});
productSchema.index({ user: 1, _id: 1 });
productSchema.index(
  { user: 1, creationRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: { creationRequestId: { $type: 'string', $gt: '' } }
  }
);

productSchema.add({
  slug: { type: String, unique: true, index: true, lowercase: true, trim: true },
  // Social Commerce Hub: short human-shareable code (e.g. "HD-8F42K") used to
  // resolve a product from a WhatsApp/Instagram/Messenger message or a /s/
  // smart link. Generated once, immutable after creation — see the
  // pre('validate') hook below and services/socialCommerce/socialCodeService.js.
  socialCode: { type: String, unique: true, index: true, uppercase: true, trim: true, sparse: true }
});

const buildConfirmationCandidate = () => {
  const candidate = crypto.randomInt(100000, 1000000);
  return candidate.toString().padStart(6, '0');
};

const assignConfirmationNumber = async (doc) => {
  if (!doc) return;
  if (doc.confirmationNumber) return;
  const Model = doc.constructor;
  const maxAttempts = 10;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = buildConfirmationCandidate();
    const existing = await Model.findOne({ confirmationNumber: candidate }).lean();
    if (!existing) {
      doc.confirmationNumber = candidate;
      return;
    }
  }
  throw new Error('Impossible de générer un numéro de confirmation unique pour ce produit.');
};

// Same "don't regenerate on a projection that excluded the field" guard as
// the slug above, plus: never regenerate once a code exists (immutable —
// only backend/scripts/backfillProductSocialCodes.js or an explicit admin
// regenerate endpoint may change it after creation).
const assignSocialCode = async (doc) => {
  if (!doc) return;
  const codeKnown = doc.isNew || typeof doc.isSelected !== 'function' || doc.isSelected('socialCode');
  if (!codeKnown || doc.socialCode) return;
  const Model = doc.constructor;
  const maxAttempts = 10;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = generateSocialCode();
    const existing = await Model.findOne({ socialCode: candidate }).select('_id').lean();
    if (!existing) {
      doc.socialCode = candidate;
      return;
    }
  }
  throw new Error('Impossible de générer un code social unique pour ce produit.');
};

productSchema.pre('validate', async function () {
  // Never regenerate the slug on documents loaded with a projection that
  // excludes it — "unselected" is not "missing", and regenerating here would
  // overwrite the real slug on save.
  const slugKnown = this.isNew || typeof this.isSelected !== 'function' || this.isSelected('slug');
  if ((slugKnown && !this.slug) || this.isModified('title')) {
    const source = this.title || String(this._id);
    this.slug = await generateUniqueSlug(this.constructor, source, this._id, 'slug');
  }
  if (!this.confirmationNumber) {
    await assignConfirmationNumber(this);
  }
  await assignSocialCode(this);
});

productSchema.pre('save', function () {
  if (this.isModified('status') && this.status === 'approved') {
    this.validationDate = new Date();
  }
  if (!this.validationDate && this.status === 'approved') {
    this.validationDate = new Date();
  }
});

export default mongoose.model('Product', productSchema);
