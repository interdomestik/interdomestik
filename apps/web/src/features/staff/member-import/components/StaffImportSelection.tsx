'use client';

import { formatPilotDateTime } from '@/lib/utils/date';
import { Button, Input, Label } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import {
  useStaffImportText,
  type StaffImports,
  type StaffSubmission,
} from './StaffMemberImportHistory';

const SELECT =
  'w-full rounded-md border bg-background p-2 focus-visible:outline-2 focus-visible:outline-ring';

export function SelectionForm({
  entities,
  correctable,
  chosen,
  predecessor,
  locked,
  canCheck,
  busy,
  onEntity,
  onFile,
  onPredecessor,
  onCheck,
}: Readonly<{
  entities: StaffImports['entities'];
  correctable: readonly StaffSubmission[];
  chosen: string;
  predecessor: string;
  /** A dispatched attempt keeps its selection until its answer or a refusal arrives. */
  locked: boolean;
  /** False while a request runs, the scope is not current or a dispatch is unconfirmed. */
  canCheck: boolean;
  busy: boolean;
  onEntity: (value: string) => void;
  onFile: (file: File | null) => void;
  onPredecessor: (value: string) => void;
  onCheck: () => void;
}>) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const locale = useLocale();
  const entityId = useId();
  const fileId = useId();
  const helpId = useId();
  const correctionId = useId();
  return (
    <form
      className="space-y-4"
      aria-busy={busy}
      onSubmit={event => {
        event.preventDefault();
        onCheck();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={entityId}>{t('entity')}</Label>
        <select
          id={entityId}
          className={SELECT}
          value={chosen}
          required
          disabled={locked}
          onChange={event => onEntity(event.target.value)}
        >
          {entities.length > 1 && <option value="" />}
          {entities.map(item => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={fileId}>{t('file')}</Label>
        <Input
          id={fileId}
          type="file"
          accept=".csv,text/csv"
          aria-describedby={helpId}
          disabled={locked}
          onChange={event => onFile(event.target.files?.[0] ?? null)}
        />
        <p id={helpId} className="text-sm text-muted-foreground">
          {t('fileHelp')}
        </p>
      </div>
      {correctable.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor={correctionId}>{t('correction')}</Label>
          <select
            id={correctionId}
            className={SELECT}
            value={predecessor}
            disabled={locked}
            onChange={event => onPredecessor(event.target.value)}
          >
            <option value="">{t('noCorrection')}</option>
            {correctable.map(item => (
              <option key={item.listId} value={item.listId}>
                {t('correctionOption', {
                  target: text.target(item.label),
                  submitted: formatPilotDateTime(item.submittedAt, locale, '—'),
                })}
              </option>
            ))}
          </select>
        </div>
      )}
      <Button type="submit" data-testid="staff-import-check" disabled={!canCheck || !chosen}>
        {t('check')}
      </Button>
    </form>
  );
}
