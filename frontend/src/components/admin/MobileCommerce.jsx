import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import api from '../../services/api';
import { summarizeCommerce } from '../../utils/commerceOverview';

const number = value => value == null ? '—' : value.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const date = day => day ? day.slice(8) + '/' + day.slice(5, 7) : '';
const panel = 'min-w-0 rounded-3xl border border-stone-200 bg-white p-4 text-stone-900 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:text-white';
const stages = [
  ['open', 'En cours', '#f97316'], ['shipping', 'Livraison ou retrait', '#6366f1'],
  ['completed', 'Finalisées', '#059669'], ['issue', 'Litige ou retard', '#be123c'], ['cancelled', 'Annulées', '#a8a29e']
];
const metrics = { value: 'Montant commandé', orders: 'Commandes', paid: 'Montant payé' };

function Performance({ data, market, preferredCurrency }) {
  const [period, setPeriod] = useState(7);
  const [metric, setMetric] = useState('value');
  const [choice, setChoice] = useState(preferredCurrency);
  const currencies = [...new Set(data.rows.map(row => row.currency))].sort();
  const currency = currencies.includes(choice) ? choice : currencies[0];
  const { series, stages: counts, current, previous } = summarizeCommerce(data, currency, period);
  const total = current.orders + counts.cancelled;
  const amount = value => number(value) + (currency ? ' ' + currency : '');
  const format = metric === 'orders' ? number : amount;
  const baseline = previous[metric];
  const delta = baseline ? Math.round(100 * (current[metric] - baseline) / baseline) : null;
  return <>
    <section className="min-w-0 rounded-3xl bg-[#132e2b] p-4 text-white shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold text-emerald-100">{market || 'Ventes'} · {data.generatedAt.slice(11, 16)} UTC</p>
        <div className="flex rounded-xl bg-black/20 p-1">
          {[7, 30].map(days => <button key={days} type="button" aria-pressed={period === days}
            onClick={() => setPeriod(days)}
            className={'no-ui-btn min-h-10 rounded-lg px-3 text-xs font-bold ' + (period === days ? 'bg-white text-emerald-950' : 'text-white')}>
            {days} jours
          </button>)}
        </div>
      </div>
      {currencies.length > 1 && <select aria-label="Devise" className="mt-2 min-h-11 rounded-lg bg-white px-3 text-sm text-stone-900"
        value={currency} onChange={event => setChoice(event.target.value)}>
        {currencies.map(code => <option key={code}>{code}</option>)}
      </select>}
      <div className="mt-4" aria-live="polite">
        <h2 className="text-sm font-medium text-emerald-100">{metrics[metric]}</h2>
        <p className="my-1 text-[clamp(1.35rem,6vw,2rem)] font-black tracking-tight [overflow-wrap:anywhere]">{format(current[metric])}</p>
        <p className="text-xs text-emerald-100">
          {delta !== null && <strong className={delta < 0 ? 'text-orange-200' : 'text-emerald-300'}>{delta > 0 ? '+' : ''}{delta} % · </strong>}
          {period} jours précédents · {format(baseline)}
        </p>
      </div>
      {current.orders ? <div className="mt-3 h-40 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={series} margin={{ left: 18, right: 18, top: 10, bottom: 0 }}>
            <defs><linearGradient id="mobileSales" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#5eead4" stopOpacity={0.48} />
              <stop offset="100%" stopColor="#5eead4" stopOpacity={0} />
            </linearGradient></defs>
            <CartesianGrid vertical={false} stroke="#ffffff22" strokeDasharray="3 5" />
            <XAxis dataKey="day" tickFormatter={date} tick={{ fill: '#ccfbf1', fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={15} />
            <Tooltip labelFormatter={date} formatter={value => [format(value), metrics[metric]]}
              contentStyle={{ background: '#132e2b', borderRadius: 12, fontSize: 12 }} />
            <Area type="linear" dataKey={metric} isAnimationActive={false} stroke="#5eead4" strokeWidth={3} fill="url(#mobileSales)" />
          </AreaChart>
        </ResponsiveContainer>
      </div> : <p className="py-6 text-sm">Aucune commande hors annulations sur cette période.</p>}
      <div className="mt-2 grid grid-cols-3 gap-1">
        {Object.keys(metrics).map(key => <button key={key} type="button" aria-pressed={key === metric}
          onClick={() => setMetric(key)} className={'no-ui-btn min-h-12 rounded-xl px-1 text-xs font-bold [overflow-wrap:anywhere] ' +
            (key === metric ? 'bg-emerald-200 text-emerald-950' : 'bg-white/10 text-white')}>
          {metrics[key]}
        </button>)}
      </div>
      <p className="mt-3 text-xs leading-5 text-emerald-100">Par date de commande, hors annulations. Journée en cours incluse.</p>
      <details className="text-xs"><summary className="cursor-pointer py-3 font-bold">Détail par jour</summary>
        {series.map(day => <div key={day.day} className="flex justify-between border-t border-white/10 py-2">
          <span>{date(day.day)}</span><strong>{format(day[metric])}</strong>
        </div>)}
      </details>
    </section>
    <section className={panel}>
      <div className="grid grid-cols-2 gap-3 border-b border-stone-200 pb-4 dark:border-neutral-700">
        <div><p className="text-xs">Hors annulations</p><strong className="text-lg">{number(current.orders)} cmd.</strong></div>
        <div><p className="text-xs">Panier moyen</p><strong className="text-lg [overflow-wrap:anywhere]">{current.orders ? amount(current.value / current.orders) : '—'}</strong></div>
      </div>
      <h2 className="mt-4 font-black">État des commandes · {number(total)}</h2>
      {total > 0 && <div className="my-3 flex h-3 overflow-hidden rounded-full" aria-hidden="true">
        {stages.map(([key,,color]) => <span key={key} style={{ background: color, width: counts[key] * 100 / total + '%' }} />)}
      </div>}
      {stages.map(([key, label, color]) => <div key={key} className="flex items-center gap-2 py-1 text-sm">
        <span className="h-2 w-2 rounded-full" style={{ background: color }} />{label}
        <b className="ml-auto">{number(counts[key])}</b>
      </div>)}
    </section>
  </>;
}

export default function MobileCommerce({ countryId, market, preferredCurrency, userId, tasks, online, traffic, minutes, stats, onDetails }) {
  const report = useQuery({
    queryKey: ['admin-commerce', userId, countryId],
    queryFn: async ({ signal }) => (await api.get('/admin/commerce-overview', {
      params: { countryId }, signal, skipCache: true
    })).data,
    staleTime: 60000, refetchInterval: 300000, retry: 1, gcTime: 0
  });
  return <div className="min-w-0 space-y-4">
    {report.isError && <div role="alert" className={panel}>Ventes indisponibles.
      <button type="button" className="ml-2 min-h-11 font-bold underline" onClick={() => report.refetch()}>Réessayer</button>
    </div>}
    {report.isPending && <div role="status" className={panel}>Chargement des ventes…</div>}
    {!report.isError && report.data && <Performance preferredCurrency={preferredCurrency} key={countryId} data={report.data} market={market} />}
    <section className={panel}>
      <h2 className="font-black">À traiter</h2>
      {[...tasks].sort((a, b) => b.count - a.count).map(({ key, label, count, to, icon: Icon }) =>
        <Link key={key} to={to} className="flex min-h-12 items-center gap-3 border-b border-stone-100 text-sm last:border-0 dark:border-neutral-800">
          <Icon className="h-5 w-5 shrink-0 text-orange-600" />{label}
          <strong className={'ml-auto rounded-lg px-2 py-1 ' + (count ? 'bg-orange-100 text-orange-900' : '')}>{number(count)}</strong>
          <span aria-hidden="true">›</span>
        </Link>)}
    </section>
    <section className={panel}>
      <h2 className="font-black">Activité de l’application</h2>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {[[online?.totalOnline, 'En ligne'], [traffic?.pageViews, 'Vues · ' + minutes + ' min'],
          [stats?.users?.newLast30Days, 'Inscrits · 30 jours'], [stats?.users?.shops, 'Boutiques'],
          [stats?.products?.approved, 'Annonces publiées'], [stats?.engagement?.favorites, 'Favoris']].map(([value, label]) =>
          <div key={label} className="rounded-2xl bg-stone-50 p-3 dark:bg-neutral-800">
            <strong className="block text-lg">{number(value)}</strong><span className="text-xs">{label}</span>
          </div>)}
      </div>
    </section>
    <button type="button" onClick={onDetails} className="min-h-12 w-full rounded-2xl bg-orange-700 px-3 font-bold text-white">Afficher le tableau complet</button>
  </div>;
}
