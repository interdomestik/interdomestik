/** Where a member may start: a case with access, a draft where drafts exist, else the membership. */
export function newCasePath(grantsAccess: boolean, canDraft: boolean) {
  if (grantsAccess) return 'claims/new';
  return canDraft ? 'claims/new?mode=drafts' : 'membership';
}
