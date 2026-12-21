import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';

export default function DailyRecap({ shop }) {
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const tomorrow = new Date(now);
    tomorrow.setHours(24, 0, 0, 0);
    const timer = setTimeout(update, Math.max(1, tomorrow - Date.now()));
    window.addEventListener('focus', update);
    return () => { clearTimeout(timer); window.removeEventListener('focus', update); };
  }, [now]);
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - offset);
  const next = new Date(date);
  next.setDate(next.getDate() + 1);
  const start = date.toISOString(), end = next.toISOString();
  useEffect(() => {
    const controller = new AbortController();
    api.get('/orders/daily-recap', { params: { start, end }, signal: controller.signal, silentGlobalError: true })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ start, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ start, error: true }); });
    return () => controller.abort();
  }, [start, end, retry]);
  const current = result?.start === start ? result : null;
  const links = [['Mes commandes', '/orders'], ['Mes favoris', '/favorites'], ['Paiements par un proche', '/sponsorships']];
  if (shop) links.push(['Suivre mes ventes', '/seller/analytics']);
  return <section aria-label="Récapitulatif des achats" className="my-5 rounded-2xl border border-stone-200 bg-white p-5 text-stone-900 shadow-sm dark:border-neutral-700 dark:bg-neutral-900 dark:text-white">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-black">Mes achats du jour</h2>
        <p className="text-sm opacity-70">{date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      <div className="flex gap-1 rounded-full bg-stone-100 p-1">{['Aujourd’hui', 'Hier'].map((label, index) =>
        <button key={label} type="button" aria-pressed={offset === index} onClick={() => setOffset(index)}
          className={'rounded-full px-4 py-2 text-sm font-bold ' + (offset === index ? 'bg-neutral-900 text-white' : 'text-stone-700')}>{label}</button>)}</div>
    </div>
    <div aria-live="polite" className="my-4">
      {!current ? <p>Chargement du récapitulatif…</p> : current.error ?
        <p>Récapitulatif indisponible. <button className="underline" onClick={() => { setResult(null); setRetry(n => n + 1); }}>Réessayer</button></p> :
        <><dl className="grid grid-cols-2 gap-3">{[['Commandes passées', current.data.placed], ['Commandes livrées', current.data.delivered]].map(([label, count]) =>
          <div key={label} className="rounded-xl bg-orange-50 p-4 text-stone-900"><dt className="text-sm">{label}</dt><dd className="text-3xl font-black tabular-nums">{count}</dd></div>)}</dl>
          {current.data.latest && <Link className="mt-3 block truncate font-semibold underline" to={'/orders/detail/' + current.data.latest.id}>Dernière commande · {current.data.latest.title}</Link>}</>}
    </div>
    <nav aria-label="Accès rapides" className="flex flex-wrap gap-2">{links.map(([label, path]) =>
      <Link key={path} to={path} className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold hover:border-orange-500">{label}</Link>)}</nav>
  </section>;
}
