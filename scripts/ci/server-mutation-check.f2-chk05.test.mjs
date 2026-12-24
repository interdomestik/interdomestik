import assert from 'node:assert/strict';
import test from 'node:test';

import { CORE } from './fixtures/server-mutation-check/f2-action.mjs';
import { fixtureCase, ids, runCheck, tree } from './fixtures/server-mutation-check/harness.mjs';

test('#2386: only the reviewed tenant-bound select, planner and explicit mapped row qualify', t => {
  const source = fixtureCase('renewal-notice');
  const dir = 'packages/domain-membership-billing/src';
  const queue = `${dir}/renewal-notices/queue.ts`;
  const plan = `${dir}/renewal-notices/plan.ts`;
  const calendar = `${dir}/port/calendar.ts`;
  const noticeDay = `${dir}/renewal-notices/notice-day.ts`;
  const civilDate = `${dir}/period-eligibility/predicate.ts`;
  const accepted = runCheck('CHK-05', tree(t, source));
  assert.equal(accepted.units, 1);
  assert.deepEqual(ids(accepted), []);
  for (const [file, before, after] of [
    [queue, 'eq(subscriptions.tenantId, tenantId)', 'eq(subscriptions.tenantId, user.tenantId)'],
    [queue, 'planned.map(notice => ({', 'planned.map(notice => ({ ...notice,'],
    [
      queue,
      'tenantId,\n          memberUserId:',
      'tenantId: notice.tenantId,\n          memberUserId:',
    ],
    [queue, "from './plan';", "from './other';"],
    [
      plan,
      'lastCoveredDay(subscription.currentPeriodEnd as Date)',
      'String(subscription.currentPeriodEnd)',
    ],
    [plan, 'isNoticeDue(lastCoveredDay(end)', 'isNoticeDue(skopjeDate(end)'],
    [plan, 'RENEWAL_NOTICE_READ_DAYS = 34', 'RENEWAL_NOTICE_READ_DAYS = 30'],
    [plan, "from './notice-day';", "from './other';"],
    [noticeDay, 'addMonths(last, -1)', 'addMonths(last, -2)'],
    [noticeDay, 'today <= lastCoveredDay', 'today < lastCoveredDay'],
    [noticeDay, 'if (!isCivilDate(value))', 'if (!value)'],
    [noticeDay, "from '../port/calendar';", "from '../sponsors/retention-plan';"],
    [calendar, "timeZone: 'Europe/Skopje'", "timeZone: 'UTC'"],
    [calendar, 'day.getUTCDate() - 1', 'day.getUTCDate()'],
    [calendar, 'Math.min(day, lastDay.getUTCDate())', 'day'],
    [civilDate, "value.startsWith('0000')", 'false'],
  ]) {
    assert.ok(source[file].includes(before), before);
    const modified = tree(t, { ...source, [file]: source[file].replace(before, after) });
    assert.match(runCheck('CHK-05', modified).findings[0]?.message, /not a parse/u, after);
  }
});

test('CHK-05 checks both .or() operands at the spread site', t => {
  for (const [field, allowed] of [
    ['z.string().or(z.strictObject({ a: z.string() }))', true],
    ['z.string().or(z.object({ a: z.string() }))', false],
    ['z.object({ a: z.string() }).or(z.string())', false],
  ]) {
    const root = tree(t, {
      [CORE]: `import { z } from 'zod'; const input = z.strictObject({ field: ${field} });
      export async function write(raw) { await db.insert(thing).values({ ...input.parse(raw) }); }`,
    });
    assert.equal(runCheck('CHK-05', root).findings.length, allowed ? 0 : 1, field);
  }
});

test('CHK-05 authenticates Zod roots, shorthand member factories and nested spread paths', t => {
  const write = (scope, value = 'S.parse(raw)') =>
    `export async function write(raw) { ${scope} await db.insert(thing).values({ ...${value} }); }`;
  const imported = "import { z as actual } from 'zod';";
  const fake = 'const z = { ...actual, strictObject: actual.looseObject };';
  const shorthand = 'const field = z.string(); const S = z.strictObject({ field });';
  for (const [source, count] of [
    [
      imported + write('const field = actual.string(); const S = actual.strictObject({ field });'),
      0,
    ],
    [imported + fake + write(shorthand), 1],
    [imported + write(fake + shorthand), 1],
    [
      imported +
        fake +
        write('const field = z.string(); const S = actual.strictObject({ field });'),
      1,
    ],
    [
      imported +
        fake +
        write(
          'const S = actual.strictObject({ field: z.strictObject({ x: actual.string() }) });',
          'S.parse(raw).field'
        ),
      1,
    ],
    ["import { z } from 'zod';" + write('const { z } = raw; ' + shorthand), 1],
  ]) {
    assert.equal(runCheck('CHK-05', tree(t, { [CORE]: source })).findings.length, count, source);
  }
});
