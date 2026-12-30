'use client';

import { cn, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@interdomestik/ui';
import { useId, useSyncExternalStore, type ReactNode } from 'react';
import { MemberImportTable } from './member-import-table';

export type ImportRow = Readonly<{
  key: string;
  testId?: string;
  /** What a phone calls the row when its first cell alone, such as a number, says too little. */
  title?: string;
  cells: readonly ReactNode[];
}>;

type Props = Readonly<{
  caption: string;
  /** The heading above already names the rows: the caption is then for assistive technology. */
  named?: boolean;
  columns: readonly Readonly<{ label: string; className?: string }>[];
  rows: readonly ImportRow[];
  /** Stands on the page and brings its own panel. Inside a card it must not. */
  panel?: boolean;
  tableClassName?: string;
}>;

// Read while rendering, not after it: rows that mount late never change their form under a click.
const WIDE = '(min-width: 900px)';
const isWide = () => globalThis.matchMedia(WIDE).matches;
function onWidth(changed: () => void) {
  const query = globalThis.matchMedia(WIDE);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

/** A table from 900 px. On a phone rows with the same facts and the same action. */
export function MemberImportRows(props: Props) {
  const wide = useSyncExternalStore(onWidth, isWide, () => false);
  return wide ? <WideRows {...props} /> : <PhoneRows {...props} />;
}

function WideRows({ caption, named, columns, rows, panel, tableClassName }: Props) {
  return (
    <MemberImportTable caption={caption} named={named} panel={panel} className={tableClassName}>
      <TableHeader>
        <TableRow>
          {columns.map(({ label, className }) => (
            <TableHead key={label} className={cn('h-auto [overflow-wrap:normal]', className)}>
              {label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ key, testId, cells: [first, ...rest] }) => (
          <TableRow key={key} data-testid={testId}>
            <TableHead scope="row" className="h-auto font-semibold text-foreground">
              {first}
            </TableHead>
            {rest.map((cell, index) => (
              <TableCell key={columns[index + 1].label}>{cell}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </MemberImportTable>
  );
}

function PhoneRows({ caption, named, columns, rows, panel }: Props) {
  const id = useId();
  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <p id={id} className={named ? 'sr-only' : 'type-label'}>
        {caption}
      </p>
      <ul
        aria-labelledby={id}
        data-slot={panel ? 'card' : undefined}
        className={cn('divide-y', panel && 'border bg-card')}
      >
        {rows.map(({ key, testId, title, cells: [first, ...rest] }) => (
          <li key={key} data-testid={testId} className={cn('grid gap-2 py-4', panel && 'px-5')}>
            <div className="text-[1.0625rem] font-semibold">{title ?? first}</div>
            <dl className="grid gap-2 text-[0.9375rem]">
              {rest.map((cell, index) => (
                <div
                  key={columns[index + 1].label}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1"
                >
                  <dt className="text-muted-foreground">{columns[index + 1].label}:</dt>
                  <dd className="min-w-0">{cell}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
