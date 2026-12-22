import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

/** Paging of one of the two lists. Absent while there is only one page. */
export function ReviewPages({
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
    <nav aria-label={label} className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant="outline"
        disabled={busy || page === 1}
        onClick={() => onPage(page - 1)}
      >
        {t('previous')}
      </Button>
      <span>{t('page', { page })}</span>
      <Button
        type="button"
        variant="outline"
        disabled={busy || !more}
        onClick={() => onPage(page + 1)}
      >
        {t('next')}
      </Button>
    </nav>
  );
}
