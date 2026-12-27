import { Capacitor } from '@capacitor/core';

// Convert the locally generated image without awaiting anything in the tap
// handler: Safari requires fresh user activation for navigator.share().
export function createQrImageFile(dataUrl, filename) {
  const prefix = 'data:image/png;base64,';
  if (!dataUrl?.startsWith(prefix)) throw new Error('Image PNG indisponible');
  const bytes = Uint8Array.from(atob(dataUrl.slice(prefix.length)), char => char.charCodeAt(0));
  return new File([bytes], filename, { type: 'image/png' });
}

function prefersImageSharing(nav) {
  return Capacitor.isNativePlatform() ||
    /iPhone|iPod|iPad|Android/i.test(nav.userAgent || '') ||
    (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

function supportsFileSharing(nav, file) {
  try {
    return typeof nav.share === 'function' && typeof nav.canShare === 'function' &&
      nav.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export async function exportShopQrImage(file, nav = navigator) {
  if (prefersImageSharing(nav)) {
    if (supportsFileSharing(nav, file)) {
      try {
        // No preceding asynchronous work so this runs within the original tap.
        await nav.share({ files: [file] });
        return 'shared';
      } catch (error) {
        if (error?.name === 'AbortError') return 'cancelled';
        // Embedded iOS browsers may expose sharing without letting it succeed.
        return 'preview';
      }
    }
    const isAppleOrNative = Capacitor.isNativePlatform() ||
      /iPhone|iPod|iPad/i.test(nav.userAgent || '') ||
      (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    // Do not silently trigger an unreliable data/blob download in an iOS PWA.
    if (isAppleOrNative) return 'preview';
  }

  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return 'download-requested';
}
