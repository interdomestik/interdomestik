export type Branch = {
  id: string;
  name: string;
  code: string | null;
  isActive?: boolean;
};

export function formatBranchName(b: Pick<Branch, 'name' | 'code'>) {
  const codeSuffix = b.code ? ` (${b.code})` : '';
  return `${b.name}${codeSuffix}`;
}

/** Names the scope that Remove ends: a branch that is closed or not loaded is never "tenant-wide". */
export function roleBranchLabel(branches: Branch[], branchId: string | null, tenantWide: string) {
  if (!branchId) return tenantWide;
  const branch = branches.find(b => b.id === branchId);
  return branch ? formatBranchName(branch) : branchId;
}
