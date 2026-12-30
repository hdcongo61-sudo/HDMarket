import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircleIcon, ChevronDownIcon, ChevronRightIcon, QrCodeIcon } from '@heroicons/react/24/outline';
import ShopQr from '../shop/ShopQr';
import { buildShopPath } from '../../utils/links';
import { getSellerActivation } from '../../utils/sellerActivation';

const actionClass = 'inline-flex min-h-9 shrink-0 items-center gap-0.5 rounded-lg px-1.5 py-1 text-xs font-bold text-[#bd4800] hover:bg-[#fff0e4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e85d00] dark:text-orange-300 dark:hover:bg-orange-950';

export default function SellerActivationChecklist({ user, publicShop, listings, selling, shopUnavailable, expanded, onExpanded, readyDismissed, onDismissReady }) {
  const activation = getSellerActivation({ user, publicShop, listings, selling, shopUnavailable });
  if (!activation) return null;
  // The first visible listing is the moment to teach a merchant how to share
  // their catalogue, even when the conversion form already supplied profile
  // and logo. Collapse completed setup into this small, dismissible next step;
  // established shops with more listings keep the ordinary quick actions.
  if (activation.complete) {
    if (!activation.firstPublicListing || !activation.qrReady || readyDismissed) return null;
    return <section aria-label="Catalogue prêt à partager" className="mt-3 rounded-xl border border-[#eae6e1] bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-center gap-2.5"><QrCodeIcon aria-hidden="true" className="h-6 w-6 shrink-0 text-emerald-700 dark:text-emerald-400" />
        <div className="min-w-0 flex-1"><h2 className="text-sm font-black">Catalogue prêt à partager</h2><p className="mt-0.5 text-xs leading-snug text-[#77716b] dark:text-neutral-400">Une annonce est en ligne. Imprimez le QR pour votre comptoir.</p></div>
        <button type="button" onClick={onDismissReady} className="min-h-10 shrink-0 px-1 text-xs font-semibold text-[#77716b] dark:text-neutral-400" aria-label="Masquer le conseil QR">Masquer</button>
      </div>
      <div className="ml-8 mt-1 flex flex-wrap gap-x-3"><ShopQr shop={activation.publicShop} renderTrigger={({ onClick, disabled }) => <button type="button" onClick={onClick} disabled={disabled} className={actionClass}>Préparer mon QR</button>} /><Link to={buildShopPath(activation.publicShop)} className={actionClass}>Voir le catalogue</Link></div>
    </section>;
  }
  const { steps, doneCount, total, qrReady } = activation;
  return <section aria-label="Démarrage de votre boutique" className="mt-4 rounded-xl border border-[#eae6e1] bg-white dark:border-neutral-800 dark:bg-neutral-900">
    <button type="button" aria-expanded={expanded} aria-controls="seller-activation-steps" onClick={() => onExpanded(!expanded)} className="flex w-full items-center gap-3 rounded-xl p-3 text-left sm:p-4">
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-black tracking-tight sm:text-base">Démarrer ma boutique</h2>
        <p className="mt-1 text-xs text-[#77716b] dark:text-neutral-400">{doneCount} sur {total} étapes terminées</p>
      </div>
      <ChevronDownIcon className={`h-5 w-5 shrink-0 text-[#77716b] transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
    <div className="px-3 pb-3 sm:px-4"><progress aria-label="Progression de la boutique" value={doneCount} max={total} className="block h-1.5 w-full overflow-hidden rounded-full bg-[#f4f1ed] accent-[#e85d00] dark:bg-neutral-800" /></div>
    {expanded && <div id="seller-activation-steps" className="border-t border-[#f1eeea] px-3 sm:px-4 dark:border-neutral-800">
      <ol className="divide-y divide-[#f1eeea] dark:divide-neutral-800">
        {steps.map((step, index) => <li key={step.id} className="grid grid-cols-[24px_minmax(0,1fr)] items-start gap-x-2.5 gap-y-1 py-2.5 sm:grid-cols-[24px_minmax(0,1fr)_auto] sm:items-center">
          {step.done ? <CheckCircleIcon aria-label="Terminé" role="img" className="h-6 w-6 shrink-0 text-emerald-700 dark:text-emerald-400" /> : <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-[#d9d3cb] text-xs font-semibold text-[#77716b] dark:border-neutral-700 dark:text-neutral-400">{index + 1}</span>}
          <span className="min-w-0"><span className="block text-sm font-bold leading-snug">{step.label}{step.done && <span className="sr-only"> — Terminée</span>}{step.unknown && <span className="sr-only"> — À confirmer</span>}</span><span className="mt-0.5 block text-xs leading-snug text-[#77716b] dark:text-neutral-400">{step.hint}</span></span>
          {(!step.done || step.optional) && <Link to={step.to} className={`${actionClass} col-start-2 justify-self-start sm:col-start-auto`}>{step.action}<ChevronRightIcon className="h-3.5 w-3.5" aria-hidden="true" /></Link>}
        </li>)}
      </ol>
      <div className="border-t border-[#f1eeea] py-3 dark:border-neutral-800">
        <div className="flex items-start gap-2.5"><QrCodeIcon className="mt-0.5 h-6 w-6 shrink-0 text-[#e85d00]" aria-hidden="true" /><div className="min-w-0"><h3 className="text-sm font-bold">Partagez votre catalogue en boutique</h3><p className="mt-0.5 text-xs leading-snug text-[#77716b] dark:text-neutral-400">{qrReady ? 'Votre catalogue est prêt à partager. Téléchargez le QR pour l’imprimer ou le diffuser.' : 'Dès votre première annonce en ligne, utilisez le QR de votre catalogue au comptoir.'}</p></div></div>
        {qrReady && <div className="ml-8 mt-1 flex flex-wrap gap-x-3"><ShopQr shop={activation.publicShop} renderTrigger={({ onClick, disabled }) => <button type="button" onClick={onClick} disabled={disabled} className={actionClass}>Préparer mon QR</button>} /><Link to={buildShopPath(activation.publicShop)} className={actionClass}>Voir le catalogue</Link></div>}
      </div>
    </div>}
  </section>;
}
