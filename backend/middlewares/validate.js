import Joi from 'joi';
import { parseProductImageOrder } from '../utils/productImageOrder.js';
import { LEGAL_VERSION } from '../config/legalPolicy.js';
import { MARKETING_SOURCES, MARKETING_MEDIA, MARKETING_EVIDENCE, MARKETING_CAMPAIGN_PATTERN } from '../utils/marketingAttribution.js';

// French labels for the field names end users can actually recognize.
// Anything missing here falls back to the raw key name rather than crashing —
// good enough since the message still reads as a sentence either way.
const FIELD_LABELS = {
  name: 'nom', firstName: 'prénom', lastName: 'nom de famille', email: 'email',
  password: 'mot de passe', phone: 'téléphone', address: 'adresse', city: 'ville',
  commune: 'commune', country: 'pays', cityId: 'ville', communeId: 'commune',
  countryId: 'pays', gender: 'genre', accountType: 'type de compte', role: 'rôle',
  acceptedLegalTerms: "conditions d'utilisation", legalVersion: 'version des conditions',
  referralCode: 'code de parrainage', verificationCode: 'code de vérification',
  idToken: "jeton d'authentification", identifier: 'identifiant'
};

const humanizeFieldLabel = (path) => {
  const key = Array.isArray(path) ? path[path.length - 1] : path;
  return FIELD_LABELS[key] || String(key || 'champ');
};

// Joi's built-in templates always render as `"{{#label}}" must be ...` —
// a custom, French `.messages()` override defined on a schema never starts
// that way, so this is a safe signal that a message is still raw/untranslated
// Joi grammar rather than text someone already wrote for end users.
const isRawJoiMessage = (message) => /^"[^"]+"\s/.test(String(message || ''));

const humanizeJoiDetail = (detail) => {
  if (!isRawJoiMessage(detail.message)) return detail.message;
  const label = humanizeFieldLabel(detail.path);
  const limit = detail.context?.limit;
  switch (detail.type) {
    case 'any.required':
    case 'string.empty':
      return `Le champ « ${label} » est requis.`;
    case 'string.email':
      return "L'adresse email saisie n'est pas valide.";
    case 'string.min':
      return `Le champ « ${label} » doit contenir au moins ${limit} caractères.`;
    case 'string.max':
      return `Le champ « ${label} » ne doit pas dépasser ${limit} caractères.`;
    case 'number.min':
      return `La valeur de « ${label} » doit être au moins ${limit}.`;
    case 'number.max':
      return `La valeur de « ${label} » ne doit pas dépasser ${limit}.`;
    case 'any.only':
      return `La valeur choisie pour « ${label} » n'est pas valide.`;
    case 'string.pattern.base':
    case 'string.hex':
    case 'string.length':
      return `Le format du champ « ${label} » est invalide.`;
    case 'date.base':
    case 'date.format':
      return `La date fournie pour « ${label} » est invalide.`;
    case 'array.min':
      return `Veuillez fournir au moins ${limit} élément(s) pour « ${label} ».`;
    case 'boolean.base':
      return `Le champ « ${label} » doit valoir vrai ou faux.`;
    default:
      return `Le champ « ${label} » est invalide.`;
  }
};

export const validate =
  (schema, property = 'body') =>
  (req, res, next) => {
    const { error, value } = schema.validate(req[property], {
      abortEarly: false,
      stripUnknown: true,
    });
    if (error) {
      const details = error.details.map((d) => humanizeJoiDetail(d));
      return res.status(400).json({
        message: details[0] || 'Une erreur de validation est survenue.',
        details,
      });
    }
    req[property] = value;
    next();
  };

const stagedPhotoKeysPayload=Joi.string().max(800).custom((raw,helpers)=>{
  try{const keys=JSON.parse(raw);if(!Array.isArray(keys)||keys.length>20||!keys.every(key=>typeof key==='string'&&/^[a-f0-9]{32}$/.test(key))||new Set(keys).size!==keys.length)return helpers.error('any.invalid');return raw;}catch{return helpers.error('any.invalid');}
}).messages({'any.invalid':'Références photos invalides.'});
const identifierPattern = Joi.string().pattern(/^[^/]+$/, 'identifiant produit');
const productAttributeSchema = Joi.object({
  key: Joi.string().max(60).allow('', null),
  name: Joi.string().min(1).max(60).required(),
  type: Joi.string().valid('select', 'text', 'number').required(),
  options: Joi.array().items(Joi.string().max(80)).optional(),
  required: Joi.boolean().optional(),
  defaultValue: Joi.alternatives().try(Joi.string().max(120), Joi.number()).allow('', null),
  optionDiscounts: Joi.object()
    .pattern(Joi.string().max(80), Joi.number().min(0).max(99.99).precision(2))
    .optional().allow(null),
  optionPrices: Joi.object()
    .pattern(Joi.string().max(80), Joi.number().positive().max(1_000_000_000))
    .optional()
    .allow(null),
  optionImages: Joi.object()
    .pattern(Joi.string().max(80), Joi.number().integer().min(0).max(29))
    .optional()
    .allow(null)
});
const physicalSchema = Joi.object({
  weight: Joi.object({
    value: Joi.number().positive().allow(null),
    unit: Joi.string().valid('kg', 'g').allow('', null)
  }).optional(),
  dimensions: Joi.object({
    length: Joi.number().positive().allow(null),
    width: Joi.number().positive().allow(null),
    height: Joi.number().positive().allow(null),
    unit: Joi.string().valid('cm').allow('', null)
  }).optional()
});
const imageStudioArrayPayload = Joi.string()
  .max(1_000_000)
  .custom((value, helpers) => {
    try {
      const parsed = JSON.parse(value || '[]');
      return Array.isArray(parsed) ? value : helpers.error('any.invalid');
    } catch {
      return helpers.error('any.invalid');
    }
  }, 'Image Studio JSON array validation')
  .messages({ 'any.invalid': 'Les métadonnées Image Studio doivent être un tableau JSON valide.' });
const imageDescriptionItem = Joi.string().trim().max(500).allow('', null);
const imageDescriptionsPayload = Joi.alternatives()
  .try(
    Joi.array().items(imageDescriptionItem).max(20),
    Joi.string()
      .max(11_000)
      .custom((value, helpers) => {
        try {
          const parsed = JSON.parse(value || '[]');
          const { error } = Joi.array().items(imageDescriptionItem).max(20).validate(parsed);
          return error ? helpers.error('any.invalid') : value;
        } catch {
          return helpers.error('any.invalid');
        }
      }, 'Image descriptions JSON array validation')
  )
  .messages({ 'any.invalid': 'Les descriptions des photos doivent être un tableau JSON valide.' });
const transactionCodeSchema = Joi.string()
  .pattern(/^\d{10}$/)
  .messages({ 'string.pattern.base': 'Le code de transaction doit contenir exactement 10 chiffres.' });

// Acquisition is optional. Provider IDs are re-validated server-side; campaign
// tags are bounded browser-reported hints, not authenticated marketing data.
export const checkoutAcquisitionSchema = Joi.object({
  socialClickId: Joi.string().hex().length(24).allow('', null),
  socialInteractionId: Joi.string().hex().length(24).allow('', null),
  socialCampaignId: Joi.string().hex().length(24).allow('', null),
  marketing: Joi.object({
    source: Joi.string().valid(...MARKETING_SOURCES).required(),
    medium: Joi.string().valid(...MARKETING_MEDIA).required(),
    evidence: Joi.string().valid(...MARKETING_EVIDENCE).required(),
    campaign: Joi.string().max(64).pattern(MARKETING_CAMPAIGN_PATTERN).allow('')
  })
}).allow(null);

// Keys shared by every orderCheckout alternative (single-payment, per-seller, sponsored).
const checkoutBaseKeys = {
  deliveryMode: Joi.string().valid('PICKUP', 'DELIVERY').default('PICKUP'),
  paymentMode: Joi.string().valid('STANDARD', 'FULL_PAYMENT').default('STANDARD'),
  checkoutPromotionApplied: Joi.boolean().default(false),
  shippingAddress: Joi.object({
    cityId: Joi.string().hex().length(24).allow('', null),
    communeId: Joi.string().hex().length(24).allow('', null),
    addressLine: Joi.string().max(250).allow('', null),
    phone: Joi.string().trim().min(5).max(30).allow('', null)
  }).allow(null),
  // Social Commerce Hub — client-asserted ids only; the server re-validates
  // each one against real SocialClick/SocialInteraction/SocialCampaign
  // records before ever persisting it (see attributionService.js). Never
  // trust these values on their own.
  acquisition: checkoutAcquisitionSchema
};

const selectedAttributeSchema = Joi.object({
  name: Joi.string().min(1).max(60).required(),
  value: Joi.alternatives().try(Joi.string().max(120), Joi.number()).required()
});

const authCountry = {
  countryId: Joi.string().hex().length(24).allow('', null),
  countryCode: Joi.string().trim().uppercase().length(2)
};

