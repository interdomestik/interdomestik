'use client';

import { Link } from '@/i18n/routing';
import type { ReactNode } from 'react';
import { PAGE_LINK } from './member-claims-table-styles';

function keepRegionFocus(control: HTMLAnchorElement | null) {
  if (!control) return;
  return () => {
    if (control !== document.activeElement) return;
    queueMicrotask(() => {
      if (document.activeElement !== document.body) return;
      for (const region of document.querySelectorAll<HTMLElement>(
        '[data-testid="member-claims-table-region"]'
      )) {
        if (region.getClientRects().length) {
          region.focus({ preventScroll: true });
          break;
        }
      }
    });
  };
}

export function MemberClaimsPageLink({
  children,
  href,
  testId,
  describedBy,
}: Readonly<{ children: ReactNode; href: string; testId?: string; describedBy?: string }>) {
  return (
    <Link
      href={href}
      prefetch={false}
      scroll={false}
      className={PAGE_LINK}
      data-testid={testId}
      aria-describedby={describedBy}
      ref={keepRegionFocus}
    >
      {children}
    </Link>
  );
}
