import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
const inElectron = () => typeof window !== 'undefined' && Boolean(window.electronAPI?.getStatus);

/** True in the installed desktop program, false in a browser. */
export function useIsElectron(): boolean {
  return useSyncExternalStore(subscribe, inElectron, () => false);
}
