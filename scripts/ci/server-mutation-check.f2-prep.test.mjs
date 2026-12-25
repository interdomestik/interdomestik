import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  REGISTRY,
  cleanBaseline,
  scenario,
  tree as cliTree,
} from './fixtures/server-mutation-check/cli-tree.mjs';
import { ACTION, CORE } from './fixtures/server-mutation-check/f2-action.mjs';
import {
  REPO_ROOT,
  commit,
  json,
  runCheck,
  runCli,
  tree,
} from './fixtures/server-mutation-check/harness.mjs';
import { loadRegistry } from './server-mutation/registry.mjs';

test('CHK-04 binds only the catalogue keys selected by a retained action', t => {
  const copy = 'apps/web/src/actions/branch-manager-copy.ts';
  const catalogue = `const eventKeys = {
    payment_verification_update: 'paymentVerificationUpdate',
  } as const;
  export function getCopy(event: string) {
    return Object.hasOwn(eventKeys, event) ? eventKeys[event as keyof typeof eventKeys] : 'unknown';
  }`;
  const preview = 'apps/web/src/actions/preview.ts';
  const files = {
    [ACTION]: "'use server'; export { save } from './core';",
    [CORE]: `import { preview, deliver } from './preview';
      export async function save() {
        preview('payment_verification_update');
        await deliver({ event: 'payment_verification_update' });
      }`,
    [preview]: `import { getCopy } from './branch-manager-copy';
      export function preview(event: string) { return getCopy(event); }
      export function deliver(args: { event: string }) {
        return after(() => preview(args.event));
      }`,
    [copy]: catalogue,
  };
  const bindings = patch => runCheck('CHK-04', tree(t, { ...files, ...patch })).bindings;
  // Insert one extra key right after the catalogue's opening brace.
  const open = catalogue.indexOf('{') + 1;
  const extra =
    catalogue.slice(0, open) +
    " office_agent_contact_requested: 'officeAgentContactRequested'," +
    catalogue.slice(open);
  const original = bindings({});
  assert.equal(original.length, 1);
  assert.deepEqual(bindings({ [copy]: extra }), original);
  const changed = catalogue.replace('paymentVerificationUpdate', 'paymentChanged');
  assert.notDeepEqual(bindings({ [copy]: changed }), original);
  const dynamic = files[CORE].replace('save()', 'save(event: string)');
  for (const core of [
    dynamic.replaceAll("'payment_verification_update'", 'event'),
    files[CORE].replace('payment_verification_update', 'office_agent_contact_requested'),
  ]) {
    assert.notDeepEqual(bindings({ [CORE]: core, [copy]: extra }), bindings({ [CORE]: core }));
  }
});

test('CHK-05 refuses mutable or unresolved batches assembled in loops', t => {
  for (const [setup, allowed] of [
    ['const rows = []; for (const row of body) rows.push({ ...row });', false],
    ['const rows = []; const batch = rows; for (const row of body) batch.push({ ...row });', false],
    ['let rows = []; for (const row of body) rows = rows.concat({ ...row });', false],
    ['let rows = []; for (const row of body) rows = row.map(value => ({ ...value }));', false],
    ['const rows = body.map(row => ({ ...row }));', false],
    ['const batch = schema.parse(body); const rows = batch.rows;', true],
    ['const batch = schema.parse(body); const rows = batch.rows; batch.rows.push(body);', false],
    ['const rows = [{ value: 1 }, { value: 2 }];', true],
  ]) {
    const source = `import { z } from 'zod';
    const schema = z.strictObject({ rows: z.array(z.strictObject({ value: z.number() })) });
    export async function save(body) {
      ${setup}
      await db.insert(things).values(rows);
    }`;
    const result = runCheck('CHK-05', tree(t, { [CORE]: source }));
    assert.equal(result.units, 1, setup);
    assert.equal(result.findings.length, allowed ? 0 : 1, setup);
  }
});

test('CHK-05 discovers writes on split insert, update and upsert builders', t => {
  const source = `export async function save(body) {
    const insert = db.insert(things);
    for (const row of body) await insert.values({ ...row });
    const update = db.update(things);
    const alias = update;
    await alias.set({ ...body });
    const upsert = db.insert(things).values({ value: 1 });
    await upsert.onConflictDoUpdate({ target: things.id, set: { ...body } });
    let later;
    later = db.insert(things);
    await later.values({ ...body });
    await insert.values({ value: 1 });
    const unrelated = form();
    await unrelated.set(body);
  }`;
  const result = runCheck('CHK-05', tree(t, { [CORE]: source }));
  assert.equal(result.units, 6);
  assert.deepEqual(
    result.findings.map(f => f.id.split('#').at(-2)),
    ['insert(things)', 'update(things)', 'upsert(things)', 'insert(things)']
  );
});

test('real CLI requires the exact NPS denial in both the trusted and candidate trees', t => {
  const route = 'apps/web/src/app/api/public/nps/route.ts';
  const registry = loadRegistry(REPO_ROOT);
  const entries = registry.entries.filter(entry => entry.module === route);
  const path = 'apps/web/src/app/api/public/nps/route.denied.test.ts';
  const denial = entries.find(entry => entry.method === 'POST').deniedTest;
  assert.equal(denial.path, path);
  const source = readFileSync(join(REPO_ROOT, path), 'utf8');
  const files = cliTree(cleanBaseline(), {
    [REGISTRY]: json({ ...registry, entries }),
    [route]: readFileSync(join(REPO_ROOT, route), 'utf8'),
    [path]: source,
  });
  const { repo, baseSha, headSha } = scenario(t, files, files);
  const scan = (base, head) => {
    const args = ['--check', 'CHK-04', '--base', base, '--head', head];
    const { code, report, stdout } = runCli(repo, args);
    assert.equal(code, 0, stdout);
    const result = report.checks['CHK-04'];
    assert.equal(result.units.route, 2);
    assert.deepEqual(result.tamper, []);
    return result.new;
  };
  assert.deepEqual(scan(baseSha, headSha), []);
  const renamed = commit(repo, { [path]: source.replace(denial.title, denial.title + ': %j') });
  assert.ok(scan(baseSha, renamed).includes(`${route}#POST`));
  assert.ok(scan(renamed, headSha).includes(`${route}#POST`));
  assert.deepEqual(scan(renamed, renamed), [`${route}#POST`]);
});

test('CHK-05 treats await using declarations as const like the NodeFlags.Const mask', t => {
  const body = binding => `export async function save() {
    ${binding} builder = resource();
    if (false) builder = db.insert(things);
    await builder.values({ value: 1 });
  }`;
  const awaitUsing = runCheck('CHK-05', tree(t, { [CORE]: body('await using') }));
  const plainConst = runCheck('CHK-05', tree(t, { [CORE]: body('const') }));
  assert.deepEqual(awaitUsing, plainConst);
});
