import type { MemberPortalMembership } from '@interdomestik/domain-member';

/** Where a member may start: a case with access, a draft where drafts exist, else the membership. */
export function newCasePath(grantsAccess: boolean, canDraft: boolean) {
  if (grantsAccess) return 'claims/new';
  return canDraft ? 'claims/new?mode=drafts' : 'membership';
}

/** The lifecycle whose wording applies; a period that is over reads like no membership. */
export function actionBucket({ bucket, coverageEnded }: MemberPortalMembership) {
  return coverageEnded ? 'none' : bucket;
}
