import { Alert, Platform } from 'react-native';

function webAlert(title: string, detail?: string): void {
  const message = detail ? `${title}\n\n${detail}` : title;
  const w = (globalThis as { window?: { alert?: (msg: string) => void } }).window;
  if (w?.alert) w.alert(message);
}

function webConfirm(title: string, detail: string | undefined, confirmText: string): boolean {
  const w = (globalThis as { window?: { confirm?: (msg: string) => boolean } }).window;
  if (!w?.confirm) return false;
  const message = detail
    ? `${title}\n\n${detail}\n\n${confirmText}?`
    : `${title}\n\n${confirmText}?`;
  return w.confirm(message);
}

/**
 * Cross-platform alert. `Alert.alert` is a no-op in react-native-web, so web
 * falls back to `window.alert` — confirmations and errors must never be
 * silently swallowed on the PWA.
 */
export function notify(title: string, detail?: string): void {
  if (Platform.OS === 'web') {
    webAlert(title, detail);
    return;
  }
  Alert.alert(title, detail);
}

/**
 * Cross-platform yes/no confirmation. Resolves via callback on native
 * (`Alert.alert` buttons) and `window.confirm` on web.
 */
export function confirmAction(
  title: string,
  detail: string | undefined,
  options: { confirmLabel: string; cancelLabel?: string; onConfirm: () => void },
): void {
  if (Platform.OS === 'web') {
    if (webConfirm(title, detail, options.confirmLabel)) options.onConfirm();
    return;
  }
  Alert.alert(title, detail, [
    { text: options.cancelLabel ?? 'Cancel', style: 'cancel' },
    { text: options.confirmLabel, onPress: options.onConfirm },
  ]);
}
