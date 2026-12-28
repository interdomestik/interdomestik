import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { auth } from '@/lib/auth';
import type { Metadata } from 'next';
import { headers } from 'next/headers';

export const instant = false;
export const metadata: Metadata = { robots: { index: false } };

export default async function AccountTabPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true, disableRefresh: true },
  });

  return <div data-viewer={session?.user ? accountTabViewer(session.user) : ''} />;
}
