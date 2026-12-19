import { useCallback, useState } from 'react';

// Reserve space before loading and keep extreme panoramas or tall posters bounded.
export function photoRatio(width, height, maxRatio = 1.2) {
  if (!(width > 0 && height > 0)) return undefined;
  return Math.max(0.75, Math.min(maxRatio, width / height));
}

export default function usePhotoFrame(source, maxRatio) {
  const [frame, setFrame] = useState(null);
  const measure = useCallback(image => {
    const aspectRatio = photoRatio(image.naturalWidth, image.naturalHeight, maxRatio);
    if (aspectRatio) setFrame({ source, aspectRatio });
  }, [source, maxRatio]);
  return [frame?.source === source ? frame?.aspectRatio : undefined, measure];
}
