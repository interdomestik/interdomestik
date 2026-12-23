import { dbAdmin, sql } from '@interdomestik/database';
import { readDisposableTargetClass } from '@interdomestik/database/seed-target-classification';

type PublicTenant = 'tenant_ks' | 'tenant_mk';

async function setPublicIntake(tenantId: PublicTenant, enabled: boolean) {
  const rows = await dbAdmin.execute<{ id: string }>(sql`
    update tenant_settings
    set value = jsonb_set(value::jsonb, '{enabled}', ${JSON.stringify(enabled)}::jsonb)
    where tenant_id = ${tenantId} and category = 'pilot' and key = 'public_intake'
    returning id
  `);
  if (rows.length !== 1) throw new Error(`No single public intake switch for ${tenantId}`);
}

/** Runs with the public intake of one seeded tenant closed, then opens it again for later specs. */
export async function withClosedPublicIntake(tenantId: PublicTenant, run: () => Promise<void>) {
  if (!readDisposableTargetClass(process.env)) {
    throw new Error('The closed public intake fixture requires a disposable database');
  }
  await setPublicIntake(tenantId, false);
  try {
    await run();
  } finally {
    await setPublicIntake(tenantId, true);
  }
}
