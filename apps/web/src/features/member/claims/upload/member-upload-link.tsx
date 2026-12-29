import { Link } from '@/i18n/routing';
import { Button, type ButtonProps } from '@interdomestik/ui';
import type { ReactNode } from 'react';

import { memberUploadHref } from './member-upload-href';

type MemberUploadLinkProps = Readonly<
  Pick<ButtonProps, 'className' | 'size' | 'title' | 'variant'> & {
    children: ReactNode;
    claimId: string;
    requestId?: string;
    nextStep?: boolean;
    testId?: string;
  }
>;

/** The way to the upload page; a case without an address of its own offers none. */
export function MemberUploadLink({
  children,
  claimId,
  requestId,
  nextStep,
  testId,
  ...button
}: MemberUploadLinkProps) {
  const href = memberUploadHref(claimId, requestId, nextStep);
  if (!href) return null;
  return (
    <Button asChild {...button}>
      <Link href={href} data-testid={testId} prefetch={false}>
        {children}
      </Link>
    </Button>
  );
}
