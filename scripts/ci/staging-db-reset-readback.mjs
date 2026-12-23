import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claimResetReader } from './staging-db-reset-control.mjs';
import { exactCheckout, preparedReset, withResetBackend } from './staging-db-reset-dispatch.mjs';
import { resetDispatchIdentity, resetRef } from './staging-db-reset.mjs';

const requireDatabase = createRequire(new URL('../../packages/database/package.json', import.meta.url));

export async function executeApprovedReadback(options) {
  try {
    const prepared = await preparedReset({ ...options, mode: 'reader' });
    const { require: loadTs } = await import('tsx/cjs/api');
    const { readProtectedReset } = loadTs('../../packages/database/src/staging-pg17-reset/readback.ts', import.meta.url);
    const admission = await claimResetReader(prepared);
    let result;
    let publication;
    try {
      result = await withResetBackend(prepared, admission, 'reader', requireDatabase('postgres'),
        (sql, request) => readProtectedReset(sql, request, admission.basis));
    } finally {
      publication = await admission.finish(result);
    }
    return publication;
  } catch {
    return { state: 'HOLD', code: 'RESET_READBACK_REFUSED' };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let disposition = 'RESET_DISPATCH_REFUSED';
  try {
    resetDispatchIdentity(process.env, exactCheckout(), 'reader');
    if (resetRef(process.env.STAGING_RESET_RESERVATION_REF)) disposition = 'RESET_READBACK_HOLD';
  } catch {
    // The checked-in command can report only refusal or HOLD.
  }
  console.error(disposition);
  process.exitCode = 1;
}
