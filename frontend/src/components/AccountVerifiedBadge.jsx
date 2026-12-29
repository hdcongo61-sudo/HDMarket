import React from 'react';
import VerifiedBadge from './VerifiedBadge';
import { hasVerifiedContact } from '../utils/normalizeUser';

export default function AccountVerifiedBadge({ user }) {
  if (!hasVerifiedContact(user)) return null;
  return (
    <VerifiedBadge verified verifiedLabel="Compte vérifié" className="shrink-0 whitespace-nowrap" />
  );
}
