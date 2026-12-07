import assert from 'node:assert/strict';
import test from 'node:test';
import { addedUnitCandidates } from './m4-hosted-path-evidence.mjs';

const empty = '0'.repeat(40);
const oldBlob = 'a'.repeat(40);
const blob = 'b'.repeat(40);
const anotherBlob = 'c'.repeat(40);
const spec = 'packages/domain-claims/src/staff-claims/close-shift.test.ts';
const uiSpec = 'apps/web/src/features/intake/form.test.tsx';
const product = 'packages/domain-claims/src/staff-claims/close-shift.ts';
const raw = (...records) => Buffer.from(records.join(''));
const row = (status, beforeMode, afterMode, beforeOid, afterOid, ...paths) =>
  `:${beforeMode} ${afterMode} ${beforeOid} ${afterOid} ${status}\0${paths.join('\0')}\0`;
const add = (file, mode = '100644', oid = blob) => row('A', '000000', mode, empty, oid, file);
const change = file => row('M', '100644', '100644', oldBlob, blob, file);

test('recognizes regular new unit tests using both exact raw diffs', () => {
  const diff = raw(add(spec), add(uiSpec, '100644', anotherBlob), change(product));
  assert.deepEqual(addedUnitCandidates(diff, diff), [
    { path: spec, blob },
    { path: uiSpec, blob: anotherBlob },
  ]);
  assert.deepEqual(addedUnitCandidates(raw(change(product)), raw(change(product))), []);
});

test('requires full for any existing, renamed, copied, executable or type-changed test', () => {
  const mustRunFull = [
    change(spec),
    row('D', '100644', '000000', oldBlob, empty, spec),
    row('R100', '100644', '100644', blob, blob, spec, product),
    row('R100', '100644', '100644', blob, blob, product, spec),
    row('C100', '100644', '100644', blob, blob, product, spec),
    row('C100', '100644', '100644', blob, blob, spec, product),
    row('M', '100644', '100755', oldBlob, blob, spec),
    row('T', '100644', '120000', oldBlob, blob, spec),
    add(spec, '100755'),
    add(spec, '120000'),
  ];
  for (const path of mustRunFull) {
    const diff = raw(path);
    assert.equal(addedUnitCandidates(diff, diff), null, path);
  }
});

test('requires full for protected paths even if a file has an ordinary unit-test suffix', () => {
  for (const path of [
    'apps/web/e2e/intake.test.ts',
    'apps/web/src/test/setup.test.ts',
    'apps/web/src/features/example/__tests__/fixture.test.ts',
    'apps/web/src/features/example/setup.fixture.ts',
    'apps/web/src/features/example/fixtures.ts',
    'apps/web/src/lib/__fixtures__/safe-route/new.test.ts',
    'apps/web/src/lib/__fixtures__/safe-route/data.ts',
    'apps/web/src/features/example/unit.test-helpers.ts',
    'apps/web/src/features/example/process.integration.test.ts',
    'packages/domain-claims/src/claims/security.rls.test.ts',
    'packages/database/src/claims/example.test.ts',
    'packages/domain-claims/src/tool-runner.test.ts',
    'packages/domain-claims/vitest.config.ts',
    'scripts/ci/example.test.ts',
    '.github/workflows/ci.yml',
    'package.json',
  ]) {
    const diff = raw(add(path));
    assert.equal(addedUnitCandidates(diff, diff), null, path);
  }
});

test('requires full for missing, empty, malformed or conflicting raw evidence', () => {
  const valid = raw(add(spec));
  for (const evidence of [
    undefined,
    Buffer.alloc(0),
    Buffer.from(add(spec).slice(0, -1)),
    raw(add('/absolute.test.ts')),
    raw(add('apps/web/src/../outside.test.ts')),
    raw(add(spec), add(spec)),
    raw(row('A', '100644', '100644', oldBlob, blob, spec)),
    raw(row('C200', '100644', '100644', blob, blob, product, spec)),
    raw(row('R100', '100644', '100644', blob, blob, spec)),
    raw(add(spec, '100644', 'b'.repeat(12))),
    raw(add(spec, '100644', anotherBlob)),
  ]) {
    assert.equal(addedUnitCandidates(valid, evidence), null);
    assert.equal(addedUnitCandidates(evidence, valid), null);
  }
});

test('rejects malformed evidence even when the inputs are byte-identical', () => {
  for (const invalid of [
    raw(row('A', '100644', '100644', oldBlob, blob, spec)),
    raw(row('M', '100644', '100644', empty, blob, product)),
    raw(row('R100', '100644', '100644', blob, blob, spec)),
    raw(row('U', '100644', '100644', oldBlob, blob, product)),
    raw(row('C75', '100644', '100644', oldBlob, blob, product, 'apps/web/src/new.ts')),
    raw(add(spec), add(spec)),
    raw(add('apps/web/src/../outside.test.ts')),
    Buffer.concat([raw(add(spec)).subarray(0, -1), Buffer.from([0xff, 0])]),
  ]) {
    assert.equal(addedUnitCandidates(invalid, invalid), null);
  }
});
