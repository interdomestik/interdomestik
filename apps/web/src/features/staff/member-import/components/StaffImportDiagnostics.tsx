'use client';

import { MemberImportIssues } from '@/components/membership/member-import-check-summary';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import type { FormatPreview } from '../staff-import-contract';
import type { Event, Flow } from '../staff-import-state';
import { ImportStatusCard } from '@/components/membership/member-import-card';
import { useStaffImportText } from './use-staff-import-text';

const FILE_CODES: ReadonlySet<string> = new Set(['header', 'empty', 'limit', 'encoding']);

/** The issues of a refused file, split into those of the whole file and those of its lines. */
function useIssues(preview: FormatPreview) {
  const t = useTranslations('sponsors.memberImportTemplate');
  const found = (preview.ok ? [] : preview.lines).flatMap(({ line, issues }) =>
    issues.map((issue, index) => ({
      line,
      wholeFile: FILE_CODES.has(issue.code),
      key: `${line}-${index}`,
      text:
        issue.code === 'field'
          ? [t(`fields.${issue.field}`), t('errors.field')].join(': ')
          : t(`errors.${issue.code}`),
    }))
  );
  const file = found.filter(issue => issue.wholeFile);
  const rows = found.filter(issue => !issue.wholeFile);
  return { file, rows, lines: [...new Set(rows.map(issue => issue.line))] };
}

export function FormatIssues({ preview }: Readonly<{ preview: FormatPreview }>) {
  const t = useTranslations('sponsors.memberImportTemplate.check');
  const { file, rows, lines } = useIssues(preview);
  return (
    <MemberImportIssues
      rowLayout="list"
      fileIssues={file.length > 0 ? { title: t('fileIssue'), issues: file } : undefined}
      rowIssues={
        lines.length > 0
          ? {
              caption: t('caption'),
              lineHeading: t('line'),
              issueHeading: t('issue'),
              rows: lines.map(line => ({
                key: String(line),
                lineLabel: `${t('line')} ${line}`,
                issues: rows.filter(issue => issue.line === line),
              })),
            }
          : undefined
      }
    />
  );
}

export function BlockedCard({
  flow,
  dispatch,
}: Readonly<{ flow: Extract<Flow, { at: 'blocked' }>; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const check = useTranslations('sponsors.memberImportTemplate.check');
  const text = useStaffImportText();
  const { lines } = useIssues(flow.preview);
  return (
    <ImportStatusCard
      testId="staff-import-blocked"
      illustrated
      look="notice"
      tone="warning"
      title={t('blocked.title', { file: flow.source.file.name })}
      // A problem of the whole file is not a problem of one row.
      text={lines.length > 0 ? check('invalid', { count: lines.length }) : t('blocked.file')}
      actions={
        <Button
          type="button"
          data-testid="staff-import-choose-other"
          onClick={() => dispatch({ type: 'leave', confirmed: false })}
        >
          {t('chooseOther')}
        </Button>
      }
    >
      <FormatIssues preview={flow.preview} />
      {flow.note && flow.note !== 'noFile' && <p>{text.note(flow.note).text}</p>}
    </ImportStatusCard>
  );
}
