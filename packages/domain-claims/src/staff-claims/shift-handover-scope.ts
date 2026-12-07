import type { TenantAuthority } from '@interdomestik/database/tenant-authority';

import { readActiveBranchStaff } from './active-branch-staff';

export type BranchScope = Readonly<{ tenantId: string; branchId: string }>;
export type ShiftStaff = BranchScope &
  Readonly<{ userId: string; shiftId: string; active: boolean; role: string }>;

export function readShiftStaff(
  authority: TenantAuthority | null,
  active: boolean
): (BranchScope & { userId: string }) | null {
  return readActiveBranchStaff(authority, active);
}

export function sameBranch(left: BranchScope, right: BranchScope): boolean {
  return left.tenantId === right.tenantId && left.branchId === right.branchId;
}

export function isAssignedStaff(
  staff: ShiftStaff,
  scope: BranchScope,
  userId: string,
  shiftId: string
): boolean {
  return (
    staff.active === true &&
    staff.role === 'staff' &&
    sameBranch(staff, scope) &&
    staff.userId === userId &&
    staff.shiftId === shiftId
  );
}
