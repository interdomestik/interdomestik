import { createHash } from 'node:crypto';
import type { ImportMac } from './mac.server';
import {
  Refusal,
  requireFact,
  type Population,
  type SheetRow,
  type Source,
  type SyntheticEvidence,
  type Target,
} from './protocol.server';
import { columns, memberImportTemplate } from './template';

// WP-18 closed synthetic population. The portal serves these tenants, scopes, writers and rows
// only. The harness verifies the same inventory on a fresh migrated database before it is used.
export type FixtureLabel =
  Readonly<{ kind: 'direct' | 'broker' }> | Readonly<{ kind: 'company'; name: string }>;
export type FixtureScope = Readonly<{
  entity: string;
  label: FixtureLabel;
  agreement: string;
  target: Target;
}>;
export type ImportFixture = Readonly<{
  tenant: string;
  entities: readonly Readonly<{ id: string; name: string }>[];
  scopes: readonly FixtureScope[];
  /** Every actor whose committed lists may appear in the population. */
  writers: readonly string[];
  rows: readonly Readonly<{ entity: string; row: SheetRow }>[];
}>;

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const START = '2020-01-01T00:00:00Z';
const END = '2041-01-01T00:00:00Z';

/** Synthetic Finance facts of one row. They verify a payment and grant no import authority. */
export function fixtureSource(
  tenantId: string,
  legalEntityId: string,
  row: SheetRow,
  target: Target
): Source {
  const actorUserId = 'finance-verifier';
  const scope = {
    targetKind: target.year ? ('company_year' as const) : ('individual_source' as const),
    targetId: target.year ?? row.source,
  };
  const id = hash(row.email);
  const subject = {
    tenantId,
    legalEntityId,
    listId: 'finance-list',
    origin: target.origin,
    listDigest: hash('finance-list'),
    importRowId: id,
    memberUserId: id,
    memberVerifiedAt: START,
    evidenceClass: 'receipt' as const,
    evidenceRef: 'proof:' + id,
    sourcePaidThrough: row.paid_through_date,
  };
  const evidence = {
    ...subject,
    ...scope,
    state: 'available' as const,
    handle: 'proof-v1',
    objectVersion: 'v1',
    contentDigest: hash(row.payment_reference),
    recorderUserId: 'recorder',
    recorderAuthorityVersion: 'v1',
    recordedAt: START,
  };
  return {
    target,
    active: true,
    agreement: row.company_agreement_reference,
    normalizedEmail: row.email,
    paymentReference: row.payment_reference,
    principal: {
      authenticated: true,
      tenantId,
      homeTenantId: tenantId,
      actorUserId,
      databaseActorUserId: actorUserId,
      databaseTenantId: tenantId,
      sessionExpiresAt: END,
    },
    designation: {
      tenantId,
      legalEntityId,
      ...scope,
      actorUserId,
      issuerUserId: 'issuer',
      designationId: 'designation',
      revision: 1,
      validFrom: START,
      validUntil: END,
      revoked: false,
    },
    subject,
    evidence,
    sourceVersionHandle: evidence.handle,
  };
}

const individual = (entity: string, source: 'direct' | 'broker'): FixtureScope => ({
  entity,
  label: { kind: source },
  agreement: '',
  target: {
    origin: 'prior_paid_individual',
    source,
    sponsor: null,
    term: null,
    year: null,
    revision: null,
  },
});

const PEOPLE = [
  ['direct', 'Una', 'Example'],
  ['direct', 'Dren', 'Sample'],
  ['direct', 'Mira', 'Fixture'],
  ['direct', 'Goran', 'Synthetic'],
  ['broker', 'Teuta', 'Broker'],
  ['broker', 'Viktor', 'Agency'],
  ['company', 'Lindita', 'Employer'],
  ['company', 'Stefan', 'Worker'],
  ['company', 'Arta', 'Colleague'],
  ['company', 'Bojan', 'Assembly'],
] as const;

