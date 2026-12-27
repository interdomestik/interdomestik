// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { DisposableClient } from '../../../../../packages/database/src/disposable-client';
import { registeredFixture } from '../../../../../packages/domain-membership-billing/src/member-import/fixture.server';
import { verifyInventory, type SeededPopulation } from './__tests__/wp18-action.fixture';

// The closed-inventory check that both WP-18 lanes run before any upload, over synthetic rows. The
// action lane repeats the writer cases against PostgreSQL.
const fixture = registeredFixture('tenant_ks')!;
const population = {
  fixture,
  actorId: (actor: string) => `wp18-ks-${actor}`,
} as unknown as SeededPopulation;
const [entity] = fixture.entities;
const targets = fixture.scopes.map(({ target }) => [target.source, target.sponsor] as const);
const held = (user: string, capacity = 'import', scopes = targets) =>
  scopes.map(([source, sponsor]) =>
    [capacity, user, entity.id, source ?? '', sponsor ?? ''].join('|')
  );
const seeded = {
  entities: ['tenant_ks', entity.id],
  years: ['wp18-ks-year'],
  grants: [
    ...fixture.writers.flatMap(writer => held(writer)),
    ...held('wp18-ks-direct', 'import', targets.slice(0, 1)),
    ...held('wp18-ks-decider', 'decision'),
    ...held('wp18-ks-delegate', 'decision'),
  ],
  ended: 0,
  lists: 0,
};
const verify = (patch: Partial<typeof seeded> = {}) =>
  verifyInventory(
    (() => Promise.resolve([{ ...seeded, ...patch }])) as unknown as DisposableClient,
    population
  );

describe('closed WP-18 inventory', () => {
  it('admits exactly the seeded entities, years and grants', async () => {
    await expect(verify()).resolves.toBeUndefined();
    await expect(verify({ grants: [...seeded.grants].reverse() })).resolves.toBeUndefined();
  });

  it.each<[string, Partial<typeof seeded>]>([
    ['another writer on the same targets', { grants: [...seeded.grants, ...held('wp18-ks-idle')] }],
    ['a writer without one target', { grants: seeded.grants.slice(1) }],
    [
      'another writer in the place of a registered one',
      { grants: seeded.grants.map(item => item.replace('wp18-ks-peer', 'wp18-ks-idle')) },
    ],
    [
      'a missing second decision holder',
      { grants: seeded.grants.filter(item => !item.includes('wp18-ks-delegate')) },
    ],
    [
      'another decision holder',
      { grants: [...seeded.grants, ...held('wp18-ks-peer', 'decision')] },
    ],
    ['a second grant for one target', { grants: [...seeded.grants, seeded.grants[0]] }],
    ['an ended grant', { ended: 1 }],
    ['another entity', { entities: [...seeded.entities, 'other'] }],
    ['a missing contract year', { years: [] }],
    ['a list', { lists: 1 }],
  ])('refuses %s', async (_name, patch) => {
    await expect(verify(patch)).rejects.toThrow('inventory is not closed');
  });
});
