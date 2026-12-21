import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { withDisposableClient } from '../src/disposable-client';
import { runSequentially } from './in-order';
import { ids, seedK1, seedK1Session } from './k1-role-writer.fixture';
import { quoteIdentifier, quoteSqlLiteral } from './rls-test-connection';

// Synthetic data only (R-26). The K1 fixture supplies the pilot tenant, branch and admins.
export const office = {
  entity: 'office-test-entity',
  recorder: 'office-test-recorder',
  reviewer: 'office-test-reviewer',
  colleague: 'office-test-colleague',
  converter: 'office-test-converter',
  decider: ids.admin,
  verifier: ids.admin2,
  email: 'synthetic.member@example.invalid',
  name: 'Synthetic Office Member',
} as const;

export type OfficeLogins = Readonly<{ call: postgres.Sql; issuer: postgres.Sql; url: URL }>;
export type OfficeSessions = Readonly<
  Record<'recorder' | 'reviewer' | 'colleague' | 'decider', string>
>;

export async function withOfficeLogin<T>(
  admin: postgres.Sql,
  dbUrl: URL,
  capability: 'call' | 'scope_issuer' | 'none',
  run: (login: postgres.Sql, url: URL) => Promise<T>,
  extraRoles: readonly string[] = []
): Promise<T> {
  const username = `office_proof_${randomUUID().replaceAll('-', '').slice(0, 15)}`;
  const role = quoteIdentifier(username);
  const password = randomUUID();
  await admin.unsafe(
    `CREATE ROLE ${role} LOGIN NOSUPERUSER NOINHERIT NOBYPASSRLS PASSWORD ${quoteSqlLiteral(password)}`
  );
  try {
    const granted = capability === 'none' ? [] : ['interdomestik_office_' + capability];
    await runSequentially([...granted, ...extraRoles], async capabilityRole => {
      await admin.unsafe(
        `GRANT ${quoteIdentifier(capabilityRole)} TO ${role} WITH INHERIT TRUE, SET FALSE`
      );
    });
    const url = new URL(dbUrl);
    url.username = username;
    url.password = password;
    return await withDisposableClient(
      url.href,
      { applicationName: 'office_restricted_proof', max: 3 },
      login => run(login, url)
    );
  } finally {
    await admin.unsafe(`DROP OWNED BY ${role}`);
    await admin.unsafe(`DROP ROLE ${role}`);
  }
}

export async function seedOffice(admin: postgres.Sql): Promise<OfficeSessions> {
  await seedK1(admin);
  await admin`INSERT INTO legal_entities (id, tenant_id, legal_name, country_code, is_active)
    VALUES (${office.entity}, ${ids.pilot}, 'Office synthetic entity', 'MK', true)`;
  const staff = [office.recorder, office.reviewer, office.colleague, office.converter];
  await runSequentially(staff, async id => {
    await admin`INSERT INTO "user" (id, tenant_id, branch_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
      VALUES (${id}, ${ids.pilot}, ${ids.branch}, 'staff', 'Synthetic', ${id + '@example.invalid'}, true, now(), now())`;
  });
  await admin`INSERT INTO pilot_role_binding VALUES (true, ${ids.pilot}, ${ids.branch})`;
  return {
    recorder: await seedK1Session(admin, office.recorder),
    reviewer: await seedK1Session(admin, office.reviewer),
    colleague: await seedK1Session(admin, office.colleague),
    decider: ids.adminSession,
  };
}

/** Owner and DPO approval of the identifier class; absent, every office command is dormant. */
export function approveIdentityClass(admin: postgres.Sql) {
  return admin`INSERT INTO office_identity_approvals (tenant_id, approval_ref, normalization_version)
    VALUES (${ids.pilot}, ${'owner_dpo:' + randomUUID()}, 'office-mailbox-v1')`;
}

/** The owner's referenced baseline for each operator with no captured K1 mutation. */
export async function attestOperators(
  issuer: postgres.Sql,
  users: readonly string[] = [office.recorder, office.reviewer, office.decider]
) {
  await runSequentially(users, async user => {
    await issuer`SELECT public.office_operator_baseline(${ids.pilot}, ${user}, ${'attest:' + randomUUID()})`;
  });
}

export async function issueScope(
  admin: postgres.Sql,
  issuer: postgres.Sql,
  overrides: Partial<{ email: string; recorder: string; reviewer: string; validFor: string }> = {}
) {
  const scope = randomUUID();
  const registration = randomUUID();
  const [{ commitment }] = await admin<{ commitment: string }[]>`
    SELECT public.office_mailbox_commitment(${ids.pilot}, ${overrides.email ?? office.email}) AS commitment`;
  await issuer`SELECT public.office_scope_issue(${scope}::uuid, ${registration}::uuid,
    ${randomUUID()}::uuid, ${ids.pilot}, ${office.entity}, ${commitment},
    ${'release:' + randomUUID()}, ${'owner:' + randomUUID()},
    ${overrides.recorder ?? office.recorder}, ${overrides.reviewer ?? office.reviewer},
    ${office.decider}, ${office.verifier}, ${office.converter},
    clock_timestamp() + ${overrides.validFor ?? '30 days'}::interval)`;
  return { scope, registration };
}

