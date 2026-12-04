import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BASELINE,
  INPUTS,
  W,
  baselineOf,
  scan,
} from './fixtures/screen-contract-check/cli-fixtures.mjs';
import { commit, git, repo } from './fixtures/screen-contract-check/harness.mjs';

const baseline = baselineOf({}, { mode: { A11Y: 'fail' } });

function fixture(t) {
  const root = repo(t, { ...INPUTS, [BASELINE]: baseline });
  return { root, base: git(root, 'rev-parse', 'HEAD') };
}

for (const [label, text] of [
  ['missing', null],
  ['empty', ''],
  ['unparseable', '{'],
  ['valid but empty', '{"version":1,"takenAt":"x","checks":{},"exceptions":[]}'],
]) {
  test(`enforcing A11Y refuses ${label} head baseline input`, t => {
    const { root, base } = fixture(t);
    const head = commit(root, { [BASELINE]: text });
    const { code, report } = scan(t, root, ['--enforcing', '--base', base, '--head', head]);
    assert.equal(code, 2);
    assert.equal(report.invocation, 'enforcing');
    assert.equal(report.status, 'error');
    assert.ok(report.errors.length > 0);
  });
}

test('enforcing A11Y refuses a new unlabelled input', t => {
  const { root, base } = fixture(t);
  const file = `${W}/app/contract-case/page.tsx`;
  const accepted = commit(root, {
    [file]:
      'export default function Page() { return <><label htmlFor="field">Field</label><input id="field" /></>; }\n',
  });
  const refused = commit(root, {
    [file]: 'export default function Page() { return <input id="field" />; }\n',
  });
  const args = ['--enforcing', '--base', base, '--head'];
  const clean = scan(t, root, [...args, accepted]);
  assert.equal(clean.code, 0);
  assert.deepEqual(Object.keys(clean.report.checks), ['A11Y']);
  assert.deepEqual(clean.report.checks['A11Y'].new, []);

  const defect = scan(t, root, [...args, refused]);
  assert.equal(defect.code, 1);
  assert.equal(defect.report.checks['A11Y'].enforcing, true);
  assert.deepEqual(defect.report.checks['A11Y'].new, [
    `A11Y|${file}|screen-contract/labelled-control|input`,
  ]);
});
