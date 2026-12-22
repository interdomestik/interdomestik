'use client';

import {
  Alert,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import { useEffect, useId, useRef } from 'react';

type IssueLabel = Readonly<{ key: string; text: string }>;

type RowIssueTable = Readonly<{
  caption: string;
  lineHeading: string;
  issueHeading: string;
  rows: readonly Readonly<{
    key: string;
    lineLabel: string;
    issues: readonly IssueLabel[];
  }>[];
}>;

type MemberImportIssuesProps = Readonly<{
  fileIssues?: Readonly<{ title: string; issues: readonly IssueLabel[] }>;
  rowIssues?: RowIssueTable;
}>;

type MemberImportCheckSummaryProps = Readonly<{
  title: string;
  summary: string;
  /** Supply a new request number when the user finishes a check and should move to its result. */
  focusRequest?: number;
}> &
  ({ state: 'format-valid' } | ({ state: 'format-invalid' } & MemberImportIssuesProps));

function IssueList({ issues }: Readonly<{ issues: readonly IssueLabel[] }>) {
  return (
    <ul className="min-w-0 list-disc space-y-1 ps-5 [overflow-wrap:anywhere]">
      {issues.map(issue => (
        <li key={issue.key}>{issue.text}</li>
      ))}
    </ul>
  );
}

function IssuesTable({ caption, lineHeading, issueHeading, rows }: RowIssueTable) {
  return (
    <Table className="table-fixed [overflow-wrap:anywhere]">
      <TableCaption className="caption-top pb-2 text-start">{caption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead className="w-1/4">{lineHeading}</TableHead>
          <TableHead>{issueHeading}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(row => (
          <TableRow key={row.key}>
            <TableHead scope="row" className="h-auto p-2 align-top text-foreground">
              {row.lineLabel}
            </TableHead>
            <TableCell className="align-top">
              <IssueList issues={row.issues} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The cell-free file and row issues, without a heading or live region of their own. */
export function MemberImportIssues({ fileIssues, rowIssues }: MemberImportIssuesProps) {
  const id = useId();
  return (
    <>
      {fileIssues && (
        <Alert variant="destructive" role="group" aria-labelledby={`${id}-file-issues`}>
          <h3 id={`${id}-file-issues`} className="mb-1 font-medium">
            {fileIssues.title}
          </h3>
          <IssueList issues={fileIssues.issues} />
        </Alert>
      )}
      {rowIssues && <IssuesTable {...rowIssues} />}
    </>
  );
}

export function MemberImportCheckSummary(props: MemberImportCheckSummaryProps) {
  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { title, summary, focusRequest } = props;
  const fileIssues = props.state === 'format-invalid' ? props.fileIssues : undefined;
  const rowIssues = props.state === 'format-invalid' ? props.rowIssues : undefined;

  useEffect(() => {
    if (focusRequest !== undefined) {
      headingRef.current?.focus();
    }
  }, [focusRequest]);

  return (
    <section aria-labelledby={id} className="min-w-0 max-w-full space-y-3 [overflow-wrap:anywhere]">
      <h2
        id={id}
        ref={headingRef}
        tabIndex={-1}
        aria-describedby={`${id}-summary`}
        className="scroll-mt-24 rounded-sm text-lg font-semibold focus-visible:outline-2 focus-visible:outline-ring"
      >
        {title}
      </h2>
      <p
        id={`${id}-summary`}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="text-sm"
      >
        {summary}
      </p>
      <MemberImportIssues fileIssues={fileIssues} rowIssues={rowIssues} />
    </section>
  );
}
