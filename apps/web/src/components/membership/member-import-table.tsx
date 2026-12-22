'use client';

import { Table, TableCaption } from '@interdomestik/ui';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * A captioned table of an import screen. With large text it can be wider than its card. Then, and
 * only then, its scrolling part is a named stop for the keyboard.
 */
export function MemberImportTable({
  caption,
  className,
  children,
}: Readonly<{ caption: string; className?: string; children: ReactNode }>) {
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
      tabIndex={scrolls ? 0 : undefined}
      className="max-w-full overflow-x-auto rounded-sm focus-visible:outline-2 focus-visible:outline-ring [&>div]:overflow-visible"
    >
      <Table className={className}>
        <TableCaption id={id} className="caption-top pb-2 text-start text-base">
          {caption}
        </TableCaption>
        {children}
      </Table>
    </section>
  );
}
