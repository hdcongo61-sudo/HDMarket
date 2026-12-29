import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheckIcon, ArrowRightIcon } from '@heroicons/react/24/outline';
import AccountVerifiedBadge from '../AccountVerifiedBadge';

export default function StaffProfileHeader({ user, label, photo }) {
  return (
    <section className="mb-5 flex flex-wrap items-center gap-4 rounded-3xl bg-neutral-950 p-5 text-white sm:p-7">
      {photo ? <img className="h-14 w-14 rounded-2xl object-cover" src={photo} alt="" /> :
        <ShieldCheckIcon className="h-14 w-14 rounded-2xl bg-orange-500/15 p-3 text-orange-400" />}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-wider text-orange-300">{label}</p>
        <h1 className="my-1 truncate text-xl font-black">{user.name || 'Mon compte'}</h1>
        <AccountVerifiedBadge user={user} />
      </div>
      <Link to="/admin" className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-neutral-900 sm:w-auto">
        Ouvrir l’administration <ArrowRightIcon className="h-4 w-4" />
      </Link>
    </section>
  );
}
