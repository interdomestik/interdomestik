import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from './tenant-guard-test-support.mjs';
import { memberImportContracts } from './tenant-guard/member-import-admission.mjs';
import { workspacePackages } from './tenant-guard/sources.mjs';

const directory = 'packages/domain-membership-billing/src/member-import';
const attempt = `${directory}/attempt.server.ts`;
const receipts = `${directory}/receipts.server.ts`;
const submit = `${directory}/submit.server.ts`;
const packages = workspacePackages(fileURLToPath(new URL('../../', import.meta.url)));
const reviewed = Object.fromEntries(
  [attempt, receipts, submit].map(file => [
    file,
    readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'),
  ])
);

// Resolve the three real source files against the fixture kernel and their direct imports.
function scan(changes = {}) {
  return run(
    {
      'packages/database/src/free-start-drafts.ts':
        'export function withPrincipalTenantContext() {}',
      'packages/database/src/tenant-security.ts': 'export function withTenant() {}',
      [`${directory}/access.server.ts`]:
        'export function principal() {} export function lockOperation() {} export function liveYear() {} export function assignment() {}',
      [`${directory}/decide.server.ts`]: 'export function decide() {}',
      [`${directory}/evidence.server.ts`]:
        'export function prepareGroups() {} export function comparePopulation() {} export function submissionMac() {}',
      [`${directory}/mac.server.ts`]: "export const canonicalVersion = 'fixture';",
      [`${directory}/protocol.server.ts`]: 'export function requireFact() {}',
      ...reviewed,
      ...changes,
    },
    { packages }
  );
}

function refusedExecutions(file, text, unit) {
  const { violations } = scan({ [file]: text });
  return violations
    .filter(
      v =>
        v.rule === 'C3' &&
        v.file === file &&
        v.unit === unit &&
        v.detail === 'execute needs a source-bound contract'
    )
    .map(v => v.line);
}

test('WP-18 admits exactly the four reviewed executions in three units', () => {
  const contracts = memberImportContracts(new Map(Object.entries(reviewed)), null, []);
  assert.deepEqual(
    contracts.map(({ file, unit, kinds }) => [file, unit, kinds]),
    [
      [attempt, 'attempt', { execute: 1 }],
      [receipts, 'appendEffect', { execute: 1 }],
      [submit, 'insertGroup', { execute: 2 }],
    ]
  );
  const result = scan();
  assert.deepEqual(result.violations, []);
  assert.equal(result.telemetry.contractsUsed, 3);
});

test('C3 leaves the predecessor alone and refuses missing or empty writers after activation', () => {
  assert.deepEqual(run().violations, []);
  for (const text of [null, '', 'export {}']) {
    const { violations } = scan({ [attempt]: text });
    assert.ok(violations.some(v => v.file === attempt && v.rule === 'C3'));
  }
  for (const side of ['base', 'candidate']) {
    const violations = [];
    const files = new Map([[submit, {}]]);
    assert.deepEqual(memberImportContracts(new Map(), { [side]: { files } }, violations), []);
    assert.deepEqual(
      violations.map(v => [v.file, v.rule]),
      [
        [attempt, 'C3'],
        [receipts, 'C3'],
        [submit, 'C3'],
      ]
    );
  }
});

test('C3 refuses a fifth execution inside the two-insert unit', () => {
  const extra = reviewed[submit].replace(
    '  if (seats)',
    '  await tx.execute(sql`select 1`);\n  if (seats)'
  );
  assert.deepEqual(refusedExecutions(submit, extra, 'insertGroup'), [47, 60, 63]);
});

test('C3 refuses a fifth execution in another unit of the same file', () => {
  const extra =
    reviewed[attempt] + 'export function extra(tx) { return tx.execute(sql`select 1`); }\n';
  assert.deepEqual(refusedExecutions(attempt, extra, 'extra'), [22]);
});

test('C3 refuses drift in each granted INSERT column list', () => {
  const approval = reviewed[receipts].replace('revision,event_kind', 'revision,reason_code');
  assert.deepEqual(refusedExecutions(receipts, approval, 'appendEffect'), [135]);
  for (const [column, other] of [
    ['upload_position', 'upload_anchor_position'],
    ['source_paid_through', 'member_user_id'],
  ]) {
    const changed = reviewed[submit].replace(column, other);
    assert.deepEqual(refusedExecutions(submit, changed, 'insertGroup'), [47, 60]);
  }
});

test('C3 refuses changed SQL, a missing final principal check or a substituted tenant', () => {
  const deferred = reviewed[attempt].replace('all immediate', 'all deferred');
  assert.deepEqual(refusedExecutions(attempt, deferred, 'attempt'), [18]);
  const unchecked = reviewed[attempt].replace(
    'await principal(tx, s);\n    await tx.execute',
    '\n    await tx.execute'
  );
  assert.deepEqual(refusedExecutions(attempt, unchecked, 'attempt'), [18]);
  const injected = reviewed[receipts].replace('values (${s.tenant}', 'values (${q.tenant}');
  assert.deepEqual(refusedExecutions(receipts, injected, 'appendEffect'), [135]);
});

test('C3 binds the entire file even when the unit fingerprint is unchanged', () => {
  const changed = reviewed[attempt] + '// unrelated edit\n';
  assert.deepEqual(refusedExecutions(attempt, changed, 'attempt'), [18]);
});

test('C3 refuses an identical unit copied to a different file', () => {
  const copy = `${directory}/copy.server.ts`;
  assert.deepEqual(refusedExecutions(copy, reviewed[attempt], 'attempt'), [18]);
});
