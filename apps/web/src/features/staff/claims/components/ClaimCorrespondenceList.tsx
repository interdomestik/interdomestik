'use client';

import { setCorrespondenceFollowUp } from '@/actions/staff-claims/correspondence';
import { formatPilotDateTime } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import type {
  ClaimCorrespondenceEntry,
  CorrespondenceReplyParent,
} from '@interdomestik/domain-claims/claims/correspondence-read';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, type FormEvent } from 'react';
import {
  RegisterFeedback,
  RegisterInput,
  RegisterSubmit,
  formTimestamp,
  useRegisterMutation,
  utcInputValue,
  type RegisterDocument,
} from './case-register-controls';
import { RegisterPages, type AdminCorrespondenceQuery } from './claim-correspondence-pages';
import { ClaimRecipientProofRow, useRecipientProofSelection } from './ClaimRecipientProofPanel';

export type { AdminCorrespondenceQuery } from './claim-correspondence-pages';

function FollowUpForm({
  claimId,
  entry,
}: Readonly<{ claimId: string; entry: ClaimCorrespondenceEntry }>) {
  const t = useTranslations('staff-correspondence.list');
  const mutation = useRegisterMutation();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    mutation.run(() =>
      setCorrespondenceFollowUp({
        claimId,
        correspondenceId: entry.id,
        expectedFollowUpAt: entry.followUpAt,
        followUpAt: formTimestamp(data, 'followUpAt'),
      })
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-2">
      <RegisterInput
        key={entry.followUpAt}
        label={t('followUpUtc')}
        name="followUpAt"
        type="datetime-local"
        step="any"
        defaultValue={utcInputValue(entry.followUpAt)}
        readOnly={mutation.pending}
      />
      <RegisterSubmit pending={mutation.pending}>{t('saveFollowUp')}</RegisterSubmit>
      <RegisterFeedback {...mutation} />
    </form>
  );
}