export const schemas = {
  register: Joi.object({
    name: Joi.string().min(2).max(60).required(),
    email: Joi.string().trim().lowercase().email().max(254).required(),
    ...authCountry,
    password: Joi.string().min(8).max(72, 'utf8').pattern(/[A-Z]/).pattern(/[0-9]/).required().messages({
      'string.pattern.base': 'Ajoutez une majuscule et un chiffre au mot de passe.',
      'string.max': 'Le mot de passe ne doit pas dépasser 72 octets.'
    }),
    phone: Joi.string().min(5).max(30).required(),
    registrationProof: Joi.string().hex().length(64).required(),
    role: Joi.string().valid('user'),
    accountType: Joi.string().valid('person').default('person'),
    address: Joi.string().min(4).max(200).allow('', null).optional(),
    city: Joi.string().trim().min(2).max(80).allow('', null).optional(),
    commune: Joi.string().trim().min(2).max(80).allow('', null),
    cityId: Joi.string().hex().length(24).allow('', null),
    communeId: Joi.string().hex().length(24).allow('', null),
    gender: Joi.string().valid('homme', 'femme', '').allow(null).optional(),
    // Informational only — the controller derives the real country from
    // countryId/countryCode via resolveCountryContext(), never from this
    // field. A strict .valid('République du Congo') here used to reject
    // every real registration, since the frontend actually sends the
    // country's short `name` (e.g. "Congo"), not its `officialName`.
    country: Joi.string().trim().max(120).allow('', null).optional(),
    acceptedLegalTerms: Joi.boolean().valid(true).required(),
    legalVersion: Joi.string().valid(LEGAL_VERSION).required(),
    referralCode: Joi.string().trim().max(20).allow('', null)
  }),
  registerSendCode: Joi.object({
    email: Joi.string().trim().lowercase().email().max(254).required()
  }),
  registerVerifyCode: Joi.object({
    email: Joi.string().trim().lowercase().email().max(254).required(),
    verificationCode: Joi.string().pattern(/^\d{6}$/).required()
  }),
  registerPhoneSendCode: Joi.object({
    ...authCountry,
    phone: Joi.string().min(5).max(30).required()
  }),
  registerPhoneVerifyCode: Joi.object({
    ...authCountry,
    phone: Joi.string().min(5).max(30).required(),
    verificationCode: Joi.string().min(3).max(10).required()
  }),
  login: Joi.object({
    ...authCountry,
    email: Joi.string().trim().email(),
    phone: Joi.string().trim().min(5).max(30),
    identifier: Joi.string().trim().min(3).max(120),
    rememberMe: Joi.boolean().default(false),
    password: Joi.string().min(6).required(),
  }).or('email', 'phone', 'identifier'),
  googleProviderLogin: Joi.object({
    idToken: Joi.string().min(100).required()
  }),
  googleProviderRegister: Joi.object({
    ...authCountry,
    idToken: Joi.string().min(100).required(),
    name: Joi.string().min(2).max(60).required(),
    phone: Joi.string().min(5).max(30).required(),
    address: Joi.string().min(4).max(200).allow('', null).optional(),
    city: Joi.string().trim().min(2).max(80).allow('', null).optional(),
    commune: Joi.string().trim().min(2).max(80).allow('', null),
    cityId: Joi.string().hex().length(24).allow('', null),
    communeId: Joi.string().hex().length(24).allow('', null),
    gender: Joi.string().valid('homme', 'femme', '').allow(null).optional(),
    acceptedLegalTerms: Joi.boolean().valid(true).required(),
    legalVersion: Joi.string().valid(LEGAL_VERSION).required(),
    referralCode: Joi.string().trim().max(20).allow('', null)
  }),
  appleProviderLogin: Joi.object({
    idToken: Joi.string().min(100).required()
  }),
  appleProviderRegister: Joi.object({
    ...authCountry,
    idToken: Joi.string().min(100).required(),
    name: Joi.string().min(2).max(60).required(),
    phone: Joi.string().min(5).max(30).required(),
    address: Joi.string().min(4).max(200).allow('', null).optional(),
    city: Joi.string().trim().min(2).max(80).allow('', null).optional(),
    commune: Joi.string().trim().min(2).max(80).allow('', null),
    cityId: Joi.string().hex().length(24).allow('', null),
    communeId: Joi.string().hex().length(24).allow('', null),
    gender: Joi.string().valid('homme', 'femme', '').allow(null).optional(),
    acceptedLegalTerms: Joi.boolean().valid(true).required(),
    legalVersion: Joi.string().valid(LEGAL_VERSION).required(),
    referralCode: Joi.string().trim().max(20).allow('', null)
  }),
  passwordForgot: Joi.object({
    email: Joi.string().email(),
    phone: Joi.string().min(5).max(30)
  }).or('email', 'phone'),
  passwordReset: Joi.object({
    email: Joi.string().email(),
    phone: Joi.string().min(5).max(30),
    verificationCode: Joi.string().min(3).max(10).required(),
    newPassword: Joi.string().min(6).max(100).required()
  }).or('email', 'phone'),
  passwordForgotLink: Joi.object({
    email: Joi.string().email().required()
  }),
  passwordForgotPhone: Joi.object({
    ...authCountry,
    phone: Joi.string().min(5).max(30).required()
  }),
  passwordResetPhone: Joi.object({
    ...authCountry,
    phone: Joi.string().min(5).max(30).required(),
    verificationCode: Joi.string().min(3).max(10).required(),
    newPassword: Joi.string().min(6).max(100).required()
  }),
  passwordResetToken: Joi.object({
    token: Joi.string().min(10).required(),
    newPassword: Joi.string().min(6).max(100).required()
  }),
  passwordChange: Joi.object({
    verificationCode: Joi.string().min(3).max(10).required(),
    newPassword: Joi.string().min(6).max(100).required()
  }),
  passwordSendCode: Joi.object({}).max(0),
  productCreate: Joi.object({
    scheduledPublishAt: Joi.string().max(40).pattern(/(?:Z|[+-]\d{2}:\d{2})$/i).allow('', null).optional(),
    title: Joi.string().min(2).max(120).required(),
    description: Joi.string().min(5).max(5000).required(),
    brand: Joi.string().trim().max(100).allow('', null),
    tagIds: Joi.alternatives().try(
      Joi.string().max(1000).allow('', null),
      Joi.array().items(Joi.string().hex().length(24)).max(10)
    ).optional(),
    aiTagIds: Joi.alternatives().try(
      Joi.string().max(5000).allow('', null),
      Joi.array().items(Joi.string().hex().length(24)).max(100)
    ).optional(),
    price: Joi.number().min(0).required(),
    category: Joi.string().min(2).max(60),
    categoryId: Joi.string().hex().length(24).allow('', null),
    subcategoryId: Joi.string().hex().length(24).allow('', null),
    condition: Joi.string().valid('new', 'used').default('new'),
    discount: Joi.number().min(0).max(99.99).default(0),
    onlineExclusive: Joi.boolean().truthy('true').falsy('false').optional(),
    installmentEnabled: Joi.boolean().truthy('true').falsy('false').optional(),
    installmentMinAmount: Joi.number().min(0).optional(),
    installmentDuration: Joi.number().integer().min(1).optional(),
    installmentStartDate: Joi.date().iso().optional().allow('', null),
    installmentEndDate: Joi.date().iso().optional().allow('', null),
    installmentLatePenaltyRate: Joi.number().min(0).max(100).optional(),
    installmentMaxMissedPayments: Joi.number().integer().min(1).max(12).optional(),
    installmentRequireGuarantor: Joi.boolean().truthy('true').falsy('false').optional(),
    wholesaleEnabled: Joi.boolean().truthy('true').falsy('false').optional(),
    quotationEnabled: Joi.boolean().truthy('true').falsy('false').optional(),
    wholesaleTiers: Joi.alternatives().try(
      Joi.string().allow('', null),
      Joi.array()
        .items(
          Joi.object({
            minQty: Joi.number().integer().min(1).required(),
            unitPrice: Joi.number().min(0).required(),
            label: Joi.string().max(60).allow('', null)
          })
        )
        .max(10)
    ).optional(),
    warrantyEnabled: Joi.boolean().truthy('true').falsy('false').optional(),
    warrantyPeriodValue: Joi.number().integer().min(1).max(120).optional().allow('', null),
    warrantyPeriodUnit: Joi.string().valid('days', 'months', 'years').optional(),
    deliveryAvailable: Joi.boolean().truthy('true').falsy('false').optional(),
    pickupAvailable: Joi.boolean().truthy('true').falsy('false').optional(),
    deliveryFee: Joi.number().min(0).optional(),
    deliveryFeeEnabled: Joi.boolean().truthy('true').falsy('false').optional(),
    attributes: Joi.alternatives().try(
      Joi.string().allow('', null),
      Joi.array().items(productAttributeSchema)
    ).optional(),
    physical: Joi.alternatives().try(
      Joi.string().allow('', null),
      physicalSchema
    ).optional(),
    socialVideoUrl: Joi.string().max(500).allow('', null).optional(),
    videoMuted: Joi.boolean().truthy('true').falsy('false').optional(),
    creationRequestId: Joi.string().pattern(/^[a-z0-9-]{16,160}$/i).optional(),
    stagedImageKeys: stagedPhotoKeysPayload.optional(),
    stagedVideoKey: Joi.string().pattern(/^[a-f0-9]{32}$/).optional(),
    newImageStudioMetadata: imageStudioArrayPayload.optional(),
    imageDescriptions: imageDescriptionsPayload.optional(),
    promoCode: Joi.string().max(60).allow('', null).optional()
  }).or('category', 'categoryId', 'subcategoryId'),
  productUpdate: Joi.object({
    scheduledPublishAt: Joi.string().max(40).pattern(/(?:Z|[+-]\d{2}:\d{2})$/i).allow('', null).optional(),
    title: Joi.string().min(2).max(120),
    description: Joi.string().min(5).max(5000),
    brand: Joi.string().trim().max(100).allow('', null),
    tagIds: Joi.alternatives().try(
      Joi.string().max(1000).allow('', null),
      Joi.array().items(Joi.string().hex().length(24)).max(10)
    ),
    aiTagIds: Joi.alternatives().try(
      Joi.string().max(5000).allow('', null),
      Joi.array().items(Joi.string().hex().length(24)).max(100)
    ),
    price: Joi.number().min(0),
    category: Joi.string().min(2).max(60),
    categoryId: Joi.string().hex().length(24).allow('', null),
    subcategoryId: Joi.string().hex().length(24).allow('', null),
    condition: Joi.string().valid('new', 'used'),
    discount: Joi.number().min(0).max(99.99),
    onlineExclusive: Joi.boolean().truthy('true').falsy('false'),
    installmentEnabled: Joi.boolean().truthy('true').falsy('false'),
    installmentMinAmount: Joi.number().min(0),
    installmentDuration: Joi.number().integer().min(1),
    installmentStartDate: Joi.date().iso().allow('', null),
    installmentEndDate: Joi.date().iso().allow('', null),
    installmentLatePenaltyRate: Joi.number().min(0).max(100),
    installmentMaxMissedPayments: Joi.number().integer().min(1).max(12),
    installmentRequireGuarantor: Joi.boolean().truthy('true').falsy('false'),
    wholesaleEnabled: Joi.boolean().truthy('true').falsy('false'),
    quotationEnabled: Joi.boolean().truthy('true').falsy('false'),
    wholesaleTiers: Joi.alternatives().try(
      Joi.string().allow('', null),
      Joi.array()
        .items(
          Joi.object({
            minQty: Joi.number().integer().min(1).required(),
            unitPrice: Joi.number().min(0).required(),
            label: Joi.string().max(60).allow('', null)
          })
        )
        .max(10)
    ),
    warrantyEnabled: Joi.boolean().truthy('true').falsy('false'),
    warrantyPeriodValue: Joi.number().integer().min(1).max(120).allow('', null),
    warrantyPeriodUnit: Joi.string().valid('days', 'months', 'years'),
    deliveryAvailable: Joi.boolean().truthy('true').falsy('false'),
    pickupAvailable: Joi.boolean().truthy('true').falsy('false'),
    deliveryFee: Joi.number().min(0),
    deliveryFeeEnabled: Joi.boolean().truthy('true').falsy('false'),
    attributes: Joi.alternatives().try(
      Joi.string().allow('', null),
      Joi.array().items(productAttributeSchema)
    ),
    physical: Joi.alternatives().try(
      Joi.string().allow('', null),
      physicalSchema
    ),
    removeImages: Joi.array().items(Joi.string().max(500)).max(20).single(),
    stagedImageKeys: stagedPhotoKeysPayload.optional(),
    stagedVideoKey: Joi.string().pattern(/^[a-f0-9]{32}$/).optional(),
    stagedEditedImageKeys: stagedPhotoKeysPayload.optional(),
    newImageStudioMetadata: imageStudioArrayPayload.optional(),
    imageDescriptions: imageDescriptionsPayload.optional(),
    imageOrder: Joi.string().max(200).custom((value, helpers) =>
      parseProductImageOrder(value) === null ? helpers.error('any.invalid') : value
    ).messages({ 'any.invalid': 'L’ordre des photos est invalide.' }).optional(),
    imageReplacementTargets: imageStudioArrayPayload.optional(),
    imageStudioMetadata: imageStudioArrayPayload.optional(),
    removeVideo: Joi.boolean().truthy('true').falsy('false'),
    videoMuted: Joi.boolean().truthy('true').falsy('false').optional(),
    removePdf: Joi.boolean().truthy('true').falsy('false'),
    socialVideoUrl: Joi.string().max(500).allow('', null)
  }),
  commentCreate: Joi.object({
    productId: Joi.string().hex().length(24).optional(),
    message: Joi.string().min(1).max(500).required(),
    parentId: Joi.string().hex().length(24).optional(),
    parentReadIds: Joi.array().items(Joi.string().hex().length(24)).optional()
  }),
  ratingUpsert: Joi.object({
    value: Joi.number().integer().min(1).max(5).required(),
    productId: Joi.string().hex().length(24).optional()
  }),
  orderReviewReminderAction: Joi.object({
    action: Joi.string().valid('done', 'skip', 'disable').required()
  }),
  shopReviewUpsert: Joi.object({
    removeMedia: Joi.boolean(),
    rating: Joi.number().integer().min(1).max(5).required(),
    comment: Joi.string().max(500).allow('', null)
  }),
  cartAdd: Joi.object({
    productId: Joi.string().hex().length(24).required(),
    quantity: Joi.number().integer().min(1).default(1),
    selectedAttributes: Joi.alternatives().try(
      Joi.string().allow('', null),
      Joi.array().items(selectedAttributeSchema)
    ).optional()
  }),
  cartUpdate: Joi.object({
    quantity: Joi.number().integer().min(0).required(),
    selectionKey: Joi.string().max(600).allow('', null),
    selectedAttributes: Joi.alternatives().try(
      Joi.string().allow('', null),
      Joi.array().items(selectedAttributeSchema)
    ).optional()
  }),
  profileUpdate: Joi.object({
    name: Joi.string().min(2).max(60),
    // Accept unchanged email fields from older clients.
    email: Joi.string().email().allow('', null),
    phone: Joi.string().min(5).max(30),
    profileImage: Joi.string().trim().max(1000).allow('', null),
    accountType: Joi.string().valid('person', 'shop'),
    shopName: Joi.string().min(2).max(120),
    shopAddress: Joi.string().min(4).max(200),
    shopDescription: Joi.string().min(10).max(1000),
    shopColor: Joi.string()
      .trim()
      .uppercase()
      .pattern(/^#[0-9A-F]{6}$/)
      .messages({
        'string.pattern.base': 'La couleur de la boutique doit être au format hexadécimal (#RRGGBB).'
      }),
    shopHours: Joi.string().allow('', null),
    freeDeliveryEnabled: Joi.boolean().truthy('true').falsy('false'),
    freeDeliveryNote: Joi.string().max(300).allow('', null),
    address: Joi.string().min(4).max(200).allow(''),
    city: Joi.string().trim().min(2).max(80).allow(''),
    commune: Joi.string().trim().min(2).max(80).allow('', null),
    cityId: Joi.string().hex().length(24).allow('', null),
    communeId: Joi.string().hex().length(24).allow('', null),
    gender: Joi.string().valid('homme', 'femme')
  }).min(0),
  profileEmailAdd: Joi.object({
    email: Joi.string().email().required()
  }),
  profileEmailVerify: Joi.object({
    verificationCode: Joi.string().min(3).max(10).required()
  }),
  profilePhoneVerify: Joi.object({
    verificationCode: Joi.string().min(3).max(10).required()
  }),
  shopLocationUpdate: Joi.object({
    latitude: Joi.number().min(-90).max(90).required(),
    longitude: Joi.number().min(-180).max(180).required(),
    accuracy: Joi.number().min(0).max(50000).allow(null),
    source: Joi.string().valid('gps', 'map', 'manual').default('manual'),
    resolvedAddress: Joi.string().max(220).allow('', null),
    applyResolvedAddress: Joi.boolean().truthy('true').falsy('false').default(false)
  }),
  profileLocationUpdate: Joi.object({
    latitude: Joi.number().min(-90).max(90).required(),
    longitude: Joi.number().min(-180).max(180).required(),
    accuracy: Joi.number().min(0).max(50000).allow(null)
  }),
  favoriteModify: Joi.object({
    productId: Joi.string().hex().length(24).required()
  }),
  prohibitedWordCreate: Joi.object({
    word: Joi.string().min(2).max(50).required()
  }),
  complaintCreate: Joi.object({
    subject: Joi.string().max(150).allow('', null),
    message: Joi.string().min(5).max(1500).required()
  }),
  disputeCreate: Joi.object({
    orderId: Joi.string().hex().length(24).required(),
    reason: Joi.string()
      .valid('wrong_item', 'damaged_item', 'not_received', 'missing_items', 'not_as_described', 'other')
      .required(),
    description: Joi.string().min(10).max(2000).required()
  }),
  disputeSellerResponse: Joi.object({
    sellerResponse: Joi.string().max(2000).allow('', null)
  }),
  disputeAdminDecision: Joi.object({
    resolutionType: Joi.string().valid('refund_full', 'refund_partial', 'compensation', 'reject').required(),
    resolutionAmount: Joi.number().positive().allow(null),
    favor: Joi.string().valid('client', 'seller').allow('', null),
    adminDecision: Joi.string().min(5).max(2000).required()
  }),
  feedbackCreate: Joi.object({
    subject: Joi.string().min(3).max(150).required(),
    body: Joi.string().min(10).max(2000).required()
  }),
  paymentCreate: Joi.object({
    productId: Joi.string().hex().length(24).required(),
    paymentMethod: Joi.string().valid('mobile_money', 'promo').default('mobile_money'),
    promoCode: Joi.string().trim().uppercase().max(40).allow('', null),
    payerName: Joi.string().min(2).max(120).allow('', null),
    transactionNumber: Joi.string()
      .pattern(/^\d{10}$/)
      .allow('', null)
      .messages({ 'string.pattern.base': 'Le numéro de transaction doit contenir exactement 10 chiffres.' }),
    amount: Joi.number().min(0).default(0),
    operator: Joi.string().valid('MTN', 'Airtel', 'Orange', 'Moov', 'Other').allow('', null),
  }),
  listingFeePaymentSubmit: Joi.object({
    payerName: Joi.string().trim().min(2).max(120).required(),
    paymentMethod: Joi.string().trim().min(2).max(40).required(),
    transactionReference: Joi.string()
      .pattern(/^\d{10}$/)
      .required()
      .messages({ 'string.pattern.base': 'Le numéro de transaction doit contenir exactement 10 chiffres.' }),
    amountPaid: Joi.number().min(0).required()
  }),
  transactionCodeVerify: Joi.object({
    transactionCode: Joi.string()
      .pattern(/^\d{10}$/)
      .required()
      .messages({ 'string.pattern.base': 'Le code de transaction doit contenir exactement 10 chiffres.' })
  }),
  promoCodeValidate: Joi.object({
    productId: Joi.string().hex().length(24).required(),
    code: Joi.string().trim().uppercase().min(3).max(40).required()
  }),
  promoCodeCreate: Joi.object({
    code: Joi.string().trim().uppercase().min(3).max(40).optional().allow('', null),
    autoGenerate: Joi.boolean().default(false),
    codePrefix: Joi.string().trim().uppercase().max(8).allow('', null),
    codeLength: Joi.number().integer().min(4).max(16).default(8),
    discountType: Joi.string().valid('percentage', 'full_waiver').required(),
    discountValue: Joi.number().min(0).max(100).required(),
    usageLimit: Joi.number().integer().min(1).required(),
    startDate: Joi.date().iso().required(),
    endDate: Joi.date().iso().allow('', null),
    isActive: Joi.boolean().default(true),
    referralTag: Joi.string().trim().max(80).allow('', null),
    isFlashPromo: Joi.boolean().default(false),
    flashDurationHours: Joi.number().integer().min(1).max(720).allow(null)
  }),
  promoCodeUpdate: Joi.object({
    code: Joi.string().trim().uppercase().min(3).max(40),
    discountType: Joi.string().valid('percentage', 'full_waiver'),
    discountValue: Joi.number().min(0).max(100),
    usageLimit: Joi.number().integer().min(1),
    startDate: Joi.date().iso(),
    endDate: Joi.date().iso().allow('', null),
    isActive: Joi.boolean(),
    referralTag: Joi.string().trim().max(80).allow('', null),
    isFlashPromo: Joi.boolean(),
    flashDurationHours: Joi.number().integer().min(1).max(720).allow(null)
  }).min(1),
  promoCodeToggle: Joi.object({
    isActive: Joi.boolean().required()
  }),
  promoCodeGenerate: Joi.object({
    prefix: Joi.string().trim().uppercase().max(8).allow('', null),
    length: Joi.number().integer().min(4).max(16).default(8)
  }),
  promoCommissionPreview: Joi.object({
    code: Joi.string().trim().uppercase().max(40).allow('', null),
    productPrice: Joi.number().min(0).required()
  }),
  marketplacePromoCreate: Joi.object({
    showOnShop: Joi.boolean().default(false),
    code: Joi.string().trim().uppercase().min(3).max(40).required(),
    appliesTo: Joi.string().valid('boutique', 'product').required(),
    productId: Joi.string().hex().length(24).allow('', null),
    discountType: Joi.string().valid('percentage', 'fixed').required(),
    discountValue: Joi.number().positive().required(),
    usageLimit: Joi.number().integer().min(1).required(),
    startDate: Joi.date().iso().required(),
    endDate: Joi.date().iso().required(),
    isActive: Joi.boolean().default(true)
  }),
  marketplacePromoUpdate: Joi.object({
    showOnShop: Joi.boolean(),
    code: Joi.string().trim().uppercase().min(3).max(40),
    appliesTo: Joi.string().valid('boutique', 'product'),
    productId: Joi.string().hex().length(24).allow('', null),
    discountType: Joi.string().valid('percentage', 'fixed'),
    discountValue: Joi.number().positive(),
    usageLimit: Joi.number().integer().min(1),
    startDate: Joi.date().iso(),
    endDate: Joi.date().iso(),
    isActive: Joi.boolean()
  }).min(1),
  marketplacePromoToggle: Joi.object({
    isActive: Joi.boolean().required()
  }),
  marketplacePromoPreview: Joi.object({
    code: Joi.string().trim().uppercase().min(3).max(40).required(),
    productId: Joi.string().hex().length(24),
    quantity: Joi.number().integer().min(1).default(1),
    items: Joi.array()
      .items(
        Joi.object({
          productId: Joi.string().hex().length(24).required(),
          quantity: Joi.number().integer().min(1).default(1)
        })
      )
      .min(1)
  })
    .or('productId', 'items')
    .required(),
  boostPricingPreview: Joi.object({
    boostType: Joi.string()
      .valid('PRODUCT_BOOST', 'LOCAL_PRODUCT_BOOST', 'SHOP_BOOST', 'HOMEPAGE_FEATURED')
      .required(),
    duration: Joi.number().integer().min(1).max(365).default(1),
    city: Joi.string().trim().min(2).max(80).allow('', null),
    productIds: Joi.alternatives().try(
      Joi.array().items(Joi.string().hex().length(24)).max(100),
      Joi.string().allow('', null)
    )
  }),
  boostRequestCreate: Joi.object({
    boostType: Joi.string()
      .valid('PRODUCT_BOOST', 'LOCAL_PRODUCT_BOOST', 'SHOP_BOOST', 'HOMEPAGE_FEATURED')
      .required(),
    productIds: Joi.alternatives().try(
      Joi.array().items(Joi.string().hex().length(24)).max(100),
      Joi.string().allow('', null)
    ),
    city: Joi.string().trim().min(2).max(80).allow('', null),
    duration: Joi.number().integer().min(1).max(365).default(1),
    paymentMethod: Joi.string().valid('pawapay').required(),
    paymentOperator: Joi.forbidden(),
    paymentSenderName: Joi.forbidden(),
    paymentTransactionId: Joi.forbidden()
  }),
  boostRequestListQuery: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('PENDING', 'APPROVED', 'REJECTED', 'ACTIVE', 'EXPIRED').allow('', null)
  }),
  boostTrackImpressions: Joi.object({
    requestIds: Joi.array().items(Joi.string().hex().length(24)).min(1).max(100).required()
  }),
  globalNotificationPricePreview: Joi.object({
    city: Joi.string().trim().min(2).max(80).allow('', null),
    gender: Joi.string().valid('all', 'homme', 'femme').default('all')
  }),
  globalNotificationRequestCreate: Joi.object({
    title: Joi.string().trim().min(2).max(120).required(),
    message: Joi.string().trim().min(2).max(500).required(),
    productId: Joi.string().hex().length(24).allow('', null),
    audienceCity: Joi.string().trim().min(2).max(80).allow('', null),
    audienceGender: Joi.string().valid('all', 'homme', 'femme').default('all'),
    paymentMethod: Joi.string().valid('pawapay').required(),
    image: Joi.object({
      url: Joi.string().uri().required(),
      path: Joi.string().allow('', null),
      mimeType: Joi.string().allow('', null),
      size: Joi.number().min(0).allow(null)
    }).required()
  }),
  globalNotificationListQuery: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('PENDING', 'SENT', 'REJECTED').allow('', null)
  }),
  adminGlobalNotificationPricingUpsert: Joi.object({
    city: Joi.string().trim().min(2).max(80).allow('', null),
    price: Joi.number().min(0).required()
  }),
  adminGlobalNotificationReject: Joi.object({
    rejectionReason: Joi.string().trim().max(300).allow('', null)
  }),
  adminBoostPricingUpsert: Joi.object({
    type: Joi.string()
      .valid('PRODUCT_BOOST', 'LOCAL_PRODUCT_BOOST', 'SHOP_BOOST', 'HOMEPAGE_FEATURED')
      .required(),
    city: Joi.string().trim().min(2).max(80).allow('', null),
    basePrice: Joi.number().min(0).required(),
    priceType: Joi.string().valid('per_day', 'per_week', 'fixed').required(),
    multiplier: Joi.number().positive().default(1),
    isActive: Joi.boolean().default(true)
  }),
  adminBoostPricingUpdate: Joi.object({
    type: Joi.string().valid('PRODUCT_BOOST', 'LOCAL_PRODUCT_BOOST', 'SHOP_BOOST', 'HOMEPAGE_FEATURED'),
    city: Joi.string().trim().min(2).max(80).allow('', null),
    basePrice: Joi.number().min(0),
    priceType: Joi.string().valid('per_day', 'per_week', 'fixed'),
    multiplier: Joi.number().positive(),
    isActive: Joi.boolean()
  }).min(1),
  adminSeasonalPricingCreate: Joi.object({
    name: Joi.string().trim().min(2).max(120).required(),
    startDate: Joi.date().iso().required(),
    endDate: Joi.date().iso().required(),
    multiplier: Joi.number().positive().required(),
    isActive: Joi.boolean().default(true),
    appliesTo: Joi.array()
      .items(Joi.string().valid('PRODUCT_BOOST', 'LOCAL_PRODUCT_BOOST', 'SHOP_BOOST', 'HOMEPAGE_FEATURED'))
      .default([])
  }),
  adminSeasonalPricingUpdate: Joi.object({
    name: Joi.string().trim().min(2).max(120),
    startDate: Joi.date().iso(),
    endDate: Joi.date().iso(),
    multiplier: Joi.number().positive(),
    isActive: Joi.boolean(),
    appliesTo: Joi.array().items(
      Joi.string().valid('PRODUCT_BOOST', 'LOCAL_PRODUCT_BOOST', 'SHOP_BOOST', 'HOMEPAGE_FEATURED')
    )
  }).min(1),
  adminBoostRequestListQuery: Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: Joi.string().valid('PENDING', 'APPROVED', 'REJECTED', 'ACTIVE', 'EXPIRED').allow('', null),
    boostType: Joi.string()
      .valid('PRODUCT_BOOST', 'LOCAL_PRODUCT_BOOST', 'SHOP_BOOST', 'HOMEPAGE_FEATURED')
      .allow('', null),
    city: Joi.string().trim().min(2).max(80).allow('', null),
    sellerId: Joi.string().hex().length(24).allow('', null)
  }),
  adminBoostRequestStatusUpdate: Joi.object({
    status: Joi.string().valid('APPROVED', 'ACTIVE', 'REJECTED', 'EXPIRED').required(),
    startDate: Joi.date().iso().allow('', null),
    endDate: Joi.date().iso().allow('', null),
    rejectionReason: Joi.string().max(500).allow('', null)
  }),
  publicQuery: Joi.object({
    q: Joi.string().max(200).allow(''),
    category: Joi.string().max(200).allow(''),
    city: Joi.string().trim().min(2).max(80),
    userCity: Joi.string().trim().min(2).max(80),
    locationPriority: Joi.boolean().truthy('true').falsy('false'),
    nearMe: Joi.boolean().truthy('true').falsy('false'),
    certified: Joi.boolean().truthy('true').falsy('false'),
    minPrice: Joi.number().min(0),
    maxPrice: Joi.number().min(0),
    sort: Joi.string()
      .valid('new', 'newest', 'price_asc', 'price_desc', 'discount', 'popular')
      .default('new'),
    shopVerified: Joi.string().valid('true', 'false').allow(''),
    installmentOnly: Joi.boolean().truthy('true').falsy('false'),
    wholesaleOnly: Joi.boolean().truthy('true').falsy('false'),
    onlineExclusive: Joi.boolean().truthy('true').falsy('false'),
    quotationOnly: Joi.boolean().truthy('true').falsy('false'),
    pickupOnly: Joi.boolean().truthy('true').falsy('false'),
    freeDeliveryOnly: Joi.boolean().truthy('true').falsy('false'),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(50).default(12),
  }),
  sellerAnalyticsQuery: Joi.object({
    dateFrom: Joi.date().iso().allow('', null),
    dateTo: Joi.date().iso().allow('', null),
    timezone: Joi.string().trim().max(64).allow('', null)
  }),
  idParam: Joi.object({
    id: Joi.string().hex().length(24).required()
  }),
  installmentScheduleParam: Joi.object({
    id: Joi.string().hex().length(24).required(),
    scheduleIndex: Joi.number().integer().min(0).required()
  }),
  restrictionParam: Joi.object({
    id: Joi.string().hex().length(24).required(),
    type: Joi.string()
      .valid('canLogin', 'canPublish', 'canComment', 'canOrder', 'canMessage', 'canAddFavorites', 'canUploadImages', 'canBeViewed')
      .required()
  }),
  slugParam: Joi.object({
    id: Joi.string()
      .lowercase()
      .pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .required()
  }),
  identifierParam: Joi.object({
    id: Joi.alternatives().try(Joi.string().hex().length(24), identifierPattern).required()
  }),
  adminUserAccountType: Joi.object({
    accountType: Joi.string().valid('person', 'shop').required(),
    shopName: Joi.when('accountType', {
      is: 'shop',
      then: Joi.string().trim().min(2).max(120).optional(),
      otherwise: Joi.forbidden()
    }),
    shopAddress: Joi.when('accountType', {
      is: 'shop',
      then: Joi.string().trim().min(4).max(200).optional(),
      otherwise: Joi.forbidden()
    }),
    shopLogo: Joi.string().max(500).allow('', null)
  }),
  adminBlockUser: Joi.object({
    reason: Joi.string().trim().max(500).allow('', null)
  }),
  adminShopVerification: Joi.object({
    verified: Joi.boolean().required()
  }),
  adminShopLocationReview: Joi.object({
    decision: Joi.string().valid('approve', 'reject').required(),
    reason: Joi.when('decision', {
      is: 'reject',
      then: Joi.string().trim().min(3).max(500).required(),
      otherwise: Joi.string().trim().max(500).allow('', null)
    })
  }),
  adminProductCertification: Joi.object({
    certified: Joi.boolean().required()
  }),
  orderCreate: Joi.object({
    items: Joi.array()
      .items(
        Joi.object({
          productId: Joi.string().hex().length(24).required(),
          quantity: Joi.number().integer().min(1).default(1)
        })
      )
      .min(1)
      .required(),
    customerId: Joi.string().hex().length(24).required(),
    deliveryAddress: Joi.string().min(4).max(300).required(),
    deliveryCity: Joi.string().trim().min(2).max(80).required(),
    trackingNote: Joi.string().max(500).allow('', null)
  }),
  orderInquiry: Joi.object({
    productId: Joi.string().hex().length(24).required()
  }),
  startConversation: Joi.object({
    orderId: Joi.string().hex().length(24),
    sellerId: Joi.string().hex().length(24),
    productId: Joi.string().hex().length(24)
  }).xor('orderId', 'sellerId'),
  orderCheckout: Joi.alternatives()
    .try(
      Joi.object({
        ...checkoutBaseKeys,
        payments: Joi.array()
          .items(
            Joi.object({
              sellerId: Joi.string().hex().length(24).required(),
              payerName: Joi.string().min(2).max(120).required(),
              transactionCode: transactionCodeSchema.required(),
              promoCode: Joi.string().trim().uppercase().min(3).max(40).allow('', null)
            })
          )
          .min(1)
          .required()
      }),
      Joi.object({
        ...checkoutBaseKeys,
        payerName: Joi.string().min(2).max(120).required(),
        transactionCode: transactionCodeSchema.required(),
        promoCode: Joi.string().trim().uppercase().min(3).max(40).allow('', null)
      }),
      // "Ask a friend to pay" — buyer sends the order to a chosen payer; no payment captured now.
      Joi.object({
        ...checkoutBaseKeys,
        promoCode: Joi.string().trim().uppercase().min(3).max(40).allow('', null),
        sponsorship: Joi.object({
          payerPhone: Joi.string().trim().min(5).max(30).required(),
          message: Joi.string().trim().max(280).allow('', null)
        }).required()
      })
    )
    .required(),
  sponsorshipRespond: Joi.object({
    action: Joi.string().valid('accept', 'decline').required(),
    paymentMode: Joi.string().valid('mobile_money').default('mobile_money'),
    paymentOption: Joi.string().valid('full').default('full'),
    payerName: Joi.string().min(2).max(120).allow('', null),
    transactionCode: transactionCodeSchema.allow('', null)
  }),
  sponsorshipRetry: Joi.object({
    payerPhone: Joi.string().trim().min(5).max(30).required(),
    message: Joi.string().trim().max(280).allow('', null)
  }),
  sponsorshipPaySelf: Joi.object({
    paymentMode: Joi.string().valid('mobile_money').default('mobile_money'),
    paymentOption: Joi.string().valid('deposit', 'full').default('deposit'),
    payerName: Joi.string().min(2).max(120).allow('', null),
    transactionCode: transactionCodeSchema.allow('', null)
  }),
	  installmentCheckout: Joi.object({
    directPurchase: Joi.boolean().optional(),
    acquisition: checkoutAcquisitionSchema,
	    productId: Joi.string().hex().length(24).required(),
	    quantity: Joi.number().integer().min(1).default(1),
	    firstPaymentAmount: Joi.number().positive().required(),
	    paymentMethod: Joi.string().valid('mobile_money').default('mobile_money'),
	    payerName: Joi.string().min(2).max(120).allow('', null),
    transactionCode: Joi.string()
      .pattern(/^\d{10}$/)
	  .allow('', null)
      .messages({ 'string.pattern.base': 'Le code de transaction doit contenir exactement 10 chiffres.' }),
    guarantor: Joi.alternatives()
      .try(
        Joi.object({
          fullName: Joi.string().max(120).allow('', null),
          phone: Joi.string().max(30).allow('', null),
          relation: Joi.string().max(120).allow('', null),
          nationalId: Joi.string().max(120).allow('', null),
          address: Joi.string().max(250).allow('', null)
        }),
        Joi.string().max(2000)
      )
      .optional(),
	    selectedAttributes: Joi.alternatives().try(
	      Joi.string().allow('', null),
	      Joi.array().items(selectedAttributeSchema)
	    ).optional(),
	    deliveryMode: Joi.string().valid('PICKUP', 'DELIVERY').default('PICKUP'),
	    shippingAddress: Joi.object({
	      cityId: Joi.string().hex().length(24).allow('', null),
	      communeId: Joi.string().hex().length(24).allow('', null),
	      addressLine: Joi.string().max(250).allow('', null),
	      phone: Joi.string().trim().min(5).max(30).allow('', null)
	    }).allow(null)
	  }),
  installmentPaymentProofSubmit: Joi.object({
    paymentMethod: Joi.string().valid('mobile_money').default('mobile_money'),
    payerName: Joi.string().min(2).max(120).allow('', null),
    transactionCode: Joi.string()
      .pattern(/^\d{10}$/)
	  .allow('', null)
      .messages({ 'string.pattern.base': 'Le code de transaction doit contenir exactement 10 chiffres.' }),
    amount: Joi.number().positive().required()
  }),
  installmentSaleConfirmation: Joi.object({
    approve: Joi.boolean().required()
  }),
  installmentPaymentValidation: Joi.object({
    approve: Joi.boolean().required(),
    note: Joi.string().max(500).allow('', null)
  }),
  deliveryProofSubmit: Joi.object({
    clientSignatureImage: Joi.string().max(2000000).required(),
    deliveryNote: Joi.string().max(1000).allow('', null),
    location: Joi.object({
      latitude: Joi.number().min(-90).max(90).allow(null),
      longitude: Joi.number().min(-180).max(180).allow(null),
      accuracy: Joi.number().min(0).allow(null)
    }).allow(null),
    locationLatitude: Joi.number().min(-90).max(90).allow(null),
    locationLongitude: Joi.number().min(-180).max(180).allow(null),
    locationAccuracy: Joi.number().min(0).allow(null)
  }),
  deliveryConfirm: Joi.object({
    confirm: Joi.boolean().default(true)
  }),
  orderRequestDelivery: Joi.object({
    note: Joi.string().trim().max(1000).allow('', null),
    pickupInstructions: Joi.string().trim().max(1000).allow('', null),
    invoiceUrl: Joi.string().uri().max(1000).allow('', null),
    deliveryPrice: Joi.number().min(0).allow(null),
    resubmit: Joi.boolean().default(false),
    pickup: Joi.object({
      cityId: Joi.string().hex().length(24).allow('', null),
      communeId: Joi.string().hex().length(24).allow('', null),
      cityName: Joi.string().trim().max(120).allow('', null),
      communeName: Joi.string().trim().max(120).allow('', null),
      address: Joi.string().trim().max(300).allow('', null)
    }).allow(null)
  }),
  sellerDeliveryPinUpdate: Joi.object({
    action: Joi.string().valid('generate', 'set', 'clear').allow('', null),
    enabled: Joi.boolean().optional(),
    generate: Joi.boolean().optional(),
    deliveryPinCode: Joi.string()
      .trim()
      .pattern(/^\d{4,8}$/)
      .allow('', null)
      .messages({
        'string.pattern.base': 'Le code de livraison doit contenir entre 4 et 8 chiffres.'
      }),
    code: Joi.string()
      .trim()
      .pattern(/^\d{4,8}$/)
      .allow('', null)
      .messages({
        'string.pattern.base': 'Le code de livraison doit contenir entre 4 et 8 chiffres.'
      }),
    expiresHours: Joi.number().integer().min(1).max(168).allow(null)
  }),
  orderStatusUpdate: Joi.object({
    status: Joi.string()
      .valid(
        'pending_payment',
        'paid',
        'ready_for_pickup',
        'picked_up_confirmed',
        'ready_for_delivery',
        'out_for_delivery',
        'delivery_proof_submitted',
        'confirmed_by_client',
        'pending',
        'pending_installment',
        'installment_active',
        'overdue_installment',
        'dispute_opened',
        'confirmed',
        'delivering',
        'delivered',
        'completed',
        'cancelled'
      )
      .required()
  }),
  orderAddressUpdate: Joi.object({
    shippingAddress: Joi.object({
      cityId: Joi.string().hex().length(24).required(),
      communeId: Joi.string().hex().length(24).required(),
      addressLine: Joi.string().trim().min(4).max(300).required(),
      phone: Joi.string().trim().min(6).max(30).required()
    }).required(),
    expectedDeliveryFee: Joi.number().integer().min(0),
    expectedTotalAmount: Joi.number().integer().min(0)
  }),
  orderMessageUpdate: Joi.object({
    text: Joi.string().trim().min(0).max(1000).required().messages({
      'any.required': 'Le texte du message est requis.'
    })
  }),
  orderMessage: Joi.object({
    text: Joi.string().trim().min(0).max(1000).allow('', null).optional(),
    recipientId: Joi.any().optional().allow(null, ''),
    clientMessageId: Joi.string().trim().min(8).max(120).allow('', null).optional(),
    encryptedText: Joi.string().max(16000).allow('', null).optional(),
    encryptionData: Joi.object({
      iv: Joi.string().max(256),
      tag: Joi.string().max(256),
      salt: Joi.string().max(256),
      key: Joi.string().max(256)
    }).allow(null).optional(),
    attachments: Joi.array().max(5).items(Joi.object({
      type: Joi.string().valid('image', 'document', 'audio'),
      url: Joi.string().uri({ scheme: ['https'] }).max(2048).required(),
      filename: Joi.string().max(255).required(),
      size: Joi.number().min(0).max(10485760),
      mimeType: Joi.string().max(120)
    }).unknown(true)).optional().allow(null),
    voiceMessage: Joi.object({
      url: Joi.string().uri({ scheme: ['https'] }).max(2048).required(),
      duration: Joi.number().min(0).max(600),
      type: Joi.string()
    }).unknown(true).allow(null).optional()
  }).optional(),
  sellerOrderStatusUpdate: Joi.object({
    status: Joi.string()
      .valid(
        'pending_payment',
        'paid',
        'ready_for_pickup',
        'picked_up_confirmed',
        'ready_for_delivery',
        'out_for_delivery',
        'delivery_proof_submitted',
        'confirmed_by_client',
        'pending',
        'pending_installment',
        'installment_active',
        'overdue_installment',
        'dispute_opened',
        'confirmed',
        'delivering',
        'delivered',
        'completed',
        'cancelled'
      )
      .required()
  }),
  sellerCancelOrder: Joi.object({
    reason: Joi.string().trim().min(5).max(500).required().messages({
      'string.empty': 'La raison de l\'annulation est requise.',
      'string.min': 'La raison de l\'annulation doit contenir au moins 5 caractères.',
      'any.required': 'La raison de l\'annulation est requise.'
    }),
    issueRefund: Joi.boolean().truthy('true').falsy('false').default(false)
  }),
  sellerPayoutAccount: Joi.object({
    phoneNumber: Joi.string().trim().min(8).max(30).required()
  }),
  sellerDeliveryFeeUpdate: Joi.object({
    deliveryFeeTotal: Joi.number().min(0).required()
  }),
  orderUpdate: Joi.object({
    status: Joi.string().valid(
      'pending_payment',
      'paid',
      'ready_for_pickup',
      'picked_up_confirmed',
      'ready_for_delivery',
      'out_for_delivery',
      'delivery_proof_submitted',
      'confirmed_by_client',
      'pending',
      'pending_installment',
      'installment_active',
      'overdue_installment',
      'dispute_opened',
      'confirmed',
      'delivering',
      'delivered',
      'completed',
      'cancelled'
    ),
    deliveryAddress: Joi.string().min(4).max(300),
    deliveryCity: Joi.string().trim().min(2).max(80),
    trackingNote: Joi.string().max(500).allow('', null),
    deliveryGuyId: Joi.string().hex().length(24).allow('', null),
    cancellationReason: Joi.string().max(500).allow('', null)
  }).min(1),
  deliveryGuyCreate: Joi.object({
    userId: Joi.string().hex().length(24).allow('', null),
    fullName: Joi.string().min(2).max(120),
    name: Joi.string().min(2).max(120),
    photoUrl: Joi.string().trim().max(1000).allow('', null),
    phone: Joi.string().max(30).allow('', null),
    cityId: Joi.string().hex().length(24).allow('', null),
    communes: Joi.array().items(Joi.string().hex().length(24)).max(50).default([]),
    isActive: Joi.boolean().optional(),
    active: Joi.boolean().optional(),
    vehicleType: Joi.string().valid('bike', 'motorcycle', 'car', 'van', 'truck', 'other', '').optional(),
    notes: Joi.string().max(500).allow('', null)
  }),
  deliveryGuyUpdate: Joi.object({
    userId: Joi.string().hex().length(24).allow('', null),
    fullName: Joi.string().min(2).max(120),
    name: Joi.string().min(2).max(120),
    photoUrl: Joi.string().trim().max(1000).allow('', null),
    phone: Joi.string().max(30).allow('', null),
    cityId: Joi.string().hex().length(24).allow('', null),
    communes: Joi.array().items(Joi.string().hex().length(24)).max(50),
    isActive: Joi.boolean(),
    active: Joi.boolean(),
    vehicleType: Joi.string().valid('bike', 'motorcycle', 'car', 'van', 'truck', 'other', ''),
    notes: Joi.string().max(500).allow('', null)
  }).min(1),
  adminDeliveryRequestsListQuery: Joi.object({
    status: Joi.string().trim().max(40).allow('', null),
    pickupCommune: Joi.string().trim().allow('', null),
    dropoffCommune: Joi.string().trim().allow('', null),
    city: Joi.string().trim().allow('', null),
    dateFrom: Joi.date().iso().allow('', null),
    dateTo: Joi.date().iso().allow('', null),
    shop: Joi.string().trim().allow('', null),
    priceMin: Joi.number().min(0).allow('', null),
    priceMax: Joi.number().min(0).allow('', null),
    page: Joi.number().integer().min(1).max(100000).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
  }),
  adminDeliveryRequestAccept: Joi.object({
    deliveryGuyId: Joi.string().hex().length(24).allow('', null)
  }),
  adminDeliveryRequestReject: Joi.object({
    reason: Joi.string().trim().min(2).max(1000).required()
  }),
  adminDeliveryRequestAssign: Joi.object({
    deliveryGuyId: Joi.string().hex().length(24).required()
  }),
  adminDeliveryRequestUnassign: Joi.object({
    reason: Joi.string().trim().max(1000).allow('', null)
  }),
  adminDeliveryRequestPriceUpdate: Joi.object({
    deliveryPrice: Joi.number().min(0).required(),
    reason: Joi.string().trim().max(500).allow('', null)
  }),
  adminDeliveryRequestCoordinates: Joi.object({
    pickup: Joi.object({
      latitude: Joi.number().min(-90).max(90).required(),
      longitude: Joi.number().min(-180).max(180).required()
    }).optional(),
    dropoff: Joi.object({
      latitude: Joi.number().min(-90).max(90).required(),
      longitude: Joi.number().min(-180).max(180).required()
    }).optional()
  }).min(1),
  courierAssignmentsListQuery: Joi.object({
    scope: Joi.string().valid('assigned', 'pool', 'all').default('assigned'),
    status: Joi.string().trim().max(40).allow('', null),
    date: Joi.string().valid('today', 'all', '').allow(null),
    pickupCommune: Joi.string().trim().allow('', null),
    dropoffCommune: Joi.string().trim().allow('', null),
    deliveryGuyId: Joi.string().hex().length(24).allow('', null),
    page: Joi.number().integer().min(1).max(100000).default(1),
    limit: Joi.number().integer().min(1).max(50).default(20)
  }),
  courierAssignmentReject: Joi.object({
    reason: Joi.string().trim().min(2).max(1000).required(),
    deliveryGuyId: Joi.string().hex().length(24).allow('', null)
  }),
  courierAssignmentStage: Joi.object({
    stage: Joi.string()
      .valid(
        'ASSIGNED',
        'ACCEPTED',
        'PICKUP_STARTED',
        'PICKED_UP',
        'IN_TRANSIT',
        'ARRIVED',
        'DELIVERED',
        'FAILED'
      )
      .required(),
    note: Joi.string().trim().max(1000).allow('', null),
    reason: Joi.string().trim().max(1000).allow('', null),
    deliveryPinCode: Joi.string().trim().max(12).allow('', null),
    deliveryGuyId: Joi.string().hex().length(24).allow('', null)
  }),
  courierAssignmentProof: Joi.object({
    proofType: Joi.string().valid('pickup', 'delivery').required(),
    note: Joi.string().trim().max(1000).allow('', null),
    signatureUrl: Joi.string().trim().uri().allow('', null),
    deliveryPinCode: Joi.string().trim().max(12).allow('', null),
    deliveryGuyId: Joi.string().hex().length(24).allow('', null)
  }),
  deliveryLocationPing: Joi.object({
    jobId: Joi.string().hex().length(24).allow('', null),
    assignmentId: Joi.string().hex().length(24).allow('', null),
    deliveryRequestId: Joi.string().hex().length(24).allow('', null),
    lat: Joi.number().min(-90).max(90).required(),
    lng: Joi.number().min(-180).max(180).required()
  }).or('jobId', 'assignmentId', 'deliveryRequestId'),
  adminUserRole: Joi.object({
    role: Joi.string().valid('user', 'manager', 'delivery_agent').required()
  }),
  adminPromoteDeliveryGuy: Joi.object({
    fullName: Joi.string().trim().min(2).max(120).allow('', null),
    phone: Joi.string().trim().min(5).max(40).allow('', null),
    cityId: Joi.string().hex().length(24).allow('', null),
    communes: Joi.array().items(Joi.string().hex().length(24)).max(50),
    isActive: Joi.boolean(),
    active: Joi.boolean(),
    vehicleType: Joi.string()
      .valid('bike', 'motorcycle', 'car', 'van', 'truck', 'other', '')
      .allow('', null),
    notes: Joi.string().trim().max(500).allow('', null)
  }),
  adminDirectPasswordUpdate: Joi.object({
    newPassword: Joi.string().min(6).max(100).required(),
    forceLogout: Joi.boolean().default(true)
  }),
  complaintStatusUpdate: Joi.object({
    status: Joi.string().valid('pending', 'in_review', 'resolved').required(),
    note: Joi.string().max(500).allow('', null)
  }),
  reportCreate: Joi.object({
    type: Joi.string().valid('comment', 'photo').required(),
    commentId: Joi.string().hex().length(24).when('type', {
      is: 'comment',
      then: Joi.required(),
      otherwise: Joi.optional().allow(null, '')
    }),
    productId: Joi.string().hex().length(24).required(),
    photoUrl: Joi.string().max(500).when('type', {
      is: 'photo',
      then: Joi.required(),
      otherwise: Joi.optional().allow(null, '')
    }),
    reason: Joi.string().max(500).allow('', null)
  }),
  reportPreviewImageCreate: Joi.object({
    imageUrl: Joi.string().max(500).required(),
    contextType: Joi.string().valid('product', 'shop').required(),
    productId: Joi.string().hex().length(24).allow(null, ''),
    shopId: Joi.string().hex().length(24).allow(null, ''),
    reasonCategory: Joi.string().valid('fraud', 'copyright', 'adult', 'violent', 'spam', 'other').default('other'),
    reason: Joi.string().max(500).allow('', null),
    imageIndex: Joi.number().integer().min(0).max(1000).allow(null),
    sourcePath: Joi.string().max(240).allow('', null),
    deepLink: Joi.string().max(500).allow('', null),
    productSlug: Joi.string().max(140).allow('', null),
    shopSlug: Joi.string().max(140).allow('', null),
    productTitle: Joi.string().max(200).allow('', null),
    shopName: Joi.string().max(200).allow('', null)
  }).custom((value, helpers) => {
    if (value.contextType === 'product' && !String(value.productId || '').trim()) {
      return helpers.message('productId requis pour un signalement produit.');
    }
    if (value.contextType === 'shop' && !String(value.shopId || '').trim()) {
      return helpers.message('shopId requis pour un signalement boutique.');
    }
    return value;
  }),
  reportStatusUpdate: Joi.object({
    status: Joi.string().valid('pending', 'reviewed', 'resolved', 'dismissed').required(),
    adminNote: Joi.string().max(1000).allow('', null)
  }),
  notificationPreferencesUpdate: Joi.object({
    product_comment: Joi.boolean(),
    reply: Joi.boolean(),
    favorite: Joi.boolean(),
    favorite_product_updated: Joi.boolean(),
    rating: Joi.boolean(),
    product_approval: Joi.boolean(),
    product_rejection: Joi.boolean(),
    product_boosted: Joi.boolean(),
    product_approved: Joi.boolean(),
    product_rejected: Joi.boolean(),
    boost_expired: Joi.boolean(),
    promo_expired: Joi.boolean(),
    promotional: Joi.boolean(),
    onboarding: Joi.boolean(),
    shop_review: Joi.boolean(),
    shop_follow: Joi.boolean(),
    payment_pending: Joi.boolean(),
    payment_validated: Joi.boolean(),
    payment_proof_submitted: Joi.boolean(),
    order_created: Joi.boolean(),
    order_received: Joi.boolean(),
    order_placed: Joi.boolean(),
    order_accepted: Joi.boolean(),
    order_rejected: Joi.boolean(),
    order_full_payment_waived: Joi.boolean(),
    order_full_payment_received: Joi.boolean(),
    order_full_payment_ready: Joi.boolean(),
    order_reminder: Joi.boolean(),
    delivery_request_created: Joi.boolean(),
    delivery_request_accepted: Joi.boolean(),
    delivery_request_rejected: Joi.boolean(),
    delivery_request_assigned: Joi.boolean(),
    delivery_request_in_progress: Joi.boolean(),
    delivery_request_delivered: Joi.boolean(),
    delivery_distance_warning: Joi.boolean(),
    delivery_assigned: Joi.boolean(),
    delivery_in_progress: Joi.boolean(),
    delivery_completed: Joi.boolean(),
    order_delivering: Joi.boolean(),
    order_delivered: Joi.boolean(),
    order_delivery_fee_updated: Joi.boolean(),
    installment_due_reminder: Joi.boolean(),
    installment_overdue_warning: Joi.boolean(),
    installment_payment_submitted: Joi.boolean(),
    installment_payment_validated: Joi.boolean(),
    installment_sale_confirmation_required: Joi.boolean(),
    installment_sale_confirmed: Joi.boolean(),
    installment_completed: Joi.boolean(),
    installment_product_suspended: Joi.boolean(),
    review_reminder: Joi.boolean(),
    order_address_updated: Joi.boolean(),
    order_message: Joi.boolean(),
    order_cancelled: Joi.boolean(),
    dispute_created: Joi.boolean(),
    dispute_seller_responded: Joi.boolean(),
    dispute_deadline_near: Joi.boolean(),
    dispute_under_review: Joi.boolean(),
    dispute_resolved: Joi.boolean(),
    complaint_created: Joi.boolean(),
    improvement_feedback_created: Joi.boolean(),
    admin_broadcast: Joi.boolean(),
    feedback_read: Joi.boolean(),
    account_restriction: Joi.boolean(),
    account_restriction_lifted: Joi.boolean(),
    validation_required: Joi.boolean(),
    shop_conversion_approved: Joi.boolean(),
    shop_conversion_rejected: Joi.boolean(),
    price_drop: Joi.boolean(),
    back_in_stock: Joi.boolean(),
    abandoned_cart: Joi.boolean(),
    seller_new_product: Joi.boolean(),
    weekly_digest: Joi.boolean()
  }).min(1),
  userPreferencesUpdate: Joi.object({
    preferredLanguage: Joi.string().trim().min(2).max(10),
    preferredCurrency: Joi.string().trim().uppercase().min(2).max(8),
    preferredCity: Joi.string().trim().min(2).max(80).allow('', null)
  }).min(1),
  adminSettingKeyParam: Joi.object({
    key: Joi.string()
      .valid(
        'commissionRate',
        'boostEnabled',
        'installmentMinPercent',
        'installmentMaxDuration',
        'shopConversionAmount',
        'analyticsViewWeight',
        'analyticsConversionWeight',
        'analyticsRevenueWeight',
        'analyticsRefundPenalty',
        'disputeWindowHours',
        'deliveryOTPExpirationMinutes',
        'maxDisputesPerMonth',
        'maxUploadImages'
      )
      .required()
  }),
  adminSettingUpdate: Joi.object({
    value: Joi.alternatives()
      .try(Joi.number(), Joi.boolean(), Joi.string(), Joi.array(), Joi.object())
      .required(),
    description: Joi.string().max(300).allow('', null)
  }),
  adminCurrencyCodeParam: Joi.object({
    code: Joi.string().trim().uppercase().min(2).max(8).required()
  }),
  adminCurrencyCreate: Joi.object({
    code: Joi.string().trim().uppercase().min(2).max(8).required(),
    symbol: Joi.string().trim().min(1).max(8).required(),
    name: Joi.string().trim().min(2).max(80).required(),
    decimals: Joi.number().integer().min(0).max(8).default(0),
    isDefault: Joi.boolean().default(false),
    isActive: Joi.boolean().default(true),
    exchangeRateToDefault: Joi.number().positive().default(1),
    formatting: Joi.object({
      symbolPosition: Joi.string().valid('prefix', 'suffix').default('suffix'),
      thousandSeparator: Joi.string().max(2).default(' '),
      decimalSeparator: Joi.string().max(2).default(',')
    }).default(() => ({
      symbolPosition: 'suffix',
      thousandSeparator: ' ',
      decimalSeparator: ','
    }))
  }),
  adminCurrencyUpdate: Joi.object({
    symbol: Joi.string().trim().min(1).max(8),
    name: Joi.string().trim().min(2).max(80),
    decimals: Joi.number().integer().min(0).max(8),
    isDefault: Joi.boolean(),
    isActive: Joi.boolean(),
    exchangeRateToDefault: Joi.number().positive(),
    formatting: Joi.object({
      symbolPosition: Joi.string().valid('prefix', 'suffix'),
      thousandSeparator: Joi.string().max(2),
      decimalSeparator: Joi.string().max(2)
    })
  }).min(1),
  adminLanguagesUpdate: Joi.object({
    languages: Joi.array()
      .items(
        Joi.object({
          code: Joi.string().trim().lowercase().min(2).max(10).required(),
          name: Joi.string().trim().min(2).max(80).required(),
          isActive: Joi.boolean().default(true)
        })
      )
      .min(1)
      .required(),
    defaultLanguage: Joi.string().trim().lowercase().min(2).max(10).allow('', null)
  }),
  adminCityCreate: Joi.object({
    name: Joi.string().trim().min(2).max(80).required(),
    isActive: Joi.boolean().default(true),
    isDefault: Joi.boolean().default(false),
    order: Joi.number().integer().min(0).default(0),
    deliveryAvailable: Joi.boolean().default(true),
    boostMultiplier: Joi.number().positive().default(1)
  }),
  adminCityUpdate: Joi.object({
    name: Joi.string().trim().min(2).max(80),
    isActive: Joi.boolean(),
    isDefault: Joi.boolean(),
    order: Joi.number().integer().min(0),
    deliveryAvailable: Joi.boolean(),
    boostMultiplier: Joi.number().positive()
  }).min(1),
  adminCommuneCreate: Joi.object({
    name: Joi.string().trim().min(2).max(80).required(),
    cityId: Joi.string().hex().length(24).required(),
    isActive: Joi.boolean().default(true),
    deliveryPolicy: Joi.string().valid('FREE', 'FIXED_FEE', 'DEFAULT_RULE').default('DEFAULT_RULE'),
    fixedFee: Joi.number().min(0).default(0),
    order: Joi.number().integer().min(0).default(0)
  }),
  adminCommuneUpdate: Joi.object({
    name: Joi.string().trim().min(2).max(80),
    cityId: Joi.string().hex().length(24),
    isActive: Joi.boolean(),
    deliveryPolicy: Joi.string().valid('FREE', 'FIXED_FEE', 'DEFAULT_RULE'),
    fixedFee: Joi.number().min(0),
    order: Joi.number().integer().min(0)
  }).min(1),
  adminRuntimeSettingKeyParam: Joi.object({
    key: Joi.string()
      .trim()
      .pattern(/^[a-zA-Z0-9_.:-]+$/)
      .min(2)
      .max(120)
      .required()
  }),
  adminRuntimeSettingUpdate: Joi.object({
    value: Joi.alternatives().try(
      Joi.string(),
      Joi.number(),
      Joi.boolean(),
      Joi.array(),
      Joi.object()
    ).required(),
    description: Joi.string().max(300).allow('', null),
    environment: Joi.string().valid('all', 'production', 'staging', 'dev', 'development', 'prod').optional()
  }),
  adminRuntimeSettingBulkUpdate: Joi.object({
    environment: Joi.string().valid('all', 'production', 'staging', 'dev', 'development', 'prod').optional(),
    items: Joi.array()
      .items(
        Joi.object({
          key: Joi.string()
            .trim()
            .pattern(/^[a-zA-Z0-9_.:-]+$/)
            .min(2)
            .max(120)
            .required(),
          value: Joi.alternatives().try(
            Joi.string(),
            Joi.number(),
            Joi.boolean(),
            Joi.array(),
            Joi.object()
          ).required(),
          description: Joi.string().max(300).allow('', null)
        })
      )
      .min(1)
      .max(100)
      .required()
  }),
  adminFeatureFlagParam: Joi.object({
    featureName: Joi.string()
      .trim()
      .pattern(/^[a-zA-Z0-9_.:-]+$/)
      .min(2)
      .max(120)
      .required()
  }),
  adminFeatureFlagUpdate: Joi.object({
    enabled: Joi.boolean().required(),
    rolesAllowed: Joi.array().items(Joi.string().trim().min(2).max(40)).max(20).default([]),
    rolloutPercentage: Joi.number().min(0).max(100).default(100),
    description: Joi.string().max(300).allow('', null),
    environment: Joi.string().valid('all', 'production', 'staging', 'dev', 'development', 'prod').optional()
  }),
  adminConfigRefresh: Joi.object({
    keys: Joi.array()
      .items(
        Joi.string()
          .trim()
          .pattern(/^[a-zA-Z0-9_.:-]+$/)
          .min(2)
          .max(120)
      )
      .max(200)
      .default([])
  }),
  pushTokenRegister: Joi.object({
    token: Joi.string().trim().required(),
    platform: Joi.string().valid('ios', 'android', 'web', 'unknown').optional(),
    deviceId: Joi.string().trim().allow('', null),
    deviceInfo: Joi.object({
      deviceId: Joi.string().trim().allow('', null),
      model: Joi.string().trim().allow('', null),
      manufacturer: Joi.string().trim().allow('', null),
      osVersion: Joi.string().trim().allow('', null),
      appVersion: Joi.string().trim().allow('', null)
    }).unknown(true).optional()
  }),
  pushTokenRemove: Joi.object({
    token: Joi.string().trim().required()
  }),
  deviceTokenRegister: Joi.object({
    token: Joi.string().trim().required(),
    platform: Joi.string().valid('ios', 'android', 'web', 'unknown').optional(),
    deviceId: Joi.string().trim().allow('', null),
    deviceInfo: Joi.object({
      deviceId: Joi.string().trim().allow('', null),
      model: Joi.string().trim().allow('', null),
      manufacturer: Joi.string().trim().allow('', null),
      osVersion: Joi.string().trim().allow('', null),
      appVersion: Joi.string().trim().allow('', null)
    }).unknown(true).optional()
  }),
  deviceTokenRemove: Joi.object({
    token: Joi.string().trim().required()
  }),
  bulkProductAction: Joi.object({
    productIds: Joi.array().items(Joi.string().hex().length(24)).min(1).max(100).required()
  }),
  socialCampaignCreate: Joi.object({
    name: Joi.string().trim().min(2).max(120).required(),
    productId: Joi.string().hex().length(24).required(),
    channel: Joi.string().valid('TIKTOK', 'WHATSAPP', 'INSTAGRAM', 'FACEBOOK', 'OTHER').required(),
    startsAt: Joi.date().iso().allow(null, ''),
    endsAt: Joi.date().iso().allow(null, '')
  }),
  socialCampaignToggle: Joi.object({
    isActive: Joi.boolean().required()
  }),
  socialConnectionUpsert: Joi.object({
    status: Joi.string().valid('CONNECTED', 'DISABLED').default('CONNECTED'),
    credentials: Joi.object().unknown(true).default({}),
    metadata: Joi.object().unknown(true).default({})
  })
};
