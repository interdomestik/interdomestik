import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef } from 'react';
import type { ImportAct } from './use-member-import-act';

/** Paging of one list. Absent while there is only one page. */
export function MemberImportPages<Event>({
  label,
  page,
  more,
  busy,
  dispatch,
  toEvent,
}: Readonly<{
  label: string;
  page: number;
  more: boolean;
  busy: boolean;
  dispatch: ImportAct<Event>;
  toEvent: (page: number) => Event;
}>) {
  const t = useTranslations('sponsors.memberImportStaff.history');
  const shown = useRef({ page, more });
  useLayoutEffect(() => {
    shown.current = { page, more };
  }, [page, more]);
  const turn = (button: HTMLButtonElement, step: -1 | 1) =>
    dispatch(() => {
      const present = shown.current;
      if (!button.isConnected || present.page !== page) return null;
      if (step === 1 ? !present.more : present.page === 1) return null;
      return toEvent(present.page + step);
    });
  if (page === 1 && !more) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <span className="type-small">{t('page', { page })}</span>
      <span className="flex flex-wrap gap-2.5">
        <Button
          type="button"
          variant="outline"
          disabled={busy || page === 1}
          onClick={({ currentTarget }) => turn(currentTarget, -1)}
        >
          {t('previous')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !more}
          onClick={({ currentTarget }) => turn(currentTarget, 1)}
        >
          {t('next')}
        </Button>
      </span>
    </nav>
  );
}
