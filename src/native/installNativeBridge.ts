import { capacitorDeviceKeyStore, capacitorFs } from './capacitorFs';
import { createNativeBridge } from './nativeBridge';

type CapacitorGlobal = { isNativePlatform?: () => boolean };

function isNativePlatform() {
  if (typeof window === 'undefined') return false;
  const capacitor = (window as { Capacitor?: CapacitorGlobal }).Capacitor;
  return typeof capacitor?.isNativePlatform === 'function' && capacitor.isNativePlatform();
}

/** Installs the on-device bridge in place of the Electron preload API.
 *  Does nothing in the desktop app, a browser tab, or the web companion. */
export function installNativeBridge() {
  if (typeof window === 'undefined' || window.rpgraph || !isNativePlatform()) return false;
  window.rpgraph = createNativeBridge({
    fs: capacitorFs,
    deviceKeyStore: capacitorDeviceKeyStore,
    root: '',
    defaultWorkflowUrl: './default-content/default_normal_v43.json',
  }) as unknown as Window['rpgraph'];
  return true;
}
