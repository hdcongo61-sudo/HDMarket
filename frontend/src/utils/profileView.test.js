import { expect, it } from 'vitest';
import { profileView } from './profileView';

it.each(['founder', 'admin', 'manager'])('keeps %s on management and account tabs even with a shop', role => {
  const view = profileView({ role, accountType: 'shop' });
  expect(view.kind).toBe('staff');
  expect(view.tabs).toEqual(['profile', 'notifications', 'security']);
});
it('shows buyer orders without merchant tools for individuals', () => {
  expect(profileView({ role: 'user', accountType: 'person' }).tabs)
    .toEqual(['profile', 'orders', 'stats', 'notifications', 'security']);
});
it('uses merchant tools for shops', () => {
  expect(profileView({ role: 'user', accountType: 'shop' }).tabs)
    .toEqual(['profile', 'shop', 'stats', 'performance', 'notifications', 'security']);
});
