import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const comparator = fileURLToPath(
  new URL('./wp18-compare-fixtures.test-support.mjs', import.meta.url)
);
const hash = 'a'.repeat(64);

function log(ms, comparison) {
  const groups = [
    ...Array.from({ length: 55 }, (_, i) => `generated/${i}`),
    ...Array.from({ length: 8 }, (_, i) => `named/${i}`),
  ];
  const rows = groups.map(name => ({
    kind: 'matrix',
    name,
    count: 1,
    phases: { fixture: { count: 1, ms }, fingerprint: { count: 2, ms: 20 } },
    cases: { cells: 1, completed: 1, early: 0, late: 0, faults: 0, answers: 1 },
    fixture: { fingerprint: hash, tables: { tenants: 1 } },
    comparison: name === 'named/7' ? comparison : hash,
  }));
  return [...rows, { kind: 'total' }]
    .map(row => JSON.stringify({ wp18RlsTimings: 1, ...row }))
    .join('\n');
}

function compare(t, before, after) {
  const directory = mkdtempSync(join(tmpdir(), 'wp18-compare-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const baseline = join(directory, 'baseline.jsonl');
  const optimized = join(directory, 'optimized.jsonl');
  writeFileSync(baseline, before);
  writeFileSync(optimized, after);
  const result = spawnSync(process.execPath, [comparator, baseline, optimized], {
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  return result;
}

test('equal evidence compares successfully at any duration and prints elapsed seconds', t => {
  const result = compare(t, log(1000, hash), log(4000, hash));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /63\.0 → 252\.0/u);
  assert.match(result.stdout, /Fingerprint seconds 1\.3 → 1\.3/u);
});

test('a changed group hash fails despite identical counts', t => {
  assert.equal(compare(t, log(1000, hash), log(1000, 'b'.repeat(64))).status, 1);
});

test('a report without complete cell evidence fails even against itself', t => {
  const incomplete = log(1000, undefined);
  assert.equal(compare(t, incomplete, incomplete).status, 1);
});
