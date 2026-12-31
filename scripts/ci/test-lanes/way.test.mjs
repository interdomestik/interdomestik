import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { LANE_STEPS } from './lane-steps.mjs';
import { checkWays, DIGESTS, trackedActions } from './way.mjs';

const root = resolve(import.meta.dirname, '../../..');
const read = path => readFileSync(join(root, path), 'utf8');
const tracked = trackedActions(root);
const check = (changes, extra = []) =>
  checkWays(root, path => changes[path] ?? readFileSync(join(root, path)), [...tracked, ...extra]);
const nightly = '.github/workflows/e2e-nightly.yml';
const setup = '.github/actions/setup/action.yml';
const surface = '.github/actions/validation-surface/action.yml';

test('the text on every way matches the recorded digests', () => {
  const { errors, tags } = checkWays(root);
  console.log('LIMIT: moved tags or branches', ...tags);
  assert.deepEqual(errors, [], errors.join('\n'));
});

function refused(path, source) {
  const result = check({ [path]: source });
  const message = result.errors.find(error => error.startsWith(path + ' '));
  assert.ok(message?.includes('read the change, then record the new digest'), path);
  assert.ok(result.blocked.size, path);
  for (const lane of result.files.get(path).lanes) {
    assert.ok(result.blocked.has(lane), lane);
    assert.ok(message.includes(lane), message);
  }
  return result;
}

test('every held file counts bytes, comments and trailing spaces but accepts CRLF', () => {
  for (const path of Object.keys(JSON.parse(read(DIGESTS)))) {
    const bytes = readFileSync(join(root, path));
    const source = bytes.toString('latin1').replaceAll('\r\n', '\n');
    bytes[0] ^= 1;
    refused(path, bytes);
    refused(path, Buffer.from(source + '\n# comment\n', 'latin1'));
    const end = source.indexOf('\n');
    refused(path, Buffer.from(`${source.slice(0, end)} ${source.slice(end)}`, 'latin1'));
    refused(path, Buffer.from(source.replaceAll('\n', ' \n'), 'latin1'));
    assert.deepEqual(
      check({ [path]: Buffer.from(source.replaceAll('\n', '\r\n'), 'latin1') }).errors,
      [],
      path
    );
  }
});

test('only the three nightly browser lanes lose credit for a nightly edit', () => {
  const { blocked } = refused(nightly, read(nightly) + '# edit');
  assert.deepEqual(blocked, new Set(['strict', 'browser', 'oneDoor']));
  assert.equal(refused(setup, read(setup) + '# edit').blocked.size, Object.keys(LANE_STEPS).length);
});

test('new local uses, tracked action files and stale entries need review', () => {
  const workflow = '.github/workflows/more.yml';
  const action = '.github/actions/nested/action.yaml';
  const asset = '.github/actions/setup/lib/more.js';
  const changes = {
    [nightly]: read(nightly) + '\nextra: [{ nested: { uses: ./.github/workflows/more.yml } }]',
    [workflow]: 'jobs: { x: { steps: [{ uses: ./.github/actions/nested }] } }',
    [action]: 'runs: { steps: [{ uses: ./.github/actions/nested }] }',
    [asset]: 'anything',
  };
  const { errors } = check(changes, [action, asset]);
  for (const path of [workflow, action, asset])
    assert.ok(
      errors.some(e => e.includes(path) && e.includes('missing digest')),
      path
    );
  const recorded = JSON.parse(read(DIGESTS));
  delete recorded[nightly];
  const missing = check({ [DIGESTS]: JSON.stringify(recorded) });
  assert.match(missing.errors.join('\n'), /e2e-nightly.yml .*missing digest/u);
  assert.deepEqual(missing.blocked, new Set(['strict', 'browser', 'oneDoor']));
  const stale = check({ [DIGESTS]: JSON.stringify({ ...JSON.parse(read(DIGESTS)), gone: 'abc' }) });
  assert.match(stale.errors.join('\n'), /gone .*stale digest/u);
  assert.equal(stale.blocked.size, 0);
});

test('a file deleted from an action withdraws every lane that uses the action', () => {
  const gone = '.github/actions/setup/private-npm.mjs';
  const { blocked, errors } = checkWays(
    root,
    path => readFileSync(join(root, path)),
    tracked.filter(file => file !== gone)
  );
  assert.deepEqual(blocked, new Set(Object.keys(LANE_STEPS)));
  assert.equal(errors.length, 1);
  assert.ok(errors[0].startsWith(`${gone} (coverage, `) && errors[0].includes('stale digest'));
});

test('a file deleted from a nested action withdraws only the lanes around it', () => {
  const contracts = '.github/workflows/contracts-nightly.yml';
  const [a, b] = ['a', 'b'].map(name => `.github/actions/group/${name}/action.yml`);
  const outer = '.github/actions/group/action.yml';
  const helper = '.github/actions/group/a/helper.sh';
  const deleted = (extra, ...uses) => {
    const files = { [a]: 'runs: {}', [b]: 'runs: {}', [outer]: 'runs: {}', [helper]: 'true' };
    const changes = { ...files };
    for (const [path, action] of [[nightly, 'group/a'], [contracts, 'group/b'], ...uses])
      changes[path] = `${read(path)}\nextra: { uses: ./.github/actions/${action} }`;
    const present = [a, b, ...extra];
    const recorded = JSON.parse(read(DIGESTS));
    for (const [path, { digest }] of check(changes, [...present, helper]).files)
      recorded[path] = digest;
    changes[DIGESTS] = JSON.stringify(recorded);
    assert.deepEqual(check(changes, [...present, helper]).errors, []);
    const { blocked, errors } = check(changes, present);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].startsWith(`${helper} (`) && errors[0].includes('stale digest'));
    return blocked;
  };
  assert.deepEqual(deleted([]), new Set(['strict', 'browser', 'oneDoor']));
  const pg17 = ['.github/workflows/ci-pg17-staging.yml', 'group'];
  assert.deepEqual(deleted([outer], pg17), new Set(['strict', 'browser', 'oneDoor', 'pg17']));
});

