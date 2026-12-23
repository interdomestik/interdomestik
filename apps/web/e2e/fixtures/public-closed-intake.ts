import { dbAdmin, sql } from '@interdomestik/database';
import { readDisposableTargetClass } from '@interdomestik/database/seed-target-classification';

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

/** Runs with one switch of a seeded tenant closed, then opens it again for later specs. */
async function withClosed(tenantId: PublicTenant, key: PublicSwitch, run: () => Promise<void>) {
  if (!readDisposableTargetClass(process.env)) {
    throw new Error('The closed switch fixture requires a disposable database');
  }
  // The switches belong to the whole tenant: a second worker waits until this one opens them again.
  await dbAdmin.transaction(async lock => {
    await lock.execute(sql`select pg_advisory_xact_lock(hashtext(${`e2e-switch:${tenantId}`}))`);
    await setSwitch(tenantId, key, false);
    try {
      await run();
    } finally {
      await setSwitch(tenantId, key, true);
    }
  });
}

export function withClosedPublicIntake(tenantId: PublicTenant, run: () => Promise<void>) {
  return withClosed(tenantId, 'public_intake', run);
}

export function withClosedNewSales(tenantId: PublicTenant, run: () => Promise<void>) {
  return withClosed(tenantId, 'new_sales', run);
}
