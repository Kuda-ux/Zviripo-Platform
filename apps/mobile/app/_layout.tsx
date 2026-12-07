import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AuthProvider } from '../src/lib/auth-context';
import { useOnReconnect } from '../src/lib/connectivity';
import { syncPendingSales } from '../src/lib/offline-pos';
import { registerServiceWorker } from '../src/lib/pwa';

function SyncOnReconnect() {
  useOnReconnect(() => {
    void syncPendingSales();
  });
  return null;
}

export default function RootLayout() {
  useEffect(() => {
    registerServiceWorker();
  }, []);

  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <SyncOnReconnect />
      <Stack screenOptions={{ headerShown: false }} />
    </AuthProvider>
  );
}
