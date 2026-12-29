export const REQUEST_TIMEOUT_MESSAGE = 'La connexion prend plus de temps que prévu. Veuillez réessayer.';

// During a rolling deployment or when an older error is still cached, normalize
// the previous public message only. Do not replace transaction-specific guidance.
export const normalizeTimeoutMessage = message =>
  typeof message === 'string' && message.trim() === 'Le serveur met trop de temps à répondre. Réessayez.'
    ? REQUEST_TIMEOUT_MESSAGE
    : message;
