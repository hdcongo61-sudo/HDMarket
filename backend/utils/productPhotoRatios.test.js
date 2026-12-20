import { expect, it } from 'vitest';
import { photoRatioIndex } from './productPhotoRatios.js';

it('uses final seller order regardless of upload completion order', () => {
  const photos = photoRatioIndex();
  photos.record({ secure_url: 'landscape', width: 900, height: 600 });
  photos.record({ secure_url: 'portrait', width: 600, height: 800 });
  expect(photos.ordered(['portrait', 'landscape'])).toEqual([0.75, 1.5]);
});

it('keeps legacy placeholders aligned when deleting, replacing and changing the cover', () => {
  const photos = photoRatioIndex(['old', 'removed', 'kept', 'legacy'], [1, 1.5, 0.8]);
  photos.record({ url: 'replacement', width: 1200, height: 900 });
  expect(photos.ordered(['replacement', 'legacy', 'kept'])).toEqual([4 / 3, null, 0.8]);
});
