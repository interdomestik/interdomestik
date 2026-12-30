import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

/** A part that the reader opens. */
export function MemberImportDetails({
  title,
  testId,
  children,
}: Readonly<{ title: ReactNode; testId?: string; children: ReactNode }>) {
  return (
    <details data-testid={testId} className="group min-w-0">
      <summary className="flex min-h-[3.125rem] cursor-pointer list-none items-center justify-between gap-3 rounded-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 text-primary group-open:rotate-180"
        />
      </summary>
      {children}
    </details>
  );
}
