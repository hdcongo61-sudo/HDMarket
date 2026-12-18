import React from 'react';

export default function FormSteps({ labels, current, onChange, disabled, allowForward = false, label, navRef }) {
  const long = labels.length > 4;
  return (
    <nav ref={navRef} tabIndex={-1} aria-label={label}
      className="grid min-w-0 flex-1 scroll-mt-24 gap-1 rounded-2xl border border-stone-200 bg-white p-1.5 shadow-sm dark:border-neutral-700 dark:bg-neutral-900"
      style={{ gridTemplateColumns: 'repeat(' + labels.length + ', minmax(0, 1fr))' }}>
      {labels.map((name, index) => {
        const active = index === current;
        const past = index < current;
        const color = active ? 'bg-orange-50 text-orange-900 dark:bg-orange-950 dark:text-orange-100'
          : past ? 'text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950'
            : 'text-stone-500 dark:text-neutral-400';
        return (
          <button key={index} type="button" disabled={disabled || active || (!past && !allowForward)}
            aria-current={active ? 'step' : undefined} aria-label={name} onClick={() => onChange(index)}
            className={'no-ui-btn flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-bold focus-visible:ring-2 focus-visible:ring-orange-600 disabled:opacity-100 ' + (long ? '' : 'sm:flex-row sm:gap-2 ') + color}>
            <span aria-hidden="true" className={'grid h-6 w-6 shrink-0 place-items-center rounded-full ' +
              (active ? 'bg-orange-700 text-white' : past ? 'bg-emerald-700 text-white' : 'border border-current')}>
              {past ? '✓' : index + 1}
            </span>
            <span className={long ? 'sr-only lg:not-sr-only lg:[overflow-wrap:anywhere]' : '[overflow-wrap:anywhere]'}>{name}</span>
          </button>
        );
      })}
    </nav>
  );
}
