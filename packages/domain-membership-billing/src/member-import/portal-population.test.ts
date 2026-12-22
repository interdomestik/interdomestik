import { describe, expect, it } from 'vitest';
import { comparePopulation, prepareGroups } from './evidence.server';
import { completePopulation } from './fixture-population.server';
import { fixtureEvidence, fixtureSheet } from './fixture.server';
import {
  at,
  authorityOf,
  BROKER,
  brokerScope,
  brokerWriter,
  claim,
  code,
  COMPANY,
  companyScope,
  context,
  DIRECT,
  directScope,
  entity,
  fixture,
  grantFor,
  installPortalEnvironment,
  live,
  mac,
  population,
  scope,
  staff,
  tenant,
} from './portal-unit.test-support';
import type { PortalCheck, Population } from './protocol.server';
import { openStaffImportPortal } from './staff.server';

installPortalEnvironment();

describe('closed synthetic population', () => {
  it('has a portal for registered fixture tenants only', () => {
    expect(openStaffImportPortal(context())).not.toBeNull();
    expect(
      openStaffImportPortal(context('session-a', authorityOf(staff, 'staff', 'tenant_al')))
    ).toBeNull();
    expect(openStaffImportPortal({ ...context(), authority: {} as never })).toBeNull();
  });

  it('supplies evidence for exact fixture rows and refuses any changed cell, entity or tenant', async () => {
    const provider = fixtureEvidence(fixture, live);
    const { row } = fixture.rows[DIRECT];
    expect(await provider.source(tenant, entity, row)).toMatchObject({
      target: directScope.target,
    });
    for (const changed of [
      { ...row, first_name: 'Other' },
      { ...row, payment_reference: 'REAL-1' },
      { ...row, source: 'broker' as const },
    ])
      expect(await provider.source(tenant, entity, changed)).toBeNull();
    expect(await provider.source(tenant, 'other', row)).toBeNull();
    expect(await provider.source('tenant_mk', entity, row)).toBeNull();
    await expect(
      prepareGroups({ ...scope(), provider }, fixtureSheet(fixture, DIRECT, BROKER, COMPANY), at)
    ).resolves.toHaveLength(3);
  });

  it('refuses a valid sheet once its Finance designation has ended', async () => {
    const provider = fixtureEvidence(fixture, live);
    const ended: typeof provider = {
      ...provider,
      async source(...request) {
        const source = await provider.source(...request);
        const validUntil = '2020-06-01T00:00:00Z';
        return source && { ...source, designation: { ...source.designation, validUntil } };
      },
    };
    const prepare = (evidence: typeof provider) =>
      prepareGroups({ ...scope(), provider: evidence }, fixtureSheet(fixture, DIRECT), at);
    await expect(prepare(provider)).resolves.toHaveLength(1);
    await expect(prepare(ended)).rejects.toThrow('conflict');
  });

  it('gives a direct-only actor one answer before and after a hidden broker commit', () => {
    // RLS hides the broker list, so the rows read are identical. Coverage alone decides.
    const directOnly = population({ assignments: [grantFor(0)], years: [] });
    expect(code(() => completePopulation(fixture, mac(), directOnly))).toBe('import_unavailable');
    const covered = population({
      reservations: [claim(BROKER, brokerScope, { submitter: brokerWriter })],
    });
    expect(completePopulation(fixture, mac(), covered).sources[1].reservations).toHaveLength(1);
  });

  it.each<[string, () => Partial<Population>]>([
    ['truncated facts', () => ({ complete: false })],
    [
      'an ambiguous assignment',
      () => ({ assignments: [...[0, 1, 2].map(grantFor), { ...grantFor(0), id: 'second' }] }),
    ],
    [
      'an assignment outside the inventory',
      () => ({
        assignments: [...[0, 1, 2].map(grantFor), { ...grantFor(0), id: 'x', source: 'partner' }],
      }),
    ],
    [
      'an unknown contract year',
      () => ({
        years: [
          ...population().years,
          { id: 'other', entity, sponsor: companyScope.target.sponsor!, limit: 2 },
        ],
      }),
    ],
    [
      'an unknown writer',
      () => ({ reservations: [claim(DIRECT, directScope, { submitter: 'x' })] }),
    ],
    ['an unknown alias', () => ({ reservations: [claim(DIRECT, directScope, { alias: 'x' })] })],
    ['a bound member', () => ({ reservations: [claim(DIRECT, directScope, { member: 'm' })] })],
    [
      'an unsupported origin under a known sponsor',
      () => ({ reservations: [claim(COMPANY, companyScope, { origin: 'new_company' })] }),
    ],
  ])('closes on %s', (_name, patch) => {
    expect(code(() => completePopulation(fixture, mac(), population(patch())))).toBe(
      'import_unavailable'
    );
  });

  it('classifies visible collisions and occupied seats, and admits a clear population', async () => {
    const compare = async (facts: Population, ...rows: number[]) => {
      const s = scope();
      const portal: PortalCheck = {
        predecessor: null,
        population: facts,
        compare(replay, groups) {
          const { sources, capacity } = completePopulation(fixture, s.mac, facts);
          const years = groups.map(group => group.target.year);
          return {
            expected: {
              observation: 'o',
              sourcePopulation: sources.map(({ key, reservations }) => ({
                key,
                reservationCount: reservations.length,
              })),
            },
            observed: {
              observation: 'o',
              replay,
              sources,
              capacity: capacity.filter(item => years.includes(item.companyYear)),
            },
          };
        },
      };
      const groups = await prepareGroups(s, fixtureSheet(fixture, ...rows), at);
      return comparePopulation({ ...s, portal }, groups, 'key', 'file', null);
    };
    await expect(compare(population(), DIRECT, COMPANY)).resolves.toBeUndefined();
    // A rejected list keeps its unreleased claims, so its aliases still collide.
    await expect(compare(population({ reservations: [claim(DIRECT)] }), DIRECT)).rejects.toThrow(
      'conflict'
    );
    const seated = [COMPANY, COMPANY + 1].map((row, i) =>
      claim(row, companyScope, { slot: i + 1 })
    );
    await expect(compare(population({ reservations: seated }), COMPANY + 2)).rejects.toThrow(
      'conflict'
    );
    await expect(
      compare(population({ reservations: seated.slice(0, 1) }), COMPANY + 2)
    ).resolves.toBeUndefined();
  });
});
