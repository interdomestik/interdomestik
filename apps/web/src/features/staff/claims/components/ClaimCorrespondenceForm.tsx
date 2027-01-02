'use client';

import {
  recordInboundCorrespondence,
  recordOutboundCorrespondence,
} from '@/actions/staff-claims/correspondence';
import { recordOutboundCorrespondenceWithProof } from '@/actions/staff-claims/recipient-proof';
import { formatPilotDateTime } from '@/lib/utils/date';
import type { CaseAuthorityEntry } from '@interdomestik/domain-claims/claims/case-authorities';
import type { ClaimCorrespondenceEntry } from '@interdomestik/domain-claims/claims/correspondence-read';
import { Textarea } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import {
  RegisterFeedback,
  RegisterInput,
  RegisterSelect,
  RegisterSubmit,
  formText,
  formTimestamp,
  formValue,
  useRegisterCorrelation,
  useRegisterMutation,
  type RegisterDocument,
} from './case-register-controls';
import {
  ClaimCorrespondenceOutboundFields,
  type SelectedDocument,
} from './ClaimCorrespondenceOutboundFields';

import { validAuthorities } from './outbound-authority-options';
import { ClaimReceivedDocumentPicker } from './ClaimReceivedDocumentPicker';
import { ClaimRecipientProofFields } from './ClaimRecipientProofFields';
import { useRecipientProofSelection } from './ClaimRecipientProofPanel';
import { SECTION_AUTHORITIES } from './staff-claim-authorities-anchor';

const parties = ['insurer', 'bureau', 'other'] as const;
const channels = ['email', 'post', 'phone', 'portal', 'other'] as const;

