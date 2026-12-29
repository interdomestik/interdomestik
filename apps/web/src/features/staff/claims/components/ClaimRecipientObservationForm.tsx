'use client';

import {
  correctCorrespondenceObservation,
  recordCorrespondenceObservation,
} from '@/actions/staff-claims/recipient-proof';
import { Button, Textarea } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  RegisterFeedback,
  RegisterInput,
  RegisterSelect,
  RegisterSubmit,
  formValue,
  formTimestamp,
  useRegisterCorrelation,
  useRegisterMutation,
  type RegisterDocument,
} from './case-register-controls';
import { ClaimReceivedDocumentPicker } from './ClaimReceivedDocumentPicker';

export function ClaimRecipientObservationForm({
  claimId,
  correspondenceId,
  correctsId,
  inboundPilot,
  onSaved,
  onCancel,
}: Readonly<{
  claimId: string;
  correspondenceId: string;
  correctsId?: string;
  inboundPilot: boolean;
  onSaved: () => void;
  onCancel: () => void;
}>) {
  const t = useTranslations('staff-correspondence.proof');
  const common = useTranslations('common');
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const mutation = useRegisterMutation();
  const correlation = useRegisterCorrelation();
  const [evidence, setEvidence] = useState('reference');
  const [files, setFiles] = useState<RegisterDocument[]>([]);
  const useDocument = inboundPilot && evidence === 'document';
  const file = files[0];

  useEffect(() => heading.current?.focus(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fields = { claimId, correspondenceId, eventAt: formTimestamp(data, 'eventAt') };
    if (correctsId) {
      mutation.run(
        () =>
          correlation.replay(
            {
              ...fields,
              correctsId,
              reason: formValue(data, 'reason'),
            },
            correctCorrespondenceObservation
          ),
        onSaved
      );
      return;
    }
    if (useDocument && !file) return;
    const proof =
      useDocument && file
        ? { kind: 'document', documentId: file.id }
        : { kind: 'reference', receiptReference: formValue(data, 'receiptReference') };
    mutation.run(
      () =>
        correlation.replay(
          {
            ...fields,
            kind: formValue(data, 'kind'),
            attestation: formValue(data, 'attestation'),
            evidence: proof,
          },
          recordCorrespondenceObservation
        ),
      onSaved
    );
  }

  return (
    <form
      aria-labelledby={id}
      onSubmit={submit}
      className="grid min-w-0 gap-3 rounded-md border p-3"
    >
      <h5 id={id} ref={heading} tabIndex={-1} className="font-semibold">
        {t(correctsId ? 'correct' : 'title')}
      </h5>
      <fieldset
        disabled={mutation.pending || correlation.reloadRequired}
        className="grid min-w-0 gap-3 sm:grid-cols-2 [&_input]:min-h-11 [&_select]:min-h-11"
      >
        {!correctsId && (
          <RegisterSelect name="kind" label={t('observationKind')}>
            <option value="delivered">{t('delivered')}</option>
            <option value="acknowledged">{t('acknowledged')}</option>
          </RegisterSelect>
        )}
        <RegisterInput
          type="datetime-local"
          step="any"
          name="eventAt"
          label={t('eventAt')}
          required
        />
        {correctsId ? (
          <label className="grid min-w-0 gap-1 text-sm font-medium sm:col-span-2">
            {t('reason')}
            <Textarea name="reason" maxLength={2000} rows={2} required />
          </label>
        ) : (
          <>
            {inboundPilot && (
              <RegisterSelect
                label={t('evidence')}
                value={evidence}
                onChange={event => setEvidence(event.currentTarget.value)}
              >
                <option value="reference">{t('receiptReference')}</option>
                <option value="document">{t('receivedFile')}</option>
              </RegisterSelect>
            )}
            {useDocument ? (
              <ClaimReceivedDocumentPicker
                claimId={claimId}
                selection={files}
                onSelectionChange={setFiles}
                single
              />
            ) : (
              <div className="min-w-0 sm:col-span-2">
                <RegisterInput
                  name="receiptReference"
                  label={t('receiptReference')}
                  maxLength={200}
                  required
                />
              </div>
            )}
            <label className="grid min-w-0 gap-1 text-sm font-medium sm:col-span-2">
              {t('attestation')}
              <Textarea name="attestation" maxLength={4000} rows={2} required />
            </label>
          </>
        )}
      </fieldset>
      <div className="flex flex-wrap gap-2 [&_button]:min-h-11">
        <RegisterSubmit
          pending={mutation.pending}
          disabled={correlation.reloadRequired || (!correctsId && useDocument && !file)}
        >
          {t('saveObservation')}
        </RegisterSubmit>
        <Button
          type="button"
          variant="outline"
          disabled={mutation.pending || correlation.hasUnconfirmed()}
          onClick={onCancel}
        >
          {common('cancel')}
        </Button>
      </div>
      <RegisterFeedback {...mutation} reloadRequired={correlation.reloadRequired} />
    </form>
  );
}
