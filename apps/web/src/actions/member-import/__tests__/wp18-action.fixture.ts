import { hash } from 'bcryptjs';
import { randomBytes, randomUUID } from 'node:crypto';
import type { DisposableClient } from '../../../../../../packages/database/src/disposable-client';
import { runSequentially } from '../../../../../../packages/database/test/in-order';
import {
  createSponsorScope,
  insert,
  row,
  START,
  type Scope,
} from '../../../../../../packages/database/test/sponsor-seed.test-support';
import { insertRecord } from '../../../../../../packages/database/test/wp09-import.fixture';
import { records } from '../../../../../../packages/database/test/wp09-import-records.fixture';
import { grant } from '../../../../../../packages/database/test/wp18-import.fixture';
import {
  registeredFixture,
  type ImportFixture,
} from '../../../../../../packages/domain-membership-billing/src/member-import/fixture.server';

// Seeds the registered WP-18 population on a fresh, fully migrated disposable database and signs
// its actors in through the real Better Auth handler. Shared by the action lane and the managed
// harness. Every value is synthetic; passwords are generated per run and never written down.

export const ORIGIN = 'http://127.0.0.1:3000';
const ACTORS = [
  'staff',
  'peer',
  'broker',
  'direct',
  'idle',
  'agent',
  'approver',
  'decider',
  'delegate',
] as const;
export type FixtureActor = (typeof ACTORS)[number];

/** Row numbers of the registered fixture by target. */
export const ROWS = { direct: [0, 1, 2, 3], broker: [4, 5], company: [6, 7, 8, 9] } as const;

export type SeededPopulation = Readonly<{
  fixture: ImportFixture;
  scope: Scope;
  password: string;
  actorId(actor: FixtureActor): string;
  email(actor: FixtureActor): string;
}>;

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new Error(`WP-18 fixture is missing ${name}`);
  return value;
}

/**
 * The company behind the fixture. Migration 0008 already created both registered tenants, and 0088
 * gave each a default legal entity, so this adopts the tenant row and adds only fixture rows.
 */
async function seedCompany(db: DisposableClient, s: Scope) {
  const [adopted] = await db`select id from tenants where id=${s.tenant} and is_active`;
  required(adopted, 'the active tenant that migration 0008 creates');
  const tenant = { tenant_id: s.tenant };
  const dated = { ...tenant, updated_at: START };
  await insert(db, 'branches', { ...tenant, id: s.branch, name: 'Synthetic', slug: s.branch });
  await runSequentially([s.user, s.staff], id => insert(db, 'user', userRow(s.tenant, id)));
  await insert(db, 'member_leads', {
    ...dated,
    id: s.lead,
    branch_id: s.branch,
    agent_id: s.user,
    first_name: 'Synthetic',
    last_name: 'Company',
    email: `${s.lead}@example.test`,
    phone: '000000000',
    lead_kind: 'company',
    company_name: 'Synthetic WP-18 company',
    consent_notice_version: 'p1-agent-notice-v1',
    consent_captured_at: START,
    consent_captured_by: s.user,
    capture_channel: 'agent_assisted',
  });
  await insert(db, 'legal_entities', {
    ...dated,
    id: s.entity,
    legal_name: 'Synthetic WP-18 entity',
    country_code: 'XK',
  });
  await insert(db, 'membership_plans', {
    ...dated,
    id: s.plan,
    name: 'Synthetic',
    tier: 'standard',
    price: '100.00',
  });
  await runSequentially(['sponsors', 'sponsor_terms', 'sponsor_term_revisions'] as const, table =>
    insert(db, table, row(s, table))
  );
}

const userRow = (tenant: string, id: string) => ({
  id,
  tenant_id: tenant,
  name: 'Synthetic',
  email: `${id}@example.test`,
  emailVerified: true,
  createdAt: START,
  updatedAt: START,
});

export async function seedPopulation(
  db: DisposableClient,
  tenant: string,
  seats: number
): Promise<SeededPopulation> {
  const fixture = required(registeredFixture(tenant), 'its registered tenant');
  const company = required(
    fixture.scopes.find(item => item.target.year !== null),
    'its company'
  );
  const [staff] = fixture.writers;
  const prefix = staff.replace(/staff$/u, '');
  const actorId = (actor: FixtureActor) => `${prefix}${actor}`;
  const email = (actor: FixtureActor) => `${actorId(actor)}@example.test`;
  const password = randomBytes(24).toString('base64url');

  const scope: Scope = {
    ...createSponsorScope(tenant),
    entity: company.entity,
    sponsors: required(company.target.sponsor, 'its sponsor'),
    sponsor_terms: required(company.target.term, 'its term'),
    staff,
    user: actorId('approver'),
  };
  await seedCompany(db, scope);
  const passwordHash = await hash(password, 10);
  const roleOf = (actor: FixtureActor) => {
    if (actor === 'approver' || actor === 'decider' || actor === 'delegate') return 'tenant_admin';
    return actor === 'agent' ? 'agent' : 'staff';
  };
  await runSequentially(ACTORS, async actor => {
    const id = actorId(actor);
    if (id !== scope.staff && id !== scope.user) await insert(db, 'user', userRow(tenant, id));
    await db`update "user" set role=${roleOf(actor)}, "emailVerified"=true where id=${id}`;
    await insert(db, 'account', {
      id: randomUUID(),
      accountId: id,
      providerId: 'credential',
      userId: id,
      password: passwordHash,
      createdAt: START,
      updatedAt: START,
    });
  });

  // Assignments outlive the shifted clock of the expired-sheet cases.
  const term = { valid_until: '2060-01-01T00:00:00Z' };
  const grants: readonly [FixtureActor, string, string | null][] = [
    ['staff', 'import', 'direct'],
    ['staff', 'import', 'broker'],
    ['staff', 'import', null],
    ['peer', 'import', 'direct'],
    ['peer', 'import', 'broker'],
    ['peer', 'import', null],
    ['broker', 'import', 'direct'],
    ['broker', 'import', 'broker'],
    ['broker', 'import', null],
    ['direct', 'import', 'direct'],
    ['decider', 'decision', 'direct'],
    ['decider', 'decision', 'broker'],
    ['decider', 'decision', null],
    ['delegate', 'decision', 'direct'],
    ['delegate', 'decision', 'broker'],
    ['delegate', 'decision', null],
  ];
  await runSequentially(grants, async ([actor, capacity, source]) => {
    await grant(db, scope, actorId(actor), capacity, source, term);
  });
  const year = {
    ...records(scope).sponsor_contract_years,
    id: required(company.target.year, 'its contract year'),
    agreement_key: company.agreement,
    starts_on: '2020-01-01',
    current_limit: seats,
  };
  await db.begin(tx => insertRecord(tx, 'sponsor_contract_years', year));
  return { fixture, scope, password, actorId, email };
}

