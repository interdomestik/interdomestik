import assert from 'node:assert/strict';
import test from 'node:test';

import { harness, packageJson, trusted } from './verify-machine-harness.mjs';
import {
  M4_HOSTED_CHAIN,
  M4_HOSTED_LANE,
  M4_HOSTED_MANIFEST,
  M4_HOSTED_PROFILE,
  M4_HOSTED_SCRIPT,
} from './verify-machine-m4-profile.mjs';
import { runVerifyMachine } from './verify-machine.mjs';

const TREE = 'a'.repeat(40);
const BASE = 'b'.repeat(40);

function shortHarness() {
  const h = harness({ marker: trusted(), env: { npm_lifecycle_event: M4_HOSTED_SCRIPT } });
  const original = h.deps.exec;
  h.state.tree = TREE;
  h.state.base = BASE;
  h.deps.exec = (command, args, root) => {
    if (args.join(' ') === 'rev-parse HEAD^{tree}') return h.state.tree;
    if (args.join(' ') === 'rev-parse refs/remotes/origin/main') return h.state.base;
    return original(command, args, root);
  };
  return h;
}

test('short M4 profile keeps full contracts, audit checks and full browser gate with smoke', () => {
  assert.equal(packageJson.scripts[M4_HOSTED_SCRIPT], M4_HOSTED_CHAIN);
  assert.deepEqual(M4_HOSTED_CHAIN.split(' && '), [
    'node scripts/ci/verify-machine.mjs begin m4-pr-verify',
    'pnpm repo:size:check',
    'pnpm test:ci:contracts:parallel',
    'pnpm check:e2e-contracts',
    'pnpm lint:production-warnings',
    'pnpm db:migrations:check-journal',
    'pnpm check:tenant-guard',
    'pnpm check:architecture-boundaries',
    'node scripts/run-with-default-db-url.mjs pnpm e2e:gate',
    'node scripts/run-with-default-db-url.mjs pnpm e2e:smoke',
    'node scripts/ci/verify-machine.mjs stamp m4-pr-verify',
  ]);
});

test('the shortened profile delegates only the five named hosted commands', () => {
  const delegated = new Set([
    'pnpm test:release-gate',
    'pnpm db:rls:test:required',
    'pnpm i18n:check',
    'pnpm i18n:purity:check',
    'pnpm coverage:gate',
  ]);
  const full = packageJson.scripts['pr:verify'].split(' && ');
  const short = M4_HOSTED_CHAIN.split(' && ');
  assert.equal(full.filter(command => delegated.has(command)).length, delegated.size);
  assert.deepEqual(
    short.slice(1, -1),
    full.slice(1, -1).filter(command => !delegated.has(command))
  );
  assert.equal(M4_HOSTED_PROFILE, 'm4-jobs-api-v1');
});

test('short M4 publishes its separate lane and records profile, manifest, tree and base', () => {
  const h = shortHarness();
  try {
    assert.equal(runVerifyMachine(['begin', M4_HOSTED_LANE], h.deps), 0);
    assert.equal(runVerifyMachine(['stamp', M4_HOSTED_LANE], h.deps), 0);
    const record = h.readFinal();
    assert.equal(record.mode, 'GATE-EVIDENCE');
    assert.equal(record.lane, M4_HOSTED_LANE);
    assert.deepEqual(record.profile, {
      id: M4_HOSTED_PROFILE,
      manifest: M4_HOSTED_MANIFEST,
      tree: TREE,
      base: BASE,
    });
    assert.match(h.output.log.at(-1), /^GATE-EVIDENCE lane=m4-pr-verify head=/u);
    assert.ok(
      h.output.log.at(-1).includes(`manifest=${M4_HOSTED_MANIFEST} base=${BASE} tree=${TREE}`)
    );
    assert.ok(h.files().every(name => !name.startsWith('pr-verify-')));
  } finally {
    h.cleanup();
  }
});

test('short M4 begin cannot finish a full verification record or be finished by one', () => {
  for (const [begin, stamp] of [
    [M4_HOSTED_LANE, 'pr-verify'],
    ['pr-verify', M4_HOSTED_LANE],
  ]) {
    const h = shortHarness();
    try {
      h.deps.env.npm_lifecycle_event = begin === M4_HOSTED_LANE ? M4_HOSTED_SCRIPT : 'pr:verify';
      assert.equal(runVerifyMachine(['begin', begin], h.deps), 0);
      h.deps.env.npm_lifecycle_event = stamp === M4_HOSTED_LANE ? M4_HOSTED_SCRIPT : 'pr:verify';
      assert.equal(runVerifyMachine(['stamp', stamp], h.deps), 0);
      assert.ok(h.files().every(name => name.startsWith('pending-')));
      assert.ok(!h.output.log.some(line => line.startsWith('GATE-EVIDENCE lane=')));
    } finally {
      h.cleanup();
    }
  }
});

test('short M4 refuses an edited profile even when package and parent shell agree', () => {
  const h = shortHarness();
  try {
    const edited = M4_HOSTED_CHAIN.replace('pnpm test:ci:contracts:parallel && ', '');
    h.deps.chain.scripts = () => ({ ...packageJson.scripts, [M4_HOSTED_SCRIPT]: edited });
    h.state.parent = `sh -c ${edited}`;
    assert.equal(runVerifyMachine(['begin', M4_HOSTED_LANE], h.deps), 0);
    assert.equal(runVerifyMachine(['stamp', M4_HOSTED_LANE], h.deps), 0);
    assert.equal(h.readFinal().mode, 'PRE-CHECK');
    assert.match(h.output.log.join('\n'), /shortened M4 chain does not match/u);
  } finally {
    h.cleanup();
  }
});

test('short M4 cannot publish gate evidence after tree or base changes', () => {
  for (const field of ['tree', 'base']) {
    const h = shortHarness();
    try {
      assert.equal(runVerifyMachine(['begin', M4_HOSTED_LANE], h.deps), 0);
      h.state[field] = 'd'.repeat(40);
      assert.equal(runVerifyMachine(['stamp', M4_HOSTED_LANE], h.deps), 0);
      assert.equal(h.readFinal().mode, 'PRE-CHECK');
      assert.match(h.output.log.join('\n'), /M4 profile, tree or base changed/u);
    } finally {
      h.cleanup();
    }
  }
});

test('short M4 needs a readable Git base before recording gate evidence', () => {
  const h = shortHarness();
  try {
    h.state.base = 'missing';
    assert.equal(runVerifyMachine(['begin', M4_HOSTED_LANE], h.deps), 0);
    assert.equal(runVerifyMachine(['stamp', M4_HOSTED_LANE], h.deps), 0);
    assert.equal(h.readFinal().mode, 'PRE-CHECK');
    assert.match(h.output.log.join('\n'), /M4 profile tree and base could not be read/u);
  } finally {
    h.cleanup();
  }
});
