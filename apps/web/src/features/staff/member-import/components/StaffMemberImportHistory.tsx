'use client';

import type { listStaffImports } from '@/actions/member-import/staff';
import { formatNumber } from '@/lib/utils/number';
import { formatPilotDateTime, toPilotDateTimeAttribute } from '@/lib/utils/date';
import {
  Button,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';

type ListAnswer = Awaited<ReturnType<typeof listStaffImports>>;
export type StaffImports = NonNullable<Extract<ListAnswer, { success: true }>['data']>;
export type StaffSubmission = StaffImports['submissions'][number];
type Label = StaffSubmission['label'];

const STATUSES = ['pending', 'approved', 'rejected', 'revoked'] as const;

/** Localized names for the closed target and status vocabularies. */
export function useStaffImportText() {
  const t = useTranslations('sponsors.memberImportStaff');
  return {
    target: (label: Label) =>
      label.kind === 'company'
        ? t('target.company', { name: label.name })
        : t(`target.${label.kind}`),
    status: (value: string) => {
      const known = STATUSES.find(status => status === value);
      return known ? t(`status.${known}`) : value;
    },
  };
}

function Instant({ value }: Readonly<{ value: string }>) {
  const locale = useLocale();
  return (
    <time dateTime={toPilotDateTimeAttribute(value)}>
      {formatPilotDateTime(value, locale, '—')}
    </time>
  );
}

/** The actor's own submissions. The parent owns loading, so late pages never replace newer ones. */
export function StaffMemberImportHistory({
  data,
  page,
  busy,
  onPage,
}: Readonly<{
  data: StaffImports;
  page: number;
  busy: boolean;
  onPage: (page: number) => void;
}>): React.JSX.Element {
  const t = useTranslations('sponsors.memberImportStaff.history');
  const text = useStaffImportText();
  const locale = useLocale();
  return (
    <section aria-labelledby="staff-import-history" aria-busy={busy} className="min-w-0 space-y-3">
      <h2 id="staff-import-history" className="text-lg font-semibold">
        {t('title')}
      </h2>
      {data.submissions.length === 0 ? (
        <p data-testid="staff-import-history-empty" className="text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <Table className="[overflow-wrap:anywhere]">
          <TableCaption className="caption-top pb-2 text-start">{t('caption')}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{t('target')}</TableHead>
              <TableHead>{t('rows')}</TableHead>
              <TableHead>{t('submitted')}</TableHead>
              <TableHead>{t('verified')}</TableHead>
              <TableHead>{t('status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.submissions.map(item => (
              <TableRow key={item.listId} data-testid="staff-import-history-row">
                <TableHead scope="row" className="h-auto p-2 text-foreground">
                  {text.target(item.label)}
                </TableHead>
                <TableCell>{formatNumber(item.rowCount, locale)}</TableCell>
                <TableCell>
                  <Instant value={item.submittedAt} />
                </TableCell>
                <TableCell>
                  <Instant value={item.verifiedAt} />
                </TableCell>
                <TableCell>{text.status(item.current)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {(page > 1 || data.hasMore) && (
        <nav aria-label={t('title')} className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={busy || page === 1}
            onClick={() => onPage(page - 1)}
          >
            {t('previous')}
          </Button>
          <span className="text-sm">{t('page', { page })}</span>
          <Button
            type="button"
            variant="outline"
            disabled={busy || !data.hasMore}
            onClick={() => onPage(page + 1)}
          >
            {t('next')}
          </Button>
        </nav>
      )}
    </section>
  );
}