function CorrespondenceDetails({
  entry,
  documentNames,
  parent,
  parentOnPage,
}: Readonly<{
  entry: ClaimCorrespondenceEntry;
  documentNames: ReadonlyMap<string, string>;
  parent?: CorrespondenceReplyParent;
  parentOnPage: boolean;
}>) {
  const t = useTranslations('staff-correspondence');
  const locale = useLocale();
  const date = formatPilotDateTime(entry.occurredAt, locale, '');
  const parentLabel =
    parent &&
    t('list.inReplyTo', {
      organisation: parent.partyOrganisation,
      date: formatPilotDateTime(parent.occurredAt, locale, ''),
    });

  return (
    <>
      <h3 className="font-semibold">{entry.partyOrganisation}</h3>
      <p className="flex flex-wrap gap-x-2 text-sm">
        <span>{t(`direction.${entry.direction}`)}</span>
        <span>{t(`party.${entry.partyKind}`)}</span>
        <span>{t(`channel.${entry.channel}`)}</span>
        <time dateTime={entry.occurredAt}>{date}</time>
      </p>
      {entry.partyReference && <p>{t('list.reference', { reference: entry.partyReference })}</p>}
      {entry.partyContactName && <p>{t('list.contact', { contact: entry.partyContactName })}</p>}
      <p className="whitespace-pre-wrap">{entry.body}</p>
      {parent &&
        (parentOnPage ? (
          <a href={`#correspondence-${parent.id}`} className="w-fit py-1 underline">
            {parentLabel}
          </a>
        ) : (
          <p>{parentLabel}</p>
        ))}
      {entry.sharedDocumentIds.length > 0 && (
        <div>
          <p>
            {t('list.documentsSent', {
              total: formatNumber(entry.sharedDocumentIds.length, locale) ?? '',
            })}
          </p>
          <ul className="ms-5 list-disc">
            {entry.sharedDocumentIds.map(id => (
              <li key={id}>{documentNames.get(id) ?? t('citedDocument')}</li>
            ))}
          </ul>
        </div>
      )}
      {entry.receivedDocumentIds?.length > 0 && (
        <div>
          <p>{t('inbound.received')}</p>
          <ul className="ms-5 list-disc">
            {entry.receivedDocumentIds.map(id => {
              const name = documentNames.get(id);
              return (
                <li key={id}>
                  {name ? (
                    <a
                      className="underline"
                      href={`/api/documents/${encodeURIComponent(id)}/download`}
                    >
                      {name}
                    </a>
                  ) : (
                    t('inbound.unavailable')
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {entry.followUpAt && (
        <p>{t('list.followUp', { date: formatPilotDateTime(entry.followUpAt, locale, '') })}</p>
      )}
      {entry.answered && (
        <p className="font-medium" data-testid="staff-correspondence-answered">
          {t('list.answered')}
        </p>
      )}
      {entry.overdue && (
        <p className="font-medium text-amber-900" data-testid="staff-correspondence-overdue">
          {t('list.overdue')}
        </p>
      )}
    </>
  );
}

export function ClaimCorrespondenceList({
  canWrite,
  claimId,
  entries,
  documents,
  replyParents = [],
  page = 1,
  evidencePage = 1,
  perPage = entries.length,
  total = entries.length,
  adminQuery,
  inboundPilot = false,
  proofDocuments = [],
}: Readonly<{
  canWrite: boolean;
  claimId: string;
  entries: readonly ClaimCorrespondenceEntry[];
  documents: readonly RegisterDocument[];
  replyParents?: readonly CorrespondenceReplyParent[];
  page?: number;
  evidencePage?: number;
  perPage?: number;
  total?: number;
  adminQuery?: AdminCorrespondenceQuery;
  inboundPilot?: boolean;
  proofDocuments?: readonly RegisterDocument[];
}>) {
  const t = useTranslations('staff-correspondence.list');
  const title = useId();
  const proof = useRecipientProofSelection();
  const names = new Map(documents.map(document => [document.id, document.name]));
  const proofNames = new Map([
    ...names,
    ...proofDocuments.map(({ id, name }) => [id, name] as const),
  ]);
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const rowIds = Array.from(byId.keys());
  // Keep the same list item when the selected entry arrives or leaves the current page.
  if (canWrite && proof?.id && !byId.has(proof.id)) rowIds.unshift(proof.id);
  const parentsById = new Map(replyParents.map(parent => [parent.id, parent]));
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The page a paging link was activated from; consumed once the next page renders.
  const activatedFrom = useRef<number | null>(null);
  // History navigation (Back/Forward) is never a paging activation: drop any pending one.
  useEffect(() => {
    const expire = () => {
      activatedFrom.current = null;
    };
    globalThis.addEventListener('popstate', expire);
    return () => globalThis.removeEventListener('popstate', expire);
  }, []);
  useEffect(() => {
    const from = activatedFrom.current;
    if (from === null || from === page) return;
    activatedFrom.current = null;
    // The activated link is gone (first or last page, or a one-page register without a pager):
    // move focus to a surviving paging link, else this register's heading, never the body.
    const active = document.activeElement;
    if (active && active !== document.body && document.contains(active)) return;
    const link = section.current?.querySelector<HTMLElement>('nav a[href]');
    (link ?? heading.current)?.focus();
  }, [page]);

  return (
    <section
      ref={section}
      aria-labelledby={title}
      className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border bg-card p-4 [overflow-wrap:anywhere]"
      data-testid="staff-correspondence-list"
    >
      <h2 ref={heading} id={title} tabIndex={-1} className="text-lg font-semibold">
        {t('title')}
      </h2>
      {rowIds.length > 0 && (
        <ul className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
          {rowIds.map(id => {
            const entry = byId.get(id);
            const parentId = entry?.inReplyToId ?? '';
            const showProof = canWrite && (!entry || entry.direction === 'outbound');
            return (
              <li
                key={id}
                id={entry ? `correspondence-${id}` : undefined}
                className={
                  entry
                    ? 'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 rounded-md border p-3'
                    : 'min-w-0'
                }
                data-testid={entry ? 'staff-correspondence-entry' : undefined}
              >
                {entry && (
                  <CorrespondenceDetails
                    entry={entry}
                    documentNames={names}
                    parent={byId.get(parentId) ?? parentsById.get(parentId)}
                    parentOnPage={byId.has(parentId)}
                  />
                )}
                {showProof && (
                  <ClaimRecipientProofRow
                    claimId={claimId}
                    correspondenceId={id}
                    documentNames={proofNames}
                    inboundPilot={inboundPilot}
                    standalone={!entry}
                  />
                )}
                {showProof && entry && <FollowUpForm claimId={claimId} entry={entry} />}
              </li>
            );
          })}
        </ul>
      )}
      {entries.length === 0 && <p>{t('empty')}</p>}
      {(total > perPage || (total > 0 && page > 1)) && (
        <RegisterPages
          claimId={claimId}
          page={page}
          pages={Math.max(1, Math.ceil(total / perPage))}
          evidencePage={evidencePage}
          adminQuery={adminQuery}
          onActivate={() => {
            activatedFrom.current = page;
          }}
        />
      )}
    </section>
  );
}
