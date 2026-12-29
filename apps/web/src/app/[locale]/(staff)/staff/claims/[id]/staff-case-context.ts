import {
  buildStaffClaimContextGroups,
  buildStaffClaimSections,
  type StaffClaimContextInput,
} from '@/features/staff/claims/components/staff-claim-workspace-view';
import type { getTranslations } from 'next-intl/server';

export function staffCaseContext({
  tClaims,
  ...input
}: Omit<StaffClaimContextInput, 'labels'> & {
  tClaims: Awaited<ReturnType<typeof getTranslations<'agent-claims.claims'>>>;
}) {
  return buildStaffClaimContextGroups({
    ...input,
    labels: {
      agentTitle: tClaims('details.staff_agent.section_title'),
      agentUnassigned: tClaims('staff_queue.assignment_state.unassigned'),
      allowanceRemaining: tClaims('details.staff_matter_allowance.remaining_this_year'),
      allowanceTitle: tClaims('details.staff_matter_allowance.section_title'),
      allowanceTotal: tClaims('details.staff_matter_allowance.plan_allowance'),
      allowanceUsed: tClaims('details.staff_matter_allowance.used_this_year'),
      claimTitle: tClaims('details.staff_claim.section_title'),
      memberTitle: tClaims('details.staff_member.section_title'),
      membershipField: tClaims('details.staff_member.membership_number'),
      nameField: tClaims('details.name'),
      slaTitle: tClaims('details.sla_status_label'),
      statusField: tClaims('details.staff_claim.status'),
      submittedField: tClaims('details.staff_claim.submitted'),
      updatedField: tClaims('details.staff_claim.updated'),
    },
  });
}

export function staffCaseLinks({
  status,
  isStaff,
  isAssignedStaff,
  tClaims,
  tEvidence,
}: Readonly<{
  status: string;
  isStaff: boolean;
  isAssignedStaff: boolean;
  tClaims: Awaited<ReturnType<typeof getTranslations<'agent-claims.claims'>>>;
  tEvidence: Awaited<ReturnType<typeof getTranslations<'claims'>>>;
}>) {
  return {
    sections: buildStaffClaimSections(isStaff, {
      context: tClaims('details.workspace.context'),
      handling: tClaims('details.workspace.handling'),
      history: tClaims('details.workspace.history'),
      messages: status === 'draft' ? undefined : tClaims('details.messages'),
      basis: tClaims('details.workspace.basis'),
      procedure: tClaims('details.workspace.procedure'),
      requests: tClaims('details.workspace.requests'),
      documents: isAssignedStaff ? tEvidence('detail.evidence') : undefined,
    }),
    lateLabel: isStaff ? tClaims('staff_queue.picture.filter.late') : undefined,
  };
}
