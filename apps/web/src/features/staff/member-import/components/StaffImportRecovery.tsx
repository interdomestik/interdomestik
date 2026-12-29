'use client';

import { CANCEL_IMPORT_ASK, type ImportAct } from '@/components/membership/use-member-import-act';
import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import type { Event, Owed } from '../staff-import-state';
import { Facts, ImportStatusCard } from '@/components/membership/member-import-card';
import { FormatIssues } from './StaffImportDiagnostics';
import { useStaffImportText } from './use-staff-import-text';

type Props = Readonly<{ owed: Owed; dispatch: ImportAct<Event>; asking: boolean }>;

/** A submission nobody has confirmed. The outcome comes first; renewal only after one check. */
export function OpenCard({ owed, dispatch, asking }: Props) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const [leaving, setLeaving] = useState(false);
  const warningId = useId();
  const { shown, checked, note, why: preview } = owed;
  const code = checked ? 'stillUnknown' : 'unknown';
  return (
    <ImportStatusCard
      testId={`staff-import-result-${code}`}
      look="notice"
      tone="warning"
      title={t(`result.${code}.title`)}
      text={
        <>
          <p>{t(`result.${code}.text`)}</p>
          {note && note !== 'noFile' && <p>{text.note(note).text}</p>}
          {preview && <p>{t('note.renewalInvalid')}</p>}
        </>
      }
      actions={
        <>
          <Button
            type="button"
            data-testid="staff-import-check-outcome"
            disabled={asking}
            onClick={() => dispatch({ type: 'outcome' })}
          >
            {t('checkOutcome')}
          </Button>
          {checked && (
            <Button
              type="button"
              variant="outline"
              data-testid="staff-import-renew"
              disabled={asking}
              onClick={() => dispatch({ type: 'renew' })}
            >
              {t('renew')}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            aria-expanded={leaving}
            data-testid="staff-import-choose-other"
            onClick={() => {
              dispatch(CANCEL_IMPORT_ASK);
              setLeaving(open => !open);
            }}
          >
            {t('chooseOther')}
          </Button>
          {leaving && (
            <>
              <p id={warningId}>{t('abandon.text')}</p>
              <Button
                type="button"
                variant="outline"
                aria-describedby={warningId}
                data-testid="staff-import-leave"
                disabled={asking}
                onClick={({ currentTarget }) =>
                  dispatch(() =>
                    currentTarget.isConnected ? { type: 'leave', confirmed: true } : null
                  )
                }
              >
                {t('abandon.leave')}
              </Button>
            </>
          )}
        </>
      }
    >
      {shown && <Facts items={[{ label: t('fileName'), value: shown.fileName }]} />}
      {preview && <FormatIssues preview={preview} />}
    </ImportStatusCard>
  );
}
