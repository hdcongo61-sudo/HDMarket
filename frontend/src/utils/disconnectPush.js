import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';

// The server may be unreachable at sign-out. Stop delivery on this installation too.
export async function disconnectPush() {
  if (Capacitor.isNativePlatform()) {
    await Promise.allSettled([
      PushNotifications.unregister(),
      PushNotifications.removeAllDeliveredNotifications()
    ]);
    return;
  }
  const registration = await navigator.serviceWorker?.getRegistration('/');
  if (!registration) return;
  await Promise.allSettled([
    registration.pushManager?.getSubscription().then((subscription) => subscription?.unsubscribe()),
    registration.getNotifications?.().then((notifications) => {
      for (const notification of notifications) notification.close();
    })
  ]);
}
