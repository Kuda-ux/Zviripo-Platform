import { Platform, Share } from 'react-native';
import { notify } from './dialog';
import { appBaseUrl } from './urls';

interface NavigatorLike {
  share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
  clipboard?: { writeText?: (text: string) => Promise<void> };
}

function webNavigator(): NavigatorLike | undefined {
  return (globalThis as { navigator?: NavigatorLike }).navigator;
}

/**
 * Shares a URL. On native this uses the OS share sheet; on web it uses
 * `navigator.share` when available and falls back to copying the absolute URL
 * to the clipboard (RN's Share is a no-op on web).
 */
export async function shareUrl(input: {
  title: string;
  text: string;
  path: string;
}): Promise<void> {
  const url = `${appBaseUrl()}${input.path}`;

  if (Platform.OS === 'web') {
    const nav = webNavigator();
    if (nav?.share) {
      try {
        await nav.share({ title: input.title, text: input.text, url });
        return;
      } catch {
        // User dismissed the share sheet or it failed — fall through to copy.
      }
    }
    if (nav?.clipboard?.writeText) {
      try {
        await nav.clipboard.writeText(url);
        notify('Link copied', 'The link is on your clipboard.');
        return;
      } catch {
        // Clipboard blocked — fall through to the text share.
      }
    }
  }

  try {
    await Share.share({ message: `${input.text}\n${url}` });
  } catch {
    // Share dismissed or unavailable — nothing else to do.
  }
}

/** Shares a marketplace listing detail page. */
export function shareListing(input: {
  listingId: string;
  productName: string;
  businessName: string;
}): Promise<void> {
  return shareUrl({
    title: 'Zviripo',
    text: `${input.productName} at ${input.businessName} on Zviripo`,
    path: `/product/${input.listingId}`,
  });
}
