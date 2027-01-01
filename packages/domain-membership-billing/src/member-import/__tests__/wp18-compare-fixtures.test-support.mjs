import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const marker = '{"wp18RlsTimings":1,';
const expected = { generated: 55, named: 8 };

function groups(path) {
  const found = {};
  const counts = { generated: 0, named: 0 };
  let seconds = 0;
  let samplingSeconds = 0;
  let finished = false;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/u)) {
    const start = line.indexOf(marker);
    if (start === -1) continue;
    const row = JSON.parse(line.slice(start));
    if (row.kind === 'total') {
      assert(!finished, `Multiple runs in ${path}`);
      finished = true;
    }
    if (row.kind !== 'matrix') continue;
    assert(!Object.hasOwn(found, row.name), `Duplicate group ${row.name} in ${path}`);
    assert.equal(row.count, 1, `Repeated group ${row.name} in ${path}`);
    const [kind] = row.name.split('/');
    assert(Object.hasOwn(counts, kind), `Unexpected group ${row.name} in ${path}`);
    counts[kind] += 1;
    assert.match(
      row.comparison ?? '',
      /^[a-f0-9]{64}$/u,
      `Missing full cell evidence for ${row.name}. Run both matrices with WP18_RLS_TIMINGS=1 and WP18_RLS_FINGERPRINT=all.`
    );
    for (const name of ['cells', 'completed', 'late', 'early', 'faults', 'answers'])
      assert(Number.isInteger(row.cases?.[name]), `Missing ${name} in ${row.name}`);
    assert.equal(row.cases.faults, 0, `Matrix faults in ${row.name}`);
    found[row.name] = { cases: row.cases, comparison: row.comparison };
    seconds += row.phases.fixture.ms / 1_000;
    samplingSeconds += row.phases.fingerprint.ms / 1_000;
  }
  assert(finished, `Missing stopwatch total in ${path}`);
  assert.deepEqual(counts, expected, `Missing groups in ${path}`);
  return { found, seconds, samplingSeconds };
}

const [before, after] = process.argv.slice(2);
assert(before && after, 'Usage: node wp18-compare-fixtures.test-support.mjs BASELINE OPTIMIZED');
const baseline = groups(before);
const optimized = groups(after);
assert.deepEqual(optimized.found, baseline.found);
process.stdout.write(
  `63 matrix groups match. Fixture seconds ${baseline.seconds.toFixed(1)} → ${optimized.seconds.toFixed(1)}.\n`
);
process.stdout.write(
  `Fingerprint seconds ${baseline.samplingSeconds.toFixed(1)} → ${optimized.samplingSeconds.toFixed(1)}.\n`
);
