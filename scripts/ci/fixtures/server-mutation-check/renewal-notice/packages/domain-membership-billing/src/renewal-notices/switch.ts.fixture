import { and, eq, tenantSettings, type TenantTransaction } from '@interdomestik/database';

/** Closed by default: the notice is queued and sent only for a tenant whose setting enables it. */
export const RENEWAL_NOTICE_SETTING = {
  category: 'communications',
  key: 'membership_renewal_notice',
} as const;

export async function renewalNoticeEnabledInTx(
  tx: TenantTransaction,
  tenantId: string
): Promise<boolean> {
  const [setting] = await tx
    .select({ value: tenantSettings.value })
    .from(tenantSettings)
    .where(
      and(
        eq(tenantSettings.tenantId, tenantId),
        eq(tenantSettings.category, RENEWAL_NOTICE_SETTING.category),
        eq(tenantSettings.key, RENEWAL_NOTICE_SETTING.key)
      )
    )
    .limit(1)
    .for('share');
  const value = setting?.value as { enabled?: unknown } | null | undefined;
  return value?.enabled === true;
}
