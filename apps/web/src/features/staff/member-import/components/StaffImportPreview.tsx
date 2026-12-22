'use client';

import { MemberImportCheckSummary } from '@/components/membership/member-import-check-summary';
import { formatPilotTime } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import {
  Button,
  Label,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import type { Eligible, FormatPreview } from '../staff-import-requests';
import { Outcome } from './StaffImportOutcome';
import { useStaffImportText } from './StaffMemberImportHistory';

const FILE_CODES: ReadonlySet<string> = new Set(['header', 'empty', 'limit', 'encoding']);

/** Cell-free diagnostics of the format check, by file and by physical line. */
export function FormatDiagnostics({
  preview: checked,
  focusRequest,
}: Readonly<{ preview: FormatPreview; focusRequest: number }>) {
  const t = useTranslations('sponsors.memberImportTemplate');
  if (checked.ok) return null;
  const issues = checked.lines.flatMap(({ line, issues: found }) =>
    found.map((issue, index) => ({
      line,
      wholeFile: FILE_CODES.has(issue.code),
      key: `${line}-${index}`,
      text:
        issue.code === 'field'
          ? [t(`fields.${issue.field}`), t('errors.field')].join(': ')
          : t(`errors.${issue.code}`),
    }))
  );
  const file = issues.filter(issue => issue.wholeFile);
  const lines = [...new Set(issues.filter(issue => !issue.wholeFile).map(issue => issue.line))];
  return (
    <MemberImportCheckSummary
      state="format-invalid"
      title={t('check.title')}
      summary={t('check.invalid', { count: checked.lines.length })}
      focusRequest={focusRequest}
      fileIssues={file.length ? { title: t('check.fileIssue'), issues: file } : undefined}
      rowIssues={
        lines.length
          ? {
              caption: t('check.caption'),
              lineHeading: t('check.line'),
              issueHeading: t('check.issue'),
              rows: lines.map(line => ({
                key: String(line),
                lineLabel: `${t('check.line')} ${line}`,
                issues: issues.filter(issue => issue.line === line && !issue.wholeFile),
              })),
            }
          : undefined
      }
    />
  );
}

/** The checked groups, the explicit self-verification and the one submit control. */
export function EligibleSummary({
  ready,
  focusRequest,
  canConfirm,
  onSubmit,
}: Readonly<{
  ready: Eligible;
  focusRequest: number;
  canConfirm: boolean;
  onSubmit: () => void;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const locale = useLocale();
  const [verified, setVerified] = useState(false);
  const verifyId = useId();
  const rows = ready.groups.reduce((sum, group) => sum + group.rowCount, 0);
  const number = (value: number) => formatNumber(value, locale) ?? String(value);
  return (
    <Outcome
      testId="staff-import-eligible"
      title={t('eligible.title')}
      text={t('eligible.summary', { rows: number(rows), groups: number(ready.groups.length) })}
      focusRequest={focusRequest}
    >
      <Table className="[overflow-wrap:anywhere]">
        <TableCaption className="caption-top pb-2 text-start">{t('eligible.caption')}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{t('eligible.position')}</TableHead>
            <TableHead>{t('eligible.group')}</TableHead>
            <TableHead>{t('eligible.rows')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ready.groups.map(group => (
            <TableRow key={group.position}>
              <TableCell>{number(group.position)}</TableCell>
              <TableHead scope="row" className="h-auto p-2 text-foreground">
                {text.target(group.label)}
              </TableHead>
              <TableCell>{number(group.rowCount)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-sm">
        {t('eligible.expires', { time: formatPilotTime(new Date(ready.expiresAt), '—') })}
      </p>
      <div className="flex items-start gap-2">
        <input
          id={verifyId}
          type="checkbox"
          checked={verified}
          onChange={event => setVerified(event.target.checked)}
          className="mt-1 size-4 focus-visible:outline-2 focus-visible:outline-ring"
        />
        <Label htmlFor={verifyId}>{t('verify')}</Label>
      </div>
      <Button
        type="button"
        data-testid="staff-import-submit"
        disabled={!verified || !canConfirm}
        onClick={onSubmit}
      >
        {t('submit')}
      </Button>
    </Outcome>
  );
}
