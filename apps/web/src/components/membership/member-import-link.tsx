import { Link } from '@/i18n/routing';
import type { ReactNode } from 'react';

/** A way out of an import screen, with a full-size target. */
export function MemberImportLink({
  href,
  children,
}: Readonly<{ href: string; children: ReactNode }>) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
    >
      {children}
    </Link>
  );
}