export function ClaimCorrespondenceForm({
  claimId,
  authorities,
  documents,
  entries,
  maxSharedDocuments,
  inboundPilot = false,
}: Readonly<{
  claimId: string;
  authorities: readonly CaseAuthorityEntry[] | null;
  documents: readonly RegisterDocument[];
  entries: readonly ClaimCorrespondenceEntry[];
  maxSharedDocuments: number;
  inboundPilot?: boolean;
}>) {
  const t = useTranslations('staff-correspondence');
  const tPicture = useTranslations('agent-claims.claims.details.picture');
  const title = useId();
  const locale = useLocale();
  const basesHint = useId();
  const [direction, setDirection] = useState('inbound');
  const activeAuthorities = validAuthorities(authorities ?? [], Date.now());
  const missingBases = (['recovery_agreement', 'power_of_attorney'] as const).filter(
    kind => !activeAuthorities.some(entry => entry.kind === kind)
  );
  const showMissingBases = direction === 'outbound' && authorities !== null;
  const [selectedDocuments, setSelectedDocuments] = useState<SelectedDocument[]>([]);
  const [receivedDocuments, setReceivedDocuments] = useState<RegisterDocument[]>([]);
  const [includeProof, setIncludeProof] = useState(false);
  const proofSelection = useRecipientProofSelection();
  const mutation = useRegisterMutation();
  const correlation = useRegisterCorrelation();
  const outbound = entries.filter(entry => entry.direction === 'outbound');
  const unlistedDocuments = selectedDocuments.filter(
    selected => !documents.some(document => document.id === selected.id)
  );
  const hasUnresolvedSelection = unlistedDocuments.some(document => !document.confirmedUnlisted);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.retry) {
      correlation.requireReload();
      return;
    }
    if (correlation.reloadRequired || hasUnresolvedSelection) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const withProof = direction === 'outbound' && data.has('recipientProof');
    function prepareWrite() {
      const common = {
        claimId,
        partyKind: formText(data, 'partyKind'),
        partyOrganisation: formText(data, 'partyOrganisation'),
        partyReference: formText(data, 'partyReference') || null,
        partyContactName: formText(data, 'partyContactName') || null,
        channel: formText(data, 'channel'),
        occurredAt: formTimestamp(data, 'occurredAt'),
        body: formText(data, 'body'),
      };
      if (direction === 'inbound') {
        const receivedDocumentIds = receivedDocuments
          .map(document => document.id)
          .sort((left, right) => Number(left > right) - Number(left < right));
        const input = {
          ...common,
          inReplyToId: formText(data, 'inReplyToId') || null,
          ...(receivedDocumentIds.length ? { receivedDocumentIds } : {}),
        };
        const payload = { ...input, correlationId: correlation.forInput(input) };
        return () => recordInboundCorrespondence(payload);
      }
      const input = {
        ...common,
        recoveryAuthorityId: formText(data, 'recoveryAuthorityId'),
        representationAuthorityId: formText(data, 'representationAuthorityId'),
        sharingAuthorityId: formText(data, 'sharingAuthorityId') || undefined,
        sharingCoveredByConsentConfirmed: data.has('sharingCoveredByConsentConfirmed')
          ? true
          : undefined,
        // A stable order keeps the correlation id for an identical retry.
        sharedDocumentIds: selectedDocuments
          .map(document => document.id)
          .sort((left, right) => Number(left > right) - Number(left < right)),
      };
      if (withProof) {
        const proofInput = {
          ...input,
          recipientProof: {
            destination: formValue(data, 'destination'),
            addressSource: formValue(data, 'addressSource'),
            sourceReference: formValue(data, 'sourceReference'),
          },
        };
        const payload = { ...proofInput, correlationId: correlation.forInput(proofInput) };
        return () => recordOutboundCorrespondenceWithProof(payload);
      }
      const payload = { ...input, correlationId: correlation.forInput(input) };
      return () => recordOutboundCorrespondence(payload);
    }

    function onSaved(saved: { correspondenceId: string } | undefined) {
      if (withProof && saved) proofSelection?.open(saved.correspondenceId);
      correlation.clear();
      form.reset();
      setIncludeProof(false);
      setSelectedDocuments([]);
      setReceivedDocuments([]);
    }
    if (direction === 'outbound') mutation.runWithReplay(prepareWrite, onSaved, withProof);
    else mutation.run(() => prepareWrite()(), onSaved);
  }

  return (
    <section
      aria-labelledby={title}
      className="min-w-0 rounded-lg border bg-card p-4 [overflow-wrap:anywhere]"
    >
      <h2 id={title} className="mb-3 text-lg font-semibold">
        {t('entry.title')}
      </h2>
      <form onSubmit={submit} aria-labelledby={title} className="grid gap-3">
        <fieldset
          disabled={mutation.pending || Boolean(mutation.retry)}
          className="grid min-w-0 gap-3 sm:grid-cols-2"
        >
          <div className="col-span-full grid min-w-0 content-start gap-1">
            <RegisterSelect
              label={t('entry.directionLabel')}
              name="direction"
              aria-describedby={missingBases.length > 0 ? basesHint : undefined}
              value={direction}
              onChange={event => {
                setDirection(event.currentTarget.value);
                setSelectedDocuments([]);
              }}
            >
              <option value="inbound">{t('direction.inbound')}</option>
              <option value="outbound">{t('direction.outbound')}</option>
            </RegisterSelect>
            {missingBases.length > 0 && (
              <div id={basesHint} className="text-sm">
                {showMissingBases ? (
                  <>
                    <p>{tPicture('missing')}</p>
                    <ul className="ms-4 list-disc">
                      {missingBases.map(kind => (
                        <li key={kind}>{t(`authorities.kinds.${kind}`)}</li>
                      ))}
                    </ul>
                    <a
                      className="inline-flex min-h-11 items-center underline"
                      href={`#${SECTION_AUTHORITIES}`}
                      data-claim-row-jump
                    >
                      {t('authorities.title')}
                    </a>
                  </>
                ) : (
                  <p>{t('entry.basesRequired')}</p>
                )}
              </div>
            )}
          </div>
          <RegisterInput
            label={t('entry.occurredUtc')}
            name="occurredAt"
            type="datetime-local"
            step={includeProof ? 'any' : undefined}
            required
          />
          <RegisterSelect label={t('entry.partyKind')} name="partyKind">
            {parties.map(value => (
              <option key={value} value={value}>
                {t(`party.${value}`)}
              </option>
            ))}
          </RegisterSelect>
          <RegisterInput
            label={t('entry.organisation')}
            name="partyOrganisation"
            maxLength={200}
            required
          />
          <RegisterInput label={t('entry.reference')} name="partyReference" maxLength={200} />
          <RegisterInput label={t('entry.contact')} name="partyContactName" maxLength={200} />
          <RegisterSelect label={t('entry.channel')} name="channel">
            {channels.map(value => (
              <option key={value} value={value}>
                {t(`channel.${value}`)}
              </option>
            ))}
          </RegisterSelect>
          {direction === 'outbound' && (
            <ClaimRecipientProofFields included={includeProof} onChange={setIncludeProof} />
          )}
          {direction === 'inbound' && outbound.length > 0 && (
            <RegisterSelect label={t('entry.replyTo')} name="inReplyToId" defaultValue="">
              <option value="">{t('entry.noReply')}</option>
              {outbound.map(entry => (
                <option key={entry.id} value={entry.id}>
                  {t('entry.replyOption', {
                    organisation: entry.partyOrganisation,
                    date: formatPilotDateTime(entry.occurredAt, locale, ''),
                    summary: entry.body.slice(0, 80),
                  })}
                </option>
              ))}
            </RegisterSelect>
          )}
          <label className="grid min-w-0 gap-1 text-sm font-medium sm:col-span-2">
            {t('entry.body')}
            <Textarea name="body" rows={4} maxLength={4000} required />
          </label>
          {direction === 'inbound' && inboundPilot && (
            <ClaimReceivedDocumentPicker
              claimId={claimId}
              selection={receivedDocuments}
              onSelectionChange={setReceivedDocuments}
            />
          )}
          {direction === 'outbound' && (
            <ClaimCorrespondenceOutboundFields
              activeAuthorities={activeAuthorities}
              documents={documents}
              maxSharedDocuments={maxSharedDocuments}
              selectedDocuments={selectedDocuments}
              unlistedDocuments={unlistedDocuments}
              setSelectedDocuments={setSelectedDocuments}
            />
          )}
        </fieldset>
        {!mutation.retry && (
          <RegisterSubmit
            pending={mutation.pending}
            disabled={hasUnresolvedSelection || correlation.reloadRequired}
          >
            {t('entry.record')}
          </RegisterSubmit>
        )}
        <RegisterFeedback {...mutation} reloadRequired={correlation.reloadRequired} />
      </form>
    </section>
  );
}
