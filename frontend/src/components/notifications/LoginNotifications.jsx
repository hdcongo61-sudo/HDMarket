import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import GlassModal, { GlassModalBody, GlassModalHeader } from '../ui/GlassModal';
import api, { clearCache } from '../../services/api';
import { triggerNotificationsRefresh } from '../../hooks/useUserNotifications';
import { resolveNotificationLink } from '../../utils/notificationLinks';

export default function LoginNotifications({ user, session, setSession }) {
  const [alerts, setAlerts] = useState([]);
  const dismiss = useCallback(() => {
    setSession(current => current === session ? null : current);
  }, [session, setSession]);

  useEffect(() => {
    let active = true;
    setAlerts([]);
    const fetchPreview = () => api.get('/users/notifications?view=login', {
      skipCache: true,
      headers: { 'x-skip-cache': '1' }
    });
    // The login redirect cancels requests started on the previous route.
    fetchPreview().catch(error => {
      if (active && (error.isCanceled || error.code === 'ERR_CANCELED')) return fetchPreview();
      throw error;
    }).then(({ data }) => {
      if (!active) return;
      const unread = Array.isArray(data?.alerts)
        ? data.alerts.filter(item => item?._id && item.isNew && !item.readAt).slice(0, 4)
        : [];
      if (unread.length) setAlerts(unread);
      else dismiss();
    }).catch(() => {
      if (active) dismiss();
    });
    return () => { active = false; };
  }, [dismiss]);

  const markRead = id => {
    void api.patch('/users/notifications/read', { notificationIds: [id] })
      .then(() => clearCache('/users/notifications'))
      .then(() => triggerNotificationsRefresh())
      .catch(() => {});
  };

  if (!alerts.length) return null;
  return (
    <GlassModal isOpen swipeToDismiss onClose={dismiss} size="md" ariaLabel="Notifications non lues">
      <GlassModalHeader title="Notifications non lues" onClose={dismiss} />
      <GlassModalBody>
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-700">
          {alerts.map(alert => (
            <li key={alert._id}>
              <details className="group" onToggle={event => {
                if (event.currentTarget.open && alert.type === 'onboarding') void api.post('/users/notifications/' + alert._id + '/onboarding-open', {}, { keepOnNavigation: true, silentGlobalError: true, matchesAuthSession: token => (token || '') === (user?.token || '') }).catch(() => {});
                if (event.currentTarget.open && alert.isNew) {
                  setAlerts(items => items.map(item => item._id === alert._id ? { ...item, isNew: false } : item));
                  markRead(alert._id);
                }
              }}>
                <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-2 py-3 hover:bg-orange-50 dark:hover:bg-neutral-800 [&::-webkit-details-marker]:hidden">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-orange-100 text-orange-700">
                  <BellIcon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1 break-words">
                  <span className="line-clamp-1 group-open:line-clamp-none [overflow-wrap:anywhere] text-sm font-bold text-neutral-900 dark:text-white">
                    {alert.title || 'Nouvelle notification'}
                  </span>
                  <span className="line-clamp-2 group-open:hidden text-sm text-neutral-600 dark:text-neutral-300">{alert.message}</span>
                </span>
                <ChevronRightIcon className="h-4 w-4 shrink-0 text-neutral-500 group-open:rotate-90" />
                </summary>
                <div className="px-2 pb-4">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{alert.message}</p>
                  {resolveNotificationLink(alert, user) && (
                    <Link to={resolveNotificationLink(alert, user)} onClick={() => {
                      void api.post('/users/notifications/' + alert._id + '/click', {}, { keepOnNavigation: true, silentGlobalError: true, matchesAuthSession: token => (token || '') === (user?.token || '') }).catch(() => {});
                      dismiss();
                    }} className="mt-3 inline-flex min-h-11 items-center rounded-full bg-orange-700 px-4 text-sm font-bold text-white">
                      {alert.actionLabel || 'Ouvrir'}
                    </Link>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
        <Link to="/notifications" onClick={dismiss}
          className="mt-3 flex min-h-11 items-center justify-center rounded-full bg-orange-700 px-4 text-sm font-bold text-white">
          Voir toutes les notifications
        </Link>
      </GlassModalBody>
    </GlassModal>
  );
}
