import { assignClaim } from '@/actions/staff-claims.core';
import { toast } from 'sonner';
import { getAssignmentSuccessDescription, type AssignmentOption } from './assignment-helpers';
import type { TranslateFn } from './format-helpers';

/** Navigation hints affect the successful command's destination; the action owns authorization. */
export async function saveStaffAssignment({
  assignmentOptions,
  assignmentExitHref,
  claimId,
  refresh,
  selectedAssigneeId,
  staffId,
  t,
}: Readonly<{
  assignmentOptions: ReadonlyArray<AssignmentOption>;
  assignmentExitHref?: string;
  claimId: string;
  refresh: () => void;
  selectedAssigneeId: string;
  staffId: string;
  t: TranslateFn;
}>) {
  const nextAssigneeId = selectedAssigneeId || null;
  const selectedAssignmentLabel =
    assignmentOptions.find(option => option.id === nextAssigneeId)?.label ?? nextAssigneeId;
  const successDescription = getAssignmentSuccessDescription({
    nextAssigneeId,
    selectedAssignmentLabel,
    staffId,
    t,
  });
  const result = await assignClaim(claimId, nextAssigneeId);
  if (!result.success) {
    toast.error(t('staff_actions.error.title'), { description: result.error });
    return result.error ?? t('staff_actions.error.title');
  }
  toast.success(t('staff_actions.success.title'), { description: successDescription });
  if (assignmentExitHref && nextAssigneeId !== null && nextAssigneeId !== staffId) {
    window.location.replace(assignmentExitHref);
    return;
  }
  refresh();
}
