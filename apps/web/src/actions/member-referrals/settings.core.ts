import { z } from 'zod';

import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import {
  getMemberReferralProgramSettingsCore as getMemberReferralProgramSettingsDomain,
  readMemberReferralSettingsForSave,
  saveMemberReferralSettings,
} from '@interdomestik/domain-referrals/member-referrals/settings';
import { requireTenantAdminSession } from '@interdomestik/domain-users/admin/access';
import type { UserSession } from '@interdomestik/domain-users/types';
import { revalidatePath } from 'next/cache';

import { logAuditEvent } from '@/lib/audit';
import { enforceRateLimitForAction } from '@/lib/rate-limit';
import { isCurrencyCode } from '@/lib/utils/currency';

import type { Session } from './context';

/** The whole form, every time: a missing field would hide a lost change behind a success. */
const settingsSchema = z
  .object({
    /** The version the form was filled from; '' for a tenant that never saved. */
    observedVersion: z.string().max(32),
    enabled: z.boolean(),
    rewardType: z.enum(['fixed', 'percent']),
    fixedRewardCents: z.number().int().min(0).nullable(),
    percentRewardBps: z.number().int().min(0).max(10000).nullable(),
    settlementMode: z.enum(['credit_only', 'credit_or_payout']),
    payoutThresholdCents: z.number().int().min(0),
    fraudReviewEnabled: z.boolean(),
    currencyCode: z.string().trim().refine(isCurrencyCode),
    qualifyingEventType: z.enum(['first_paid_membership']),
  })
  .strict()
  // Exactly the amount of the chosen kind, so nothing that was sent is dropped without a word.
  .refine(({ rewardType, fixedRewardCents, percentRewardBps }) =>
    rewardType === 'fixed'
      ? fixedRewardCents !== null && percentRewardBps === null
      : percentRewardBps !== null && fixedRewardCents === null
  );

export async function getMemberReferralProgramSettingsCore(params: {
  session: Session | null;
  authority: TenantAuthority | null;
}) {
  await requireTenantAdminSession(params.session as UserSession | null, params.authority);

  const tenantId = params.session?.user?.tenantId;
  if (!tenantId || !params.authority) {
    return { success: false as const, error: 'Missing tenant context' };
  }

  return readMemberReferralSettingsForSave({ authority: params.authority });
}

export async function getMemberReferralProgramPreviewCore(params: {
  session: Session | null;
  authority: TenantAuthority | null;
}) {
  const tenantId = params.session?.user?.tenantId;
  if (!tenantId || !params.authority) {
    return { success: false as const, error: 'Missing tenant context' };
  }

  return getMemberReferralProgramSettingsDomain({ authority: params.authority });
}

export async function updateMemberReferralProgramSettingsCore(params: {
  session: Session | null;
  authority: TenantAuthority | null;
  requestHeaders?: Headers;
  data: unknown;
}) {
  await requireTenantAdminSession(params.session as UserSession | null, params.authority);

  const tenantId = params.session?.user?.tenantId;
  if (!tenantId || !params.authority) {
    return { success: false as const, error: 'Missing tenant context' };
  }

  const parsed = settingsSchema.safeParse(params.data);
  if (!parsed.success) {
    return { success: false as const, error: 'Validation failed' };
  }

  const limit = await enforceRateLimitForAction({
    name: `action:member-referral-settings-update:${params.session?.user?.id ?? 'anonymous'}`,
    limit: 10,
    windowSeconds: 60,
    headers: params.requestHeaders ?? new Headers(),
    productionSensitive: true,
  });
  if (limit.limited) {
    return { success: false as const, error: 'Too many requests. Please wait a moment.' };
  }

  const { observedVersion, ...settings } = parsed.data;
  const result = await saveMemberReferralSettings({
    authority: params.authority,
    observedVersion,
    settings,
  });

  // A repeat of a save that already happened changes nothing and leaves no second event.
  if (result.success && result.changed) {
    revalidatePath('/admin/commissions');
    await logAuditEvent({
      actorId: params.session?.user?.id ?? null,
      actorRole: params.session?.user?.role ?? null,
      authority: params.authority,
      action: 'referral.settings_updated',
      entityType: 'referral_settings',
      metadata: {
        keys: Object.keys(settings),
      },
    });
  }

  return result;
}
