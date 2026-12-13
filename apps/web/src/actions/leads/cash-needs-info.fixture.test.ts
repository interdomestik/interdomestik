import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterEach, expect, it, vi } from 'vitest';
import { assertDisposableUrl } from '../../../../../packages/database/src/disposable-client';
import { submitWithRestrictionFault } from './cash-needs-info.fixture';

afterEach(() => {
  vi.unstubAllEnvs();
});

it('refuses restriction DDL on a loopback database without the fixture marker', async () => {
  const url = 'postgresql://postgres@127.0.0.1:5432/interdomestik_dev';
  assertDisposableUrl(url);
  vi.stubEnv('E2E_DATABASE_URL', url);
  const marker = 'a'.repeat(48);
  vi.stubEnv('INTERDOMESTIK_PG17_FIXTURE_MARKER', marker);
  const execute = vi.fn(async (statement: SQL) => {
    const query = new PgDialect().sqlToQuery(statement);
    expect(query.sql).not.toMatch(/alter table/i);
    expect(query.sql).toContain("current_setting('interdomestik.fixture_marker', true) = $1");
    expect(query.params).toEqual([marker]);
    return [{ allowed: null }];
  });
  const transaction = vi.fn().mockImplementation(work => work({ execute }));
  const owner = { execute, transaction };
  const skip = (reason: string): never => {
    throw new Error(reason);
  };

  await expect(submitWithRestrictionFault(owner, 'id', {}, skip)).rejects.toThrow(
    /disposable PG17 fixture/
  );
  expect(execute).toHaveBeenCalledOnce();
});
