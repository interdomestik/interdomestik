'use client';

import { MEMBER_IMPORT_CLIENT_MAX_BYTES } from '@/actions/member-import/limits';
import { previewMemberImportFormat } from '@/actions/member-import/preview';
import { MemberImportCheckSummary } from '@/components/membership/member-import-check-summary';
import type { PreviewDiagnostics } from '@interdomestik/domain-membership-billing/member-import/preview-types';
import { Button, Input, Label } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useActionState, useEffect, useId, useRef } from 'react';

type Outcome =
  { kind: 'result'; preview: PreviewDiagnostics } | { kind: 'error'; reason: 'no-file' | 'failed' };
// `seq` counts completed checks. A new value moves focus to the new result.
type ViewState = Readonly<{ seq: number; outcome: Outcome | null }>;

const IDLE: ViewState = { seq: 0, outcome: null };
const FILE_LEVEL_CODES: ReadonlySet<string> = new Set(['header', 'empty', 'limit', 'encoding']);

async function check(previous: ViewState, formData: FormData): Promise<ViewState> {
  const seq = previous.seq + 1;
  const file = formData.get('file');
  if (file === null || typeof file === 'string' || file.name === '') {
    return { seq, outcome: { kind: 'error', reason: 'no-file' } };
  }
  if (file.size > MEMBER_IMPORT_CLIENT_MAX_BYTES) {
    // Do not send a sheet the server would refuse as too large.
    const preview: PreviewDiagnostics = {
      ok: false,
      lines: [{ line: 1, issues: [{ code: 'limit' }] }],
    };
    return { seq, outcome: { kind: 'result', preview } };
  }
  try {
    const result = await previewMemberImportFormat(undefined, formData);
    if (result.success && result.data) {
      return { seq, outcome: { kind: 'result', preview: result.data.preview } };
    }
  } catch {
    // A transport failure is reported like a refusal: the check did not complete.
  }
  return { seq, outcome: { kind: 'error', reason: 'failed' } };
}

function ErrorNotice({
  seq,
  children,
}: Readonly<{ seq: number; children: React.ReactNode }>): React.JSX.Element {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [seq]);
  return (
    <p
      ref={ref}
      role="alert"
      tabIndex={-1}
      data-testid="member-import-error"
      className="rounded-md border border-destructive/50 p-3 text-sm text-destructive focus-visible:outline-2 focus-visible:outline-ring"
    >
      {children}
    </p>
  );
}

function PreviewResult({
  preview,
  focusRequest,
}: Readonly<{ preview: PreviewDiagnostics; focusRequest: number }>): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportTemplate');
  const title = t('check.title');
  if (preview.ok) {
    return (
      <MemberImportCheckSummary
        state="format-valid"
        title={title}
        summary={t('check.valid', { version: preview.version, count: preview.rowCount })}
        focusRequest={focusRequest}
      />
    );
  }

  const issueText = (issue: (typeof preview.lines)[number]['issues'][number]): string => {
    if (issue.code !== 'field') return t(`errors.${issue.code}`);
    const fieldLabel = t(`fields.${issue.field}`);
    return `${fieldLabel}: ${t('errors.field')}`;
  };
  const labelled = preview.lines.map(({ line, issues }) => ({
    line,
    file: issues.filter(issue => FILE_LEVEL_CODES.has(issue.code)),
    rows: issues.filter(issue => !FILE_LEVEL_CODES.has(issue.code)),
  }));
  const toLabels = (issues: readonly (typeof preview.lines)[number]['issues'][number][]) =>
    issues.map((issue, index) => ({
      key: `${issue.code}-${'field' in issue ? issue.field : ''}-${index}`,
      text: issueText(issue),
    }));
  const fileIssues = labelled.flatMap(item => toLabels(item.file));
  const rowIssues = labelled
    .filter(item => item.rows.length > 0)
    .map(item => ({
      key: String(item.line),
      lineLabel: `${t('check.line')} ${item.line}`,
      issues: toLabels(item.rows),
    }));

  return (
    <MemberImportCheckSummary
      state="format-invalid"
      title={title}
      summary={t('check.invalid', { count: preview.lines.length })}
      focusRequest={focusRequest}
      fileIssues={
        fileIssues.length > 0 ? { title: t('check.fileIssue'), issues: fileIssues } : undefined
      }
      rowIssues={
        rowIssues.length > 0
          ? {
              caption: t('check.caption'),
              lineHeading: t('check.line'),
              issueHeading: t('check.issue'),
              rows: rowIssues,
            }
          : undefined
      }
    />
  );
}

/** Read-only format check of a member list. The file stays in memory; nothing is saved. */
export function MemberImportPreview(): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportTemplate.page');
  const [state, formAction, pending] = useActionState(check, IDLE);
  const inputId = useId();
  const helpId = `${inputId}-help`;
  const { outcome } = state;

  return (
    <div className="max-w-3xl min-w-0 space-y-6" data-testid="member-import-preview">
      <form action={formAction} className="space-y-3" aria-busy={pending}>
        <div className="space-y-1.5">
          <Label htmlFor={inputId}>{t('fileLabel')}</Label>
          <Input
            id={inputId}
            name="file"
            type="file"
            accept=".csv,text/csv"
            aria-describedby={helpId}
            disabled={pending}
          />
          <p id={helpId} className="text-sm text-muted-foreground">
            {t('fileHelp')}
          </p>
        </div>
        <Button type="submit" disabled={pending} data-testid="member-import-submit">
          {t('submit')}
        </Button>
      </form>
      {pending && (
        <output data-testid="member-import-pending" className="block text-sm">
          {t('pending')}
        </output>
      )}
      {!pending && outcome?.kind === 'error' && (
        <ErrorNotice seq={state.seq}>
          {outcome.reason === 'no-file' ? t('noFile') : t('error')}
        </ErrorNotice>
      )}
      {!pending && outcome?.kind === 'result' && (
        <PreviewResult preview={outcome.preview} focusRequest={state.seq} />
      )}
    </div>
  );
}
