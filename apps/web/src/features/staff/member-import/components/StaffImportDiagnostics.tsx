'use client';

import { MemberImportIssues } from '@/components/membership/member-import-check-summary';
import { PRIOR_PAID_PREVIEW_VERSION } from '@interdomestik/domain-membership-billing/member-import/prior-paid-format';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { Dispatch } from 'react';
import type { FormatPreview } from '../staff-import-contract';
import type { Event, Flow } from '../staff-import-state';
import { ImportStatusCard } from '@/components/membership/member-import-card';
import { useStaffImportText } from './use-staff-import-text';

const FILE_CODES: ReadonlySet<string> = new Set(['header', 'empty', 'limit', 'encoding']);

const NINE_FILE_MESSAGES = {
  FILE_INVALID: 'encoding',
  FILE_EMPTY: 'empty',
  FILE_LIMIT: 'limit',
} as const;
type NinePreview = Extract<FormatPreview, { version: typeof PRIOR_PAID_PREVIEW_VERSION }>;
type IssueLabel = { key: string; text: string };
type IssueGroups = { file: IssueLabel[]; rows: { line: number; issues: IssueLabel[] }[] };

const isNine = (preview: FormatPreview): preview is NinePreview =>
  'version' in preview && preview.version === PRIOR_PAID_PREVIEW_VERSION;

function rowMessage(
  code: Extract<NinePreview, { lines: unknown }>['lines'][number]['issues'][number]['code']
) {
  switch (code) {
    case 'ROW_SHAPE_INVALID':
      return 'shape';
    case 'EMAIL_DUPLICATE_IN_SHEET':
      return 'duplicate';
    default:
      return 'field';
  }
}

function priorPaidIssues(
  preview: NinePreview,
  t: ReturnType<typeof useTranslations<'sponsors.memberImportTemplate'>>
): IssueGroups {
  if (preview.ok) return { file: [], rows: [] };
  if ('file' in preview) {
    return {
      file: [{ key: preview.file, text: t(`errors.${NINE_FILE_MESSAGES[preview.file]}`) }],
      rows: [],
    };
  }
  return {
    file: [],
    rows: preview.lines.map(({ line, issues }) => ({
      line,
      issues: issues.map(({ code, columns }) => ({
        key: code,
        text: [columns.join(' · '), t(`errors.${rowMessage(code)}`)].filter(Boolean).join(': '),
      })),
    })),
  };
}

/** Whole-file issues and line issues use the same display for both formats. */
function useIssues(preview: FormatPreview): IssueGroups {
  const t = useTranslations('sponsors.memberImportTemplate');
  if (isNine(preview)) return priorPaidIssues(preview, t);

  const file: IssueLabel[] = [];
  const rows: IssueGroups['rows'] = [];
  if (preview.ok) return { file, rows };
  for (const { line, issues } of preview.lines) {
    const row: IssueLabel[] = [];
    issues.forEach((issue, index) => {
      const text =
        issue.code === 'field'
          ? [t(`fields.${issue.field}`), t('errors.field')].join(': ')
          : t(`errors.${issue.code}`);
      const target = FILE_CODES.has(issue.code) ? file : row;
      target.push({ key: `${line}-${index}`, text });
    });
    if (row.length > 0) rows.push({ line, issues: row });
  }
  return { file, rows };
}

export function FormatIssues({ preview }: Readonly<{ preview: FormatPreview }>) {
  const t = useTranslations('sponsors.memberImportTemplate.check');
  const { file, rows } = useIssues(preview);
  return (
    <MemberImportIssues
      rowLayout="list"
      fileIssues={file.length > 0 ? { title: t('fileIssue'), issues: file } : undefined}
      rowIssues={
        rows.length > 0
          ? {
              caption: t('caption'),
              lineHeading: t('line'),
              issueHeading: t('issue'),
              rows: rows.map(({ line, issues }) => ({
                key: String(line),
                lineLabel: `${t('line')} ${line}`,
                issues,
              })),
            }
          : undefined
      }
    />
  );
}

function ChooseAgain({ dispatch }: Readonly<{ dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  return (
    <Button
      type="button"
      data-testid="staff-import-choose-other"
      onClick={() => dispatch({ type: 'leave', confirmed: false })}
    >
      {t('chooseOther')}
    </Button>
  );
}

function FormatCheckedCard({
  preview,
  dispatch,
}: Readonly<{ preview: Extract<NinePreview, { ok: true }>; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportTemplate');
  return (
    <ImportStatusCard
      testId="staff-import-format-checked"
      illustrated
      tone="success"
      title={t('check.title')}
      text={t('check.valid', { version: preview.version, count: preview.rowCount })}
      actions={<ChooseAgain dispatch={dispatch} />}
    >
      <p>{t('page.guard')}</p>
    </ImportStatusCard>
  );
}

export function BlockedCard({
  flow,
  dispatch,
}: Readonly<{ flow: Extract<Flow, { at: 'blocked' }>; dispatch: Dispatch<Event> }>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const check = useTranslations('sponsors.memberImportTemplate.check');
  const text = useStaffImportText();
  const { preview } = flow;
  const { rows } = useIssues(preview);
  const nine = isNine(preview);
  if (nine && preview.ok) return <FormatCheckedCard preview={preview} dispatch={dispatch} />;
  return (
    <ImportStatusCard
      testId="staff-import-blocked"
      illustrated
      look="notice"
      tone="warning"
      title={nine ? check('title') : t('blocked.title', { file: flow.source.file.name })}
      text={rows.length > 0 ? check('invalid', { count: rows.length }) : t('blocked.file')}
      actions={<ChooseAgain dispatch={dispatch} />}
    >
      <FormatIssues preview={flow.preview} />
      {flow.note && flow.note !== 'noFile' && <p>{text.note(flow.note).text}</p>}
    </ImportStatusCard>
  );
}
