import {
  Status,
  type StatusTone,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

import columnStyles from './case-columns.module.css';
import styles from './case-table.module.css';

const COLUMNS = ['title', 'phase', 'turn', 'member', 'step', 'updated', 'action'] as const;
type Column = (typeof COLUMNS)[number];
type CaseGroup = Readonly<{ key: string; label?: string; headingId?: string; rows: ReactNode }>;
type Columns = Readonly<
  Record<Exclude<Column, 'step' | 'action'>, string> & { step?: string; action?: string }
>;
type Pill = Readonly<{
  tone: StatusTone;
  word: string;
  late?: boolean;
  desktopOnly?: boolean;
  testId?: string;
}>;
type RowProps = Readonly<{
  title: ReactNode;
  step?: ReactNode;
  action?: ReactNode;
  /** Small facts of the case: under the title in the table, hidden on the phone. */
  detail?: ReactNode;
  phase: ReactNode;
  member: ReactNode;
  updated: string;
  pill?: Pill | null;
  turnDetail?: ReactNode;
  closed?: boolean;
  testId: string;
  cellTestIds?: Partial<Record<Column, string>>;
}>;

function rowEdge(pill: Pill | null | undefined) {
  if (pill?.tone === 'turn') return 'turn';
  if (pill?.tone === 'attention' && pill.late) return 'late';
  return undefined;
}

/** Both layouts use these cells and the caller's one case link. DOM order follows the phone. */
export function CaseRow({
  title,
  step,
  action,
  detail,
  phase,
  member,
  updated,
  pill,
  turnDetail,
  closed,
  testId,
  cellTestIds,
}: RowProps) {
  const namedPill = pill?.word.trim() ? pill : null;
  const cells = {
    turn: (
      <>
        {namedPill && (
          <Status
            tone={namedPill.tone}
            data-office-desktop={namedPill.desktopOnly ? '' : undefined}
            data-testid={namedPill.testId}
          >
            {namedPill.word}
          </Status>
        )}
        {turnDetail}
      </>
    ),
    updated,
    title: (
      <>
        {title}
        <ChevronRight
          className="pointer-events-none absolute end-4 top-4 size-4 text-primary"
          data-office-phone=""
          aria-hidden="true"
        />
      </>
    ),
    step,
    action,
    phase: (
      <>
        {detail && <small data-office-detail="">{detail}</small>}
        <div data-office-phase="" data-testid={cellTestIds?.phase}>
          {phase}
        </div>
      </>
    ),
    member,
  };
  return (
    <TableRow
      className={`${styles.case} ${columnStyles.row}`}
      role="row"
      data-edge={rowEdge(namedPill)}
      data-with-action={action ? '' : undefined}
      data-closed={closed ? '' : undefined}
      data-testid={testId}
    >
      {COLUMNS.filter(column =>
        column === 'step' || column === 'action' ? cells[column] !== undefined : true
      ).map(column => (
        <TableCell
          key={column}
          role="cell"
          data-office-column={column}
          data-office-desktop={column === 'updated' ? '' : undefined}
          data-testid={column === 'phase' ? undefined : cellTestIds?.[column]}
        >
          {cells[column]}
        </TableCell>
      ))}
    </TableRow>
  );
}

export function CaseTable({
  caption,
  columns,
  groups,
  testId,
}: Readonly<{
  caption: string;
  columns: Columns;
  groups: readonly CaseGroup[];
  testId?: string;
}>) {
  const shownColumns = COLUMNS.filter(column => columns[column] !== undefined);
  return (
    <div className={styles.list} data-office-list="" data-testid={testId}>
      <Table role="table" data-with-step={columns.step === undefined ? undefined : ''}>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader role="rowgroup">
          <TableRow className={`${styles.columns} ${columnStyles.row}`} role="row">
            {shownColumns.map(column => (
              <TableHead key={column} role="columnheader" data-office-column={column}>
                {columns[column]}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {groups.map(({ key, label, headingId, rows }) => (
          <TableBody key={key} role="rowgroup" aria-labelledby={headingId}>
            {label && (
              <TableRow className={styles.group} role="row">
                <TableHead scope="rowgroup" colSpan={shownColumns.length} role="rowheader">
                  <h2 id={headingId} data-testid={headingId}>
                    {label}
                  </h2>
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
