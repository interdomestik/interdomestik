import {
  Table,
  TableBody,
  TableCaption,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import type { ReactNode } from 'react';

import styles from './case-table.module.css';

type CaseGroup = Readonly<{
  key: string;
  label?: string;
  headingId?: string;
  rows: ReactNode;
}>;

/** One set of cells becomes the phone row in CSS, keeping its facts and link together. */
export function CaseTable({
  caption,
  columns,
  groups,
  testId,
}: Readonly<{
  caption: string;
  columns: readonly string[];
  groups: readonly CaseGroup[];
  testId?: string;
}>) {
  return (
    <div className={styles.list} data-testid={testId}>
      <Table role="table">
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader role="rowgroup">
          <TableRow role="row">
            {columns.map(column => (
              <TableHead key={column} role="columnheader">
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {groups.map(({ key, label, headingId, rows }) => (
          <TableBody key={key} role="rowgroup" aria-labelledby={headingId}>
            {label && (
              <TableRow className={styles.group} role="row">
                <TableHead scope="rowgroup" colSpan={columns.length} role="rowheader">
                  {headingId ? (
                    <h2 id={headingId} data-testid={headingId}>
                      {label}
                    </h2>
                  ) : (
                    label
                  )}
                </TableHead>
              </TableRow>
            )}
            {rows}
          </TableBody>
        ))}
      </Table>
    </div>
  );
}
