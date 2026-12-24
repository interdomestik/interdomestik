// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { comparePopulation, prepareGroups } from './evidence.server';
import { fixtureSheet } from './fixture.server';
import {
  at,
  BROKER,
  brokerScope,
  claim,
  COMPANY,
  companyScope,
  DIRECT,
  entity,
  fixture,
  installPortalEnvironment,
  live,
  mac,
  population,
  scope,
} from './portal-unit.test-support';
import { Refusal, type Population } from './protocol.server';
import { reviewProvider, sheetOf, type ReviewFacts } from './review-evidence.server';

installPortalEnvironment();

const alias = (index: number) => mac()('alias', fixture.rows[index].row.email);
const reviewed = async (row: number, facts: Population, year: string | null = null) => {
  const bytes = sheetOf(fixture, mac(), entity, [alias(row)])!;
  const state: ReviewFacts = {
    current: { listId: 'list-1', year, bytes, population: facts, mac: mac() },
  };
  const s = { ...scope(), provider: reviewProvider(fixture, live, state) };
  const groups = await prepareGroups(s, bytes, at);
  return (excluding = 'list-1') =>
    comparePopulation(s, groups, 'list-1', 'f'.repeat(64), excluding).then(
      () => 'clear',
      error => (error instanceof Refusal ? error.code : Promise.reject(error))
    );
};

describe('evidence of the list under review', () => {
  it('rebuilds the exact sheet from recorded keys, and nothing from an unknown key', () => {
    expect(sheetOf(fixture, mac(), entity, [alias(BROKER), alias(DIRECT)])).toEqual(
      fixtureSheet(fixture, BROKER, DIRECT)
    );
    expect(sheetOf(fixture, mac(), entity, [alias(DIRECT), 'unknown'])).toBeNull();
    expect(sheetOf(fixture, mac(), entity, [null])).toBeNull();
    expect(sheetOf(fixture, mac(), entity, [])).toBeNull();
    expect(sheetOf(fixture, mac(), 'other', [alias(DIRECT)])).toBeNull();
  });

  it('answers only for the exact list and tenant', async () => {
    const provider = reviewProvider(fixture, live, { current: null });
    expect(await provider.review(fixture.tenant, entity, 'list-1')).toBeNull();
    const compare = await reviewed(DIRECT, population());
    expect(await compare()).toBe('clear');
    expect(await compare('list-2')).toBe('import_unavailable');
  });

  it('finds an identity reserved by another list', async () => {
    const taken = population({ reservations: [claim(DIRECT, brokerScope)] });
    expect(await (await reviewed(DIRECT, taken))()).toBe('conflict');
  });

  it('gives a partial delegate one answer with and without a hidden reservation', async () => {
    const assignments = population().assignments.slice(0, 1);
    for (const reservations of [[], [claim(DIRECT)]])
      expect(await (await reviewed(DIRECT, population({ assignments, reservations })))()).toBe(
        'import_unavailable'
      );
  });

  it('counts the seats of other lists against the reviewed contract year', async () => {
    const year = companyScope.target.year;
    const seat = (index: number, slot: number) => claim(index, companyScope, { slot });
    const one = population({ reservations: [seat(COMPANY + 1, 1)] });
    const full = population({ reservations: [seat(COMPANY + 1, 1), seat(COMPANY + 2, 2)] });
    expect(await (await reviewed(COMPANY, one, year))()).toBe('clear');
    expect(await (await reviewed(COMPANY, full, year))()).toBe('conflict');
  });
});
