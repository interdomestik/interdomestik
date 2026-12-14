import {
  notificationPreviewRestrictions as flags,
  notifications,
} from '@interdomestik/database/schema';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterEach, expect, it, vi } from 'vitest';
import { assertDisposableUrl } from '../../../../../packages/database/src/disposable-client';
import { cashFixtureUrl, withRestrictionFault } from './cash-needs-info.fixture';

afterEach(() => {
  vi.unstubAllEnvs();
});

it('refuses a loopback development database even with a valid staff run token', () => {
  const url = 'postgresql://postgres@127.0.0.1:5432/interdomestik_dev';
  assertDisposableUrl(url);
  vi.stubEnv('E2E_DATABASE_URL', url);
  vi.stubEnv('S8_STAFF_DETAIL_RUN_TOKEN', 'a'.repeat(16));
  expect(cashFixtureUrl).toThrow(/staff test or Z620 task database/);
});

it.each(['5432/interdomestik_test', '54322/interdomestik_ci_b0d533303_staff_1'])(
  'accepts the staff target %s with a run token',
  target => {
    const url = 'postgresql://postgres@127.0.0.1:' + target;
    vi.stubEnv('E2E_DATABASE_URL', url);
    vi.stubEnv('S8_STAFF_DETAIL_RUN_TOKEN', 'a'.repeat(16));
    expect(cashFixtureUrl()).toBe(url);
  }
);

it('changes only the intended restriction parameter and restores it after failure', async () => {
  const db = drizzle.mock();
  const tenantId = 'tenant';
  const id = 'notice';
  const restriction = (notificationId: string) =>
    db.insert(flags).values({ notificationId, tenantId, restricted: true }).toSQL().params;
  const inbox = () =>
    db
      .insert(notifications)
      .values({ id, tenantId, userId: 'agent', title: 'title', content: 'body', type: 'system' })
      .toSQL().params;
  const parent = inbox();
  const other = restriction('other');
  const original = restriction(id);
  await expect(
    withRestrictionFault(id, () => {
      expect(inbox()).toEqual(parent);
      expect(restriction('other')).toEqual(other);
      expect(restriction(id)).toEqual(['missing-notice', tenantId, true]);
      return Promise.reject(new Error('insert failed'));
    })
  ).rejects.toThrow('insert failed');
  expect(restriction(id)).toEqual(original);
});
