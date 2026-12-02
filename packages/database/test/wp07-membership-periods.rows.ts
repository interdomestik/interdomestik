import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

import { runSequentially } from './in-order';

export type Subject = Readonly<{ tenant: string | null; member: string | null }>;
type Period = Readonly<{
  id: string;
  tenant: string | null;
  member: string | null;
  starts: string | null;
  ends: string | null;
}>;
type Connection = postgres.Sql | postgres.TransactionSql;

export const overlap = 'membership_periods_member_window_excl';
export const windowCheck = 'membership_periods_finite_window_ck';
export const tenantMemberFk = 'membership_periods_tenant_member_fk';

export function period(subject: Subject, starts: string | null, ends: string | null): Period {
  return { id: randomUUID(), ...subject, starts, ends };
}

export async function insertPeriod(db: Connection, row: Period) {
  await db`insert into public.membership_periods (id, tenant_id, member_user_id, starts_on, ends_before)
    values (${row.id}, ${row.tenant}, ${row.member}, ${row.starts}, ${row.ends})`;
}

export async function expectPeriodRejection(
  pending: PromiseLike<unknown>,
  code: string,
  constraint?: string,
  column?: string
) {
  await assert.rejects(
    async () => pending,
    (error: unknown) => {
      assert.ok(error instanceof postgres.PostgresError);
      assert.equal(error.code, code);
      if (constraint !== undefined) assert.equal(error.constraint_name, constraint);
      if (column !== undefined) assert.equal(error.column_name, column);
      return true;
    }
  );
}

export async function seedSubjects(db: Connection) {
  const home = 'wp07-periods-home';
  const foreign = 'wp07-periods-foreign';
  const first = { tenant: home, member: 'wp07-periods-first' };
  const second = { tenant: home, member: 'wp07-periods-second' };
  const other = { tenant: foreign, member: 'wp07-periods-other' };
  await db`insert into public.tenants (id, name, legal_name, country_code)
    values (${home}, 'Home fixture', 'Home fixture', 'MK'),
           (${foreign}, 'Foreign fixture', 'Foreign fixture', 'XK')`;
  await runSequentially([first, second, other], async ({ tenant, member }) => {
    const email = `${member}@example.test`;
    await db`insert into public."user" (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
      values (${member}, ${tenant}, 'Fixture member', ${email}, false, 'member', now(), now())`;
  });
  return { first, second, other };
}

export async function provePeriodIntegrity(
  db: Connection,
  first: Subject,
  second: Subject,
  other: Subject
) {
  const initial = period(first, '2026-02-01', '2026-02-02');
  const adjacent = period(first, '2026-02-02', '2026-02-03');
  const validPeriods = [
    initial,
    adjacent,
    period(second, initial.starts, initial.ends),
    period(other, initial.starts, initial.ends),
  ];
  await runSequentially(validPeriods, row => insertPeriod(db, row));
  const [positive] = await db`select count(*)::int as count from public.membership_periods`;
  assert.equal(positive.count, 4, 'one day, adjacency and distinct subjects are admitted');
  await expectPeriodRejection(
    insertPeriod(db, period(first, initial.starts, initial.ends)),
    '23P01',
    overlap
  );
  await expectPeriodRejection(
    db`update public.membership_periods set starts_on = '2026-02-01' where id = ${adjacent.id}`,
    '23P01',
    overlap
  );
  const [retained] =
    await db`select starts_on::text as starts from public.membership_periods where id = ${adjacent.id}`;
  assert.equal(retained.starts, adjacent.starts);

  const invalidWindows = [
    ['2026-03-02', '2026-03-02'],
    ['2026-03-03', '2026-03-02'],
    ['-infinity', '2026-03-02'],
    ['infinity', '2026-03-02'],
    ['2026-03-02', 'infinity'],
    ['2026-03-02', '-infinity'],
  ] as const;
  await runSequentially(invalidWindows, ([starts, ends]) =>
    expectPeriodRejection(insertPeriod(db, period(first, starts, ends)), '23514', windowCheck)
  );
  const nonNull = period(first, '2026-03-02', '2026-03-03');
  const nullColumnCases = [
    ['id', { ...nonNull, id: null }],
    ['tenant_id', { ...nonNull, tenant: null }],
    ['member_user_id', { ...nonNull, member: null }],
    ['starts_on', { ...nonNull, starts: null }],
    ['ends_before', { ...nonNull, ends: null }],
  ] as const;
  await runSequentially(nullColumnCases, ([column, row]) =>
    expectPeriodRejection(
      db`insert into public.membership_periods (id, tenant_id, member_user_id, starts_on, ends_before)
        values (${row.id}, ${row.tenant}, ${row.member}, ${row.starts}, ${row.ends})`,
      '23502',
      undefined,
      column
    )
  );
  await expectPeriodRejection(
    insertPeriod(
      db,
      period({ tenant: first.tenant, member: other.member }, '2026-03-02', '2026-03-03')
    ),
    '23503',
    tenantMemberFk
  );
  const constraints = await db<{ name: string; type: string; definition: string }[]>`
    select conname as name, contype as type, pg_catalog.pg_get_constraintdef(oid) as definition
    from pg_catalog.pg_constraint where conrelid = 'public.membership_periods'::regclass
  `;
  assert.deepEqual(
    constraints.find(row => row.name === 'membership_periods_tenant_id_uq'),
    {
      name: 'membership_periods_tenant_id_uq',
      type: 'u',
      definition: 'UNIQUE (tenant_id, id)',
    }
  );
  assert.match(
    constraints.find(row => row.name === tenantMemberFk)?.definition ?? '',
    /^FOREIGN KEY \(tenant_id, member_user_id\) REFERENCES (?:public\.)?"user"\(tenant_id, id\)$/u
  );
  const exclusion = constraints.find(row => row.name === overlap);
  assert.equal(exclusion?.type, 'x');
  assert.match(
    exclusion?.definition ?? '',
    /EXCLUDE USING gist \(tenant_id WITH =, member_user_id WITH =, daterange\(starts_on, ends_before, '\[\)'::text\) WITH &&\)/u
  );
}
