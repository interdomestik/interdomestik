import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import type { ReactNode } from 'react';

import styles from './office-table.module.css';

/** `isAction`: the cell already says what its column says, so the phone does not repeat it. */
type Column = Readonly<{ key: string; label: string; isAction?: boolean; desktopOnly?: boolean }>;
type Row = Readonly<{ key: string; cells: Readonly<Record<string, ReactNode>> }>;

/** Records with more than one action in a row. The first column names the record; on the phone every
 *  other cell shows the name of its column beside its value. */
export function OfficeTable({
  caption,
  columns,
  rows,
  testId,
  rowTestId,
  cellTestIds,
  flatOnMobile,
}: Readonly<{
  caption: string;
  columns: readonly Column[];
  rows: readonly Row[];
  testId?: string;
  rowTestId?: string;
  cellTestIds?: Readonly<Record<string, string>>;
  flatOnMobile?: boolean;
}>) {
  return (
    <div
      className={flatOnMobile ? `${styles.list} ${styles.flatOnMobile}` : styles.list}
      data-office-list=""
      data-testid={testId}
    >
      <Table role="table">
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader role="rowgroup">
          <TableRow role="row">
            {columns.map(({ key, label, desktopOnly }) => (
              <TableHead
                key={key}
                role="columnheader"
                data-office-desktop={desktopOnly ? '' : undefined}
              >
                {label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody role="rowgroup">
          {rows.map(row => (
            <TableRow key={row.key} className={styles.row} role="row" data-testid={rowTestId}>
              {columns.map(({ key, label, isAction, desktopOnly }) => (
                <TableCell
                  key={key}
                  role="cell"
                  data-office-desktop={desktopOnly ? '' : undefined}
                  data-label={isAction ? undefined : label}
                  data-testid={cellTestIds?.[key]}
                >
                  {row.cells[key]}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
