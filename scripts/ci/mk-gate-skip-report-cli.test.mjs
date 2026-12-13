import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const script = fileURLToPath(new URL('./mk-gate-skip-report.mjs', import.meta.url));

test('MK baseline writer refuses CI before opening the report', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'mk-baseline-ci-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const report = path.join(directory, 'missing-report.json');
  for (const env of [{ GITHUB_ACTIONS: 'true' }, { CI: '1' }]) {
    const result = spawnSync(process.execPath, [script, '--write-baseline', report], {
      encoding: 'utf8',
      env,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--write-baseline is disabled in CI/u);
  }
});

test('MK baseline writer only reads regular JSON reports inside the repository', t => {
  const inside = mkdtempSync(path.join(repoRoot, '.mk-baseline-test-'));
  t.after(() => rmSync(inside, { recursive: true, force: true }));
  const outside = mkdtempSync(path.join(tmpdir(), 'mk-baseline-test-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const invalidReport = '{"errors":[],"suites":[]}';
  const outsideReport = path.join(outside, 'report.json');
  const insideReport = path.join(inside, 'report.json');
  const wrongExtension = path.join(inside, 'report.txt');
  const directory = path.join(inside, 'directory.json');
  const symlink = path.join(inside, 'linked.json');
  for (const file of [outsideReport, insideReport, wrongExtension]) {
    writeFileSync(file, invalidReport);
  }
  mkdirSync(directory);
  symlinkSync(outsideReport, symlink);

  for (const [report, expected] of [
    [path.relative(repoRoot, insideReport), /Empty MK gate report/u],
    [
      path.relative(repoRoot, outsideReport),
      /Report must be a regular .json file inside the repository/u,
    ],
    [wrongExtension, /Report must be a regular .json file inside the repository/u],
    [directory, /Report must be a regular .json file inside the repository/u],
    [symlink, /Report must be a regular .json file inside the repository/u],
  ]) {
    const result = spawnSync(process.execPath, [script, '--write-baseline', report], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {},
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, report);
    assert.match(result.stderr, expected);
  }
});
