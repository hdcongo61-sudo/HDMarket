import { describe, expect, it } from 'vitest';
import { sheetGestureIntent, shouldDismissSheet } from './sheetGesture';

describe('mobile bottom sheet gesture', () => {
  it('captures only a clear downward movement', () => {
    expect(sheetGestureIntent(2, 3)).toBe('pending');
    expect(sheetGestureIntent(-40, 10)).toBe('cancel');
    expect(sheetGestureIntent(1, -30)).toBe('cancel');
    expect(sheetGestureIntent(16, 16)).toBe('cancel');
    expect(sheetGestureIntent(12, 44)).toBe('down');
  });
  it('requires a substantial drag or deliberate fast flick', () => {
    expect(shouldDismissSheet({ distance: 22, duration: 20, height: 600 })).toBe(false);
    expect(shouldDismissSheet({ distance: 80, duration: 800, height: 600 })).toBe(false);
    expect(shouldDismissSheet({ distance: 100, duration: 800, height: 300 })).toBe(true);
    expect(shouldDismissSheet({ distance: 130, duration: 800, height: 600 })).toBe(true);
    expect(shouldDismissSheet({ distance: 70, duration: 80, height: 600 })).toBe(true);
  });
});
