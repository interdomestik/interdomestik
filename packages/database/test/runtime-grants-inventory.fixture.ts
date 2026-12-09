import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256 } from '../src/release-migration-journal';
import { pendingRuntimeGrantsBoundaries } from '../src/release-runtime-grants-expand';
import { runtimeGrantsMigrationTags } from '../src/release-runtime-grants-migrations';

type RuntimeGrantRegistration = {
  kind: 'acl-replacement' | 'reviewed-false-positive';
  sha256: string;
  reason: string;
};

export const runtimeGrantRegistrations: ReadonlyMap<string, RuntimeGrantRegistration> = new Map([
  [
    'packages/database/drizzle/0116_wp15_runtime_grants.sql',
    {
      kind: 'acl-replacement',
      sha256: 'e58525a9b7a66ccb2cae0326fc60e46e72dc0d9634fe45f9b5513605b571365c',
      reason: 'Reviewed historical runtime grant provisioner and reapplication.',
    },
  ],
  [
    'packages/database/drizzle/0117_p0001_platform_jwt_exp.sql',
    {
      kind: 'acl-replacement',
      sha256: 'ce4b8c133d05ed7ea341463586615a8e618c63cc4ec9b1573ba84404953a9efc',
      reason: 'P0001 preserves the complete grant list with one database-local platform default.',
    },
  ],
  [
    'packages/database/drizzle/0118_wp09_import_assignment_capacity.sql',
    {
      kind: 'reviewed-false-positive',
      sha256: '9ad8d76195b82373a95d96c00bc477f7d72e69ecd07261ef3e8d7ec79ffb25a1',
      reason:
        'Invokes triggers and revokes privileges on dormant objects without replacing runtime grants.',
    },
  ],
  [
    'packages/database/drizzle/0119_wp07_dormant_membership_periods.sql',
    {
      kind: 'reviewed-false-positive',
      sha256: 'bd37c5ee3b4330dcdee783938d2d53f72e29921a175a53a88de16235d9abe9db',
      reason:
        'Clears and checks effective privileges only on the new dormant membership periods table.',
    },
  ],
  [
    'packages/database/drizzle/0120_wp07_prior_paid_list_revisions.sql',
    {
      kind: 'reviewed-false-positive',
      sha256: 'cc51116e6e9c72f168911338b1bd580ddbda45cccce78b503daaa7a0d1dde85c',
      reason:
        'Clears and checks effective privileges on the new dormant prior-paid list revision table.',
    },
  ],
  [
    'packages/database/drizzle/0121_office_agent_contact_requests.sql',
    {
      kind: 'acl-replacement',
      sha256: '5ff3d01a42d4c477a369dd5f49c1d707c3ec755092cd408877d5c22f0de13c74',
      reason: 'Replaces and reapplies runtime grants for the tenant-scoped contact request table.',
    },
  ],
]);

// The inventory matches raw text, including comments and literals.
const migrationKeyword =
  /grant|execute|\bdo\b|security\s+definer|alter\s+default\s+privileges|set\s+role|set\s+session\s+authorization/iu;

export function checkRuntimeGrantInventory(
  sql: Buffer,
  path: string,
  registrations = runtimeGrantRegistrations
): RuntimeGrantRegistration['kind'] | undefined {
  const registration = registrations.get(path);
  if (registration) {
    assert.ok(
      registration.reason.trim(),
      `${path}: migration registration requires a review reason`
    );
    assert.equal(sha256(sql), registration.sha256, `${path}: registered migration bytes changed`);
    return registration.kind;
  }

  const keyword = migrationKeyword.exec(sql.toString('utf8'))?.[0];
  assert.ok(!keyword, `${path}: unregistered migration keyword ${keyword}`);
  return undefined;
}

export const keywordWitnesses = {
  GRANT: 'gRaNt',
  EXECUTE: 'eXeCuTe',
  DO: 'dO',
  'SECURITY DEFINER': 'sEcUrItY\tDeFiNeR',
  'ALTER DEFAULT PRIVILEGES': 'aLtEr\nDeFaUlT  PrIvIlEgEs',
  'SET ROLE': 'sEt\tRoLe',
  'SET SESSION AUTHORIZATION': 'sEt  SeSsIoN\r\nAuThOrIzAtIoN',
};

