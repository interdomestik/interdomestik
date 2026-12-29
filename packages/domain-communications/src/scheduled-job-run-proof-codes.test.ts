import { recordScheduledJobRun, type TenantTransaction } from '@interdomestik/database';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import { paymentPortTestScheduledAuthority } from '../../database/test/exchange-rates.fixture';
import { PROVEN_NOT_ACCEPTED } from './types';

const cases = [
  ...PROVEN_NOT_ACCEPTED.map(code => ({ cause: code, stored: code })),
  { cause: 'unrecognized_test_cause', stored: 'unknown' },
];

it.each(cases)('records $cause as $stored', async ({ cause, stored }) => {
  const authority = paymentPortTestScheduledAuthority('tenant-test');
  const returning = vi.fn().mockResolvedValue([{ id: 'run-test' }]);
  const onConflictDoUpdate = vi.fn((_update: { set: { value: SQL } }) => ({ returning }));
  const values = vi.fn((_row: { value: SQL }) => ({ onConflictDoUpdate }));
  const tx = { insert: () => ({ values }) } as unknown as TenantTransaction;

  await recordScheduledJobRun(tx, authority, 'job-test', [cause]);

  const dialect = new PgDialect();
  const expected = JSON.stringify({ lastFailureCauses: [stored] });
  expect(dialect.sqlToQuery(values.mock.calls[0][0].value).params).toContain(expected);
  expect(dialect.sqlToQuery(onConflictDoUpdate.mock.calls[0][0].set.value).params).toContain(
    expected
  );
});
