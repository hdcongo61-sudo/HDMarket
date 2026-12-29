// Only use persisted contact data. Shop certification and payout ownership are separate.
export const hasVerifiedContact = user => Boolean(
  (user?.emailVerified === true && user.email?.trim()) ||
  (user?.phoneVerified === true && user.phone?.trim())
);
