import { InboundEvidenceUploadForm } from '@/features/claims/components/InboundEvidenceUploadForm';
import { isInboundPilotCase } from '@interdomestik/domain-claims/claims/inbound-upload';
import {
  readBranchCorrespondenceSummary,
  readStaffCaseRegister,
} from '@/actions/staff-claims/case-register-read';
import { deniesClaimMessageContent } from '@/lib/branch-manager-message-boundary';
import { formatPilotDateTime } from '@/lib/utils/date';
import { formatNumber } from '@/lib/utils/number';
import { MAX_SHARED_DOCUMENTS } from '@interdomestik/domain-claims/claims/outward-action-requirements';
import { getTranslations } from 'next-intl/server';
import { Suspense, type ReactNode } from 'react';
import { ClaimAuthoritiesPanel } from './ClaimAuthoritiesPanel';
import { ClaimCaseFieldsPanel } from './ClaimCaseFieldsPanel';
import { ClaimCorrespondenceForm } from './ClaimCorrespondenceForm';
import { ClaimCorrespondenceList, type AdminCorrespondenceQuery } from './ClaimCorrespondenceList';
import { ClaimRegisterDocumentUpload } from './ClaimRegisterDocumentUpload';
import { RegisterReadError, type RegisterDocument } from './case-register-controls';
import type { StaffClaimSectionLink } from './StaffClaimWorkspaceHeader';
import {
  SECTION_CASE_BASIS,
  SECTION_DOCUMENTS,
  SECTION_HANDLING,
  SECTION_PROCEDURE,
  SECTION_REQUESTS,
} from './staff-claim-workspace-view';

type RegisterPresentation = Readonly<{
  basisLabel: string;
  procedureLabel: string;
  statusLabel: string;
  status: string;
  links: readonly StaffClaimSectionLink[];
}>;

type RegisterOptions = Readonly<{
  correspondencePage?: number;
  evidencePage?: number;
  adminQuery?: AdminCorrespondenceQuery;
  presentation?: RegisterPresentation;
}>;

function RegisterPanels({
  presentation: { basisLabel, procedureLabel, statusLabel, status, links },
  fields,
  details,
}: Readonly<{ presentation: RegisterPresentation; fields: ReactNode; details?: ReactNode }>) {
  const evidence = links.find(link => link.id === SECTION_DOCUMENTS);
  const actions = links.filter(
    link => link.id === SECTION_HANDLING || link.id === SECTION_REQUESTS
  );
  return (
    <>
      <section id={SECTION_CASE_BASIS} aria-labelledby={`${SECTION_CASE_BASIS}-title`}>
        <h2 id={`${SECTION_CASE_BASIS}-title`}>{basisLabel}</h2>
        {fields}
        {evidence && <a href={`#${evidence.id}`}>{evidence.label}</a>}
      </section>
      <section id={SECTION_PROCEDURE} aria-labelledby={`${SECTION_PROCEDURE}-title`}>
        <h2 id={`${SECTION_PROCEDURE}-title`}>{procedureLabel}</h2>
        <dl>
          <div>
            <dt>{statusLabel}</dt>
            <dd>{status}</dd>
          </div>
        </dl>
        <ul>
          {actions.map(action => (
            <li key={action.id}>
              <a href={`#${action.id}`}>{action.label}</a>
            </li>
          ))}
        </ul>
        {details}
      </section>
    </>
  );
}

type RegisterProps = Readonly<{
  claimId: string;
  locale: string;
  session: Parameters<typeof readStaffCaseRegister>[0];
  authority: Parameters<typeof readStaffCaseRegister>[1];
  canWrite: boolean;
  restricted: boolean;
  documents: readonly RegisterDocument[] | null;
  correspondencePage: number;
  evidencePage: number;
  adminQuery?: AdminCorrespondenceQuery;
  presentation?: RegisterPresentation;
}>;

