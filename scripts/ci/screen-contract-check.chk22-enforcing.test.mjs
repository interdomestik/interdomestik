// CHK-22 enforces with an empty, frozen registry: the listed consent controls stay admitted, a new
// one is refused. The committed baseline and the audit action must both keep it blocking.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  BASELINE,
  INPUTS,
  W,
  baselineOf,
  scan,
} from './fixtures/screen-contract-check/cli-fixtures.mjs';
import { REPO_ROOT, commit, git, repo } from './fixtures/screen-contract-check/harness.mjs';

const OLD = `${W}/app/contract-old/page.tsx`;
const NEW = `${W}/app/contract-new/page.tsx`;
const page = id =>
  `export default function Page() { return <label>Consent<input type="checkbox" id="${id}" name="${id}" /></label>; }\n`;
const LISTED = `CHK-22|${OLD}|unregistered|input:oldConsent`;

test('enforcing CHK-22 admits the listed consent control and refuses a new one', t => {
  const baseline = baselineOf({ 'CHK-22': [LISTED] }, { mode: { 'CHK-22': 'fail' } });
  const root = repo(t, { ...INPUTS, [BASELINE]: baseline, [OLD]: page('oldConsent') });
  const args = ['--enforcing', '--base', git(root, 'rev-parse', 'HEAD'), '--head'];

  const kept = scan(t, root, [...args, commit(root, { 'README.md': 'unrelated\n' })]);
  assert.equal(kept.code, 0, JSON.stringify(kept.report));
  assert.deepEqual(kept.report.checks['CHK-22'].new, []);
  assert.equal(kept.report.checks['CHK-22'].total, 1);

  const added = scan(t, root, [...args, commit(root, { [NEW]: page('newsletterConsent') })]);
  assert.equal(added.code, 1);
  assert.deepEqual(added.report.checks['CHK-22'].new, [
    `CHK-22|${NEW}|unregistered|input:newsletterConsent`,
  ]);
});

test('a second consent control with a listed name in the same file is refused', t => {
  const control = '<input type="checkbox" id="oldConsent" name="oldConsent" />';
  const twice = `export default function Page() { return <label>Consent${control}${control}</label>; }\n`;
  const baseline = baselineOf({ 'CHK-22': [LISTED] }, { mode: { 'CHK-22': 'fail' } });
  const root = repo(t, { ...INPUTS, [BASELINE]: baseline, [OLD]: page('oldConsent') });
  const args = ['--enforcing', '--base', git(root, 'rev-parse', 'HEAD'), '--head'];

  const moved = scan(t, root, [...args, commit(root, { [OLD]: `\n\n${page('oldConsent')}` })]);
  assert.equal(moved.code, 0, 'a moved line is no new control');

  const { code, report } = scan(t, root, [...args, commit(root, { [OLD]: twice })]);
  assert.equal(code, 1);
  assert.equal(report.checks['CHK-22'].total, 2);
  assert.deepEqual(report.checks['CHK-22'].new, [LISTED]);
});

test('the committed baseline keeps CHK-09, CHK-22 and A11Y blocking', () => {
  const read = file => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'));
  const { checks } = read(BASELINE);
  for (const id of ['CHK-09', 'CHK-22', 'A11Y']) assert.equal(checks[id].mode, 'fail', id);
  assert.deepEqual(read('scripts/ci/screen-contract-consent-registry.json').entries, []);
});
