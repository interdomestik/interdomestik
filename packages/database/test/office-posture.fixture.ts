import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import {
  closeOfficeRegistrationPool,
  executeOfficeRegistration,
} from '../src/office-registration-command';
import { runSequentially } from './in-order';
import { ids } from './k1-role-writer.fixture';
import { submissionFor } from './office-late-lock.fixture';
import {
  enteredOfficeClients,
  officePostureAllows,
  officePostureMatches,
  officePostureProfile,
  proveOfficeClients,
  type OfficeCapability,
} from './office-pool.fixture';
import { installDriftTargets, officeDrifts, type Drift } from './office-posture-drift.fixture';
import {
  approveIdentityClass,
  attestOperators,
  issueScope,
  office,
  officeCast,
  seedOffice,
  withOfficeLogin,
} from './office-registration.fixture';
import { compareCodeUnits } from './runtime-grants.manifest';

const call = 'interdomestik_office_call';
const scopeIssuer = 'interdomestik_office_scope_issuer';
const clients = ['raw'];

/** What one login can really call in `public`, read without any reviewed list as input. */
export type OfficeInventory = Readonly<{
  capability: OfficeCapability;
  cluster: string;
  server: string;
  extensions: readonly unknown[];
  routines: readonly Readonly<{ signature: string }>[];
}>;

export function readOfficeInventory(
  login: postgres.Sql,
  capability: OfficeCapability
): Promise<OfficeInventory> {
  return login.begin(async tx => {
    await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
    const routines = await tx<{ signature: string }[]>`
      SELECT p.oid::regprocedure::text AS signature, p.prokind::text AS kind,
        pg_get_userbyid(p.proowner)::text AS owner,
        ARRAY(SELECT CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END
            || ':' || a.privilege_type || CASE WHEN a.is_grantable THEN '*' ELSE '' END
          FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a ORDER BY 1) AS audience,
        (SELECT e.extname::text FROM pg_depend d JOIN pg_extension e ON e.oid = d.refobjid
          WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid
            AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e') AS extension
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND has_function_privilege(current_user, p.oid, 'EXECUTE')
      ORDER BY p.oid::regprocedure::text COLLATE "C"`;
    const extensions = await tx`
      SELECT e.extname::text AS name, n.nspname::text AS schema, e.extversion AS version
      FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace ORDER BY e.extname`;
    const [server] = await tx<{ version: string; providers: number }[]>`
      SELECT current_setting('server_version_num') AS version, (SELECT count(*)::int FROM pg_roles
        WHERE rolname IN ('anon', 'authenticated')) AS providers`;
    assert.ok(server && server.providers !== 1, 'a partial provider pair has no profile');
    return {
      capability,
      cluster: `${server.version.slice(0, -4)}/${server.providers ? 'supabaseShaped' : 'stock'}`,
      server: server.version,
      extensions: [...extensions],
      routines: [...routines],
    };
  });
}

/** The reviewed profile must equal the independent inventory; the record is written first. */
function checkInventory(inventory: OfficeInventory) {
  const { cluster, capability, routines } = inventory;
  const profile = officePostureProfile(cluster, capability);
  assert.ok(profile, `no reviewed office profile for ${cluster}/${capability}`);
  const reviewed = (JSON.parse(profile) as { routines: string[] }).routines;
  assert.equal(new Set(reviewed).size, reviewed.length, 'duplicate reviewed signature');
  const actual = routines.map(routine => routine.signature);
  assert.deepEqual([...reviewed].sort(compareCodeUnits), [...actual].sort(compareCodeUnits));
  return profile;
}

async function proveDrifts(
  admin: postgres.Sql,
  drifts: readonly Drift[],
  admitted: () => Promise<boolean>
) {
  assert.equal(await admitted(), true, 'the clean login must be admitted');
  await runSequentially(drifts, async drift => {
    await admin.unsafe(drift.apply);
    try {
      assert.equal(await admitted(), false, drift.name);
    } finally {
      await admin.unsafe(drift.undo);
    }
    assert.equal(await admitted(), true, `clean again after ${drift.name}`);
  });
}