/** One closed population. Every identifier is derived from `ids`, never read from a request. */
export function importFixture(ids: {
  tenant: string;
  entity: string;
  sponsor: string;
  term: string;
  year: string;
  agreement: string;
  writers: readonly string[];
}): ImportFixture {
  const { tenant, entity, sponsor, term, year, agreement, writers } = ids;
  const domain = `${hash(tenant).slice(0, 12)}.example.test`;
  return {
    tenant,
    entities: [{ id: entity, name: 'Synthetic WP-18 entity' }],
    writers,
    scopes: [
      individual(entity, 'direct'),
      individual(entity, 'broker'),
      {
        entity,
        agreement,
        label: { kind: 'company', name: 'Synthetic WP-18 company' },
        target: { origin: 'prior_paid_company', source: null, sponsor, term, year, revision: 1 },
      },
    ],
    rows: PEOPLE.map(([source, first, last], index) => ({
      entity,
      row: {
        first_name: first,
        last_name: last,
        email: `${first}.${last}@${domain}`.toLowerCase(),
        phone: '',
        preferred_language: index % 2 ? ('mk' as const) : ('sq' as const),
        source,
        company_agreement_reference: source === 'company' ? agreement : '',
        start_date: '2020-01-01',
        paid_through_date: '2040-12-31',
        payment_reference: `WP18-FIXTURE-${index + 1}`,
      },
    })),
  };
}

const registered = (tenant: string, code: string) =>
  importFixture({
    tenant,
    entity: `wp18-${code}-entity`,
    sponsor: `wp18-${code}-sponsor`,
    term: `wp18-${code}-term`,
    year: `wp18-${code}-year`,
    agreement: `WP18-${code.toUpperCase()}-FIXTURE`,
    writers: [`wp18-${code}-staff`, `wp18-${code}-peer`, `wp18-${code}-broker`],
  });
const FIXTURES: ReadonlyMap<string, ImportFixture> = new Map(
  [registered('tenant_ks', 'ks'), registered('tenant_mk', 'mk')].map(item => [item.tenant, item])
);

/** The registered fixture of a tenant. Any other tenant has no import portal. */
export const registeredFixture = (tenant: string) => FIXTURES.get(tenant) ?? null;

/** A v1 sheet of the fixture rows at `indexes`, in that order. */
export function fixtureSheet(
  fixture: ImportFixture,
  ...indexes: number[]
): Uint8Array<ArrayBuffer> {
  const lines = indexes.map(index => {
    const { row } = fixture.rows[index];
    return columns.map(column => row[column]).join(',');
  });
  return new TextEncoder().encode(memberImportTemplate.csv + lines.join('\r\n') + '\r\n');
}

const covers = (
  grant: Readonly<{ entity: string; source: string | null; sponsor: string | null }>,
  { entity, target }: FixtureScope
) => grant.entity === entity && grant.source === target.source && grant.sponsor === target.sponsor;

export function scopeOf(
  fixture: ImportFixture,
  item: Readonly<{ entity: string; origin: string } & Pick<Target, 'source' | 'sponsor' | 'year'>>
) {
  return fixture.scopes.find(
    scope =>
      covers(item, scope) && scope.target.origin === item.origin && scope.target.year === item.year
  );
}

/** Evidence for exact fixture rows. A different row, entity or tenant has no source. */
export function fixtureEvidence(
  fixture: ImportFixture,
  live: SyntheticEvidence['live']
): SyntheticEvidence {
  return {
    kind: 'synthetic',
    live,
    async source(tenant, entity, row) {
      const known = fixture.rows.some(
        item => item.entity === entity && columns.every(column => item.row[column] === row[column])
      );
      const scope = fixture.scopes.find(
        item =>
          item.entity === entity &&
          item.agreement === row.company_agreement_reference &&
          item.target.source === (row.source === 'company' ? null : row.source)
      );
      if (tenant !== fixture.tenant || !known || !scope) return null;
      return fixtureSource(tenant, entity, row, { ...scope.target });
    },
    async review() {
      return null;
    },
    async comparison() {
      // The portal compares its own transaction's population; a detached answer is never complete.
      throw new Refusal('import_unavailable');
    },
  };
}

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
