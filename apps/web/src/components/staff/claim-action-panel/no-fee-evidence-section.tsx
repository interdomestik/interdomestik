'use client';

import { type NoFeeEvidenceReadBack, saveNoFeeEvidence } from '@/actions/staff-claims.core';
import { Button } from '@interdomestik/ui';
import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { useClaimActionPanel } from './context';
import { formatUtcDateTime } from './format-helpers';
import {
  getNoFeeEvidenceErrorMessage,
  getNoFeeEvidenceReasonOptions,
} from './no-fee-evidence-helpers';

type NoFeeEvidenceReasonOption = ReturnType<typeof getNoFeeEvidenceReasonOptions>[number];

type NoFeeEvidenceSectionProps = Readonly<{
  /** Only the claim's assigned staff member records; the server enforces the same rule. */
  canRecord: boolean;
  /** Reason code and date already recorded, read for the assigned staff member only. */
  recordedEvidence: NoFeeEvidenceReadBack | null;
}>;

/** Records why a case closes as resolved without a success fee; shown beside the fee section. */
export function NoFeeEvidenceSection({ canRecord, recordedEvidence }: NoFeeEvidenceSectionProps) {
  const { claimId, isPending, startTransition, t } = useClaimActionPanel();
  const router = useRouter();
  const reasonOptions = getNoFeeEvidenceReasonOptions(t);
  const [reasonCode, setReasonCode] = useState<NoFeeEvidenceReasonOption['value'] | ''>('');
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState<NoFeeEvidenceReadBack | null>(recordedEvidence);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const savedReasonLabel = reasonOptions.find(option => option.value === saved?.reasonCode)?.label;

  useEffect(() => {
    setSaved(canRecord ? recordedEvidence : null);
  }, [canRecord, recordedEvidence]);

  const handleSave = () => {
    if (!canRecord || !reasonCode || !confirmed) return;

    startTransition(async () => {
      setErrorMessage(null);
      const result = await saveNoFeeEvidence({ claimId, reasonCode });

      if (result.success && result.data) {
        toast.success(t('staff_actions.success.title'), {
          description: t('staff_actions.success.no_fee_saved'),
        });
        setSaved(result.data);
        setConfirmed(false);
        router.refresh();
        return;
      }

      const message = getNoFeeEvidenceErrorMessage(result.success ? undefined : result.code, t);
      setErrorMessage(message);
      toast.error(t('staff_actions.error.title'), { description: message });
    });
  };

  return (
    <div className="space-y-4 border-t pt-6" data-testid="staff-no-fee-evidence-section">
      <div className="space-y-1">
        <h4 className="text-sm font-medium">{t('staff_actions.no_fee.title')}</h4>
        <p className="text-xs text-muted-foreground">{t('staff_actions.no_fee.description')}</p>
      </div>

      {canRecord && saved ? (
        <p className="text-sm text-muted-foreground" data-testid="staff-no-fee-evidence-result">
          {t('staff_actions.no_fee.saved_summary', {
            reason: savedReasonLabel ?? saved.reasonCode,
            documentedAt: formatUtcDateTime(saved.documentedAt, t),
          })}
        </p>
      ) : null}

      {canRecord ? (
        <>
          <div className="space-y-2">
            <label htmlFor="no-fee-evidence-reason" className="text-sm font-medium">
              {t('staff_actions.no_fee.reason_label')}
            </label>
            <select
              id="no-fee-evidence-reason"
              className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={reasonCode}
              onChange={event => {
                const next = reasonOptions.find(option => option.value === event.target.value);
                setReasonCode(next?.value ?? '');
              }}
              disabled={isPending}
            >
              <option value="">{t('staff_actions.no_fee.reason_placeholder')}</option>
              {reasonOptions.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <label className="flex min-h-11 min-w-11 cursor-pointer items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={confirmed}
              onChange={event => setConfirmed(event.target.checked)}
              disabled={isPending}
              data-testid="staff-no-fee-evidence-confirm"
            />
            <span>{t('staff_actions.no_fee.confirm_label')}</span>
          </label>

          <Button
            className="w-full"
            variant="outline"
            onClick={handleSave}
            disabled={isPending || !reasonCode || !confirmed}
            data-testid="staff-save-no-fee-evidence-button"
          >
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('staff_actions.no_fee.save')}
          </Button>

          <div aria-live="polite" className="text-sm">
            {errorMessage ? (
              <p
                className="text-destructive"
                role="alert"
                data-testid="staff-no-fee-evidence-error"
              >
                {errorMessage}
              </p>
            ) : null}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="staff-no-fee-evidence-locked">
          {t('staff_actions.no_fee.assignee_only')}
        </p>
      )}
    </div>
  );
}
