import {
  readTenantAuthority,
  type TenantAuthority,
} from "@interdomestik/database/tenant-authority";

export type BranchScope = Readonly<{ tenantId: string; branchId: string }>;
export type ShiftStaff = BranchScope &
  Readonly<{ userId: string; shiftId: string; active: boolean; role: string }>;

export function readShiftStaff(
  authority: TenantAuthority | null,
  active: boolean,
): (BranchScope & { userId: string }) | null {
  if (active !== true || !authority) return null;
  try {
    const { purpose, tenantId, accessTenantId, principal } =
      readTenantAuthority(authority);
    if (
      purpose !== "session" ||
      tenantId !== accessTenantId ||
      principal?.role !== "staff" ||
      !principal.userId ||
      !principal.branchId?.trim()
    ) {
      return null;
    }
    return { tenantId, branchId: principal.branchId, userId: principal.userId };
  } catch {
    return null;
  }
}

export function sameBranch(left: BranchScope, right: BranchScope): boolean {
  return left.tenantId === right.tenantId && left.branchId === right.branchId;
}

export function isAssignedStaff(
  staff: ShiftStaff,
  scope: BranchScope,
  userId: string,
  shiftId: string,
): boolean {
  return (
    staff.active === true &&
    staff.role === "staff" &&
    sameBranch(staff, scope) &&
    staff.userId === userId &&
    staff.shiftId === shiftId
  );
}