/**
 * The registered scopes are the only ones that can hold a reservation, and the registered writers
 * the only ones who cover them all. Every grant is compared with its holder: before the first list
 * there is no submitter to check. Migration 0088's default entity (its ID is the tenant ID) exists
 * too and must stay unused: no assignment, year or list.
 */
export async function verifyInventory(
  db: DisposableClient,
  { fixture, actorId }: Pick<SeededPopulation, 'fixture' | 'actorId'>
) {
  const held = (capacity: string, holder: string, scopes = fixture.scopes) =>
    scopes.map(({ entity, target }) =>
      [capacity, holder, entity, target.source ?? '', target.sponsor ?? ''].join('|')
    );
  const direct = fixture.scopes.filter(({ target }) => target.source === 'direct');
  const [facts] = await db<
    (Record<'entities' | 'years' | 'grants', string[]> & Record<'ended' | 'lists', number>)[]
  >`select
    array(select id from legal_entities where tenant_id=${fixture.tenant}) as entities,
    array(select id from sponsor_contract_years where tenant_id=${fixture.tenant}) as years,
    array(select concat_ws('|', capacity, staff_user_id, legal_entity_id, coalesce(source_key, ''), coalesce(sponsor_id, ''))
      from membership_import_assignments where tenant_id=${fixture.tenant}) as grants,
    (select count(*)::int from membership_import_assignments where tenant_id=${fixture.tenant}
      and (revoked_at is not null or valid_from > now() or valid_until <= now())) as ended,
    (select count(*)::int from membership_import_lists where tenant_id=${fixture.tenant}) as lists`;
  const same = (left: readonly string[], right: readonly string[]) =>
    left.length === right.length &&
    new Set(right).size === right.length &&
    right.every(item => left.includes(item));
  const closed =
    facts.lists === 0 &&
    facts.ended === 0 &&
    same(facts.entities, [fixture.tenant, ...fixture.entities.map(item => item.id)]) &&
    same(
      facts.years,
      fixture.scopes.flatMap(({ target }) => (target.year === null ? [] : [target.year]))
    ) &&
    same(facts.grants, [
      ...fixture.writers.flatMap(writer => held('import', writer)),
      ...held('import', actorId('direct'), direct),
      ...held('decision', actorId('decider')),
      ...held('decision', actorId('delegate')),
    ]);
  if (!closed) throw new Error('WP-18 fixture inventory is not closed');
}

type AuthHandler = Readonly<{ handler(request: Request): Promise<Response> }>;

/** Signs in through Better Auth itself and returns the browser's cookie header. */
export async function signIn(auth: AuthHandler, email: string, password: string, origin = ORIGIN) {
  const response = await auth.handler(
    new Request(`${origin}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email, password }),
    })
  );
  const cookies = response.headers.getSetCookie().map(cookie => cookie.split(';', 1)[0]);
  if (!response.ok || cookies.length === 0) throw new Error('WP-18 fixture sign-in failed');
  return cookies.join('; ');
}

/**
 * Committed facts counted around replay and refusal. Refusal audits are not effects.
 * `sessionVersions` changes with every write of a session row, also when the count stays the same.
 */
export async function effects(db: DisposableClient) {
  const [counts] = await db`select
    (select count(*)::int from membership_import_lists) as lists,
    (select count(*)::int from membership_import_rows) as rows,
    (select count(*)::int from sponsor_contract_year_seats) as seats,
    (select count(*)::int from membership_import_receipts) as receipts,
    (select count(*)::int from membership_prior_paid_list_revisions) as revisions,
    (select count(*)::int from audit_log where action like 'member_import.%') as audits,
    (select count(*)::int from session) as sessions,
    (select hashtext(coalesce(string_agg(id || ':' || xmin::text || ':' || ctid::text, ',' order by id), ''))
      from session) as "sessionVersions",
    (select count(*)::int from "user") as users,
    (select count(*)::int from membership_periods) as periods,
    (select count(*)::int from sponsor_mail_outbox) as mail,
    (select count(*)::int from notification_deliveries) as deliveries`;
  return { ...counts } as Record<string, number>;
}
