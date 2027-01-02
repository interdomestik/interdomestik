import { completePopulation } from './fixture-population.server';
import type { ImportFixture } from './fixture.server';
import { Refusal, type PortalCheck, type PortalGroup, type Scope } from './protocol.server';

/**
 * `verify` runs on the population read after the waits of the attempt, before any insert. A
 * refusal recorded here precedes every write, so the attempt certainly had no effect.
 */
export function checkStaffImport(
  fixture: ImportFixture,
  s: Scope,
  predecessor: string | null,
  verify?: (portal: PortalCheck, groups: readonly PortalGroup[]) => void
) {
  let refusal: Refusal | null = null;
  function comparison(groups: readonly PortalGroup[]) {
    const { sources, capacity } = completePopulation(fixture, s.mac, portal.population);
    verify?.(portal, groups);
    const years = new Set(groups.map(group => group.target.year));
    return { sources, capacity: capacity.filter(item => years.has(item.companyYear)) };
  }
  const portal: PortalCheck = {
    predecessor,
    population: null,
    compare(replay, groups) {
      const observation = 'principal-transaction';
      try {
        const { sources, capacity } = comparison(groups);
        const sourcePopulation = sources.map(({ key, reservations }) => ({
          key,
          reservationCount: reservations.length,
        }));
        return {
          expected: { observation, sourcePopulation },
          observed: { observation, replay, sources, capacity },
        };
      } catch (error) {
        refusal = error instanceof Refusal ? error : new Refusal('import_unavailable');
        throw refusal;
      }
    },
  };
  return { portal, refusal: () => refusal };
}
