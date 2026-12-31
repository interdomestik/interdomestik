import { E2E_TENANT_STATE_FIXTURES } from '../e2e-tenant-state-fixtures';
import { PILOT_SWITCH_CATEGORY, PILOT_SWITCH_KEYS } from '../pilot-switch';
import type * as schema from '../schema';
import { TENANTS } from '../seed-golden/constants';
import type { SeedGoldenDb } from '../seed-golden/types';

export async function seedOpenPilotSwitches(db: SeedGoldenDb, { tenantSettings }: typeof schema) {
  const tenantIds = [
    ...Object.values(TENANTS),
    ...Object.values(E2E_TENANT_STATE_FIXTURES).map(tenant => tenant.id),
  ];
  const value = { enabled: true, revision: 1 };
  await db
    .insert(tenantSettings)
    .values(
      tenantIds.flatMap(tenantId =>
        PILOT_SWITCH_KEYS.map(key => ({
          id: `e2e_pilot_${tenantId}_${key}`,
          tenantId,
          category: PILOT_SWITCH_CATEGORY,
          key,
          value,
        }))
      )
    )
    .onConflictDoUpdate({
      target: [tenantSettings.tenantId, tenantSettings.category, tenantSettings.key],
      set: { value },
    });
}
