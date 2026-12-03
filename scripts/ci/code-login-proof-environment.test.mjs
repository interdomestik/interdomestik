import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assertCodeLoginProofEnvironment } from './code-login-proof-environment.mjs';

function proofRoots(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'code-login-proof-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const checkout = path.join(root, 'checkout');
  const standalone = path.join(root, 'standalone');
  mkdirSync(checkout);
  mkdirSync(standalone);
  return { checkout, standalone };
}

test('the closed serving-process proof requires its own exact closed setting', () => {
  assert.doesNotThrow(() =>
    assertCodeLoginProofEnvironment({ mode: 'closed', env: { IDENTITY_CODE_LOGIN: 'closed' } })
  );
  for (const env of [
    {},
    { IDENTITY_CODE_LOGIN: '' },
    { IDENTITY_CODE_LOGIN: 'open' },
    { IDENTITY_CODE_LOGIN: 'CLOSED' },
    Object.create({ IDENTITY_CODE_LOGIN: 'closed' }),
  ]) {
    assert.throws(
      () => assertCodeLoginProofEnvironment({ mode: 'closed', env }),
      /serving process must have an explicit closed code-login setting/u
    );
  }
});

test('the absent proof requires no final key and checks both loader roots', t => {
  const roots = proofRoots(t);
  writeFileSync(path.join(roots.checkout, '.env.example'), 'IDENTITY_CODE_LOGIN=closed\n');
  const prove = (env = {}) => assertCodeLoginProofEnvironment({ mode: 'absent', env, ...roots });
  assert.doesNotThrow(() => prove());
  for (const value of ['', 'closed', undefined]) {
    assert.throws(
      () => prove({ IDENTITY_CODE_LOGIN: value }),
      /serving process must omit the code-login setting/u
    );
  }

  const sourceEnv = path.join(roots.checkout, '.env.local');
  writeFileSync(sourceEnv, 'IDENTITY_CODE_LOGIN=\n');
  assert.throws(() => prove(), /loadable environment files/u);
  rmSync(sourceEnv);
  const serverEnv = path.join(roots.standalone, '.env');
  symlinkSync(path.join(roots.checkout, '.env.example'), serverEnv);
  assert.throws(() => prove(), /loadable environment files/u);
  rmSync(serverEnv);

  rmSync(roots.standalone, { recursive: true });
  assert.throws(() => prove(), /could not inspect the proof roots/u);
});

test('absence requires both roots and unknown proof modes fail closed', () => {
  assert.throws(
    () => assertCodeLoginProofEnvironment({ mode: 'absent', env: {} }),
    /requires the checkout and standalone proof roots/u
  );
  assert.throws(
    () => assertCodeLoginProofEnvironment({ mode: 'open', env: {} }),
    /Unsupported closed code-login proof mode/u
  );
});
