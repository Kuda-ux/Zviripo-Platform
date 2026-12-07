import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '../../../lib/admin';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const admin = await requireAdmin(request);
  return NextResponse.json({ admin: Boolean(admin), email: admin?.email ?? null });
}
