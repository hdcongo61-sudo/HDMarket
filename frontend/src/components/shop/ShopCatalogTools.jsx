import React, { useState } from 'react';
import { AdjustmentsHorizontalIcon, Squares2X2Icon, ViewColumnsIcon } from '@heroicons/react/24/outline';
import GlassModal, { GlassModalBody, GlassModalHeader } from '../ui/GlassModal';

export default function ShopCatalogTools({ filters, setFilters, mobile, single, setSingle }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({});
  const active = Object.keys(filters).length;
  const invalid = Boolean(draft.minPrice && draft.maxPrice && Number(draft.minPrice) > Number(draft.maxPrice));
  const input = 'mt-1 block min-h-11 w-full rounded-xl border border-neutral-300 bg-transparent px-3 text-base dark:border-neutral-600';
  return (
    <div className="flex shrink-0 items-center border-r border-neutral-200 pl-0.5 sm:pl-1 dark:border-neutral-700">
      <button type="button" onClick={() => { setDraft(filters); setOpen(true); }}
        className={`hd-shop-filter-button flex min-h-11 items-center gap-1 rounded-xl px-1.5 text-xs font-bold sm:px-2 ${active ? 'bg-orange-100 text-orange-900' : ''}`}>
        <AdjustmentsHorizontalIcon className="h-5 w-5" /> Filtres {active || ''}
      </button>
      {mobile && <button type="button" className="grid h-11 w-10 place-items-center sm:w-11"
        aria-label={single ? 'Afficher deux colonnes' : 'Afficher une colonne'} onClick={() => setSingle(!single)}>
        {single ? <Squares2X2Icon className="h-5 w-5" /> : <ViewColumnsIcon className="h-5 w-5 rotate-90" />}
      </button>}
      <GlassModal isOpen={open} onClose={() => setOpen(false)} ariaLabel="Filtres de la boutique">
        <GlassModalHeader title="Trier et filtrer" onClose={() => setOpen(false)} />
        <GlassModalBody>
          <form className="space-y-4 text-sm font-semibold" onSubmit={event => {
            event.preventDefault();
            if (invalid) return;
            setFilters(Object.fromEntries(Object.entries(draft).filter(([, value]) => value)));
            setOpen(false);
            document.getElementById('products')?.scrollIntoView({ block: 'start' });
          }}>
            <label className="block">Trier par
              <select value={draft.sort || ''} onChange={e => setDraft({ ...draft, sort: e.target.value })} className={input}>
                <option value="">Ordre de la sélection</option>
                <option value="asc">Prix croissant</option>
                <option value="desc">Prix décroissant</option>
                <option value="popular">Meilleures ventes</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              {['minPrice', 'maxPrice'].map(key => (
                <label key={key}>{key === 'minPrice' ? 'Prix minimum' : 'Prix maximum'}
                  <input className={input} inputMode="numeric" pattern="[0-9]*" maxLength={12}
                    value={draft[key] || ''} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
                </label>
              ))}
            </div>
            {invalid && <p role="alert" className="text-red-600">Le minimum dépasse le maximum.</p>}
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5 accent-orange-700" checked={draft.available === '1'}
                onChange={e => setDraft({ ...draft, available: e.target.checked ? '1' : '' })} />
              En stock uniquement
            </label>
            <div className="flex gap-3">
              <button type="button" className="min-h-11 px-2" onClick={() => setDraft({})}>Réinitialiser</button>
              <button disabled={invalid} className="min-h-11 flex-1 rounded-full bg-orange-700 text-white disabled:opacity-50">Appliquer</button>
            </div>
          </form>
        </GlassModalBody>
      </GlassModal>
    </div>
  );
}
