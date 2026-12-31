import React, { useContext, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftIcon, ArrowRightIcon, BookOpenIcon, BuildingStorefrontIcon, CalendarDaysIcon, QrCodeIcon,
  CheckCircleIcon, ChevronDownIcon, ChevronRightIcon, CreditCardIcon,
  DevicePhoneMobileIcon, FilmIcon, GiftIcon, MagnifyingGlassIcon,
  PlayIcon, PlusCircleIcon, QuestionMarkCircleIcon, ReceiptPercentIcon, ShieldCheckIcon,
  ShoppingBagIcon, ShoppingCartIcon, SparklesIcon, TruckIcon, UsersIcon
} from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import { useAppSettings } from '../context/AppSettingsContext';
import useServiceAvailability from '../hooks/useServiceAvailability';

const tabs = [
  { id: 'acheter', title: 'Acheter', icon: ShoppingBagIcon },
  { id: 'recevoir', title: 'Réception', icon: TruckIcon },
  { id: 'payer', title: 'Paiements', icon: CreditCardIcon },
  { id: 'decouvrir', title: 'Découvrir', icon: SparklesIcon },
  { id: 'vendre', title: 'Vendre', icon: PlusCircleIcon },
];

const buttonFocus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-neutral-950';
const card = 'rounded-2xl border border-stone-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900';
const descriptionClass = 'mt-1 text-sm leading-6 text-stone-600 dark:text-neutral-300';

const stepsFor = {
  acheter: [
    { icon: MagnifyingGlassIcon, title: 'Trouvez votre produit', text: 'Utilisez Rechercher, les catégories ou les onglets de l’accueil. Comparez les prix et les offres des boutiques.' },
    { icon: ShoppingBagIcon, title: 'Consultez la fiche', text: 'Regardez les photos, la description, le prix, les variantes et les options de réception proposées.' },
    { icon: ShoppingCartIcon, title: 'Ajoutez au panier', text: 'Choisissez la quantité et les variantes nécessaires. Vous pouvez aussi utiliser « Acheter maintenant ».' },
    { icon: CheckCircleIcon, title: 'Vérifiez et confirmez', text: 'Dans Panier, sélectionnez les articles, touchez Commander, choisissez la réception puis vérifiez le total avant de confirmer le paiement.' },
  ],
  guest: [
    { title: 'Commandez depuis le panier', text: 'Choisissez vos articles et poursuivez sans créer de compte.' },
    { title: 'Vérifiez votre contact', text: 'Renseignez votre nom, votre adresse e-mail et votre téléphone de contact, puis saisissez le code reçu par e-mail.' },
    { title: 'Choisissez la réception et payez', text: 'Vérifiez le montant final, acceptez les conditions de vente et continuez avec PawaPay.' },
    { title: 'Gardez votre référence', text: 'Conservez la référence de suivi envoyée par e-mail. Elle vous permettra de retrouver et suivre votre commande avec le même contact de vérification, même sans compte.' },
  ],
  pickup: [
    { title: 'Sélectionnez Retrait', text: 'À la commande, choisissez Retrait si le produit et la boutique le proposent.' },
    { title: 'Vérifiez le récapitulatif', text: 'Contrôlez les articles, le total et les instructions de paiement. Aucun frais de livraison n’est ajouté pour le retrait.' },
    { title: 'Récupérez en boutique', text: 'Attendez la confirmation que votre commande est prête avant de vous déplacer. Suivez les instructions de remise.' },
  ],
  delivery: [
    { title: 'Sélectionnez Livraison', text: 'Choisissez cette réception si elle est proposée pour votre commande et votre zone.' },
    { title: 'Renseignez vos coordonnées', text: 'Indiquez la ville, la commune, l’adresse ou un repère précis et votre numéro de téléphone.' },
    { title: 'Vérifiez les frais et le total', text: 'Consultez le montant calculé avant de confirmer et suivre les étapes de paiement.' },
    { title: 'Suivez votre commande', text: 'Consultez l’état de la livraison. Suivez les instructions de remise et confirmez uniquement après réception effective.' },
  ],
  installments: [
    { title: 'Cherchez une offre éligible', text: 'Repérez le paiement en tranches sur la fiche produit. Une offre doit être active et la commande éligible.' },
    { title: 'Choisissez Paiement par tranche', text: 'Cette option peut être proposée pour une commande contenant un seul produit éligible. Consultez le premier versement, la durée et les conditions, y compris un éventuel garant.' },
    { title: 'Payez puis suivez les échéances', text: 'Effectuez le premier versement selon les instructions et consultez l’échéancier de votre commande.' },
  ],
  sponsor: [
    { title: 'Choisissez Un proche paie', text: 'Si l’option est disponible à l’étape du paiement, sélectionnez-la.' },
    { title: 'Envoyez la demande', text: 'Renseignez le numéro du proche inscrit sur HDMarket. Vérifiez le destinataire avant d’envoyer la demande.' },
    { title: 'Attendez son accord', text: 'Votre proche reçoit la demande, l’approuve puis règle le montant demandé. Suivez la confirmation dans l’application.' },
  ],
  sell: [
    { icon: PlusCircleIcon, title: 'Ouvrez Vendre', text: 'Connectez-vous et appuyez sur Vendre ou Publier une annonce.' },
    { icon: ShoppingBagIcon, title: 'Décrivez votre produit', text: 'Ajoutez un titre, une description, une catégorie et un prix. Renseignez les informations demandées.' },
    { icon: FilmIcon, title: 'Ajoutez vos photos', text: 'Présentez votre produit avec des images nettes et utiles. La première photo sert de couverture.' },
    { icon: TruckIcon, title: 'Choisissez les options de vente', text: 'Précisez les modes de réception, la garantie et les autres caractéristiques applicables.' },
    { icon: CheckCircleIcon, title: 'Vérifiez et publiez', text: 'Relisez l’annonce, consultez les frais éventuels et touchez Publier mon annonce. La mise en ligne dépend des conditions et de la validation.' },
  ],
};

