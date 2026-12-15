import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BASELINE,
  cleanBaseline,
  scenario,
  tree as cliTree,
} from './fixtures/server-mutation-check/cli-tree.mjs';
import {
  ACTION,
  CORE,
  DEFINITION,
  definition,
} from './fixtures/server-mutation-check/f2-action.mjs';
import {
  commit,
  ids,
  json,
  runCheck,
  runCli,
  tree,
  writeTree,
} from './fixtures/server-mutation-check/harness.mjs';

const ACTION_ID = `${ACTION}#save`;
const legacyAction = "'use server'; export { save } from './core';";
const oldCore = 'export async function save() { return 1; }';
const withLegacy = (mode04 = 'report', mode05 = 'report', items = [ACTION_ID]) =>
  cleanBaseline({
    'CHK-04': { mode: mode04, exhausted: !items.length, items },
    'CHK-05': { mode: mode05 },
  });

test('CHK-04 binds catalogue keys reachable by external callers of a recursive action', t => {
  const source = `'use server';
    const eventKeys = { a: 'first', b: 'second' };
    export async function save(event: keyof typeof eventKeys, retry: boolean) {
      if (retry) return save('a', false);
      return eventKeys[event];
    }`;
  const baseline = withLegacy();
  const { repo, baseSha, headSha } = scenario(
    t,
    cliTree(baseline, { [ACTION]: source }),
    cliTree(baseline, { [ACTION]: source.replace("b: 'second'", "b: 'changed'") })
  );
  assert.equal(runCli(repo, ['--base', baseSha, '--head', baseSha]).code, 0);
  const { code, report } = runCli(repo, ['--base', baseSha, '--head', headSha]);
  assert.deepEqual(report.checks['CHK-04'].tamper, [`CHK-04#inventory-rebound:${ACTION_ID}`]);
  assert.equal(code, 1);
});

test('CHK-04 binds the imported action dependency and its recursive dependencies', t => {
  const entry = 'apps/web/src/actions/activities/get-lead.ts';
  const core = 'apps/web/src/actions/activities/get-lead.core.ts';
  const domain = 'packages/domain-activities/src/get-lead.ts';
  const helper = 'packages/domain-activities/src/access.ts';
  const imported =
    "import { getLeadActivitiesCore as getLeadActivitiesDomain } from '@interdomestik/domain-activities/get-lead';";
  const files = {
    [entry]: "'use server'; export { getLeadActivitiesCore } from './get-lead.core';",
    [core]: `${imported}
      export async function getLeadActivitiesCore(leadId: string) {
        return getLeadActivitiesDomain({ leadId });
      }`,
    'packages/domain-activities/package.json': '{"exports":{"./get-lead":"./src/get-lead.ts"}}',
    [domain]: `import { activityActorOf } from './access';
      export async function getLeadActivitiesCore(input: unknown) {
        return activityActorOf(input);
      }`,
    [helper]: `import { getLeadActivitiesCore } from './get-lead';
      export function activityActorOf(input: unknown) {
        return input ? [input] : getLeadActivitiesCore({});
      }`,
  };
  const id = `${entry}#getLeadActivitiesCore`;
  const baseline = withLegacy('report', 'report', [id]);
  const { repo, baseSha } = scenario(t, cliTree(baseline, files), cliTree(baseline, files));
  assert.equal(runCli(repo, ['--base', baseSha]).code, 0);
  for (const patch of [
    {
      [core]: files[core].replace(
        imported,
        'const getLeadActivitiesDomain = async (_input: unknown) => [];'
      ),
    },
    { [helper]: files[helper].replace('[input]', '[]') },
  ]) {
    writeTree(repo, { ...files, ...patch });
    const { code, report } = runCli(repo, ['--base', baseSha]);
    assert.equal(code, 1);
    assert.deepEqual(report.checks['CHK-04'].tamper, [`CHK-04#inventory-rebound:${id}`]);
  }
});

