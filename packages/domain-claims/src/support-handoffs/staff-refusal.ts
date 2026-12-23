import type { StaffSupportHandoffErrorCode, SupportHandoffActionResult } from './types';

export type StaffStepResult<T> = SupportHandoffActionResult<T, StaffSupportHandoffErrorCode>;

export function staffRefusal(code: StaffSupportHandoffErrorCode, error: string) {
  return { success: false, error, code } as const;
}
