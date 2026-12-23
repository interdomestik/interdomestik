import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { root } from './observer.mjs';
import { checkCatalog } from './office-selection.mjs';
import { inspectOfficeDriver, officeDriver } from '../tenant-guard/office-driver.mjs';
import { schemaTreeFromBlobs } from '../tenant-guard/sources.mjs';

const officeRoot = 'packages/database/';
function driverFixture() {
  const paths = [
    'src/office-registration-command.ts',
    'src/office-registration-connection.ts',
    'test/office-registration-boundaries.rls.test.ts',
    'test/office-pool.fixture.ts',
  ].map(file => officeRoot + file);
  return new Map(paths.map(file => [file, readFileSync(join(root, file), 'utf8')]));
}

function inspectDriver(changes = []) {
  const files = driverFixture();
  for (const [path, text] of changes) files.set(path, text);
  return inspectOfficeDriver(schemaTreeFromBlobs(files));
}

test('the office driver needs its exact URL, capacity, posture and live observations', () => {
  assert.equal(inspectDriver().problem, undefined);
  const source = driverFixture().get(officeDriver);
  const duplicate = source.split('\n').find(line => line.startsWith('import postgres '));
  assert.ok(duplicate);
  assert.equal(inspectDriver([[officeDriver, source + duplicate]]).problem, officeDriver);
  for (const [before, after] of [
    ['process.env.OFFICE_REGISTRATION_DATABASE_URL', 'undefined'],
    ['max: 1', 'max: 2'],
    ['posture?.allowed !== true', 'false'],
    ['return work(tx);', 'return undefined;'],
    ['import postgres', 'import postgresDuplicate'],
  ]) {
    assert.equal(
      inspectDriver([[officeDriver, source.replace(before, after)]]).problem,
      officeDriver
    );
  }
  for (const name of ['office-registration-boundaries.rls.test.ts', 'office-pool.fixture.ts']) {
    const file = officeRoot + 'test/' + name;
    assert.equal(inspectDriver([[file, '']]).problem, file);
  }
});

test('the K1 helper cannot be detached, relocated or invoked with a different ledger count', () => {
  const entries = ['k1-role-writer.rls.test.ts', 'k1-role-writer-catalog.fixture.ts'].map(name => {
    const file = officeRoot + 'test/' + name;
    return [file, readFileSync(join(root, file), 'utf8')];
  });
  const [writer, helper] = entries;
  for (const candidate of [
    [writer],
    [helper],
    [
      [writer[0], writer[1].replace(/proveK1Catalog\(admin, \d+\)/u, 'proveK1Catalog(admin, 1)')],
      helper,
    ],
    [writer, [helper[0], '\n' + helper[1]]],
    [writer, [helper[0], helper[1].replace('DISABLE TRIGGER', 'ENABLE TRIGGER')]],
  ]) {
    const errors = [];
    checkCatalog(new Map(candidate), errors);
    assert.equal(errors.length, 1);
  }
});
