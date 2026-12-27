import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import { fixtureSource } from '../fixture-facts.server';
import type { SyntheticEvidence, Target } from '../protocol.server';
import { memberImportTemplate } from '../template';

export const vectorKey = Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('hex');
export const direct =
  'Una,Example,UNA@example.test,+389 70123456,sq,direct,,2020-01-01,2040-12-31,proof-a';
export const company =
  'Two,Company,two@example.test,,mk,company,fixture-agreement,2020-01-01,2040-12-31,proof-b';
export const broker = 'Three,Broker,broker@example.test,,sq,broker,,2020-01-01,2040-12-31,proof-c';
export const sheet = (...rows: string[]) =>
  new TextEncoder().encode(memberImportTemplate.csv + rows.join('\n') + '\n');
const DEFAULT_COMPANY_SCOPE = Object.freeze({ sponsor: 'sponsor', term: 'term', year: 'year' });

export function synthetic(
  companyScope: { sponsor: string; term: string; year: string } = DEFAULT_COMPANY_SCOPE
) {
  const reviews = new Map<string, Uint8Array>();
  const provider: SyntheticEvidence = {
    kind: 'synthetic',
    async live(authority) {
      return {
        tenantId: readTenantAuthority(authority).tenantId,
        tenantActive: true,
        sessionActive: true,
      };
    },
    async review(_tenant, _entity, list) {
      return reviews.get(list) ?? null;
    },
    async source(tenant, entity, row) {
      const target: Target =
        row.source === 'company'
          ? { origin: 'prior_paid_company', source: null, ...companyScope, revision: 1 }
          : {
              origin: 'prior_paid_individual',
              source: row.source,
              sponsor: null,
              term: null,
              year: null,
              revision: null,
            };
      return fixtureSource(tenant, entity, row, target);
    },
    async comparison(_tenant, _entity, replay) {
      const observation = 'observed';
      return {
        expected: { observation, sourcePopulation: [{ key: 'population', reservationCount: 0 }] },
        observed: {
          observation,
          replay,
          sources: [{ key: 'population', reservations: [] }],
          capacity:
            companyScope.year && includeCompany
              ? [{ companyYear: companyScope.year, approved: 10, usedSeatKeys: [] }]
              : [],
        },
      };
    },
  };
  let includeCompany = false;
  return {
    provider,
    reviews,
    companyPopulation(value: boolean) {
      includeCompany = value;
    },
  };
}

/**
 * S2a and the portal read the unqualified `statement_timestamp()`. The disposable database puts a
 * shiftable copy first on the runtime login's search path, so a test moves the clock that both
 * read. Policies and constraints keep the real PostgreSQL clock. Install before the login opens.
 */
export async function installClock(db: DisposableClient, login: string, database: string) {
  await db`create schema wp18_clock`;
  await db`create table wp18_clock.shift (by interval not null)`;
  await db`insert into wp18_clock.shift values ('0')`;
  await db.unsafe(`create function wp18_clock.statement_timestamp() returns timestamptz
    language sql stable as $$ select pg_catalog.statement_timestamp() + by from wp18_clock.shift $$`);
  await db`grant usage on schema wp18_clock to ${db(login)}`;
  await db`grant select on wp18_clock.shift to ${db(login)}`;
  await db`grant execute on function wp18_clock.statement_timestamp() to ${db(login)}`;
  await db`alter role ${db(login)} in database ${db(database)}
    set search_path = wp18_clock, pg_catalog, public`;
}

export async function atClock<T>(db: DisposableClient, by: string, work: () => Promise<T>) {
  await db`update wp18_clock.shift set by=${by}::text::interval`;
  try {
    return await work();
  } finally {
    await db`update wp18_clock.shift set by='0'`;
  }
}
