import type { NextRequest } from 'next/server';
import { adminSupabase } from './server';

export interface AdminUser {
  id: string;
  email: string | null;
}

/**
 * Verify the request's Supabase access token and confirm the user is on the
 * admin_users allowlist. Returns null when unauthenticated or not an admin.
 */
export async function requireAdmin(request: NextRequest): Promise<AdminUser | null> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;

  const {
    data: { user },
    error,
  } = await adminSupabase.auth.getUser(token);
  if (error || !user) return null;

  const { data: allowed } = await adminSupabase
    .from('admin_users')
    .select('profile_id')
    .eq('profile_id', user.id)
    .maybeSingle();

  if (!allowed) return null;
  return { id: user.id, email: user.email ?? null };
}
