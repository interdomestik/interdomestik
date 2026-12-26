import type { StatusTone } from '@interdomestik/ui';

import type { ClaimOperationalRow } from '../types';
import { isStaffOwnedStatus, isTerminalStatus, STATUS_TO_OWNER } from '../types';

export const CASE_GROUPS = ['staff', 'member', 'unassigned', 'closed'] as const;
export type CaseGroup = (typeof CASE_GROUPS)[number];

/** Message keys under `admin.claims_page`. */
type TurnKey =
  | `case_list.turn.${'staff' | 'member' | 'unassigned' | 'late'}`
  | `table.groups.${'resolved' | 'rejected'}`
  | 'indicators.stuck'
  | 'operational_card.directive.unknown_status';

export interface CaseTurn {
  group: CaseGroup;
  tone: StatusTone;
  turnKey: TurnKey;
}

type TurnFacts = Pick<
  ClaimOperationalRow,
  'status' | 'ownerName' | 'isUnassigned' | 'isStuck' | 'hasSlaBreach'
>;

/** The list read names the person but not their id, so `isUnassigned` alone also marks an assigned case. */
function groupOf({ status, ownerName, isUnassigned }: TurnFacts): CaseGroup {
  if (isTerminalStatus(status)) return 'closed';
  if (STATUS_TO_OWNER[status] === 'member') return 'member';
  return isUnassigned && !ownerName && isStaffOwnedStatus(status) ? 'unassigned' : 'staff';
}

/**
 * Who acts now, and the one mark a case carries in the list. A late case says so first, then one
 * that needs a look; its group still tells who acts. The reader looks on, so only the staff's turn
 * is blue.
 */
export function caseTurn(facts: TurnFacts): CaseTurn {
  const group = groupOf(facts);
  if (facts.status === 'resolved') {
    return { group, tone: 'done', turnKey: 'table.groups.resolved' };
  }
  if (group === 'closed') return { group, tone: 'waiting', turnKey: 'table.groups.rejected' };
  if (facts.hasSlaBreach) return { group, tone: 'attention', turnKey: 'case_list.turn.late' };
  if (facts.isStuck) return { group, tone: 'attention', turnKey: 'indicators.stuck' };
  if (!STATUS_TO_OWNER[facts.status]) {
    return { group, tone: 'attention', turnKey: 'operational_card.directive.unknown_status' };
  }
  return {
    group,
    tone: group === 'staff' ? 'turn' : 'waiting',
    turnKey: `case_list.turn.${group}`,
  };
}

/** The groups that have cases, in their fixed order; inside each the order of the read stays. */
export function groupCases(claims: readonly ClaimOperationalRow[]) {
  const rows = claims.map(claim => ({ claim, turn: caseTurn(claim) }));
  return CASE_GROUPS.map(group => ({
    group,
    rows: rows.filter(({ turn }) => turn.group === group),
  })).filter(({ rows: inGroup }) => inGroup.length > 0);
}