test('CHK-05 binds assignments to the grandfathered engagement write value', t => {
  const file = 'apps/web/src/app/api/cron/_engagement-email-sends.ts';
  const source = `export async function updateEngagementSend(authority, dedupeKey, values) {
    await withTenantAuthority(authority, async tx => {
      await tx.update(engagementEmailSends).set(values).where(eq(engagementEmailSends.dedupeKey, dedupeKey));
    });
  }`;
  const files = { [file]: source };
  const [id] = ids(runCheck('CHK-05', tree(t, files)));
  assert.ok(id);
  const baseline = cleanBaseline({ 'CHK-05': { exhausted: false, items: [id] } });
  const { repo, baseSha } = scenario(t, cliTree(baseline, files), cliTree(baseline, files));
  assert.equal(runCli(repo, ['--base', baseSha]).code, 0);
  writeTree(repo, {
    [file]: source.replace('await tx', "values = { ...values, status: 'skipped' }; await tx"),
  });
  const { code, report } = runCli(repo, ['--base', baseSha]);
  assert.equal(code, 1);
  assert.deepEqual(report.checks['CHK-05'].tamper, [`CHK-05#inventory-rebound:${id}`]);
});

test('real CLI rejects synthetic item approvals for both baselines in every mode combination', t => {
  for (const mode04 of ['report', 'fail']) {
    for (const mode05 of ['report', 'fail']) {
      const base = withLegacy(mode04, mode05);
      const files = { [ACTION]: legacyAction, [CORE]: oldCore };
      const changed = withLegacy(mode04, mode05, [ACTION_ID, `${ACTION}#another`]);
      const write = 'export function save(raw) { return db.insert(thing).values(raw); }';
      const root = tree(t, { [CORE]: write });
      const [writeId] = ids(runCheck('CHK-05', root));
      changed.checks['CHK-05'] = {
        ...base.checks['CHK-05'],
        exhausted: false,
        items: [writeId, writeId],
      };
      changed.exceptions = ['CHK-04', 'CHK-05'].map(check => ({
        check,
        item: changed.checks[check].items.at(-1),
        kind: 'added',
        approvedBy: 'owner',
        date: '2026-12-13',
        ref: 'synthetic fixture',
      }));
      const { repo, baseSha, headSha } = scenario(
        t,
        cliTree(base, files),
        cliTree(changed, {
          ...files,
          [CORE]: write,
        })
      );
      for (const flags of [[], ['--enforcing']]) {
        const scan = runCli(repo, ['--base', baseSha, '--head', headSha, ...flags]);
        assert.equal(scan.code, 1);
        for (const id of ['CHK-04', 'CHK-05'])
          assert.ok(scan.report.checks[id].tamper.some(item => item.startsWith(`${id}#added:`)));
      }
    }
  }
});

test('real CLI refuses retained stale IDs, same-ID retargets and same-site replacements', t => {
  const base = withLegacy();
  const files = { [ACTION]: legacyAction, [CORE]: oldCore };
  const { repo, baseSha } = scenario(t, cliTree(base, files), cliTree(base, files));
  for (const [patch, marker] of [
    [{ [ACTION]: null }, 'stale-or-ambiguous'],
    [
      { [ACTION]: legacyAction.replace('./core', './new'), 'apps/web/src/actions/new.ts': oldCore },
      'inventory-rebound',
    ],
    [{ [CORE]: oldCore.replace('return 1', 'return 2') }, 'inventory-rebound'],
  ]) {
    writeTree(repo, { ...files, 'apps/web/src/actions/new.ts': null, ...patch });
    const scan = runCli(repo, ['--base', baseSha, '--enforcing']);
    assert.equal(scan.code, 1);
    assert.deepEqual(scan.report.checks['CHK-04'].tamper, [`CHK-04#${marker}:${ACTION_ID}`]);
  }
  writeTree(repo, { [ACTION]: null, [BASELINE]: json(withLegacy('report', 'report', [])) });
  const scan = runCli(repo, ['--base', baseSha, '--enforcing']);
  assert.equal(scan.code, 0);
  assert.deepEqual(scan.report.checks['CHK-04'].tamper, []);
});

