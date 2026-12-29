'use client';

import type { readCorrespondenceRecipientProof } from '@/actions/staff-claims/recipient-proof';
import { formatPilotDateTime } from '@/lib/utils/date';
import { useLocale, useTranslations } from 'next-intl';
import { RegisterInput, RegisterSelect } from './case-register-controls';

const sources = ['policy_or_contract', 'official_register', 'earlier_reply'] as const;

export function ClaimRecipientProofFields({
  included,
  onChange,
}: Readonly<{ included: boolean; onChange: (checked: boolean) => void }>) {
  const t = useTranslations('staff-correspondence');
  return (
    <fieldset className="grid min-w-0 gap-3 rounded-md border p-3 sm:col-span-2 sm:grid-cols-2 [&_input:not([type=checkbox])]:min-h-11 [&_select]:min-h-11">
      <label className="flex min-h-11 items-center gap-2 font-medium sm:col-span-2">
        <input
          type="checkbox"
          name="recipientProof"
          checked={included}
          className="size-5 shrink-0"
          onChange={event => onChange(event.currentTarget.checked)}
        />
        {t('proof.include')}
      </label>
      {included && (
        <>
          <RegisterInput
            name="destination"
            label={t('proof.destination')}
            maxLength={500}
            required
          />
          <RegisterSelect
            name="addressSource"
            label={t('proof.addressSource')}
            defaultValue=""
            required
          >
            <option value="" disabled>
              {t('choose')}
            </option>
            {sources.map(source => (
              <option key={source} value={source}>
                {t(`proof.${source}`)}
              </option>
            ))}
          </RegisterSelect>
          <div className="min-w-0 sm:col-span-2">
            <RegisterInput
              name="sourceReference"
              label={t('proof.sourceReference')}
              maxLength={1000}
              required
            />
          </div>
        </>
      )}
    </fieldset>
  );
}

export type RecipientProofReadResult = Awaited<ReturnType<typeof readCorrespondenceRecipientProof>>;
export type RecipientProof = Exclude<
  NonNullable<Extract<RecipientProofReadResult, { success: true }>['data']>,
  { state: 'unknown' }
>;
const steps = ['sent', 'delivered', 'acknowledged'] as const;

export function ClaimRecipientDispatchDetails({
  proof,
  names,
}: Readonly<{ proof: RecipientProof; names: ReadonlyMap<string, string> }>) {
  const t = useTranslations('staff-correspondence');
  const locale = useLocale();
  const deliveryRecorded = proof.observations.some(row => row.active && row.kind === 'delivered');
  return (
    <>
      <ol className="grid gap-2" data-testid="recipient-proof-state" data-state={proof.state}>
        {steps.map(step => (
          <li
            key={step}
            aria-current={step === proof.state ? 'step' : undefined}
            className="flex items-center gap-2 text-sm font-medium"
          >
            <span
              className="grid size-6 shrink-0 place-items-center rounded-full bg-muted"
              aria-hidden="true"
            >
              {step === 'sent' || step === proof.state || (step === 'delivered' && deliveryRecorded)
                ? '✓'
                : '·'}
            </span>
            {t(`proof.${step}`)}
          </li>
        ))}
      </ol>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium">{t('proof.destination')}</dt>
          <dd>{proof.destination}</dd>
        </div>
        <div>
          <dt className="font-medium">{t('proof.addressSource')}</dt>
          <dd>
            {t(`proof.${proof.addressSource}`)} · {proof.sourceReference}
          </dd>
        </div>
        <div>
          <dt className="font-medium">{t('direction.outbound')}</dt>
          <dd>
            <time dateTime={proof.occurredAt}>
              {formatPilotDateTime(proof.occurredAt, locale, '')}
            </time>
          </dd>
        </div>
      </dl>
      {proof.manifest.length > 0 && (
        <ul className="grid gap-2 text-sm">
          {proof.manifest.map(file => (
            <li key={file.documentId}>
              <p className="font-medium">{names.get(file.documentId) ?? t('citedDocument')}</p>
              <time dateTime={file.uploadedAt}>
                {t('proof.uploadedAt', { date: formatPilotDateTime(file.uploadedAt, locale, '') })}
              </time>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
