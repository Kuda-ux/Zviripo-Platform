import { mediaPublicUrl } from '@comodities/database';
import { supabaseUrl } from './supabase';

/** Resolve a stored media-bucket object path to a public URL. */
export function mediaUrl(path: string | null | undefined): string | null {
  if (!path || !supabaseUrl) return null;
  return mediaPublicUrl(supabaseUrl, path);
}
