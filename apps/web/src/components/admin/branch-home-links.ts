import { toLinkPathSegment } from '@/lib/link-path-segment';

export const BRANCH_HOME_ORIGIN = 'fromBranch';
export const BRANCH_HOME_LANDINGS = new Set([
  '/admin/claims',
  '/admin/leads',
  '/admin/crm',
  '/admin/analytics',
  '/admin/sponsors',
]);

export function assignedBranchHome(branchId: string | null | undefined): string | undefined {
  const segment = toLinkPathSegment(branchId?.trim() ?? '');
  return segment === null ? undefined : `/admin/branches/${segment}`;
}

export function fromBranchHome(href: string): string {
  const separator = href.includes('?') ? '&' : '?';
  return `${href}${separator}${BRANCH_HOME_ORIGIN}=1`;
}
