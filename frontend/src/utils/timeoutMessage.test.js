import { describe, expect, it } from 'vitest';
import { normalizeTimeoutMessage, REQUEST_TIMEOUT_MESSAGE } from './timeoutMessage.js';

describe('public timeout message', () => {
  it('replaces an older backend message', () => {
    expect(normalizeTimeoutMessage('Le serveur met trop de temps à répondre. Réessayez.'))
      .toBe('La connexion prend plus de temps que prévu. Veuillez réessayer.');
  });
  it.each([
    REQUEST_TIMEOUT_MESSAGE,
    'Action en cours de confirmation. Synchronisation automatique.',
    'PawaPay met trop de temps à répondre. Vérifiez le statut avant de recommencer.',
    'Connexion indisponible. Vérifiez internet puis réessayez.'
  ])('preserves %s', message => {
    expect(normalizeTimeoutMessage(message)).toBe(message);
  });
});
