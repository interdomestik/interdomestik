'use client';

import { PortalError, type PortalErrorProps } from '@/components/portal-error';

/** Member pages recover to the member portal home, not the public front page. */
export default function MemberError(props: Omit<PortalErrorProps, 'homePath'>) {
  return <PortalError {...props} homePath="/member" />;
}