function Action({ to, children, primary = false }) {
  return (
    <Link to={to} className={`inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-black leading-5 ${buttonFocus} ${primary ? 'bg-orange-700 text-white hover:bg-orange-800 dark:bg-orange-600 dark:hover:bg-orange-700' : 'border border-stone-200 bg-white text-stone-800 hover:border-orange-300 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100'}`}>
      <span>{children}</span>
      <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
    </Link>
  );
}

function Heading({ eyebrow, title, text }) {
  return (
    <div className="mb-4">
      <p className="text-xs font-black uppercase tracking-wider text-orange-800 dark:text-orange-300">{eyebrow}</p>
      <h2 id="guide-section-heading" className="mt-1 text-2xl font-black leading-tight tracking-tight sm:text-3xl">{title}</h2>
      {text && <p className={descriptionClass}>{text}</p>}
    </div>
  );
}

function StepList({ steps, large = false }) {
  return (
    <ol className={large ? 'space-y-3' : 'mt-4 space-y-3'}>
      {steps.map(({ icon: Icon, title, text }, index) => (
        <li key={title} className={`flex min-w-0 items-start gap-3 ${large ? card : 'rounded-xl bg-stone-50 p-3 dark:bg-neutral-950'}`}>
          <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-xl font-black ${large ? 'h-11 w-11 bg-orange-100 text-lg text-orange-800 dark:bg-orange-950 dark:text-orange-200' : 'h-7 w-7 bg-white text-xs text-orange-800 ring-1 ring-orange-200 dark:bg-neutral-900 dark:text-orange-300 dark:ring-orange-900'}`}>
            {String(index + 1).padStart(large ? 2 : 1, '0')}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-black leading-5 sm:text-base">{title}</h3>
              {Icon && <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-stone-400" />}
            </div>
            <p className={descriptionClass}>{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function GuideCard({ icon: Icon, title, label, text, steps, actions, tone = 'orange' }) {
  const toneClass = tone === 'green'
    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
    : 'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-200';
  return (
    <article className={card}>
      <div className="flex min-w-0 items-start gap-3">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${toneClass}`}>
          <Icon aria-hidden="true" className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          {label && <p className="mb-1 text-xs font-bold text-orange-800 dark:text-orange-300">{label}</p>}
          <h3 className="text-lg font-black leading-tight">{title}</h3>
          {text && <p className={descriptionClass}>{text}</p>}
        </div>
      </div>
      {steps?.length > 0 && <StepList steps={steps} />}
      {actions?.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{actions.map(({ to, label }) => <Action key={to} to={to}>{label}</Action>)}</div>}
    </article>
  );
}

const tutorialVideos = {
  '01-decouvrir': { title: 'Découvrir HDMarket', duration: '32 s' },
  '02-commander': { title: 'Passer sa première commande', duration: '35 s' },
  '03-publier': { title: 'Publier une annonce', duration: '35 s' },
  '04-retrait': { title: 'Récupérer en boutique', duration: '23 s' },
  '05-livraison': { title: 'Recevoir à domicile', duration: '25 s' },
};

// No video element or source is mounted before the reader asks to play it.
// This keeps the guide fast on mobile data and pauses a tutorial when its
// chapter is changed or another tutorial is selected.
function GuideVideoGallery({ ids }) {
  const [playing, setPlaying] = useState(null);
  return (
    <section aria-label="Tutoriels vidéo" className="mb-5 space-y-2">
      <div className={`grid gap-2 ${ids.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {ids.map(id => {
          const video = tutorialVideos[id];
          const open = playing === id;
          return (
            <div key={id} className="overflow-hidden rounded-2xl border border-orange-200 bg-[#fff7ed] dark:border-orange-900/60 dark:bg-orange-950/35">
              <button type="button" aria-expanded={open} aria-controls={open ? `guide-video-${id}` : undefined} onClick={() => setPlaying(previous => previous === id ? null : id)} data-testid={`guide-play-${id}`} className={`flex min-h-[66px] w-full min-w-0 items-center gap-3 p-3 text-left ${buttonFocus}`}>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-orange-700 text-white dark:bg-orange-600">
                  {open ? <ChevronDownIcon aria-hidden="true" className="h-5 w-5 rotate-180" /> : <PlayIcon aria-hidden="true" className="h-5 w-5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-black uppercase tracking-wide text-orange-800 dark:text-orange-300">{open ? 'Fermer le tutoriel' : 'Regarder le tutoriel'} · {video.duration}</span>
                  <span className="mt-1 block text-sm font-black leading-5">{video.title}</span>
                </span>
                <ChevronRightIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-orange-800 dark:text-orange-300" />
              </button>
              {open && (
                <div id={`guide-video-${id}`} className="border-t border-orange-200 bg-stone-900 px-3 py-3 dark:border-orange-900">
                  <video
                    aria-label={video.title}
                    className="mx-auto block aspect-[9/16] max-h-[calc(100dvh-10rem)] w-full max-w-[340px] rounded-xl bg-black object-contain"
                    controls
                    playsInline
                    autoPlay
                    preload="none"
                    src={`${import.meta.env.BASE_URL}guides/${id}.mp4`}
                  >
                    Votre navigateur ne peut pas lire cette vidéo. Retrouvez les étapes écrites ci-dessous.
                  </video>
                  <p className="mt-2 text-center text-xs leading-5 text-stone-300">Voix off et sous-titres français · Écrans de démonstration · Conditions et tarifs variables.</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="px-1 text-xs text-stone-600 dark:text-neutral-400">Les vidéos ne se chargent que lorsque vous appuyez sur Regarder.</p>
    </section>
  );
}

function FAQs() {
  return (
    <section className={`${card} mt-8`} aria-labelledby="guide-faq">
      <div className="flex items-center gap-2">
        <QuestionMarkCircleIcon aria-hidden="true" className="h-6 w-6 text-orange-800 dark:text-orange-300" />
        <h2 id="guide-faq" className="text-lg font-black">Questions fréquentes</h2>
      </div>
      {[
        ['Dois-je créer un compte pour acheter ?', 'Non. Le parcours sans compte vérifie votre contact par e-mail (ou par SMS si cette option est proposée). Un compte permet de retrouver facilement vos commandes et vos favoris.'],
        ['Quand connaître les frais de livraison ?', 'Vérifiez le total à l’étape de réception. Les frais dépendent du produit, de la boutique et de la zone ; le montant confirmé est celui affiché avant le paiement.'],
        ['Le paiement en tranches est-il toujours disponible ?', 'Non. Il dépend de l’activation du service, de l’offre du produit et de l’éligibilité de la commande. Consultez les conditions affichées.'],
        ['Que faire si un paiement reste en attente ?', 'Consultez le statut de votre commande et ne payez pas de nouveau tant que le paiement précédent est en cours de vérification. Contactez le support si nécessaire.'],
      ].map(([q, a]) => (
        <details key={q} className="group mt-3 border-t border-stone-100 dark:border-neutral-800">
          <summary className={`flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-bold [&::-webkit-details-marker]:hidden ${buttonFocus}`}>
            <span>{q}</span>
            <ChevronDownIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-stone-500 transition group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <p className="pb-3 text-sm leading-6 text-stone-600 dark:text-neutral-300">{a}</p>
        </details>
      ))}
      <div className="mt-2 flex flex-wrap gap-2"><Action to="/help">Contacter le support</Action><Action to="/benefits">Tous les avantages</Action></div>
    </section>
  );
}

const flag = (value) => value === true || value === 1 || ['true', '1', 'yes', 'on'].includes(String(value).trim().toLowerCase());

export default function UsageGuide() {
  const { user } = useContext(AuthContext);
  const { loading, getRuntimeValue, isFeatureEnabled } = useAppSettings();
  const { buyForMeEnabled, payForOtherEnabled, parcelDeliveryEnabled } = useServiceAvailability();
  const [searchParams] = useSearchParams();
  const sellingEnabled = !loading && flag(getRuntimeValue('enable_selling', true));
  const conversionEnabled = sellingEnabled && flag(getRuntimeValue('enable_shop_conversion', true));
  const installmentsEnabled = !loading && isFeatureEnabled('enable_installments', { defaultValue: true });
  const guestCheckoutAvailable = flag(getRuntimeValue('allow_guest_checkout', true));
  const guestSmsEnabled = getRuntimeValue('guest_checkout_sms_enabled', false) === true;
  const guestSteps = stepsFor.guest.map((step, index) => index === 1 && guestSmsEnabled ? { ...step, text: 'Renseignez les coordonnées demandées. Choisissez la vérification par e-mail ou, si vous le préférez, par SMS, puis saisissez le code reçu.' } : step);
  const videosEnabled = !loading && isFeatureEnabled('product_videos', { defaultValue: false });
  const sections = tabs.filter(({ id }) => id !== 'vendre' || sellingEnabled);
  const requested = searchParams.get('section') || 'acheter';
  const active = sections.some(({ id }) => id === requested) ? requested : 'acheter';
  const trackPath = user ? '/orders' : '/guest/track';
  const trackLabel = user ? 'Mes commandes' : 'Suivre ma commande';
  const sellPath = '/seller/products?create=1';

  return (
    <div className="hd-commerce-shell min-h-screen bg-[#f7f5f1] pb-8 text-stone-900 dark:bg-neutral-950 dark:text-neutral-100">
      <div className="mx-auto w-full max-w-5xl px-4 pt-4 sm:px-6 sm:pt-6">
        <Link to="/" className={`mb-3 inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm font-bold text-stone-600 dark:text-neutral-300 ${buttonFocus}`}>
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" /> Accueil
        </Link>
        <header className="relative overflow-hidden rounded-3xl bg-[#29221d] p-4 text-white sm:p-8">
          <span aria-hidden="true" className="pointer-events-none absolute -right-14 -top-20 h-64 w-64 rounded-full border-[34px] border-white/5" />
          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-orange-200"><BookOpenIcon aria-hidden="true" className="h-4 w-4" /> Guide pratique</span>
            <h1 className="mt-3 max-w-xl text-[27px] font-black leading-tight tracking-tight sm:text-5xl">Comment ça marche ?</h1>
            <p className="mt-2 max-w-lg text-sm font-medium leading-5 text-stone-200 sm:text-base sm:leading-6">Acheter, recevoir, payer et vendre : suivez les étapes, même pour votre premier achat.</p>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Link to="/products" className={`inline-flex min-h-11 items-center gap-2 justify-center rounded-xl bg-white px-2.5 py-2 text-center text-xs font-black text-stone-950 sm:px-4 sm:text-sm hover:bg-orange-50 ${buttonFocus}`}>Voir les produits <ArrowRightIcon aria-hidden="true" className="hidden h-4 w-4 sm:block" /></Link>
              <Link to={trackPath} className={`inline-flex min-h-11 items-center gap-2 justify-center rounded-xl border border-white/30 px-2.5 py-2 text-center text-xs font-bold text-white sm:px-4 sm:text-sm hover:bg-white/10 ${buttonFocus}`}>{trackLabel}</Link>
            </div>
          </div>
        </header>
        <nav aria-label="Rubriques du guide" className="my-4 grid grid-cols-2 gap-2 min-[360px]:grid-cols-3 sm:flex sm:flex-wrap">
          {sections.map(({ id, title, icon: Icon }) => (
            <Link key={id} to={`/guide?section=${id}`} aria-current={active === id ? 'page' : undefined} data-testid={`guide-tab-${id}`} className={`flex min-h-[48px] min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-black sm:flex-1 sm:text-sm ${buttonFocus} ${active === id ? 'border-orange-700 bg-orange-700 text-white dark:border-orange-500 dark:bg-orange-600' : 'border-stone-200 bg-white text-stone-700 hover:border-orange-300 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200'}`}>
              <Icon aria-hidden="true" className="h-5 w-5 shrink-0" /><span>{title}</span>
            </Link>
          ))}
        </nav>

        <section aria-labelledby="guide-section-heading" data-testid="guide-section">
          {active === 'acheter' && <>
            <Heading eyebrow="Premier achat" title="Commander en 4 étapes" text="Commencez par le catalogue : tout se fait depuis votre téléphone." />
            <GuideVideoGallery key="02-commander" ids={['02-commander']} />
            <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
              <div>
                <StepList steps={stepsFor.acheter} large />
                <div className="mt-4 flex flex-wrap gap-2"><Action to="/products" primary>Découvrir les produits</Action><Action to="/cart">Ouvrir le panier</Action></div>
              </div>
              {guestCheckoutAvailable && <GuideCard icon={UsersIcon} title="Commander sans compte" label="Achat invité" text="Pas encore inscrit ? Lorsque l’option est proposée, commandez sans créer de compte." steps={guestSteps} actions={[{ to: '/guest/track', label: 'Suivre une commande invitée' }]} />}
            </div>
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-green-50 p-3 text-xs font-semibold leading-5 text-green-900 dark:bg-green-950/50 dark:text-green-200"><ShieldCheckIcon aria-hidden="true" className="h-5 w-5 shrink-0" /> Gardez vos codes de vérification et vos codes de paiement confidentiels. Vérifiez toujours le total avant de confirmer.</p>
          </>}

          {active === 'recevoir' && <>
            <Heading eyebrow="Votre choix" title="Retrait ou livraison ?" text="Les modes disponibles sont affichés selon vos articles, la boutique et votre zone." />
            <GuideVideoGallery key="04-retrait" ids={['04-retrait', '05-livraison']} />
            <div className="grid gap-4 lg:grid-cols-2">
              <GuideCard icon={BuildingStorefrontIcon} title="Retrait en boutique" label="Récupérer vous-même" text="Choisissez de récupérer votre commande auprès de la boutique lorsque l’option est proposée." steps={stepsFor.pickup} actions={[{ to: '/shops/verified', label: 'Explorer les boutiques' }]} tone="green" />
              <GuideCard icon={TruckIcon} title="Livraison à domicile" label="Recevoir chez vous" text="Faites livrer vos achats si votre commande et votre adresse sont desservies." steps={stepsFor.delivery} actions={[{ to: trackPath, label: trackLabel }]} />
            </div>
          </>}

          {active === 'payer' && <>
            <Heading eyebrow="À votre rythme" title="Les modes de paiement" text="Choisissez parmi les options réellement proposées au moment du paiement." />
            <div className="grid gap-4 lg:grid-cols-2">
              <GuideCard icon={CreditCardIcon} title="Paiement Mobile Money" text="Vérifiez le total et suivez les instructions du paiement via PawaPay. Attendez la confirmation avant de recommencer un paiement." steps={[{ title: 'Vérifiez le récapitulatif', text: 'Articles, frais et montant à régler doivent correspondre à votre commande.' }, { title: 'Suivez les instructions', text: 'Sélectionnez le moyen proposé et confirmez sur votre téléphone.' }]} actions={[{ to: trackPath, label: trackLabel }]} />
              {installmentsEnabled && <GuideCard icon={ReceiptPercentIcon} title="Paiement en tranches" label="Sur les produits et commandes éligibles" text="Le premier versement et les échéances varient selon l’offre. L’option n’est pas disponible pour tous les achats." steps={stepsFor.installments} actions={[{ to: '/products?installmentOnly=true', label: 'Explorer les offres en tranches' }]} />}
              {!loading && payForOtherEnabled && <GuideCard icon={GiftIcon} title="Paiement par un proche" label="Selon disponibilité" text="Un proche peut régler une commande à votre place, si le mode est proposé." steps={stepsFor.sponsor} />}
            </div>
            <p className="mt-4 text-sm font-medium leading-6 text-stone-600 dark:text-neutral-300">Les conditions, frais et modalités de paiement sont indiqués avant confirmation. Les montants d’une offre peuvent évoluer.</p>
          </>}

          {active === 'decouvrir' && <>
            <Heading eyebrow="Allez plus loin" title="Découvrez tous les avantages" text="Des outils pratiques pour mieux choisir vos produits, trouver une boutique et gagner du temps." />
            <GuideVideoGallery key="01-decouvrir" ids={['01-decouvrir']} />
            <div className="grid gap-4 lg:grid-cols-2">
              <GuideCard icon={SparklesIcon} title="Exclusivités HDMarket" text="Repérez les offres réservées aux achats en ligne. Consultez le prix affiché et les conditions." actions={[{ to: '/products?onlineExclusive=true', label: 'Voir les exclusivités' }]} />
              <GuideCard icon={ShieldCheckIcon} title="Boutiques vérifiées" text="Découvrez les boutiques portant le badge de vérification, leurs produits et leurs informations." tone="green" actions={[{ to: '/shops/verified', label: 'Voir les boutiques' }]} />
              {videosEnabled && <GuideCard icon={FilmIcon} title="HDMarket Videos" text="Ouvrez l’onglet Vidéos, choisissez le fil ou la grille de miniatures, puis accédez à la fiche du produit pour vérifier les détails et acheter." actions={[{ to: '/videos', label: 'Regarder les vidéos' }, { to: '/videos?view=grid', label: 'Toutes les vidéos en grille' }]} />}
              {buyForMeEnabled && <GuideCard icon={ShoppingBagIcon} title="Acheter pour moi" text="Préparez votre liste et votre budget, puis consultez les modalités et les frais du service." actions={[{ to: '/buy-for-me', label: 'Découvrir Acheter pour moi' }]} />}
              {parcelDeliveryEnabled && <GuideCard icon={TruckIcon} title="Envoyer un colis" text="Préparez votre demande de livraison et vérifiez les conditions proposées avant de confirmer." actions={[{ to: '/parcels/new', label: 'Découvrir le service de colis' }]} />}
              <GuideCard icon={DevicePhoneMobileIcon} title="Installer HDMarket" text="Ajoutez HDMarket à l’écran d’accueil de votre iPhone ou Android. Le guide d’installation vous montre comment faire." actions={[{ to: '/installer-application', label: 'Installer sur mon téléphone' }]} />
            </div>
          </>}

          {active === 'vendre' && <>
            <Heading eyebrow="Pour les vendeurs" title="Publier votre première annonce" text="Présentez vos produits aux acheteurs de HDMarket et suivez votre activité." />
            <GuideVideoGallery key="03-publier" ids={['03-publier']} />
            <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
              <div><StepList steps={stepsFor.sell} large /><div className="mt-4"><Action to={sellPath} primary>Publier une annonce</Action></div></div>
              <div className="space-y-4">
                <GuideCard icon={BuildingStorefrontIcon} title="Votre espace vendeur" text="Gérez vos annonces, commandes et performances depuis l’espace vendeur." actions={[{ to: '/seller', label: 'Ouvrir l’espace vendeur' }]} />
                <GuideCard icon={CalendarDaysIcon} title="Programmer une annonce" label="Jusqu’à 90 jours à l’avance" text="Préparez et payez vos annonces aujourd’hui, puis laissez HDMarket les publier automatiquement à la date prévue, lorsque le paiement et les conditions de publication sont validés." steps={[
                  { title: 'Choisissez Programmer', text: 'À la dernière étape, sélectionnez la date et l’heure de publication.' },
                  { title: 'Réglez les frais à l’avance', text: 'Les frais déjà réglés ne sont pas demandés une seconde fois si le prix ne change pas. Une annonce non validée reste invisible.' },
                  { title: 'Retrouvez votre programmation', text: 'Dans Espace vendeur → Annonces → Programmées, consultez et modifiez la date. La publication ne nécessite pas que votre téléphone reste allumé.' },
                ]} actions={[{ to: sellPath, label: 'Préparer une annonce programmée' }]} />
                {conversionEnabled && <GuideCard icon={BuildingStorefrontIcon} title="Devenir boutique" text="Vous exploitez un commerce physique ? Demandez la conversion de votre compte, complétez votre profil et développez votre catalogue en ligne." actions={[{ to: '/shop-conversion-request', label: 'Devenir boutique' }]} />}
                <GuideCard icon={QrCodeIcon} title="Partager le QR de votre boutique" text="Depuis Accueil ou Plus dans l’espace vendeur, ouvrez QR boutique pour partager le catalogue ou imprimer une carte à déposer sur votre comptoir." actions={[{ to: '/seller', label: 'Ouvrir mon espace vendeur' }]} />
                <GuideCard icon={ReceiptPercentIcon} title="Les tarifs" text="Consultez les tarifs en vigueur et les conditions applicables avant de publier." actions={[{ to: '/plans', label: 'Voir les plans et tarifs' }]} />
              </div>
            </div>
          </>}
        </section>

        <FAQs />
        <p className="mt-4 text-center text-xs leading-5 text-stone-500 dark:text-neutral-400">Voix de synthèse française : Piper, modèle fr_FR-siwis-medium. <a href="https://datashare.is.ed.ac.uk/handle/10283/2353" target="_blank" rel="noreferrer" className="underline">Dataset SIWIS (CC BY 4.0)</a>.</p>
      </div>
    </div>
  );
}
