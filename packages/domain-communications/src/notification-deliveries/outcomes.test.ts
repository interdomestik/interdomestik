import type { TenantTransaction } from '@interdomestik/database';
import { drizzle } from 'drizzle-orm/postgres-js';
import { expect, it, vi } from 'vitest';
import { finishDeliveryOutcome, reserveDeliveryOutcome } from './outcomes';

it('reserves with exactly the four columns writable by the runtime role', async () => {
  const stop = new Error('captured statement before execution');
  const logQuery = vi.fn<(statement: string, parameters: unknown[]) => never>(() => {
    throw stop;
  });
  const db = drizzle.mock({ logger: { logQuery } });
  const id = '76ff3d96-5d13-4e9d-9824-8523bae4c5c9';
  await expect(
    reserveDeliveryOutcome(db as unknown as TenantTransaction, {
      id,
      kind: 'password_reset',
      channel: 'email',
    })
  ).rejects.toBe(stop);

  const [[statement, parameters]] = logQuery.mock.calls;
  const query = statement.replaceAll('"', '').replaceAll(/\s+/gu, ' ').trim();
  expect(query).toMatch(
    /^insert into (?:public\.)?notification_delivery_outcomes\s*\(tenant_id,\s*id,\s*kind,\s*channel\)/iu
  );
  expect(query).toContain("current_setting('app.current_access_tenant_id', true)");
  expect(query.split(/\breturning\b/iu)[1]).not.toMatch(/lease_token|finish_lease|lease_until/u);
  expect(parameters).toEqual([id, 'password_reset', 'email']);
});

it.each([
  [{ state: 'failed', causeCode: 'provider_refused' }, 'lease'],
  [{ state: 'unconfirmed', causeCode: 'acceptance_unknown' }, 'lease'],
  [{ state: 'skipped', causeCode: 'recipient_ineligible' }, undefined],
  [{ state: 'failed', causeCode: 'preparation_failed' }, undefined],
  [{ state: 'failed', causeCode: 'schedule_expired' }, undefined],
  [{ state: 'unconfirmed', causeCode: 'finish_missing' }, undefined],
] as const)('audits $causeCode only when the terminal update wins', async (finish, lease) => {
  const id = '76ff3d96-5d13-4e9d-9824-8523bae4c5c9';
  const outcome = { id, kind: 'cash_rejected', channel: 'email', ...finish };
  const returning = vi.fn().mockResolvedValueOnce([{ ...outcome, tenantId: 'home' }]);
  returning.mockResolvedValue([]);
  const values = vi.fn().mockResolvedValue([]);
  const tx = {
    update: () => ({ set: () => ({ where: () => ({ returning }) }) }),
    insert: () => ({ values }),
  } as unknown as TenantTransaction;

  const finished = await finishDeliveryOutcome(tx, id, finish, lease);
  expect(await finishDeliveryOutcome(tx, id, finish, lease)).toBeUndefined();
  expect(values).toHaveBeenCalledExactlyOnceWith({
    id: expect.any(String),
    tenantId: 'home',
    action: 'notification.delivery_failed',
    entityType: 'notification_delivery',
    entityId: id,
    metadata: {
      kind: 'cash_rejected',
      channel: 'email',
      state: finish.state,
      code: finish.causeCode,
    },
  });
  expect(finished).toEqual(outcome);
});
