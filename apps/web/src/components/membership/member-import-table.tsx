'use client';

import { cn, Table, TableCaption } from '@interdomestik/ui';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * A captioned table of an import screen. With large text it can be wider than its card. Then, and
 * only then, its scrolling part is a named stop for the keyboard.
 */
export function MemberImportTable({
  caption,
  named = false,
  panel = false,
  className,
  children,
}: Readonly<{
  caption: string;
  /** A heading above says the same: the caption is then for assistive technology. */
  named?: boolean;
  /** Its own panel on the page. */
  panel?: boolean;
  className?: string;
  children: ReactNode;
}>) {
  const id = useId();
  const scroller = useRef<HTMLElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const root = scroller.current;
    const table = root?.querySelector('table');
    if (!root || !table) return;
    const measure = () => setScrolls(root.scrollWidth > root.clientWidth);
    measure();
    // Larger text widens the table, a narrower window its frame; an opened disclosure does both.
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(table);
    return () => observer.disconnect();
  }, []);

  // WCAG 2.1.1 needs this stop: a scrolling part must be reachable by keyboard. The rule against
  // focus on a section does not know that, so it is a named entry in screen-contract-baseline.json.
  return (
    <section
      ref={scroller}
      aria-labelledby={id}
      tabIndex={scrolls ? 0 : undefined} // NOSONAR S6845: a scrolling table must be reachable by keyboard (WCAG 2.1.1).
      data-slot={panel ? 'card' : undefined}
      className={cn(
        'max-w-full overflow-x-auto rounded-sm focus-visible:outline-2 focus-visible:outline-ring [&>div]:overflow-visible',
        panel && 'border bg-card'
      )}
    >
      <Table className={className}>
        <TableCaption
          id={id}
          className={named ? 'sr-only' : 'type-label caption-top pb-2 text-start'}
        >
          {caption}
        </TableCaption>
        {children}
      </Table>
    </section>
  );
}
