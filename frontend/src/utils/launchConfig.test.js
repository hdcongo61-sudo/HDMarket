import { describe, expect, it, vi } from 'vitest';
vi.mock('../services/api', () => ({ default: { get: vi.fn() } }));
import { normalizeLaunchConfig } from './launchConfig';

describe('single launch artwork settings', () => {
  it('retains the public custom artwork and bounds the total display duration', () => {
    expect(normalizeLaunchConfig({splashImage:'https://example.com/image.png',splashDurationSeconds:60},123))
      .toEqual({image:'https://example.com/image.png',seconds:30,savedAt:123});
    expect(normalizeLaunchConfig({splashImage:'/images/launch.webp',splashDurationSeconds:-1},123).seconds).toBe(1);
  });
  it('uses the bundled artwork when disabled, empty, or unsafe', () => {
    for (const data of [{splashEnabled:false,splashImage:'https://example.com/a.png'}, {}, {splashImage:'javascript:alert(1)'}, {splashImage:'//example.com/a'}, {splashImage:'https://name:password@example.com/a'}]) {
      expect(normalizeLaunchConfig(data)).toBeNull();
    }
  });
});
