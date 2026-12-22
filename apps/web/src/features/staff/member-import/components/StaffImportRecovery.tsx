'use client';

import { Button } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useId, useState, type Dispatch } from 'react';
import type { Event, Flow } from '../staff-import-state';
import { Facts, ImportStatusCard } from '@/components/membership/member-import-card';
import { FormatIssues } from './StaffImportDiagnostics';
import { useStaffImportText } from './use-staff-import-text';

type AttemptFlow = Extract<Flow, { at: 'attempt' }>;
type Props = Readonly<{ flow: AttemptFlow; dispatch: Dispatch<Event> }>;

/** An attempt that certainly recorded nothing and has no valid proof. */
export function ExpiredCard({ flow, dispatch }: Props) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const note = flow.note === 'unavailable' || flow.note === 'failed' ? flow.note : 'stale';
  const shown = text.note(note);
  return (
    <ImportStatusCard
      testId={`staff-import-result-${note}`}
      tone="warning"
      title={shown.title ?? ''}
      text={shown.text}
      actions={
        <>
          <Button
            type="button"
            data-testid="staff-import-renew"
            onClick={() => dispatch({ type: 'renew' })}
          >
            {t('renew')}
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="staff-import-choose-other"
            onClick={() => dispatch({ type: 'leave', confirmed: false })}
          >
            {t('chooseOther')}
          </Button>
        </>
      }
    >
      <Facts items={[{ label: t('fileName'), value: flow.attempt.file.name }]} />
    </ImportStatusCard>
  );
}

/** A submission nobody has confirmed. The outcome comes first; renewal only after one check. */
export function OpenCard({ flow, dispatch }: Props) {
  const t = useTranslations('sponsors.memberImportStaff');
  const text = useStaffImportText();
  const [leaving, setLeaving] = useState(false);
  const warningId = useId();
  const { attempt, note, preview } = flow;
  const code = attempt.asked ? 'stillUnknown' : 'unknown';
  return (
    <ImportStatusCard
      testId={`staff-import-result-${code}`}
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
            onClick={() => dispatch({ type: 'outcome' })}
          >
            {t('checkOutcome')}
          </Button>
          {attempt.asked && (
            <Button
              type="button"
              variant="outline"
              data-testid="staff-import-renew"
              onClick={() => dispatch({ type: 'renew' })}
            >
              {t('renew')}
            </Button>
          )}
          <Button
            type="button"
            variant="link"
            aria-expanded={leaving}
            data-testid="staff-import-choose-other"
            onClick={() => setLeaving(open => !open)}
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
                onClick={() => dispatch({ type: 'leave', confirmed: true })}
              >
                {t('abandon.leave')}
              </Button>
            </>
          )}
        </>
      }
    >
      <Facts items={[{ label: t('fileName'), value: attempt.file.name }]} />
      {preview && <FormatIssues preview={preview} />}
    </ImportStatusCard>
  );
}
