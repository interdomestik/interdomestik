import assert from 'node:assert/strict';
import test from 'node:test';
import { KERNEL_ANCHOR, LEGACY_PINS } from './tenant-guard/manifest.mjs';
import { proveSchemaAdmission } from './tenant-guard/rules-schema-admission.mjs';
import { evaluate } from './tenant-guard/rules.mjs';
import { gitIdentity, readSchemaTree } from './tenant-guard/sources.mjs';
import { MIGRATION_JOURNAL, RECEIPT_SQL } from './tenant-guard/storage-receipt-prerequisite.mjs';
import {
  anchor as storageFloor,
  BARREL,
  dark,
  edit,
  HISTORICAL_RESOLVER_RECORD,
  INBOUND,
  journal,
  journalEntry,
  predecessorReceiptSql,
  readerRecord,
  SCHEMA,
  storage,
  VERIFIER,
} from './tenant-guard/tests/path-c-test-support.mjs';

const ROOT = new URL('../../', import.meta.url);
const anchor = readSchemaTree(ROOT, KERNEL_ANCHOR, 'anchor');
const floor = readSchemaTree(ROOT, gitIdentity(ROOT, '127ebe483'), 'floor');
const exact = readSchemaTree(ROOT, gitIdentity(ROOT, 'fad43a1e7'), 'exact');

const table = name =>
  "import { pgTable, text } from 'drizzle-orm/pg-core';\n" +
  `export const ${name} = pgTable('${name.replace(/[A-Z]/gu, letter => '_' + letter.toLowerCase())}', { id: text('id').primaryKey() }).enableRLS();\n`;
const append = (tree, name) =>
  edit(tree, [
    [BARREL, tree.sources.get(BARREL) + `export * from './${name}';\n`],
    [`${SCHEMA}/${name}.ts`, table(name)],
  ]);

const prior = append(exact, 'settledFirst');
const second = append(prior, 'settledSecond');
const proof = (base, candidate) =>
  proveSchemaAdmission(
    { anchor, floor, base, candidate },
    LEGACY_PINS,
    candidate.graph,
    candidate.sources,
    HISTORICAL_RESOLVER_RECORD
  );

for (const [name, base, candidate] of [
  ['N1 first tail append', exact, prior],
  ['N1 second tail append', prior, second],
  ['N2 unchanged after a tail append', prior, prior],
  [
    'N2 unrelated change after a tail append',
    prior,
    edit(prior, [
      ['apps/web/src/lib/settled-unrelated.ts', 'export const settledUnrelated = 1;\n'],
    ]),
  ],
]) {
  test(name, () => {
    const result = proof(base, candidate);
    assert.equal(result.ok, true, result.reason);
  });
}

const storageBase = append(dark, 'settledFirst');
const storageCandidate = append(append(storage, 'settledFirst'), 'settledSecond');
function scanStorage(base, candidate, changes = []) {
  const result = evaluate({
    graph: candidate.graph,
    sources: candidate.sources,
    trusted: base.sources,
    schemaAdmission: {
      anchor: anchor.sources.has(INBOUND) ? edit(dark, changes) : storageFloor,
      floor: storageFloor,
      base,
      candidate,
    },
    contracts: [],
    admissions: [readerRecord],
    resolverRecord: HISTORICAL_RESOLVER_RECORD,
  });
  assert.equal(result.schemaAdmission.ok, true, result.schemaAdmission.reason);
  return result;
}

test('N7 prior and second appends preserve both Storage B permissions', () => {
  const laterEntry = {
    ...journalEntry,
    idx: journalEntry.idx + 1,
    tag: '0115_settled_fixture',
    when: journalEntry.when + 1,
  };
  const result = scanStorage(
    storageBase,
    edit(storageCandidate, [[MIGRATION_JOURNAL, journal(journalEntry, laterEntry)]])
  );
  assert.equal(result.schemaAdmission.storageReceiptBase, true);
  assert.equal(result.schemaAdmission.storageReceiptCandidate, true);
  assert.equal(result.telemetry.c1Admissions, 1);
  assert.deepEqual(
    result.violations.filter(({ rule }) => rule === 'R-a' || rule === 'R-d'),
    []
  );
});

const sqlDrift = [RECEIPT_SQL, storage.blobs.get(RECEIPT_SQL) + '\n'];
for (const [side, priorTree, nextTree, anchorChanges, baseReceipt, reason] of [
  [
    'candidate with a duplicate journal tag',
    storageBase,
    edit(storageCandidate, [
      [MIGRATION_JOURNAL, journal(journalEntry, { ...journalEntry, idx: journalEntry.idx + 1 })],
    ]),
    [],
    true,
    'requires exact 0114 SQL and journal entry on the candidate',
  ],
  [
    'protected base with the predecessor SQL repaired on the candidate',
    edit(storageBase, [[RECEIPT_SQL, predecessorReceiptSql]]),
    storageCandidate,
    [],
    undefined,
    'requires exact WP-12.1 schema and 0114 on the protected base',
  ],
  [
    'candidate',
    storageBase,
    edit(storageCandidate, [sqlDrift]),
    [],
    true,
    'requires exact 0114 SQL and journal entry on the candidate',
  ],
  [
    'protected base',
    edit(storageBase, [
      [MIGRATION_JOURNAL, journal(journalEntry, { ...journalEntry, tag: '0114_duplicate_index' })],
    ]),
    storageCandidate,
    [],
    undefined,
    'requires exact WP-12.1 schema and 0114 on the protected base',
  ],
  [
    'anchor',
    storageBase,
    storageCandidate,
    [sqlDrift],
    undefined,
    'requires exact WP-12.1 schema and 0114 on the protected base',
  ],
]) {
  test(`N7 0114 drift on the ${side} withholds Storage B permissions`, () => {
    const result = scanStorage(priorTree, nextTree, anchorChanges);
    assert.equal(result.schemaAdmission.storageReceiptBase, baseReceipt);
    assert.equal(
      result.schemaAdmission.storageReceiptCandidate,
      baseReceipt === true ? false : undefined
    );
    assert.equal(result.telemetry.c1Admissions ?? 0, 0);
    assert.ok(
      result.violations.some(
        ({ rule, detail }) => rule === 'C1' && detail === `storage reader ${reason}`
      )
    );
    assert.ok(
      result.violations.some(
        ({ rule, detail }) => rule === 'R-a' && detail === `storage receipt ${reason}`
      )
    );
    assert.equal(
      result.violations.filter(
        ({ rule, file, detail }) =>
          rule === 'R-d' &&
          file === VERIFIER &&
          detail === 'connection-control SQL outside tenant.ts'
      ).length,
      7
    );
  });
}
