export const mapRegisterErrorMessage = (error, isFrench = true) => {
  const status = Number(error?.response?.status || 0);
  const code = String(error?.response?.data?.code || error?.code || '').toUpperCase();
  const rawMessage = String(error?.response?.data?.message || error?.message || '').toLowerCase();

  if (status === 429) {
    return error.response?.data?.message || (isFrench ? 'Trop de tentatives. Réessayez plus tard.' : 'Too many attempts. Please try again later.');
  }
  if (error?.isTimeout || code === 'ECONNABORTED' || code.includes('TIMEDOUT') || rawMessage.includes('timeout')) {
    return isFrench ? 'La demande prend plus de temps que prévu. Réessayez dans un instant.' : 'The request is taking longer than expected. Please try again shortly.';
  }
  if (code === 'PHONE_ALREADY_USED' || rawMessage === 'téléphone déjà utilisé') {
    return isFrench ? 'Ce numéro de téléphone est déjà associé à un compte.' : 'This phone number is already linked to an account.';
  }
  if (code === 'EMAIL_ALREADY_USED' || rawMessage === 'email already used') {
    return isFrench ? 'Cette adresse email est déjà associée à un compte.' : 'This email address is already linked to an account.';
  }
  if (code === 'ACCOUNT_EXISTS') {
    return isFrench ? 'Un compte existe déjà. Utilisez la page de connexion.' : 'An account already exists. Please sign in.';
  }
  if (code === 'REGISTRATION_EMAIL_REQUIRED') {
    return isFrench ? 'Actualisez HDMarket pour confirmer votre compte par e-mail.' : 'Refresh HDMarket to confirm your account by email.';
  }
  if (status === 409) {
    return isFrench ? 'Impossible de terminer cette demande. Veuillez réessayer.' : 'This request could not be completed. Please try again.';
  }
  if (status === 403 && code === 'AUTH_PROVIDER_DISABLED' && error?.response?.data?.message) {
    return error.response.data.message;
  }
  // 400s are validation errors — the backend now returns a clean, human
  // (French) message (see backend/middlewares/validate.js), so it's safe
  // and more useful to show it directly instead of a generic "retry" line
  // that hides an actually-fixable problem (e.g. a field that's too short).
  if (status === 400 && error?.response?.data?.message) {
    return error.response.data.message;
  }
  if (status >= 500) {
    return isFrench
      ? 'Service temporairement indisponible. Veuillez réessayer.'
      : 'Service temporarily unavailable. Please retry.';
  }
  return isFrench
    ? 'Impossible de créer le compte pour le moment. Veuillez réessayer.'
    : 'Unable to create account right now. Please retry.';
};
