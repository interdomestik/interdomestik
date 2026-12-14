import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  allowance,
  checkClient,
  checkIdentity,
  install,
  requireProof,
  validate,
} from './observer.mjs';
import { overlaps } from './overlaps.mjs';
import { supervise } from './supervisor.mjs';
import { contention } from './contention.mjs';

export const proofDirectory = t => {
  const path = mkdtempSync(join(tmpdir(), 'pool-proof-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};

const client = (max, reserve = () => Promise.resolve()) =>
  Object.assign(() => {}, { begin() {}, unsafe() {}, end() {}, reserve, options: { max } });
// A driver double has a fixed number of real leases independent of options.max.
function pool(size) {
  const available = Array.from({ length: size }, (_, i) => i + 1);
  const queue = [];
  const driver = client(1, async () => {
    const pid = available.pop() ?? (await new Promise(resolve => queue.push(resolve)));
    return {
      unsafe: () => Promise.resolve([{ pid }]),
      release() {
        if (queue.length) queue.shift()(pid);
        else available.push(pid);
      },
    };
  });
  Object.assign(driver.options, { user: 'login', database: 'db' });
  driver.begin = work => {
    let active = 'login';
    const tx = () =>
      Promise.resolve([
        {
          login: 'login',
          active,
          database: 'db',
          version: '170012',
          restricted: true,
          secure: true,
          pid: 1,
        },
      ]);
    tx.unsafe = () => {
      active = 'restricted';
      return Promise.resolve();
    };
    return work(tx);
  };
  return driver;
}

function publish(proof, realm, admin, rls) {
  proof.inject(admin, rls, 'login', 'db');
  realm.queryClientAdmin = admin;
  realm.queryClientRls = rls;
}

export function registerRuntimeCases(dir, enabled) {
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

  test('reset is terminal for both registration and publication', async t => {
    const { proof, realm } = setup(t);
    publish(proof, realm, pool(1), pool(1));
    const closing = proof.reset();
    assert.throws(
      () => proof.inject(client(1), client(1), 'login', 'db'),
      /publication after reset/u
    );
    await closing;
    assert.throws(() => {
      realm.queryClientAdmin = client(1);
    }, /publication after reset/u);
    await proof.finish();
  });
  for (const slot of ['admin', 'rls']) {
    test('a disguised oversized ' + slot + ' pool cannot produce a receipt', async t => {
      const previous = process.exitCode;
      t.after(() => {
        process.exitCode = previous;
      });
      const { proof, realm, binding } = setup(t);
      publish(proof, realm, pool(slot === 'admin' ? 4 : 1), pool(slot === 'rls' ? 4 : 1));
      await assert.rejects(proof.ready(), /capacity violation: extra acquisition did not wait/u);
      assert.throws(
        () => validate(process.env.POOL_PROOF_DIR, { child: binding.file }),
        /missing attestation/u
      );
    });
  }
  test('overlap capacity holds all declared backends and resumes a waiter', async () => {
    await contention(pool(2), 2);
    await assert.rejects(contention(pool(4), 2), /capacity violation/u);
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
    for (const value of [0, 2, -1, '1', Number.NaN, undefined])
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
}
