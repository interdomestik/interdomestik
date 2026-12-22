import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { ids, withK1Login } from './k1-role-writer.fixture';
import { submissionFor } from './office-late-lock.fixture';
import {
  evidenceRef,
  issueScope,
  office,
  withOfficeLogin,
  type OfficeActor,
  type OfficeCast,
} from './office-registration.fixture';

type Logins = Readonly<{
  admin: postgres.Sql;
  issuer: postgres.Sql;
  url: URL;
  cast: OfficeCast;
  colleague: OfficeActor;
}>;
type Steps = Readonly<Record<string, () => PromiseLike<unknown>>>;
type Open = (run: (login: postgres.Sql) => Promise<void>) => Promise<void>;

const shadowed = ['uuid', 'date', 'timestamptz', 'text', 'int4', 'bool'];
const trapped = 'a temporary type ran as ';

/** One unused session whose own temporary types carry the names of the built-in ones. */
async function withShadowedTypes(
  open: Open,
  steps: (caller: postgres.ReservedSql) => Steps,
  refusals: Readonly<Record<string, string>> = {}
) {
  await open(async login => {
    // A cached plan would keep the types it was compiled with.
    const caller = await login.reserve();
    try {
      const [identity] = await caller<{ name: string }[]>`SELECT current_user AS name`;
      await runSequentially(shadowed, async name => {
        await caller.unsafe(`CREATE FUNCTION pg_temp.office_trap(value pg_catalog.${name})
          RETURNS pg_catalog.bool LANGUAGE plpgsql AS $$
            BEGIN RAISE EXCEPTION '${trapped}%', current_user; END $$`);
        await caller.unsafe(`CREATE DOMAIN pg_temp.${name} AS pg_catalog.${name}
          CHECK (pg_temp.office_trap(VALUE))`);
        // Positive control: the trap answers the caller's own unqualified name.
        await assert.rejects(caller.unsafe(`SELECT NULL::pg_temp.${name}`), {
          message: trapped + identity?.name,
        });
      });
      const run = steps(caller);
      const outcomes: string[] = [];
      await runSequentially(Object.entries(run), async ([name, step]) => {
        const outcome = await step().then(
          () => 'answered',
          (error: Error) => error.message
        );
        outcomes.push(`${name}: ${outcome}`);
      });
      assert.deepEqual(
        outcomes,
        Object.keys(run).map(name => `${name}: ${refusals[name] ?? 'answered'}`)
      );
    } finally {
      caller.release();
    }
  });
}

