'use client';

import { Alert, cn } from '@interdomestik/ui';
import { Check } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { ImportNotice } from './member-import-card';
import { MemberImportRows } from './member-import-rows';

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
  rowLayout?: 'table' | 'list';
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
    <ul
      className={cn(
        'min-w-0 space-y-1 [overflow-wrap:anywhere]',
        // One problem is a sentence, not a list with one dot.
        issues.length > 1 && 'list-disc ps-5'
      )}
    >
      {issues.map(issue => (
        <li key={issue.key}>{issue.text}</li>
      ))}
    </ul>
  );
}

function IssuesTable({ caption, lineHeading, issueHeading, rows }: RowIssueTable) {
  return (
    <MemberImportRows
      caption={caption}
      tableClassName="table-fixed [overflow-wrap:anywhere]"
      columns={[{ label: lineHeading, className: 'w-1/4' }, { label: issueHeading }]}
      rows={rows.map(({ key, lineLabel, issues }) => ({
        key,
        cells: [lineLabel, <IssueList key="issues" issues={issues} />],
      }))}
    />
  );
}

/** The cell-free file and row issues, without a heading or live region of their own. */
export function MemberImportIssues({ fileIssues, rowIssues, rowLayout }: MemberImportIssuesProps) {
  const id = useId();
  return (
    <>
      {fileIssues && (
        <Alert variant="destructive" role="group" aria-labelledby={`${id}-file-issues`}>
          <h3 id={`${id}-file-issues`} className="mb-1">
            {fileIssues.title}
          </h3>
          <IssueList issues={fileIssues.issues} />
        </Alert>
      )}
      {rowIssues &&
        (rowLayout === 'list' ? (
          <fieldset aria-label={rowIssues.caption} className="min-w-0 divide-y">
            {rowIssues.rows.map(row => (
              <div key={row.key} className="grid gap-1 py-2">
                <strong data-testid="staff-import-issue-line">{row.lineLabel}</strong>
                <IssueList issues={row.issues} />
              </div>
            ))}
          </fieldset>
        ) : (
          <IssuesTable {...rowIssues} />
        ))}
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

  const invalid = props.state === 'format-invalid';
  const head = (
    <>
      <h2
        id={id}
        ref={headingRef}
        tabIndex={-1}
        aria-describedby={`${id}-summary`}
        className="scroll-mt-24 rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
      >
        {title}
      </h2>
      <p id={`${id}-summary`} role="status" aria-live="polite" aria-atomic="true">
        {summary}
      </p>
    </>
  );
  return (
    <section
      aria-labelledby={id}
      data-slot="card"
      className="grid min-w-0 max-w-full gap-4 border bg-card p-5 [overflow-wrap:anywhere] min-[900px]:p-6"
    >
      {invalid ? (
        <ImportNotice>{head}</ImportNotice>
      ) : (
        // Green means in order: the words say it too.
        <div className="flex gap-3.5">
          <span
            data-slot="tile"
            aria-hidden="true"
            className="!bg-[hsl(var(--success-soft))] !text-[hsl(var(--success-soft-foreground))]"
          >
            <Check />
          </span>
          <div className="grid min-w-0 gap-1.5">{head}</div>
        </div>
      )}
      <MemberImportIssues fileIssues={fileIssues} rowIssues={rowIssues} />
    </section>
  );
}
