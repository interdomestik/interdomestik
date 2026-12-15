import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MANIFEST, buildInventory } from './release-artifact/artifact.mjs';
import { producerIdentity, releaseStamp } from './release-artifact/build.mjs';
import { encode } from './release-identity/entry.mjs';

const receipt = {
  environment: 'staging',
  sha: 'a'.repeat(40),
  workflowSha: 'a'.repeat(40),
  runId: 123,
  runAttempt: 1,
};
const stamp = releaseStamp(receipt, 'b'.repeat(64), `staging-123-1-${'c'.repeat(32)}`);
const producer = producerIdentity(receipt, stamp.buildId);
const image = `sha256:${'d'.repeat(64)}`;
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'release-inventory-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, 'output');
  mkdirSync(join(output, 'static'), { recursive: true });
  writeFileSync(join(output, 'static/.hidden'), 'asset');
  writeFileSync(join(output, 'config.json'), '{}');
  symlinkSync('static/.hidden', join(output, 'link'));
  const request = join(root, 'request.json');
  const inventory = join(root, 'inventory.json');
  writeFileSync(request, encode({ stamp, producer, imageDigest: image }));
  const call = command =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL(`./${command}.mjs`, import.meta.url)),
        '--release-v2',
        request,
        output,
        inventory,
      ],
      { encoding: 'utf8' }
    );
  return { output, inventory, call };
}

test('actual v2 CLIs sign the full tree projection and refuse every manifest field change', t => {
  const { output, inventory, call } = fixture(t);
  const result = call('hash-vercel-output');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^sha256:[a-f0-9]{64}\n$/u);
  assert.equal(call('verify-vercel-attestation').stdout, result.stdout);
  const file = join(output, MANIFEST);
  const original = readFileSync(file);
  const manifest = JSON.parse(original);
  for (const key of Object.keys(manifest)) {
    writeFileSync(file, encode({ ...manifest, [key]: 'invalid' }));
    assert.equal(call('verify-vercel-attestation').status, 1, key);
  }
  writeFileSync(file, original);
  writeFileSync(inventory, '{"version":1,"version":1}');
  assert.equal(call('verify-vercel-attestation').status, 1);
  writeFileSync(inventory, Buffer.alloc(16 * 1024 * 1024 + 1));
  assert.equal(call('verify-vercel-attestation').status, 1);
});

test('bytes, effective permission bits and link targets affect inventory', t => {
  const { output } = fixture(t);
  const calculate = () => buildInventory(output, stamp, image, producer).buildDigest;
  const prior = calculate();
  const path = join(output, 'static/.hidden');
  writeFileSync(path, 'different asset');
  const bytes = calculate();
  assert.notEqual(bytes, prior);
  chmodSync(path, 0o755);
  const mode = calculate();
  assert.notEqual(mode, bytes);
  rmSync(join(output, 'link'));
  symlinkSync('config.json', join(output, 'link'));
  assert.notEqual(calculate(), mode);
});

for (const target of ['../escape', 'missing', 'link', '/tmp/escape']) {
  test(`inventory CLI refuses unsafe or cyclic link ${target}`, t => {
    const { output, call } = fixture(t);
    rmSync(join(output, 'link'));
    symlinkSync(target, join(output, 'link'));
    assert.equal(call('hash-vercel-output').status, 1);
  });
}

test('inventory CLI requires deployable bytes', t => {
  const { output, call } = fixture(t);
  rmSync(join(output, 'config.json'));
  rmSync(join(output, 'link'));
  rmSync(join(output, 'static/.hidden'));
  assert.equal(call('hash-vercel-output').status, 1);
});
