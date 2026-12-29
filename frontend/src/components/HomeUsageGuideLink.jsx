import React from 'react';
import { Link } from 'react-router-dom';
import { BookOpenIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { useAppSettings } from '../context/AppSettingsContext';

export default function HomeUsageGuideLink({ compact = false }) {
  const { t } = useAppSettings();
  const title = t('guide.homeTitle', 'Comment ça marche ?');
  if (compact) {
    return (
      <Link
        to="/guide"
        data-testid="home-usage-guide"
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3.5 text-sm font-bold text-orange-800 transition hover:border-orange-300 hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 dark:border-orange-900/70 dark:bg-orange-950/40 dark:text-orange-200"
      >
        <BookOpenIcon aria-hidden="true" className="h-5 w-5" />
        {title}
        <ChevronRightIcon aria-hidden="true" className="h-4 w-4" />
      </Link>
    );
  }
  return (
    <Link
      to="/guide"
      data-testid="home-usage-guide"
      className="group order-[-29] flex min-h-[70px] w-full min-w-0 items-center gap-3 rounded-2xl border border-orange-200 bg-[#fff7ed] px-3.5 py-2.5 text-left transition hover:border-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 motion-safe:active:scale-[0.99] dark:border-orange-900/70 dark:bg-orange-950/40"
    >
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-100 text-orange-800 dark:bg-orange-900/60 dark:text-orange-200">
        <BookOpenIcon aria-hidden="true" className="h-6 w-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-black leading-5 text-neutral-950 dark:text-white">{title}</span>
        <span className="mt-0.5 block text-xs font-medium leading-4 text-stone-600 dark:text-neutral-300">
          {t('guide.homeSubtitle', 'Apprenez à commander et utiliser HDMarket.')}
        </span>
      </span>
      <ChevronRightIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-orange-800 dark:text-orange-300" />
    </Link>
  );
}
