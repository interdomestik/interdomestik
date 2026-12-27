import { hash } from './fixture-facts.server';
import { covers, scopeOf, type ImportFixture } from './fixture.server';
import type { ImportMac } from './mac.server';
import { requireFact, type Population } from './protocol.server';

/**
 * Proves that the actor's live assignments expose every scope that can hold a reservation, and that
 * nothing outside the closed inventory is present. One answer covers every incomplete population,
 * so it cannot hint at a hidden reservation.
 */
export function completePopulation(
  fixture: ImportFixture,
  mac: ImportMac,
  population: Population | null
) {
  requireFact(population?.complete, 'import_unavailable');
  const { assignments, years, reservations } = population;
  const contractYears = fixture.scopes.filter(scope => scope.target.year !== null);
  requireFact(
    fixture.scopes.every(scope => assignments.filter(item => covers(item, scope)).length === 1) &&
      assignments.every(item => fixture.scopes.some(scope => covers(item, scope))) &&
      years.length === contractYears.length &&
      years.every(year =>
        contractYears.some(
          ({ entity, target }) =>
            target.year === year.id && target.sponsor === year.sponsor && entity === year.entity
        )
      ),
    'import_unavailable'
  );
  const identities = new Map(
    fixture.rows.map(({ row }) => [
      mac('alias', row.email),
      {
        memberKey: hash(row.email),
        spelling: { email: row.email, firstName: row.first_name, lastName: row.last_name },
      },
    ])
  );
  const claims = reservations.map(item => {
    const scope = scopeOf(fixture, item);
    const identity = item.alias === null ? undefined : identities.get(item.alias);
    requireFact(
      scope && identity && item.member === null && fixture.writers.includes(item.submitter),
      'import_unavailable'
    );
    return { scope, released: item.released, mailboxKey: item.alias ?? '', ...identity };
  });
  return {
    sources: fixture.scopes.map((scope, index) => ({
      key: `scope-${index}`,
      reservations: claims
        .filter(claim => claim.scope === scope && !claim.released)
        .map(({ mailboxKey, memberKey, spelling }) => ({ mailboxKey, memberKey, spelling })),
    })),
    capacity: years.map(({ id, limit }) => ({
      companyYear: id,
      approved: limit,
      usedSeatKeys: reservations.flatMap(item =>
        item.year === id && item.slot !== null ? [`slot-${item.slot}`] : []
      ),
    })),
  };
}
