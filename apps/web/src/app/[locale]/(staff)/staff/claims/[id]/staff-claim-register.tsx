import { parameterFreeFailure } from '@/actions/staff-claims/register-failure';
import { caseRegister } from '@/features/staff/claims/components/StaffClaimCaseRegister';
import {
  getAssignedStaffClaimDocuments,
  getRegisterPickerDocuments,
} from '@/features/staff/claims/server/get-assigned-claim-documents';
import { clampPage } from '@/lib/pagination';
import * as Sentry from '@sentry/nextjs';
import type { getTranslations } from 'next-intl/server';
import { StaffClaimDocumentsSection } from './staff-claim-documents-section';
import {
  readAssignedVehicleDocumentVersions,
  readAssignedVehicleTransitionEvidence,
} from './vehicle-evidence-read';
import { VehicleTransitionEvidence } from './vehicle-transition-evidence';
import type { StaffClaimSectionLink } from '@/features/staff/claims/components/StaffClaimWorkspaceHeader';

export type StaffClaimRegisterSearchParams = {
  correspondencePage?: string | string[];
  evidencePage?: string | string[];
};

// Mirrors the vehicle categories the transition guard requires evidence for (transition-evidence.ts).
const vehicleEvidenceCategories = new Set(['vehicle', 'vehicle_damage', 'car_damage']);

export function readStaffClaimRegisterPages(query?: StaffClaimRegisterSearchParams) {
  const correspondencePage = clampPage(
    Number(typeof query?.correspondencePage === 'string' ? query.correspondencePage : 1)
  );
  const evidencePage = clampPage(
    Number(typeof query?.evidencePage === 'string' ? query.evidencePage : 1)
  );
  return { correspondencePage, evidencePage };
}

export async function prepareStaffClaimRegister({
  session,
  authority,
  claim,
  claimId,
  locale,
  isAssignedStaff,
  pages: { correspondencePage, evidencePage },
}: {
  session: Parameters<typeof caseRegister>[0];
  authority: Parameters<typeof caseRegister>[1];
  claim: Parameters<typeof caseRegister>[2] & { category?: string | null };
  claimId: string;
  locale: string;
  isAssignedStaff: boolean;
  pages: ReturnType<typeof readStaffClaimRegisterPages>;
}) {
  // The document reader rechecks exact assignment inside its tenant transaction.
  const readDocuments = { claimId, session, authority };
  const [evidence, picker] = isAssignedStaff
    ? await Promise.allSettled([
        getAssignedStaffClaimDocuments({ ...readDocuments, page: evidencePage }),
        getRegisterPickerDocuments(readDocuments),
      ])
    : [null, null];
  if (evidence?.status === 'rejected') {
    Sentry.captureException(parameterFreeFailure(evidence.reason, 'claim evidence read'));
  }
  if (picker?.status === 'rejected') {
    Sentry.captureException(parameterFreeFailure(picker.reason, 'register picker read'));
  }
  const evidenceResult = evidence?.status === 'fulfilled' ? evidence.value : null;
  const pickerDocuments = picker?.status === 'fulfilled' ? picker.value : null;
  // Only the assigned staff member sees and writes vehicle witnesses; a failed read stays distinct.
  const vehicleEvidenceVisible =
    isAssignedStaff && vehicleEvidenceCategories.has(claim.category?.trim().toLowerCase() ?? '');
  const vehicleEvidence = vehicleEvidenceVisible
    ? await readAssignedVehicleTransitionEvidence({ authority, claimId }).catch(() => null)
    : null;
  // Each candidate document carries the version the staff member is shown; the command refuses the
  // attestation if the document no longer has it. A document without a version cannot be a witness.
  const documentVersions =
    vehicleEvidenceVisible && pickerDocuments
      ? await readAssignedVehicleDocumentVersions({
          authority,
          claimId,
          documentIds: pickerDocuments.map(document => document.id),
        }).catch(() => null)
      : null;
  const vehicleDocuments =
    pickerDocuments && documentVersions
      ? pickerDocuments.map(document => ({
          id: document.id,
          name: document.name,
          version: documentVersions[document.id] ?? null,
        }))
      : null;
  function evidenceHref(page: number) {
    const params = new URLSearchParams();
    if (correspondencePage > 1) params.set('correspondencePage', String(correspondencePage));
    if (page > 1) params.set('evidencePage', String(page));
    const search = params.size > 0 ? `?${params}` : '';
    return `/${locale}/staff/claims/${encodeURIComponent(claimId)}${search}`;
  }
  function readRegister(
    t: Awaited<ReturnType<typeof getTranslations<'agent-claims.claims'>>>,
    links: readonly StaffClaimSectionLink[],
    status: string
  ) {
    return caseRegister(session, authority, claim, pickerDocuments, locale, {
      correspondencePage,
      evidencePage: evidenceResult?.page ?? evidencePage,
      presentation: {
        basisLabel: t('details.workspace.basis'),
        procedureLabel: t('details.workspace.procedure'),
        statusLabel: t('details.staff_claim.status'),
        status,
        links,
      },
    });
  }

  function renderEvidence(
    tEvidence: Awaited<ReturnType<typeof getTranslations<'claims'>>>,
    tCommon: Awaited<ReturnType<typeof getTranslations<'common'>>>
  ) {
    return (
      <>
        <StaffClaimDocumentsSection
          documents={evidenceResult?.documents ?? null}
          emptyLabel={tEvidence('detail.documentsEmpty')}
          errorLabel={tCommon('errors.generic')}
          isAssignedStaff={isAssignedStaff}
          nextPage={
            evidenceResult?.hasNextPage
              ? { href: evidenceHref(evidenceResult.page + 1), label: tCommon('next') }
              : undefined
          }
          previousPage={
            evidenceResult && evidenceResult.page > 1
              ? { href: evidenceHref(evidenceResult.page - 1), label: tCommon('previous') }
              : undefined
          }
          retryHref={evidenceHref(evidencePage)}
          retryLabel={tCommon('tryAgain')}
          title={tEvidence('detail.evidence')}
          viewLabel={tEvidence('informationRequests.download')}
        />
        {vehicleEvidenceVisible ? (
          <VehicleTransitionEvidence
            claimId={claimId}
            documents={vehicleDocuments}
            evidence={vehicleEvidence}
          />
        ) : null}
      </>
    );
  }

  return { readRegister, renderEvidence };
}
