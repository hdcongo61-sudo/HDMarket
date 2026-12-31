import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Notification from '../models/notificationModel.js';
import User from '../models/userModel.js';
import { enqueueNotificationJob } from '../queues/notificationQueue.js';
import { dispatchNotificationPayload } from './notificationDispatcher.js';
import { createNotification } from './notificationService.js';

vi.mock('../queues/notificationQueue.js', () => ({ enqueueNotificationJob: vi.fn(async () => ({ id: 'queued' })) }));
vi.mock('./notificationDispatcher.js', () => ({ dispatchNotificationPayload: vi.fn(async () => ({ delivered: true })) }));
const id = 'a'.repeat(24);
const payload = { userId: id, actorId: id, allowSelf: true, type: 'welcome_email',
  channels: ['EMAIL'], pushEnabled: false, socketEnabled: false, dedupeKey: 'welcome-email:v1', entityType: 'user', entityId: id };
beforeEach(() => {
  vi.spyOn(User, 'findById').mockReturnValue({ select: () => ({ lean: async () => ({ name: 'Test', notificationPreferences: {} }) }) });
  vi.spyOn(Notification, 'create').mockImplementation(async data => ({ ...data, _id: 'b'.repeat(24) }));
  vi.spyOn(Notification, 'updateOne').mockResolvedValue({ matchedCount: 1 });
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

it('leaves an existing welcome notification and its delivery id unchanged on a duplicate invocation', async () => {
  const existing = { _id: 'b'.repeat(24), delivery: { id: 'original', status: 'delivered' }, save: vi.fn() };
  vi.spyOn(Notification, 'findOne').mockReturnValue({ sort: async () => existing });
  const result = await createNotification(payload);
  expect(result).toBe(existing);
  expect(Notification.findOne).toHaveBeenCalledWith({ user: id, dedupeKey: 'welcome-email:v1' });
  expect(existing.delivery.id).toBe('original');
  expect(existing.save).not.toHaveBeenCalled();
  expect(Notification.create).not.toHaveBeenCalled();
  expect(enqueueNotificationJob).not.toHaveBeenCalled();
  expect(dispatchNotificationPayload).not.toHaveBeenCalled();
});
it('creates and queues an email-only welcome for a first invocation', async () => {
  vi.spyOn(Notification, 'findOne').mockReturnValue({ sort: async () => null });
  const created = await createNotification(payload);
  expect(created).toMatchObject({ channels: ['EMAIL'], type: 'welcome_email', dedupeKey: 'welcome-email:v1' });
  expect(enqueueNotificationJob).toHaveBeenCalledWith(expect.objectContaining({ notificationId: String(created._id), deliveryId: created.delivery.id, pushEnabled: false, socketEnabled: false }));
});

it('preserves read and resolved staff task, without duplicate dispatch', async () => {
  const existing = { _id: 'b'.repeat(24), readAt: new Date(), actionRequired: true, actionStatus: 'DONE', delivery: { id: 'staff-delivery', status: 'delivered' }, save: vi.fn() };
  vi.spyOn(Notification, 'findOne').mockReturnValue({ sort: async () => existing });
  const result = await createNotification({
    userId: id, actorId: id, allowSelf: true, type: 'staff_event', audience: 'FOUNDER',
    actionRequired: true, actionStatus: 'PENDING', entityType: 'payment', entityId: 'receipt',
    title: 'Justificatif à vérifier', message: 'Un justificatif attend votre examen.',
    deepLink: '/admin/payment-verification?status=waiting&paymentId=receipt',
    dedupeKey: 'staff-listing-receipt-founder', dedupeOnce: true, throwOnError: true
  });
  expect(result).toBe(existing);
  expect(result.actionStatus).toBe('DONE');
  expect(result.readAt).toBeInstanceOf(Date);
  expect(existing.save).not.toHaveBeenCalled();
  expect(Notification.create).not.toHaveBeenCalled();
  expect(enqueueNotificationJob).not.toHaveBeenCalled();
});
