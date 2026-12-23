import type { TenantTransaction } from '@interdomestik/database';
import { memberReferralSettings } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { eq, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';

import { isMissingRelationError } from './errors';
import type {
  ActionResult,
  MemberReferralProgramSettings,
  MemberReferralQualifyingEventType,
  MemberReferralSettingsInput,
  SaveMemberReferralSettingsResult,
  VersionedMemberReferralSettings,
} from './types';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

const DEFAULT_SETTINGS: MemberReferralProgramSettings = {
  tenantId: '',
  enabled: false,
  rewardType: 'fixed',
  fixedRewardCents: 0,
  percentRewardBps: null,
  settlementMode: 'credit_only',
  payoutThresholdCents: 0,
  fraudReviewEnabled: false,
  currencyCode: 'EUR',
  qualifyingEventType: 'first_paid_membership',
};

type NormalizableSettingsRow = Omit<
  Partial<MemberReferralProgramSettings>,
  'fixedRewardCents' | 'percentRewardBps'
> & {
  fixedRewardCents?: number | null;
  percentRewardBps?: number | null;
};

function normalizeSettingsRow(
  tenantId: string,
  row?: NormalizableSettingsRow | null
): MemberReferralProgramSettings {
  const rewardType = row?.rewardType ?? DEFAULT_SETTINGS.rewardType;

  return {
    ...DEFAULT_SETTINGS,
    tenantId,
    ...row,
    rewardType,
    fixedRewardCents:
      rewardType === 'fixed' ? (row?.fixedRewardCents ?? DEFAULT_SETTINGS.fixedRewardCents) : null,
    percentRewardBps: rewardType === 'percent' ? (row?.percentRewardBps ?? 0) : null,
    payoutThresholdCents: row?.payoutThresholdCents ?? DEFAULT_SETTINGS.payoutThresholdCents,
    currencyCode: row?.currencyCode ?? DEFAULT_SETTINGS.currencyCode,
    qualifyingEventType: row?.qualifyingEventType ?? DEFAULT_SETTINGS.qualifyingEventType,
  };
}

export async function getMemberReferralProgramSettingsCore(params: {
  authority: TenantAuthority;
}): Promise<ActionResult<MemberReferralProgramSettings>> {
  const { authority } = params;
  const { tenantId } = readTenantAuthority(authority);
  try {
    const row = await withTenantAuthority(authority, tx =>
      tx.query.memberReferralSettings.findFirst({
        where: eq(memberReferralSettings.tenantId, tenantId),
      })
    );

    return {
      success: true,
      data: normalizeSettingsRow(tenantId, row as Partial<MemberReferralProgramSettings> | null),
    };
  } catch (error) {
    if (isMissingRelationError(error)) {
      return {
        success: true,
        data: normalizeSettingsRow(tenantId, null),
      };
    }
    console.error('Error reading member referral settings:', error);
    return { success: false, error: 'Failed to read member referral settings' };
  }
}

/** Exact to the microsecond, like the cash decision's version; '' while nothing was ever saved. */
const versionColumn = () =>
  sql<string>`coalesce(to_char(${memberReferralSettings.updatedAt}, 'YYYY-MM-DD HH24:MI:SS.US'), '')`;

function toVersioned(
  tenantId: string,
  row: (NormalizableSettingsRow & { version: string }) | undefined
): VersionedMemberReferralSettings {
  const { version = '', ...settings } = row ?? {};
  return { ...normalizeSettingsRow(tenantId, settings), version };
}

async function readVersioned(tx: TenantTransaction, tenantId: string, lock = false) {
  const query = tx
    .select({
      enabled: memberReferralSettings.enabled,
      rewardType: memberReferralSettings.rewardType,
      fixedRewardCents: memberReferralSettings.fixedRewardCents,
      percentRewardBps: memberReferralSettings.percentRewardBps,
      settlementMode: memberReferralSettings.settlementMode,
      payoutThresholdCents: memberReferralSettings.payoutThresholdCents,
      fraudReviewEnabled: memberReferralSettings.fraudReviewEnabled,
      currencyCode: memberReferralSettings.currencyCode,
      // The column is plain text; every writer passes the checked type.
      qualifyingEventType: sql<MemberReferralQualifyingEventType>`${memberReferralSettings.qualifyingEventType}`,
      version: versionColumn(),
    })
    .from(memberReferralSettings)
    .where(eq(memberReferralSettings.tenantId, tenantId))
    .limit(1);
  const [row] = await (lock ? query.for('update') : query);
  return row as (NormalizableSettingsRow & { version: string }) | undefined;
}

/** The settings with their version, for the one screen that saves them. */
export async function readMemberReferralSettingsForSave(params: {
  authority: TenantAuthority;
}): Promise<ActionResult<VersionedMemberReferralSettings>> {
  const { tenantId } = readTenantAuthority(params.authority);
  try {
    const row = await withTenantAuthority(params.authority, tx => readVersioned(tx, tenantId));
    return { success: true, data: toVersioned(tenantId, row) };
  } catch (error) {
    if (isMissingRelationError(error)) {
      return { success: true, data: toVersioned(tenantId, undefined) };
    }
    console.error('Error reading member referral settings:', error);
    return { success: false, error: 'Failed to read member referral settings' };
  }
}

const VALUE_FIELDS = [
  'enabled',
  'rewardType',
  'fixedRewardCents',
  'percentRewardBps',
  'settlementMode',
  'payoutThresholdCents',
  'fraudReviewEnabled',
  'currencyCode',
  'qualifyingEventType',
] as const satisfies readonly (keyof MemberReferralSettingsInput)[];

function writtenValues(settings: MemberReferralProgramSettings) {
  return {
    enabled: settings.enabled,
    rewardType: settings.rewardType,
    fixedRewardCents: settings.fixedRewardCents,
    percentRewardBps: settings.percentRewardBps,
    settlementMode: settings.settlementMode,
    payoutThresholdCents: settings.payoutThresholdCents,
    fraudReviewEnabled: settings.fraudReviewEnabled,
    currencyCode: settings.currencyCode,
    qualifyingEventType: settings.qualifyingEventType,
    referredMemberRewardType: 'fixed' as const,
    referredMemberFixedRewardCents: 0,
    referredMemberPercentRewardBps: null,
    // Always later than the version it replaces, also within one clock tick.
    updatedAt: sql`greatest(clock_timestamp() at time zone 'UTC', ${memberReferralSettings.updatedAt} + interval '1 microsecond')`,
  };
}

/**
 * Saves the settings only over the version the caller read. A repeat of a save that already
 * happened succeeds without writing; anything else returns the current values as a conflict.
 */
export async function saveMemberReferralSettings(params: {
  authority: TenantAuthority;
  observedVersion: string;
  settings: MemberReferralSettingsInput;
}): Promise<SaveMemberReferralSettingsResult> {
  const { authority, observedVersion, settings } = params;
  const { tenantId } = readTenantAuthority(authority);

  try {
    return await withTenantAuthority(authority, async tx => {
      // The lock makes read, comparison and write one step for this tenant's single row.
      const locked = await readVersioned(tx, tenantId, true);
      if (!locked && observedVersion === '') {
        const first = normalizeSettingsRow(tenantId, settings);
        const [created] = await tx
          .insert(memberReferralSettings)
          .values({
            ...writtenValues(first),
            id: nanoid(),
            tenantId,
            updatedAt: sql`clock_timestamp() at time zone 'UTC'`,
          })
          .onConflictDoNothing({ target: memberReferralSettings.tenantId })
          .returning({ version: versionColumn() });
        if (created) {
          return { success: true, changed: true, data: { ...first, version: created.version } };
        }
      }
      // Without a row here, another first save won the insert; it is committed and visible now.
      const current = toVersioned(tenantId, locked ?? (await readVersioned(tx, tenantId, true)));
      const wanted = normalizeSettingsRow(tenantId, { ...current, ...settings });
      if (VALUE_FIELDS.every(field => wanted[field] === current[field])) {
        return { success: true, changed: false, data: current };
      }
      if (current.version !== observedVersion) {
        return {
          success: false,
          code: 'CONFLICT',
          error: 'Member referral settings changed',
          data: current,
        };
      }
      const [saved] = await tx
        .update(memberReferralSettings)
        .set(writtenValues(wanted))
        .where(eq(memberReferralSettings.tenantId, tenantId))
        .returning({ version: versionColumn() });
      if (!saved) throw new Error('member referral settings row disappeared under its lock');
      return { success: true, changed: true, data: { ...wanted, version: saved.version } };
    });
  } catch (error) {
    console.error('Error saving member referral settings:', error);
    return { success: false, error: 'Failed to save member referral settings' };
  }
}
