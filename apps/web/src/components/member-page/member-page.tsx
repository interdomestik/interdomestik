import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

/** The role shell owns the main landmark and the desktop gutter. */
export function MemberPage({
  wide = false,
  className,
  ...props
}: Readonly<{ children: ReactNode; wide?: boolean; className?: string; 'data-testid'?: string }>) {
  return (
    <div
      {...props}
      className={cn(
        'grid w-full min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-6 px-[var(--gutter,1.25rem)] pt-5 pb-8 [overflow-wrap:anywhere] md:px-0 min-[900px]:pt-7 min-[900px]:pb-10 [&>[data-slot=page-head]]:mb-0 [&_[data-slot=button]]:gap-2.5 [&_[data-slot=state-text]:empty]:hidden',
        // A list takes the frame's width, as in the standard; one column of reading does not.
        !wide && 'max-w-[40rem]',
        className
      )}
      data-wp18-theme="member"
      data-density="calm"
    />
  );
}
