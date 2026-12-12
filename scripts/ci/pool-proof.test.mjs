import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkSources } from './pool-proof/contracts.mjs';
import { root } from './pool-proof/observer.mjs';
import { childProof } from './pool-proof/supervisor.mjs';
import { registerRuntimeCases } from './pool-proof/runtime.test-support.mjs';
import { inspectSelection } from './pool-proof/provenance.mjs';

const enabled = { REQUIRE_RLS_INTEGRATION: '1', REQUIRE_RLS_POOL_OF_ONE: '1' };
const dir = t => {
  const path = mkdtempSync(join(tmpdir(), 'pool-proof-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};
test('all registered selectors and their transitive edges are accounted for', () => {
  const { errors, application, denials, controls } = checkSources();
  assert.deepEqual(errors, []);
  assert.ok(application.has('packages/database/test/wp11-notification-deliveries-rls.test.ts'));
  assert.ok(controls.some(s => s.includes('selectDomainEventsForRelay (owner timezone SQL)')));
  assert.deepEqual(denials, [
    'packages/database/test/office-agent-contact-readbacks.test-support.ts:96 contactRequestInboxCondition',
    'packages/database/test/wp11-verified-recipient-rls.test.ts:83 captureVerifiedRecipientInTx',
    'packages/database/test/wp11-verified-recipient-rls.test.ts:84 authorizeVerifiedRecipientInTx',
  ]);
  assert.ok(
    application.has('packages/domain-membership-billing/src/port/individual-sales.rls.test.ts')
  );
});
registerRuntimeCases(dir, enabled);
test('a fresh kernel import refuses the real oversized driver even with a configured role', t => {
  const path = join(root, 'packages/database/src/db.ts');
  const proof = childProof(path, 'server', {
    ...enabled,
    DB_RLS_ROLE: 'restricted',
    DATABASE_URL: 'postgresql://owner@127.0.0.1:1/interdomestik_test',
    DATABASE_URL_RLS: 'postgresql://restricted@127.0.0.1:1/interdomestik_test',
  });
  t.after(() => rmSync(proof.env.POOL_PROOF_DIR, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [...proof.args, '--import', 'tsx', path], {
    cwd: root,
    env: { ...proof.env, DB_MAX_CONNECTIONS: '4' },
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /queryClientAdmin observed max 4, expected 1/u);
});
test('a flag lost from a fresh child fails before its first application statement', t => {
  const path = join(dir(t), 'child.mjs');
  writeFileSync(path, "console.log('command entered')");
  for (const phase of ['command', 'record', 'verify', 'legacy', 'race-first', 'race-second']) {
    const proof = childProof(path, phase, {});
    t.after(() => rmSync(proof.env.POOL_PROOF_DIR, { recursive: true, force: true }));
    const env = { ...proof.env };
    delete env.REQUIRE_RLS_POOL_OF_ONE;
    const refused = spawnSync(process.execPath, [...proof.args, path], { env, encoding: 'utf8' });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /pool-proof: missing proof envelope/u);
    assert.equal(refused.stdout, '');
    const naked = spawnSync(process.execPath, [path], { env: {}, encoding: 'utf8' });
    assert.equal(naked.status, 0);
    assert.throws(() => proof.accept(naked.pid), /missing attestation/u);
  }
});
function project(t) {
  const base = dir(t);
  function write(path, source) {
    mkdirSync(dirname(join(base, path)), { recursive: true });
    writeFileSync(join(base, path), source);
  }
  write('packages/database/src/db.ts', 'export const dbRls = {};');
  write(
    'packages/database/src/tenant-authority-context.ts',
    'export function withTenantAuthority(authority, work) {}'
  );
  write(
    'packages/database/src/types.ts',
    `
    export type TenantTransaction = { select(): void };
    export type DomainEventTx = { insert(): void };
  `
  );
  write(
    'src/sale.ts',
    `
    import type {TenantTransaction, DomainEventTx as EventWriter} from '../packages/database/src/types';
    export function recordSaleInTx(tx: TenantTransaction, authority) {}
    export function authorize(tx: TenantTransaction) {}
    type PrivateHandle = EventWriter;
    export const append = (id: string, tx: PrivateHandle) => {};
    export function unrelated(tx: string) {}
  `
  );
  write('src/compose.ts', "export * from './sale';");
  return {
    base,
    write,
    inspect(source) {
      write('test/case.test.ts', source);
      return inspectSelection(['test/case.test.ts'], base).errors.join('\n');
    },
  };
}

test('renamed dynamic recordSaleInTx over f.peer loses proof credit', t => {
  const { inspect } = project(t);
  assert.match(
    inspect(`const {recordSaleInTx: record} = await import('../src/compose');
    drizzle(f.peer).transaction(tx => record(tx, authority));`),
    /recordSaleInTx requires observed transaction, got test\/case.test.ts:2 peer/u
  );
});

test('dynamic and CommonJS consumers follow their export through destructuring', t => {
  const { inspect } = project(t);
  for (const source of [
    "const {authorize: check} = await import('../src/compose');",
    "const {authorize: check} = import('../src/compose');",
    "const {authorize: check} = require('../src/compose');",
    "const spec = '../src/compose'; const {authorize: check} = await import(spec);",
    "const [{authorize: check}] = await Promise.all([import('../src/compose')]);",
  ]) {
    assert.match(
      inspect(source + 'const {peer}=f; drizzle(peer).transaction(tx => check(tx))'),
      /authorize requires observed transaction, got .* peer/u
    );
  }
});

test('a resolved database transaction alias counts at a non-leading parameter', t => {
  const { inspect } = project(t);
  assert.match(
    inspect(
      "import {append} from '../src/sale'; drizzle(f.peer).transaction(tx => append('id', tx))"
    ),
    /append requires observed transaction, got .* peer/u
  );
  assert.equal(
    inspect("import {unrelated as recordSaleInTx} from '../src/sale'; recordSaleInTx('text')"),
    ''
  );
});

test('resolved Drizzle and postgres types survive derived aliases and type operators', t => {
  const { base, write, inspect } = project(t);
  symlinkSync(join(root, 'packages/database/node_modules'), join(base, 'node_modules'), 'dir');
  write(
    'src/driver.ts',
    `
    import type postgres from 'postgres';
    import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
    type Connection = PostgresJsDatabase;
    type Writer = Parameters<Parameters<Connection['transaction']>[0]>[0];
    export function store(tx: Writer) {}
    export function read(db: Connection | undefined) {}
    export function raw(client: postgres.Sql) {}
    export function save(tx: postgres.TransactionSql) {}
    export function wrapped(tx: Readonly<Writer>) {}
  `
  );
  const errors = inspect(`const {store, read, raw, save, wrapped} = await import('../src/driver');
    drizzle(f.peer).transaction(tx => {store(tx); read(tx); raw(tx); save(tx); wrapped(tx);});`);
  for (const name of ['store', 'read', 'raw', 'save', 'wrapped'])
    assert.ok(
      errors.includes(name + ' requires observed transaction, got test/case.test.ts:2 peer'),
      errors
    );
});

test('WP11 no-context classification rejects a changed producer or assertion', t => {
  const { base, write } = project(t);
  const file = 'packages/database/test/wp11-verified-recipient-rls.test.ts';
  const source = readFileSync(join(root, file), 'utf8');
  write(
    'packages/domain-communications/src/recipient-locale.ts',
    `
    import type {TenantTransaction} from '../../database/src/types';
    export function captureVerifiedRecipientInTx(tx: TenantTransaction) {}
    export function authorizeVerifiedRecipientInTx(tx: TenantTransaction) {}
  `
  );
  for (const changed of [
    source.replace('drizzle(runtime,', 'drizzle(f.peer,'),
    source.replace("ok: false, code: 'recipient_missing'", "ok: true, code: 'recipient_missing'"),
    source.replace(
      'await authorize(tx, scheduled, member, lease, handle), missing',
      'await authorize(tx, scheduled, member, lease, handle), success'
    ),
  ]) {
    assert.notEqual(changed, source);
    write(file, changed);
    const { errors } = inspectSelection([file], base);
    assert.match(
      errors.join('\n'),
      /:84 authorizeVerifiedRecipientInTx requires observed transaction/u
    );
    assert.match(errors.join('\n'), /:84 missing no-context denial/u);
  }
});

test('only the real dbRls and authority exports confer kernel provenance', t => {
  const { inspect } = project(t);
  const call = "import {authorize} from '../src/sale';";
  for (const source of [
    'const {dbRls} = database; dbRls.transaction(tx => authorize(tx));',
    "const {withTenantAuthority} = fake('tenant-authority-context'); withTenantAuthority(a, tx => authorize(tx));",
  ])
    assert.match(inspect(call + source), /authorize requires observed transaction/u);
  assert.equal(
    inspect(
      call +
        `
    const {dbRls: db} = await import('../packages/database/src/db');
    const {withTenantAuthority: run} = await import('../packages/database/src/tenant-authority-context');
    db.transaction(tx => authorize(tx));
    run(a, tx => authorize(tx));`
    ),
    ''
  );
});

test('a peer survives destructuring, callback forwarding, an ORM transaction and savepoint', t => {
  const { inspect, write } = project(t);
  write(
    'test/helper.ts',
    'export function pass(handle,work){return drizzle(handle).transaction(tx=>tx.savepoint(nested=>work(nested)))}'
  );
  assert.match(
    inspect(
      "import {recordSaleInTx} from '../src/sale';import {pass} from './helper';const {peer:p}=f;const derived=p;pass(derived, tx=>recordSaleInTx(tx,authority));"
    ),
    /recordSaleInTx.*case\.test\.ts:1 peer/u
  );
  assert.equal(
    inspect("import {pass} from './helper';pass(f.peer,tx=>tx.execute('select 1'));"),
    ''
  );
  assert.match(
    inspect(
      "import {spawn as launch} from 'node:child_process';launch(process.execPath,['worker'],{env:{}})"
    ),
    /unguarded application child/u
  );
});

test('production support suffixes do not exempt alternate drivers', t => {
  const { base, write } = project(t);
  for (const file of ['src/foo-support.ts', 'src/foo-fixture.ts', 'src/foo.support.ts']) {
    write(file, "import postgres from 'postgres';");
    assert.match(inspectSelection([file], base).errors.join('\n'), /alternate application driver/u);
  }
});

test('createRequire and module.require cannot launch unclassified subprocesses', t => {
  const { inspect } = project(t);
  for (const load of ['createRequire(import.meta.url)', 'module.require']) {
    assert.match(inspect(load + "('child_process')"), /unclassified subprocess API/u);
    assert.match(inspect(load + '(unknown)'), /unresolved load/u);
  }
});

test('rejects alternate application ORM and driver construction and unclassified process edges', t => {
  const base = dir(t);
  mkdirSync(join(base, 'src'));
  for (const source of [
    "import postgres from 'postgres'; export const other=postgres(url);",
    "import { drizzle } from 'drizzle-orm/postgres-js'; export const other=drizzle(peer);",
  ]) {
    writeFileSync(join(base, 'src/app.ts'), source);
    assert.match(
      inspectSelection(['src/app.ts'], base).errors.join('\n'),
      /alternate application driver/u
    );
  }
  for (const source of [
    "import {execFile} from 'node:child_process'; const run=execFile;run(node,args);",
    "const {fork: launch}=require('child_process'); launch(target);",
    "import * as workers from 'node:worker_threads'; new workers.Worker(target);",
  ]) {
    writeFileSync(join(base, 'src/app.ts'), source);
    assert.match(
      inspectSelection(['src/app.ts'], base).errors.join('\n'),
      /unclassified subprocess/u
    );
  }
});
