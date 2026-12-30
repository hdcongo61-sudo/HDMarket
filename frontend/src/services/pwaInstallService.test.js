import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
let windowStub, service;
beforeEach(async () => {
  vi.resetModules();
  windowStub = new EventTarget();
  windowStub.navigator = { standalone: false };
  windowStub.matchMedia = () => ({ matches: false, addEventListener: () => {} });
  vi.stubGlobal('window', windowStub);
  vi.stubGlobal('document', new EventTarget());
  service = (await import('./pwaInstallService')).default;
  service.start();
});
afterEach(() => vi.unstubAllGlobals());

function firePrompt(outcome, prompt = vi.fn().mockResolvedValue(undefined)) {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  Object.defineProperties(event, { prompt: { value: prompt }, userChoice: { value: Promise.resolve({ outcome }) } });
  windowStub.dispatchEvent(event);
  return { event, prompt };
}

describe('PWA browser install lifecycle', () => {
  it('consumes a dismissed prompt once, then returns manual instructions availability', async () => {
    const { event, prompt } = firePrompt('dismissed');
    expect(event.defaultPrevented).toBe(true);
    expect(service.canInstall()).toBe(true);
    expect(await service.requestInstall()).toEqual({ outcome: 'dismissed' });
    expect(service.canInstall()).toBe(false);
    expect(await service.requestInstall()).toEqual({ outcome: 'unavailable' });
    expect(prompt).toHaveBeenCalledTimes(1);
  });
  it('does not report installed only because the user accepted the prompt', async () => {
    const states = [];
    service.subscribe(() => states.push(service.isInstalled()));
    firePrompt('accepted');
    expect(await service.requestInstall()).toEqual({ outcome: 'accepted' });
    expect(service.isInstalled()).toBe(false);
    windowStub.dispatchEvent(new Event('appinstalled'));
    expect(service.isInstalled()).toBe(true);
    expect(states.at(-1)).toBe(true);
    expect(await service.requestInstall()).toEqual({ outcome: 'installed' });
  });
  it('recovers safely if a native prompt has expired or errors', async () => {
    firePrompt('accepted', vi.fn().mockRejectedValue(new Error('expired')));
    expect(await service.requestInstall()).toEqual({ outcome: 'unavailable' });
    expect(service.canInstall()).toBe(false);
  });
  it('never prompts again inside an Apple standalone app', async () => {
    windowStub.navigator.standalone = true;
    const { prompt } = firePrompt('accepted');
    expect(await service.requestInstall()).toEqual({ outcome: 'installed' });
    expect(prompt).not.toHaveBeenCalled();
  });
});
