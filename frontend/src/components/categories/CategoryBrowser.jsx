import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftIcon, ChevronRightIcon, MagnifyingGlassIcon, Squares2X2Icon } from '@heroicons/react/24/outline';
import { normalizeSearchText } from '../../utils/searchText';

const countLabel = count => typeof count === 'number' ? `${count} produit${count === 1 ? '' : 's'}` : null;
const byAvailability = (a,b) => Number((b.productCount ?? 0) > 0) - Number((a.productCount ?? 0) > 0);
export const categorySections = group => {
  if (!group) return [];
  const options = group.options.filter(option => option.value !== group.id);
  const collections = options.filter(option => option.collectionParent);
  if (!collections.length) return [{ label: null, options: [...options].sort(byAvailability) }];
  const sections = ['meubles', 'decoration'].map(parent => ({
    label: parent === 'meubles' ? 'Mobilier' : 'Décoration',
    options: options.filter(option => option.value === parent || option.collectionParent === parent)
      .sort((a,b) => Number(b.value === parent) - Number(a.value === parent) || byAvailability(a,b))
  }));
  sections.push({ label: 'Autres produits de la maison', options: options.filter(option =>
    !['meubles', 'decoration'].includes(option.value) && !option.collectionParent).sort(byAvailability) });
  return sections.filter(section=>section.options.length);
};
const rowClass = 'flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left text-sm transition hover:bg-stone-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-700';
const Count = ({ count }) => typeof count === 'number' ? <span className="shrink-0 text-xs tabular-nums text-stone-500">{countLabel(count)}</span> : null;
const OptionRow = ({ option, onClose }) => <Link to={`/categories/${encodeURIComponent(option.value)}`} onClick={onClose} className={rowClass}>
  <span className="min-w-0 flex-1 font-medium text-stone-900">{option.label}</span><Count count={option.productCount} />
  <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-stone-400" />
</Link>;

export default function CategoryBrowser({ groups, selected, onSelect, onClose }) {
  const [query, setQuery] = useState('');
  const term = normalizeSearchText(query);
  const group = selected && groups.find(item => item.id === selected.id);
  const accept = value => normalizeSearchText(value || '').includes(term);
  const matches = group ? [group] : groups;
  const searching = !!term;
  const optionsFor = item => item.options.filter(option => option.value !== item.id && accept(option.label));
  const goBack = () => { setQuery(''); onSelect(null); };
  return <div className="space-y-3">
    <label className="flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3">
      <MagnifyingGlassIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-stone-500" />
      <input type="search" aria-label="Rechercher une catégorie" placeholder="Rechercher une catégorie" value={query}
        onChange={event=>setQuery(event.target.value)} className="!border-0 !bg-transparent w-full min-h-11 text-sm !shadow-none" />
    </label>
    {group ? <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" onClick={goBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-stone-700"><ArrowLeftIcon className="h-4 w-4" /> Toutes les catégories</button>
      <Link to={`/categories/${group.id}`} onClick={onClose} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#c2410c] px-3 text-sm font-semibold text-white">Voir toute la catégorie <ChevronRightIcon className="h-4 w-4"/></Link>
    </div> : <Link to="/products" onClick={onClose} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#c2410c] px-3 text-sm font-semibold text-white"><Squares2X2Icon className="h-5 w-5"/> Voir tout le catalogue</Link>}
    {!searching && !group ? <div className="overflow-hidden rounded-xl border border-stone-200 bg-white divide-y divide-stone-100">
      {groups.map(item => {
        const Icon = item.icon || Squares2X2Icon;
        return <button key={item.id} type="button" onClick={() => onSelect(item)} className={rowClass}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-orange-50 text-orange-700"><Icon aria-hidden="true" className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1 font-semibold text-stone-900">{item.label}</span>
          <Count count={item.productCount}/><ChevronRightIcon className="h-4 w-4 shrink-0 text-stone-400"/>
        </button>;
      })}
    </div> : !searching && group ? categorySections(group).map((section, idx) => (
      <section key={section.label || idx}>
        {section.label && <h3 className="mb-1 px-1 text-sm font-bold text-stone-900">{section.label}</h3>}
        <div className="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white">
          {section.options.map(option => <OptionRow key={option.value} option={option} onClose={onClose}/>)}
        </div>
      </section>
    )) : <div className="space-y-2">
      {matches.filter(item => accept(item.label) || optionsFor(item).length).map(item => (
        <section key={item.id} className="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white">
          <Link to={`/categories/${item.id}`} onClick={onClose} className={rowClass}><span className="flex-1 font-bold">{item.label}</span><Count count={item.productCount}/><ChevronRightIcon className="h-4 w-4"/></Link>
          {optionsFor(item).map(option => <OptionRow key={option.value} option={option} onClose={onClose}/>)}
        </section>
      ))}
      {!matches.some(item=>accept(item.label)||optionsFor(item).length) && <p className="py-6 text-center text-sm text-stone-600">Aucune catégorie trouvée.</p>}
    </div>}
  </div>;
}
