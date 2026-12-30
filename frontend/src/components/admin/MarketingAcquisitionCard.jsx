import React from 'react';
const names = { facebook: 'Facebook', tiktok: 'TikTok', instagram: 'Instagram' };
const media = { paid_social: 'Publicité (UTM)', organic_social: 'Publication (UTM)', social: 'Social (UTM)', referral: 'Site référent', unknown: 'Type non précisé' };
const num = (n) => Number(n || 0).toLocaleString('fr-FR');

export default function MarketingAcquisitionCard({ data, loading }) {
  return (
    <section aria-labelledby="marketing-acquisition-title" className="min-w-0 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950 sm:p-6">
      <h2 id="marketing-acquisition-title" className="text-base font-bold text-neutral-900 dark:text-white">Acquisition marketing · 30 jours</h2>
      <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
        Commandes vendeurs avec paiement enregistré, y compris les achats sans compte. Sources indicatives transmises par le navigateur avec accord statistique (UTM ou site référent), pas des clics publicitaires vérifiés.
      </p>
      {loading && !data ? <p role="status" className="mt-4 text-sm text-neutral-500">Chargement…</p> :
        !data ? <p role="status" className="mt-4 text-sm text-neutral-500">Données momentanément indisponibles.</p> :
        !data.rows?.length ? <p className="mt-4 rounded-xl bg-neutral-50 p-3 text-sm text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300">Aucune commande payée avec une source de campagne renseignée sur la période. Les commandes sans source identifiable ne sont pas attribuées.</p> :
        <div className="mt-4 space-y-3">
          <p className="text-xs text-neutral-500">Jusqu’aux 30 groupes les plus fréquents, séparés par devise.</p>
          {data.rows.map(row => (
            <article key={JSON.stringify([row.source, row.medium, row.evidence, row.campaign, row.currency])}
              className="min-w-0 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <h3 className="break-words text-sm font-semibold text-neutral-900 dark:text-white">{names[row.source] || row.source} · {media[row.medium] || 'Source déclarée'}</h3>
                <span className="text-xs text-neutral-500">{row.evidence === 'utm' ? 'Libellé UTM' : 'Référent'}</span>
              </div>
              {row.campaign && <p className="mt-1 break-all text-xs text-neutral-500">{row.campaign}</p>}
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm text-neutral-700 dark:text-neutral-300 sm:grid-cols-4">
                <div><dt className="text-xs text-neutral-500">Paiement enregistré</dt><dd className="font-bold">{num(row.paymentRecorded)}</dd></div>
                <div><dt className="text-xs text-neutral-500">Terminées</dt><dd className="font-bold">{num(row.completed)}</dd></div>
                <div><dt className="text-xs text-neutral-500">Annulées / remboursement</dt><dd className="font-bold">{num(row.cancelledOrRefund)}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-neutral-500">Montant payé hors annulations / remboursements</dt><dd className="break-words font-bold">{num(row.grossPaidExcludingCancellation)} {row.currency}</dd></div>
              </dl>
            </article>
          ))}
        </div>}
      <p className="mt-3 text-xs text-neutral-500">
        Montants de paiement bruts, non assimilables à un revenu HDMarket. Les clics, visites, coûts publicitaires et taux de conversion ne sont pas calculés ici : aucun dénominateur publicitaire fiable n’est fourni. Les données des liens intelligents restent distinctes dans Social Commerce (ne pas additionner les rapports).
      </p>
    </section>
  );
}
