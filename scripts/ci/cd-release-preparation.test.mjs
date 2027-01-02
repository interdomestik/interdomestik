import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import yaml from 'js-yaml';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const workflow = yaml.load(read('.github/workflows/cd.yml'));
const composite = name => yaml.load(read(`.github/actions/${name}/action.yml`));

// Allowlist whole reviewed shell programs so changes inside subshells, traps,
// continuations and other compound commands also require review.
const approvedExecution = [
  'actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444',
  [
    'Check approval and allocate isolated build contexts',
    '6c8c76a1efc96167c1eede7fd952f03f8097aef3187dd677a527f1b8d2318e1a',
  ],
  [
    'Pull approved configuration',
    'c199a04d2770adc0ad3d30040e0e813aa2c71c772d58fe4913509b4557bd0a08',
  ],
  [
    'Build and inspect Vercel output',
    '3ff2a42a69b9059ca56079a0951005f784682eee07d3d71e95bb73361ebbcd9c',
  ],
  'docker/setup-buildx-action@8d2750c68a42422c14e847fe6c8ac0403b4cbd6f',
  'docker/login-action@c94ce9fb468520275223c153574b00df6fe4bcc9',
  './.github/actions/build-attested-image',
  [
    'Inventory complete output and retain bundles',
    '37bfb7dcc67afb2f3bf663842482d5e0a3f7a035b6744fd1390cedb2be3e8aaa',
  ],
  'actions/attest@59d89421af93a897026c735860bf21b6eb4f7b26',
  [
    'Verify signed evidence and pack immutable handoff',
    '57979e2c94a9f8a85160cfcb6c3ff1988e7d6b95119c040c9bc8617db42c3d8a',
  ],
  'actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f',
  ['Remove preparation files', 'ce0fbca8e52286a3b458e584de9aa1e937d50151ba007113d85faec347ee5534'],
  'actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444',
  'docker/login-action@c94ce9fb468520275223c153574b00df6fe4bcc9',
  [
    'Verify and restore current release',
    '78ea49ab8840b72e9d3dbd978567121a3e1a03302fec0ffcef54f49c4342b710',
  ],
];

const preparationSteps = () =>
  ['prepare-release', 'verify-release-handoff'].flatMap(name => composite(name).runs.steps);

const checkout = 'actions/checkout@93cb6efe18208431cddfb8368fd83d5badbf9bfd';
const imageBuild = 'docker/build-push-action@ca052bb54ab0790a636c9b5f226502c73d547a25';
const attest = 'actions/attest@59d89421af93a897026c735860bf21b6eb4f7b26';
const imageExecution = [
  imageBuild,
  imageBuild,
  [
    'Inspect packaged candidate health',
    'd55d1f322812393cf6a2b3cac6c28bc45425c2b37fdfc4a797336e2a337c4969',
  ],
  'anchore/sbom-action@e22c389904149dbc22b58101806040fa8d37a610',
  attest,
  attest,
  [
    'Verify Signed Provenance And SBOM',
    'c61d526c3cfb872a7f4cd2fa660f2565a928563187e471ea0dfd4e2d17aeca9d',
  ],
];

function assertPreparationCommands(steps, approved = approvedExecution) {
  const execution = steps.map(step => {
    if (step.run === undefined) return step.uses;
    assert.equal(step.shell, 'bash');
    assert.equal(step.uses, undefined);
    return [step.name, createHash('sha256').update(step.run).digest('hex')];
  });
  assert.deepEqual(execution, approved);
}

function assertPreparationGraph(jobs, imageSteps) {
  assertPreparationCommands(jobs['prepare-release'].steps, [
    checkout,
    './.github/actions/prepare-release',
  ]);
  assertPreparationCommands(jobs['verify-prepared-release'].steps, [
    checkout,
    './.github/actions/verify-release-handoff',
  ]);
  assertPreparationCommands(preparationSteps());
  assertPreparationCommands(imageSteps, imageExecution);
}

