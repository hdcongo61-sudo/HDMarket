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
