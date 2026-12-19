'use client';

import { PortalError, type PortalErrorProps } from '@/components/portal-error';
import { usePathname } from '@/i18n/routing';

/**
 * Member pages recover to the member portal home. When the portal home itself failed, linking
 * back to it would reload the same error, so that one case keeps the locale home.
 */
export default function MemberError(props: Omit<PortalErrorProps, 'homePath'>) {
  const pathname = usePathname();
  const onPortalHome = pathname === '/member' || pathname === '/member/';
  return <PortalError {...props} homePath={onPortalHome ? undefined : '/member'} />;
}
