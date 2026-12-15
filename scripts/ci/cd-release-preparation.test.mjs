import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import yaml from 'js-yaml';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const workflow = yaml.load(read('.github/workflows/cd.yml'));
const composite = name => yaml.load(read(`.github/actions/${name}/action.yml`));

function eligible({ target, deploy, prepare, produced, bootstrap = 'false' }) {
  return Object.entries(workflow.jobs)
    .filter(([name, job]) => {
      if (name === 'scope') return true;
      const expression = job.if.startsWith('${{') ? job.if.slice(3, -2) : job.if;
      const script = expression.replaceAll(
        /needs\.([a-z0-9]+(?:-[a-z0-9]+)+)\.result/gu,
        'needs["$1"].result'
      );
      return vm.runInNewContext(script, {
        always: () => true,
        cancelled: () => false,
        startsWith: (value, prefix) => value.startsWith(prefix),
        needs: {
          scope: { result: 'success', outputs: { deploy, prepare, bootstrap } },
          'prepare-release': { result: produced ? 'success' : 'failure' },
          'deploy-staging': { result: 'success' },
          'e2e-staging': { result: 'success' },
        },
        inputs: { target },
        github: { event_name: 'workflow_dispatch', ref: 'refs/heads/main' },
      });
    })
    .map(([job]) => job);
}

test('both preparation choices admit exactly scope, producer and successful independent handoff', () => {
  for (const target of ['prepare-staging', 'prepare-production']) {
    const decisions = { target, deploy: 'false', prepare: 'true' };
    assert.deepEqual(eligible(decisions), ['scope', 'prepare-release']);
    assert.deepEqual(eligible({ ...decisions, produced: true }), [
      'scope',
      'prepare-release',
      'verify-prepared-release',
    ]);
  }
  assert.deepEqual(eligible({ target: 'staging', deploy: 'true', prepare: 'false' }), [
    'scope',
    'build-staging',
    'deploy-staging',
    'e2e-staging',
  ]);
  assert.deepEqual(
    eligible({
      target: 'staging-preview-bootstrap',
      deploy: 'true',
      prepare: 'false',
      bootstrap: 'true',
    }),
    ['scope', 'build-staging', 'bootstrap-staging-preview']
  );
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
  const steps = ['prepare-release', 'verify-release-handoff'].flatMap(
    name => composite(name).runs.steps
  );
  const commands = steps.map(step => step.run ?? '').join('\n');
  assert.doesNotMatch(
    commands,
    /\b(?:vercel@\S+\s+(?:deploy|alias)|prisma migrate|pnpm db:migrate|configure-vercel-gate-url|run-vercel-deploy|release:gate)/u
  );
  assert.equal(
    steps.some(step => step.uses?.includes('trigger-digest-verified-deploy')),
    false
  );
  assert.match(commands, /vercel@latest pull/u);
  assert.match(commands, /provenance\.mjs verify-consumer/u);
  const upload = steps.find(step => step.name === 'Publish immutable handoff');
  assert.equal(upload.with.overwrite, false);
  assert.equal(upload.with['if-no-files-found'], 'error');
  assert.match(upload.with.path, /\/release\.tar$/u);
  const cleanup = steps.find(step => step.name === 'Remove preparation files');
  assert.match(cleanup.if, /always\(\)/u);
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
