'use client';

import { MEMBER_IMPORT_FILE_KIND } from '@/actions/member-import/limits';
import { cn, Label } from '@interdomestik/ui';
import { FileUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ComponentPropsWithRef } from 'react';
import { ImportNotice } from './member-import-card';

/**
 * A file field in the language of the page. The browser's own control names its button in the
 * browser's language, so it lies unseen over the field: it still takes click, drop, focus and name.
 */
export function MemberImportFileField({
  id,
  label,
  help,
  fileName,
  error,
  chosenTestId,
  errorTestId,
  'aria-describedby': describedBy,
  ...input
}: Readonly<
  Omit<ComponentPropsWithRef<'input'>, 'type' | 'id' | 'className' | 'accept'> & {
    id: string;
    label: string;
    help: string;
    fileName: string | null;
    error?: string;
    chosenTestId?: string;
    errorTestId?: string;
  }
>) {
  const t = useTranslations('sponsors.memberImportTemplate.picker');
  const described = [describedBy, error && `${id}-error`, `${id}-help`].filter(Boolean).join(' ');
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div
        className={cn(
          'relative flex min-h-[3.125rem] min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius)] border border-input bg-card px-3.5 py-2.5 focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-ring',
          error && 'border-destructive',
          input.disabled && 'border-transparent bg-muted text-muted-foreground'
        )}
      >
        <div className="flex min-w-0 max-w-full flex-auto items-center gap-3">
          <FileUp aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
          {fileName ? (
            <span data-testid={chosenTestId} className="min-w-0 [overflow-wrap:anywhere]">
              {t('chosen', { name: fileName })}
            </span>
          ) : (
            <span aria-hidden="true" className="min-w-0 text-muted-foreground">
              {t('none')}
            </span>
          )}
        </div>
        <span
          aria-hidden="true"
          className={cn(
            'min-w-0 max-w-full font-semibold [overflow-wrap:anywhere]',
            !input.disabled && 'text-primary'
          )}
        >
          {t('choose')}
        </span>
        <input
          {...input}
          id={id}
          type="file"
          accept={`${MEMBER_IMPORT_FILE_KIND.extension},${MEMBER_IMPORT_FILE_KIND.mime}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          className="absolute inset-0 !h-full w-full min-w-0 cursor-pointer overflow-hidden opacity-0 disabled:cursor-not-allowed"
        />
      </div>
      {error && (
        <div id={`${id}-error`} data-testid={errorTestId}>
          <ImportNotice bad>
            <p className="font-semibold">{error}</p>
          </ImportNotice>
        </div>
      )}
      <p id={`${id}-help`} className="type-small">
        {help}
      </p>
    </div>
  );
}
