import { expect, it } from 'vitest';
import { verificationEmail, resetEmail, roleEmail, notificationEmail, events } from './emailTemplates.js';
const user = { email: 'test@example.invalid', emailVerified: true };
const event = { type: 'order_placed', channels: ['EMAIL'] };

it.each(Object.keys(events))('renders private %s notification', type => {
  const mail = notificationEmail({ ...event, type, message: 'private message' }, user);
  expect(mail.to).toBe(user.email);
  expect(mail.html).toContain('/notifications');
  expect(mail.text).toContain('/notifications');
  expect(mail.html).not.toContain('private message');
});
it('requires verified, eligible recipients and an explicit email channel', () => {
  expect(notificationEmail(event, { ...user, emailVerified: false })).toBeNull();
  expect(notificationEmail(event, { ...user, notificationPreferences: { order_created: false } })).toBeNull();
  expect(notificationEmail({ ...event, channels: ['PUSH'] }, user)).toBeNull();
  expect(notificationEmail({ ...event, type: 'promotional' }, user)).toBeNull();
});
it('escapes names and preserves reset expiry and verification codes', () => {
  expect(roleEmail('<img>', 'Admin').html).toContain('&lt;img&gt;');
  expect(resetEmail('https://example.invalid/reset', 15, 'par le fondateur').html).toContain('15 minutes');
  const code = verificationEmail('registration', '012345');
  expect(code.html).toContain('012345');
  expect(code.text).toContain('012345');
  expect(code.subject).not.toContain('012345');
});

it('renders a branded welcome with a real guide link, safely escaped name, and qualified benefits', async () => {
  const { welcomeEmail } = await import('./emailTemplates.js');
  const mail = welcomeEmail('<Oumar>');
  expect(mail.subject).toBe('Bienvenue sur HDMarket !');
  expect(mail.html).toContain('&lt;Oumar&gt;');
  expect(mail.html).not.toContain('<Oumar>');
  expect(mail.html).toContain('https://www.hdmarket.store/icons/launch-app-icon.png');
  expect(mail.html).toContain('https://www.hdmarket.store/guide');
  expect(mail.text).toContain('https://www.hdmarket.store/guide');
  expect(mail.text).toContain('retrait en boutique');
  expect(mail.text).toContain('Selon le produit et les options disponibles');
  expect(mail.text).toContain('proche');
});
it('sends a welcome only to the verified address captured at new registration', async () => {
  const { welcomeEmailAddressHash } = await import('./emailTemplates.js');
  const welcome = { type: 'welcome_email', channels: ['EMAIL'], snapshot: { actorName: 'Oumar Diallo' },
    metadata: { welcomeEmailAddressHash: welcomeEmailAddressHash(user.email) } };
  expect(notificationEmail(welcome, user)).toMatchObject({ to: user.email, subject: 'Bienvenue sur HDMarket !' });
  expect(notificationEmail(welcome, { ...user, email: 'changed@example.invalid' })).toBeNull();
  expect(notificationEmail(welcome, { ...user, emailVerified: false })).toBeNull();
  expect(notificationEmail(welcome, { ...user, isBlocked: true })).toBeNull();
  expect(notificationEmail(welcome, { ...user, notificationPreferences: { welcome_email: false } })).toBeNull();
  expect(notificationEmail({ ...welcome, channels: ['IN_APP'] }, user)).toBeNull();
});
