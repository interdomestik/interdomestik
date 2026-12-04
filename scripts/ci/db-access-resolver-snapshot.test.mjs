import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ADOPTION } from './db-access-adoption.mjs';
import { LOCK_PROJECTION_ID } from './db-access-lock-projection.mjs';
import {
  RESOLVER_SNAPSHOT,
  verifyCurrentResolverSnapshot,
} from './db-access-resolver-snapshot.mjs';
import { authenticateSnapshot, resolverFile, verifyResolverBoundary } from './db-access-trust.mjs';
import { runGit } from './db-access-git.mjs';
import {
  createTempRepo,
  rootDir,
  sealFixture,
  writeFixture,
} from './db-access-guard-test-utils.mjs';

const predecessor = '18cd1a73b12f589c69934cba862092d857434013';
// Main before the WP-05 devDependencies: same workspace, lockfile accepted by the previous snapshot.
const formerMain = 'c266f094b5249903f75e5c4e1b29e52959d30370';
// Main before the next 16.4.5 upgrade: same-size pair accepted by the previous snapshot.
const beforeNextUpgrade = 'c775e2db6c3fc083cdd605c7d2047ab25dcc9562';
// Main before the storybook 8.6.19 bump: same workspace, lockfile accepted by the previous snapshot.
const beforeStorybookBump = '15d0a013ed5a17ddae2058d96408fabc33653d01';
const beforeCrossSpawnFix = '1c076e11f9f5515b4f91f4bd58e59e61f79672ed';
const beforeWsFix = 'b87f7d2c2945c6b83c2f434019d9279a6986e5a5';
const beforeNodemailerUpdate = 'f24778833c5b38acbc1429e299e7b86a7f2b28eb';
const beforeGlobUpdate = 'f56d8682079ddc5ce1f17cb9234c915202e39d59';
const beforeDomPurifyUpdate = 'bb2b02e144ff4e76f6d16981d7a6c5ad68aacd1e';
const pair = Object.keys(RESOLVER_SNAPSHOT.files);
const current = new Map(pair.map(file => [file, fs.readFileSync(path.join(rootDir, file))]));
const readPair = ref =>
  new Map(pair.map(file => [file, runGit(['-C', rootDir, 'show', `${ref}:${file}`])]));
const formerWsPair = readPair(beforeWsFix);
const formerGlobPair = readPair(beforeGlobUpdate);
const previous = readPair(ADOPTION.commit);
const formerlyAccepted = readPair(predecessor);
function fixture(t, contents = current) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'resolver-snapshot-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, bytes] of contents) fs.writeFileSync(path.join(root, file), bytes);
  return root;
}

function assertHistoricalPairRejected(t, before) {
  const workspace = 'pnpm-workspace.yaml';
  const lock = 'pnpm-lock.yaml';
  for (const [contents, rejection] of [
    [before, `size mismatch ${workspace}`],
    [new Map([...current, [lock, before.get(lock)]]), `digest mismatch ${lock}`],
    [new Map([...current, [workspace, before.get(workspace)]]), `size mismatch ${workspace}`],
  ]) {
    const root = fixture(t, contents);
    assert.throws(() => verifyCurrentResolverSnapshot(root, ADOPTION), {
      message: `incomplete: resolver snapshot ${rejection}`,
    });
  }
}

test('production snapshot admits exactly the new pair without replacing historical adoption', t => {
  const root = fixture(t);
  const accepted = verifyCurrentResolverSnapshot(root, ADOPTION);
  assert.deepEqual([...accepted.keys()], pair);
  assert.equal(accepted.get(pair[0]), current.get(pair[0]).toString());
  assert.equal(accepted.get(pair[1]), current.get(pair[1]).toString());
  assert.equal(ADOPTION.commit, '278e33ab0dd448547fa81d4b0ff122b4d69c901e');
  assert.equal(
    ADOPTION.files['scripts/ci/db-access-baseline.json'],
    RESOLVER_SNAPSHOT.baselineSha256
  );
  assert.equal(ADOPTION.critical.length, 4);
  assert.ok(Object.isFrozen(RESOLVER_SNAPSHOT.files[pair[0]]));
  assert.equal(resolverFile('pnpm-lock.yaml'), false, 'fixture resolver semantics stay unchanged');
  assert.equal(RESOLVER_SNAPSHOT.files['pnpm-lock.yaml'].projection, LOCK_PROJECTION_ID);
  assert.equal(RESOLVER_SNAPSHOT.files['pnpm-workspace.yaml'].projection, undefined);
});

test('the lockfile keeps a size bound before it is read', t => {
  const bound = RESOLVER_SNAPSHOT.files['pnpm-lock.yaml'].maxBytes;
  assert.equal(bound, 8 * 1024 * 1024);
  const root = fixture(t, new Map([...current, ['pnpm-lock.yaml', Buffer.alloc(bound + 1, 0x20)]]));
  assert.throws(() => verifyCurrentResolverSnapshot(root, ADOPTION), {
    message: 'incomplete: resolver snapshot size bound exceeded pnpm-lock.yaml',
  });
});

