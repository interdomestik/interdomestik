import catalog from '@/messages/en/staff-correspondence.json';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { MouseEvent, ReactNode } from 'react';
import { vi } from 'vitest';

// Shared setup for the correspondence paging suites. Test files register the module mocks with
// `vi.mock(path, async () => (await import('./claim-correspondence-paging.test-support')).<factory>())`.
export const copy = catalog['staff-correspondence'].list;

export function show(view: ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={catalog}>
      {view}
    </NextIntlClientProvider>
  );
}

export const navigationModule = () => ({ useRouter: () => ({ refresh: vi.fn() }) });

export const correspondenceActionsModule = () => ({ setCorrespondenceFollowUp: vi.fn() });

function PagingLink({
  children,
  href,
  className,
  prefetch,
  scroll,
  onClick,
}: Readonly<{
  children: ReactNode;
  href: string;
  className?: string;
  prefetch?: boolean;
  scroll?: boolean;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}>) {
  return (
    <a
      href={href}
      onClick={event => {
        // Like Next Link: the caller's handler runs first, then the link takes over navigation.
        onClick?.(event);
        event.preventDefault();
      }}
      className={className}
      data-prefetch={String(prefetch)}
      data-scroll={String(scroll)}
    >
      {children}
    </a>
  );
}

/** The routing Link with the navigation options the shared mock drops (prefetch, scroll). */
export const routingModule = () => ({ Link: PagingLink });
