import { expect, it } from 'vitest';
import { photoRatio } from './usePhotoFrame';

it.each([
  [300, 400, 0.75],
  [400, 500, 0.8],
  [400, 400, 1],
  [200, 900, 0.75],
  [900, 200, 1.2],
  [0, 0, undefined]
])('sizes a card for a %i by %i photo', (width, height, expected) => {
  expect(photoRatio(width, height)).toBe(expected);
});

it('allows a wider frame on the product page', () => {
  expect(photoRatio(900, 600, 1.6)).toBe(1.5);
});
