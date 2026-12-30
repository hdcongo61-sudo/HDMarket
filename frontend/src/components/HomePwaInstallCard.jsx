import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDownTrayIcon, ChevronRightIcon, XMarkIcon } from '@heroicons/react/24/outline';
import usePwaInstall from '../hooks/usePwaInstall';

const SNOOZE_KEY = 'hdmarket:pwa-install-snooze-until:v1';
const WEEK = 7 * 24 * 60 * 60 * 1000;
const isSnoozed = () => {
  try { const until = Number(localStorage.getItem(SNOOZE_KEY)); return Number.isFinite(until) && until > Date.now() && until <= Date.now() + WEEK; }
  catch { return false; }
};
const snooze = () => { try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + WEEK)); } catch { /* session dismissal still works */ } };

export default function HomePwaInstallCard({ compact = false }) {
  const { platform, installed, canInstall, socialBrowser, installing, guidePath, install } = usePwaInstall();
  const [hidden, setHidden] = useState(isSnoozed);
  const navigate = useNavigate();
  const available = platform !== 'other' || canInstall || installing;
  // Installed PWA/native users see no promotion. A standard desktop browser
  // sees a compact link only when it actually offers an install prompt.
  if (installed || hidden || !available) return null;
  const dismiss = () => { snooze(); setHidden(true); };
  const direct = canInstall && platform !== 'ios' && !socialBrowser;
  const activate = async () => {
    if (!direct) return navigate(guidePath);
    const result = await install();
    if (result.outcome === 'accepted' || result.outcome === 'installed' || result.outcome === 'dismissed') dismiss();
    else navigate(guidePath);
  };
  const label = installing ? 'Installation…' : 'Installer HDMarket';
  if (compact) return <div data-testid="home-pwa-install" className="inline-flex max-w-full items-center rounded-xl border border-orange-200 bg-white dark:bg-neutral-900">
    <button type="button" disabled={installing} onClick={activate} className="inline-flex min-h-11 items-center gap-2 px-3 text-sm font-bold text-orange-800 dark:text-orange-300"><ArrowDownTrayIcon aria-hidden="true" className="h-5 w-5" />{label}</button>
    <button type="button" onClick={dismiss} aria-label="Masquer la suggestion d’installation" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-neutral-500"><XMarkIcon className="h-5 w-5" aria-hidden="true" /></button>
  </div>;
  return <section data-testid="home-pwa-install" aria-label="Installer l’application HDMarket" className="order-[-29] flex min-w-0 flex-wrap items-center gap-x-3 gap-y-3 rounded-2xl border border-[#eadbd0] bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900">
    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#fff3e9]">
      <img src="/icons/launch-app-icon.png" alt="" width="48" height="48" className="h-12 w-12 object-contain" />
    </span>
    <div className="min-w-0 flex-1">
      <p className="text-sm font-black leading-5 text-neutral-950 dark:text-white">HDMarket sur votre téléphone</p>
      <p className="mt-1 text-xs leading-4 text-neutral-600 dark:text-neutral-300">{socialBrowser ? 'Ouvrez HDMarket dans votre navigateur pour l’ajouter.' : 'Retrouvez vos achats et boutiques depuis votre écran d’accueil.'}</p>
    </div>
    <button type="button" onClick={dismiss} aria-label="Masquer la suggestion d’installation" className="grid h-11 w-9 shrink-0 place-items-center self-start rounded-xl text-neutral-500 focus-visible:ring-2 focus-visible:ring-orange-600"><XMarkIcon className="h-5 w-5" aria-hidden="true" /></button>
    <button type="button" disabled={installing} onClick={activate} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#c2410c] px-3 text-sm font-bold text-white focus-visible:ring-2 focus-visible:ring-orange-600 focus-visible:ring-offset-2 disabled:opacity-70">
      <ArrowDownTrayIcon className="h-5 w-5" aria-hidden="true" />{label}<ChevronRightIcon className="h-4 w-4" aria-hidden="true" />
    </button>
    <p className="w-full text-center text-[11px] font-medium text-neutral-500 dark:text-neutral-400">Sans App Store ni Play Store.</p>
  </section>;
}

// A persistent route after the visitor has dismissed the homepage suggestion.
export function PwaInstallMenuLink({ onNavigate }) {
  const { installed, platform, canInstall, guidePath } = usePwaInstall();
  if (installed || (platform === 'other' && !canInstall)) return null;
  return <Link to={guidePath} onClick={onNavigate} className="flex min-h-12 items-center gap-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 font-bold text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
    <ArrowDownTrayIcon className="h-5 w-5 shrink-0" aria-hidden="true" /> Installer l’application
  </Link>;
}
