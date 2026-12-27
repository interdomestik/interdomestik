import { dbAdmin, sql } from '@interdomestik/database';
import { readDisposableTargetClass } from '@interdomestik/database/seed-target-classification';
import postgres from 'postgres';

type PublicTenant = 'tenant_ks' | 'tenant_mk';

type PublicSwitch = 'new_sales' | 'public_intake';

async function setSwitch(tenantId: PublicTenant, key: PublicSwitch, enabled: boolean) {
  const rows = await dbAdmin.execute<{ id: string }>(sql`
    update tenant_settings
    set value = jsonb_set(value::jsonb, '{enabled}', ${JSON.stringify(enabled)}::jsonb)
    where tenant_id = ${tenantId} and category = 'pilot' and key = ${key}
    returning id
  `);
  if (rows.length !== 1) throw new Error(`No single ${key} switch for ${tenantId}`);
}

/**
 * The switches belong to the whole tenant. A spec that closes one holds the lock alone; specs that
 * need them open share it. The lock has its own connection, so it never waits for the pool. Specs
 * without this fixture do not know the lock: a describe block that closes a switch carries the tag
 * `@closes-switch`, and scripts/ci/test-lanes runs those blocks after all others, one at a time.
 */
async function holdSwitches(
  tenantId: PublicTenant,
  mode: 'alone' | 'shared',
  run: () => Promise<void>
) {
  if (!readDisposableTargetClass(process.env)) {
    throw new Error('The switch fixture requires a disposable database');
  }
  const lock = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => undefined });
  const key = `e2e-switch:${tenantId}`;
  try {
    if (mode === 'alone') await lock`select pg_advisory_lock(hashtext(${key}))`;
    else await lock`select pg_advisory_lock_shared(hashtext(${key}))`;
    await run();
  } finally {
    // The session ends here and releases its lock.
    await lock.end();
  }
}

/** Runs with one switch of a seeded tenant closed, then opens it again for later specs. */
function withClosed(tenantId: PublicTenant, key: PublicSwitch, run: () => Promise<void>) {
  return holdSwitches(tenantId, 'alone', async () => {
    await setSwitch(tenantId, key, false);
    try {
      await run();
    } finally {
      await setSwitch(tenantId, key, true);
    }
  });
}

/** Runs while no other spec of this fixture can close a switch of the tenant. */
export function withOpenSwitches(tenantId: PublicTenant, run: () => Promise<void>) {
  return holdSwitches(tenantId, 'shared', run);
}

export function withClosedPublicIntake(tenantId: PublicTenant, run: () => Promise<void>) {
  return withClosed(tenantId, 'public_intake', run);
}

export function withClosedNewSales(tenantId: PublicTenant, run: () => Promise<void>) {
  return withClosed(tenantId, 'new_sales', run);
}
