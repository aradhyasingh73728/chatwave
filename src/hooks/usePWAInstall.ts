import { useEffect, useState } from 'react';
import {
  getPwaInstallSnapshot,
  initPwa,
  subscribePwaInstallState,
  triggerPwaInstall,
  type PwaInstallSnapshot,
} from '../lib/pwa';

export function usePWAInstall(): PwaInstallSnapshot & {
  install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
} {
  const [snapshot, setSnapshot] = useState<PwaInstallSnapshot>(() => getPwaInstallSnapshot());

  useEffect(() => {
    initPwa();
    return subscribePwaInstallState(setSnapshot);
  }, []);

  return {
    ...snapshot,
    install: triggerPwaInstall,
  };
}
