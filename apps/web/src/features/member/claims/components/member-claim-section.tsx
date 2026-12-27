'use client';

import { ChevronRight, CircleAlert, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, type ReactNode, type RefObject } from 'react';

export function revealClaimSection(target: HTMLElement) {
  for (let parent: HTMLElement | null = target; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
}

export function useClaimSectionArrival(page: RefObject<HTMLDivElement | null>, progressId: string) {
  useLayoutEffect(() => {
    function reveal() {
      const hash = window.location.hash;
      const anchored = Array.from(page.current?.querySelectorAll<HTMLElement>('[id]') ?? []).find(
        element => hash === `#${encodeURIComponent(element.id)}`
      );
      const progress = hash.startsWith('#information-request-')
        ? page.current?.querySelector<HTMLElement>(`#${progressId}`)
        : null;
      const target = anchored ?? progress;
      if (!target?.closest('details:not([open])')) return;
      revealClaimSection(target);
      target.scrollIntoView?.({ block: 'start' });
    }

    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, [page, progressId]);
}

export function MemberClaimSection({
  label,
  icon: Icon,
  children,
  notice,
  summaryText,
  alert,
  childErrorLabel,
  onToggle,
}: Readonly<{
  label: string;
  icon: LucideIcon;
  children: ReactNode;
  notice?: string;
  summaryText?: ReactNode;
  alert?: boolean;
  childErrorLabel?: string;
  onToggle?: (open: boolean) => void;
}>) {
  return (
    <details
      className="group min-w-0 rounded-xl border border-border bg-card"
      onToggle={onToggle && (event => onToggle(event.currentTarget.open))}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span data-slot="tile" aria-hidden="true">
          <Icon />
        </span>
        {summaryText ? (
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {label}
            <span className="block text-sm font-normal">{summaryText}</span>
          </span>
        ) : (
          label
        )}
        <span className="ms-auto flex shrink-0 items-center gap-2">
          <span role="status">
            {notice && (
              <>
                {alert ? (
                  <CircleAlert aria-hidden="true" className="size-5 text-destructive" />
                ) : (
                  <span aria-hidden="true" className="block size-2 rounded-full bg-primary" />
                )}
                <span className="sr-only">{notice}</span>
              </>
            )}
          </span>
          {childErrorLabel && (
            <span
              role="status"
              className="hidden group-has-[[data-member-section-error]]:inline-flex"
            >
              <CircleAlert aria-hidden="true" className="size-5 text-destructive" />
              <span className="sr-only">{childErrorLabel}</span>
            </span>
          )}
          <ChevronRight aria-hidden="true" className="size-4 group-open:rotate-90" />
        </span>
      </summary>
      <div className="min-w-0 space-y-4 p-2">{children}</div>
    </details>
  );
}
