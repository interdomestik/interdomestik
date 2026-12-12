import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkSources } from './pool-proof/contracts.mjs';
import {
  allowance,
  checkClient,
  checkIdentity,
  install,
  requireProof,
  root,
  validate,
} from './pool-proof/observer.mjs';
import { overlaps } from './pool-proof/overlaps.mjs';
import { childProof, supervise } from './pool-proof/supervisor.mjs';
import { inspectSelection } from './pool-proof/provenance.mjs';

const enabled = { REQUIRE_RLS_INTEGRATION: '1', REQUIRE_RLS_POOL_OF_ONE: '1' };
const dir = t => {
  const path = mkdtempSync(join(tmpdir(), 'pool-proof-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};
const client = max =>
  Object.assign(() => {}, { begin() {}, unsafe() {}, end() {}, reserve() {}, options: { max } });
function setup(t) {
  const previous = process.env;
  process.env = {
    ...previous,
    ...enabled,
    DB_MAX_CONNECTIONS: '1',
    DB_RLS_ROLE: 'restricted',
    POOL_PROOF_RUN: randomUUID(),
    POOL_PROOF_DIR: dir(t),
  };
  t.after(() => {
    process.env = previous;
  });
  const realm = {};
  const binding = { file: 'selector.test.ts', run: process.env.POOL_PROOF_RUN };
  return { realm, binding, proof: install(binding, realm) };
}
test('all registered selectors and their transitive edges are accounted for', () => {
  const { errors, application } = checkSources();
  assert.deepEqual(errors, []);
  assert.ok(
    application.has('packages/domain-membership-billing/src/port/individual-sales.rls.test.ts')
  );
});
test('effective caps, replacement and alias checks apply before any SQL', t => {
  const { proof, realm, binding } = setup(t);
  const one = client(1);
  assert.throws(() => install(binding, realm), /late installation/u);
  assert.throws(
    () => proof.inject(client(4), one, 'login', 'db'),
    /queryClientAdmin observed max 4, expected 1/u
  );
  assert.throws(
    () => proof.inject(one, client(4), 'login', 'db'),
    /queryClientRls observed max 4, expected 1/u
  );
  assert.throws(() => proof.inject(one, one, 'login', 'db'), /aliased pools/u);
  for (const value of [0, 2, -1, '1', NaN, undefined])
    assert.throws(() => checkClient(client(value), 'rls', 1), /observed max/u);
  assert.throws(() => checkClient({}, 'admin', 1), /invalid client/u);
  const rls = client(1);
  proof.inject(one, rls, 'login', 'db');
  assert.equal(realm.queryClientRls, rls);
  assert.throws(() => {
    realm.queryClientRls = client(1);
  }, /replacement/u);
  assert.throws(() => {
    delete realm.queryClientAdmin;
  }, TypeError);
  assert.throws(() => proof.finish(), /incomplete/u);
});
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
test('invalid, duplicate and stale receipts cannot substitute for a worker', t => {
  const { proof, binding } = setup(t);
  proof.finish();
  assert.throws(() => proof.finish(), /EEXIST/u);
  const expected = { ...binding, child: binding.file, phase: 'test' };
  const folder = process.env.POOL_PROOF_DIR;
  assert.equal(validate(folder, expected, false).direct, true);
  assert.throws(() => validate(folder, expected, true), /invalid pair/u);
  assert.throws(() => validate(folder, { ...expected, run: randomUUID() }, false), /mismatched/u);
  assert.throws(() => validate(folder, { ...expected, pid: 1 }, false), /mismatched/u);
  const parent = supervise([binding.file]);
  try {
    assert.throws(() => parent.accept(new Set()), /missing attestation/u);
  } finally {
    parent.close();
  }
});
test('overlap requires the exact runner file and cannot be inherited', () => {
  const [[path, [name, max]], [other]] = Object.entries(overlaps);
  const run = randomUUID();
  assert.equal(allowance(path, name, max), max);
  for (const [file, id, n] of [
    [other, name, max],
    [path, 'unknown', max],
    [path, name, max + 1],
  ])
    assert.throws(() => allowance(file, id, n), /unexpected overlap/u);
  assert.throws(
    () =>
      requireProof(
        { ...enabled, POOL_PROOF_RUN: run, POOL_PROOF_DIR: 'test', RLS_OVERLAP_PROOF: name },
        run
      ),
    /inherited/u
  );
});
test('a different raw login, bypass, missing RLS or wrong patch level is refused', () => {
  const row = {
    login: 'runtime',
    active: 'role',
    database: 'scratch',
    version: '170012',
    secure: true,
    restricted: true,
    pid: 5,
  };
  checkIdentity(row, 'runtime', 'role', 'scratch');
  for (const change of [
    { login: 'owner' },
    { active: 'owner' },
    { version: '170011' },
    { secure: false },
    { restricted: false },
    { database: 'other' },
  ])
    assert.throws(
      () => checkIdentity({ ...row, ...change }, 'runtime', 'role', 'scratch'),
      /identity/u
    );
});
test('a peer survives destructuring, callback forwarding, an ORM transaction and savepoint', t => {
  const base = dir(t);
  mkdirSync(join(base, 'test'));
  writeFileSync(
    join(base, 'test/helper.ts'),
    'export function pass(handle,work){return drizzle(handle).transaction(tx=>tx.savepoint(nested=>work(nested)))}'
  );
  writeFileSync(
    join(base, 'test/case.test.ts'),
    "import {pass} from './helper';const {peer:p}=f;const derived=p;pass(derived, tx=>recordSaleInTx(tx,authority));"
  );
  const inspect = () => inspectSelection(['test/case.test.ts'], base).errors.join('\n');
  assert.match(inspect(), /recordSaleInTx.*case\.test\.ts:1 peer/u);
  writeFileSync(
    join(base, 'test/case.test.ts'),
    "import {pass} from './helper';pass(f.peer,tx=>tx.execute('select 1'));"
  );
  assert.equal(inspect(), '');
  writeFileSync(
    join(base, 'test/case.test.ts'),
    "import {spawn as launch} from 'node:child_process';launch(process.execPath,['worker'],{env:{}})"
  );
  assert.match(inspect(), /unguarded application child/u);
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
