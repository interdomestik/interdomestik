import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { ids } from './k1-role-writer.fixture';
import { submissionFor } from './office-late-lock.fixture';
import {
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

const shadowed = ['uuid', 'date', 'timestamptz', 'text', 'int4', 'bool'];
const trapped = 'a temporary type ran as ';

/** One unused session whose own temporary types carry the names of the built-in ones. */
async function withShadowedTypes(
  { admin, url }: Logins,
  capability: 'call' | 'scope_issuer',
  steps: (caller: postgres.ReservedSql) => Steps
) {
  await withOfficeLogin(admin, url, capability, async login => {
    // A cached plan would keep the types it was compiled with.
    const caller = await login.reserve();
    try {
      await runSequentially(shadowed, async name => {
        await caller.unsafe(`CREATE FUNCTION pg_temp.office_trap(value pg_catalog.${name})
          RETURNS pg_catalog.bool LANGUAGE plpgsql AS $$
            BEGIN RAISE EXCEPTION '${trapped}%', current_user; END $$`);
        await caller.unsafe(`CREATE DOMAIN pg_temp.${name} AS pg_catalog.${name}
          CHECK (pg_temp.office_trap(VALUE))`);
        // Positive control: the trap answers the caller's own unqualified name.
        await assert.rejects(caller.unsafe(`SELECT NULL::pg_temp.${name}`), {
          message: new RegExp(`^${trapped}office_proof_`, 'u'),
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
        Object.keys(run).map(name => `${name}: answered`)
      );
    } finally {
      caller.release();
    }
  });
}

/** A caller's temporary type must not replace a built-in one inside a definer routine. */
export async function proveTemporaryTypes(logins: Logins) {
  const { admin, issuer, cast, colleague } = logins;
  const email = 'refusal.types@example.invalid';
  const { registration } = await issueScope(admin, issuer, { email });
  const { expectedRevision: _, ...submission } = await submissionFor(admin, registration, email);
  const { evidenceRef, sourcePaidThrough } = submission;
  const base = { registrationId: registration };

  // The whole life of one registration, so that every helper compiles in this session.
  await withShadowedTypes(logins, 'call', caller => {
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
  await withShadowedTypes(logins, 'scope_issuer', caller => {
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

  // Every routine this migration creates or replaces, the three K1 ones included.
  const paths = await admin<{ path: string | null; routines: number }[]>`
    SELECT (SELECT s FROM unnest(p.proconfig) s WHERE s LIKE 'search_path=%') AS path,
      count(*)::int AS routines
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
      AND (p.proname LIKE 'office\\_%' AND p.proname NOT LIKE 'office\\_case\\_%'
        AND p.proname <> 'office_agent_contact_guard'
        OR p.proname IN ('k1_provision_member_core', 'k1_provision_office_member',
          'k1_provision_roster_member'))
    GROUP BY 1`;
  assert.deepEqual([...paths], [{ path: 'search_path=pg_catalog, pg_temp', routines: 19 }]);
}
