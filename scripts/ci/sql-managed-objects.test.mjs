import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { evaluateModularityGuard } from '../lib/modularity-guard.mjs';
import { structuredArtifactOwner } from '../modularity-guard-policy.mjs';
import { commit, initRepo, tempDir, writeTree } from './fixtures/server-mutation-check/harness.mjs';
import { loadSqlManagedObjects, SQL_REGISTRY_FILES } from './sql-managed-objects.mjs';

const first = 'scripts/ci/sql-managed-objects.json';
const next = 'scripts/ci/sql-managed-objects.d/0127.json';
const unlisted = 'scripts/ci/sql-managed-objects.d/9999.json';
const entry = (key, value = 'value') => ({ key, value, migration: '0127_example' });
const json = objects => `${JSON.stringify({ objects }, null, 2)}\n`;
const emptyShards = Object.fromEntries(SQL_REGISTRY_FILES.map(file => [file, json([])]));

test('interleaved shards reproduce the single-file registry in code-unit order', t => {
  const root = tempDir(t, 'sql-union-');
  const original = {
    about: 'fixture',
    objects: [entry('Z'), entry('a', "WHERE x = 'a  b'"), entry('b'), entry('z')],
  };
  const [zUpper, a, b, z] = original.objects;
  writeTree(root, {
    ...emptyShards,
    [first]: JSON.stringify({ about: original.about, objects: [a, z] }),
    [next]: json([zUpper, b]),
  });
  assert.deepEqual(loadSqlManagedObjects(root), original);
});

test('replacing a shard path just before reading cannot change the checked contents', t => {
  const root = tempDir(t, 'sql-replace-');
  writeTree(root, { ...emptyShards, [first]: json([entry('original')]), replacement: json([]) });
  const { readFileSync } = fs;
  t.mock.method(
    fs,
    'readFileSync',
    (...args) => {
      fs.renameSync(path.join(root, 'replacement'), path.join(root, first));
      return readFileSync(...args);
    },
    { times: 1 }
  );
  assert.deepEqual(loadSqlManagedObjects(root).objects, [entry('original')]);
});

test('a listed shard cannot be a symlink or a directory', t => {
  const root = tempDir(t, 'sql-nonregular-');
  writeTree(root, emptyShards);
  const location = path.join(root, next);
  const error = { message: `missing or non-regular SQL registry shard: ${next}` };
  fs.unlinkSync(location);
  fs.symlinkSync(path.join(root, first), location);
  assert.throws(() => loadSqlManagedObjects(root), error);
  fs.unlinkSync(location);
  fs.mkdirSync(location);
  assert.throws(() => loadSqlManagedObjects(root), error);
});

test('a later shard cannot repeat or override a key in the first shard', t => {
  const root = initRepo(tempDir(t, 'sql-duplicate-'));
  const baseRef = commit(root, { ...emptyShards, [first]: json([entry('a')]) });
  for (const value of ['value', 'changed']) {
    writeTree(root, { [next]: json([entry('a', value)]) });
    assert.throws(() => loadSqlManagedObjects(root), /duplicate registry key a/u);
  }
  const { violations } = evaluateModularityGuard({ root, baseRef });
  assert.ok(violations.some(v => v.reason.includes('duplicate registry key a')));
});

test('the merge never repairs unsorted input or drops a malformed shard', t => {
  const root = tempDir(t, 'sql-order-');
  for (const file of [first, next]) {
    writeTree(root, { ...emptyShards, [file]: json([entry('b'), entry('a')]) });
    assert.throws(() => loadSqlManagedObjects(root), /unsorted registry key/u);
    writeTree(root, { [file]: '{}\n' });
    assert.throws(() => loadSqlManagedObjects(root), /invalid SQL registry shard/u);
  }
});

test('an unlisted file is rejected even if it contains no objects', t => {
  const root = initRepo(tempDir(t, 'sql-extra-'));
  const baseRef = commit(root, emptyShards);
  writeTree(root, { [unlisted]: json([]) });
  assert.throws(() => loadSqlManagedObjects(root), /unlisted SQL registry shard/u);
  const { violations } = evaluateModularityGuard({ root, baseRef });
  assert.ok(violations.some(v => v.file === unlisted && v.reason === 'structured-owner-required'));
});

test('deleting a listed shard or the entire directory fails even with no added files', t => {
  const root = initRepo(tempDir(t, 'sql-missing-'));
  const baseRef = commit(root, emptyShards);
  writeTree(root, { [next]: null });
  assert.throws(() => loadSqlManagedObjects(root), /missing .*0127\.json/u);
  fs.rmSync(path.dirname(path.join(root, next)), { recursive: true });
  assert.throws(() => loadSqlManagedObjects(root), /missing SQL registry shard directory/u);
  const { violations } = evaluateModularityGuard({ root, baseRef });
  assert.ok(violations.some(v => v.reason.includes('missing SQL registry shard directory')));
});

test('only listed continuations share the registry owner, exact byte limit and canonical JSON rule', t => {
  const root = initRepo(tempDir(t, 'sql-budget-'));
  const baseRef = commit(root, emptyShards);
  const check = text => {
    writeTree(root, { [next]: text });
    return evaluateModularityGuard({ root, baseRef }).violations.map(v => [v.file, v.reason]);
  };
  const sized = n => json([entry('a', 'x'.repeat(n))]);
  const limit = 192 * 1024 - Buffer.byteLength(sized(0));
  assert.deepEqual(check(sized(limit)), []);
  assert.deepEqual(check(sized(limit + 1)), [[next, 'structured-byte-budget']]);
  assert.deepEqual(check('{"objects":[]}\n'), [[next, 'structured-noncanonical-json']]);
  assert.equal(structuredArtifactOwner(next), structuredArtifactOwner(first));
  assert.equal(structuredArtifactOwner(unlisted), null);
});
