import React from 'react';
import './analyticsPresentation.css';
import { getProductCardImageUrl } from '../../utils/productImageUrl';

export function AnalyticsPanel({ title, icon: Icon, subtitle, children, className = '', ...props }) {
  return (
    <section className={`hd-analytics-panel min-w-0 rounded-2xl border border-[#e6e1da] bg-white p-4 text-[#231f1b] sm:p-5 ${className}`} {...props}>
      <div className="mb-4 flex min-w-0 items-start gap-2.5">
        {Icon && <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#fff1e6] text-[#ad4600]"><Icon className="size-5" aria-hidden="true" /></span>}
        <div className="min-w-0 self-center">
          <h3 className="break-words text-base font-bold leading-tight text-[#231f1b]">{title}</h3>
          {subtitle && <p className="mt-1 text-xs leading-relaxed text-[#6d665e]">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export function AnalyticsEmpty({ children }) {
  return <p className="rounded-xl bg-[#f7f5f2] px-3 py-3 text-sm leading-relaxed text-[#6d665e]">{children}</p>;
}

/* Container-based layout: a desktop viewport may still have a narrow analytics column. */
export function AnalyticsRankedTable({ items, columns, getKey, title, getTitle, getImage, getBadge, empty, rank = true }) {
  if (!items.length) return <AnalyticsEmpty>{empty}</AnalyticsEmpty>;
  return (
    <div className="hd-analytics-responsive" data-testid="analytics-responsive-table">
      <ol aria-label={title} className="hd-analytics-mobile-list divide-y divide-[#eee9e3]">
        {items.map((item, index) => (
          <li key={getKey(item)} className="py-3 first:pt-0 last:pb-0">
            <div className="flex items-start gap-2.5">
              {rank && <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#f5f2ee] text-xs font-semibold tabular-nums text-[#746b61]">{index + 1}</span>}
              {getImage?.(item) && <img className="size-11 shrink-0 rounded-lg bg-[#f5f2ee] object-cover" src={getProductCardImageUrl(getImage(item), { width: 96, lite: true })} loading="lazy" decoding="async" alt="" onError={event => { event.currentTarget.style.display = 'none'; }} />}
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold leading-snug text-[#231f1b]">{getTitle(item)}</p>
                {getBadge && <div className="mt-1.5">{getBadge(item)}</div>}
              </div>
            </div>
            <dl className="hd-analytics-row-metrics mt-3 grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl bg-[#f8f6f3] p-3 sm:grid-cols-3">
              {columns.map(column => (
                <div key={column.key} className="min-w-0">
                  <dt className="break-words text-[11px] font-medium leading-tight text-[#6d665e]">{column.label}</dt>
                  <dd className={`mt-1 break-words text-sm font-semibold tabular-nums leading-tight ${column.emphasis ? 'text-[#ad4600]' : 'text-[#231f1b]'}`}>{column.render(item)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
      <div className="hd-analytics-desktop-table">
        <table className="w-full table-fixed border-collapse text-left text-xs" aria-label={title}>
          <thead className="border-b border-[#e6e1da] bg-[#f8f6f3] text-[#6d665e]">
            <tr>
              <th scope="col" className="w-[28%] rounded-tl-lg px-3 py-3 font-semibold">Produit</th>
              {columns.map(column => <th scope="col" key={column.key} className="break-words px-2 py-3 text-right font-semibold">{column.label}</th>)}
              {getBadge && <th scope="col" className="w-[14%] rounded-tr-lg px-2 py-3 text-right font-semibold">Classe</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eee9e3]">
            {items.map((item, index) => (
              <tr key={getKey(item)}>
                <th scope="row" className="break-words px-3 py-3 font-semibold text-[#231f1b]">{rank && <span aria-hidden="true" className="mr-1.5 text-[#92877b]">{index + 1}.</span>}<span>{getTitle(item)}</span></th>
                {columns.map(column => <td key={column.key} className={`break-words px-2 py-3 text-right tabular-nums ${column.emphasis ? 'font-semibold text-[#ad4600]' : 'text-[#4d4842]'}`}>{column.render(item)}</td>)}
                {getBadge && <td className="break-words px-2 py-3 text-right">{getBadge(item)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
