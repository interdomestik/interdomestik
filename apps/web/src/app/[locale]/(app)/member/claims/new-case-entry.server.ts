import 'server-only';

import { isDraftDoorMember, keepsPreMembershipDraftEntry } from '@/lib/member-draft-door';
import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { getMemberPortalMembership } from '@interdomestik/domain-member';
import { ensureTenantId } from '@interdomestik/shared-auth';
import { headers } from 'next/headers';

export type MemberNewCaseEntry = Readonly<{
  href: '/member/claims/new' | '/member/claims/new?mode=drafts' | '/member/membership';
  kind: 'case' | 'draft' | 'membership';
}>;

const CASE_ENTRY: MemberNewCaseEntry = { href: '/member/claims/new', kind: 'case' };
const DRAFT_ENTRY: MemberNewCaseEntry = { href: '/member/claims/new?mode=drafts', kind: 'draft' };
const MEMBERSHIP_ENTRY: MemberNewCaseEntry = { href: '/member/membership', kind: 'membership' };

type EntrySession = Parameters<typeof ensureTenantId>[0] & {
  user: { id: string; role?: string | null };
};

/** The session side of the `/member/claims/new?mode=drafts` admission; unknown means no. */
async function isDraftDoorSession(session: EntrySession): Promise<boolean> {
  try {
    return isDraftDoorMember(await headers(), session.user.role, ensureTenantId(session));
  } catch {
    return false;
  }
}

/**
 * Where "new case" leads from the member claims list, the same as the portal action: members with
 * access open a case, draft-door members who never held membership open the draft-only intake, and
 * everyone else, lapsed members included, is sent to their membership instead of a dead end.
 */
export async function resolveMemberNewCaseEntry(): Promise<MemberNewCaseEntry> {
  const admission = await requireAdmittedMember();
  if (!admission.ok) return MEMBERSHIP_ENTRY;
  const { session, authority } = admission.authorized;
  const draftDoor = await isDraftDoorSession(session);
  let membership: Awaited<ReturnType<typeof getMemberPortalMembership>>;
  try {
    membership = await getMemberPortalMembership({ authority, memberId: session.user.id });
  } catch (error) {
    console.error('Member case-entry membership lookup failed', error);
    // The intake page re-checks access; a draft-door member keeps the door that admits them
    // with or without membership.
    return draftDoor ? DRAFT_ENTRY : CASE_ENTRY;
  }
  if (membership.grantsNewCaseAccess) return CASE_ENTRY;
  return draftDoor && keepsPreMembershipDraftEntry(membership) ? DRAFT_ENTRY : MEMBERSHIP_ENTRY;
}
