import { Table, TableCaption } from '@interdomestik/ui';
import { useId, type ReactNode } from 'react';

/**
 * A captioned table of an import screen. With large text it can be wider than its card, so the
 * scrolling part is a named stop for the keyboard instead of the unnamed wrapper of the table.
 */
export function MemberImportTable({
  caption,
  className,
  children,
}: Readonly<{ caption: string; className?: string; children: ReactNode }>) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      tabIndex={0 /* NOSONAR: Keyboard access to this named scroll container. */}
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