export type OfficeActor = Readonly<{ id: string; session: string }>;

/** The requested authority tenant is the pilot tenant unless a test overrides it. */
export function officeCommand(
  call: postgres.Sql | postgres.TransactionSql,
  actor: OfficeActor,
  operation: string,
  request: Record<string, unknown>,
  key: string = randomUUID(),
  tenant: string = ids.pilot
) {
  return call<{ result: Record<string, unknown> }[]>`
    SELECT public.office_registration_execute(${tenant}, ${actor.id}, ${actor.session}, ${key}::uuid,
      ${operation}, ${call.json(request as postgres.JSONValue)}::jsonb) AS result`;
}

export const evidenceRef = () => `receipt:${randomUUID()}`;

/** A Skopje civil date `days` from today, computed by the database clock. */
export async function skopjeDay(admin: postgres.Sql, days: number) {
  const [{ day }] = await admin<{ day: string }[]>`
    SELECT to_char((clock_timestamp() AT TIME ZONE 'Europe/Skopje')::date + ${days}::int, 'YYYY-MM-DD') AS day`;
  return day;
}

/** Counts of every effect the approve-and-fulfill transaction must write together. */
export async function fulfillmentEffects(
  admin: postgres.Sql,
  registration: string,
  email: string = office.email
) {
  const [row] = await admin<Record<string, number>[]>`
    SELECT
      (SELECT count(*)::int FROM membership_prior_paid_list_revisions j
        JOIN office_registrations g ON g.list_id = j.list_id WHERE g.id = ${registration}) AS journal,
      (SELECT count(*)::int FROM pilot_role_roster_approvals a
        JOIN office_registrations g ON g.row_id = a.roster_id WHERE g.id = ${registration}) AS approvals,
      (SELECT count(*)::int FROM pilot_role_roster_approvals a
        JOIN office_registrations g ON g.row_id = a.roster_id
        WHERE g.id = ${registration} AND a.consumed_at IS NOT NULL) AS consumed,
      (SELECT count(*)::int FROM "user" WHERE email = ${email}) AS profiles,
      (SELECT count(*)::int FROM member_sign_in_fences f JOIN "user" u ON u.id = f.user_id
        WHERE u.email = ${email}) AS fences,
      (SELECT count(*)::int FROM membership_periods p JOIN "user" u ON u.id = p.member_user_id
        WHERE u.email = ${email}) AS periods,
      (SELECT count(*)::int FROM membership_import_rows r JOIN office_registrations g ON g.row_id = r.id
        WHERE g.id = ${registration} AND r.member_user_id IS NOT NULL) AS bound,
      (SELECT count(*)::int FROM audit_log WHERE entity_id = ${registration}
        AND action = 'office_registration.approve_and_fulfill') AS audits,
      (SELECT count(*)::int FROM office_registration_receipts WHERE registration_id = ${registration}
        AND operation = 'approve_and_fulfill') AS receipts`;
  return { ...row };
}

export type OfficeCast = Readonly<Record<'recorder' | 'reviewer' | 'decider', OfficeActor>>;
export const officeCast = (sessions: OfficeSessions): OfficeCast => ({
  recorder: { id: office.recorder, session: sessions.recorder },
  reviewer: { id: office.reviewer, session: sessions.reviewer },
  decider: { id: office.decider, session: sessions.decider },
});

/** Drives a registration through the real commands to the named state. */
export async function advanceTo(
  admin: postgres.Sql,
  call: postgres.Sql,
  cast: OfficeCast,
  registration: string,
  target: 'pending' | 'proof_verified' | 'registered',
  email: string = office.email
) {
  const ref = evidenceRef();
  const paid = await skopjeDay(admin, 30);
  await officeCommand(call, cast.recorder, 'submit', {
    registrationId: registration,
    expectedRevision: 0,
    memberName: office.name,
    memberEmail: email,
    evidenceClass: 'receipt',
    evidenceRef: ref,
    sourcePaidThrough: paid,
  });
  if (target === 'pending') return { ref, paid };
  await officeCommand(call, cast.reviewer, 'verify_proof', {
    registrationId: registration,
    expectedRevision: 1,
    evidenceRef: ref,
    sourcePaidThrough: paid,
  });
  if (target === 'proof_verified') return { ref, paid };
  await officeCommand(call, cast.decider, 'approve_and_fulfill', {
    registrationId: registration,
    expectedRevision: 2,
  });
  return { ref, paid };
}
