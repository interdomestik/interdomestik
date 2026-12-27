import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

/** Paging of one list. Absent while there is only one page. */
export function MemberImportPages({
  label,
  page,
  more,
  busy,
  onPage,
}: Readonly<{
  label: string;
  page: number;
  more: boolean;
  busy: boolean;
  onPage: (page: number) => void;
}>) {
  const t = useTranslations('sponsors.memberImportStaff.history');
  if (page === 1 && !more) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <span className="type-small">{t('page', { page })}</span>
      <span className="flex flex-wrap gap-2.5">
        <Button
          type="button"
          variant="outline"
          disabled={busy || page === 1}
          onClick={() => onPage(page - 1)}
        >
          {t('previous')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !more}
          onClick={() => onPage(page + 1)}
        >
          {t('next')}
        </Button>
      </span>
    </nav>
  );
}
