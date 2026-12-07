import { Platform } from 'react-native';

const FALLBACK_APP_URL = 'https://zviripo.app';

/**
 * Absolute base URL for public links (receipts, shared listings).
 * On web this is the current origin; on native it comes from
 * EXPO_PUBLIC_APP_URL (set to the deployed PWA domain).
 */
export function appBaseUrl(): string {
  if (Platform.OS === 'web') {
    const origin = (globalThis as { location?: { origin?: string } }).location?.origin;
    if (origin) return origin;
  }
  const env = process.env.EXPO_PUBLIC_APP_URL;
  return env && env.length > 0 ? env.replace(/\/+$/, '') : FALLBACK_APP_URL;
}

export function receiptUrl(token: string): string {
  return `${appBaseUrl()}/receipt/${token}`;
}

export function listingUrl(listingId: string): string {
  return `${appBaseUrl()}/product/${listingId}`;
}
