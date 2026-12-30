import { CASE_PHASES, casePhaseFromStatus } from '@/components/case-phase/case-phase';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';
import type { MemberCaseTurn } from './member-case-turn';

export function memberCaseHeroState(
  claim: Pick<MemberClaimDetailOpsClaim, 'caseCompanionNextStep' | 'status' | 'timeline'>,
  turn: MemberCaseTurn
) {
  if (claim.caseCompanionNextStep.renderMode === 'erased') return 'restricted';
  if (claim.status === 'resolved' || claim.status === 'rejected') return claim.status;
  if (turn.kind === 'unread') return 'unread';
  const current = casePhaseFromStatus(claim.status);
  const latest = claim.timeline.find(event => event.isPublic && event.statusFrom !== null);
  const from = latest && casePhaseFromStatus(latest.statusFrom);
  if (
    current &&
    from &&
    latest?.statusTo === claim.status &&
    (CASE_PHASES[from].step ?? 0) > (CASE_PHASES[current].step ?? 0)
  )
    return 'returned';
  if (turn.kind === 'member') return 'you';
  if (turn.kind === 'office') return 'office';
  if (current === 'court') return 'court';
  if (claim.caseCompanionNextStep.owner === 'insurer') return 'other';
  return current === 'draft' ? 'draft' : 'office';
}
