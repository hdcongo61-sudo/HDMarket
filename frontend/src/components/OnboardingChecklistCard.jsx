import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightIcon, XMarkIcon } from '@heroicons/react/24/outline';
import api from '../services/api';
import usePwaInstall from '../hooks/usePwaInstall';
import AuthContext from '../context/AuthContext';

const dismissKey = (userId, sequenceId) => `hdmarket:onboarding-dismissed:${userId || 'anon'}:${sequenceId || ''}`;

const isDismissed = (key) => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

/**
 * New-user welcome checklist (Taobao 新人礼包) — renders the admin-managed
 * onboarding sequence as an in-app progress card for the first steps.
 */
export default function OnboardingChecklistCard() {
  const { user } = React.useContext(AuthContext);
  const { installed, guidePath } = usePwaInstall();
  const [stored, setStored] = useState(null);
  const [dismissed, setDismissed] = useState('');
  const userId = String(user?._id || user?.id || '');
  // Scope synchronously, not just in an effect: the previous user's card
  // must never flash on an account switch or logout.
  const state = stored?.userId === userId && stored?.token === user?.token ? stored.state : null;
  const key = state ? dismissKey(userId, state.sequenceId) : '';

  useEffect(() => {
    if (!userId) return;
    let active = true;
    api
      .get('/onboarding/me', { matchesAuthSession: token => (token || '') === (user?.token || '') })
      .then(({ data }) => {
        if (!active) return;
        const onboarding = data?.onboarding;
        if (!onboarding || !onboarding.nextStep || onboarding.doneSteps >= onboarding.totalSteps) {
          setStored({ userId, token: user?.token, state: null });
          return;
        }
        setStored({ userId, token: user?.token, state: onboarding });
      })
      .catch(() => {
        /* no enrollment or endpoint unavailable — hide silently */
      });
    return () => {
      active = false;
    };
  }, [userId, user?.token]);

  if (!state?.nextStep) return null;
  if (dismissed === key || isDismissed(key)) return null;

  const { nextStep, progressPercent, doneSteps, totalSteps } = state;
  const action = nextStep.action || {};
  const installStep = action.target === '/installer-application' || action.target?.startsWith('/installer-application?');
  const alreadyInstalled = installStep && installed;
  const destination = alreadyInstalled ? '/guide' : action.target === '/installer-application' ? guidePath : action.target;
  const isInternalLink = action.enabled && action.type === 'internal_route' && /^\/(?![\/\\])/.test(action.target || '');

  const handleDismiss = () => {
    try {
      localStorage.setItem(key, '1');
    } catch {
      /* ignore */
    }
    setDismissed(key);
  };

  const handleCta = () => {
    // The alternative guide link is not a click on the installation CTA.
    if (alreadyInstalled) return;
    void api.post('/onboarding/me/cta', { enrollmentId: state.enrollmentId, stepOrder: nextStep.order }, {
      keepOnNavigation: true, silentGlobalError: true, matchesAuthSession: token => (token || '') === (user?.token || '')
    }).catch(() => {});
  };

  return (
    <section aria-label="Vos premiers pas sur HDMarket" className="rounded-2xl border border-[#eee8e0] bg-white p-4 dark:bg-neutral-900 dark:border-neutral-700">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Vos premiers pas · étape {Math.min(totalSteps, doneSteps + 1)} sur {totalSteps}</p>
          <p className="mt-1 break-words text-sm font-bold text-neutral-900 dark:text-white">{alreadyInstalled ? 'HDMarket est déjà installé' : nextStep.title}</p>
        </div>
        <button type="button" onClick={handleDismiss} aria-label="Masquer le parcours" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800">
          <XMarkIcon className="h-5 w-5" />
        </button>
      </div>
      <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">{alreadyInstalled ? 'Découvrez comment commander et retrouver vos achats dans l’application.' : nextStep.message}</p>
      <div role="progressbar" aria-label="Avancement du parcours" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100} className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#f3eee7] dark:bg-neutral-800">
        <div className="h-full rounded-full bg-[#e85d00]" style={{ width: `${Math.max(0, Math.min(100, progressPercent))}%` }} />
      </div>
      {isInternalLink && (
        <Link to={destination} onClick={handleCta} className="mt-3 inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-[#231f1b] px-4 text-sm font-bold text-white sm:w-auto">
          <span>{alreadyInstalled ? 'Voir le guide d’achat' : action.label || 'Continuer'}</span><ArrowRightIcon className="h-4 w-4 shrink-0" />
        </Link>
      )}
    </section>
  );
}
