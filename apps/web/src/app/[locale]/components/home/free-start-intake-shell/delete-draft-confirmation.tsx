'use client';

import { formatPilotDate } from '@/lib/utils/date';

import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import { parseSecureSaveCopy, type SavedDraft } from './types';

type Props = Readonly<{
  draft: SavedDraft;
  onCancel: () => void;
  onConfirm: () => void;
}>;

export function DeleteDraftConfirmation({ draft, onCancel, onConfirm }: Props) {
  const t = useTranslations('freeStart');
  const locale = useLocale();
  const copy = parseSecureSaveCopy(t.raw('secureSave'));
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => previous?.focus();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      open
      tabIndex={-1}
      onKeyDown={event => event.key === 'Escape' && onCancel()}
      aria-labelledby="free-start-delete-heading"
      aria-describedby="free-start-delete-body"
      className="static m-0 max-w-none rounded-lg border-2 border-[hsl(var(--destructive))] bg-[hsl(var(--destructive-soft))] p-5 text-inherit outline-none focus-visible:ring-[3px] focus-visible:ring-[hsl(var(--destructive))]"
    >
      <h5
        id="free-start-delete-heading"
        className="text-lg font-bold text-[hsl(var(--destructive-soft-foreground))]"
      >
        {copy.delete.heading}
      </h5>
      <p id="free-start-delete-body" className="mt-2 text-sm leading-6 text-muted-foreground">
        {copy.delete.body.replace('{date}', formatPilotDate(draft.updatedAt, locale, ''))}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          data-testid="free-start-delete-confirm"
          onClick={onConfirm}
          className="min-h-11 rounded-lg bg-[hsl(var(--destructive))] px-5 text-base font-bold text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-[hsl(var(--destructive))] focus-visible:ring-offset-2"
        >
          {copy.delete.confirm}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-lg border border-[hsl(var(--border-strong))] px-5 text-base font-bold outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          {copy.delete.cancel}
        </button>
      </div>
    </dialog>
  );
}
