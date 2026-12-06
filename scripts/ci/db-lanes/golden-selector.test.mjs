import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { copyProtectedSelectors, scratch } from './inventory-fixture.mjs';
import { protectedLanes } from './protected-lanes.mjs';

const files = ['baseline', 'admission', 'sessions', 'search-path', 'transactions'].map(
  name => `test/pg/seed-golden-first-build-${name}.test.ts`
);
const wrapper = `tsx test/pg/seed-golden-suite-runner.ts ${files.join(' ')}`;

test('the explicit golden wrapper keeps every original suite in the required journal lane', t => {
  const root = scratch(t);
  copyProtectedSelectors(root);
  const lane = protectedLanes(root).find(item => item.name === 'e2e-gate/journal-parity');
  for (const file of files) {
    assert.equal(lane.files.filter(item => item === `packages/database/${file}`).length, 1);
  }
  assert.equal(new Set(lane.files).size, lane.files.length, 'no duplicate suite credit');
  assert.ok(
    lane.files.indexOf('packages/database/test/pg/journal-schema-parity.test.ts') <
      lane.files.indexOf(`packages/database/${files[0]}`)
  );
});

test('a missing, replaced or reordered golden selector cannot earn protected credit', async t => {
  for (const replacement of [
    'tsx test/pg/seed-golden-suite-runner.ts',
    `tsx test/pg/seed-golden-suite-runner.ts ${files.slice(1).join(' ')}`,
    `tsx test/pg/seed-golden-suite-runner.ts ${files.toReversed().join(' ')}`,
    `${wrapper} test/critical-rls-tables.test.ts`,
  ]) {
    await t.test(replacement, scenario => {
      const root = scratch(scenario);
      copyProtectedSelectors(root);
      const path = join(root, 'packages/database/package.json');
      const pkg = JSON.parse(readFileSync(path, 'utf8'));
      assert.ok(pkg.scripts['test:journal-parity'].includes(wrapper));
      pkg.scripts['test:journal-parity'] = pkg.scripts['test:journal-parity'].replace(
        wrapper,
        replacement
      );
      writeFileSync(path, JSON.stringify(pkg));
      const warnings = [];
      const lanes = protectedLanes(root, [], [], (lane, error) =>
        warnings.push([lane, error.message])
      );
      assert.equal(
        lanes.some(lane => lane.name === 'e2e-gate/journal-parity'),
        false
      );
      assert.equal(warnings.length, 1);
      assert.equal(warnings[0][0], 'e2e-gate/journal-parity');
      assert.match(warnings[0][1], /Unsupported runner|Golden wrapper requires/);
    });
  }
});
