import { describe, expect, it, vi } from 'vitest';
import { prepareGroups } from './evidence.server';
import { fixtureSheet } from './fixture.server';
import {
  at,
  BROKER,
  brokerScope,
  code,
  companyScope,
  DIRECT,
  entity,
  fixture,
  installPortalEnvironment,
  peer,
  population,
  request,
  scope,
} from './portal-unit.test-support';
import {
  issueFreshness,
  issueIntent,
  PROOF_LIFETIME_MS,
  readIntent,
  requireFreshness,
  shownGroups,
} from './proof.server';
import type { PortalCheck, Population } from './protocol.server';

installPortalEnvironment();

describe('intent and freshness tokens', () => {
  const groups = [{ digest: 'digest', previous: null, assignmentId: 'assignment-0', capacity: 2 }];

  it('binds key, file, predecessor, session, actor and ordered groups without disclosing them', () => {
    const s = scope();
    const token = issueIntent(s, 'session-a', request, groups);
    expect(token).toMatch(/^[0-9a-f]{64}\.[0-9a-f]{64}$/u);
    expect(readIntent(s, 'session-a', request, token).binds(groups)).toBe(true);
    for (const [other, session, changed] of [
      [s, 'session-b', request],
      [{ ...s, actor: peer }, 'session-a', request],
      [{ ...s, entity: 'other' }, 'session-a', request],
      [s, 'session-a', { ...request, key: 'next' }],
      [s, 'session-a', { ...request, file: 'next' }],
      [s, 'session-a', { ...request, predecessor: 'list' }],
    ] as const)
      expect(code(() => readIntent(other, session, changed, token))).toBe('conflict');
    const { binds } = readIntent(s, 'session-a', request, token);
    expect(binds([{ ...groups[0], digest: 'next' }])).toBe(false);
    expect(binds([{ ...groups[0], assignmentId: 'replacement' }])).toBe(false);
    expect(binds([{ ...groups[0], previous: 'list' }])).toBe(false);
    expect(binds([...groups, ...groups])).toBe(false);
  });

  it('allows a new effect only before expiry and for the evidence shown', () => {
    const s = scope();
    const { proof, expiresAt } = issueFreshness(s, 'intent', groups, at);
    expect(expiresAt).toBe(at.getTime() + PROOF_LIFETIME_MS);
    const verify = (shown = groups, instant = at, intent = 'intent', value = proof) =>
      code(() => requireFreshness(s, intent, shown, value, instant));
    expect(verify(groups, new Date(expiresAt - 1))).toBe('admitted');
    expect(verify(groups, new Date(expiresAt))).toBe('stale');
    expect(verify([{ ...groups[0], capacity: 1 }])).toBe('stale');
    expect(verify(groups, at, 'other')).toBe('stale');
    const extended = `${expiresAt + 60_000}.${proof.split('.')[1]}`;
    expect(verify(groups, at, 'intent', extended)).toBe('stale');
  });

  it('maps a predecessor to its one matching group under the same assignment', async () => {
    const prepared = await prepareGroups(scope(), fixtureSheet(fixture, DIRECT, BROKER), at);
    const prior = { id: 'rejected', assignmentId: 'assignment-1', ...brokerScope.target };
    const portal = (predecessor: Population['predecessor'], selected: string | null = 'rejected') =>
      ({
        predecessor: selected,
        population: population({ predecessor }),
        compare: vi.fn(),
      }) satisfies PortalCheck;
    expect(shownGroups(entity, portal(prior), prepared).map(group => group.previous)).toEqual([
      null,
      'rejected',
    ]);
    expect(code(() => shownGroups(entity, portal(null), prepared))).toBe('forbidden');
    const replaced = { ...prior, assignmentId: 'replaced' };
    expect(code(() => shownGroups(entity, portal(replaced), prepared))).toBe('conflict');
    const company = { ...prior, ...companyScope.target };
    expect(code(() => shownGroups(entity, portal(company), prepared))).toBe('conflict');
    expect(shownGroups(entity, portal(null, null), prepared).every(g => g.previous === null)).toBe(
      true
    );
  });
});
