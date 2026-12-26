import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import type { StatusTone } from '@interdomestik/ui';

import type { SerializedCaseCompanionNextStep } from './CaseCompanionNextStepCard';

export type MemberCaseTurn =
  | { kind: 'member'; request: PublicInformationRequest }
  | { kind: 'office'; request: PublicInformationRequest }
  /** The requests could not be read: nobody may be named as the one who acts. */
  | { kind: 'unread' }
  /** No open request: the state of the case decides. */
  | { kind: 'lifecycle' };

const byDeadline = (a: PublicInformationRequest, b: PublicInformationRequest) =>
  a.dueAt.localeCompare(b.dueAt) || a.requestId.localeCompare(b.requestId);

/**
 * Whose turn it is by the office's requests, in the order of the member's home: the open request
 * without a document and with the earliest date comes first, then a document the office has.
 */
export function resolveMemberCaseTurn(
  requests: readonly PublicInformationRequest[] | null
): MemberCaseTurn {
  if (requests === null) return { kind: 'unread' };
  const open = requests.filter(request => request.status === 'open').sort(byDeadline);
  const waiting = open.find(request => request.progress === 'awaiting_evidence');
  if (waiting) return { kind: 'member', request: waiting };
  return open[0] ? { kind: 'office', request: open[0] } : { kind: 'lifecycle' };
}

type TurnLabel = 'you' | 'office' | 'other' | 'closed' | 'unknown';

/** The one pill in the head of a case: word and tone. */
export function memberCaseTurnStatus(
  turn: MemberCaseTurn,
  nextStep: Pick<SerializedCaseCompanionNextStep, 'owner' | 'awaitingDateReason' | 'nextStepDate'>
): Readonly<{ label: TurnLabel; tone: StatusTone }> {
  if (turn.kind === 'member') return { label: 'you', tone: 'turn' };
  if (turn.kind === 'office') return { label: 'office', tone: 'waiting' };
  if (turn.kind === 'unread') return { label: 'unknown', tone: 'attention' };
  // Only a finished case carries a date or the reason that its outcome is recorded.
  if (nextStep.nextStepDate !== null || nextStep.awaitingDateReason === 'outcome_recorded') {
    return { label: 'closed', tone: 'done' };
  }
  if (nextStep.owner === 'member') return { label: 'you', tone: 'turn' };
  return nextStep.owner === 'interdomestik'
    ? { label: 'office', tone: 'waiting' }
    : { label: 'other', tone: 'waiting' };
}
