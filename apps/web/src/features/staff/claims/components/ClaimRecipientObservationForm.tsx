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
  utcInputValue,
  useRegisterCorrelation,
  useRegisterMutation,
  type RegisterDocument,
  type RegisterFailure,
} from './case-register-controls';
import { ClaimReceivedDocumentPicker } from './ClaimReceivedDocumentPicker';

export function ClaimRecipientObservationForm({
  claimId,
  correspondenceId,
  correctsId,
  correctsEventAt = null,
  inboundPilot,
  onSaved,
  onCancel,
  onFailure,
  externalError,
}: Readonly<{
  claimId: string;
  correspondenceId: string;
  correctsId?: string;
  /** The stored instant: a browser offers whole minutes only, and an earlier time is refused. */
  correctsEventAt?: string | null;
  inboundPilot: boolean;
  onSaved: () => void;
  onCancel: () => void;
  onFailure: (failure: RegisterFailure) => void;
  externalError: boolean;
}>) {
  const t = useTranslations('staff-correspondence.proof');
  const common = useTranslations('common');
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const mutation = useRegisterMutation(onFailure);
  const correlation = useRegisterCorrelation();
  const [evidence, setEvidence] = useState('reference');
  const [files, setFiles] = useState<RegisterDocument[]>([]);
  const useDocument = inboundPilot && evidence === 'document';
  const file = files[0];

  useEffect(() => heading.current?.focus(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.retry) {
      correlation.requireReload();
      return;
    }
    if (correlation.reloadRequired || (!correctsId && useDocument && !file)) return;
    const data = new FormData(event.currentTarget);
    mutation.runWithReplay(() => {
      const fields = { claimId, correspondenceId, eventAt: formTimestamp(data, 'eventAt') };
      if (correctsId) {
        const input = { ...fields, correctsId, reason: formValue(data, 'reason') };
        const payload = { ...input, correlationId: correlation.forInput(input) };
        return () => correctCorrespondenceObservation(payload);
      }

      const proof =
        useDocument && file
          ? { kind: 'document', documentId: file.id }
          : { kind: 'reference', receiptReference: formValue(data, 'receiptReference') };
      const input = {
        ...fields,
        kind: formValue(data, 'kind'),
        attestation: formValue(data, 'attestation'),
        evidence: proof,
      };
      const payload = { ...input, correlationId: correlation.forInput(input) };
      return () => recordCorrespondenceObservation(payload);
    }, onSaved);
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
        disabled={mutation.pending || Boolean(mutation.retry)}
        className="grid min-w-0 grid-cols-1 gap-3 [&_input]:min-h-11 [&_select]:min-h-11"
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
          defaultValue={utcInputValue(correctsEventAt)}
          label={t('eventAt')}
          required
        />
        {correctsId ? (
          <label className="grid min-w-0 gap-1 text-sm font-medium">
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
              <RegisterInput
                name="receiptReference"
                label={t('receiptReference')}
                maxLength={200}
                required
              />
            )}
            <label className="grid min-w-0 gap-1 text-sm font-medium">
              {t('attestation')}
              <Textarea name="attestation" maxLength={4000} rows={2} required />
            </label>
          </>
        )}
      </fieldset>
      {!mutation.retry && (
        <div className="flex flex-wrap gap-2 [&_button]:min-h-11 [&_button[type=submit]]:h-auto [&_button[type=submit]]:w-full [&_button[type=submit]]:whitespace-normal">
          <RegisterSubmit pending={mutation.pending} disabled={!correctsId && useDocument && !file}>
            {t('saveObservation')}
          </RegisterSubmit>
          <Button type="button" variant="outline" disabled={mutation.pending} onClick={onCancel}>
            {common('cancel')}
          </Button>
        </div>
      )}
      <RegisterFeedback
        {...mutation}
        reloadRequired={correlation.reloadRequired}
        hideError={externalError && !correlation.reloadRequired}
      />
    </form>
  );
}