export const keywordPlacements = {
  comment: (keyword: string) => `/* ${keyword} */ SELECT 1;`,
  'escape string': (keyword: string) => `SELECT E'${keyword}';`,
  'dollar body': (keyword: string) =>
    `CREATE FUNCTION report() RETURNS text LANGUAGE sql AS $body$ SELECT '${keyword}' $body$;`,
  'after a breakpoint': (keyword: string) =>
    `SELECT 1;\n--> statement-breakpoint\nSELECT '${keyword}';`,
};

export function registerRuntimeGrantInventoryProofs(
  journalEntries: readonly { tag: string }[],
  migrationBytes: (tag: string) => Buffer
) {
  const registeredRuntimeGrantsTag = '0116_wp15_runtime_grants';
  const migrationPath = (tag: string) => `packages/database/drizzle/${tag}.sql`;
  const registeredPath = migrationPath(registeredRuntimeGrantsTag);
  const nextTag = '0117_inventory_fixture';
  const nextPath = migrationPath(nextTag);
  const checkInventory = (sql: string) => checkRuntimeGrantInventory(Buffer.from(sql), nextPath);
  const unregisteredKeyword = /unregistered migration keyword/iu;

  function assertRuntimeGrantJournal(
    entries: readonly { tag: string; bytes: Buffer }[],
    registrations = runtimeGrantRegistrations,
    productionTags = runtimeGrantsMigrationTags
  ) {
    const production = new Set(productionTags);
    const replacements = new Set<string>();
    for (const { tag, bytes } of entries) {
      const kind = checkRuntimeGrantInventory(bytes, migrationPath(tag), registrations);
      if (kind === 'acl-replacement') replacements.add(tag);
      if (kind === 'reviewed-false-positive') {
        assert.ok(
          !production.has(tag),
          `${tag}: reviewed false positive is on the production list`
        );
      }
    }
    assert.deepEqual(
      replacements,
      production,
      'ACL replacement registrations must match the production list'
    );
  }

  for (const [name, keyword] of Object.entries(keywordWitnesses)) {
    for (const [placement, wrap] of Object.entries(keywordPlacements)) {
      test(`the grant inventory refuses ${name} in raw SQL (${placement})`, () => {
        assert.throws(() => checkInventory(wrap(keyword)), unregisteredKeyword);
      });
    }
  }

  test('every journaled replacement is registered and post-0116 SQL passes the inventory', () => {
    const initial = journalEntries.findIndex(({ tag }) => tag === registeredRuntimeGrantsTag);
    assert.ok(initial >= 0);
    assertRuntimeGrantJournal(
      journalEntries.slice(initial).map(({ tag }) => ({ tag, bytes: migrationBytes(tag) }))
    );
  });

  const reviewedMigration = {
    tag: nextTag,
    bytes: Buffer.from('-- GRANT mentioned in a review note.\n'),
  };
  const syntheticJournal = [
    { tag: registeredRuntimeGrantsTag, bytes: migrationBytes(registeredRuntimeGrantsTag) },
    reviewedMigration,
  ];
  const syntheticProductionTags = [registeredRuntimeGrantsTag];
  const reviewedRegistration = {
    kind: 'reviewed-false-positive',
    sha256: 'ea141bd72c39ce22313a3affbf8642a6a1ab1ce0fc87256a7c32435b95aa35c2',
    reason: 'The keyword appears only in a comment.',
  } as const;
  const syntheticRegistrations = new Map([
    ...runtimeGrantRegistrations,
    [nextPath, reviewedRegistration],
  ]);

  test('the journal inventory accepts a reviewed comment-only migration alongside 0116', () => {
    assertRuntimeGrantJournal(syntheticJournal, syntheticRegistrations, syntheticProductionTags);
  });

  test('the runner selects only 0116 from the synthetic journal', () => {
    const entries = syntheticJournal.map(({ tag, bytes }, idx) => ({
      tag,
      idx,
      when: idx + 1,
      hash: sha256(bytes),
    }));
    const migrations = syntheticJournal.map(({ bytes }, idx) => ({
      sql: bytes.toString('utf8').split('--> statement-breakpoint'),
      folderMillis: entries[idx].when,
      hash: entries[idx].hash,
    }));
    assert.deepEqual(
      pendingRuntimeGrantsBoundaries(
        { entries, migrations },
        { beforeCount: 0, expandCount: entries.length }
      ),
      [entries[0]]
    );
  });

  test('the journal inventory refuses an unregistered comment-only migration', () => {
    assert.throws(() => assertRuntimeGrantJournal(syntheticJournal), unregisteredKeyword);
  });

  test('the journal inventory refuses changed reviewed bytes even when the keyword is removed', () => {
    for (const bytes of [
      Buffer.concat([reviewedMigration.bytes, Buffer.from('\n')]),
      Buffer.from('-- Reviewed migration note.\n'),
    ]) {
      assert.throws(
        () =>
          assertRuntimeGrantJournal(
            [syntheticJournal[0], { tag: nextTag, bytes }],
            syntheticRegistrations
          ),
        /registered migration bytes changed/u
      );
    }
  });

  test('the journal inventory requires a nonblank reason for the reviewed false positive', () => {
    const registrations = new Map(syntheticRegistrations).set(nextPath, {
      ...reviewedRegistration,
      reason: ' \t',
    });
    assert.throws(
      () => assertRuntimeGrantJournal(syntheticJournal, registrations),
      /migration registration requires a review reason/u
    );
  });

  test('the journal refuses an ACL replacement registration absent from the production list', () => {
    const registrations = new Map(syntheticRegistrations).set(nextPath, {
      ...reviewedRegistration,
      kind: 'acl-replacement',
    });
    assert.throws(
      () => assertRuntimeGrantJournal(syntheticJournal, registrations, syntheticProductionTags),
      /ACL replacement registrations must match the production list/u
    );
  });

  test('the journal refuses a production tag without a journaled ACL replacement registration', () => {
    const registrations = new Map([[nextPath, reviewedRegistration]]);
    assert.throws(
      () => assertRuntimeGrantJournal(syntheticJournal, registrations),
      /0116_wp15_runtime_grants\.sql: unregistered migration keyword/u
    );
    assert.throws(
      () => assertRuntimeGrantJournal([reviewedMigration], registrations, syntheticProductionTags),
      /ACL replacement registrations must match the production list/u
    );
  });

  test('the journal refuses a reviewed false-positive tag on the production list', () => {
    assert.throws(
      () =>
        assertRuntimeGrantJournal(syntheticJournal, syntheticRegistrations, [
          ...syntheticProductionTags,
          nextTag,
        ]),
      /reviewed false positive is on the production list/u
    );
  });

  test('the grant inventory refuses a direct grant in an unregistered file or appended to 0116', () => {
    const directGrant = 'GRANT SELECT ON public.referrals TO reader, "interdomestik_runtime_rls";';
    assert.throws(() => checkInventory(directGrant), unregisteredKeyword);
    const changed = Buffer.concat([
      migrationBytes(registeredRuntimeGrantsTag),
      Buffer.from(`\n${directGrant}`),
    ]);
    assert.throws(
      () => checkRuntimeGrantInventory(changed, registeredPath),
      /registered migration bytes changed/u
    );
  });

  test('the grant inventory accepts a clean migration and DO inside longer words', () => {
    assert.equal(checkInventory('SELECT 1;'), undefined);
    assert.equal(
      checkInventory('SELECT 1 AS undo, 2 AS domain, 3 AS do_more, 4 AS do2;'),
      undefined
    );
  });

  test('the grant inventory accepts matching bytes only at the registered path', () => {
    const sql = migrationBytes(registeredRuntimeGrantsTag);
    assert.equal(checkRuntimeGrantInventory(sql, registeredPath), 'acl-replacement');
    assert.throws(() => checkRuntimeGrantInventory(sql, nextPath), unregisteredKeyword);
  });

  test('the grant inventory refuses changed bytes at a registered path even without keywords', () => {
    assert.throws(
      () => checkRuntimeGrantInventory(Buffer.from('SELECT 1;'), registeredPath),
      /registered migration bytes changed/u
    );
  });
}
