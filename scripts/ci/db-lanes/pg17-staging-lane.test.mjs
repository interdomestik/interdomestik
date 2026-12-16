import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { A1_RESET_ADMISSION } from '../tenant-guard/a1-reset-admission.mjs';
import { pg17StagingLane } from './pg17-staging-lane.mjs';

const workflow = '.github/workflows/ci-pg17-staging.yml';
const workflowRunner = 'scripts/ci/staging-pg17-a1.sh';
const proofRun = 'bash scripts/ci/staging-pg17-proof.sh';
const chainedRun = `${proofRun} && bash ${workflowRunner}`;
const recoveryRunner = 'scripts/ci/staging-pg17-runtime-recovery.sh';
const recoveryRun = `${chainedRun} && bash ${recoveryRunner}`;
const protectedRunner = 'scripts/ci/staging-db-reset-pg17.sh';
const protectedTail = ` && bash ${protectedRunner}`;
const workflowSource = () => readFileSync(workflow, 'utf8').replace(protectedTail, '');
const recoveryTest = 'packages/database/test/pg17/staging-runtime-recovery.test.ts';
const recoveryLane = 'conditional/pg17-staging-runtime-recovery';
const manifest = 'packages/database/package.json';
const runner = 'packages/database/test/pg17/a1-reset-disposable.sh';
const tests = ['disposable', 'receipt'].map(
  name => `packages/database/test/pg17/a1-reset-${name}.test.ts`
);
const ordinaryLane = 'conditional/pg17-staging-fresh';
const a1Lane = 'conditional/pg17-a1-reset';
const a1Runner = readFileSync(
  new URL('./tests/fixtures/a1-reset-disposable.sh.txt', import.meta.url),
  'utf8'
);

function setup() {
  const inputs = new Map([
    [workflow, workflowSource().replace(recoveryRun, chainedRun)],
    [workflowRunner, readFileSync(workflowRunner, 'utf8')],
    [recoveryRunner, readFileSync(recoveryRunner, 'utf8')],
    [manifest, JSON.stringify({ name: '@interdomestik/database', scripts: {} })],
  ]);
  const read = file => {
    if (inputs.has(file)) return inputs.get(file);
    if (file === workflowRunner || file === recoveryRunner || file.startsWith('packages/database/'))
      throw Object.assign(new Error(file), { code: 'ENOENT' });
    return readFileSync(file, 'utf8');
  };
  const script = value => {
    inputs.set(
      manifest,
      JSON.stringify({
        name: '@interdomestik/database',
        scripts: { 'test:a1-reset:pg17': value },
      })
    );
  };
  function deliver() {
    script('bash test/pg17/a1-reset-disposable.sh');
    for (const file of [
      ...A1_RESET_ADMISSION.files.map(({ file }) => file),
      ...tests,
      'packages/database/test/pg17/a1-reset-disposable.fixture.ts',
      'packages/database/test/a1-reset-dependencies.test.ts',
      'packages/database/test/a1-reset-provenance.test.ts',
    ]) {
      inputs.set(file, '// fixture source');
    }
    inputs.set(runner, a1Runner);
  }
  return { inputs, script, deliver, lanes: () => pg17StagingLane(read) };
}

test('PG17 grants only existing proof credit before A1 arrives and separates both A1 suites afterward', () => {
  const { deliver, lanes } = setup();
  const before = lanes();
  assert.deepEqual(before, [
    {
      name: ordinaryLane,
      files: [
        'packages/database/test/pg17/staging-fresh-release.test.ts',
        'packages/database/test/pg17/staging-reset-transaction.test.ts',
      ],
    },
  ]);
  deliver();
  assert.deepEqual(lanes(), [...before, { name: a1Lane, files: tests }]);
});

test('PG17 recovery gets its own credit only in the exact established chain', () => {
  const { inputs, deliver, lanes } = setup();
  deliver();
  const prior = lanes();
  const source = workflowSource();
  const runner = inputs.get(recoveryRunner);
  const load = () => {
    inputs.set(workflow, source);
    inputs.set(recoveryRunner, runner);
    inputs.set(recoveryTest, '// recovery suite');
  };
  load();
  assert.deepEqual(lanes(), [...prior, { name: recoveryLane, files: [recoveryTest] }]);
  for (const changed of [
    source.replace(recoveryRun, `${chainedRun}\n      - run: bash ${recoveryRunner}`),
    ...[recoveryRunner, 'scripts/ci/runtime-attestation/**'].map(path =>
      source.replace(`      - '${path}'\n`, '')
    ),
  ]) {
    assert.notEqual(changed, source);
    inputs.set(workflow, changed);
    assert.deepEqual(lanes(), prior);
  }
  for (const [file, changes] of [
    [recoveryTest, [undefined, '  ']],
    [
      recoveryRunner,
      [
        undefined,
        '',
        `${runner}\n`,
        runner.replace('postgres:17.12', 'postgres:17.11'),
        runner.replace('test/pg17/staging-runtime-recovery.test.ts', ''),
        runner.replace('test/pg17/staging-runtime-recovery.test.ts', 'test/pg17/*.test.ts'),
        '#!/bin/bash\nexit 0\n',
      ],
    ],
  ]) {
    for (const change of changes) {
      load();
      if (change === undefined) inputs.delete(file);
      else inputs.set(file, change);
      assert.deepEqual(lanes(), prior);
    }
  }
  load();
  for (const run of [
    `bash ${recoveryRunner} && ${chainedRun}`,
    `${chainedRun} || bash ${recoveryRunner}`,
    `${recoveryRun} && true`,
    `${chainedRun} && true`,
  ]) {
    inputs.set(workflow, source.replace(recoveryRun, run));
    assert.deepEqual(lanes(), []);
  }
  inputs.set(
    workflow,
    source.replace(`        run: ${recoveryRun}`, `        if: false\n        run: ${recoveryRun}`)
  );
  assert.deepEqual(lanes(), []);
});