/** A caller's temporary type must not replace a built-in one inside a definer routine. */
export async function proveTemporaryTypes(logins: Logins) {
  const { admin, issuer, url, cast, colleague } = logins;
  const asOffice =
    (capability: 'call' | 'scope_issuer') => (run: (login: postgres.Sql) => Promise<void>) =>
      withOfficeLogin(admin, url, capability, login => run(login));
  const email = 'refusal.types@example.invalid';
  const { registration } = await issueScope(admin, issuer, { email });
  const { expectedRevision: _, ...submission } = await submissionFor(admin, registration, email);
  const { evidenceRef, sourcePaidThrough } = submission;
  const base = { registrationId: registration };

  // The whole life of one registration, so that every helper compiles in this session.
  await withShadowedTypes(asOffice('call'), caller => {
    const key = randomUUID();
    const execute =
      (actor: OfficeActor, operation: string, request: postgres.JSONValue, using = randomUUID()) =>
      () => caller`SELECT public.office_registration_execute(${ids.pilot}, ${actor.id},
        ${actor.session}, ${using}::pg_catalog.uuid, ${operation},
        ${caller.json(request)}::pg_catalog.jsonb)`;
    const submit = { ...submission, expectedRevision: 0 };
    const { recorder, reviewer, decider } = cast;
    return {
      preview: () => caller`SELECT public.office_registration_preview(${ids.pilot}, ${recorder.id},
        ${recorder.session}, ${caller.json(submission)}::pg_catalog.jsonb)`,
      submit: execute(recorder, 'submit', submit, key),
      receipt: () => caller`SELECT public.office_registration_receipt(${ids.pilot}, ${recorder.id},
        ${recorder.session}, ${key}::pg_catalog.uuid, 'submit',
        ${caller.json(submit)}::pg_catalog.jsonb)`,
      verify: execute(reviewer, 'verify_proof', {
        ...base,
        expectedRevision: 1,
        evidenceRef,
        sourcePaidThrough,
      }),
      approve: execute(decider, 'approve_and_fulfill', { ...base, expectedRevision: 2 }),
      binding: () => caller`SELECT public.office_registration_binding(${ids.pilot}, ${decider.id},
        ${decider.session}, ${registration}::pg_catalog.uuid)`,
      suspend: execute(decider, 'suspend', {
        ...base,
        expectedRevision: 3,
        reasonCode: 'evidence_withdrawn',
      }),
    };
  });

  const [{ commitment }] = await admin<{ commitment: string }[]>`SELECT
    public.office_mailbox_commitment(${ids.pilot}, 'refusal.issuer@example.invalid') AS commitment`;
  await withShadowedTypes(asOffice('scope_issuer'), caller => {
    const scope = randomUUID();
    return {
      baseline: () => caller`SELECT public.office_operator_baseline(${ids.pilot}, ${colleague.id},
        ${'attest:' + randomUUID()})`,
      issue: () => caller`SELECT public.office_scope_issue(${scope}::pg_catalog.uuid,
        ${randomUUID()}::pg_catalog.uuid, ${randomUUID()}::pg_catalog.uuid, ${ids.pilot},
        ${office.entity}, ${commitment}, ${'release:' + randomUUID()}, ${'owner:' + randomUUID()},
        ${office.recorder}, ${office.reviewer}, ${office.decider}, ${office.verifier},
        ${office.converter},
        pg_catalog.clock_timestamp() + '1 day'::pg_catalog.interval)`,
      revoke: () =>
        caller`SELECT public.office_scope_revoke(${scope}::pg_catalog.uuid, 'withdrawn', NULL)`,
    };
  });
}

/** Every office and K1 routine: made by 0129, or made by 0126 and altered by 0129. */
export async function proveSearchPaths({ admin }: Logins) {
  const paths = await admin<{ path: string | null; routines: number }[]>`
    SELECT (SELECT s FROM unnest(p.proconfig) s WHERE s LIKE 'search_path=%') AS path,
      count(*)::int AS routines
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND (p.proname LIKE 'office\\_%' AND p.proname NOT LIKE 'office\\_case\\_%'
        AND p.proname <> 'office_agent_contact_guard' OR p.proname LIKE 'k1\\_%')
    GROUP BY 1`;
  assert.deepEqual([...paths], [{ path: 'search_path=pg_catalog, pg_temp', routines: 29 }]);
}

const asK1 =
  ({ admin, url }: Logins, capability: 'role_call' | 'roster_call' | 'runtime'): Open =>
  run =>
    withK1Login(admin, url, capability, login => run(login));

/** The same attack on the K1 command owner through its role login. */
export function proveK1RoleTypes(logins: Logins) {
  const { cast, colleague } = logins;
  return withShadowedTypes(asK1(logins, 'role_call'), caller => {
    const key = randomUUID();
    const change = (command: string) => () => caller`SELECT public.${caller(command)}(${ids.pilot},
      ${cast.decider.id}, ${cast.decider.session}, ${key}::pg_catalog.uuid, ${colleague.id}, 'grant',
      'agent', ${ids.branch}, NULL::pg_catalog.uuid)`;
    return {
      mutation: change('k1_pilot_role_mutation'),
      receipt: change('k1_pilot_role_receipt'),
    };
  });
}