test('external pins add nothing, other names are reported and other uses are refused even after recording', () => {
  const withRef = ref => {
    const source = read(nightly) + '\nextra: { uses: ' + JSON.stringify(ref) + ' }';
    const { files, recorded } = check({ [nightly]: source });
    recorded[nightly] = files.get(nightly).digest;
    return check({ [nightly]: source, [DIGESTS]: JSON.stringify(recorded) });
  };
  const pin = 'owner/repo/sub@' + 'A'.repeat(40);
  const pinned = withRef(pin);
  assert.deepEqual(pinned.errors, []);
  assert.ok(!pinned.tags.has(pin));
  for (const name of ['v2', 'refs/heads/main', 'refs/heads/release+ci', 'bad..ref', 'a/../b']) {
    const { errors, tags } = withRef('owner/repo@' + name);
    assert.deepEqual(errors, [], name);
    assert.ok(tags.has('owner/repo@' + name), name);
  }
  for (const ref of [
    false,
    null,
    [pin],
    ['owner/repo@v2'],
    './other',
    './.github/actions/absent',
    'docker://image',
    'owner/repo',
    'owner/repo@',
    'owner/repo@two words',
    'owner/../repo@v2',
    'owner/repo/s+b@v2',
    '${{ matrix.action }}',
  ])
    assert.match(withRef(ref).errors.join('\n'), /unsupported or missing uses/u);
});

test('rounds 2–5 and the replay inputs name the edited workflow or action', () => {
  const ci = '.github/workflows/ci.yml';
  const pr = '.github/workflows/e2e-pr.yml';
  const contracts = '.github/workflows/contracts-nightly.yml';
  const db = '.github/workflows/database-lanes.yml';
  const byId = (steps, id) => steps.find(step => step.id === id);
  const validation = w => w.jobs['validation-surface'];
  const policy = a => byId(a.runs.steps, 'gate_policy');
  const pg = w =>
    w.jobs['database-lanes-advisory'].steps.find(
      step => step.name === LANE_STEPS.databasePg.names[0]
    );
  const answer = (id, ...lines) => ({
    id,
    shell: 'bash',
    run: lines.map(line => `echo "${line}" >> "$GITHUB_OUTPUT"`).join('\n'),
  });
  for (const [path, edit] of [
    [ci, w => (byId(validation(w).steps, 'validation').if = false)],
    [ci, w => (validation(w).outputs.run_broad = 'false')],
    [ci, w => delete validation(w).outputs.run_broad],
    [ci, w => (byId(validation(w).steps, 'validation').id = 'x')],
    [surface, a => (byId(a.runs.steps, 'certification').if = false)],
    [surface, a => (policy(a).if = "github.event_name == 'push'")],
    [pr, w => (byId(w.jobs['e2e-preflight'].steps, 'certification').if = false)],
    [pr, w => (w.jobs['e2e-runner'].steps[0].if = false)],
    [contracts, w => (w.jobs.contracts.steps[0].with.ref = 'release')],
    [ci, w => (w.on.pull_request.paths = ['docs/**'])],
    [ci, w => (w.env.NODE_OPTIONS = '--test-name-pattern=none')],
    [nightly, w => (w.on.schedule = [{ cron: '0 0 31 2 *' }])],
    [
      surface,
      a =>
        a.runs.steps.splice(
          a.runs.steps.indexOf(policy(a)),
          1,
          answer('gate_policy', 'should_run=false', 'run_full=false', 'force_full=false')
        ),
    ],
    [surface, a => (policy(a).env = { PR_DRAFT: 'true' })],
    [surface, a => a.runs.steps.push({ ...policy(a) })],
    [surface, a => (byId(a.runs.steps, 'legacy_validation').run = 'node scripts/other.mjs')],
    [db, w => (pg(w).env.MIGRATION_OUTCOME = "${{ steps.migration.outputs['outcome'] }}")],
    [db, w => (pg(w).env.MIGRATION_OUTCOME = 'failure')],
    [db, w => delete pg(w).env],
    [contracts, w => w.jobs.contracts.steps.splice(1, 1)],
    [
      setup,
      a => {
        const step = byId(a.runs.steps, 'private-node-cache');
        step.id = 'prepared';
        a.runs.steps.splice(
          a.runs.steps.indexOf(step) + 1,
          0,
          answer('private-node-cache', 'path=other')
        );
      },
    ],
    [
      ci,
      w => {
        const step = w.jobs.unit.steps.find(s => s.env?.EXPECTED_IDENTITY);
        step.name = 'Coverage evidence';
        delete step.env.EXPECTED_IDENTITY;
      },
    ],
  ]) {
    const document = yaml.load(read(path));
    const before = yaml.dump(document);
    edit(document);
    assert.notEqual(yaml.dump(document), before, String(edit));
    refused(path, yaml.dump(document));
  }
});
