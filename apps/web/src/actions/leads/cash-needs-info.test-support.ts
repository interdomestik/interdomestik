import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { userLocalePreferences } from '@interdomestik/database/schema';
import type { TenantTransaction } from '@interdomestik/database/tenant';
import { useCashDatabase } from './cash-needs-info.fixture';
import {
  cleanupPilotSalesTenants,
  seedPilotSalesTenant,
} from '../__tests__/pilot-sales.contract-test-support';
import { seedPaymentAttempt, useSession } from './__tests__/pilot-lead-sales.test-support';

const hooks = vi.hoisted(() => ({
  schedule: vi.fn(),
  send: vi.fn(),
  failed: vi.fn(),
  beforeCommit: undefined as ((tx: TenantTransaction) => Promise<void>) | undefined,
}));
vi.mock('next/server', async original => ({
  ...(await original<typeof import('next/server')>()),
  after: hooks.schedule,
}));
vi.mock('@interdomestik/domain-communications/email', async original => ({
  ...(await original<typeof import('@interdomestik/domain-communications/email')>()),
  isAutomatedEmail: () => false,
  sendEmailOutcome: hooks.send,
}));
vi.mock('@interdomestik/database/tenant-authority-context', async original => {
  const real = await original<typeof import('@interdomestik/database/tenant-authority-context')>();
  const withTenantAuthority: typeof real.withTenantAuthority = (authority, work) =>
    real.withTenantAuthority(authority, async tx => {
      const value = await work(tx).catch(error => {
        hooks.failed(error);
        throw error;
      });
      await hooks.beforeCommit?.(tx);
      return value;
    });
  return { ...real, withTenantAuthority };
});

export { hooks };
type Fixture = Awaited<ReturnType<typeof seedPilotSalesTenant>>;
type Owner = Parameters<typeof seedPilotSalesTenant>[0];

export function useCashSetup() {
  let owner: Owner;
  useCashDatabase(database => {
    owner = database;
  });

  async function setup(
    run: (
      owner: Owner,
      f: Fixture,
      target: Awaited<ReturnType<typeof seedPaymentAttempt>>,
      other: Fixture
    ) => Promise<void>,
    { linked = false } = {}
  ) {
    const ids = [randomUUID(), randomUUID()];
    hooks.schedule.mockReset();
    hooks.failed.mockReset();
    hooks.send.mockReset().mockResolvedValue({ ok: true, transport: 'smtp' });
    try {
      const f = await seedPilotSalesTenant(owner, ids[0], true);
      const other = await seedPilotSalesTenant(owner, ids[1], true);
      await owner
        .insert(userLocalePreferences)
        .values({ tenantId: f.tenantId, userId: f.agentId, locale: 'de' });
      const target = await seedPaymentAttempt(owner, f, 'cash', { linked });
      useSession(f, 'staff');
      await run(owner, f, target, other);
    } finally {
      hooks.beforeCommit = undefined;
      await cleanupPilotSalesTenants(owner, ids);
    }
  }
  return setup;
}