test('real CLI compares committed candidates to the pinned inventory and the first parent', t => {
  const base = withLegacy();
  const files = { [ACTION]: legacyAction, [CORE]: oldCore };
  const removed = withLegacy('report', 'report', []);
  const { repo, baseSha, headSha } = scenario(
    t,
    cliTree(base, files),
    cliTree(removed, { ...files, [ACTION]: null })
  );
  const trial = runCli(repo, ['--base', baseSha, '--head', headSha]);
  assert.equal(trial.code, 0);
  const pin = ['--inventory', baseSha, '--binding-digest', trial.report.inventory.bindingDigest];
  const later = commit(repo, { ...files, [BASELINE]: json(base) });
  const refused = runCli(repo, ['--base', headSha, '--head', later, ...pin]);
  assert.equal(refused.code, 1);
  assert.ok(refused.report.checks['CHK-04'].tamper.includes(`CHK-04#parent-added:${ACTION_ID}`));
  assert.equal(runCli(repo, ['--base', baseSha, '--head', later, ...pin]).code, 2);
  const wrongPin = runCli(repo, [
    '--base',
    headSha,
    '--head',
    later,
    '--inventory',
    baseSha,
    '--binding-digest',
    '0'.repeat(64),
  ]);
  assert.equal(wrongPin.code, 2);
  assert.match(wrongPin.report.errors[0], /differs from the trusted pin/u);
});

test('real CLI rejects a single added CHK-05 occurrence and same-ID write replacement', t => {
  const first = `export function save(a) {
    db.insert(thing).values({ ...a, value: 1 });
    db.insert(thing).values({ ...a, value: 2 });
  }`;
  const [id, duplicate] = ids(runCheck('CHK-05', tree(t, { [CORE]: first })));
  assert.equal(id, duplicate);
  const base = cleanBaseline({ 'CHK-05': { exhausted: false, items: [id, id] } });
  const { repo, baseSha } = scenario(
    t,
    cliTree(base, { [CORE]: first }),
    cliTree(base, { [CORE]: first })
  );
  for (const [source, marker] of [
    [first.replace('value: 2', 'value: 3'), 'inventory-rebound'],
    [first.replace('value: 2', 'value: 1'), 'stale-or-ambiguous'],
  ]) {
    writeTree(repo, { [CORE]: source });
    const scan = runCli(repo, ['--base', baseSha]);
    assert.equal(scan.code, 1);
    assert.ok(scan.report.checks['CHK-05'].tamper.includes(`CHK-05#${marker}:${id}`));
  }
  const shrunk = cleanBaseline({ 'CHK-05': { exhausted: false, items: [id] } });
  writeTree(repo, {
    [CORE]: first.replace('db.insert(thing).values({ ...a, value: 2 });', ''),
    [BASELINE]: json(shrunk),
  });
  assert.equal(runCli(repo, ['--base', baseSha]).code, 0);
  writeTree(repo, {
    [CORE]: first,
    [BASELINE]: json(cleanBaseline({ 'CHK-05': { exhausted: false, items: [id, id, id] } })),
  });
  assert.equal(runCli(repo, ['--base', baseSha]).code, 1);
});

test('real CLI requires the exhausted check to remain present and protects both coverage floors', t => {
  const base = cleanBaseline({
    'CHK-04': { coverageMin: { export: 1 } },
    'CHK-05': { coverageMin: 1 },
  });
  const files = {
    [ACTION]: DEFINITION + definition('schema.strictObject({})'),
    [CORE]: 'export function save() { db.insert(thing).values({ value: 1 }); }',
  };
  const changed = cleanBaseline();
  delete changed.checks['CHK-04'];
  changed.exceptions = ['CHK-04', 'CHK-05'].map(check => ({
    check,
    item: check === 'CHK-04' ? '#check' : '#coverageMin',
    kind: check === 'CHK-04' ? 'downgrade' : 'count',
    approvedBy: 'owner',
    ref: 'synthetic',
    date: '2026-12-13',
  }));
  const { repo, baseSha } = scenario(t, cliTree(base, files), cliTree(changed, files));
  const scan = runCli(repo, ['--base', baseSha]);
  assert.equal(scan.code, 1);
  assert.deepEqual(scan.report.checks['CHK-04'].tamper, ['CHK-04#removed-check']);
  assert.deepEqual(scan.report.checks['CHK-05'].tamper, ['CHK-05#lowered-coverageMin']);
});
