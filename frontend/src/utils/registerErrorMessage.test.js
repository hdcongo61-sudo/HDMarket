import { expect, it } from 'vitest';
import { mapRegisterErrorMessage } from './registerErrorMessage';

it('reports the conflicting field only when identified by the server', () => {
  const message = (code, text) => mapRegisterErrorMessage({
    code: 'ERR_BAD_REQUEST', response: { status: 409, data: { code, message: text } }
  });
  expect(message('PHONE_ALREADY_USED')).toContain('numéro de téléphone');
  expect(message('EMAIL_ALREADY_USED')).toContain('adresse email');
  expect(message('CONFLICT_ERROR', 'Cette ressource existe déjà.')).not.toMatch(/email|téléphone|compte/);
  expect(message('IDEMPOTENCY_CONFLICT')).not.toMatch(/email|téléphone|compte/);
});
