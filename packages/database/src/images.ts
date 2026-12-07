import type { TypedSupabaseClient } from './index';

const BUCKET = 'media';

/** Public URL for an object in the media bucket. */
export function mediaPublicUrl(supabaseUrl: string, path: string): string {
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${BUCKET}/${path}`;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Upload a listing photo to the media bucket under the business's folder and
 * store the object path on the business_products row.
 *
 * `base64` comes from expo-image-picker (base64: true). Returns the stored
 * path (not a full URL) so it can live in business_products.image_path.
 */
export async function uploadListingImage(
  client: TypedSupabaseClient,
  input: {
    businessId: string;
    businessProductId: string;
    base64: string;
    mimeType: string;
  },
) {
  const extension = EXTENSIONS[input.mimeType] ?? 'jpg';
  const path = `${input.businessId}/${input.businessProductId}-${Date.now()}.${extension}`;
  const { error: uploadError } = await client.storage
    .from(BUCKET)
    .upload(path, base64ToBytes(input.base64), { contentType: input.mimeType });
  if (uploadError) return { data: null, error: uploadError };

  const { data, error } = await client
    .from('business_products')
    .update({ image_path: path })
    .eq('id', input.businessProductId)
    .select('image_path')
    .single();
  return { data: data?.image_path ?? null, error };
}

export async function removeListingImage(client: TypedSupabaseClient, businessProductId: string) {
  const { data, error } = await client
    .from('business_products')
    .update({ image_path: null })
    .eq('id', businessProductId)
    .select('id')
    .single();
  return { data, error };
}
