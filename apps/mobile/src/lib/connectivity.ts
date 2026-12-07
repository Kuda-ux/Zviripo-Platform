import * as Network from 'expo-network';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

export type Connectivity = 'online' | 'offline' | 'unknown';

function webOnline(): boolean {
  const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
  return nav?.onLine !== false;
}

/**
 * Live connectivity state. Resolves to 'unknown' until the first check
 * completes so screens never claim "online" before we know.
 *
 * On web this uses `navigator.onLine` + online/offline events — no network
 * probe — so the PWA never depends on a third-party reachability service.
 */
export function useConnectivity(): Connectivity {
  const [state, setState] = useState<Connectivity>('unknown');
  useEffect(() => {
    if (Platform.OS === 'web') {
      const g = globalThis as {
        addEventListener?: (t: string, l: () => void) => void;
        removeEventListener?: (t: string, l: () => void) => void;
      };
      const update = () => setState(webOnline() ? 'online' : 'offline');
      update();
      g.addEventListener?.('online', update);
      g.addEventListener?.('offline', update);
      return () => {
        g.removeEventListener?.('online', update);
        g.removeEventListener?.('offline', update);
      };
    }

    let mounted = true;
    Network.getNetworkStateAsync()
      .then((s) => mounted && setState(s.isInternetReachable === false ? 'offline' : 'online'))
      .catch(() => mounted && setState('unknown'));
    const sub = Network.addNetworkStateListener((s) => {
      if (!mounted) return;
      setState(s.isInternetReachable === false || s.isConnected === false ? 'offline' : 'online');
    });
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return state;
}

/** Fires `onReconnect` once each time connectivity transitions offline → online. */
export function useOnReconnect(onReconnect: () => void) {
  const status = useConnectivity();
  const previous = useRef<Connectivity>('unknown');
  useEffect(() => {
    if (previous.current === 'offline' && status === 'online') onReconnect();
    previous.current = status;
  }, [status, onReconnect]);
  return status;
}
