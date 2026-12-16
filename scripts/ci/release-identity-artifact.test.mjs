import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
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
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { MANIFEST, buildInventory } from './release-artifact/artifact.mjs';
import { producerIdentity, releaseStamp } from './release-artifact/build.mjs';
import { artifactPath } from './release-artifact/paths.mjs';
import { encode, sha256 } from './release-identity/entry.mjs';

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
  const call = (command, target = inventory) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL(`./${command}.mjs`, import.meta.url)),
        '--release-v2',
        request,
        output,
        target,
      ],
      { encoding: 'utf8', env: { RUNNER_TEMP: root } }
    );
  return { root, output, inventory, call };
}

const ci = fileURLToPath(new URL('.', import.meta.url));
const checkout = fileURLToPath(new URL('../../', import.meta.url));
function verifyDownload(input, expected, runnerTemp = checkout) {
  return spawnSync(process.execPath, ['release-artifact/handoff.mjs', 'verify-download', input], {
    cwd: ci,
    encoding: 'utf8',
    env: { RUNNER_TEMP: runnerTemp, RELEASE_UPLOAD_DIGEST: sha256(readFileSync(expected)) },
  });
}

test('verify-download reads a relative file from scripts/ci inside RUNNER_TEMP', () => {
  const file = 'release-artifact/artifact.mjs';
  const result = verifyDownload(file, join(ci, file));
  assert.equal(result.status, 0, result.stderr);
});

test('verify-download never substitutes the checkout copy of a missing relative file', () => {
  const result = verifyDownload('AGENTS.md', join(checkout, 'AGENTS.md'));
  assert.equal(result.status, 1, result.stderr);
});

test('verify-download refuses a relative escape even with the correct file digest', () => {
  const file = 'release-artifact/artifact.mjs';
  for (const result of [
    verifyDownload('../../AGENTS.md', join(checkout, 'AGENTS.md'), ci),
    verifyDownload(file, join(ci, file), join(ci, 'release-identity')),
    verifyDownload(`release-artifact/../${file}`, join(ci, file)),
  ]) {
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stderr.trim(), 'HANDOFF_RESTORE_REFUSED');
  }
});

test('release paths reject traversal before normalization, absolute escapes and prefix siblings', t => {
  const { output, inventory } = fixture(t);
  const resolve = input => artifactPath(output, input, 'OUTPUT_INVENTORY_REFUSED');
  const canonical = realpathSync(output);
  assert.equal(resolve('static/.hidden'), join(canonical, 'static/.hidden'));
  assert.equal(resolve(join(output, 'new')), join(canonical, 'new'));
  assert.equal(resolve(join(canonical, 'new')), join(canonical, 'new'));
  for (const input of [
    '.',
    '..',
    'static/../new',
    '../inventory.json',
    inventory,
    output + '-other',
  ]) {
    assert.throws(() => resolve(input), /OUTPUT_INVENTORY_REFUSED/u, input);
  }
});

test('existing files, new leaves and link metadata stay in the same artifact tree', t => {
  const { root, output } = fixture(t);
  symlinkSync(root, join(output, 'redirect'));
  symlinkSync('../request.json', join(output, 'external'));
  symlinkSync('../absent', join(output, 'dangling'));
  const resolve = (input, mode) => artifactPath(output, input, 'OUTPUT_IDENTITY_REFUSED', mode);
  for (const input of ['redirect/request.json', 'redirect/new', 'external', 'dangling']) {
    for (const mode of ['plain', 'follow', 'entry']) {
      assert.throws(() => resolve(input, mode), /OUTPUT_IDENTITY_REFUSED/u, input);
    }
  }
  assert.throws(() => resolve('link', 'plain'), /OUTPUT_IDENTITY_REFUSED/u);
  assert.equal(resolve('link', 'entry'), join(output, 'link'));
  assert.equal(resolve('link', 'follow'), realpathSync(join(output, 'static/.hidden')));
});

test('the v2 CLI refuses an escaped inventory destination before creating the manifest', t => {
  const { root, output, call } = fixture(t);
  const outside = mkdtempSync(join(tmpdir(), 'outside-inventory-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  symlinkSync(outside, join(root, 'redirect'));
  for (const target of [join(outside, 'new'), join(root, 'redirect/new'), 'output/../new']) {
    const result = call('hash-vercel-output', target);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /OUTPUT_INVENTORY_REFUSED/u);
    assert.equal(existsSync(join(output, MANIFEST)), false);
    assert.equal(existsSync(join(root, 'new')), false);
    assert.equal(existsSync(join(outside, 'new')), false);
  }
});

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
