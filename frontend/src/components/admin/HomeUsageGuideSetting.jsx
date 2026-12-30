import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpenIcon, DevicePhoneMobileIcon, ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import { useCountry } from '../../context/CountryContext';
import { useToast } from '../../context/ToastContext';
import api, { clearCache } from '../../services/api';
import { emitSettingsRefresh } from '../../utils/settingsRefresh';

const settings = {
  guide: { key: 'show_home_usage_guide', id: 'home-guide-setting', title: 'Guide d’utilisation sur l’accueil', icon: BookOpenIcon,
    description: country => `Affiche le lien « Comment ça marche ? » sur mobile et desktop pour ${country}. La page et ses vidéos restent accessibles par lien direct et depuis les autres pages lorsque le raccourci est masqué.`, path: '/guide', link: 'Voir le guide', subject: 'Le guide', testId: 'admin-home-guide-switch' },
  pwa: { key: 'show_home_pwa_install', id: 'home-pwa-setting', title: 'Installation HDMarket sur l’accueil', icon: DevicePhoneMobileIcon,
    description: country => `Invite les visiteurs à installer HDMarket depuis l’accueil pour ${country}. Les utilisateurs de l’application installée ne voient pas ce bandeau et le guide reste accessible.`, path: '/installer-application', link: 'Voir le guide d’installation', subject: 'Le bandeau d’installation', testId: 'admin-home-pwa-switch' }
};
const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 focus-visible:ring-offset-2';

function CountryGuideSetting({ countryId, countryName, setting }) {
  const { key: KEY, id, title, icon: Icon, description, path, link, subject, testId } = setting;
  const { showToast } = useToast();
  const [visible, setVisible] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get('/admin/config/runtime', {
      params: { countryId, category: 'ui' },
      skipCache: true,
      silentGlobalError: true,
      headers: { 'x-skip-cache': '1' }
    }).then(({ data }) => {
      if (!active) return;
      const entry = data?.items?.find(item => item.key === KEY);
      // An unavailable endpoint must not be mistaken for an enabled switch.
      setVisible(typeof entry?.value === 'boolean' ? entry.value : null);
    }).catch(() => {
      if (active) setVisible(null);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [countryId, retry, KEY]);

  const toggle = useCallback(async () => {
    if (visible === null || loading || saving) return;
    setSaving(true);
    try {
      const { data } = await api.patch(`/admin/config/runtime/${KEY}`, {
        value: !visible,
        countryId
      }, { silentGlobalError: true });
      const updated = data?.item?.value;
      if (typeof updated !== 'boolean') throw new Error('Réponse invalide.');
      setVisible(updated);
      try { await clearCache('/settings'); } catch { /* Server already saved; refresh remains useful. */ }
      emitSettingsRefresh();
      showToast(updated ? `${subject} est visible sur l’accueil.` : `${subject} est masqué de l’accueil.`, { variant: 'success' });
    } catch (error) {
      showToast(error.response?.data?.message || 'Impossible de modifier ce réglage d’accueil.', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  }, [visible, loading, saving, countryId, showToast, KEY, subject]);

  return (
    <section className="mb-5 rounded-2xl border border-orange-100 bg-[#fff8ef] p-4" aria-labelledby={`${id}-title`}>
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-100 text-orange-800"><Icon aria-hidden="true" className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-title`} className="text-sm font-black text-gray-900">{title}</h3>
          <p id={`${id}-description`} className="mt-1 text-xs leading-5 text-gray-600">{description(countryName)}</p>
          <p role="status" className={`mt-2 text-xs font-bold ${visible === true ? 'text-emerald-800' : 'text-gray-600'}`}>
            {loading ? 'Chargement du réglage…' : saving ? 'Enregistrement…' : visible === null ? (KEY === 'show_home_pwa_install' ? 'Réglage installation indisponible' : 'Réglage indisponible') : visible ? 'Visible sur l’accueil' : 'Masqué de l’accueil'}
          </p>
        </div>
        <button type="button" role="switch" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
          aria-checked={visible === true} disabled={loading || saving || visible === null}
          onClick={toggle} data-testid={testId}
          className={`inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl px-1 disabled:cursor-not-allowed disabled:opacity-60 ${focus}`}>
          <span aria-hidden="true" className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 ${visible === true ? 'bg-emerald-600' : 'bg-gray-300'}`}>
            <span className={`h-5 w-5 rounded-full bg-white shadow motion-safe:transition-transform ${visible === true ? 'translate-x-5' : ''}`} />
          </span>
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link to={path} className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-bold text-orange-900 ${focus}`}>{link} <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-4 w-4" /></Link>
        {!loading && visible === null && <button type="button" className={`inline-flex min-h-11 items-center rounded-lg px-2 text-xs font-bold text-orange-900 ${focus}`} onClick={() => setRetry(value => value + 1)}>Réessayer</button>}
      </div>
    </section>
  );
}

export default function HomeUsageGuideSetting({ kind = 'guide' }) {
  const setting = settings[kind] || settings.guide;
  const { country, loading } = useCountry();
  const countryId = String(country?.id || country?._id || '');
  if (loading || !countryId) return (
    <div className="mb-5 rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <h3 className="text-sm font-black text-gray-900">{setting.title}</h3>
      <p className="mt-1 text-xs text-gray-600">{loading ? 'Chargement du pays actif…' : 'Sélectionnez un pays pour modifier ce réglage.'}</p>
    </div>
  );
  return <CountryGuideSetting key={`${countryId}:${setting.key}`} setting={setting} countryId={countryId} countryName={country?.name || 'le pays actif'} />;
}
