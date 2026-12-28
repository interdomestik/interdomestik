import { describe, expect, it } from 'vitest';

import type { ClaimOperationalRow } from '../types';
import { caseTurn, groupCases } from './case-turn';

const facts = (over: Partial<ClaimOperationalRow>) =>
  ({
    id: 'c',
    status: 'submitted',
    ownerName: 'Drita Demo',
    isUnassigned: false,
    isStuck: false,
    hasSlaBreach: false,
    ...over,
  }) as ClaimOperationalRow;

describe('caseTurn', () => {
  it.each([
    [{}, 'staff', 'turn', 'case_list.turn.staff'],
    [{ ownerName: null, isUnassigned: true }, 'unassigned', 'waiting', 'case_list.turn.unassigned'],
    // The list read has a name but no id, so the flag is set for an assigned case too.
    [{ isUnassigned: true }, 'staff', 'turn', 'case_list.turn.staff'],
    [
      { status: 'verification', ownerName: null, isUnassigned: true },
      'member',
      'waiting',
      'case_list.turn.member',
    ],
    [{ status: 'draft' }, 'member', 'waiting', 'case_list.turn.member'],
    [{ isStuck: true }, 'staff', 'attention', 'indicators.stuck'],
    [{ isStuck: true, hasSlaBreach: true }, 'staff', 'attention', 'case_list.turn.late'],
    [
      { ownerName: null, isUnassigned: true, hasSlaBreach: true },
      'unassigned',
      'attention',
      'case_list.turn.late',
    ],
    [{ status: 'resolved', isStuck: true }, 'closed', 'done', 'table.groups.resolved'],
    [{ status: 'rejected', hasSlaBreach: true }, 'closed', 'waiting', 'table.groups.rejected'],
    [
      { status: 'unheard_of' as never },
      'staff',
      'attention',
      'operational_card.directive.unknown_status',
    ],
  ] as const)('%j is %s, %s, %s', (over, group, tone, turnKey) => {
    expect(caseTurn(facts(over))).toEqual({ group, tone, turnKey });
  });
});

it('groups the cases of a page and keeps every case and the order inside a group', () => {
  const groups = groupCases([
    facts({ id: '1', status: 'resolved' }),
    facts({ id: '2' }),
    facts({ id: '3', status: 'draft' }),
    facts({ id: '4' }),
  ]);
  expect(groups.map(({ group, rows }) => [group, rows.map(({ claim }) => claim.id)])).toEqual([
    ['staff', ['2', '4']],
    ['member', ['3']],
    ['closed', ['1']],
  ]);
});
