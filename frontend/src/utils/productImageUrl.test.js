import { expect, it } from 'vitest';
import { getProductCardImageUrl, getProductCardSrcSet } from './productImageUrl';

it('maintains portrait resolution without a square crop', () => {
  const url = 'https://res.cloudinary.com/demo/image/upload/v3/photo.jpg';
  expect(getProductCardImageUrl(url, { width: 112 })).toContain('c_limit,w_112,h_1600');
  expect(getProductCardSrcSet(url)).toContain('w_640,h_1600,q_auto:good/v3/photo.jpg 640w');
  expect(getProductCardImageUrl('/local.jpg')).toBe('/local.jpg');
});
