import assert from 'node:assert/strict';
import test from 'node:test';

import {
  compareDocuments,
  comparePayments,
  compareTables,
  differingPayments,
  judgeDrill,
} from '../release-readiness/restore-drill/measure.mjs';

const payment = index => ({
  reference: `P${index}`,
  amountMinor: 100 + index,
  documentKey: `P${index}.bin`,
  documentSha256: `digest-${index}`,
  acknowledgedAt: 1_000_000 + index * 1_000,
});
const witness = [1, 2, 3, 4, 5].map(payment);
const LOST_FROM = 1_010_000;
/** The rows that a restored database returns for these payments. */
const rows = (...indexes) =>
  indexes.map(index => {
    const { reference, amountMinor, documentKey, documentSha256 } = payment(index);
    return { reference, amountMinor, documentKey, documentSha256 };
  });

const good = () => ({
  payments: comparePayments(witness, rows(1, 2, 3), LOST_FROM),
  tables: compareTables({ a: { rows: 2, digest: 'x' } }, { a: { rows: 2, digest: 'x' } }),
  documents: compareDocuments(witness, { 'P1.bin': 'digest-1' }, LOST_FROM),
  replay: { first: 2, second: 0, different: [] },
  configuration: true,
  access: { withoutTenant: 0, withTenant: 4 },
  recoverySeconds: 60,
  cleanup: [],
});

test('measures the loss from the last recovered payment to the incident', () => {
  assert.deepEqual(good().payments, {
    ...{ confirmed: 5, recovered: 3, duplicates: 0, unknown: 0, changed: 0, gaps: 0 },
    ...{ lost: ['P4', 'P5'], pointSeconds: 7 },
  });
  assert.deepEqual(good().documents, {
    ...{ stored: 5, recovered: 1, damaged: 0, gaps: 0, lost: 4, pointSeconds: 8 },
  });
  assert.equal(judgeDrill(good()).passed, true);
});

test('names a gap, a duplicate and an unknown payment', () => {
  assert.equal(comparePayments(witness, rows(1, 3), LOST_FROM).gaps, 1);
  assert.equal(comparePayments(witness, rows(1, 1), LOST_FROM).duplicates, 1);
  assert.equal(comparePayments(witness, rows(1, 6), LOST_FROM).unknown, 1);
});

test('two payments with exchanged amounts keep the total and still fail the drill', () => {
  const swapped = rows(1, 2, 3);
  [swapped[0].amountMinor, swapped[1].amountMinor] = [
    swapped[1].amountMinor,
    swapped[0].amountMinor,
  ];
  const payments = comparePayments(witness, swapped, LOST_FROM);
  assert.equal(payments.changed, 2);
  const verdict = judgeDrill({ ...good(), payments });
  assert.deepEqual(verdict.failed, ['each recovered payment is unchanged']);
});

test('the final ledger is compared payment by payment and field by field', () => {
  assert.deepEqual(differingPayments(witness, rows(5, 4, 3, 2, 1)), []);
  assert.deepEqual(differingPayments(witness, rows(1, 2, 3, 4)), ['P5']);
  assert.deepEqual(differingPayments(witness, rows(1, 1, 2, 3, 4, 5, 6)), ['P1', 'P6']);
  for (const field of ['amountMinor', 'documentKey', 'documentSha256']) {
    const [first, ...others] = rows(1, 2, 3, 4, 5);
    assert.deepEqual(differingPayments(witness, [{ ...first, [field]: 'x' }, ...others]), ['P1']);
    delete first[field];
    assert.deepEqual(differingPayments(witness, [first, ...others]), ['P1']);
  }
});

test('the document loss counts from the oldest lost document, not from the newest copy', () => {
  const DAY = 24 * 60 * 60 * 1_000;
  const old = { ...payment(1), acknowledgedAt: LOST_FROM - DAY - 3_600_000 };
  const recent = { ...payment(2), acknowledgedAt: LOST_FROM - 7_000 };
  const documents = compareDocuments([old, recent], { 'P2.bin': 'digest-2' }, LOST_FROM);
  assert.equal(documents.pointSeconds, 25 * 3_600);
  assert.equal(documents.gaps, 1);
  const verdict = judgeDrill({ ...good(), documents });
  assert.deepEqual(verdict.failed, [
    'document recovery point',
    'documents came back undamaged and without a gap',
  ]);
  const both = { 'P1.bin': 'digest-1', 'P2.bin': 'digest-2' };
  assert.equal(compareDocuments([old, recent], both, LOST_FROM).pointSeconds, 0);
  const damaged = { ...both, 'P1.bin': 'other' };
  assert.equal(compareDocuments([old, recent], damaged, LOST_FROM).pointSeconds, 25 * 3_600);
  assert.equal(compareDocuments([], both, LOST_FROM).pointSeconds, null);
});

const failures = [
  ['a loss above 15 minutes', d => (d.payments.pointSeconds = 901), 'database recovery point'],
  [
    'nothing recovered',
    d => (d.payments = comparePayments(witness, [], LOST_FROM)),
    'recovery point',
  ],
  ['a gap', d => (d.payments.gaps = 1), 'in order, once'],
  ['a double entry', d => (d.payments.duplicates = 1), 'in order, once'],
  ['a second entry on replay', d => (d.replay.second = 1), 'entered again'],
  ['a payment not entered again', d => (d.replay.first = 1), 'entered again'],
  ['a wrong payment after the replay', d => (d.replay.different = ['P1']), 'entered again'],
  ['no comparison after the replay', d => delete d.replay.different, 'entered again'],
  ['a changed payment', d => (d.payments.changed = 1), 'unchanged'],
  ['no comparison of the payments', d => delete d.payments.changed, 'unchanged'],
  ['a gap in the documents', d => (d.documents.gaps = 1), 'without a gap'],
  ['a changed table', d => (d.tables = compareTables({ a: { rows: 1 } }, {})), 'unchanged'],
  ['no table compared', d => (d.tables = compareTables({}, {})), 'unchanged'],
  ['documents older than a day', d => (d.documents.pointSeconds = 86_401), 'document recovery'],
  ['a damaged document', d => (d.documents.damaged = 1), 'undamaged'],
  ['no document', d => (d.documents = compareDocuments(witness, {}, LOST_FROM)), 'document'],
  ['more than four hours', d => (d.recoverySeconds = 14_401), 'recovery time'],
  ['no measured time', d => (d.recoverySeconds = undefined), 'recovery time'],
  ['lost keys', d => (d.configuration = false), 'keys'],
  ['rows without a tenant', d => (d.access.withoutTenant = 1), 'tenant login'],
  ['a cleanup that left something', d => d.cleanup.push('a volume is left'), 'was removed'],
  ['a cleanup that is not in the record', d => delete d.cleanup, 'was removed'],
  ['no rows with a tenant', d => (d.access.withTenant = 0), 'tenant login'],
];
for (const [name, change, check] of failures) {
  test(`the drill fails on ${name}`, () => {
    const drill = good();
    change(drill);
    const verdict = judgeDrill(drill);
    assert.equal(verdict.passed, false);
    assert.ok(
      verdict.failed.some(title => title.includes(check)),
      verdict.failed.join('; ')
    );
  });
}

test('tables are compared by count, content and presence on both sides', () => {
  const before = { a: { rows: 1, digest: 'x' }, b: { rows: 1, digest: 'y' } };
  const after = { a: { rows: 1, digest: 'z' }, c: { rows: 1, digest: 'y' } };
  assert.deepEqual(compareTables(before, after).different, ['a', 'b', 'c']);
});
