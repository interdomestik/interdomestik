import { OfficeMemberHistory } from '@/components/crm/office-member-history';
import { BranchManagerStatusHistory } from '@/features/claims/communication/branch-manager-status-history';
import { ClaimMessageSummary } from '@/features/claims/communication/claim-message-summary';
import { StaffStatusHistory } from '@/features/staff/claims/components/StaffStatusHistory';
import { StaffClaimSection } from '@/features/staff/claims/components/staff-claim-section';
import { History } from 'lucide-react';
import type { ComponentProps } from 'react';
import type { StaffCaseTranslations } from './staff-case-summary';

export function StaffCaseHistory({
  claimId,
  authority,
  restricted,
  staffMember,
  statusHistory,
  statusLabel,
  locale,
  errorLabel,
  t,
}: Readonly<
  Pick<ComponentProps<typeof StaffStatusHistory>, 'statusHistory' | 'statusLabel' | 'locale'> & {
    claimId: string;
    authority: ComponentProps<typeof BranchManagerStatusHistory>['authority'];
    restricted: boolean;
    staffMember: ComponentProps<typeof OfficeMemberHistory>['member'] | null;
    errorLabel: string;
    t: StaffCaseTranslations;
  }
>) {
  return (
    <StaffClaimSection
      icon={History}
      label={t('details.workspace.history')}
      childErrorLabel={errorLabel}
    >
      {restricted ? (
        <>
          <ClaimMessageSummary claimId={claimId} authority={authority} />
          <BranchManagerStatusHistory claimId={claimId} authority={authority} />
        </>
      ) : (
        <StaffStatusHistory
          statusHistory={statusHistory}
          locale={locale}
          latestTitle={t('details.staff_note.section_title')}
          emptyLabel={t('details.staff_note.empty')}
          historyTitle={t('details.staff_note.history_title')}
          statusLabel={statusLabel}
        />
      )}
      {staffMember && <OfficeMemberHistory member={staffMember} />}
    </StaffClaimSection>
  );
}
