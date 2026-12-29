const toNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const CONFIG_ENVIRONMENTS = Object.freeze(['all', 'production', 'staging', 'dev']);

export const normalizeConfigEnvironment = (value = '') => {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return 'all';
  if (normalized === 'development') return 'dev';
  if (normalized === 'prod') return 'production';
  if (CONFIG_ENVIRONMENTS.includes(normalized)) return normalized;
  return 'all';
};

export const RUNTIME_SETTINGS_CATALOG = Object.freeze({
  commerce_ai_enabled: { category: 'fees_rules', description: 'Activer coach, assistant achats, suggestions, réponses et brief fondateur.', valueType: 'boolean', defaultValue: false, isPublic: true },
  commerce_ai_daily_budget_xaf: { category: 'fees_rules', description: 'Budget de réservation IA par jour UTC, partagé entre serveurs (estimation, pas facture fournisseur).', valueType: 'number', defaultValue: 10000, min: 0, max: 10000000, isPublic: false },
  commerce_ai_user_daily_calls: { category: 'fees_rules', description: 'Nombre maximum de requêtes IA par utilisateur ou visiteur et par jour UTC.', valueType: 'number', defaultValue: 20, min: 0, max: 1000, isPublic: false },
  commerce_ai_text_reserve_xaf: { category: 'fees_rules', description: 'Réservation estimée FCFA pour une génération de texte.', valueType: 'number', defaultValue: 10, min: 1, max: 100000, isPublic: false },
  commerce_ai_image_reserve_xaf: { category: 'fees_rules', description: 'Réservation estimée FCFA pour une tentative de retouche photo.', valueType: 'number', defaultValue: 200, min: 1, max: 100000, isPublic: false },
  commerce_ai_input_usd_million: { category: 'fees_rules', description: 'Coût estimé USD par million de tokens entrants du modèle texte (0 = inconnu).', valueType: 'number', defaultValue: 0, min: 0, max: 10000, isPublic: false },
  commerce_ai_output_usd_million: { category: 'fees_rules', description: 'Coût estimé USD par million de tokens sortants du modèle texte (0 = inconnu).', valueType: 'number', defaultValue: 0, min: 0, max: 10000, isPublic: false },
  image_edit_price_marketing: { category: 'fees_rules', description: 'Pack marketing : une photo retouchée, deux bannières et textes sociaux. Prix total FCFA.', valueType: 'number', defaultValue: 1500, min: 10, max: 1000000, isPublic: true },
  image_edit_ai_enabled: { category: 'fees_rules', description: 'Activer les retouches photo IA payantes (OpenAI et PawaPay requis).', valueType: 'boolean', defaultValue: false, isPublic: true },
  image_edit_price_background: { category: 'fees_rules', description: 'Changement de fond : prix par photo en FCFA (XAF).', valueType: 'number', defaultValue: 500, min: 10, max: 1000000, isPublic: true },
  image_edit_price_cleanup: { category: 'fees_rules', description: 'Retrait d’un élément : prix par photo en FCFA (XAF).', valueType: 'number', defaultValue: 500, min: 10, max: 1000000, isPublic: true },
  image_edit_price_lighting: { category: 'fees_rules', description: 'Éclairage : prix par photo en FCFA (XAF).', valueType: 'number', defaultValue: 500, min: 10, max: 1000000, isPublic: true },
  image_edit_price_custom: { category: 'fees_rules', description: 'Retouche personnalisée : prix par photo en FCFA (XAF).', valueType: 'number', defaultValue: 500, min: 10, max: 1000000, isPublic: true },

  commission_rate: {
    category: 'fees_rules',
    description: 'Commission plateforme (%) appliquée sur les ventes.',
    valueType: 'number',
    defaultValue: 3,
    isPublic: true,
    min: 0,
    max: 100
  },
  max_order_limit: {
    category: 'fees_rules',
    description: 'Montant maximum autorisé par commande.',
    valueType: 'number',
    defaultValue: 10000000,
    isPublic: false,
    min: 1
  },
  seller_min_payout: {
    category: 'fees_rules',
    description: 'Montant minimum de retrait vendeur.',
    valueType: 'number',
    defaultValue: 5000,
    isPublic: false,
    min: 0
  },
  seller_payout_immediate_on_completion: {
    category: 'fees_rules',
    description: 'Verse automatiquement chaque vente au vendeur dès que la commande est terminée.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false
  },
  seller_settlement_hold_hours: {
    category: 'fees_rules',
    description: 'Délai de sécurité avant versement automatique au vendeur (heures).',
    valueType: 'number',
    defaultValue: 72,
    isPublic: false,
    min: 0,
    max: 720
  },
  enable_full_payment_free_delivery: {
    category: 'checkout',
    description: 'Active l’avantage livraison offerte pour les commandes payées intégralement.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  full_payment_promotion_enabled: {
    category: 'checkout',
    description: 'Met en avant l’option paiement intégral dans le checkout.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  full_payment_label_text: {
    category: 'checkout',
    description: 'Libellé promotionnel affiché sur l’option paiement intégral.',
    valueType: 'string',
    defaultValue: 'BEST VALUE',
    isPublic: true,
    maxLength: 60
  },
  show_home_usage_guide: {
    category: 'ui',
    description: 'Affiche le raccourci « Comment ça marche ? » sur l’accueil mobile et desktop. La page du guide et les liens depuis les autres pages restent disponibles.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  show_full_payment_home_banner: {
    category: 'ui',
    description: 'Affiche un mini bandeau homepage pour l’avantage paiement intégral.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  full_payment_banner_text: {
    category: 'ui',
    description: 'Texte du mini bandeau homepage pour le paiement intégral.',
    valueType: 'string',
    defaultValue: 'Payez le montant total au checkout et profitez de la livraison offerte.',
    isPublic: true,
    maxLength: 180
  },
  enable_pay_for_other: {
    category: 'checkout',
    description: 'Permet à un acheteur de demander à un proche (par numéro) de régler sa commande au checkout.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  pay_for_other_request_ttl_hours: {
    category: 'checkout',
    description: 'Durée (en heures) avant expiration automatique d’une demande de paiement par un proche.',
    valueType: 'number',
    defaultValue: 48,
    isPublic: true,
    min: 1,
    max: 336
  },
  pay_for_other_payment_instructions: {
    category: 'checkout',
    description: 'Instructions de paiement PawaPay destinées au proche qui règle une commande.',
    valueType: 'string',
    defaultValue:
      'Cliquez sur « Continuer avec PawaPay », puis suivez les étapes pour payer avec votre compte Mobile Money. Autorisez le paiement sur votre téléphone. La commande sera réglée automatiquement après confirmation du paiement par PawaPay.',
    isPublic: true,
    maxLength: 300
  },
  show_pay_for_other_home_banner: {
    category: 'ui',
    description: 'Affiche un mini bandeau homepage encourageant à faire régler sa commande par un proche.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  pay_for_other_banner_text: {
    category: 'ui',
    description: 'Texte du mini bandeau homepage pour le paiement par un proche.',
    valueType: 'string',
    defaultValue: 'Un proche peut régler votre commande — proposez-le au moment du paiement.',
    isPublic: true,
    maxLength: 180
  },
  enable_rapid_3g_mode: {
    category: 'ui',
    description: 'Active les optimisations de chargement pour connexions 3G lentes et mode économie de données.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  auth_email_login_enabled: {
    category: 'authentication',
    description: 'Autorise la connexion par email ou numéro de téléphone avec mot de passe.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  auth_email_registration_enabled: {
    category: 'authentication',
    description: 'Autorise la création de compte en libre-service (téléphone + mot de passe).',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  auth_google_login_enabled: {
    category: 'authentication',
    description: 'Autorise la connexion avec Google.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  auth_google_registration_enabled: {
    category: 'authentication',
    description: 'Autorise la création de compte avec Google.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  auth_apple_login_enabled: {
    category: 'authentication',
    description: 'Autorise la connexion avec Apple.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  auth_apple_registration_enabled: {
    category: 'authentication',
    description: 'Autorise la création de compte avec Apple.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  app_information: {
    category: 'app_identity',
    description: 'Identité publique, contacts, informations légales et liens sociaux de l’application.',
    valueType: 'json',
    defaultValue: {
      appName: 'HDMarket',
      companyName: 'ETS HD Tech Filial',
      tagline: 'Marketplace sécurisée pour les vendeurs et acheteurs congolais.',
      description: 'Achetez et vendez en toute confiance, envoyez des colis et faites livrer vos courses, partout au Congo.',
      supportEmail: 'support@hdmarket.cg',
      legalEmail: 'support@hdmarket.cg',
      supportPhone: '',
      whatsappPhone: '',
      address: '',
      city: 'Brazzaville',
      country: 'République du Congo',
      website: 'https://www.hdmarket.store',
      rccm: '',
      niu: '',
      director: '',
      host: '',
      facebook: '',
      instagram: '',
      tiktok: '',
      youtube: '',
      linkedin: ''
    },
    isPublic: true
  },
  rapid_3g_products_page_size: {
    category: 'ui',
    description: 'Nombre max de produits chargés par requête catalogue en mode Rapide 3G.',
    valueType: 'number',
    defaultValue: 8,
    isPublic: true,
    min: 4,
    max: 20
  },
  rapid_3g_secondary_limit: {
    category: 'ui',
    description: 'Nombre max d’éléments chargés pour les sections secondaires en mode Rapide 3G.',
    valueType: 'number',
    defaultValue: 4,
    isPublic: true,
    min: 2,
    max: 12
  },
  rapid_3g_banner_text: {
    category: 'ui',
    description: 'Texte du bandeau informatif lorsque le mode Rapide 3G est actif.',
    valueType: 'string',
    defaultValue: 'Mode Rapide 3G actif. Les contenus lourds sont allégés pour accélérer le chargement.',
    isPublic: true,
    maxLength: 180
  },
  enable_offline_browsing: {
    category: 'ui',
    description: 'Autorise la navigation catalogue via données en cache hors ligne.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  offline_browsing_banner_text: {
    category: 'ui',
    description: 'Texte du bandeau affiché lorsque la navigation hors ligne utilise des données en cache.',
    valueType: 'string',
    defaultValue: 'Mode hors ligne actif. Vous consultez les dernières données mises en cache.',
    isPublic: true,
    maxLength: 180
  },
  review_required: {
    category: 'order_automation',
    description: 'Demander un avis avant clôture définitive.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  review_reminder_enabled: {
    category: 'order_automation',
    description: 'Activer les rappels post-achat pour déposer un avis.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false
  },
  review_reminder_delay_hours: {
    category: 'order_automation',
    description: 'Délai avant premier rappel avis post-achat (heures).',
    valueType: 'number',
    defaultValue: 24,
    isPublic: false,
    min: 1,
    max: 720
  },
  review_reminder_max_count: {
    category: 'order_automation',
    description: 'Nombre maximum de rappels avis par commande.',
    valueType: 'number',
    defaultValue: 1,
    isPublic: false,
    min: 1,
    max: 2
  },
  review_delay_days: {
    category: 'order_automation',
    description: 'Délai avant relance avis client (jours).',
    valueType: 'number',
    defaultValue: 3,
    isPublic: false,
    min: 0,
    max: 30
  },
  order_auto_cancel_hours: {
    category: 'order_automation',
    description: 'Annulation automatique des commandes non validées (heures).',
    valueType: 'number',
    defaultValue: 48,
    isPublic: false,
    min: 1,
    max: 720
  },
  delivery_delay_threshold_days: {
    category: 'order_automation',
    description: 'Seuil de retard logistique (jours).',
    valueType: 'number',
    defaultValue: 2,
    isPublic: false,
    min: 1,
    max: 30
  },
  max_reminder_count: {
    category: 'order_automation',
    description: 'Nombre maximum de relances automatiques.',
    valueType: 'number',
    defaultValue: 2,
    isPublic: false,
    min: 0,
    max: 10
  },
  enable_platform_delivery: {
    category: 'delivery_platform',
    description: 'Activer la livraison opérée par la plateforme.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  enable_delivery_requests: {
    category: 'delivery_platform',
    description: 'Activer les demandes de livraison plateforme depuis les vendeurs.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  delivery_manager_roles: {
    category: 'delivery_platform',
    description: 'Rôles autorisés à traiter les demandes de livraison plateforme.',
    valueType: 'array',
    defaultValue: ['DELIVERY_MANAGER', 'ADMIN', 'FOUNDER'],
    isPublic: false
  },
  delivery_commune_filters_enabled: {
    category: 'delivery_platform',
    description: 'Active les filtres opérationnels par commune/ville pour la logistique.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false
  },
  delivery_default_price_mode: {
    category: 'delivery_platform',
    description: 'Mode de résolution du prix de livraison plateforme.',
    valueType: 'string',
    defaultValue: 'HYBRID',
    isPublic: true,
    allowedValues: ['ADMIN_RULES', 'SELLER_DEFINED', 'BUYER_DEFINED', 'HYBRID']
  },
  delivery_price_admin_by_commune: {
    category: 'delivery_platform',
    description:
      'Règles admin de prix livraison par commune (clé source->destination ou default).',
    valueType: 'json',
    defaultValue: {},
    isPublic: false
  },
  delivery_request_expire_hours: {
    category: 'delivery_platform',
    description: 'Durée de validité max d’une demande de livraison (heures).',
    valueType: 'number',
    defaultValue: 24,
    isPublic: false,
    min: 1,
    max: 168
  },
  delivery_max_active_requests_per_shop: {
    category: 'delivery_platform',
    description: 'Nombre max de demandes livraison actives simultanées par boutique.',
    valueType: 'number',
    defaultValue: 20,
    isPublic: false,
    min: 1,
    max: 500
  },
  delivery_auto_reminder_enabled: {
    category: 'delivery_platform',
    description: 'Active les rappels auto pour demandes livraison en attente.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: false
  },
  delivery_auto_reminder_hours: {
    category: 'delivery_platform',
    description: 'Délai en heures avant rappel auto d’une demande livraison.',
    valueType: 'number',
    defaultValue: 4,
    isPublic: false,
    min: 1,
    max: 72
  },
  delivery_require_invoice_attachment: {
    category: 'delivery_platform',
    description: 'Exiger une URL de facture lors d’une demande livraison plateforme.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  enable_delivery_agents: {
    category: 'delivery_platform',
    description: 'Activer le mode livreur dédié (courier dashboard + endpoints).',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  delivery_application_driver_license_required: {
    category: 'delivery_platform',
    description: 'Exiger le permis de conduire dans les candidatures pour devenir livreur.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  courier_must_accept_assignment: {
    category: 'delivery_platform',
    description: 'Exiger que le livreur accepte/refuse explicitement une affectation.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false
  },
  courier_accept_timeout_minutes: {
    category: 'delivery_platform',
    description: 'Délai max (minutes) pour accepter une affectation livreur.',
    valueType: 'number',
    defaultValue: 30,
    isPublic: false,
    min: 5,
    max: 720
  },
  enable_proof_upload: {
    category: 'delivery_platform',
    description: 'Activer le dépôt de preuves pickup/livraison par les livreurs.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_delivery_pin_code: {
    category: 'delivery_platform',
    description: 'Exiger un code de confirmation client pour valider la livraison.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: false
  },
  enable_live_location: {
    category: 'delivery_platform',
    description: 'Activer le suivi live du livreur (position GPS en temps réel sur la carte de suivi).',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false
  },
  delivery_agent_must_accept: {
    category: 'delivery_platform',
    description: 'Alias runtime: exiger que le livreur accepte une mission (compatibilité API delivery).',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false
  },
  delivery_location_lock_enabled: {
    category: 'delivery_platform',
    description: 'Activer le verrouillage de localisation côté livreur.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false
  },
  delivery_location_lock_distance_m: {
    category: 'delivery_platform',
    description: 'Distance (m) en-dessous de laquelle la localisation est masquée pour le livreur.',
    valueType: 'number',
    defaultValue: 120,
    isPublic: false,
    min: 10,
    max: 5000
  },
  delivery_location_lock_on_status: {
    category: 'delivery_platform',
    description: 'Statut à partir duquel la localisation est verrouillée.',
    valueType: 'string',
    defaultValue: 'DELIVERED',
    isPublic: false,
    allowedValues: ['IN_TRANSIT', 'DELIVERED']
  },
  delivery_location_visibility_minutes_after_accept: {
    category: 'delivery_platform',
    description: 'Durée (minutes) de visibilité des coordonnées après acceptation.',
    valueType: 'number',
    defaultValue: 90,
    isPublic: false,
    min: 5,
    max: 1440
  },
  order_reminder_interval_hours: {
    category: 'order_automation',
    description: 'Intervalle minimum entre deux relances d’une même commande (heures).',
    valueType: 'number',
    defaultValue: 12,
    isPublic: false,
    min: 1,
    max: 168
  },
  seller_reminder_delay_hours: {
    category: 'order_automation',
    description: 'Délai avant première relance vendeur (heures).',
    valueType: 'number',
    defaultValue: 24,
    isPublic: false,
    min: 1,
    max: 720
  },
  buyer_confirmation_reminder_hours: {
    category: 'order_automation',
    description: 'Délai avant relance client pour confirmation livraison (heures).',
    valueType: 'number',
    defaultValue: 24,
    isPublic: false,
    min: 1,
    max: 720
  },
  experience_reminder_delay_days: {
    category: 'order_automation',
    description: 'Délai avant relance expérience boutique (jours).',
    valueType: 'number',
    defaultValue: 7,
    isPublic: false,
    min: 1,
    max: 90
  },
  order_escalation_delay_hours: {
    category: 'order_automation',
    description: 'Temps avant escalade admin si commande bloquée (heures).',
    valueType: 'number',
    defaultValue: 48,
    isPublic: false,
    min: 6,
    max: 720
  },
  high_value_order_threshold: {
    category: 'order_automation',
    description: 'Montant à partir duquel une commande est considérée à risque élevé.',
    valueType: 'number',
    defaultValue: 200000,
    isPublic: false,
    min: 50000
  },
  review_reminder_after_hours: {
    category: 'order_automation',
    description: 'Délai minimal après livraison avant relance avis (heures).',
    valueType: 'number',
    defaultValue: 1,
    isPublic: false,
    min: 1,
    max: 720
  },
  installment_reminder_lead_days: {
    category: 'order_automation',
    description: 'Nombre de jours avant échéance pour relance paiement en tranche.',
    valueType: 'number',
    defaultValue: 3,
    isPublic: false,
    min: 1,
    max: 30
  },
  installment_payment_validation_sla_hours: {
    category: 'order_automation',
    description:
      'Délai max (heures) avant escalade admin si preuve de tranche non validée par le vendeur.',
    valueType: 'number',
    defaultValue: 48,
    isPublic: false,
    min: 12,
    max: 240
  },
  delivery_proof_resubmission_limit: {
    category: 'order_automation',
    description: 'Nombre max de resoumissions de preuve de livraison.',
    valueType: 'number',
    defaultValue: 3,
    isPublic: false,
    min: 1,
    max: 10
  },
  max_delivery_proof_photos: {
    category: 'order_automation',
    description: 'Nombre max de photos par soumission de preuve de livraison/retrait.',
    valueType: 'number',
    defaultValue: 3,
    isPublic: true,
    min: 1,
    max: 10
  },
  escrow_auto_release_delay_minutes: {
    category: 'order_automation',
    description: 'Délai avant libération automatique des fonds après livraison ou retrait (minutes).',
    valueType: 'number',
    defaultValue: 180,
    isPublic: true,
    min: 1,
    max: 10080
  },
  escrow_dispute_enabled: {
    category: 'order_automation',
    description: 'Autorise l’acheteur à bloquer les fonds en ouvrant un litige.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  escrow_max_dispute_time_minutes: {
    category: 'order_automation',
    description: 'Durée maximale pour ouvrir un litige escrow après livraison (minutes).',
    valueType: 'number',
    defaultValue: 180,
    isPublic: true,
    min: 1,
    max: 43200
  },
  escrow_minimum_deposit_percent: {
    category: 'order_automation',
    description: 'Pourcentage minimum à payer en ligne pour placer une commande sous séquestre.',
    valueType: 'number',
    defaultValue: 50,
    isPublic: true,
    min: 50,
    max: 100
  },
  escrow_high_value_order_threshold: {
    category: 'order_automation',
    description: 'Seuil d’une commande de grande valeur nécessitant une attention renforcée (FCFA).',
    valueType: 'number',
    defaultValue: 500000,
    isPublic: false,
    min: 0,
    max: 100000000
  },
  dispute_window_hours: {
    category: 'order_automation',
    description: 'Fenêtre de temps pour ouvrir un litige après livraison (heures).',
    valueType: 'number',
    defaultValue: 72,
    isPublic: false,
    min: 24,
    max: 720
  },
  dispute_seller_response_hours: {
    category: 'order_automation',
    description: 'Délai laissé au vendeur pour répondre à un litige (heures).',
    valueType: 'number',
    defaultValue: 48,
    isPublic: false,
    min: 12,
    max: 720
  },
  dispute_client_monthly_limit: {
    category: 'order_automation',
    description: 'Nombre max de litiges ouverts par client et par mois.',
    valueType: 'number',
    defaultValue: 5,
    isPublic: false,
    min: 1,
    max: 50
  },
  dispute_suspicious_client_threshold: {
    category: 'order_automation',
    description: 'Seuil de fréquence litige client pour signal abus.',
    valueType: 'number',
    defaultValue: 4,
    isPublic: false,
    min: 1,
    max: 100
  },
  dispute_suspicious_seller_threshold: {
    category: 'order_automation',
    description: 'Seuil de fréquence litige vendeur pour signal risque.',
    valueType: 'number',
    defaultValue: 10,
    isPublic: false,
    min: 1,
    max: 200
  },
  dispute_deadline_reminder_hours: {
    category: 'order_automation',
    description: 'Fenêtre avant échéance litige pour envoyer un rappel vendeur (heures).',
    valueType: 'number',
    defaultValue: 6,
    isPublic: false,
    min: 1,
    max: 168
  },
  push_enabled: {
    category: 'notifications',
    description: 'Activer les push notifications globales.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  push_when_online: {
    category: 'notifications',
    description: 'Envoyer aussi des push quand l’utilisateur est en ligne.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: false
  },
  push_for_priority_high_only: {
    category: 'notifications',
    description: 'Limiter les push aux priorités HIGH/CRITICAL.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: false
  },
  api_request_timeout_ms: {
    category: 'performance',
    description: 'Timeout API global côté backend (ms).',
    valueType: 'number',
    defaultValue: 30000,
    isPublic: false,
    min: 8000,
    max: 180000
  },
  api_checkout_timeout_ms: {
    category: 'performance',
    description: 'Timeout backend pour checkout (ms).',
    valueType: 'number',
    defaultValue: 60000,
    isPublic: false,
    min: 10000,
    max: 240000
  },
  api_payment_submit_timeout_ms: {
    category: 'performance',
    description: 'Timeout backend pour soumission paiement (ms).',
    valueType: 'number',
    defaultValue: 60000,
    isPublic: false,
    min: 10000,
    max: 240000
  },
  api_upload_timeout_ms: {
    category: 'performance',
    description: 'Timeout backend pour requêtes upload multipart (ms).',
    valueType: 'number',
    defaultValue: 60000,
    isPublic: false,
    min: 15000,
    max: 300000
  },
  api_slow_request_threshold_ms: {
    category: 'performance',
    description: 'Seuil de log des requêtes lentes backend (ms).',
    valueType: 'number',
    defaultValue: 2000,
    isPublic: false,
    min: 200,
    max: 60000
  },
  frontend_api_timeout_ms: {
    category: 'performance',
    description: 'Timeout API frontend global (ms).',
    valueType: 'number',
    defaultValue: 30000,
    isPublic: true,
    min: 8000,
    max: 180000
  },
  frontend_checkout_timeout_ms: {
    category: 'performance',
    description: 'Timeout frontend checkout (ms).',
    valueType: 'number',
    defaultValue: 60000,
    isPublic: true,
    min: 10000,
    max: 240000
  },
  frontend_payment_submit_timeout_ms: {
    category: 'performance',
    description: 'Timeout frontend soumission paiement (ms).',
    valueType: 'number',
    defaultValue: 60000,
    isPublic: true,
    min: 10000,
    max: 240000
  },
  frontend_courier_request_timeout_ms: {
    category: 'performance',
    description: 'Timeout frontend pour appels dashboard livreur (ms).',
    valueType: 'number',
    defaultValue: 30000,
    isPublic: true,
    min: 8000,
    max: 180000
  },
  enable_chat: {
    category: 'feature_flags',
    description: 'Activer la messagerie marketplace.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_wholesale: {
    category: 'feature_flags',
    description: 'Activer les modules vente en gros.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_boost: {
    category: 'feature_flags',
    description: 'Activer les boosts produits/boutiques.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_global_notifications: {
    category: 'feature_flags',
    description: 'Activer les notifications globales sponsorisées (payantes) pour les vendeurs.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  // Distinct from enable_global_notifications above: this gates the
  // admin-authored campaign/onboarding system (NotificationCampaign /
  // OnboardingSequence), not the seller-paid sponsored-broadcast feature.
  enable_notification_campaigns: {
    category: 'feature_flags',
    description: 'Activer les campagnes de notifications admin et les séquences d’onboarding.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  global_notification_daily_send_cap: {
    category: 'feature_flags',
    description: 'Nombre maximum de notifications globales sponsorisées diffusées par 24h (toutes boutiques confondues).',
    valueType: 'number',
    defaultValue: 5,
    isPublic: false
  },
  guest_checkout_sms_enabled: {
    category: 'security',
    description: 'Proposer le SMS en plus de l’e-mail pour les commandes invité et leur suivi.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  allow_guest_checkout: {
    category: 'feature_flags',
    description: 'Autoriser les commandes invité.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: false
  },
  maintenance_mode: {
    category: 'security',
    description: 'Maintenance globale: bloque les routes utilisateurs.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  maintenance_message: {
    category: 'security',
    description: 'Message affiché pendant la maintenance.',
    valueType: 'string',
    defaultValue: 'Maintenance en cours. Merci de réessayer plus tard.',
    isPublic: true,
    maxLength: 200
  },
  max_image_upload: {
    category: 'security',
    description: 'Nombre max d’images par upload.',
    valueType: 'number',
    defaultValue: 5,
    isPublic: true,
    min: 1,
    max: 20
  },
  max_cart_items: {
    category: 'security',
    description: 'Nombre max de produits dans le panier.',
    valueType: 'number',
    defaultValue: 50,
    isPublic: false,
    min: 1,
    max: 500
  },
  max_login_attempts: {
    category: 'security',
    description: 'Nombre max de tentatives de connexion.',
    valueType: 'number',
    defaultValue: 10,
    isPublic: false,
    min: 3,
    max: 50
  },
  login_lockout_minutes: {
    category: 'security',
    description: 'Durée de verrouillage temporaire (minutes) après trop de tentatives de connexion échouées.',
    valueType: 'number',
    defaultValue: 15,
    isPublic: false,
    min: 1,
    max: 1440
  },
  password_strength_level: {
    category: 'security',
    description: 'Niveau de complexité mot de passe (low|medium|high).',
    valueType: 'string',
    defaultValue: 'medium',
    isPublic: false,
    allowedValues: ['low', 'medium', 'high']
  },
  jwt_expiration_minutes: {
    category: 'security',
    description: 'Durée de validité JWT en minutes (référence admin).',
    valueType: 'number',
    defaultValue: 60 * 24,
    isPublic: false,
    min: 15,
    max: 60 * 24 * 30
  },
  otp_expiration_minutes: {
    category: 'security',
    description: 'Durée de validité OTP (minutes).',
    valueType: 'number',
    defaultValue: 15,
    isPublic: false,
    min: 1,
    max: 120
  },
  rate_limit_per_minute: {
    category: 'security',
    description: 'Limite indicative de requêtes par minute.',
    valueType: 'number',
    defaultValue: 120,
    isPublic: false,
    min: 30,
    max: 5000
  },
  api_rate_limit_max: {
    category: 'security',
    description: 'Nombre max de requêtes sur la fenêtre API globale.',
    valueType: 'number',
    defaultValue: 3000,
    isPublic: false,
    min: 100,
    max: 100000
  },
  rate_limit_window_minutes: {
    category: 'security',
    description: 'Durée de la fenêtre de rate limiting global (minutes).',
    valueType: 'number',
    defaultValue: 15,
    isPublic: false,
    min: 1,
    max: 120
  },
  shop_location_verified_accuracy_max_m: {
    category: 'security',
    description: 'Précision GPS max (mètres) pour marquer une position boutique comme vérifiée.',
    valueType: 'number',
    defaultValue: 150,
    isPublic: false,
    min: 10,
    max: 1000
  },
  shop_location_review_score_threshold: {
    category: 'security',
    description: 'Score de confiance minimum avant revue admin obligatoire.',
    valueType: 'number',
    defaultValue: 60,
    isPublic: false,
    min: 1,
    max: 100
  },
  shop_location_jump_review_km: {
    category: 'security',
    description: 'Distance (km) déclenchant une revue admin de la localisation boutique.',
    valueType: 'number',
    defaultValue: 30,
    isPublic: false,
    min: 1,
    max: 5000
  },
  shop_location_updates_24h_limit: {
    category: 'security',
    description: 'Nombre max de mises à jour localisation boutique sur 24h avant revue.',
    valueType: 'number',
    defaultValue: 5,
    isPublic: false,
    min: 1,
    max: 100
  },
  shop_location_history_limit: {
    category: 'security',
    description: 'Nombre max d’entrées conservées dans l’historique de localisation boutique.',
    valueType: 'number',
    defaultValue: 20,
    isPublic: false,
    min: 1,
    max: 200
  },
  registration_phone_cg_only: {
    category: 'security',
    description:
      'Limiter l’inscription aux numéros République du Congo (+242) uniquement.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false
  },
  registration_sms_verification_required: {
    category: 'security',
    description:
      'Exiger la vérification du numéro par code SMS à l’inscription. Désactivez temporairement si le fournisseur SMS est indisponible ou coûteux — le compte est alors créé avec un téléphone non vérifié.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_selling: {
    category: 'role_limits',
    description: 'Active ou désactive la fonction Vendre / publication de nouvelles annonces.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_shop_conversion: {
    category: 'role_limits',
    description: 'Active ou désactive les demandes Devenir Boutique.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  shop_creation_limit_count: {
    category: 'role_limits',
    description: 'Nombre maximum de boutiques pouvant être créées sur la période configurée.',
    valueType: 'number',
    defaultValue: 100,
    isPublic: false,
    min: 0,
    max: 100000
  },
  shop_creation_limit_period_days: {
    category: 'role_limits',
    description: 'Fenêtre de temps en jours utilisée pour limiter les créations de boutiques.',
    valueType: 'number',
    defaultValue: 30,
    isPublic: false,
    min: 1,
    max: 3650
  },
  seller_max_product_limit: {
    category: 'role_limits',
    description: 'Nombre max de produits qu’une boutique peut publier.',
    valueType: 'number',
    defaultValue: 200,
    isPublic: true,
    min: 0,
    max: 100000
  },
  user_max_product_limit: {
    category: 'role_limits',
    description: 'Nombre max de produits qu’un utilisateur simple peut publier.',
    valueType: 'number',
    defaultValue: 20,
    isPublic: true,
    min: 0,
    max: 100000
  },
  user_max_cart_limit: {
    category: 'role_limits',
    description: 'Nombre max d’articles panier pour un client.',
    valueType: 'number',
    defaultValue: 50,
    isPublic: false,
    min: 1,
    max: 500
  },
  founder_override_mode: {
    category: 'founder',
    description: 'Mode override fondateur (expérimental).',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: false,
    hidden: true
  },
  ui_primary_color: {
    category: 'ui',
    description: 'Couleur primaire UI (hex).',
    valueType: 'string',
    defaultValue: '#171717',
    isPublic: true
  },
  ui_banner_message: {
    category: 'ui',
    description: 'Bannière annonce globale.',
    valueType: 'string',
    defaultValue: '',
    isPublic: true,
    maxLength: 240
  },
  ui_announcement_text: {
    category: 'ui',
    description: 'Texte d’annonce homepage.',
    valueType: 'string',
    defaultValue: '',
    isPublic: true,
    maxLength: 240
  },
  app_name: {
    category: 'ui',
    description: 'Nom de l’application marketplace.',
    valueType: 'string',
    defaultValue: 'HDMarket',
    isPublic: true,
    maxLength: 60
  },
  footer_text: {
    category: 'ui',
    description: 'Texte footer global.',
    valueType: 'string',
    defaultValue: 'HDMarket',
    isPublic: true,
    maxLength: 120
  },
  map_provider: {
    category: 'ui',
    description: 'Fournisseur cartographique public (osm|google).',
    valueType: 'string',
    defaultValue: 'osm',
    isPublic: true,
    allowedValues: ['osm', 'google']
  },
  enable_long_press_image_preview: {
    category: 'ui',
    description: 'Activer l’aperçu image via appui long sur les cartes produit.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_voice_search: {
    category: 'search',
    description: 'Activer la recherche vocale (microphone dans la barre de recherche).',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  enable_image_search: {
    category: 'search',
    description: 'Activer la recherche par image (photo → produits visuellement similaires).',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  enable_product_card_image_carousel: {
    category: 'product_cards',
    description: 'Active l’aperçu multi-images sur les cartes produit.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_product_card_image_swipe: {
    category: 'product_cards',
    description: 'Autorise le swipe tactile et le glisser à la souris dans les cartes produit.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_product_card_auto_preview: {
    category: 'product_cards',
    description: 'Affiche automatiquement la deuxième photo puis revient à la première.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  enable_product_card_image_counter: {
    category: 'product_cards',
    description: 'Affiche le compteur de photos sur les galeries de cartes produit.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  enable_product_card_thumbnail_preview: {
    category: 'product_cards',
    description: 'Active la bande de miniatures au survol ou à l’appui long.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  product_card_gallery_animation_speed_ms: {
    category: 'product_cards',
    description: 'Durée de l’animation de changement de photo, en millisecondes.',
    valueType: 'number',
    defaultValue: 360,
    isPublic: true,
    min: 160,
    max: 800
  },
  product_card_gallery_lazy_load_distance_px: {
    category: 'product_cards',
    description: 'Distance avant le viewport à laquelle la première photo peut être chargée.',
    valueType: 'number',
    defaultValue: 400,
    isPublic: true,
    min: 0,
    max: 1600
  },
  product_card_gallery_default_mode: {
    category: 'product_cards',
    description: 'Mode multi-images par défaut : swipe, photos empilées ou miniatures.',
    valueType: 'string',
    defaultValue: 'swipe',
    isPublic: true,
    allowedValues: ['swipe', 'stacked', 'thumbnail']
  },
  product_card_gallery_max_preload: {
    category: 'product_cards',
    description: 'Nombre maximum de prochaines photos plein format préchargées.',
    valueType: 'number',
    defaultValue: 1,
    isPublic: true,
    min: 0,
    max: 1
  },
  product_video_max_duration_seconds: {
    category: 'product_videos',
    description: 'Durée maximale d’une vidéo produit, en secondes.',
    valueType: 'number',
    defaultValue: 60,
    isPublic: true,
    min: 10,
    max: 180
  },
  product_video_max_uploads_per_product: {
    category: 'product_videos',
    description: 'Nombre maximum de vidéos courtes par produit.',
    valueType: 'number',
    defaultValue: 5,
    legacyDefaultValues: [1],
    isPublic: true,
    min: 1,
    max: 12
  },
  product_video_preload_count: {
    category: 'product_videos',
    description: 'Nombre de prochaines vidéos préparées par le lecteur.',
    valueType: 'number',
    defaultValue: 1,
    isPublic: true,
    min: 0,
    max: 2
  },
  product_video_require_moderation: {
    category: 'product_videos',
    description: 'Place les nouvelles vidéos en attente de modération.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: false
  },
  product_video_autoplay_enabled: {
    category: 'product_videos',
    description: 'Active la lecture automatique silencieuse du flux.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  product_video_default_muted: {
    category: 'product_videos',
    description: 'Démarre les vidéos sans son.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  product_video_sponsored_frequency: {
    category: 'product_videos',
    description: 'Intervalle minimum entre deux vidéos sponsorisées.',
    valueType: 'number',
    defaultValue: 8,
    isPublic: true,
    min: 3,
    max: 30
  },

  // Backward-compatible legacy keys currently used in existing business logic.
  commissionRate: {
    category: 'legacy',
    description: 'Legacy mirror of commission_rate.',
    valueType: 'number',
    defaultValue: 3,
    isPublic: false,
    hidden: true
  },
  boostEnabled: {
    category: 'legacy',
    description: 'Legacy mirror of enable_boost.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: false,
    hidden: true
  },
  installmentMinPercent: {
    category: 'legacy',
    description: 'Legacy installment minimum percent.',
    valueType: 'number',
    defaultValue: 25,
    isPublic: false,
    hidden: true
  },
  installmentMaxDuration: {
    category: 'legacy',
    description: 'Legacy installment max duration.',
    valueType: 'number',
    defaultValue: 90,
    isPublic: false,
    hidden: true
  },
  shopConversionAmount: {
    category: 'legacy',
    description: 'Legacy shop conversion amount.',
    valueType: 'number',
    defaultValue: 50000,
    isPublic: false,
    hidden: true
  },
  analyticsViewWeight: {
    category: 'legacy',
    description: 'Legacy analytics view weight.',
    valueType: 'number',
    defaultValue: 0.1,
    isPublic: false,
    hidden: true
  },
  analyticsConversionWeight: {
    category: 'legacy',
    description: 'Legacy analytics conversion weight.',
    valueType: 'number',
    defaultValue: 2,
    isPublic: false,
    hidden: true
  },
  analyticsRevenueWeight: {
    category: 'legacy',
    description: 'Legacy analytics revenue weight.',
    valueType: 'number',
    defaultValue: 0.001,
    isPublic: false,
    hidden: true
  },
  analyticsRefundPenalty: {
    category: 'legacy',
    description: 'Legacy analytics refund penalty.',
    valueType: 'number',
    defaultValue: 5,
    isPublic: false,
    hidden: true
  },
  disputeWindowHours: {
    category: 'legacy',
    description: 'Legacy dispute window hours.',
    valueType: 'number',
    defaultValue: 72,
    isPublic: false,
    hidden: true
  },
  deliveryOTPExpirationMinutes: {
    category: 'legacy',
    description: 'Legacy delivery OTP expiration.',
    valueType: 'number',
    defaultValue: 15,
    isPublic: false,
    hidden: true
  },
  maxDisputesPerMonth: {
    category: 'legacy',
    description: 'Legacy monthly dispute cap.',
    valueType: 'number',
    defaultValue: 5,
    isPublic: false,
    hidden: true
  },
  maxUploadImages: {
    category: 'legacy',
    description: 'Legacy max upload images.',
    valueType: 'number',
    defaultValue: 5,
    isPublic: false,
    hidden: true
  },

  // ── HDPoints buyer rewards (Taobao gap analysis B.2) ──────
  enable_reward_points: {
    category: 'engagement',
    description: 'Activer le programme de points fidélité HDPoints (achats, avis, Q&A, check-in).',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  reward_points_per_1000_xaf: {
    category: 'engagement',
    description: 'Points HDPoints gagnés par tranche de 1000 XAF dépensée (commande livrée).',
    valueType: 'number',
    defaultValue: 10,
    isPublic: true
  },
  reward_points_checkin_base: {
    category: 'engagement',
    description: 'Points HDPoints gagnés pour le check-in quotidien (avant bonus de série).',
    valueType: 'number',
    defaultValue: 5,
    isPublic: true
  },
  reward_points_checkin_streak_bonus: {
    category: 'engagement',
    description: 'Points HDPoints bonus par jour de série de check-in consécutive (plafonné à 7 jours).',
    valueType: 'number',
    defaultValue: 2,
    isPublic: true
  },
  reward_points_review: {
    category: 'engagement',
    description: 'Points HDPoints gagnés pour un avis produit vérifié.',
    valueType: 'number',
    defaultValue: 20,
    isPublic: true
  },
  reward_points_qa_answer: {
    category: 'engagement',
    description: 'Points HDPoints gagnés pour une réponse à une question produit (vendeur ou acheteur vérifié).',
    valueType: 'number',
    defaultValue: 15,
    isPublic: true
  },
  reward_points_conversion_xaf: {
    category: 'engagement',
    description: 'Valeur en XAF d’un point HDPoints à la conversion (utilisation au paiement).',
    valueType: 'number',
    defaultValue: 1,
    isPublic: true
  },
  reward_points_max_order_percent: {
    category: 'engagement',
    description: 'Pourcentage maximum du montant de la commande payable en points HDPoints.',
    valueType: 'number',
    defaultValue: 20,
    isPublic: true
  },

  // ── Referral program / parrainage (Taobao gap analysis B.3) ──
  enable_referral_program: {
    category: 'engagement',
    description: 'Activer le programme de parrainage (récompense au premier achat livré du filleul).',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  referral_reward_xaf: {
    category: 'engagement',
    description: 'Crédit portefeuille (XAF) versé au parrain ET au filleul à la première commande livrée du filleul.',
    valueType: 'number',
    defaultValue: 500,
    isPublic: true
  },

  // ── Group buying / achat groupé (Taobao gap analysis B.1) ──
  enable_group_buying: {
    category: 'engagement',
    description: 'Activer les achats groupés (prix débloqué quand N acheteurs rejoignent avant l’échéance).',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  group_buy_default_target_size: {
    category: 'engagement',
    description: 'Nombre d’acheteurs par défaut pour débloquer le prix groupé.',
    valueType: 'number',
    defaultValue: 3,
    isPublic: true
  },
  group_buy_default_duration_hours: {
    category: 'engagement',
    description: 'Durée par défaut (heures) avant expiration d’un achat groupé.',
    valueType: 'number',
    defaultValue: 24,
    isPublic: true
  },
  group_buy_discount_percent: {
    category: 'engagement',
    description: 'Remise (%) appliquée au prix groupé par rapport au prix individuel.',
    valueType: 'number',
    defaultValue: 20,
    isPublic: true
  },
  group_buy_max_active_per_product: {
    category: 'engagement',
    description: 'Nombre maximum d’achats groupés actifs simultanés par produit.',
    valueType: 'number',
    defaultValue: 5,
    isPublic: false
  },

  // ── Product Q&A (Taobao gap analysis B.4) ──
  enable_product_qa: {
    category: 'engagement',
    description: 'Activer les questions/réponses sur la fiche produit.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },

  // ── Parcel pickup / errand delivery (Lalamove-style, standalone from marketplace orders) ──
  enable_parcel_delivery: {
    category: 'delivery_platform',
    description: 'Activer la demande de livraison de colis (course/errand) indépendante des commandes.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  parcel_delivery_base_price: {
    category: 'delivery_platform',
    description: 'Prix de base (XAF) d’une course colis quand la distance GPS est connue.',
    valueType: 'number',
    defaultValue: 1000,
    isPublic: true
  },
  parcel_delivery_price_per_km: {
    category: 'delivery_platform',
    description: 'Prix (XAF) par kilomètre au-delà de la base, quand la distance GPS est connue.',
    valueType: 'number',
    defaultValue: 150,
    isPublic: true
  },
  parcel_delivery_min_price: {
    category: 'delivery_platform',
    description: 'Prix minimum (XAF) d’une course colis, quelle que soit la distance.',
    valueType: 'number',
    defaultValue: 1000,
    isPublic: true
  },
  parcel_delivery_same_commune_price: {
    category: 'delivery_platform',
    description: 'Prix forfaitaire (XAF) quand la distance GPS est inconnue et que le retrait/dépôt sont dans la même commune.',
    valueType: 'number',
    defaultValue: 1500,
    isPublic: true
  },
  parcel_delivery_cross_commune_price: {
    category: 'delivery_platform',
    description: 'Prix forfaitaire (XAF) quand la distance GPS est inconnue et que le retrait/dépôt sont dans des communes différentes.',
    valueType: 'number',
    defaultValue: 2500,
    isPublic: true
  },
  parcel_delivery_max_distance_km: {
    category: 'delivery_platform',
    description: 'Distance maximale (km) autorisée entre retrait et dépôt pour une course colis.',
    valueType: 'number',
    defaultValue: 30,
    isPublic: true
  },

  // ── Parcel pricing engine: general settings ────────────────────────────
  parcel_pricing_fuel_surcharge_percent: {
    category: 'delivery_platform',
    description: 'Majoration carburant (%) appliquée sur le prix courant de la course colis.',
    valueType: 'number',
    defaultValue: 0,
    isPublic: true
  },
  parcel_pricing_night_surcharge_percent: {
    category: 'delivery_platform',
    description: 'Majoration nuit (%) — 22h-5h par défaut, voir les règles Heures de pointe pour la fenêtre exacte.',
    valueType: 'number',
    defaultValue: 0,
    isPublic: true
  },
  parcel_pricing_weekend_surcharge_percent: {
    category: 'delivery_platform',
    description: 'Majoration week-end (%) appliquée le samedi et dimanche.',
    valueType: 'number',
    defaultValue: 0,
    isPublic: true
  },
  parcel_pricing_holiday_surcharge_percent: {
    category: 'delivery_platform',
    description: 'Majoration jour férié (%). Activée manuellement par l’admin les jours concernés.',
    valueType: 'number',
    defaultValue: 0,
    isPublic: true
  },
  parcel_pricing_holiday_active: {
    category: 'delivery_platform',
    description: 'Activer la majoration jour férié aujourd’hui.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  parcel_pricing_rain_surcharge_percent: {
    category: 'delivery_platform',
    description: 'Majoration intempéries (%). Activée manuellement par l’admin quand il pleut.',
    valueType: 'number',
    defaultValue: 0,
    isPublic: true
  },
  parcel_pricing_rain_active: {
    category: 'delivery_platform',
    description: 'Activer la majoration intempéries maintenant.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  parcel_pricing_waiting_fee_per_minute: {
    category: 'delivery_platform',
    description: 'Frais d’attente (XAF) par minute au-delà des minutes gratuites.',
    valueType: 'number',
    defaultValue: 0,
    isPublic: true
  },
  parcel_pricing_free_waiting_minutes: {
    category: 'delivery_platform',
    description: 'Minutes d’attente gratuites avant application des frais d’attente.',
    valueType: 'number',
    defaultValue: 5,
    isPublic: true
  },
  parcel_pricing_max_driver_adjustment_percent: {
    category: 'delivery_platform',
    description: 'Ajustement maximum (%) qu’un livreur peut demander sur le prix estimé d’une course.',
    valueType: 'number',
    defaultValue: 20,
    isPublic: true
  },
  parcel_delivery_platform_commission_percent: {
    category: 'delivery_platform',
    description: 'Commission (%) prélevée par la plateforme sur le prix de chaque course colis — le reste revient au livreur.',
    valueType: 'number',
    defaultValue: 15,
    isPublic: true
  },
  parcel_pricing_enable_surge: {
    category: 'delivery_platform',
    description: 'Activer la tarification dynamique (heures de pointe).',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  },
  parcel_pricing_enable_landmark: {
    category: 'delivery_platform',
    description: 'Activer la résolution de position par point de repère (landmark).',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  parcel_pricing_enable_gps: {
    category: 'delivery_platform',
    description: 'Activer la tarification par distance GPS quand les deux coordonnées sont connues.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  parcel_pricing_enable_commune: {
    category: 'delivery_platform',
    description: 'Activer le repli sur le centre de la commune quand GPS et landmark sont indisponibles.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  parcel_pricing_enable_location_resolver: {
    category: 'delivery_platform',
    description: 'Activer la cascade de résolution de position (GPS -> Landmark -> Commune -> Ville) au lieu du seul forfait commune/commune-croisée.',
    valueType: 'boolean',
    defaultValue: true,
    isPublic: true
  },
  parcel_pricing_enable_zone_matrix: {
    category: 'delivery_platform',
    description: 'Utiliser la matrice de prix zone à zone comme prix de base au lieu des forfaits même-commune/commune-différente.',
    valueType: 'boolean',
    defaultValue: false,
    isPublic: true
  }
});

export const RUNTIME_SETTING_ALIASES = Object.freeze({
  commissionRate: 'commission_rate',
  maxUploadImages: 'max_image_upload',
  boostEnabled: 'enable_boost',
  disputeWindowHours: 'dispute_window_hours',
  maxDisputesPerMonth: 'dispute_client_monthly_limit',
  deliveryOTPExpirationMinutes: 'otp_expiration_minutes',
  reviewReminderDelayHours: 'review_reminder_delay_hours',
  reviewReminderEnabled: 'review_reminder_enabled',
  reviewReminderMaxCount: 'review_reminder_max_count',
  shopProductUploadLimit: 'seller_max_product_limit',
  shop_product_upload_limit: 'seller_max_product_limit',
  userProductUploadLimit: 'user_max_product_limit',
  user_product_upload_limit: 'user_max_product_limit'
});

export const RUNTIME_SETTING_LEGACY_MIRRORS = Object.freeze({
  commission_rate: 'commissionRate',
  max_image_upload: 'maxUploadImages',
  enable_boost: 'boostEnabled',
  dispute_window_hours: 'disputeWindowHours',
  dispute_client_monthly_limit: 'maxDisputesPerMonth',
  otp_expiration_minutes: 'deliveryOTPExpirationMinutes',
  review_reminder_delay_hours: 'reviewReminderDelayHours',
  review_reminder_enabled: 'reviewReminderEnabled',
  review_reminder_max_count: 'reviewReminderMaxCount',
  review_reminder_after_hours: 'reviewReminderDelayHours'
});

export const FEATURE_FLAG_DEFAULTS = Object.freeze({
  enable_wholesale: {
    enabled: true,
    rolesAllowed: ['user', 'shop', 'admin', 'manager', 'founder'],
    rolloutPercentage: 100,
    description: 'Active les modules vente en gros.'
  },
  enable_founder_mode: {
    enabled: true,
    rolesAllowed: ['founder'],
    rolloutPercentage: 100,
    description: 'Débloque les options founder avancées.'
  },
  enable_seller_analytics: {
    enabled: true,
    rolesAllowed: ['shop', 'admin', 'manager', 'founder'],
    rolloutPercentage: 100,
    description: 'Analytics vendeur avancées.'
  },
  enable_advanced_chat: {
    enabled: true,
    rolesAllowed: ['user', 'shop', 'admin', 'manager', 'founder'],
    rolloutPercentage: 100,
    description: 'Expérience chat premium en temps réel.'
  },
  enable_ai_recommendations: {
    enabled: true,
    rolesAllowed: ['user', 'shop', 'admin', 'manager', 'founder'],
    rolloutPercentage: 100,
    description: 'Recommandations pilotées IA sur la page d\'accueil (déploiement 5% -> 25% -> 100% terminé — actif pour tous).'
  }
});

export const getRuntimeSettingMetadata = (key) => RUNTIME_SETTINGS_CATALOG[key] || null;

export const coerceSettingValue = (key, value) => {
  const metadata = getRuntimeSettingMetadata(key);
  if (!metadata) return value;

  if (metadata.valueType === 'boolean') {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      return ['true', '1', 'yes', 'oui', 'on'].includes(normalized);
    }
    return Boolean(value);
  }

  if (metadata.valueType === 'number') {
    return toNumber(value, toNumber(metadata.defaultValue, 0));
  }

  if (metadata.valueType === 'array') {
    return Array.isArray(value) ? value : [];
  }

  if (metadata.valueType === 'json') {
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    return {};
  }

  return String(value ?? metadata.defaultValue ?? '');
};

export const validateSettingValue = (key, value) => {
  const metadata = getRuntimeSettingMetadata(key);
  if (!metadata) {
    return { ok: false, message: `Unknown setting key: ${key}` };
  }

  const coerced = coerceSettingValue(key, value);

  if (key === 'app_information') {
    const allowedKeys = Object.keys(metadata.defaultValue || {});
    const normalized = Object.fromEntries(
      allowedKeys.map((field) => [field, String(coerced?.[field] ?? metadata.defaultValue?.[field] ?? '').trim()])
    );
    if (!normalized.appName || !normalized.companyName || !normalized.supportEmail) {
      return { ok: false, message: 'appName, companyName and supportEmail are required.' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.supportEmail)) {
      return { ok: false, message: 'supportEmail must be a valid email address.' };
    }
    if (normalized.legalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.legalEmail)) {
      return { ok: false, message: 'legalEmail must be a valid email address.' };
    }
    const urlFields = ['website', 'facebook', 'instagram', 'tiktok', 'youtube', 'linkedin'];
    for (const field of urlFields) {
      if (!normalized[field]) continue;
      try {
        const parsed = new URL(normalized[field]);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid protocol');
      } catch {
        return { ok: false, message: `${field} must be a valid HTTP(S) URL.` };
      }
    }
    const oversizedField = Object.entries(normalized).find(([, fieldValue]) => fieldValue.length > 1000);
    if (oversizedField) {
      return { ok: false, message: `${oversizedField[0]} length must be <= 1000.` };
    }
    return { ok: true, value: normalized, metadata };
  }

  if (metadata.valueType === 'number') {
    if (!Number.isFinite(Number(coerced))) {
      return { ok: false, message: `${key} must be a valid number.` };
    }
    const numericValue = Number(coerced);
    if (key.startsWith('image_edit_price_') && !Number.isInteger(numericValue)) return { ok: false, message: 'Le prix par photo doit être un nombre entier de FCFA.' };
    if (metadata.min !== undefined && numericValue < metadata.min) {
      return { ok: false, message: `${key} must be >= ${metadata.min}.` };
    }
    if (metadata.max !== undefined && numericValue > metadata.max) {
      return { ok: false, message: `${key} must be <= ${metadata.max}.` };
    }
  }

  if (metadata.allowedValues && !metadata.allowedValues.includes(coerced)) {
    return { ok: false, message: `${key} must be one of: ${metadata.allowedValues.join(', ')}.` };
  }

  if (metadata.maxLength && String(coerced || '').length > metadata.maxLength) {
    return { ok: false, message: `${key} length must be <= ${metadata.maxLength}.` };
  }

  return { ok: true, value: coerced, metadata };
};
