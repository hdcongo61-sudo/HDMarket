import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ isNativePlatform: vi.fn(), isPluginAvailable: vi.fn(), impact: vi.fn(), notification: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: native.isNativePlatform, isPluginAvailable: native.isPluginAvailable } }));
vi.mock('@capacitor/haptics', () => ({
  Haptics: { impact: native.impact, notification: native.notification },
  ImpactStyle: { Light: 'LIGHT', Medium: 'MEDIUM', Heavy: 'HEAVY' },
  NotificationType: { Success: 'SUCCESS', Error: 'ERROR' }
}));

describe('haptic feedback', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T11:00:00Z'));
    native.impact.mockResolvedValue(undefined);
    native.notification.mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it('uses native feedback when installed, and coalesces duplicate taps', async () => {
    native.isNativePlatform.mockReturnValue(true);
    native.isPluginAvailable.mockReturnValue(true);
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });
    const { lightTap } = await import('./haptic.js');
    lightTap();
    lightTap();
    expect(native.impact).toHaveBeenCalledTimes(1);
    expect(native.impact).toHaveBeenCalledWith({ style: 'LIGHT' });
    expect(vibrate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    lightTap();
    expect(native.impact).toHaveBeenCalledTimes(2);
  });
  it('uses a subtle browser vibration only when supported and visible', async () => {
    native.isNativePlatform.mockReturnValue(false);
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { vibrate });
    vi.stubGlobal('document', { hidden: true });
    const { lightTap } = await import('./haptic.js');
    lightTap();
    expect(vibrate).not.toHaveBeenCalled();
    vi.stubGlobal('document', { hidden: false });
    lightTap();
    expect(vibrate).toHaveBeenCalledWith(10);
    expect(native.impact).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    vi.stubGlobal('navigator', {});
    expect(() => lightTap()).not.toThrow();
  });
});