function eligible({
  target,
  deploy = 'true',
  prepare = 'false',
  bootstrap = 'false',
  repeat = '',
  event = 'workflow_dispatch',
  ref = 'refs/heads/main',
  results = {},
  cancelAt,
}) {
  const states = new Map();
  function evaluate(name) {
    if (states.has(name)) return states.get(name);
    const job = workflow.jobs[name];
    const direct = [job.needs ?? []].flat();
    // Only direct needs are visible, but success() includes every ancestor, even
    // when an intermediate job explicitly ran after a skip (actions/runner#491).
    const ancestors = direct.map(evaluate);
    const needs = Object.fromEntries(direct.map((id, i) => [id, { result: ancestors[i].result }]));
    if (needs.scope) needs.scope.outputs = { deploy, prepare, bootstrap, repeat };
    const cancelled = name === cancelAt || ancestors.some(state => state.cancelled);
    const success = !cancelled && ancestors.every(state => state.success);
    const failure = ancestors.some(state => state.failure);
    const condition = job.if ?? 'true';
    const expression = condition.startsWith('${{') ? condition.slice(3, -2) : condition;
    const script = expression.replaceAll(/needs\.([a-z0-9-]+)\.result/gu, 'needs["$1"].result');
    const context = {
      always: () => true,
      cancelled: () => cancelled,
      success: () => success,
      failure: () => failure,
      startsWith: (value, prefix) => value.startsWith(prefix),
      needs,
      inputs: { target },
      github: { event_name: event, ref, run_attempt: '1' },
    };
    const explicitStatus = /\b(?:always|cancelled|success|failure)\s*\(/u.test(expression);
    // Evaluating the real cd.yml `if` expressions is the test's purpose (owner 2026-12-15).
    const run = (explicitStatus || success) && vm.runInNewContext(script, context); // NOSONAR -- intended (owner 2026-12-15)
    const result = run ? (results[name] ?? 'success') : 'skipped';
    const state = {
      result,
      success: success && result === 'success',
      failure: failure || result === 'failure',
      cancelled: cancelled || result === 'cancelled',
    };
    states.set(name, state);
    return state;
  }
  return Object.keys(workflow.jobs).filter(name => evaluate(name).result !== 'skipped');
}

const production = [
  'production-evidence',
  'build-production',
  'deploy-production',
  'verify-production',
];
const staging = ['scope', 'build-staging', 'deploy-staging', 'e2e-staging'];
const preview = ['scope', 'build-staging', 'bootstrap-staging-preview'];

for (const release of [{ event: 'push', ref: 'refs/tags/v1.2.3' }, { target: 'production' }]) {
  const entry = release.ref ?? 'target=production';
  test(`full production chain follows successful staging on ${entry}`, () => {
    assert.deepEqual(eligible(release), [...staging, ...production]);
    for (const repeat of ['candidate-only', 'canonical'])
      assert.deepEqual(eligible({ ...release, repeat }), ['scope', 'build-staging']);
  });
  test(`production stops at each unsuccessful prerequisite or cancellation on ${entry}`, () => {
    const scheduled = options =>
      eligible({ ...release, ...options }).filter(id => production.includes(id));
    for (const id of staging) {
      for (const result of ['failure', 'skipped'])
        assert.deepEqual(scheduled({ results: { [id]: result } }), [], `${id} ${result}`);
    }
    for (const [index, id] of production.entries()) {
      const before = production.slice(0, index);
      assert.deepEqual(scheduled({ cancelAt: id }), before, id);
      assert.deepEqual(scheduled({ results: { [id]: 'skipped' } }), before, id);
      assert.deepEqual(scheduled({ results: { [id]: 'failure' } }), [...before, id], id);
    }
  });
}

test('main pushes and all staging dispatch modes exclude production', () => {
  assert.deepEqual(eligible({ event: 'push' }), staging);
  assert.deepEqual(eligible({ target: 'staging' }), staging);
  assert.deepEqual(eligible({ target: 'staging-preview-bootstrap', bootstrap: 'true' }), preview);
  assert.deepEqual(eligible({ target: 'staging', repeat: 'candidate-only' }), preview);
  assert.deepEqual(eligible({ target: 'staging', repeat: 'canonical' }), staging);
});

test('both preparation choices admit exactly scope, producer and successful independent handoff', () => {
  for (const target of ['prepare-staging', 'prepare-production']) {
    const decisions = { target, deploy: 'false', prepare: 'true' };
    assert.deepEqual(eligible({ ...decisions, results: { 'prepare-release': 'failure' } }), [
      'scope',
      'prepare-release',
    ]);
    assert.deepEqual(eligible(decisions), ['scope', 'prepare-release', 'verify-prepared-release']);
  }
});

test('preparation graph has only the approved writes and consumer read permissions', () => {
  const producer = workflow.jobs['prepare-release'];
  const consumer = workflow.jobs['verify-prepared-release'];
  assert.equal(producer.environment.deployment, false);
  assert.equal(consumer.environment.deployment, false);
  assert.equal(consumer['runs-on'], 'ubuntu-latest');
  assert.deepEqual(consumer.permissions, {
    contents: 'read',
    actions: 'read',
    packages: 'read',
    attestations: 'read',
  });
  assert.deepEqual(consumer.needs, ['scope', 'prepare-release']);
  const steps = preparationSteps();
  assertPreparationGraph(workflow.jobs, composite('build-attested-image').runs.steps);
  const commands = steps.map(step => step.run ?? '').join('\n');
  assert.match(commands, /vercel@latest pull/u);
  assert.match(commands, /provenance\.mjs verify-consumer/u);
  const upload = steps.find(step => step.name === 'Publish immutable handoff');
  assert.equal(upload.with.overwrite, false);
  assert.equal(upload.with['if-no-files-found'], 'error');
  assert.match(upload.with.path, /\/release\.tar$/u);
  const cleanup = steps.find(step => step.name === 'Remove preparation files');
  assert.match(cleanup.if, /always\(\)/u);
});

test('preparation refuses Vercel deploy injections regardless of the launcher', () => {
  for (const deploy of [
    'npx --yes vercel deploy --prebuilt',
    'bunx vercel deploy --prebuilt',
    'pnpm dlx vercel deploy --prebuilt',
    'vercel deploy --prebuilt',
    'npx vercel@latest deploy --prebuilt',
  ]) {
    const steps = preparationSteps();
    const build = steps.find(step => step.name === 'Build and inspect Vercel output');
    build.run += `\n${deploy}\n`;
    assert.throws(() => assertPreparationCommands(steps), { code: 'ERR_ASSERTION' }, deploy);
  }
});

for (const job of ['prepare-release', 'verify-prepared-release']) {
  test(`preparation refuses deployment injection in the ${job} workflow job`, () => {
    const jobs = structuredClone(workflow.jobs);
    jobs[job].steps.push({ shell: 'bash', run: 'npx --yes vercel deploy --prebuilt' });
    assert.throws(
      () => assertPreparationGraph(jobs, composite('build-attested-image').runs.steps),
      { code: 'ERR_ASSERTION' }
    );
  });
}

test('preparation refuses deployment injection in the nested image inspection', () => {
  const steps = composite('build-attested-image').runs.steps;
  steps.find(step => step.name === 'Inspect packaged candidate health').run +=
    '\nnpx --yes vercel deploy --prebuilt\n';
  assert.throws(() => assertPreparationGraph(workflow.jobs, steps), { code: 'ERR_ASSERTION' });
});

test('production verification preserves setup, Sentry window, gate and evidence upload', () => {
  const steps = composite('verify-production').runs.steps;
  assert.deepEqual(
    steps.map(step => step.name ?? step.uses),
    [
      './.github/actions/setup',
      'Validate optional Sentry Seer configuration',
      'Open Sentry Seer sweep window',
      'Verify Production Health, Provenance, and Release Gate',
      'Close Sentry Seer sweep window',
      'Upload production verification artifacts',
    ]
  );
  assert.equal(steps[0].with['install-playwright'], 'true');
  assert.equal(steps[2].if, "env.SENTRY_SEER_ENABLED == 'true'");
  assert.equal(steps[3]['continue-on-error'], undefined);
  assert.equal(steps[4].if, "always() && env.SENTRY_SEER_ENABLED == 'true'");
  assert.equal(steps[4]['continue-on-error'], true);
  assert.equal(steps[5].if, 'always()');
  assert.equal(steps[5].with['if-no-files-found'], 'error');
});

test('a failed canonical staging deploy or gate triggers rollback unless cancelled', () => {
  const repeat = { target: 'staging', repeat: 'canonical' };
  const rollback = 'rollback-staging-alias';
  const fail = (id, cancelAt) => eligible({ ...repeat, results: { [id]: 'failure' }, cancelAt });
  const results = { 'bootstrap-staging-preview': 'failure' };
  assert.deepEqual(eligible({ target: 'staging', repeat: 'candidate-only', results }), preview);
  assert.deepEqual(fail('build-staging'), ['scope', 'build-staging']);
  assert.deepEqual(fail('deploy-staging'), [...staging.slice(0, -1), rollback]);
  assert.deepEqual(fail('e2e-staging'), [...staging, rollback]);
  assert.deepEqual(fail('e2e-staging', rollback), staging);
});
