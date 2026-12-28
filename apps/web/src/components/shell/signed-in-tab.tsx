import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import type { ReactNode } from 'react';
import { AccountTabGuard } from './account-tab-guard';

export function SignedInTab({
  user,
  locale,
  children,
}: Readonly<{
  user: Parameters<typeof accountTabViewer>[0];
  locale: string;
  children: ReactNode;
}>) {
  return (
    <AccountTabGuard viewer={accountTabViewer(user)} landing={`/${locale}`}>
      {children}
    </AccountTabGuard>
  );
}
