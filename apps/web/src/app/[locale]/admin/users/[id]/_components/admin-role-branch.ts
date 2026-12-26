export type Branch = {
  id: string;
  name: string;
  code: string | null;
  isActive?: boolean;
};

/** A branch is its code, or the end of its id when it has no code or is not loaded. */
const branchMarker = (id: string, code?: string | null) => `(${code || id.slice(-8)})`;

export function formatBranchName(b: Pick<Branch, 'id' | 'name' | 'code'>) {
  return `${b.name} ${branchMarker(b.id, b.code)}`;
}

/**
 * Names the scope that Remove ends. Every branch, loaded or not, ends in a marker in brackets and
 * the tenant-wide label has none, so no branch name or id can pass for it.
 */
export function roleBranchLabel(branches: Branch[], branchId: string | null, tenantWide: string) {
  if (!branchId) return tenantWide;
  const branch = branches.find(b => b.id === branchId);
  return branch ? formatBranchName(branch) : branchMarker(branchId);
}
