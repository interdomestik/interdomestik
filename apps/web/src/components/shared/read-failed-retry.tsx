'use client';

import { usePathname, useSearchParams } from 'next/navigation';

/**
 * A read that failed (not an empty result and not a refusal): the failure message and a retry link
 * to this same page, which reads it again. A plain link, so it also works before hydration.
 */
export function ReadFailedRetry({
  message,
  retryLabel,
  testId,
}: Readonly<{ message: string; retryLabel: string; testId: string }>) {
  const pathname = usePathname();
  const query = useSearchParams()?.toString();
  const href = query ? `${pathname}?${query}` : pathname;

  return (
    <div
      className="flex flex-col items-start gap-3 rounded-lg border border-dashed px-4 py-6 text-sm"
      data-testid={testId}
    >
      <p role="alert">{message}</p>
      <a
        className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        href={href}
      >
        {retryLabel}
      </a>
    </div>
  );
}
