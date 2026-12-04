import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { codeLoginProofPaths, createCodeLoginProofRoot } from './code-login-proof-paths.mjs';

const refusal = /Code-login proof path was refused/u;

function task(t) {
  const root = createCodeLoginProofRoot();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, 'closed');
  mkdirSync(directory, { mode: 0o700 });
  return { root, directory };
}

test('uses only a canonical task root and a known private mode', t => {
  const { root, directory } = task(t);
  assert.equal(path.dirname(root), realpathSync('/tmp'));
  const proof = codeLoginProofPaths(directory);
  assert.equal(proof.mode, 'closed');
  assert.equal(proof.directory, directory);
  assert.equal(proof.file('state', 'ks.json'), path.join(directory, 'state', 'ks.json'));
  assert.equal(
    proof.subdirectory('setup', 'artifacts'),
    path.join(directory, 'setup', 'artifacts')
  );
  for (const invalid of [
    '',
    null,
    root,
    '/var/tmp/interdomestik-code-login-aaaaaa/closed',
    'closed',
    `${directory}/`,
    `${root}/./closed`,
    `${root}/absent/../closed`,
    path.join(root, 'unsupported'),
    path.join(root, 'absent'),
  ]) {
    assert.throws(() => codeLoginProofPaths(invalid), refusal);
  }
});

test('refuses permissive and symlinked roots or modes', t => {
  const { root, directory } = task(t);
  const { root: otherRoot, directory: otherDirectory } = task(t);
  chmodSync(root, 0o755);
  assert.throws(() => codeLoginProofPaths(directory), refusal);
  chmodSync(root, 0o700);
  chmodSync(directory, 0o755);
  assert.throws(() => codeLoginProofPaths(directory), refusal);
  chmodSync(directory, 0o700);
  symlinkSync(otherDirectory, path.join(root, 'absent'));
  assert.throws(() => codeLoginProofPaths(path.join(root, 'absent')), refusal);
  const alias = `${root.slice(0, -6)}${randomBytes(3).toString('hex')}`;
  symlinkSync(otherRoot, alias);
  t.after(() => rmSync(alias, { force: true }));
  assert.throws(() => codeLoginProofPaths(path.join(alias, 'closed')), refusal);
});

test('checks existing directories and files without following links', t => {
  const { directory } = task(t);
  const { directory: other } = task(t);
  const proof = codeLoginProofPaths(directory);
  mkdirSync(path.join(directory, 'state'), { mode: 0o700 });
  writeFileSync(path.join(directory, 'state', 'ks.json'), '{}', { mode: 0o600 });
  assert.equal(proof.file('state', 'ks.json'), path.join(directory, 'state', 'ks.json'));
  symlinkSync(other, path.join(directory, 'auth'));
  symlinkSync(path.join(other, 'missing.json'), path.join(directory, 'report.json'));
  assert.throws(() => proof.file('auth', 'ks', 'member.json'), refusal);
  assert.throws(() => proof.file('report.json'), refusal);
  assert.throws(() => proof.file('state'), refusal);
  assert.throws(() => proof.subdirectory('state', 'ks.json'), refusal);
  for (const name of ['', '.', '..', '/tmp', 'state/ks.json', 'state\\ks.json']) {
    assert.throws(() => proof.file(name), refusal);
  }
});

test('a retained proof handle refuses a replaced mode directory', t => {
  const { root, directory } = task(t);
  const { directory: other } = task(t);
  const proof = codeLoginProofPaths(directory);
  renameSync(directory, path.join(root, 'old'));
  symlinkSync(other, directory);
  assert.throws(() => proof.file('server.json'), refusal);
});
