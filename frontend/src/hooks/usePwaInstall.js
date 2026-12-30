import { useEffect, useState } from 'react';
import pwaInstallService from '../services/pwaInstallService';
import { detectMobilePlatform } from '../utils/mobilePlatform';

export const detectSocialBrowser = (userAgent = '') => /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|BytedanceWebview|Snapchat|Line\//i.test(String(userAgent));
export const pwaGuidePath = (platform) => platform === 'ios' || platform === 'android'
  ? `/installer-application?platform=${platform}`
  : '/installer-application';

export default function usePwaInstall() {
  const read = () => ({ canInstall: pwaInstallService.canInstall(), installed: pwaInstallService.isInstalled() });
  const [state, setState] = useState(read);
  const [installing, setInstalling] = useState(false);
  const platform = detectMobilePlatform(globalThis.navigator?.userAgent, globalThis.navigator?.maxTouchPoints);
  const socialBrowser = detectSocialBrowser(globalThis.navigator?.userAgent);
  useEffect(() => pwaInstallService.subscribe(() => setState(read())), []);
  const install = async () => {
    if (installing) return { outcome: 'unavailable' };
    setInstalling(true);
    try { return await pwaInstallService.requestInstall(); }
    finally { setInstalling(false); setState(read()); }
  };
  return { ...state, platform, socialBrowser, installing, install, guidePath: pwaGuidePath(platform) };
}
