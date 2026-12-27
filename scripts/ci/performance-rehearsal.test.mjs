import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { expectedRows, JOURNEYS } from '../rehearsal/performance/journeys.mjs';
import {
  commonInterval,
  judgeRun,
  percentile75,
  summarise,
} from '../rehearsal/performance/measures.mjs';
import { readRoster, targetKind } from '../rehearsal/performance/roster.mjs';
import {
  readRecord,
  RECORDS,
  recordPath,
  writeRecord,
} from '../release-readiness/record-files.mjs';

const session = (index, overrides = {}) => ({
  ...{ id: `s${index}`, tenant: 'mk', role: 'member', locale: 'mk', caseId: 'case' },
  ...{ origin: 'http://mk.127.0.0.1.nip.io:3000', email: `m${index}@example.test`, ...overrides },
});
const row = value => ({ journey: 'sign-in', tenant: 'mk', measure: 'keyAction', value });
const expected = [{ journey: 'sign-in', tenant: 'mk', measure: 'keyAction', count: 4 }];

test('the 75th percentile is the nearest rank and has no value without samples', () => {
  assert.equal(percentile75([4, 1, 3, 2]), 3);
  assert.equal(percentile75([10]), 10);
  assert.equal(percentile75([1, 2, 3, 4, 5]), 4);
  assert.equal(percentile75([]), null);
});

test('a row passes at the limit and fails above it, incomplete or empty', () => {
  const at = values => summarise(values.map(row), expected)[0];
  assert.equal(at([100, 100, 1_500, 9_000]).passed, true);
  assert.equal(at([100, 100, 1_501, 9_000]).passed, false);
  assert.deepEqual([at([1, 1, 1]).passed, at([1, 1, 1]).samples], [false, 3]);
  assert.deepEqual([at([]).passed, at([]).p75], [false, null]);
});

test('overlap needs one moment at which every session is active', () => {
  const span = (startedAt, finishedAt) => ({ startedAt, finishedAt });
  assert.equal(commonInterval([span(0, 10), span(4, 12)]), 6);
  assert.equal(commonInterval([span(0, 10), span(10, 12)]), 0);
  assert.equal(commonInterval([]), 0);
});

const crew = (tenant, role, count) => Array.from({ length: count }, () => ({ tenant, role }));
const THIRTEEN = [
  ...[...crew('mk', 'member', 6), ...crew('mk', 'staff', 3)],
  ...[...crew('ks', 'member', 3), ...crew('ks', 'staff', 1)],
];
/** Rows of a run in which every expected sample is present and fast. */
const measured = sessions =>
  expectedRows(JOURNEYS, sessions, 10).map(({ count, ...entry }) => ({
    ...{ ...entry, samples: count, expected: count, p75: 1, limit: 1, passed: true },
  }));
const complete = () => ({
  rows: measured(THIRTEEN),
  ...{ failures: [], hung: 0, serverTimeouts: 0, sessions: 13, hosted: true, notRun: [] },
  waves: Array.from({ length: 10 }, () => ({ commonMilliseconds: 5 })),
});

test('only a complete hosted run is binding, and only a clean run is within the limits', () => {
  assert.deepEqual(judgeRun(complete()), {
    ...{ class: 'BINDING', trialBecause: [], passed: true, reasons: [] },
  });
  for (const change of [
    { hosted: false },
    { sessions: 12 },
    { waves: complete().waves.slice(1) },
    { notRun: ['upload-recovery'] },
  ]) {
    assert.equal(judgeRun({ ...complete(), ...change }).class, 'TRIAL');
  }
  for (const change of [
    { rows: [] },
    { rows: summarise([], expected) },
    { failures: [{}] },
    { hung: 1 },
    { serverTimeouts: 1 },
    { waves: [{ commonMilliseconds: 0 }] },
  ]) {
    assert.equal(judgeRun({ ...complete(), ...change }).passed, false);
  }
});

test('thirteen fast sessions that leave out a role or a tenant are a trial', () => {
  const cases = [
    [crew('mk', 'staff', 13), ['upload-recovery mk', 'sign-in ks', 'staff-replies ks']],
    [
      [...crew('mk', 'member', 7), ...crew('mk', 'staff', 6)],
      ['sign-in ks', 'member-writes ks'],
    ],
    [[...crew('mk', 'member', 7), ...crew('ks', 'staff', 6)], ['staff-searches mk']],
  ];
  for (const [sessions, absent] of cases) {
    const verdict = judgeRun({ ...complete(), rows: measured(sessions) });
    assert.equal(verdict.class, 'TRIAL');
    for (const name of absent) assert.ok(verdict.trialBecause.join().includes(name), name);
  }
  const oneMeasureLess = complete().rows.slice(1);
  assert.equal(judgeRun({ ...complete(), rows: oneMeasureLess }).class, 'TRIAL');
});

