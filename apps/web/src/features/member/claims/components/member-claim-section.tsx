'use client';

import { ChevronRight, CircleAlert, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

export function revealClaimSection(target: HTMLElement) {
  const firstRow =
    target.closest('[data-claim-first-row]') === target
      ? target.querySelector<HTMLDetailsElement>('details[data-case-disclosure]')
      : null;
  if (firstRow) firstRow.open = true;
  for (let parent: HTMLElement | null = target; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  return target.closest('details') ?? firstRow;
}

export function useClaimSectionArrival(
  page: RefObject<HTMLDivElement | null>,
  progressId?: string
) {
  useLayoutEffect(() => {
    function reveal() {
      const hash = window.location.hash;
      const anchored = Array.from(page.current?.querySelectorAll<HTMLElement>('[id]') ?? []).find(
        element => hash === `#${encodeURIComponent(element.id)}`
      );
      const progress =
        progressId && hash.startsWith('#information-request-')
          ? page.current?.querySelector<HTMLElement>(`#${progressId}`)
          : null;
      const target = anchored || progress;
      if (
        !target ||
        (!target.closest('details:not([open])') && !target.hasAttribute('data-claim-first-row'))
      )
        return;
      revealClaimSection(target);
      target.scrollIntoView?.({ block: 'start' });
    }

    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, [page, progressId]);
}

export function ClaimSectionScope({ children, ...props }: React.ComponentPropsWithoutRef<'div'>) {
  const page = useRef<HTMLDivElement>(null);
  useClaimSectionArrival(page);
  useLayoutEffect(() => {
    const scope = page.current;
    if (!scope) return;
    let streamedJump: MutationObserver | undefined;
    const findTarget = (hash: string) =>
      Array.from(scope.querySelectorAll<HTMLElement>('[id]')).find(
        node => hash === `#${encodeURIComponent(node.id)}`
      );
    const land = (target: HTMLElement, row: HTMLDetailsElement | null) => {
      const destination = row?.querySelector('summary') ?? target;
      if (destination === target && !target.hasAttribute('tabindex')) target.tabIndex = -1;
      destination.focus({ preventScroll: true });
      destination.scrollIntoView?.({ block: 'start' });
    };
    // Open before the anchor's native scroll, including when the hash is already current.
    // Pointer activation and Enter on a focused anchor both dispatch a click.
    const revealLinkedSection = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest('a[href^="#"]');
      const hash = link?.getAttribute('href');
      if (!hash) return;
      const target = findTarget(hash);
      if (!target) return;
      streamedJump?.disconnect();
      const row = revealClaimSection(target);
      if (link?.hasAttribute('data-claim-row-jump')) {
        // A disclosure jump stays on the case. Keep a fragment link for direct arrivals and new tabs.
        event.preventDefault();
        land(target, row);
        if (target.hasAttribute('data-claim-row-placeholder')) {
          streamedJump = new MutationObserver(() => {
            const ready = findTarget(hash);
            if (!ready || ready.hasAttribute('data-claim-row-placeholder')) return;
            streamedJump?.disconnect();
            const readyRow = revealClaimSection(ready);
            if (document.activeElement === document.body) land(ready, readyRow);
          });
          streamedJump.observe(scope, { subtree: true, childList: true });
        }
      }
    };

    scope.addEventListener('click', revealLinkedSection);
    return () => {
      streamedJump?.disconnect();
      scope.removeEventListener('click', revealLinkedSection);
    };
  }, []);

  return (
    <div {...props} ref={page}>
      {children}
    </div>
  );
}

export function MemberClaimSection({
  label,
  icon: Icon,
  sign,
  className,
  visibleNotice,
  errorSelector,
  children,
  notice,
  summaryText,
  alert,
  childErrorLabel,
  onToggle,
}: Readonly<{
  label: string;
  icon?: LucideIcon;
  sign?: ReactNode;
  className?: string;
  visibleNotice?: boolean;
  errorSelector?: string;
  children: ReactNode;
  notice?: string;
  summaryText?: ReactNode;
  alert?: boolean;
  childErrorLabel?: string;
  onToggle?: (open: boolean) => void;
}>) {
  const details = useRef<HTMLDetailsElement>(null);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    const row = details.current;
    if (!row || !errorSelector) return;
    const selector = errorSelector;
    let previous = new Map<Element, string>();
    const update = () => {
      const errors = new Map<Element, string>();
      for (const node of row.querySelectorAll(selector)) {
        const message = node.textContent?.trim();
        if (message) errors.set(node, message);
      }
      if ([...errors].some(([node, message]) => previous.get(node) !== message)) {
        revealClaimSection(row);
      }
      previous = errors;
      setFailed(errors.size > 0);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(row, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-section-failed'],
    });
    return () => observer.disconnect();
  }, [errorSelector]);
  useLayoutEffect(() => {
    const row = details.current;
    if (!errorSelector || !row || row.open) return;
    // A streamed row can mount after the scope processed the original fragment.
    const target = Array.from(row.querySelectorAll<HTMLElement>('[id]')).find(
      node => window.location.hash === `#${encodeURIComponent(node.id)}`
    );
    if (target) {
      revealClaimSection(target);
      target.scrollIntoView?.({ block: 'start' });
    }
  }, [errorSelector]);
  const state =
    failed || notice ? (
      <span
        role="status"
        className={`inline-flex items-center gap-1.5 ${visibleNotice ? 'text-xs font-normal' : ''} ${failed ? 'text-destructive' : ''}`}
      >
        {failed || alert ? (
          <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-destructive" />
        ) : (
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />
        )}
        <span className={visibleNotice ? undefined : 'sr-only'}>
          {failed ? childErrorLabel : notice}
        </span>
      </span>
    ) : null;
  return (
    <details
      ref={details}
      data-case-disclosure={errorSelector ? '' : undefined}
      className={`group min-w-0 rounded-xl border border-border bg-card ${className ?? ''}`}
      onToggle={onToggle && (event => onToggle(event.currentTarget.open))}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-2 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span data-slot="tile" aria-hidden="true">
          {Icon ? <Icon /> : sign}
        </span>
        {summaryText || visibleNotice ? (
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="block">{label}</span>
            {summaryText && <span className="block text-sm font-normal">{summaryText}</span>}
            {visibleNotice && state}
          </span>
        ) : (
          label
        )}
        <span className="ms-auto flex shrink-0 items-center justify-end gap-2">
          {!visibleNotice && state}
          {!errorSelector && childErrorLabel && (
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
