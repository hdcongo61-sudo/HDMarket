import { expect, it } from 'vitest';
import { diagnosticError, diagnosticRoute, scrubDiagnosticEvent } from './errorDiagnostics.js';

it('uses route templates in place of personal identifiers and checkout codes', () => {
  expect(diagnosticRoute({ originalUrl: '/api/orders/private?token=sensitive',
    route: { path: '/:id' } })).toBe('/api/orders/:id');
  expect(diagnosticRoute({ originalUrl: '/api/auth?code=private' })).toBe('/[unmatched]');
});

it('keeps stack locations without copying the original error or its properties', () => {
  const err = new Error('private data');
  err.stack = 'Error: private data\nprivate body\n    at checkout (app.js:10:3)';
  err.request = { authorization: 'private credential' };
  const safe = diagnosticError(err, 'SERVER_ERROR');
  expect(safe.stack).toContain('app.js:10:3');
  expect(safe.stack).not.toContain('private');
  expect(safe.request).toBeUndefined();
});

it('removes raw requests, profiles and breadcrumbs from external diagnostics', () => {
  expect(scrubDiagnosticEvent({
    request: { method: 'POST', url: 'private', headers: { cookie: 'private' }, data: 'private' },
    user: { email: 'private' }, breadcrumbs: [{ message: 'private' }]
  })).toEqual({ request: { method: 'POST' } });
});
