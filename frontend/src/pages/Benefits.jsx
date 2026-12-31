import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUturnLeftIcon, BellIcon, BoltIcon, BuildingStorefrontIcon, CalendarDaysIcon, ChartBarIcon, ChatBubbleLeftIcon, CheckBadgeIcon, CheckCircleIcon, ChevronRightIcon, ClockIcon, DevicePhoneMobileIcon, DocumentTextIcon, FilmIcon, GiftIcon, HashtagIcon, HeartIcon, LockClosedIcon, MapPinIcon, ReceiptPercentIcon, RocketLaunchIcon, QrCodeIcon, MagnifyingGlassIcon, ShieldCheckIcon, ShieldExclamationIcon, ShoppingBagIcon, ShoppingCartIcon, SparklesIcon, Square3Stack3DIcon, StarIcon, TicketIcon, TruckIcon, UsersIcon, WifiIcon } from '@heroicons/react/24/outline';
import { useAppSettings } from '../context/AppSettingsContext';
import useServiceAvailability from '../hooks/useServiceAvailability';

const SECTION_IDS = {
  app: 'application',
  shopping: 'achat-malin',
  videos: 'videos',
  payments: 'paiements',
  protection: 'protection',
  refunds: 'remboursements',
  delivery: 'livraison',
  trust: 'confiance',
  services: 'services',
  sellers: 'vendeurs',
  assistants: 'assistants-commerce',
  creation: 'creation-assistee'
};

const REFUND_STEPS = [
  {
    icon: DocumentTextIcon,
    title: 'Signalez le problème',
    description:
      'Ouvrez la commande concernée, demandez son annulation quand le bouton est disponible ou créez une réclamation avec vos justificatifs.'
  },
  {
    icon: ShieldCheckIcon,
    title: 'Le dossier est examiné',
    description:
      'Le vendeur et, si nécessaire, l’équipe HDMarket vérifient la commande, les échanges, les photos et la preuve de remise.'
  },
  {
    icon: ArrowUturnLeftIcon,
    title: 'PawaPay renvoie les fonds',
    description:
      'Après validation, le remboursement total ou partiel est envoyé vers le compte Mobile Money utilisé pour le paiement initial.'
  },
  {
    icon: CheckCircleIcon,
    title: 'Vous suivez la confirmation',
    description:
      'Le montant, la référence et le statut restent visibles dans le détail de la commande. Une notification vous informe du résultat.'
  }
];

