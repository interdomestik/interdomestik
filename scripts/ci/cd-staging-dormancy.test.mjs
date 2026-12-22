import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import yaml from 'js-yaml';

const workflow = yaml.load(
  fs.readFileSync(new URL('../../.github/workflows/cd.yml', import.meta.url), 'utf8')
);
test('main pushes stage; v* tags reach production', () => {
  assert.deepEqual(workflow.on.push, { branches: ['main'], tags: ['v*'] });
});

test('explicit manual releases remain available without another event trigger', () => {
  assert.deepEqual(
    Object.keys(workflow.on).sort((left, right) => left.localeCompare(right)),
    ['push', 'workflow_dispatch']
  );
  assert.ok(Object.hasOwn(workflow.on, 'workflow_dispatch'));
});

test('every deployment-capable job still requires successful deploy-authorizing scope', () => {
  for (const [name, job] of Object.entries(workflow.jobs)) {
    if (['scope', 'prepare-release', 'verify-prepared-release'].includes(name)) continue;
    assert.ok([job.needs].flat().includes('scope'), name);
    assert.match(job.if, /needs\.scope\.result == 'success'/u, name);
    assert.match(job.if, /needs\.scope\.outputs\.deploy == 'true'/u, name);
  }
});

test('dispatch defaults to staging; production needs a v* tag or an explicit target', () => {
  const target = workflow.on.workflow_dispatch.inputs.target;
  assert.deepEqual(
    [target.default, target.options],
    [
      'staging',
      [
        'staging',
        'production',
        'staging-preview-bootstrap',
        'prepare-staging',
        'prepare-production',
      ],
    ]
  );
  const names = Object.keys(workflow.jobs).filter(
    n => workflow.jobs[n].environment?.name === 'production'
  );
  assert.deepEqual(names, [
    'production-evidence',
    'build-production',
    'deploy-production',
    'verify-production',
  ]);
  // Each production job relies on implicit success() over the base release chain.
  assert.deepEqual(workflow.jobs['build-staging'].needs, 'scope');
  assert.deepEqual(workflow.jobs['deploy-staging'].needs, ['scope', 'build-staging']);
  assert.deepEqual(workflow.jobs['e2e-staging'].needs, ['scope', 'deploy-staging']);
  for (const [i, name] of names.entries())
    assert.deepEqual(workflow.jobs[name].needs, ['scope', names[i - 1] ?? 'e2e-staging']);
  const guards = names.map(name => workflow.jobs[name].if);
  assert.equal(new Set(guards).size, 1);
  const admits = (event_name, ref, input, deploy = 'true') =>
    vm.runInNewContext(guards[0].replace(/startsWith\(([^,]+), /gu, '($1).startsWith('), {
      needs: { scope: { result: 'success', outputs: { deploy } } },
      github: { event_name, ref },
      inputs: { target: input },
    });
  const branch = ['workflow_dispatch', 'refs/heads/x'];
  const tag = ['workflow_dispatch', 'refs/tags/v3.2.1'];
  assert.deepEqual(
    [
      admits('push', 'refs/heads/main'),
      admits('push', 'refs/tags/v3.2.1'),
      admits('push', 'refs/tags/nightly'),
      admits(...branch, target.default),
      admits(...branch, 'staging-preview-bootstrap'),
      admits(...branch, 'production'),
      admits(...branch, 'production', 'false'),
      admits(...tag, target.default),
      admits(...tag, 'production'),
    ],
    [false, true, false, false, false, true, false, false, true]
  );
});