test('old pair, mixed pair and same-size metadata tampering are rejected', t => {
  for (const contents of [
    previous,
    new Map([
      [pair[0], current.get(pair[0])],
      [pair[1], previous.get(pair[1])],
    ]),
  ]) {
    const root = fixture(t, contents);
    assert.throws(
      () => verifyCurrentResolverSnapshot(root, ADOPTION),
      /resolver snapshot .*mismatch/u
    );
  }
  for (const file of pair) {
    const root = fixture(t);
    const bytes = Buffer.from(current.get(file));
    bytes[bytes.length - 2] ^= 1;
    fs.writeFileSync(path.join(root, file), bytes);
    assert.throws(
      () => verifyCurrentResolverSnapshot(root, ADOPTION),
      /resolver snapshot digest mismatch/u
    );
  }
});

test('the former accepted pair and both mixed successor states are rejected', t => {
  assertHistoricalPairRejected(t, formerlyAccepted);
});

test('the immediately former lockfile with the unchanged workspace is rejected', t => {
  const formerLock = runGit(['-C', rootDir, 'show', `${formerMain}:pnpm-lock.yaml`]);
  assert.equal(formerLock.length, 713603);
  assert.equal(
    createHash('sha256').update(formerLock).digest('hex'),
    '881de32f136d92f26594ece017bd8d2f8e1d965874310906332e4627ad66929b'
  );
  assert.notDeepEqual(formerLock, current.get('pnpm-lock.yaml'));
  const root = fixture(
    t,
    new Map([
      ['pnpm-workspace.yaml', current.get('pnpm-workspace.yaml')],
      ['pnpm-lock.yaml', formerLock],
    ])
  );
  // The projection pin compares the canonical projection, not the raw size.
  assert.throws(() => verifyCurrentResolverSnapshot(root, ADOPTION), {
    message: 'incomplete: resolver snapshot digest mismatch pnpm-lock.yaml',
  });
});

test('the pair before the next 16.4.5 upgrade and both mixed states are rejected', t => {
  const before = readPair(beforeNextUpgrade);
  const expected = {
    'pnpm-workspace.yaml': [
      'cdf45a0f415af8a44caab57f1ec9c0e9cd3d2526c1387dab334b9f243c4b58b8',
      2105,
    ],
    'pnpm-lock.yaml': ['1179aca6d60550aa7b1ab89440f25deb942f6b197afb933c106fcfa4a017dc2d', 713785],
  };
  for (const file of pair) {
    const bytes = before.get(file);
    assert.equal(bytes.length, expected[file][1], `${file} keeps its size`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected[file][0]);
    assert.notDeepEqual(bytes, current.get(file));
  }
  assertHistoricalPairRejected(t, before);
});

for (const [dependency, ref, expectedWorkspace] of [
  ['storybook 8.6.19 bump', beforeStorybookBump, formerWsPair],
  ['cross-spawn 7.1.2 fix', beforeCrossSpawnFix, formerWsPair],
  ['Nodemailer update', beforeNodemailerUpdate, formerGlobPair],
]) {
  test(`the lockfile before the ${dependency} is rejected by its projection digest`, t => {
    const workspace = 'pnpm-workspace.yaml';
    const lockfile = 'pnpm-lock.yaml';
    const beforeWorkspace = runGit(['-C', rootDir, 'show', `${ref}:${workspace}`]);
    const beforeLock = runGit(['-C', rootDir, 'show', `${ref}:${lockfile}`]);
    assert.deepEqual(beforeWorkspace, expectedWorkspace.get(workspace));
    assert.notDeepEqual(beforeLock, current.get(lockfile));
    const root = fixture(t, new Map([...current, [lockfile, beforeLock]]));
    assert.throws(() => verifyCurrentResolverSnapshot(root, ADOPTION), {
      message: 'incomplete: resolver snapshot digest mismatch pnpm-lock.yaml',
    });
  });
}

test('the pair before the ws fix and both mixed states are rejected', t => {
  assertHistoricalPairRejected(t, formerWsPair);
});

test('the pairs before the Glob and DOMPurify updates and their mixed states are rejected', t => {
  assertHistoricalPairRejected(t, formerGlobPair);
  assertHistoricalPairRejected(t, readPair(beforeDomPurifyUpdate));
});