test('only a wave in which all sessions overlapped counts as a wave', () => {
  const waves = complete().waves.with(3, { commonMilliseconds: 0 });
  assert.equal(judgeRun({ ...complete(), waves }).class, 'TRIAL');
});

test('every journey of every tenant that takes part must appear with its count', () => {
  const sessions = [session(1), session(2), session(3, { tenant: 'ks', role: 'staff' })];
  const rows = expectedRows(JOURNEYS, sessions, 10);
  const count = (journey, tenant) =>
    rows.find(entry => entry.journey === journey && entry.tenant === tenant)?.count;
  assert.equal(count('sign-in', 'mk'), 20);
  assert.equal(count('sign-in', 'ks'), 10);
  assert.equal(count('staff-searches', 'mk'), undefined);
  assert.equal(count('upload-recovery', 'mk'), 20);
});

test('production, look-alikes and other hosts are refused as targets', () => {
  assert.equal(targetKind('http://ks.127.0.0.1.nip.io:3000'), 'local');
  assert.equal(targetKind('https://staging.interdomestik.com'), 'staging');
  for (const origin of [
    'https://interdomestik.com',
    'https://www.interdomestik.com',
    'http://staging.interdomestik.com',
    'https://staging.interdomestik.com.example.test',
    'https://127.0.0.1.nip.io.example.test',
    'https://staging.interdomestik.com/path',
  ]) {
    assert.throws(() => targetKind(origin), undefined, origin);
  }
});

test('a staging roster needs the owner and an account for each session', () => {
  const origin = 'https://staging.interdomestik.com';
  const roster = [session(1, { origin }), session(2, { origin })];
  const read = (sessions, ownerRun) => readRoster(JSON.stringify(sessions), { ownerRun });
  assert.throws(() => read(roster, false), /owner-run/u);
  assert.equal(read(roster, true).hosted, true);
  const shared = [roster[0], { ...roster[1], email: ` ${roster[0].email.toUpperCase()}` }];
  assert.throws(() => read(shared, true), /account of its own/u);
  assert.throws(() => read([session(1), session(2, { origin })], true), /same target/u);
  assert.throws(() => read([], true), /empty/u);
  assert.throws(() => read([session(1), session(1)], false), /share an id/u);
  assert.throws(() => read([session(1, { caseId: '' })], false), /caseId/u);
});

test('a file of the command line is read and written inside the folder of the records only', t => {
  const outside = mkdtempSync(path.join(tmpdir(), 'records-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const folder = path.join(outside, 'records');
  writeRecord('a.json', 'one', { folder });
  writeRecord('day/b.json', 'two', { folder });
  assert.equal(readRecord('a.json', folder), 'one');
  assert.equal(readRecord(path.join(folder, 'day/../day/b.json'), folder), 'two');
  assert.throws(() => writeRecord('a.json', 'again', { folder, flag: 'wx' }), /EEXIST/u);

  const secret = path.join(outside, 'secret.json');
  writeFileSync(secret, 'kept');
  mkdirSync(path.join(outside, 'records-2'));
  symlinkSync(secret, path.join(folder, 'link.json'));
  symlinkSync(path.join(outside, 'nothing.json'), path.join(folder, 'dangling.json'));
  symlinkSync(outside, path.join(folder, 'way-out'));
  const refused = /Only a file inside|symlinks|outside the trusted root/u;
  for (const name of [
    ...['../secret.json', 'day/../../secret.json', secret, '/etc/hosts', '', '.', '..'],
    ...['../records-2/c.json', 'link.json', 'dangling.json', 'way-out/secret.json'],
  ]) {
    assert.throws(() => readRecord(name, folder), refused, `read ${name}`);
    assert.throws(() => writeRecord(name, 'x', { folder }), refused, name);
  }
  assert.equal(readFileSync(secret, 'utf8'), 'kept');
});

test('without another folder the records stay in tmp/readiness of this checkout', () => {
  const checkout = path.resolve(import.meta.dirname, '../..');
  assert.equal(RECORDS, path.join(checkout, 'tmp/readiness'));
  assert.throws(() => recordPath('../../package.json'), /Only a file inside/u);
  assert.throws(() => recordPath(path.join(tmpdir(), 'a.json')), /Only a file inside/u);
});