async function BranchSummary({ claimId, locale, session, authority }: RegisterProps) {
  const [result, t] = await Promise.all([
    readBranchCorrespondenceSummary(session, authority, claimId),
    getTranslations({ locale, namespace: 'staff-correspondence.summary' }),
  ]);

  return (
    <section
      aria-labelledby="staff-correspondence-summary"
      className="grid gap-2 rounded-lg border p-4"
    >
      <h2 id="staff-correspondence-summary" className="text-lg font-semibold">
        {t('title')}
      </h2>
      {result.ok ? (
        <>
          <p>{t('total', { total: formatNumber(result.summary.total, locale) ?? '' })}</p>
          {result.summary.total > result.summary.dates.length && (
            <p className="text-sm text-muted-foreground">
              {t('latest', {
                shown: formatNumber(result.summary.dates.length, locale) ?? '',
                total: formatNumber(result.summary.total, locale) ?? '',
              })}
            </p>
          )}
          <ul className="ms-5 list-disc">
            {result.summary.dates.map((date, index) => (
              <li key={`${date}-${index}`}>
                <time dateTime={date}>{formatPilotDateTime(date, locale, '')}</time>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <RegisterReadError code={result.code} />
      )}
    </section>
  );
}

async function StaffRegister({
  session,
  authority,
  claimId,
  locale,
  canWrite,
  documents,
  correspondencePage,
  evidencePage,
  adminQuery,
  presentation,
}: RegisterProps) {
  const [[caseFields, authorities, correspondence, citationNames], tList] = await Promise.all([
    readStaffCaseRegister(session, authority, claimId, correspondencePage),
    getTranslations({ locale, namespace: 'staff-correspondence.list' }),
  ]);
  const inboundPilot = canWrite && authority ? await isInboundPilotCase(authority, claimId) : false;
  const documentOptions = documents ?? [];
  const citedDocuments = citationNames.ok ? citationNames.documents : [];

  const fields = caseFields.ok ? (
    <ClaimCaseFieldsPanel claimId={claimId} fields={caseFields.fields} canWrite={canWrite} />
  ) : (
    <RegisterReadError code={caseFields.code} />
  );
  const details = (
    <>
      {!citationNames.ok && <RegisterReadError code={citationNames.code} />}
      {canWrite && documents === null && <RegisterReadError code="INTERNAL_SERVER_ERROR" />}
      {canWrite &&
        authorities.ok &&
        (inboundPilot ? (
          <InboundEvidenceUploadForm claimId={claimId} mode="staff" />
        ) : (
          <ClaimRegisterDocumentUpload claimId={claimId} />
        ))}
      {authorities.ok ? (
        <ClaimAuthoritiesPanel
          claimId={claimId}
          authorities={authorities.authorities}
          canWrite={canWrite}
          documents={documents}
          citedDocuments={citedDocuments}
        />
      ) : (
        <RegisterReadError code={authorities.code} />
      )}
      {correspondence.ok ? (
        <ClaimCorrespondenceList
          claimId={claimId}
          entries={correspondence.entries}
          replyParents={correspondence.replyParents}
          page={correspondence.page}
          evidencePage={evidencePage}
          adminQuery={adminQuery}
          perPage={correspondence.perPage}
          total={correspondence.total}
          canWrite={canWrite}
          documents={citedDocuments}
        />
      ) : (
        <RegisterReadError code={correspondence.code} />
      )}
      {canWrite && correspondence.ok && (
        <ClaimCorrespondenceForm
          claimId={claimId}
          authorities={authorities.ok ? authorities.authorities : []}
          documents={documentOptions}
          entries={correspondence.entries}
          maxSharedDocuments={MAX_SHARED_DOCUMENTS}
          inboundPilot={inboundPilot}
        />
      )}
    </>
  );
  // A queue follow-up signal lands on the top of this register; when the correspondence list
  // rendered, offer a direct jump to it past the case fields and authorizations.
  const listLink = correspondence.ok ? (
    <p>
      <a
        href="#staff-correspondence-register"
        className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        data-testid="staff-correspondence-register-link"
      >
        {tList('title')}
      </a>
    </p>
  ) : null;
  return presentation ? (
    <>
      {listLink}
      <RegisterPanels presentation={presentation} fields={fields} details={details} />
    </>
  ) : (
    <>
      {fields}
      {details}
    </>
  );
}

export async function caseRegister(
  session: NonNullable<RegisterProps['session']>,
  authority: NonNullable<RegisterProps['authority']>,
  claim: { id: string; staffId: string | null },
  documents: RegisterProps['documents'],
  locale: string,
  { correspondencePage = 1, evidencePage = 1, adminQuery, presentation }: RegisterOptions = {}
) {
  const t = await getTranslations({ locale, namespace: 'staff-correspondence.feedback' });
  const props: RegisterProps = {
    claimId: claim.id,
    session,
    authority,
    locale,
    canWrite: session.user.role === 'staff' && claim.staffId === session.user.id,
    restricted: deniesClaimMessageContent(session.user.role),
    documents: documents?.map(({ id, name }) => ({ id, name })) ?? null,
    correspondencePage,
    evidencePage,
    adminQuery,
    presentation,
  };
  const loading = <p aria-live="polite">{t('loading')}</p>;
  const fallback =
    presentation && !props.restricted ? (
      <RegisterPanels presentation={presentation} fields={loading} />
    ) : (
      loading
    );
  return (
    // Stable landing target for the queue's register follow-up signal: the shared parent of the
    // case follow-up field and the correspondence list, present in every state including loading.
    <div
      id="staff-case-register"
      className="min-w-0 scroll-mt-80 space-y-4 md:scroll-mt-20"
      data-testid="staff-case-register"
    >
      <Suspense fallback={fallback}>
        {props.restricted ? <BranchSummary {...props} /> : <StaffRegister {...props} />}
      </Suspense>
    </div>
  );
}
