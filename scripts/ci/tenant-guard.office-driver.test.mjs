import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { inspectOfficeDriver, officeDriver } from './tenant-guard/office-driver.mjs';
import { evaluate } from './tenant-guard/rules.mjs';
import { schemaTreeFromBlobs } from './tenant-guard/sources.mjs';

// The office login predicate reads row_security, which the connection-control rule refuses outside
// the tenant kernel. The guard admits that one text node of the digest-bound driver, nothing else.
const root = new URL('../../', import.meta.url);
const db = 'packages/database/';
const poolFixture = db + 'test/office-pool.fixture.ts';
const boundaries = db + 'test/office-registration-boundaries.rls.test.ts';
const fixture = new Map(
  [
    db + 'package.json',
    db + 'src/index.ts',
    db + 'src/schema.ts',
    db + 'src/office-registration-command.ts',
    poolFixture,
    boundaries,
    officeDriver,
  ].map(file => [file, readFileSync(new URL(file, root), 'utf8')])
);
const driver = fixture.get(officeDriver);
const clause = "current_setting('row_security') = 'on'";
const opening = 'export const officePostureSql = `';

function tree(changes = []) {
  const files = new Map(fixture);
  for (const [file, text] of changes) {
    if (text === undefined) files.delete(file);
    else files.set(file, text);
  }
  return schemaTreeFromBlobs(files);
}

function scan(changes) {
  const { sources, graph } = tree(changes);
  const { violations } = evaluate({
    graph,
    sources,
    trusted: new Map(),
    legacyPins: null,
    contracts: [],
    admissions: [],
  });
  return violations;
}

// The finding of the connection-control rule itself. The digest refusal of the same driver has the
// unit 'office driver' and another detail, so it can never satisfy this.
const controlFindings = (violations, file, unit) =>
  violations.filter(
    item =>
      item.rule === 'R-d' &&
      item.detail === 'connection-control SQL outside tenant.ts' &&
      item.file === file &&
      item.unit === unit
  );

function nodesOf(source) {
  const nodes = [];
  const visit = node => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return nodes;
}

test('the exact driver has no connection-control or driver finding', () => {
  assert.deepEqual(
    scan().filter(({ rule }) => rule === 'C1' || rule === 'R-d'),
    []
  );
});

test('exactly one node of the whole valid driver is accepted', () => {
  const candidate = tree();
  const office = inspectOfficeDriver(candidate);
  assert.equal(office.problem, undefined);
  const source = candidate.graph.sourceFileOf(officeDriver);
  assert.equal(source.text, driver);
  const nodes = nodesOf(source);
  const accepted = nodes.filter(node => office.controls(officeDriver, node));
  assert.equal(accepted.length, 1);
  const [node] = accepted;
  assert.ok(ts.isTemplateHead(node));
  assert.equal(node.text.split(clause).length, 2);
  assert.equal(node.parent.parent.name.getText(), 'officePostureSql');
  // The same nodes, claimed for another path, are never accepted.
  assert.ok(!nodes.some(item => office.controls(db + 'src/other.ts', item)));
  // Nor is any node of a source that differs from the reviewed one by a single byte.
  const altered = ts.createSourceFile(officeDriver, driver + '\n', ts.ScriptTarget.Latest, true);
  assert.ok(!nodesOf(altered).some(item => office.controls(officeDriver, item)));
});

const replaced = (from, to) => {
  assert.equal(driver.split(from).length, 2, from);
  return driver.replace(from, () => to);
};
for (const [name, changes, file, unit] of [
  [
    'the same text in another file',
    [
      [
        db + 'src/other-posture.ts',
        `export const officePostureSql = \`SELECT ${clause} \${1}\`;\n`,
      ],
    ],
    db + 'src/other-posture.ts',
    'officePostureSql',
  ],
  [
    'a second row_security string in the driver',
    [[officeDriver, `${driver}\nexport const second = "${clause}";\n`]],
    officeDriver,
    'second',
  ],
  [
    'an inverted clause',
    [[officeDriver, replaced(clause, "current_setting('row_security') = 'off'")]],
    officeDriver,
    'officePostureSql',
  ],
  [
    'set_config in place of the read',
    [[officeDriver, replaced(clause, "set_config('row_security', 'on', true) = 'on'")]],
    officeDriver,
    'officePostureSql',
  ],
  [
    'a role change before the predicate',
    [[officeDriver, replaced(opening, `${opening}SET ROLE postgres;`)]],
    officeDriver,
    'officePostureSql',
  ],
  [
    'the predicate on another line',
    [[officeDriver, replaced(opening, `\n${opening}`)]],
    officeDriver,
    'officePostureSql',
  ],
  [
    'a wrong driver digest',
    [[officeDriver, `${driver}// unreviewed\n`]],
    officeDriver,
    'officePostureSql',
  ],
  ['a missing pool proof', [[poolFixture, undefined]], officeDriver, 'officePostureSql'],
  ['a missing boundary proof', [[boundaries, undefined]], officeDriver, 'officePostureSql'],
  [
    'an unreviewed consumer of the driver',
    [[db + 'src/consumer.ts', "export * from './office-registration-connection';\n"]],
    officeDriver,
    'officePostureSql',
  ],
]) {
  test(`the row_security admission refuses ${name}`, () => {
    const violations = scan(changes);
    assert.equal(controlFindings(violations, file, unit).length, 1, JSON.stringify(violations));
  });
}
