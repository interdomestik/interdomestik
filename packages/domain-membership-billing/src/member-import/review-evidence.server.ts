import { completePopulation } from './fixture-population.server';
import { fixtureEvidence, fixtureSheet, type ImportFixture } from './fixture.server';
import type { ImportMac } from './mac.server';
import { requireFact, type Population, type SyntheticEvidence } from './protocol.server';

/** Facts of the list under review, read by the current principal transaction. Plain data. */
export type ReviewFacts = {
  current: Readonly<{
    listId: string;
    year: string | null;
    bytes: Uint8Array | null;
    population: Population;
    mac: ImportMac;
  }> | null;
};

/** The fixture sheet behind recorded identity keys, in order. Null unless every key is known. */
export function sheetOf(
  fixture: ImportFixture,
  mac: ImportMac,
  entity: string,
  aliases: readonly (string | null)[]
) {
  const indexes = aliases.map(alias =>
    fixture.rows.findIndex(item => item.entity === entity && mac('alias', item.row.email) === alias)
  );
  return indexes.length === 0 || indexes.includes(-1) ? null : fixtureSheet(fixture, ...indexes);
}

/** Fixture evidence for one review request. Without facts of the exact list it has no answer. */
export function reviewProvider(
  fixture: ImportFixture,
  live: SyntheticEvidence['live'],
  facts: ReviewFacts
): SyntheticEvidence {
  return {
    ...fixtureEvidence(fixture, live),
    async review(tenant, _entity, listId) {
      const { current } = facts;
      return tenant === fixture.tenant && current?.listId === listId ? current.bytes : null;
    },
    async comparison(_tenant, _entity, replay, excludingList) {
      const { current } = facts;
      requireFact(current && current.listId === excludingList, 'import_unavailable');
      const { sources, capacity } = completePopulation(fixture, current.mac, current.population);
      const observation = 'review-transaction';
      return {
        expected: {
          observation,
          sourcePopulation: sources.map(source => ({
            key: source.key,
            reservationCount: source.reservations.length,
          })),
        },
        observed: {
          observation,
          replay,
          sources,
          capacity: capacity.filter(item => item.companyYear === current.year),
        },
      };
    },
  };
}