/** An altered manifest closes a clean login as surely as an altered catalog. */
async function proveManifest(login: postgres.Sql, profile: string) {
  const reviewed = JSON.parse(profile) as { routines: string[]; cluster: string };
  const [first, ...rest] = reviewed.routines;
  assert.ok(first);
  const matches = (change: Partial<typeof reviewed>) =>
    login.begin(tx => officePostureMatches(tx, JSON.stringify({ ...reviewed, ...change })));
  assert.equal(await matches({}), true);
  await runSequentially(
    [
      { routines: [...reviewed.routines, 'public.office_test_absent()'] },
      { routines: rest },
      { routines: [...reviewed.routines, first] },
      { routines: [first.replace('public.', ''), ...rest] },
      { routines: [] },
      { cluster: '99/stock' },
    ],
    async change => assert.equal(await matches(change), false, JSON.stringify(change).slice(0, 120))
  );
}

/**
 * One cell of the matrix on a freshly migrated database: independent inventory, exact profile,
 * clean commands, then every drift on the same pooled login. `record` receives both inventories
 * before anything is compared, so an unreviewed cell still leaves its measurement.
 */
export async function proveOfficePosture(
  admin: postgres.Sql,
  url: URL,
  major: 16 | 17,
  record: (inventories: readonly OfficeInventory[]) => void
) {
  const cast = officeCast(await seedOffice(admin));
  await approveIdentityClass(admin);
  const [identity] = await admin<{ owner: string; database: string }[]>`
    SELECT quote_ident(current_user) AS owner, current_database()::text AS database`;
  assert.ok(identity);
  const { owner, database } = identity;
  await withOfficeLogin(admin, url, 'scope_issuer', async (issuer, issuerUrl) =>
    withOfficeLogin(admin, url, 'call', async (login, callUrl) => {
      const inventories = [
        await readOfficeInventory(login, call),
        await readOfficeInventory(issuer, scopeIssuer),
      ] as const;
      record(inventories);
      const [callProfile, issuerProfile] = inventories.map(checkInventory) as [string, string];
      await installDriftTargets(admin);

      const issuerAdmitted = (tx: postgres.TransactionSql) => officePostureAllows(tx, scopeIssuer);
      // The issuer's routine runs on the very transaction the predicate admitted.
      await issuer.begin(async tx => {
        assert.equal(await issuerAdmitted(tx), true);
        await tx`SELECT public.office_operator_baseline(${ids.pilot}, ${office.recorder},
          ${'attest:' + randomUUID()})`;
      });
      await attestOperators(issuer, [
        office.reviewer,
        office.decider,
        office.verifier,
        office.converter,
      ]);
      try {
        process.env.OFFICE_REGISTRATION_DATABASE_URL = callUrl.href;
        await proveOfficeClients(callUrl, major);
        const email = 'posture.subject@example.invalid';
        const { registration } = await issueScope(admin, issuer, { email });
        const { id, session: sessionId } = cast.recorder;
        const request = await submissionFor(admin, registration, email);
        const actor = { id, sessionId, tenantId: ids.pilot };
        const submit = (tenantId: string) =>
          executeOfficeRegistration({ ...actor, tenantId }, randomUUID(), 'submit', request);
        // A wrong tenant passes the posture and is refused by SQL; the capability swap below is not.
        await assert.rejects(submit(ids.other), {
          code: 'PO103',
          message: 'Office tenant refused',
        });
        assert.equal(((await submit(ids.pilot)) as { outcome: string }).outcome, 'applied');

        await proveDrifts(
          admin,
          officeDrifts(
            decodeURIComponent(callUrl.username),
            call,
            'public.office_registration_binding(text,text,text,uuid)',
            major,
            owner,
            database
          ),
          async () => {
            const entered = await enteredOfficeClients();
            // Never a partial admission: both clients enter, or no callback runs at all.
            assert.ok(entered.length === 0 || entered.length === clients.length, entered.join());
            return entered.length > 0;
          }
        );
        await closeOfficeRegistrationPool();

        process.env.OFFICE_REGISTRATION_DATABASE_URL = issuerUrl.href;
        assert.deepEqual(await enteredOfficeClients(), [], 'the issuer is no call login');
      } finally {
        await closeOfficeRegistrationPool();
        delete process.env.OFFICE_REGISTRATION_DATABASE_URL;
      }
      assert.equal(await login.begin(issuerAdmitted), false, 'the call login is no issuer');
      await proveDrifts(
        admin,
        officeDrifts(
          decodeURIComponent(issuerUrl.username),
          scopeIssuer,
          'public.office_operator_baseline(text,text,text)',
          major,
          owner,
          database
        ),
        () => issuer.begin(issuerAdmitted)
      );
      await proveManifest(login, callProfile);
      await proveManifest(issuer, issuerProfile);
    })
  );
}