test('PG17 rejects partial A1 delivery, including a script-only or source-only change', () => {
  const { inputs, script, deliver, lanes } = setup();
  script('bash test/pg17/a1-reset-disposable.sh');
  assert.throws(lanes, /Incomplete A1 PG17 delivery/u);
  script(undefined);
  inputs.set(A1_RESET_ADMISSION.files[0].file, '');
  assert.throws(lanes, /Incomplete A1 PG17 delivery/u);
  deliver();
  for (const file of [runner, ...tests, A1_RESET_ADMISSION.files[0].file]) {
    const source = inputs.get(file);
    inputs.delete(file);
    assert.throws(lanes, /Incomplete A1 PG17 delivery/u);
    inputs.set(file, source);
  }
  script('echo passed');
  assert.throws(lanes, /expected package script/u);
});

test('PG17 rejects a runner without an independent fixture or both exact test selections', () => {
  const { inputs, deliver, lanes } = setup();
  deliver();
  for (const source of [
    a1Runner.replace('docker run --detach --pull=never', 'docker start'),
    a1Runner.replace(' test/pg17/a1-reset-receipt.test.ts', ''),
    a1Runner.replace('test/pg17/a1-reset-disposable.test.ts', 'test/pg17/*.test.ts'),
  ]) {
    inputs.set(runner, source);
    assert.throws(lanes, /Unproven A1 PG17 runner/u);
  }
});

test('PG17 withdraws credit when the chained invocation or A1 dispatcher is unproven', () => {
  const { inputs, deliver, lanes } = setup();
  deliver();
  const source = inputs.get(workflow);
  const dispatcher = inputs.get(workflowRunner);
  const ordinaryOnly = [
    source.replace(chainedRun, proofRun),
    source.replace(`      - '${workflowRunner}'\n`, ''),
    source.replace("      - 'scripts/ci/tenant-guard/a1-reset-admission.mjs'\n", ''),
    source.replace("      - 'scripts/ci/tenant-guard/rules-digest.mjs'\n", ''),
  ];
  const neither = [
    source.replace(chainedRun, `bash ${workflowRunner} && ${proofRun}`),
    source.replace(' && bash ', ' || bash '),
    source.replace(`        run: ${chainedRun}`, `        if: false\n        run: ${chainedRun}`),
  ];
  for (const [changed, expected] of [
    ...ordinaryOnly.map(value => [value, [ordinaryLane]]),
    ...neither.map(value => [value, []]),
  ]) {
    assert.notEqual(changed, source);
    inputs.set(workflow, changed);
    assert.deepEqual(
      lanes().map(({ name }) => name),
      expected,
      changed
    );
  }

  inputs.set(workflow, source);
  inputs.delete(workflowRunner);
  assert.deepEqual(
    lanes().map(({ name }) => name),
    [ordinaryLane]
  );
  for (const changed of [
    '',
    dispatcher.replace('run test:a1-reset:pg17', 'run test'),
    dispatcher.replace('exit 1', 'exit 0'),
  ]) {
    assert.notEqual(changed, dispatcher);
    inputs.set(workflowRunner, changed);
    assert.deepEqual(
      lanes().map(({ name }) => name),
      [ordinaryLane],
      changed
    );
  }
});

test('protected PG17 credit needs the exact chain, pinned wrapper, test, fixture and reader filter', () => {
  const { inputs, deliver, lanes } = setup();
  deliver();
  const source = readFileSync(workflow, 'utf8');
  inputs.set(workflow, source);
  inputs.set(recoveryTest, '// recovery suite');
  const suite = 'packages/database/test/pg17/a1-reset-protected.test.ts';
  const fixture = 'packages/database/test/pg17/a1-reset-protected.fixture.ts';
  inputs.set(suite, '// protected suite');
  inputs.set(fixture, '// protected fixture');
  const before = lanes().slice(0, 3);
  assert.deepEqual(lanes(), [...before, { name: 'conditional/pg17-a1-protected', files: [suite] }]);
  for (const file of [protectedRunner, suite, fixture]) {
    const original = inputs.get(file) ?? readFileSync(file, 'utf8');
    inputs.set(file, '');
    assert.deepEqual(lanes(), before);
    inputs.set(file, original);
  }
  inputs.set(protectedRunner, readFileSync(protectedRunner, 'utf8') + '\n');
  assert.deepEqual(lanes(), before);
  inputs.set(protectedRunner, readFileSync(protectedRunner, 'utf8'));
  const readbackFilter = "      - '.github/workflows/staging-db-reset-readback.yml'\n";
  assert.ok(source.includes(readbackFilter));
  inputs.set(workflow, source.replace(readbackFilter, ''));
  assert.deepEqual(lanes(), before);
  inputs.set(workflow, source.replace(protectedTail, ' && true'));
  assert.deepEqual(lanes(), []);
});
