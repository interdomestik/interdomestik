import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import webPackageJson from '../apps/web/package.json' with { type: 'json' };

test('door smoke lane is wired explicitly', () => {
  const e2eLaneRunner = readFileSync(
    new URL('../scripts/run-e2e-lane.mjs', import.meta.url),
    'utf8'
  );

  assert.match(e2eLaneRunner, /--project=smoke-door/);
  assert.doesNotMatch(e2eLaneRunner, /smoke-ida|front-door-ida|setup-ida/);
});

test('the state lane does not set up the door smoke state', () => {
  const e2eLaneRunner = readFileSync(
    new URL('../scripts/run-e2e-lane.mjs', import.meta.url),
    'utf8'
  );
  const setupArgsBlock = e2eLaneRunner.match(/const setupArgs = \[(?<body>[\s\S]*?)\];/);

  assert.ok(setupArgsBlock?.groups?.body);
  assert.doesNotMatch(setupArgsBlock.groups.body, /setup-door-/);
});

test('door smoke lane runs gatekeeper before Playwright', () => {
  const e2eLaneRunner = readFileSync(
    new URL('../scripts/run-e2e-lane.mjs', import.meta.url),
    'utf8'
  );
  const smokeLaneStart = e2eLaneRunner.indexOf("'smoke-door':");
  const nextLaneStart = e2eLaneRunner.indexOf('\n  ks:', smokeLaneStart);

  assert.notEqual(smokeLaneStart, -1);
  assert.notEqual(nextLaneStart, -1);
  assert.match(e2eLaneRunner.slice(smokeLaneStart, nextLaneStart), /gatekeeper: true/);
});

test('production smoke remains distinct from the door smoke', () => {
  assert.equal(
    webPackageJson.scripts['e2e:smoke'],
    'playwright test --grep "@smoke" --project=ks-sq --project=mk-mk --workers=1'
  );
  assert.equal(
    webPackageJson.scripts['test:smoke'],
    "playwright test --project=smoke --grep '@smoke'"
  );
  assert.equal(
    webPackageJson.scripts['e2e:smoke:door'],
    'playwright test --grep "@smoke" --project=smoke-door --workers=1'
  );
  assert.equal(
    webPackageJson.scripts['test:smoke:door'],
    "playwright test --project=smoke-door --grep '@smoke'"
  );
});

test('the front-door lane selects the renamed door projects', () => {
  assert.match(
    webPackageJson.scripts['e2e:front-door'],
    /--project=front-door-ks --project=front-door-mk/
  );
  assert.equal(webPackageJson.scripts['e2e:smoke:ida'], undefined);
  assert.equal(webPackageJson.scripts['test:smoke:ida'], undefined);
});
