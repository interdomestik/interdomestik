'use client';

import { PortalError, type PortalErrorProps } from '@/components/portal-error';
import { usePathname } from '@/i18n/routing';

export default function StaffError(props: PortalErrorProps) {
  const pathname = usePathname();
  return <PortalError {...props} caseList={pathname === '/staff/claims'} />;
}
