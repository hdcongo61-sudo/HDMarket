import { afterEach, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { disconnectPush } from './disconnectPush';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: vi.fn() } }));
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: { unregister: vi.fn(), removeAllDeliveredNotifications: vi.fn() }
}));
afterEach(() => vi.unstubAllGlobals());

it('closes old web notifications and unsubscribes without an API call', async () => {
  Capacitor.isNativePlatform.mockReturnValue(false);
  const close = vi.fn();
  const unsubscribe = vi.fn();
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({
    pushManager: { getSubscription: async () => ({ unsubscribe }) },
    getNotifications: async () => [{ close }]
  }) } });
  await disconnectPush();
  expect(close).toHaveBeenCalledOnce();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('clears delivered notifications even when native unregistration fails', async () => {
  Capacitor.isNativePlatform.mockReturnValue(true);
  PushNotifications.unregister.mockRejectedValueOnce(new Error('offline'));
  await disconnectPush();
  expect(PushNotifications.unregister).toHaveBeenCalledOnce();
  expect(PushNotifications.removeAllDeliveredNotifications).toHaveBeenCalledOnce();
});
