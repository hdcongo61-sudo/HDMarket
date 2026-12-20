import { useCallback, useState } from 'react';

// Reserve space before loading and keep extreme panoramas or tall posters bounded.
export function photoRatio(width, height, maxRatio = 1.2) {
  if (!(width > 0 && height > 0)) return undefined;
  return Math.max(0.75, Math.min(maxRatio, width / height));
}

// Keep the cover steady while swiping. Older listings have no stored ratio.
export default function usePhotoFrame(source, savedRatio) {
  const reserved = photoRatio(savedRatio, 1, 1.8);
  const [frame, setFrame] = useState(null);
  const measure = useCallback(image => {
    if (reserved) return;
    const aspectRatio = photoRatio(image.naturalWidth, image.naturalHeight, 1.8);
    if (aspectRatio) setFrame({ source, aspectRatio });
  }, [source, reserved]);
  return [reserved ?? (frame?.source === source ? frame.aspectRatio : 0.8), measure];
}
