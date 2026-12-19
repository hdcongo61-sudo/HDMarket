import React, { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellIcon, XMarkIcon } from '@heroicons/react/24/outline';
import AuthContext from '../context/AuthContext';
import usePushNotifications from '../hooks/usePushNotifications';
import LoginNotifications from './notifications/LoginNotifications';

export default function PushNotificationsManager() {
  const { user, loginPreview, setLoginPreview } = useContext(AuthContext);
  usePushNotifications(user);
  const [notice, setNotice] = useState(null);
  const userId = user?._id || user?.id;
  useEffect(() => {
    setNotice(null);
    if (!userId) return;
    const receive = ({ detail }) => {
      if (detail?.link && document.visibilityState === 'visible') setNotice(detail);
    };
    window.addEventListener('hdmarket:notification-link', receive);
    return () => window.removeEventListener('hdmarket:notification-link', receive);
  }, [userId]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (userId && loginPreview?.userId === userId) {
    return <LoginNotifications key={userId} user={user} session={loginPreview} setSession={setLoginPreview} />;
  }
  if (!notice) return null;
  return (
    <aside aria-live="polite" className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+12px)] z-[1100] mx-auto flex max-w-md items-center rounded-2xl border border-orange-200 bg-white p-1 text-neutral-900 shadow-xl dark:bg-neutral-900 dark:text-white">
      <Link to={notice.link} onClick={() => setNotice(null)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 px-3 py-2">
        <BellIcon className="h-5 w-5 shrink-0 text-orange-600" />
        <span className="line-clamp-2 text-sm font-bold">{notice.title}</span>
      </Link>
      <button type="button" aria-label="Fermer la notification" onClick={() => setNotice(null)} className="grid h-11 w-11 place-items-center">
        <XMarkIcon className="h-5 w-5" />
      </button>
    </aside>
  );
}
