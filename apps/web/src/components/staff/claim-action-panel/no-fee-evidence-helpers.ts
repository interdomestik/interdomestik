import type { NoFeeEvidenceReasonCode } from '@/actions/staff-claims.core';

import type { TranslateFn } from './format-helpers';

export function getNoFeeEvidenceReasonOptions(t: TranslateFn) {
  return [
    {
      value: 'no_recovery' as const,
      label: t('staff_actions.no_fee.reasons.no_recovery'),
    },
    {
      value: 'not_billable_under_recovery_scope' as const,
      label: t('staff_actions.no_fee.reasons.not_billable_under_recovery_scope'),
    },
  ] satisfies ReadonlyArray<{
    value: NoFeeEvidenceReasonCode;
    label: string;
  }>;
}

const ERROR_KEY_BY_CODE: ReadonlyMap<string, string> = new Map([
  ['UNAUTHORIZED', 'staff_actions.no_fee.errors.unauthorized'],
  ['MISSING_TENANT', 'staff_actions.no_fee.errors.unauthorized'],
  ['FORBIDDEN', 'staff_actions.no_fee.errors.unauthorized'],
  ['FORBIDDEN_NO_BRANCH', 'staff_actions.no_fee.errors.unauthorized'],
  ['FORBIDDEN_SCOPE_MISMATCH', 'staff_actions.no_fee.errors.unauthorized'],
  ['NOT_FOUND', 'staff_actions.no_fee.errors.access_denied'],
]);

/** Localized text for a failed save, chosen by the action's stable failure code. */
export function getNoFeeEvidenceErrorMessage(code: string | undefined, t: TranslateFn) {
  const key = code ? ERROR_KEY_BY_CODE.get(code) : undefined;
  return t(key ?? 'staff_actions.no_fee.errors.save_failed');
}