test('Terser transition rejects the former lock and retains the identical workspace', t => {
  const [workspace, lock] = pair;
  const before = readPair('c4700a5376f29d46f671addde5b82b329262cf3d');
  assert.deepEqual(before.get(workspace), current.get(workspace));
  assert.equal(
    createHash('sha256').update(before.get(lock)).digest('hex'),
    'fb22fdac1f9066b3642a7d39ea43755745b8d366f91701a4e556031f37c7a7f5'
  );
  assert.notDeepEqual(before.get(lock), current.get(lock));

  for (const contents of [before, new Map([...current, [lock, before.get(lock)]])]) {
    assert.throws(() => verifyCurrentResolverSnapshot(fixture(t, contents), ADOPTION), {
      message: 'incomplete: resolver snapshot digest mismatch pnpm-lock.yaml',
    });
  }
  const unchangedWorkspace = fixture(t, new Map([...current, [workspace, before.get(workspace)]]));
  assert.equal(
    verifyCurrentResolverSnapshot(unchangedWorkspace, ADOPTION).get(lock),
    current.get(lock).toString()
  );
});

test('Glob 14.0.7 transition rejects the former lock and retains the identical workspace', t => {
  const [workspace, lock] = pair;
  const before = readPair('57287fc3b114c2c4a679592b4dc65beba84caf2e');
  assert.deepEqual(before.get(workspace), current.get(workspace));
  assert.equal(
    createHash('sha256').update(before.get(lock)).digest('hex'),
    '316e12d4f363d82c159798343278a64c121702df88de5cbd2dca121bf0f17175'
  );
  assert.notDeepEqual(before.get(lock), current.get(lock));

  for (const contents of [before, new Map([...current, [lock, before.get(lock)]])]) {
    assert.throws(() => verifyCurrentResolverSnapshot(fixture(t, contents), ADOPTION), {
      message: 'incomplete: resolver snapshot digest mismatch pnpm-lock.yaml',
    });
  }
  const unchangedWorkspace = fixture(t, new Map([...current, [workspace, before.get(workspace)]]));
  assert.equal(
    verifyCurrentResolverSnapshot(unchangedWorkspace, ADOPTION).get(lock),
    current.get(lock).toString()
  );
});

test('missing, symlinked, non-file and case-ambiguous metadata fail closed', t => {
  for (const file of pair) {
    for (const mode of ['missing', 'symlink', 'directory', 'alias']) {
      const root = fixture(t);
      const full = path.join(root, file);
      fs.rmSync(full);
      if (mode === 'symlink') fs.symlinkSync(path.join(rootDir, file), full);
      if (mode === 'directory') fs.mkdirSync(full);
      if (mode === 'alias')
        fs.writeFileSync(path.join(root, file.toUpperCase()), current.get(file));
      assert.throws(
        () => verifyCurrentResolverSnapshot(root, ADOPTION),
        /resolver snapshot (missing or ambiguous|non-regular)/u
      );
    }
  }
});

test('snapshot cannot authenticate another adoption, tree or baseline', t => {
  const root = fixture(t);
  for (const change of [
    { commit: '0'.repeat(40) },
    { tree: '0'.repeat(40) },
    { files: { ...ADOPTION.files, 'scripts/ci/db-access-baseline.json': '0'.repeat(64) } },
  ])
    assert.throws(
      () => verifyCurrentResolverSnapshot(root, { ...ADOPTION, ...change }),
      /adoption mismatch/u
    );
});

test('snapshot changes only workspace comparison; package, config, hook and extra resolver changes still reject', () => {
  const root = createTempRepo();
  for (const [file, bytes] of previous) writeFixture(root, file, bytes);
  sealFixture(root);
  const epoch = JSON.parse(fs.readFileSync(path.join(root, '.fixture-adoption.json'), 'utf8'));
  const trusted = authenticateSnapshot(root, epoch);
  for (const [file, bytes] of current) writeFixture(root, file, bytes);
  const accepted = verifyCurrentResolverSnapshot(root, ADOPTION);
  assert.throws(
    () => verifyResolverBoundary(root, trusted),
    /resolver boundary changed pnpm-workspace/u
  );
  assert.doesNotThrow(() => verifyResolverBoundary(root, trusted, accepted));
  for (const [file, bytes] of [
    ['apps/web/package.json', '{"dependencies":{"evil":"1"}}'],
    ['apps/web/tsconfig.json', '{"compilerOptions":{"paths":{"*": ["evil/*"]}}}'],
    ['.pnpmfile.cjs', 'module.exports={hooks:{readPackage(p){return p}}};'],
    ['packages/evil/package.json', '{"name":"evil"}'],
  ]) {
    const original = fs.existsSync(path.join(root, file))
      ? fs.readFileSync(path.join(root, file))
      : undefined;
    writeFixture(root, file, bytes);
    assert.throws(
      () => verifyResolverBoundary(root, trusted, accepted),
      /resolver boundary changed/u
    );
    if (original) writeFixture(root, file, original);
    else fs.rmSync(path.join(root, file));
  }
});
