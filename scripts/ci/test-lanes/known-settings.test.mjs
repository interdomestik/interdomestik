import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { ENVIRONMENT, INPUTS } from './known-settings.mjs';
import { laneCommands, repoRoot } from './membership.mjs';

const read = file => readFileSync(join(repoRoot, file), 'utf8');
const REFUSED = /is not a known way to a lane/u;

/** The file of a place, and the workflow, job or step there. */
function find(place) {
  const [owner, ...names] = place.split(/, (?:job|step) /u);
  const file = owner.startsWith('./')
    ? `${owner.slice(2)}/action.yml`
    : `.github/workflows/${owner}`;
  const stepIn = (steps, name) => steps.find((step, i) => (step.name ?? String(i + 1)) === name);
  const part = document => {
    if (document.runs) return stepIn(document.runs.steps, names[0]);
    const [job, step] = names;
    if (step) return stepIn(document.jobs[job].steps, step);
    return job ? document.jobs[job] : document;
  };
  return { file, part };
}

const refuses = (place, change, what) => {
  const { file, part } = find(place);
  const altered = name => {
    if (name !== file) return read(name);
    const document = yaml.load(read(name));
    change(part(document), document);
    return yaml.dump(document);
  };
  assert.throws(() => laneCommands(altered), REFUSED, `${place}: ${what}`);
};

for (const [key, table] of [
  ['env', ENVIRONMENT],
  ['with', INPUTS],
])
  test(`every ${key} on the way to a lane is known by its value, in each place`, () => {
    assert.ok(Object.keys(table).length > 15);
    for (const [place, settings] of Object.entries(table)) {
      for (const name of Object.keys(settings)) {
        refuses(place, part => (part[key][name] = 'other'), `${name} is different`);
        refuses(place, part => delete part[key][name], `${name} is gone`);
      }
      refuses(place, part => (part[key].OTHER = '1'), 'a new one');
    }
  });

test('a value that reads a step in another form is refused', () => {
  const place =
    'database-lanes.yml, job database-lanes-advisory, step Run advisory PG database tests';
  for (const value of [
    // The input of review round 4: the step writes no such output, so the lane would not start.
    "${{ steps.migration.outputs['outcome'] }}",
    '${{ steps.migration.outputs.outcome }}',
    "${{ steps['migration'].outcome }}",
    '${{ steps.migration.conclusion }}',
    'failure',
  ])
    refuses(place, step => (step.env.MIGRATION_OUTCOME = value), value);
});

test('the step that a lane reads has to be the one that is known under this id', () => {
  const place = 'database-lanes.yml, job database-lanes-advisory';
  const at = (job, id) => job.steps.findIndex(step => step.id === id);
  refuses(place, job => job.steps.splice(at(job, 'migration'), 1), 'gone');
  refuses(
    place,
    job => (job.steps[at(job, 'migration')].run = 'bash scripts/ci/export-e2e-credentials.sh'),
    'another command'
  );
});

test('a job begins with the checkout, and a lane has its tools set up', () => {
  for (const [file, job] of [
    ['ci.yml', 'unit'],
    ['ci.yml', 'validation-surface'],
    ['e2e-nightly.yml', 'e2e'],
    ['test-lanes.yml', 'tools'],
  ])
    refuses(`${file}, job ${job}`, part => part.steps.shift(), 'no checkout');
  for (const [file, job] of [
    ['ci.yml', 'unit'],
    ['contracts-nightly.yml', 'contracts'],
    ['e2e-nightly.yml', 'e2e'],
  ])
    refuses(`${file}, job ${job}`, part => part.steps.splice(1, 1), 'no setup');
});
