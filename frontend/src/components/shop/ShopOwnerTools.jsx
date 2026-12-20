import React from 'react';
import { Link } from 'react-router-dom';

const actions = [
  ['/seller/products?create=1', '+ Ajouter un produit'],
  ['/profile', 'Modifier la boutique'],
  ['/seller/products', 'Mes produits'],
  ['/seller/promo-codes', 'Promotions'],
  ['/seller/analytics', 'Statistiques']
];

export default function ShopOwnerTools({ preview, setPreview }) {
  return (
    <nav aria-label="Gestion de ma boutique" className="flex items-center gap-2 overflow-x-auto bg-white p-2 text-xs font-bold dark:bg-neutral-900">
      <button type="button" onClick={() => setPreview(!preview)}
        className="min-h-11 shrink-0 rounded-full bg-neutral-900 px-4 text-white dark:bg-white dark:text-black">
        {preview ? 'Quitter l’aperçu' : 'Aperçu client'}
      </button>
      {!preview && actions.map(([to, label]) => (
        <Link key={to} to={to} className="flex min-h-11 shrink-0 items-center rounded-full bg-orange-50 px-4 text-orange-900">{label}</Link>
      ))}
    </nav>
  );
}
