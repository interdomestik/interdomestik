import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { auth } from '@/lib/auth';
import { NextResponse } from 'next/server';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  try {
    const session = await auth.api.getSession({
      headers: request.headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
    if (!session?.user) return new NextResponse(null, { headers, status: 401 });

    return NextResponse.json({ viewer: accountTabViewer(session.user) }, { headers });
  } catch {
    return new NextResponse(null, { headers, status: 503 });
  }
}
