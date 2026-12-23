import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { require as load } from 'tsx/cjs/api';
import { receiptPath } from './pool-proof/observer.mjs';
import { readRegularFile } from './pool-proof/office-selection.mjs';
import { confinedPath, proofPath, standaloneServerPath } from './pool-proof/paths.mjs';
import { proofDirectory } from './pool-proof/runtime.test-support.mjs';

const { writeBrowserProof } = load(
  '../../apps/web/e2e/gate/test/browser-proof.ts',
  import.meta.url
);

test('the server accepts one fixed standalone entry and refuses aliases or extra arguments', t => {
  const root = realpathSync(proofDirectory(t));
  const dir = join(root, 'apps/web/.next/standalone');
  const nested = join(dir, 'apps/web/server.js');
  const flat = join(dir, 'server.js');
  mkdirSync(join(dir, 'apps/web'), { recursive: true });
  writeFileSync(nested, '');
  symlinkSync(nested, flat);
  for (const argv of [[], ['--version'], [join(root, 'server.js')], [nested, 'extra'], [flat]])
    assert.throws(() => standaloneServerPath(root, argv), /invalid standalone server/u);
  rmSync(flat);
  writeFileSync(flat, '');
  for (const entry of [nested, flat]) assert.equal(standaloneServerPath(root, [entry]), entry);
});

test('office inputs are read only from regular files', t => {
  const root = proofDirectory(t);
  const [file, link, fifo] = ['file', 'link', 'fifo'].map(name => join(root, name));
  writeFileSync(file, 'office');
  symlinkSync(file, link);
  execFileSync('/usr/bin/mkfifo', [fifo]);
  assert.equal(readRegularFile(file), 'office');
  assert.throws(() => readRegularFile(link), { code: 'ELOOP' });
  for (const path of [root, fifo])
    assert.throws(() => readRegularFile(path), /non-regular office input/u);
});

test('worktree outputs stay below the selected root even for a new leaf', t => {
  const root = proofDirectory(t);
  const other = proofDirectory(t);
  assert.equal(confinedPath(root, 'new'), join(realpathSync(root), 'new'));
  assert.throws(() => confinedPath(root, '../outside'), /RELEASE_PATH_REJECTED/u);
  assert.throws(() => confinedPath(root, root + '-sibling/new'), /RELEASE_PATH_REJECTED/u);
  assert.throws(() => confinedPath(root, join(other, 'new')), /RELEASE_PATH_REJECTED/u);
  symlinkSync(other, join(root, 'linked'));
  assert.throws(() => confinedPath(root, 'linked/new'), /RELEASE_PATH_REJECTED/u);
});

test('receipt and start files cannot follow links outside the proof folder', t => {
  const folder = proofDirectory(t);
  const other = proofDirectory(t);
  for (const start of [true, false]) {
    const file = receiptPath(folder, 'worker', start);
    symlinkSync(join(other, basename(file)), file);
    assert.throws(() => receiptPath(folder, 'worker', start), /invalid output path/u);
  }
  assert.throws(() => proofPath(tmpdir(), 'expected'), /invalid proof directory/u);
  assert.throws(() => proofPath(folder, '../attested'), /RELEASE_PATH_REJECTED/u);
});

test('browser markers are optional, confined and exclusive', t => {
  const folder = mkdtempSync(join(tmpdir(), 'f1-browser-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const marker = join(folder, 'completed');
  writeBrowserProof(undefined, 'completed', 'cash');
  assert.equal(existsSync(marker), false);
  writeBrowserProof(folder, 'attempt.json', '{}');
  writeBrowserProof(folder, 'completed', 'sponsor');
  assert.equal(readFileSync(join(folder, 'attempt.json'), 'utf8'), '{}');
  assert.equal(readFileSync(marker, 'utf8'), 'sponsor');
  assert.throws(() => writeBrowserProof(folder, 'completed', 'cash'), { code: 'EEXIST' });
  assert.throws(() => writeBrowserProof(tmpdir(), 'completed', 'cash'), /invalid proof directory/u);
});
