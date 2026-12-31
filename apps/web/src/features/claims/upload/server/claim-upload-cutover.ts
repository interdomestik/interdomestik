// No 'server-only' marker: the Node-importable upload cores (and their Playwright specs) load
// this module, like the other modules those cores import. Every importer is server code.
import type { ProtectedActionContext } from '@/lib/safe-action';
import {
  readClaimUploadCutoverState,
  readClaimUploadPaused,
} from '@interdomestik/domain-claims/claims/inbound-upload';
import { parameterFreeFailure } from '@/actions/staff-claims/register-failure';
import * as Sentry from '@sentry/nextjs';

export function isClaimUploadPaused(
  authority: ProtectedActionContext['authority'],
  homeTenantId: string,
  claimId: string,
  mode: 'staff' | 'self-supply' = 'staff'
): Promise<boolean> {
  return reportCutoverFailure(
    () => readClaimUploadPaused(authority, homeTenantId, claimId, mode),
    true
  );
}

export function readClaimUploadCutover(...args: Parameters<typeof readClaimUploadCutoverState>) {
  return reportCutoverFailure(() => readClaimUploadCutoverState(...args), 'failed' as const);
}

async function reportCutoverFailure<T, F>(work: () => Promise<T>, fallback: F): Promise<T | F> {
  try {
    return await work();
  } catch (error) {
    Sentry.captureException(parameterFreeFailure(error, 'claim upload cutover'));
    return fallback;
  }
}
