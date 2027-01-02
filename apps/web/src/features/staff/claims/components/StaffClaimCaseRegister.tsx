import { ShieldCheck } from 'lucide-react';
import { StaffClaimSection } from './staff-claim-section';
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
import { Suspense } from 'react';
import { ClaimAuthoritiesPanel } from './ClaimAuthoritiesPanel';
import { ClaimCaseFieldsPanel } from './ClaimCaseFieldsPanel';
import { ClaimCorrespondenceForm } from './ClaimCorrespondenceForm';
import { ClaimCorrespondenceList, type AdminCorrespondenceQuery } from './ClaimCorrespondenceList';
import { RecipientProofSelection } from './ClaimRecipientProofPanel';
import { ClaimRegisterDocumentUpload } from './ClaimRegisterDocumentUpload';
import { RegisterReadError, type RegisterDocument } from './case-register-controls';
import {
  StaffClaimRegisterSections,
  type RegisterPresentation,
} from './StaffClaimRegisterSections';

type RegisterOptions = Readonly<{
  correspondencePage?: number;
  evidencePage?: number;
  adminQuery?: AdminCorrespondenceQuery;
  presentation?: RegisterPresentation;
}>;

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
      className="grid min-w-0 gap-2 rounded-lg border p-4 [overflow-wrap:anywhere]"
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
  canWrite,
  documents,
  correspondencePage,
  evidencePage,
  locale,
  adminQuery,
  presentation,
}: RegisterProps) {
  const [caseFields, authorities, correspondence, citationNames] = await readStaffCaseRegister(
    session,
    authority,
    claimId,
    correspondencePage
  );
  const inboundPilot = canWrite && authority ? await isInboundPilotCase(authority, claimId) : false;
  const documentOptions = documents ?? [];
  const citedDocuments = citationNames.ok ? citationNames.documents : [];

  const fields = caseFields.ok ? (
    <ClaimCaseFieldsPanel claimId={claimId} fields={caseFields.fields} canWrite={canWrite} />
  ) : (
    <RegisterReadError code={caseFields.code} />
  );
  const authorityControls = (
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
    </>
  );
  const details = (
    <RecipientProofSelection key={`${claimId}:${session?.user.id ?? ''}`}>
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
          proofDocuments={canWrite ? documentOptions : undefined}
          inboundPilot={inboundPilot}
        />
      ) : (
        <RegisterReadError code={correspondence.code} />
      )}
      {canWrite && correspondence.ok && (
        <ClaimCorrespondenceForm
          claimId={claimId}
          authorities={authorities.ok ? authorities.authorities : null}
          documents={documentOptions}
          entries={correspondence.entries}
          maxSharedDocuments={MAX_SHARED_DOCUMENTS}
          inboundPilot={inboundPilot}
        />
      )}
    </RecipientProofSelection>
  );
  if (!presentation)
    return (
      <>
        {fields}
        {authorityControls}
        {details}
      </>
    );
  const t = await getTranslations({ locale, namespace: 'staff-correspondence.authorities' });
  return (
    <StaffClaimRegisterSections
      presentation={presentation}
      fields={fields}
      authorities={
        <StaffClaimSection
          icon={ShieldCheck}
          label={t('title')}
          childErrorLabel={presentation.errorLabel}
        >
          {authorityControls}
        </StaffClaimSection>
      }
    >
      {details}
    </StaffClaimRegisterSections>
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
      <StaffClaimRegisterSections presentation={presentation} fields={loading} />
    ) : (
      loading
    );
  return (
    <div className="min-w-0 space-y-3" data-testid="staff-case-register">
      <Suspense fallback={fallback}>
        {props.restricted ? <BranchSummary {...props} /> : <StaffRegister {...props} />}
      </Suspense>
    </div>
  );
}
