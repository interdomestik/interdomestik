import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { root } from './pool-proof/observer.mjs';
import { inspectSelection } from './pool-proof/provenance.mjs';
import { proofDirectory as dir } from './pool-proof/runtime.test-support.mjs';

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

test('only the dormant release and K1 constructors qualify for the preflight import', t => {
  const { base, write, inspect } = project(t);
  const file = 'packages/database/src/admin-connection-preflight.ts';
  const source = readFileSync(join(root, file), 'utf8');
  write(file, source);
  assert.deepEqual(inspectSelection([file], base).errors, []);
  for (const changed of [
    source.replace('max: 1', 'max: 2'),
    source.replace('max: 1', 'max: 1, ...options'),
    source.replace('K1_ROLE_COMMAND_DATABASE_URL', 'DATABASE_URL'),
    source.replace('postgres(options)', 'postgres(otherOptions)'),
    source + '\nconst another = postgres(url);',
    source + '\nconst open = postgres;',
    source + "\nimport { Pool } from 'pg';",
  ]) {
    assert.notEqual(changed, source);
    write(file, changed);
    assert.match(inspectSelection([file], base).errors.join('\n'), /alternate application driver/u);
  }
  write(file, source);
  assert.match(
    inspect(
      "import {withPreflightedAdminConnection as run} from '../packages/database/src/admin-connection-preflight'; run();"
    ),
    /unobserved preflight driver use withPreflightedAdminConnection/u
  );
  assert.match(
    inspect("import {executePilotRole as run} from '../packages/database/src'; run();"),
    /unobserved preflight driver use executePilotRole/u
  );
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
