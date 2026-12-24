import assert from 'node:assert/strict';
import test from 'node:test';

import {
  compareDocuments,
  comparePayments,
  compareTables,
  judgeDrill,
} from '../release-readiness/restore-drill/measure.mjs';

const payment = index => ({
  reference: `P${index}`,
  documentKey: `P${index}.bin`,
  documentSha256: `digest-${index}`,
  acknowledgedAt: 1_000_000 + index * 1_000,
});
const witness = [1, 2, 3, 4, 5].map(payment);
const LOST_FROM = 1_010_000;

const good = () => ({
  payments: comparePayments(witness, ['P1', 'P2', 'P3'], LOST_FROM),
  tables: compareTables({ a: { rows: 2, digest: 'x' } }, { a: { rows: 2, digest: 'x' } }),
  documents: compareDocuments(witness, { 'P1.bin': 'digest-1' }, LOST_FROM),
  replay: { first: 2, second: 0, totalMatches: true },
  configuration: true,
  access: { withoutTenant: 0, withTenant: 4 },
  recoverySeconds: 60,
});

test('measures the loss from the last recovered payment to the incident', () => {
  assert.deepEqual(good().payments, {
    ...{ confirmed: 5, recovered: 3, duplicates: 0, unknown: 0, gaps: 0 },
    ...{ lost: ['P4', 'P5'], pointSeconds: 7 },
  });
  assert.equal(good().documents.pointSeconds, 9);
  assert.equal(judgeDrill(good()).passed, true);
});

test('names a gap, a duplicate and an unknown payment', () => {
  assert.equal(comparePayments(witness, ['P1', 'P3'], LOST_FROM).gaps, 1);
  assert.equal(comparePayments(witness, ['P1', 'P1'], LOST_FROM).duplicates, 1);
  assert.equal(comparePayments(witness, ['P1', 'X'], LOST_FROM).unknown, 1);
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
  ['another total', d => (d.replay.totalMatches = false), 'entered again'],
  ['a changed table', d => (d.tables = compareTables({ a: { rows: 1 } }, {})), 'unchanged'],
  ['no table compared', d => (d.tables = compareTables({}, {})), 'unchanged'],
  ['documents older than a day', d => (d.documents.pointSeconds = 86_401), 'document recovery'],
  ['a damaged document', d => (d.documents.damaged = 1), 'undamaged'],
  ['no document', d => (d.documents = compareDocuments(witness, {}, LOST_FROM)), 'document'],
  ['more than four hours', d => (d.recoverySeconds = 14_401), 'recovery time'],
  ['no measured time', d => (d.recoverySeconds = undefined), 'recovery time'],
  ['lost keys', d => (d.configuration = false), 'keys'],
  ['rows without a tenant', d => (d.access.withoutTenant = 1), 'tenant login'],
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
