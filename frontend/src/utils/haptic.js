import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

// One subtle pulse per interaction, even if a shared control and its data
// action request feedback during the same tap. Respect the platform's
// support/preferences; on unsupported devices feedback is visual only.
let lastPulse = 0;
function tap(nativeEffect, pattern) {
  try {
    const now = Date.now();
    if (now - lastPulse < 80) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics')) {
      lastPulse = now;
      void nativeEffect().catch(() => {});
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      lastPulse = now;
      navigator.vibrate(pattern);
    }
  } catch { /* Unsupported platform or unavailable system feedback. */ }
}
export const lightTap = () => tap(() => Haptics.impact({ style: ImpactStyle.Light }), 10);
export const mediumTap = () => tap(() => Haptics.impact({ style: ImpactStyle.Medium }), 15);
export const heavyTap = () => tap(() => Haptics.impact({ style: ImpactStyle.Heavy }), 25);
export const successNotification = () => tap(() => Haptics.notification({ type: NotificationType.Success }), [10, 50, 10]);
export const errorNotification = () => tap(() => Haptics.notification({ type: NotificationType.Error }), [30, 60, 30]);
export const selectionChanged = () => tap(() => Haptics.impact({ style: ImpactStyle.Light }), 5);

export default { lightTap, mediumTap, heavyTap, successNotification, errorNotification, selectionChanged };