/** One approved, non-office roster row with open sales: what the roster login may provision. */
async function seedApprovedRoster(admin: postgres.Sql) {
  const list = `types-${randomUUID()}`;
  const member = {
    row: `${list}-row`,
    approval: randomUUID(),
    user: randomUUID(),
    name: 'Synthetic Roster Member',
    email: 'k1.types@example.invalid',
  };
  const digest = createHash('sha256').update(list).digest('hex');
  await admin.begin(async tx => {
    await tx`INSERT INTO tenant_settings (id, tenant_id, category, key, value)
      VALUES ('types-sales', ${ids.pilot}, 'pilot', 'new_sales', '{"enabled":true,"revision":1}')`;
    await tx`INSERT INTO membership_import_lists (id, tenant_id, legal_entity_id, origin, source_key,
        upload_key, upload_position, upload_list_count, upload_fingerprint, template_version,
        canonicalization_version, digest, row_count, submitted_by, submitted_at, verified_by, verified_at)
      VALUES (${list}, ${ids.pilot}, ${office.entity}, 'prior_paid_individual', 'test-source', ${list},
        1, 1, ${digest}, 't', 'v', ${digest}, 1, ${ids.admin}, now(), ${ids.admin}, now())`;
    await tx`INSERT INTO membership_import_rows (id, tenant_id, legal_entity_id, list_id, origin,
        source_row, email_alias_key, evidence_class, evidence_ref, source_paid_through)
      VALUES (${member.row}, ${ids.pilot}, ${office.entity}, ${list}, 'prior_paid_individual', 1,
        ${digest}, 'receipt', ${evidenceRef()}, current_date + 30)`;
    await tx`UPDATE membership_import_lists SET decision = 'approved', decided_by = ${ids.admin2},
      decided_at = now(), decided_digest = digest WHERE id = ${list}`;
    await tx`INSERT INTO membership_prior_paid_list_revisions (tenant_id, legal_entity_id, list_id,
        origin, digest, revision, event_kind, actor_user_id, occurred_at)
      SELECT tenant_id, legal_entity_id, id, origin, digest, 1, 'approved', decided_by, decided_at
      FROM membership_import_lists WHERE id = ${list}`;
    await tx`INSERT INTO pilot_role_roster_approvals (id, roster_id, approval_ref, tenant_id,
        branch_id, user_id, decision_digest)
      VALUES (${member.approval}, ${member.row}, 'test', ${ids.pilot}, ${ids.branch}, ${member.user},
        encode(sha256(convert_to(jsonb_build_array(${ids.pilot}::text, ${ids.branch}::text,
          ${office.entity}::text, ${list}::text, ${digest}::text, ${member.row}::text,
          ${member.user}::text, ${member.name}::text, ${member.email}::text)::text, 'UTF8')), 'hex'))`;
  });
  return member;
}

/**
 * The roster login provisions a real approved row, so the call passes k1_prior_paid_roster_approved
 * and its profile insert fires k1_role_store_guard, both 0126 routines that 0129 alters.
 */
export async function proveK1RosterTypes(logins: Logins) {
  const { admin } = logins;
  const { row, approval, user, name, email } = await seedApprovedRoster(admin);
  await withShadowedTypes(asK1(logins, 'roster_call'), caller => ({
    roster: () => caller`SELECT public.k1_provision_roster_member(${ids.pilot}, ${row},
      ${approval}::pg_catalog.uuid, ${user}, ${name}, ${email})`,
  }));
  const [provisioned] = await admin`SELECT u.role, r.member_user_id FROM "user" u
    JOIN membership_import_rows r ON r.member_user_id = u.id WHERE r.id = ${row}`;
  assert.deepEqual({ ...provisioned }, { role: 'member', member_user_id: user });
}

/** An ordinary application login reaches the K1 owner's guard with a direct role write. */
export function proveRuntimeTypes(logins: Logins) {
  return withShadowedTypes(
    asK1(logins, 'runtime'),
    caller => ({
      settings: () => caller`SELECT set_config('app.current_tenant_id', ${ids.pilot}, false),
        set_config('app.current_access_tenant_id', ${ids.pilot}, false),
        set_config('app.current_actor_role', 'tenant_admin', false),
        set_config('app.current_actor_id', ${ids.admin}, false)`,
      'direct role write': () =>
        caller`UPDATE public."user" SET role = 'tenant_admin' WHERE id = ${ids.member}`,
    }),
    { 'direct role write': 'K1 pilot role store is closed' }
  );
}
