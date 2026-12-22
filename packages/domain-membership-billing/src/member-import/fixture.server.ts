import { fixtureSource, hash } from './fixture-facts.server';
import { Refusal, type SheetRow, type SyntheticEvidence, type Target } from './protocol.server';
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

export const covers = (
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
