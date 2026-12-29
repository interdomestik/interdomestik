import { getPathname, Link } from '@/i18n/routing';
import { Button, type ButtonProps } from '@interdomestik/ui';
import type { ReactNode } from 'react';

import { memberUploadHref } from './member-upload-href';

type MemberUploadLinkProps = Readonly<
  Pick<ButtonProps, 'className' | 'size' | 'title' | 'variant'> & {
    children: ReactNode;
    claimId: string;
    requestId?: string;
    nextStepLocale?: string;
    testId?: string;
  }
>;

/** The way to the upload page; a case without an address of its own offers none. */
export function MemberUploadLink({
  children,
  claimId,
  requestId,
  nextStepLocale,
  testId,
  ...button
}: MemberUploadLinkProps) {
  const href = memberUploadHref(claimId, requestId, Boolean(nextStepLocale));
  if (!href) return null;

  // Let the browser follow a stale next step's redirect outside the client router.
  const link =
    requestId && nextStepLocale ? (
      <a href={getPathname({ href, locale: nextStepLocale })} data-testid={testId}>
        {children}
      </a>
    ) : (
      <Link href={href} data-testid={testId} prefetch={false}>
        {children}
      </Link>
    );

  return (
    <Button asChild {...button}>
      {link}
    </Button>
  );
}
