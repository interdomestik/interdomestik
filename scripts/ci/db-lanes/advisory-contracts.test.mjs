import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { copyProtectedSelectors, scratch } from './inventory-fixture.mjs';
import { repoRoot, repositoryInventory } from './inventory.mjs';

const docked = 'packages/database/test/pg/local-container.test.ts';
const exception = {
  file: docked,
  reason: 'Starts its own container.',
  owner: 'Database',
  removeWhen: 'The suite can use the job service.',
};

test('credits database tooling tests only when the existing advisory contract step selects them', t => {
  const root = scratch(t);
  copyProtectedSelectors(root);
  writeFileSync(join(root, '.github/workflows/ci.yml'), '{}\n');
  const workflow = '.github/workflows/database-lanes.yml';
  const source = readFileSync(join(repoRoot, workflow), 'utf8');
  const files = ['execution', 'workflow'].map(name => `scripts/ci/db-lanes/${name}.test.mjs`);
  const existing = join(root, 'scripts/ci/db-lanes/exclusions.json');
  mkdirSync(dirname(existing), { recursive: true });
  writeFileSync(existing, JSON.stringify([exception]));
  mkdirSync(dirname(join(root, docked)), { recursive: true });
  writeFileSync(join(root, docked), '');
  for (const file of files) {
    writeFileSync(join(root, file), 'void process.env.DATABASE_URL;\n');
  }
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('add', '--', docked, ...files);
  const run = '        run: node --test scripts/ci/db-lanes/*.test.mjs';
  assert.ok(source.includes(run));
  writeFileSync(join(root, workflow), source);
  assert.deepEqual(
    repositoryInventory(root).filter(row => files.includes(row.file)),
    files.map(file => ({ file, lanes: ['advisory/database-lane-contracts'] }))
  );
  const disabledJob = source.replace(
    /(  database-lanes-advisory:\n[^\n]*\n)    if: >-\n(?:      [^\n]+\n)+/u,
    '$1    if: false\n'
  );
  assert.notEqual(disabledJob, source);
  const nonMatchingEvent = source.replace(
    /\non:\n[\s\S]*?\nconcurrency:/u,
    '\non: push\nconcurrency:'
  );
  assert.notEqual(nonMatchingEvent, source);
  for (const changed of [
    source.replace(run, `        if: false\n${run}`),
    source.replace(run, '        run: echo skipped'),
    disabledJob,
    nonMatchingEvent,
  ]) {
    writeFileSync(join(root, workflow), changed);
    assert.throws(() => repositoryInventory(root), /no CI lane.*execution\.test\.mjs/u);
  }
});
