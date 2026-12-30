'use client';

import type { readCorrespondenceRecipientProof } from '@/actions/staff-claims/recipient-proof';
import { formatPilotDateTime, formatPilotDateTimeWithUtc } from '@/lib/utils/date';
import { cn } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { RegisterInput, RegisterSelect } from './case-register-controls';

const sources = ['policy_or_contract', 'official_register', 'earlier_reply'] as const;

export function ClaimRecipientProofFields({
  included,
  onChange,
}: Readonly<{ included: boolean; onChange: (checked: boolean) => void }>) {
  const t = useTranslations('staff-correspondence');
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-3 rounded-md border p-3 sm:col-span-2 [&_input:not([type=checkbox])]:min-h-11 [&_select]:min-h-11">
      <label className="flex min-h-11 items-center gap-2 font-medium">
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
          <RegisterInput
            name="sourceReference"
            label={t('proof.sourceReference')}
            maxLength={1000}
            required
          />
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
  standalone,
}: Readonly<{ proof: RecipientProof; names: ReadonlyMap<string, string>; standalone?: boolean }>) {
  const t = useTranslations('staff-correspondence');
  const locale = useLocale();
  const deliveryRecorded = proof.observations.some(row => row.active && row.kind === 'delivered');
  return (
    <>
      {standalone && (
        <p className="text-sm">
          {t('direction.outbound')} ·{' '}
          <time dateTime={proof.occurredAt}>
            {formatPilotDateTimeWithUtc(proof.occurredAt, locale, '', 'exact')}
          </time>
        </p>
      )}
      <ol className="grid gap-2" data-testid="recipient-proof-state" data-state={proof.state}>
        {steps.map(step => {
          const reached =
            step === 'sent' || step === proof.state || (step === 'delivered' && deliveryRecorded);
          return (
            <li
              key={step}
              aria-current={step === proof.state ? 'step' : undefined}
              className={cn(
                'flex items-center gap-2 text-sm font-medium',
                !reached && 'text-card-foreground/75'
              )}
            >
              <span
                className={cn(
                  'grid size-6 shrink-0 place-items-center rounded-full',
                  reached
                    ? 'bg-[hsl(var(--success-soft))] text-[hsl(var(--success-soft-foreground))]'
                    : 'bg-muted'
                )}
                aria-hidden="true"
              >
                {reached ? '✓' : '·'}
              </span>
              {t(`proof.${step}`)}
            </li>
          );
        })}
      </ol>
      <dl className="grid gap-2 text-sm">
        <div>
          <dt className="sr-only">{t('proof.destination')}</dt>
          <dd>{proof.destination}</dd>
        </div>
        <div>
          <dt className="sr-only">{t('proof.addressSource')}</dt>
          <dd>
            {t(`proof.${proof.addressSource}`)} · {proof.sourceReference}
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