function FeatureCard({ icon: Icon, title, benefit, steps, to, cta, highlight = false }) {
  return (
    <article className={`min-w-0 rounded-2xl border bg-white p-4 dark:bg-neutral-900 ${highlight ? "border-orange-300 dark:border-orange-800" : "border-gray-200 dark:border-neutral-800"}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#FFF0E4] text-[#e85d00]">
          <Icon aria-hidden="true" strokeWidth={2} className="h-[19px] w-[19px]" />
        </span>
        <div className="min-w-0 flex-1">
          {highlight && <p className="mb-1 text-xs font-bold text-orange-800 dark:text-orange-300">À découvrir</p>}
          <h3 className="text-base font-bold leading-snug text-gray-900 dark:text-white">{title}</h3>
          <p className="mt-1 text-sm leading-6 text-gray-600 dark:text-neutral-300">{benefit}</p>
        </div>
      </div>
      {Array.isArray(steps) && steps.length > 0 && (
        <div className="mt-3 rounded-xl bg-gray-50 p-3 dark:bg-neutral-950">
          <p className="text-[10px] font-black uppercase tracking-wide text-gray-400 dark:text-neutral-500">
            Comment faire
          </p>
          <ol className="mt-1.5 space-y-1.5">
            {steps.map((step, index) => (
              <li key={step} className="flex items-start gap-2 text-sm leading-5 text-gray-600 dark:text-neutral-300">
                <span className="mt-px flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-[#FFF0E4] text-[10px] font-black text-[#e85d00]">
                  {index + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </div>
      )}
      {to && (
        <Link
          to={to}
          className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-md text-sm font-semibold text-orange-800 dark:text-orange-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"
        >
          {cta || 'Essayer maintenant'}
          <ChevronRightIcon className="h-3.5 w-3.5" />
        </Link>
      )}
    </article>
  );
}

function SectionHeader({ id, eyebrow, title, subtitle }) {
  return (
    <div id={id} className="scroll-mt-[calc(env(safe-area-inset-top,0px)+9rem)] pt-8">
      <p className="text-[11px] font-black uppercase tracking-[0.14em] text-[#e85d00]">{eyebrow}</p>
      <h2 className="mt-1 text-xl font-black tracking-tight text-gray-900 dark:text-white">{title}</h2>
      {subtitle && <p className="mt-1 text-sm text-gray-500 dark:text-neutral-400">{subtitle}</p>}
    </div>
  );
}

export default function Benefits() {
  const { buyForMeEnabled, parcelDeliveryEnabled, payForOtherEnabled, fullPaymentFreeDeliveryEnabled: fullPaymentFreeDelivery } = useServiceAvailability();
  const { getRuntimeValue, isFeatureEnabled, settingsResolved } = useAppSettings();

  const isFlagOn = (key, fallback = false) =>
    ['true', '1', 'yes', 'on'].includes(String(getRuntimeValue(key, fallback)).trim().toLowerCase());

  const sellingEnabled = settingsResolved !== false && isFlagOn('enable_selling', true);
  const conversionEnabled = sellingEnabled && isFlagOn('enable_shop_conversion', true);
  const installmentsEnabled = settingsResolved !== false && isFeatureEnabled('enable_installments', { defaultValue: true });
  const boostEnabled = settingsResolved !== false && isFeatureEnabled('enable_boost', { defaultValue: true });
  const guestCheckoutAvailable = isFlagOn('allow_guest_checkout', true); // Public configuration may omit this private flag; copy remains conditional.
  const wholesaleEnabled = isFlagOn('enable_wholesale');
  const groupBuyingEnabled = isFlagOn('enable_group_buying');
  const platformDeliveryEnabled = isFlagOn('enable_platform_delivery');
  const productVideosEnabled = isFeatureEnabled('product_videos', { defaultValue: false });
  const referralProgramEnabled = isFlagOn('enable_referral_program');
  const aiRecommendationsEnabled = isFeatureEnabled('enable_ai_recommendations', { defaultValue: false });
  // Registration is always available, even when optional services are disabled.
  const hasServicesSection = true;

  const navChips = useMemo(
    () =>
      [
        { id: SECTION_IDS.app, label: 'Application' },
        { id: SECTION_IDS.shopping, label: 'Acheter' },
        productVideosEnabled ? { id: SECTION_IDS.videos, label: 'Vidéos' } : null,
        { id: SECTION_IDS.payments, label: 'Paiements' },
        { id: SECTION_IDS.protection, label: 'Protection' },
        { id: SECTION_IDS.refunds, label: 'Remboursements' },
        { id: SECTION_IDS.delivery, label: 'Livraison' },
        { id: SECTION_IDS.trust, label: 'Confiance' },
        hasServicesSection ? { id: SECTION_IDS.services, label: 'Autres services' } : null,
        sellingEnabled ? { id: SECTION_IDS.sellers, label: 'Vendre' } : null,
        { id: SECTION_IDS.assistants, label: 'Assistants' },
        { id: 'recherche-ia', label: 'Recherche IA' },
        sellingEnabled ? { id: SECTION_IDS.creation, label: 'Studio photo' } : null
      ].filter(Boolean),
    [productVideosEnabled, hasServicesSection, sellingEnabled]
  );

  return (
    <div className="hd-commerce-shell min-h-screen bg-[#f5f5f5] pb-16 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <header className="border-b border-stone-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto max-w-4xl px-4 py-7 sm:px-6 sm:py-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-orange-800 dark:text-orange-300">Votre marché digital au Congo</p>
          <h1 className="mt-2 max-w-xl text-3xl font-black leading-tight tracking-tight sm:text-4xl">Pourquoi choisir HDMarket ?</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-stone-600 dark:text-neutral-300">Achetez auprès de boutiques locales, découvrez les offres réservées au web et choisissez comment recevoir vos produits. Vendez et gérez votre activité depuis votre téléphone.</p>
          <div className="mt-5 grid gap-2 sm:grid-cols-3">
            <Link to="/products" className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-orange-700 px-4 text-center text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"><ShoppingBagIcon aria-hidden="true" className="h-5 w-5 shrink-0" /> Explorer le catalogue</Link>
            <Link to="/installer-application" className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 text-center text-sm font-bold text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"><DevicePhoneMobileIcon aria-hidden="true" className="h-5 w-5 shrink-0" /> Installer HDMarket</Link>
            {sellingEnabled && <a href="#vendeurs" className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-stone-200 px-4 text-center text-sm font-bold dark:border-neutral-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"><BuildingStorefrontIcon aria-hidden="true" className="h-5 w-5 shrink-0" /> Découvrir l’espace vendeur</a>}
          </div>
          <section aria-label="Fonctionnalités à découvrir" className="mt-5 divide-y divide-stone-200 rounded-xl border border-stone-200 dark:divide-neutral-800 dark:border-neutral-800">
            {sellingEnabled && <a href="#programmation-annonces" className="flex min-h-14 items-center gap-3 p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600">
              <CalendarDaysIcon aria-hidden="true" className="h-6 w-6 shrink-0 text-orange-700 dark:text-orange-300" /><span className="min-w-0 flex-1"><strong className="block text-sm">Programmez vos annonces</strong><span className="block text-xs leading-5 text-stone-600 dark:text-neutral-300">Payez à l’avance et choisissez le jour de mise en ligne.</span></span><ChevronRightIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-stone-500" />
            </a>}
            <Link to="/products?onlineExclusive=true" className="flex min-h-14 items-center gap-3 p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"><ReceiptPercentIcon aria-hidden="true" className="h-6 w-6 shrink-0 text-orange-700 dark:text-orange-300" /><span className="min-w-0 flex-1"><strong className="block text-sm">Exclusivités en ligne</strong><span className="block text-xs leading-5 text-stone-600 dark:text-neutral-300">Découvrez les prix disponibles uniquement sur HDMarket.</span></span><ChevronRightIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-stone-500" /></Link>
            {productVideosEnabled && <Link to="/videos?view=grid" className="flex min-h-14 items-center gap-3 p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600"><FilmIcon aria-hidden="true" className="h-6 w-6 shrink-0 text-orange-700 dark:text-orange-300" /><span className="min-w-0 flex-1"><strong className="block text-sm">Toutes les vidéos en grille</strong><span className="block text-xs leading-5 text-stone-600 dark:text-neutral-300">Choisissez directement le produit à regarder.</span></span><ChevronRightIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-stone-500" /></Link>}
          </section>
        </div>
      </header>
      <nav aria-label="Rubriques des avantages" className="border-b border-stone-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-4xl flex-wrap gap-2">
          {navChips.map((chip) => (
            <a key={chip.id} href={`#${chip.id}`} className="inline-flex min-h-11 items-center rounded-lg border border-stone-200 px-3 text-xs font-semibold text-stone-700 hover:border-orange-300 hover:text-orange-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600 dark:border-neutral-700 dark:text-neutral-200">{chip.label}</a>
          ))}
        </div>
      </nav>

      <div className="mx-auto w-full max-w-4xl px-4 sm:px-6">
        <SectionHeader id={SECTION_IDS.app} eyebrow="Sur votre téléphone" title="HDMarket, comme une application" subtitle="Retrouvez votre marché directement sur votre écran d’accueil." />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <FeatureCard icon={DevicePhoneMobileIcon} title="Installez l’application sans passer par un store" benefit="Ajoutez HDMarket à votre écran d’accueil sur iPhone ou Android, sans passer par l’App Store ni le Play Store." steps={['Ouvrez le guide d’installation', 'Sur iPhone, ouvrez Safari et utilisez Sur l’écran d’accueil ; sur Android, suivez le bouton d’installation ou le menu de Chrome']} to="/installer-application" cta="Installer l’application" highlight />
          <FeatureCard icon={DocumentTextIcon} title="Un guide pour votre première commande" benefit="Suivez les étapes expliquées en français, avec des tutoriels vidéo pour commander, payer, récupérer un achat ou vendre." to="/guide" cta="Comment ça marche ?" />
        </div>
        {/* ── ACHAT MALIN ── */}
        <SectionHeader
          id={SECTION_IDS.shopping}
          eyebrow="Acheter"
          title="Achetez malin"
          subtitle="Trouvez le bon produit, comparez les prix et commandez à votre rythme."
        />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <FeatureCard icon={ReceiptPercentIcon} title="Exclusivités HDMarket" benefit="Retrouvez les offres réservées aux achats en ligne, avec le prix affiché directement, sans code promo pour bénéficier du prix exclusif." to="/products?onlineExclusive=true" cta="Voir les offres exclusives" highlight />
          {guestCheckoutAvailable && <FeatureCard icon={ShoppingCartIcon} title="Commander sans compte" benefit="Lorsque l’achat invité est proposé, commandez sans créer de compte. Vérifiez votre contact, consultez les frais et le total, puis gardez la référence envoyée par e-mail pour suivre votre commande." steps={['Ajoutez les produits au panier', 'Continuez sans compte et vérifiez votre contact', 'Choisissez retrait ou livraison, vérifiez le total et payez']} to="/guest/track" cta="Suivre une commande invitée" />}
          <FeatureCard icon={MagnifyingGlassIcon} title="Recherche plus simple" benefit="Trouvez des produits par catégorie ou mot-clé, avec ou sans accents : étagère et etagere donnent les mêmes résultats. Affinez ensuite votre sélection." to="/search" cta="Rechercher" />
          <FeatureCard
            icon={Square3Stack3DIcon}
            title="Variantes en photo"
            benefit="Chaque couleur ou taille a sa propre photo et son propre prix : vous voyez exactement ce que vous commandez."
            steps={[
              'Ouvrez un produit',
              'Touchez une vignette sous la photo — l’image et le prix suivent',
              'Touchez « Tout » pour comparer toutes les options d’un coup'
            ]}
            to="/products"
            cta="Voir les produits"
          />
          {wholesaleEnabled && (
            <FeatureCard
              icon={ReceiptPercentIcon}
              title="Prix de gros dégressifs"
              benefit="Plus vous commandez, moins l’unité coûte. Le tarif de gros s’applique tout seul."
              steps={[
                'Repérez les paliers de prix sur la fiche produit',
                'Augmentez la quantité : la remise s’applique automatiquement'
              ]}
            />
          )}
          {groupBuyingEnabled && (
            <FeatureCard
              icon={UsersIcon}
              title="Achat groupé"
              benefit="Formez une équipe avec d’autres acheteurs pour débloquer un prix réduit pour tout le monde. Rejoindre est gratuit : rien n’est payé tant que l’équipe n’est pas complète."
              steps={[
                'Sur une fiche produit, touchez « Démarrer une équipe » — ou rejoignez une équipe en cours',
                'Partagez le lien (WhatsApp…) pour remplir l’équipe avant l’échéance',
                'Équipe complète : le prix groupé se débloque, chacun paie sa commande au tarif réduit',
                'Temps écoulé sans équipe complète ? Rien ne se passe — aucun paiement n’était engagé'
              ]}
              to="/products"
              cta="Explorer les produits"
            />
          )}
          <FeatureCard
            icon={BoltIcon}
            title="Ventes flash & bons plans"
            benefit="Des promotions limitées dans le temps et un classement des meilleures remises, mis à jour en continu."
            steps={['Consultez « Ventes flash » depuis l’accueil', 'Ajoutez au panier avant la fin du compte à rebours']}
            to="/flash-sales"
            cta="Voir les ventes flash"
          />
          <FeatureCard
            icon={HeartIcon}
            title="Favoris & historique"
            benefit="Gardez un œil sur les articles qui vous plaisent et retrouvez ce que vous avez consulté."
            steps={['Touchez le cœur ou faites un double appui sur la photo dans la fiche produit', 'Un nouveau double appui retire le favori', 'Retrouvez vos articles dans Favoris']}
            to="/favorites"
            cta="Mes favoris"
          />
        </div>

        {/* ── VIDÉOS ── */}
        {productVideosEnabled && (
          <>
            <SectionHeader
              id={SECTION_IDS.videos}
              eyebrow="Découvrir"
              title="HDMarket Videos"
              subtitle="Des vidéos courtes pour voir les produits en situation, comme sur vos réseaux préférés."
            />
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <FeatureCard
                icon={FilmIcon}
                title="Un fil de vidéos produits"
                benefit="Faites défiler des vidéos courtes publiées par les boutiques : le produit en vrai, ses détails et son prix, sans quitter le fil."
                steps={['Ouvrez « Vidéos » depuis le menu ou le pied de page', 'Faites défiler : la lecture est automatique et adaptée à votre connexion']}
                to="/videos"
                cta="Regarder les vidéos"
              />
              <FeatureCard icon={Square3Stack3DIcon} title="Toutes les vidéos en grille" benefit="Parcourez les miniatures et choisissez directement une vidéo, sans faire défiler tout le fil. Revenez à la grille ou au lecteur selon votre préférence." to="/videos?view=grid" cta="Ouvrir la grille vidéo" highlight />
              <FeatureCard
                icon={ShoppingCartIcon}
                title="Achetez sans quitter la vidéo"
                benefit="Un produit vous plaît ? Ajoutez-le au panier directement depuis la vidéo : si des options sont à choisir, elles s’ouvrent sur place et vous continuez à défiler."
                steps={['Touchez le panier sur la vidéo', 'Choisissez la taille ou la couleur si demandé', 'Le produit est ajouté, la lecture continue']}
              />
              <FeatureCard
                icon={HashtagIcon}
                title="Hashtags, likes et commentaires"
                benefit="Touchez un hashtag pour voir toutes les vidéos du même thème. Likez, commentez et enregistrez celles que vous voulez retrouver."
                steps={['Touchez un #hashtag sous une vidéo', 'Retrouvez vos vidéos enregistrées dans votre profil — elles se relisent à tout moment']}
                to="/profile/saved-videos"
                cta="Mes vidéos enregistrées"
              />
              <FeatureCard
                icon={BellIcon}
                title="Restez informé"
                benefit="Quand vous commandez ou enregistrez depuis une vidéo, une notification confirme l’action et vous tient au courant de la suite."
              />
            </div>
          </>
        )}

        {/* ── PAIEMENTS ── */}
        <SectionHeader
          id={SECTION_IDS.payments}
          eyebrow="Payer"
          title="Payez à votre façon"
          subtitle="Les options disponibles dépendent du produit, du service actif et de votre commande."
        />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <FeatureCard
            icon={ShieldCheckIcon}
            title="Mobile Money vérifié"
            benefit="Payez avec MTN MoMo ou Airtel Money via PawaPay : la confirmation est automatique, sans preuve ni code transaction à recopier."
            steps={[
              'Choisissez votre réseau au moment de payer',
              'Confirmez la demande sur votre téléphone',
              'Attendez la confirmation du paiement avant de réessayer'
            ]}
          />
          {installmentsEnabled && <FeatureCard
            icon={CalendarDaysIcon}
            title="Paiement par tranches"
            benefit="Sur les offres et commandes éligibles, étalez vos achats en plusieurs versements. Le premier versement, les échéances et les conditions s’affichent avant confirmation."
            steps={[
              'Choisissez un produit éligible au paiement en tranches',
              'Consultez le montant initial et les conditions éventuelles',
              'Versez la première tranche et suivez vos échéances'
            ]}
            to="/products?installmentOnly=true"
            cta="Voir les offres en tranches"
          />}
          {payForOtherEnabled && (
            <FeatureCard
              icon={UsersIcon}
              title="Faire payer par un proche"
              benefit="Vous choisissez vos articles et un proche inscrit sur HDMarket règle votre commande à distance, si cette option est proposée."
              steps={[
                'Au paiement, choisissez « Un proche paie »',
                'Renseignez son numéro et envoyez la demande',
                'Votre proche accepte, puis règle la commande'
              ]}
            />
          )}
          <FeatureCard
            icon={TicketIcon}
            title="Codes promo"
            benefit="Les vendeurs et HDMarket publient des codes de réduction à saisir au moment de payer."
            steps={['Copiez le code promo', 'Collez-le dans le champ dédié au paiement']}
          />
          {fullPaymentFreeDelivery && (
            <FeatureCard
              icon={CheckBadgeIcon}
              title="Comptant récompensé"
              benefit="Payez la totalité d’un coup et profitez d’avantages comme la livraison offerte sur les commandes éligibles."
            />
          )}
        </div>

        {/* ── PROTECTION (ESCROW) ── */}
        <SectionHeader
          id={SECTION_IDS.protection}
          eyebrow="Être protégé"
          title="Votre argent, protégé jusqu’à la réception"
          subtitle="Pour les paiements en ligne concernés, HDMarket conserve la somme jusqu’à la remise et selon les conditions de libération."
        />
        <section className="mt-4 overflow-hidden rounded-2xl border border-sky-100 bg-white dark:border-sky-950/60 dark:bg-neutral-900">
          <div className="border-b border-sky-100 bg-sky-50 p-4 dark:border-sky-950/60 dark:bg-sky-950/20">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white">
                <LockClosedIcon strokeWidth={2.3} className="h-[21px] w-[21px]" />
              </span>
              <div>
                <h3 className="text-base font-black text-gray-900 dark:text-white">
                  Protection HDMarket
                </h3>
                <p className="mt-1 text-sm text-gray-600 dark:text-neutral-300">
                  La part payée en ligne peut rester protégée jusqu’à la réception, selon le mode de paiement et les conditions de votre commande. Ne confirmez la réception qu’après avoir effectivement récupéré votre produit.
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-0 sm:grid-cols-2">
            {[
              {
                icon: TruckIcon,
                title: 'Le vendeur livre ou prépare le retrait',
                description:
                  'Une fois la commande remise ou prête en boutique, le vendeur la marque comme « Livrée » ou « Récupérée ». Vous êtes averti aussitôt.'
              },
              {
                icon: CheckCircleIcon,
                title: 'Vous confirmez, ou vous signalez',
                description:
                  'Touchez « Confirmer la réception » si tout va bien — les fonds sont libérés au vendeur immédiatement. Un problème ? Signalez-le avant la libération.'
              },
              {
                icon: ClockIcon,
                title: 'Libération automatique',
                description:
                  'Si vous ne réagissez pas, un compte à rebours (visible dans la commande) libère les fonds tout seul après un court délai — pas besoin d’agir si tout va bien.'
              },
              {
                icon: ShieldExclamationIcon,
                title: 'Litige = fonds bloqués',
                description:
                  'Un problème signalé bloque immédiatement le versement au vendeur. Rien ne bouge tant que le dossier n’est pas résolu.'
              }
            ].map(({ icon: Icon, title, description }, index) => (
              <div
                key={title}
                className="relative border-b border-gray-100 p-4 last:border-b-0 sm:[&:nth-child(odd)]:border-r sm:[&:nth-last-child(-n+2)]:border-b-0 dark:border-neutral-800"
              >
                <div className="flex items-start gap-3">
                  <span className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                    <Icon strokeWidth={2.2} className="h-[17px] w-[17px]" />
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-sky-600 text-[9px] font-black text-white">
                      {index + 1}
                    </span>
                  </span>
                  <div>
                    <h4 className="text-sm font-black text-gray-900 dark:text-white">{title}</h4>
                    <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-neutral-300">
                      {description}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="m-4 rounded-xl bg-gray-50 p-3 dark:bg-neutral-950">
            <div className="flex items-start gap-2">
              <ShieldCheckIcon className="mt-0.5 flex-shrink-0 text-sky-600 h-[17px] w-[17px]" />
              <p className="text-xs leading-relaxed text-gray-600 dark:text-neutral-300">
                <strong className="text-gray-900 dark:text-white">Le délai est réglé par HDMarket</strong>, pas
                par le vendeur. En cas de paiement partiel, seule la part payée en ligne est couverte par ce mécanisme ; le montant restant et les modalités de remise figurent dans votre commande.
              </p>
            </div>
          </div>
        </section>

        {/* ── REMBOURSEMENTS ── */}
        <SectionHeader
          id={SECTION_IDS.refunds}
          eyebrow="Être remboursé"
          title="Comment fonctionne un remboursement ?"
          subtitle="Une procédure suivie, du signalement jusqu’au retour des fonds."
        />
        <section className="mt-4 overflow-hidden rounded-2xl border border-orange-100 bg-white dark:border-orange-950/60 dark:bg-neutral-900">
          <div className="border-b border-orange-100 bg-[#FFF8F2] p-4 dark:border-orange-950/60 dark:bg-orange-950/20">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-[#e85d00] text-white">
                <ArrowUturnLeftIcon strokeWidth={2.3} className="h-[21px] w-[21px]" />
              </span>
              <div>
                <h3 className="text-base font-black text-gray-900 dark:text-white">
                  Votre remboursement reste traçable
                </h3>
                <p className="mt-1 text-sm text-gray-600 dark:text-neutral-300">
                  Pour une commande payée avec PawaPay, aucun numéro de compte différent n’est
                  demandé : les fonds repartent vers le moyen de paiement Mobile Money d’origine.
                </p>
              </div>
            </div>
          </div>

          <ol className="grid gap-0 sm:grid-cols-2">
            {REFUND_STEPS.map(({ icon: Icon, title, description }, index) => (
              <li
                key={title}
                className="relative border-b border-gray-100 p-4 last:border-b-0 sm:[&:nth-child(odd)]:border-r sm:[&:nth-last-child(-n+2)]:border-b-0 dark:border-neutral-800"
              >
                <div className="flex items-start gap-3">
                  <span className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#FFF0E4] text-[#e85d00]">
                    <Icon strokeWidth={2.2} className="h-[17px] w-[17px]" />
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#e85d00] text-[9px] font-black text-white">
                      {index + 1}
                    </span>
                  </span>
                  <div>
                    <h4 className="text-sm font-black text-gray-900 dark:text-white">{title}</h4>
                    <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-neutral-300">
                      {description}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ol>

          <div className="m-4 rounded-xl bg-gray-50 p-3 dark:bg-neutral-950">
            <div className="flex items-start gap-2">
              <ClockIcon className="mt-0.5 flex-shrink-0 text-[#e85d00] h-[17px] w-[17px]" />
              <div>
                <p className="text-xs font-black text-gray-900 dark:text-white">
                  Les statuts à connaître
                </p>
                <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-neutral-300">
                  <strong>En cours</strong> : PawaPay traite le retour.{' '}
                  <strong>Confirmé</strong> : le remboursement est terminé.{' '}
                  <strong>Échec</strong> : l’assistance a été alertée et une intervention est
                  nécessaire. Le délai dépend de l’opérateur Mobile Money.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-gray-100 p-4 sm:flex-row dark:border-neutral-800">
            <Link
              to="/reclamations"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#e85d00] px-4 text-sm font-black text-white transition active:scale-[0.98]"
            >
              Ouvrir une réclamation
              <ChevronRightIcon className="h-4 w-4" />
            </Link>
            <Link
              to="/retours-remboursements"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 px-4 text-sm font-black text-gray-700 transition hover:border-orange-200 hover:text-[#e85d00] active:scale-[0.98] dark:border-neutral-700 dark:text-neutral-200"
            >
              Lire les conditions
              <ChevronRightIcon className="h-4 w-4" />
            </Link>
          </div>
        </section>

        {/* ── LIVRAISON ── */}
        <SectionHeader
          id={SECTION_IDS.delivery}
          eyebrow="Recevoir"
          title="Livraison suivie, ou retrait en boutique"
          subtitle="Vous décidez comment récupérer vos achats — et vous voyez tout."
        />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <FeatureCard
            icon={TruckIcon}
            title="Livraison ou retrait"
            benefit="Choisissez la livraison ou le retrait selon les options disponibles. Consultez les frais et le total avant de confirmer; pour un retrait, attendez la confirmation de disponibilité avant de vous déplacer."
            steps={['Au paiement, choisissez « Livraison » ou « Retrait en boutique »']}
          />
          {platformDeliveryEnabled && (
            <FeatureCard
              icon={MapPinIcon}
              title="Suivi en temps réel"
              benefit="Pour les livraisons suivies par HDMarket, consultez les étapes de la course et la position du livreur lorsqu’elle est disponible."
              steps={['Ouvrez le détail de votre commande', 'Touchez le suivi pour voir la position du livreur']}
            />
          )}
          <FeatureCard
            icon={ChatBubbleLeftIcon}
            title="Chat de commande & WhatsApp"
            benefit="Discutez depuis une commande ou, si le vendeur propose ce contact, ouvrez WhatsApp depuis la fiche produit. Pour bénéficier des protections de HDMarket, privilégiez le paiement dans l’application."
            steps={['Dans une commande, ouvrez la conversation', 'Posez vos questions, photos à l’appui']}
          />
          <FeatureCard
            icon={BuildingStorefrontIcon}
            title="Boutiques « livraison offerte »"
            benefit="Une sélection de boutiques qui prennent la livraison en charge, réunies au même endroit."
            to="/shops/free-delivery"
            cta="Voir ces boutiques"
          />
        </div>

        {/* ── CONFIANCE ── */}
        <SectionHeader
          id={SECTION_IDS.trust}
          eyebrow="Acheter serein"
          title="Confiance & sécurité"
          subtitle="Des garde-fous à chaque étape, même hors connexion."
        />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <FeatureCard
            icon={CheckBadgeIcon}
            title="Boutiques vérifiées"
            benefit="Le badge « vérifié » signale les vendeurs contrôlés par HDMarket. Repérez-le avant d’acheter."
            to="/shops/verified"
            cta="Voir les boutiques vérifiées"
          />
          <FeatureCard
            icon={StarIcon}
            title="Avis d’achats vérifiés"
            benefit="Les avis vérifiés sont associés à un achat éligible, livré et réglé. Vous pouvez vous appuyer sur les retours de clients ayant réellement reçu les produits."
            steps={['Consultez les avis en bas de chaque fiche produit', 'Après réception, laissez le vôtre pour aider les autres']}
          />
          <FeatureCard
            icon={ShieldExclamationIcon}
            title="Alertes anti-arnaque dans le chat"
            benefit="Si un message vous demande de payer en dehors de HDMarket, une alerte apparaît directement dans la conversation pour vous rappeler de rester sur le paiement protégé de l’application."
          />
          <FeatureCard
            icon={ShieldCheckIcon}
            title="Réclamations traitées"
            benefit="Un souci avec une commande ? Ouvrez un litige : notre équipe suit le dossier jusqu’à sa résolution."
            steps={['Depuis la commande concernée, ouvrez une réclamation', 'Ajoutez photos et description', 'Suivez la réponse de l’équipe dans vos notifications']}
          />
          <FeatureCard
            icon={WifiIcon}
            title="Conçu pour les connexions lentes"
            benefit="Les données récemment consultées peuvent rester visibles pendant le chargement. Une connexion est nécessaire pour confirmer prix, stock et paiements; vérifiez le statut des opérations en attente."
          />
          <FeatureCard
            icon={BellIcon}
            title="Notifications à chaque étape"
            benefit="Paiement validé, commande expédiée, livreur en route : vous êtes prévenu en temps réel."
            to="/notifications"
            cta="Mes notifications"
          />
        </div>

        {/* ── AUTRES SERVICES ── */}
        {hasServicesSection && (
          <>
            <SectionHeader
              id={SECTION_IDS.services}
              eyebrow="Aller plus loin"
              title="Bien plus qu’un marketplace"
              subtitle="Des services pensés pour votre quotidien, au-delà de l’achat classique."
            />
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {referralProgramEnabled && (
                <FeatureCard
                  icon={GiftIcon}
                  title="Parrainage récompensé"
                  benefit="Invitez un proche avec votre code personnel : vous recevez chacun une récompense dès sa première commande livrée."
                  steps={[
                    'Partagez votre code ou votre lien depuis « Parrainage »',
                    'Votre filleul s’inscrit et commande',
                    'Récompense créditée dès la livraison confirmée'
                  ]}
                  to="/referrals"
                  cta="Mon programme de parrainage"
                />
              )}
              {parcelDeliveryEnabled && (
                <FeatureCard
                  icon={BoltIcon}
                  title="Envoyer un colis"
                  benefit="Besoin d’envoyer un document ou un paquet en ville ? Un livreur HDMarket récupère et livre, sans passer par un produit du catalogue."
                  steps={['Indiquez l’adresse de départ et d’arrivée', 'Un livreur est assigné et vous suivez la course', 'Suivez vos courses dans « Mes colis »']}
                  to="/parcels/new"
                  cta="Envoyer un colis"
                />
              )}
              {buyForMeEnabled && <FeatureCard
                icon={ShoppingBagIcon}
                title="Acheter pour moi"
                benefit="Pas le temps d’aller en boutique ? Décrivez ce qu’il vous faut : un livreur fait les achats à votre place et vous les apporte."
                steps={['Décrivez les articles et le magasin si vous en avez un', 'Un livreur achète et vous livre', 'Suivez la demande dans « Mes demandes »']}
                to="/buy-for-me"
                cta="Faire mes courses"
              />}
              {aiRecommendationsEnabled && (
                <FeatureCard
                  icon={SparklesIcon}
                  title="Suggestions personnalisées"
                  benefit="Une sélection « Pour vous », construite à partir de ce que vous consultez et achetez — pour découvrir sans chercher."
                  to="/suggestions"
                  cta="Voir mes suggestions"
                />
              )}
              <FeatureCard
                icon={DevicePhoneMobileIcon}
                title="Inscription en un instant"
                benefit="Renseignez vos coordonnées et confirmez votre adresse e-mail avec le code reçu. Une fois inscrit, retrouvez vos commandes, vos favoris et les conseils de bienvenue."
                to="/register"
                cta="Créer mon compte"
              />
            </div>
          </>
        )}

        {/* ── VENDEURS ── */}
        {sellingEnabled && <>
        <SectionHeader
          id={SECTION_IDS.sellers}
          eyebrow="Vendre"
          title="Et pour les vendeurs"
          subtitle="Publiez en tant que vendeur ou donnez une vitrine numérique à votre boutique physique."
        />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {conversionEnabled && <FeatureCard
            icon={BuildingStorefrontIcon}
            title="Transformez votre commerce en boutique en ligne"
            benefit="Vous avez déjà une boutique physique ? Présentez votre catalogue, vos coordonnées, votre logo et votre couverture en ligne. Demandez la conversion de votre compte et suivez sa validation."
            steps={['Connectez-vous et choisissez Devenir boutique', 'Complétez les informations de votre commerce', 'Après validation, partagez votre catalogue et publiez vos annonces']}
            to="/shop-conversion-request"
            cta="Devenir boutique"
            highlight
          />}
          <FeatureCard icon={ChartBarIcon} title="Votre espace vendeur" benefit="Un tableau de bord réunit annonces, commandes, statistiques, croissance et réglages. Retrouvez les actions à traiter sans chercher dans plusieurs menus." to="/seller" cta="Ouvrir l’espace vendeur" />
          <div id="programmation-annonces" className="min-w-0 scroll-mt-[calc(env(safe-area-inset-top,0px)+9rem)]">
            <FeatureCard icon={CalendarDaysIcon} title="Programmer une annonce" benefit="Préparez vos annonces jusqu’à 90 jours à l’avance et payez les frais de publication dès maintenant. Après validation du paiement et des conditions de mise en ligne, le serveur publie automatiquement à la date prévue, même si votre téléphone est éteint." steps={['À la dernière étape du formulaire, choisissez Programmer', 'Sélectionnez la date et l’heure, puis confirmez', 'Réglez les frais à l’avance : aucun second paiement si le prix reste inchangé', 'Consultez Programmées dans vos annonces pour modifier la date. Tant que le paiement n’est pas validé, l’annonce reste invisible.']} to="/seller/products?create=1" cta="Programmer ma prochaine annonce" highlight />
          </div>
          <FeatureCard icon={QrCodeIcon} title="Votre catalogue sur un QR code" benefit="Partagez le lien public de la boutique ou imprimez une carte A6 pour le comptoir. Vos clients scannent et consultent les produits depuis leur téléphone." steps={['Espace vendeur → Accueil ou Plus', 'Ouvrez QR boutique, choisissez la carte PDF, PNG ou le code QR seul', 'Imprimez ou partagez votre catalogue']} to="/seller" cta="Découvrir le QR boutique" />
          <FeatureCard icon={Square3Stack3DIcon} title="Préparez vos annonces sans tout recommencer" benefit="Créez en plusieurs étapes, retrouvez vos brouillons, sélectionnez la photo de couverture et poursuivez les envois de photos pendant la préparation. En cas d’interruption, récupérez les envois enregistrés lorsque possible." to="/seller/products?create=1" cta="Préparer une annonce" />
          <FeatureCard icon={UsersIcon} title="Travaillez avec un assistant boutique" benefit="Déléguez les tâches autorisées à un collaborateur de confiance, sans partager votre mot de passe." to="/seller/assistant" cta="Gérer mes accès" />
          <FeatureCard icon={TruckIcon} title="Gérez commandes, livraison et retrait" benefit="Suivez les commandes à préparer, les échanges et les confirmations de remise directement dans l’espace vendeur." to="/seller/orders" cta="Gérer mes commandes" />
          {productVideosEnabled && (
            <FeatureCard
              icon={FilmIcon}
              title="Vidéos produit pour les boutiques"
              benefit="Réservé aux boutiques : présentez vos produits sous plusieurs angles avec des vidéos courtes, puis suivez les vues et les ajouts au panier depuis votre studio."
              steps={[
                'Ouvrez « Mes vidéos produit » dans le menu',
                'Choisissez un produit et envoyez votre vidéo ; suivez son statut de publication',
                'Suivez ses performances dans le tableau de bord'
              ]}
              to="/seller/videos"
              cta="Mon studio vidéo"
            />
          )}
          {boostEnabled && <FeatureCard
            icon={RocketLaunchIcon}
            title="Boost de visibilité"
            benefit="Mettez en avant vos produits selon les offres de visibilité disponibles. Le prix et la durée sont affichés avant confirmation."
            steps={['Depuis votre produit, demandez un boost', 'Choisissez l’offre et réglez les frais ; suivez sa validation']}
            to="/seller/boosts" cta="Voir les boosts"
          />}
          <FeatureCard
            icon={ChartBarIcon}
            title="Statistiques de vente"
            benefit="Vues, ventes, conversions et meilleurs produits : pilotez votre activité avec les indicateurs disponibles pour votre boutique."
            to="/seller/analytics"
            cta="Voir les statistiques"
          />
          <FeatureCard
            icon={TicketIcon}
            title="Vos propres promos"
            benefit="Créez des codes promo et des offres exclusives en ligne. Les options de vente en volume et de paiement par tranches dépendent de l’activation et de l’éligibilité du produit."
            to="/seller/promo-codes"
            cta="Gérer mes promotions"
          />
        </div>
        <p className="mt-4 rounded-xl border border-stone-200 bg-white p-4 text-sm leading-6 text-stone-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">Les fonctionnalités, frais et conditions d’accès peuvent varier selon le type de compte et les services activés. <Link className="font-bold text-orange-800 underline dark:text-orange-300" to="/plans">Consulter les plans et tarifs à jour</Link>.</p>
        </>}

        <SectionHeader id="assistants-commerce" eyebrow="Une expérience accompagnée" title="Des assistants pour acheter et vendre" subtitle="Disponibles après activation, avec des quotas d’utilisation et une validation humaine des contenus." />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sellingEnabled && <FeatureCard icon={ChartBarIcon} title="Coach de vente" benefit="Analysez vos annonces et recevez des conseils vérifiables pour compléter les photos, les descriptions et mieux présenter vos produits." steps={['Ouvrez les statistiques de votre boutique', 'Demandez votre analyse et ouvrez les annonces à améliorer']} to="/seller/analytics" />}
          {sellingEnabled && <FeatureCard icon={SparklesIcon} title="Pack marketing à prix fixe" benefit="Une photo retouchée, deux bannières à exporter et des textes WhatsApp/Facebook. Vérifiez le tarif total avant le paiement; vos résultats sont conservés dans l’historique." steps={['Choisissez Pack marketing dans le studio ou le formulaire produit', 'Indiquez les caractéristiques réelles, vérifiez le prix et payez', 'Relisez les textes et téléchargez vos visuels']} to="/seller/image-edits" />}
          <FeatureCard icon={ShoppingBagIcon} title="Assistant shopping" benefit="Précisez votre besoin, budget et ville. Comparez les prix et options d’annonces réelles du catalogue sans frais pour l’acheteur." steps={['Ouvrez M’aider à choisir dans le catalogue', 'Affinez votre demande et consultez les fiches proposées']} to="/products" />
          <FeatureCard icon={Square3Stack3DIcon} title="Compléments utiles" benefit="Demandez des suggestions de la même boutique depuis un produit ou votre panier. La compatibilité reste à vérifier sur les fiches; aucune remise n’est inventée." steps={['Choisissez Proposer des compléments', 'Vérifiez les options avant d’ajouter un article']} to="/cart" />
          {sellingEnabled && <FeatureCard icon={ChatBubbleLeftIcon} title="Brouillons de réponses vendeur" benefit="Préparez une réponse avec le contexte autorisé de la commande. Seul le texte choisi est transmis; vous relisez et envoyez vous-même." steps={['Ouvrez une conversation dont vous êtes le vendeur', 'Copiez la question sans données personnelles', 'Corrigez puis insérez la réponse dans votre message']} to="/orders/messages" />}
        </div>

        <SectionHeader id="recherche-ia" eyebrow="Trouver plus facilement" title="Recherche par image et par voix" subtitle="L’IA vous aide à formuler votre recherche, puis HDMarket affiche les produits du catalogue." />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <FeatureCard icon={SparklesIcon} title="Reconnaître un article sur une photo" benefit="Cadrez l’objet et demandez à l’IA de proposer un mot-clé. Vérifiez-le, puis recherchez des articles de ce type et de couleurs proches. Disponible lorsque l’IA est activée." steps={['Touchez l’icône photo dans la recherche', 'Cadrez l’article et choisissez Identifier avec l’IA', 'Vérifiez le mot-clé puis appliquez les filtres']} to="/search" />
          <FeatureCard icon={ChatBubbleLeftIcon} title="Dites ce que vous cherchez" benefit="Dictez votre recherche ou utilisez la transcription IA. L’interprétation peut extraire un type de produit, un budget et l’état neuf ou occasion que vous demandez explicitement." steps={['Ouvrez le microphone et dictez votre demande', 'Utilisez Comprendre ma demande avec l’IA si nécessaire', 'Relisez la proposition et les critères avant de rechercher']} to="/search" />
        </div>

        {sellingEnabled && <>
        <SectionHeader id="creation-assistee" eyebrow="Créer vos annonces" title="Vos produits, mieux présentés" subtitle="Des outils gratuits de retouche et des assistants IA pour préparer vos annonces." />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <FeatureCard icon={SparklesIcon} title="Nom et description avec l’IA" benefit="Décrivez les caractéristiques réelles du produit : l’assistant propose un nom et une description en français. Disponible lorsque le service est activé." steps={['Ouvrez Assistant IA dans le formulaire produit', 'Ajoutez les informations utiles et générez une proposition', 'Relisez, corrigez et appliquez le nom, la description ou les deux']} to="/seller/products" cta="Préparer mon annonce" />
          <FeatureCard icon={Square3Stack3DIcon} title="Studio photo complet gratuit" benefit="Recadrez en carré ou en forme libre, ajustez la lumière, ajoutez du texte et préparez vos photos avant publication." steps={['Ouvrez Studio complet sous une photo', 'Modifiez votre image puis appliquez les retouches']} to="/seller/products" />
          <FeatureCard icon={CheckBadgeIcon} title="Retirer le fond gratuitement" benefit="Le détourage local retire le fond sur votre appareil. Le premier usage télécharge le modèle ; aucun paiement par photo n’est demandé pour cet outil." steps={['Dans Studio complet, choisissez Retirer le fond', 'Vérifiez les contours et conservez la transparence en PNG ou WebP']} />
          <FeatureCard icon={SparklesIcon} title="Retouches photo IA à la demande" benefit="Changez le fond, retirez un élément du décor, améliorez la lumière ou décrivez une retouche. Chaque demande porte sur une photo, au tarif affiché fixé par l’administration. Disponible après activation du service." steps={['Préparez la photo et vos instructions', 'Vérifiez le prix puis payez avec PawaPay', 'Après confirmation, lancez la retouche et vérifiez le résultat', 'En cas d’échec, réessayez la même demande sans repayer ou contactez le support']} to="/seller/image-edits" cta="Mes retouches IA" />
        </div>

        </>}
        {/* ── CTA FINAL ── */}
        <section className="mt-10 rounded-2xl bg-[#e85d00] p-6 text-center text-white shadow-sm">
          <h2 className="text-xl font-black tracking-tight">Prêt à essayer ?</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm font-medium text-white/85">
            Explorez le catalogue ou créez votre compte pour profiter des outils et suivre vos achats.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Link
              to="/register"
              className="inline-flex min-h-[44px] items-center rounded-full bg-white px-5 text-sm font-black text-[#e85d00] transition active:scale-95"
            >
              Créer un compte
            </Link>
            <Link
              to="/products"
              className="inline-flex min-h-[44px] items-center rounded-full border border-white/40 px-5 text-sm font-black text-white transition active:scale-95"
            >
              Explorer les produits
            </Link>
            {conversionEnabled && <Link to="/shop-conversion-request" className="inline-flex min-h-11 items-center rounded-full border border-white/60 px-5 text-sm font-bold text-white">Devenir boutique</Link>}
          </div>
        </section>
      </div>
    </div>
  );
}
