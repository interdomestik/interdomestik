'use client';

import { MEMBER_IMPORT_CLIENT_MAX_BYTES } from '@/actions/member-import/limits';
import { previewMemberImportFormat } from '@/actions/member-import/preview';
import { MemberImportCheckSummary } from '@/components/membership/member-import-check-summary';
import { ImportNotice } from '@/components/membership/member-import-card';
import { MemberImportFileField } from '@/components/membership/member-import-file-field';
import type { PreviewDiagnostics } from '@interdomestik/domain-membership-billing/member-import/preview-types';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useActionState, useEffect, useId, useRef, useState } from 'react';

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
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [seq]);
  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      data-testid="member-import-error"
      className="rounded-[var(--radius)] focus-visible:outline-2 focus-visible:outline-ring"
    >
      <ImportNotice bad>
        <p className="font-semibold">{children}</p>
      </ImportNotice>
    </div>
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
  const [fileName, setFileName] = useState<string | null>(null);
  const { outcome } = state;
  const field = useRef<HTMLInputElement>(null);
  const missing = outcome?.kind === 'error' && outcome.reason === 'no-file';
  // As on the staff screen: the field that answers the check takes the focus.
  useEffect(() => {
    if (missing) field.current?.focus();
  }, [missing, state.seq]);

  return (
    <div className="min-w-0 max-w-[40rem] space-y-5" data-testid="member-import-preview">
      <form
        action={formAction}
        // React empties the field after a check, so the name goes with it.
        onReset={() => setFileName(null)}
        data-slot="card"
        className="grid grid-cols-[minmax(0,1fr)] gap-5 border bg-card p-5 min-[900px]:p-6"
        aria-busy={pending}
      >
        <MemberImportFileField
          id={inputId}
          name="file"
          label={t('fileLabel')}
          help={t('fileHelp')}
          fileName={fileName}
          ref={field}
          // A file that is chosen now answers the message.
          error={!pending && missing && !fileName ? t('noFile') : undefined}
          errorTestId="member-import-no-file"
          disabled={pending}
          onChange={event => setFileName(event.target.files?.[0]?.name ?? null)}
        />
        <Button type="submit" disabled={pending} data-testid="member-import-submit">
          {t('submit')}
        </Button>
        {pending && (
          <output data-testid="member-import-pending" className="block font-semibold">
            {t('pending')}
          </output>
        )}
      </form>
      {!pending && outcome?.kind === 'error' && !missing && (
        <ErrorNotice seq={state.seq}>{t('error')}</ErrorNotice>
      )}
      {!pending && outcome?.kind === 'result' && (
        <PreviewResult preview={outcome.preview} focusRequest={state.seq} />
      )}
    </div>
  );
}
